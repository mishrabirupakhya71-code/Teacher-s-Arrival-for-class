import 'dotenv/config';
import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, Type} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const VALID_BATCHES = new Set(['BSC_BED', 'BCOM_BED', 'BA_BED']);

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets to scan printed timetables.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeTime(raw: string): string {
  const cleaned = String(raw || '').trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return '09:00';
  const hh = Math.min(23, Math.max(0, Number(match[1])));
  const mm = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({limit: '20mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  app.post('/api/timetable/parse', async (req, res) => {
    try {
      const {fileDataBase64, mimeType, targetBatch} = req.body as {
        fileDataBase64?: string;
        mimeType?: string;
        targetBatch?: string;
      };

      if (!fileDataBase64 || typeof fileDataBase64 !== 'string') {
        res.status(400).json({error: 'Please upload a photo or PDF of your printed timetable.'});
        return;
      }

      const normalizedMime = (mimeType || '').toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : (mimeType || '').toLowerCase();

      if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
        res.status(400).json({
          error: 'Unsupported file format. Please upload a JPEG, PNG, WebP image, or PDF.',
        });
        return;
      }

      if (fileDataBase64.length > 18 * 1024 * 1024) {
        res.status(400).json({error: 'File is too large. Please keep uploads under 12 MB.'});
        return;
      }

      const batchHint =
        targetBatch && VALID_BATCHES.has(targetBatch)
          ? `Assign all extracted slots to batch "${targetBatch}" unless the timetable explicitly separates B.Sc. B.Ed., B.Com. B.Ed., and B.A. B.Ed. into distinct rows or sections.`
          : `Detect which batch each slot belongs to among exactly: "BSC_BED" (B.Sc. B.Ed.), "BCOM_BED" (B.Com. B.Ed.), or "BA_BED" (B.A. B.Ed.). If unclear, default to "BSC_BED".`;

      const ai = createGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: fileDataBase64,
              },
            },
            {
              text: `You are an expert college timetable parser. Carefully read this printed academic timetable image or PDF and extract EVERY scheduled class period accurately.

Rules:
1. Convert all times to 24-hour "HH:MM" format (e.g., 9:30 AM -> "09:30", 1:15 PM -> "13:15", 2:00 -> "14:00" if afternoon college slot).
2. Map days of the week to integer dayOfWeek: 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday. Skip breaks/recess/lunch rows unless labeled as a class.
3. ${batchHint}
4. Expand merged cells across time slots or days if a lab or lecture spans multiple columns/rows.
5. Extract clean human-readable subjectName (max 80 chars), optional subjectCode (max 24 chars), optional teacherName (max 60 chars), and optional roomLabel (max 40 chars). Use empty string "" when a field is not printed.
6. Also return short warnings if any section was blurry or ambiguous.`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              slots: {
                type: Type.ARRAY,
                description: 'All extracted weekly class periods.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    batch: {
                      type: Type.STRING,
                      description: 'Must be BSC_BED, BCOM_BED, or BA_BED.',
                    },
                    dayOfWeek: {
                      type: Type.INTEGER,
                      description: '1 for Monday through 6 for Saturday.',
                    },
                    startTime: {
                      type: Type.STRING,
                      description: '24-hour HH:MM start time.',
                    },
                    endTime: {
                      type: Type.STRING,
                      description: '24-hour HH:MM end time.',
                    },
                    subjectName: {
                      type: Type.STRING,
                      description: 'Subject or paper name.',
                    },
                    subjectCode: {
                      type: Type.STRING,
                      description: 'Optional course code, or empty string.',
                    },
                    teacherName: {
                      type: Type.STRING,
                      description: 'Optional teacher/faculty name or initials, or empty string.',
                    },
                    roomLabel: {
                      type: Type.STRING,
                      description: 'Optional room number or lab name, or empty string.',
                    },
                  },
                  required: [
                    'batch',
                    'dayOfWeek',
                    'startTime',
                    'endTime',
                    'subjectName',
                    'subjectCode',
                    'teacherName',
                    'roomLabel',
                  ],
                },
              },
              warnings: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: 'Any legibility notes or ambiguities detected.',
              },
            },
            required: ['slots', 'warnings'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        slots?: Array<{
          batch?: string;
          dayOfWeek?: number;
          startTime?: string;
          endTime?: string;
          subjectName?: string;
          subjectCode?: string;
          teacherName?: string;
          roomLabel?: string;
        }>;
        warnings?: string[];
      };

      const fallbackBatch =
        targetBatch && VALID_BATCHES.has(targetBatch) ? targetBatch : 'BSC_BED';

      const sanitizedSlots = (Array.isArray(parsed.slots) ? parsed.slots : [])
        .map((slot) => {
          const day = Number(slot.dayOfWeek);
          const subjectName = String(slot.subjectName || '').trim().slice(0, 80);
          if (!subjectName || !Number.isInteger(day) || day < 1 || day > 6) {
            return null;
          }
          const resolvedBatch =
            slot.batch && VALID_BATCHES.has(slot.batch) ? slot.batch : fallbackBatch;
          return {
            batch: resolvedBatch,
            dayOfWeek: day,
            startTime: normalizeTime(slot.startTime || '09:00'),
            endTime: normalizeTime(slot.endTime || '10:00'),
            subjectName,
            subjectCode: String(slot.subjectCode || '').trim().slice(0, 24),
            teacherName: String(slot.teacherName || '').trim().slice(0, 60),
            roomLabel: String(slot.roomLabel || '').trim().slice(0, 40),
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

      const warnings = Array.isArray(parsed.warnings)
        ? parsed.warnings.map((w) => String(w).trim()).filter(Boolean).slice(0, 6)
        : [];

      res.json({
        slots: sanitizedSlots,
        warnings,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to parse timetable. Please try a clearer image.';
      console.error('Timetable parse error:', err);
      res.status(500).json({error: message});
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClassBell server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
