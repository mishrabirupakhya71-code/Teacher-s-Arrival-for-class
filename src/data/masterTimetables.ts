import type {BatchId, SubjectDoc, TimetableSlotDoc} from '../types';
import {
  DEPARTMENT_NAME,
  INSTITUTION_LABEL,
  INSTITUTION_NAME,
} from '../types';

export type CourseCategory = 'MAJ' | 'MNR' | 'EIE' | 'UI' | 'L1' | 'COCURRICULAR';

export const MASTER_TIMETABLE_META = {
  institution: INSTITUTION_LABEL,
  title:
    import.meta.env.VITE_TIMETABLE_TITLE?.trim() ||
    (INSTITUTION_NAME === 'Berhampur University' && DEPARTMENT_NAME === 'School of Education'
      ? 'Revised Master Time Table 2026–2027 (w.e.f. 30/11/26)'
      : 'Weekly Class Timetable'),
  reference:
    import.meta.env.VITE_TIMETABLE_REFERENCE?.trim() ||
    (INSTITUTION_NAME === 'Berhampur University' && DEPARTMENT_NAME === 'School of Education'
      ? 'Letter No. 4961/SOE/BU/2026 · Date: 28/11/26 · Mon – Sat (10:15 AM – 5:00 PM)'
      : 'Published by your department administrator'),
  prayerSlot: {startTime: '10:15', endTime: '10:30', label: 'Prayer'},
  lunchSlot: {startTime: '13:30', endTime: '14:30', label: 'Lunch Break'},
  periods: [
    {index: 0, startTime: '10:30', endTime: '11:30', label: '10:30–11:30'},
    {index: 1, startTime: '11:30', endTime: '12:30', label: '11:30–12:30'},
    {index: 2, startTime: '12:30', endTime: '13:30', label: '12:30–1:30'},
    {index: 3, startTime: '14:30', endTime: '15:30', label: '2:30–3:30'},
    {index: 4, startTime: '15:30', endTime: '16:30', label: '3:30–4:30'},
    {index: 5, startTime: '16:30', endTime: '17:00', label: '4:30–5:00'},
  ],
  legend: [
    {code: 'MAJ', label: 'Major', category: 'MAJ' as CourseCategory},
    {code: 'MNR', label: 'Minor', category: 'MNR' as CourseCategory},
    {code: 'EIE', label: 'Evolution of Indian Education', category: 'EIE' as CourseCategory},
    {code: 'UI', label: 'Understanding India', category: 'UI' as CourseCategory},
    {code: 'L-1', label: 'Language-1', category: 'L1' as CourseCategory},
    {code: 'Co-Curricular', label: 'Seminar · GD · MM · Library · Gardening · HPE', category: 'COCURRICULAR' as CourseCategory},
  ],
};

export const OFFICIAL_TIMETABLE_PDFS: Partial<
  Record<BatchId, {url: string; streamSubtitle: string}>
> = {
  BSC_BED: {
    url: '/assets/aistudio/BSc_BEd_Timetable_2026_eac88d07.pdf',
    streamSubtitle: 'Integrated Science & Education Stream',
  },
  BCOM_BED: {
    url: '/assets/aistudio/BCom_BEd_Timetable_2026_cfc352f1.pdf',
    streamSubtitle: 'Integrated Commerce & Education Stream',
  },
  BA_BED: {
    url: '/assets/aistudio/BA_BEd_Timetable_2026_600f6594.pdf',
    streamSubtitle: 'Integrated Arts & Education Stream',
  },
};

export function classifyCourseCategory(subjectName: string, subjectCode = ''): CourseCategory {
  const combined = `${subjectName} ${subjectCode}`.toUpperCase();
  if (combined.includes('MAJ') || combined.includes('MAJOR')) return 'MAJ';
  if (combined.includes('MNR') || combined.includes('MINOR')) return 'MNR';
  if (combined.includes('EIE') || combined.includes('EVOLUTION OF INDIAN EDUCATION')) return 'EIE';
  if (combined.startsWith('UI') || combined.includes(' UI') || combined.includes('UNDERSTANDING INDIA')) {
    return 'UI';
  }
  if (combined.includes('L-1') || combined.includes('LANGUAGE')) return 'L1';
  return 'COCURRICULAR';
}

export const CATEGORY_STYLES: Record<
  CourseCategory,
  {cardBg: string; border: string; titleText: string; subText: string; swatch: string; label: string}
> = {
  MAJ: {
    cardBg: 'bg-blue-600/25 hover:bg-blue-600/35',
    border: 'border-blue-400/40',
    titleText: 'text-blue-100',
    subText: 'text-blue-200/75',
    swatch: 'bg-blue-500',
    label: 'Major',
  },
  MNR: {
    cardBg: 'bg-amber-500/22 hover:bg-amber-500/32',
    border: 'border-amber-400/40',
    titleText: 'text-amber-100',
    subText: 'text-amber-200/75',
    swatch: 'bg-amber-400',
    label: 'Minor',
  },
  EIE: {
    cardBg: 'bg-rose-600/25 hover:bg-rose-600/35',
    border: 'border-rose-400/40',
    titleText: 'text-rose-100',
    subText: 'text-rose-200/75',
    swatch: 'bg-rose-500',
    label: 'EIE',
  },
  UI: {
    cardBg: 'bg-emerald-600/25 hover:bg-emerald-600/35',
    border: 'border-emerald-400/40',
    titleText: 'text-emerald-100',
    subText: 'text-emerald-200/75',
    swatch: 'bg-emerald-500',
    label: 'Understanding India',
  },
  L1: {
    cardBg: 'bg-violet-600/25 hover:bg-violet-600/35',
    border: 'border-violet-400/40',
    titleText: 'text-violet-100',
    subText: 'text-violet-200/75',
    swatch: 'bg-violet-500',
    label: 'Language-1',
  },
  COCURRICULAR: {
    cardBg: 'bg-white/[0.06] hover:bg-white/[0.11]',
    border: 'border-white/20',
    titleText: 'text-white',
    subText: 'text-white/60',
    swatch: 'bg-slate-200',
    label: 'Co-Curricular',
  },
};

function makeSlot(
  batch: BatchId,
  dayOfWeek: number,
  startTime: string,
  endTime: string,
  subjectName: string,
  teacherName: string,
  subjectCode = '',
  roomLabel = ''
): TimetableSlotDoc {
  const safeKey = `${batch}_${dayOfWeek}_${startTime.replace(':', '')}_${subjectName
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 14)}`;
  return {
    id: `master_${safeKey}`,
    batch,
    dayOfWeek,
    startTime,
    endTime,
    subjectName,
    subjectCode,
    teacherName,
    roomLabel,
    updatedByUid: 'official_master_2026',
    updatedAt: null,
  };
}

export const OFFICIAL_MASTER_TIMETABLES: Partial<Record<BatchId, TimetableSlotDoc[]>> = {
  // ---------------------------------------------------------------------------
  // B.A. B.Ed. — Integrated Arts & Education Stream (w.e.f. 30/11/26)
  // ---------------------------------------------------------------------------
  BA_BED: [
    // Monday (1)
    makeSlot('BA_BED', 1, '10:30', '11:30', 'EIE', 'JD', 'EIE'),
    makeSlot('BA_BED', 1, '11:30', '12:30', 'UI', 'SDS', 'UI'),
    makeSlot('BA_BED', 1, '12:30', '13:30', 'L-1 PRACTICUM', 'PN/UB', 'L-1'),
    makeSlot('BA_BED', 1, '14:30', '15:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 1, '15:30', '16:30', 'SEMINAR', 'ALL SUBJECT TEACHERS', 'CO-CURRICULAR'),
    makeSlot('BA_BED', 1, '16:30', '17:00', 'SEMINAR', 'ALL SUBJECT TEACHERS', 'CO-CURRICULAR'),
    // Tuesday (2)
    makeSlot('BA_BED', 2, '10:30', '11:30', 'EIE', 'P.SAHOO', 'EIE'),
    makeSlot('BA_BED', 2, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 2, '12:30', '13:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 2, '14:30', '15:30', 'UI', 'JD', 'UI'),
    makeSlot('BA_BED', 2, '15:30', '16:30', 'GEO-PRACTICAL / LIBRARY', '', 'CO-CURRICULAR'),
    makeSlot('BA_BED', 2, '16:30', '17:00', 'GARDENING', 'JD', 'CO-CURRICULAR'),
    // Wednesday (3)
    makeSlot('BA_BED', 3, '10:30', '11:30', 'L-1 PRACTICUM', 'PN/UB', 'L-1'),
    makeSlot('BA_BED', 3, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 3, '12:30', '13:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 3, '14:30', '15:30', 'UI', 'RB', 'UI'),
    makeSlot('BA_BED', 3, '15:30', '16:30', 'MNR-1', '', 'MNR'),
    makeSlot('BA_BED', 3, '16:30', '17:00', 'MM (MENTOR MENTEE)', 'P.SAHOO', 'CO-CURRICULAR'),
    // Thursday (4)
    makeSlot('BA_BED', 4, '10:30', '11:30', 'L-1', 'PN/UB', 'L-1'),
    makeSlot('BA_BED', 4, '11:30', '12:30', 'UI-PRACTICUM', 'P.SAHOO', 'UI'),
    makeSlot('BA_BED', 4, '12:30', '13:30', 'EIE', 'JD', 'EIE'),
    makeSlot('BA_BED', 4, '14:30', '15:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 4, '15:30', '16:30', 'GD (GROUP DISCUSSION)', 'JD/P.SAHOO', 'CO-CURRICULAR'),
    makeSlot('BA_BED', 4, '16:30', '17:00', 'GARDENING', 'P.SAHOO', 'CO-CURRICULAR'),
    // Friday (5)
    makeSlot('BA_BED', 5, '10:30', '11:30', 'L-1', 'PN/UB', 'L-1'),
    makeSlot('BA_BED', 5, '11:30', '12:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 5, '12:30', '13:30', 'EIE', 'P.SAHOO', 'EIE'),
    makeSlot('BA_BED', 5, '14:30', '15:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BA_BED', 5, '15:30', '16:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BA_BED', 5, '16:30', '17:00', 'HEALTH & PHYSICAL EDUCATION', 'SP', 'CO-CURRICULAR'),
    // Saturday (6)
    makeSlot('BA_BED', 6, '10:30', '11:30', 'L-1', 'PN/UB', 'L-1'),
    makeSlot('BA_BED', 6, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BA_BED', 6, '12:30', '13:30', 'GEO-PRACTICAL / LIBRARY', '', 'CO-CURRICULAR'),
    makeSlot('BA_BED', 6, '14:30', '15:30', 'EIE', 'P.SAHOO', 'EIE'),
    makeSlot('BA_BED', 6, '15:30', '16:30', 'MNR-1', '', 'MNR'),
    makeSlot('BA_BED', 6, '16:30', '17:00', 'GD (GROUP DISCUSSION)', 'JD', 'CO-CURRICULAR'),
  ],

  // ---------------------------------------------------------------------------
  // B.Com. B.Ed. — Integrated Commerce & Education Stream (w.e.f. 30/11/26)
  // ---------------------------------------------------------------------------
  BCOM_BED: [
    // Monday (1)
    makeSlot('BCOM_BED', 1, '10:30', '11:30', 'EIE', 'SDS', 'EIE'),
    makeSlot('BCOM_BED', 1, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 1, '12:30', '13:30', 'L-1 PRACTICUM', 'MS/UB', 'L-1'),
    makeSlot('BCOM_BED', 1, '14:30', '15:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 1, '15:30', '16:30', 'UI', 'RB', 'UI'),
    makeSlot('BCOM_BED', 1, '16:30', '17:00', 'LIBRARY', 'SDS/RB', 'CO-CURRICULAR'),
    // Tuesday (2)
    makeSlot('BCOM_BED', 2, '10:30', '11:30', 'EIE-PRACTICUM', 'SDS', 'EIE'),
    makeSlot('BCOM_BED', 2, '11:30', '12:30', 'UI', 'SDS', 'UI'),
    makeSlot('BCOM_BED', 2, '12:30', '13:30', 'EIE', 'RB', 'EIE'),
    makeSlot('BCOM_BED', 2, '14:30', '15:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 2, '15:30', '16:30', 'LIBRARY', '', 'CO-CURRICULAR'),
    makeSlot('BCOM_BED', 2, '16:30', '17:00', 'LIBRARY', '', 'CO-CURRICULAR'),
    // Wednesday (3)
    makeSlot('BCOM_BED', 3, '10:30', '11:30', 'L-1 PRACTICUM', 'MS/UB', 'L-1'),
    makeSlot('BCOM_BED', 3, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 3, '12:30', '13:30', 'UI-PRACTICUM', 'JD', 'UI'),
    makeSlot('BCOM_BED', 3, '14:30', '15:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 3, '15:30', '16:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BCOM_BED', 3, '16:30', '17:00', 'GARDENING', 'SKN/RD/SDS/RB/P.SAHU/MS', 'CO-CURRICULAR'),
    // Thursday (4)
    makeSlot('BCOM_BED', 4, '10:30', '11:30', 'L-1', 'MS/UB', 'L-1'),
    makeSlot('BCOM_BED', 4, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 4, '12:30', '13:30', 'UI-PRACTICUM', 'P.SAHOO', 'UI'),
    makeSlot('BCOM_BED', 4, '14:30', '15:30', 'EIE-PRACTICUM', 'RB', 'EIE'),
    makeSlot('BCOM_BED', 4, '15:30', '17:00', 'SEMINAR', 'SKN/RD/SDS/RB/P.SAHU/MS', 'CO-CURRICULAR'),
    // Friday (5)
    makeSlot('BCOM_BED', 5, '10:30', '11:30', 'L-1', 'MS/UB', 'L-1'),
    makeSlot('BCOM_BED', 5, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 5, '12:30', '13:30', 'MM (MENTOR MENTEE)', 'SDS/RB', 'CO-CURRICULAR'),
    makeSlot('BCOM_BED', 5, '14:30', '15:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BCOM_BED', 5, '15:30', '16:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BCOM_BED', 5, '16:30', '17:00', 'HEALTH & PHYSICAL EDUCATION', 'SP', 'CO-CURRICULAR'),
    // Saturday (6)
    makeSlot('BCOM_BED', 6, '10:30', '11:30', 'L-1', 'MS/UB', 'L-1'),
    makeSlot('BCOM_BED', 6, '11:30', '12:30', 'EIE', 'RB', 'EIE'),
    makeSlot('BCOM_BED', 6, '12:30', '13:30', 'GD (GROUP DISCUSSION)', 'ALL SUBJECT TEACHER', 'CO-CURRICULAR'),
    makeSlot('BCOM_BED', 6, '14:30', '15:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BCOM_BED', 6, '15:30', '16:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BCOM_BED', 6, '16:30', '17:00', 'GARDENING', 'SDS/RB', 'CO-CURRICULAR'),
  ],

  // ---------------------------------------------------------------------------
  // B.Sc. B.Ed. — Integrated Science & Education Stream (w.e.f. 30/11/26)
  // ---------------------------------------------------------------------------
  BSC_BED: [
    // Monday (1)
    makeSlot('BSC_BED', 1, '10:30', '11:30', 'EIE', 'P.SAHOO', 'EIE'),
    makeSlot('BSC_BED', 1, '11:30', '12:30', 'UI', 'P.SAHOO', 'UI'),
    makeSlot('BSC_BED', 1, '12:30', '13:30', 'L-1 PRACTICUM', 'SB/UB', 'L-1'),
    makeSlot('BSC_BED', 1, '14:30', '15:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 1, '15:30', '16:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BSC_BED', 1, '16:30', '17:00', 'GARDENING', 'SDS/RB', 'CO-CURRICULAR'),
    // Tuesday (2)
    makeSlot('BSC_BED', 2, '10:30', '12:30', 'MNR-1 (PRACTICAL)', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BSC_BED', 2, '12:30', '13:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 2, '14:30', '15:30', 'EIE', 'SDS', 'EIE'),
    makeSlot('BSC_BED', 2, '15:30', '16:30', 'SEMINAR', 'ALL SUBJECT TEACHERS', 'CO-CURRICULAR'),
    makeSlot('BSC_BED', 2, '16:30', '17:00', 'HEALTH & PHYSICAL EDUCATION', 'SP', 'CO-CURRICULAR'),
    // Wednesday (3)
    makeSlot('BSC_BED', 3, '10:30', '11:30', 'L-1 PRACTICUM', 'SB/UB', 'L-1'),
    makeSlot('BSC_BED', 3, '11:30', '12:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 3, '12:30', '13:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 3, '14:30', '15:30', 'MNR-1', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BSC_BED', 3, '15:30', '16:30', 'EIE', 'RB', 'EIE'),
    makeSlot('BSC_BED', 3, '16:30', '17:00', 'SEMINAR', 'PPR/MP/PN/HN/SB/MM/SD/PRT', 'CO-CURRICULAR'),
    // Thursday (4)
    makeSlot('BSC_BED', 4, '10:30', '11:30', 'L-1', 'SB/UB', 'L-1'),
    makeSlot('BSC_BED', 4, '11:30', '13:30', 'MAJ-2.1 (PRACTICAL)', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 4, '14:30', '15:30', 'UI', 'SDS', 'UI'),
    makeSlot('BSC_BED', 4, '15:30', '16:30', 'EIE', 'RB', 'EIE'),
    makeSlot('BSC_BED', 4, '16:30', '17:00', 'LIBRARY', 'JD', 'CO-CURRICULAR'),
    // Friday (5)
    makeSlot('BSC_BED', 5, '10:30', '11:30', 'L-1', 'SB/UB', 'L-1'),
    makeSlot('BSC_BED', 5, '11:30', '13:30', 'MAJ-2.2 (PRACTICAL)', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 5, '14:30', '15:30', 'MAJ-2.1', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 5, '15:30', '17:00', 'EIE-PRACTICUM', 'RB', 'EIE'),
    // Saturday (6)
    makeSlot('BSC_BED', 6, '10:30', '11:30', 'L-1', 'SB/UB', 'L-1'),
    makeSlot('BSC_BED', 6, '11:30', '12:30', 'EIE', 'JD', 'EIE'),
    makeSlot('BSC_BED', 6, '12:30', '13:30', 'UI', 'JD', 'UI'),
    makeSlot('BSC_BED', 6, '14:30', '15:30', 'MNR', 'ALL SUBJECT TEACHERS', 'MNR'),
    makeSlot('BSC_BED', 6, '15:30', '16:30', 'MAJ-2.2', 'ALL SUBJECT TEACHERS', 'MAJ'),
    makeSlot('BSC_BED', 6, '16:30', '17:00', 'GARDENING', 'P.SAHOO', 'CO-CURRICULAR'),
  ],
};

export interface OfficialStreamSubject {
  name: string;
  code: string;
  defaultTeacher: string;
  group: 'core' | 'other';
}

export const OFFICIAL_STREAM_SUBJECTS: Partial<Record<BatchId, OfficialStreamSubject[]>> = {
  // B.Sc. B.Ed. — Integrated Science & Education Stream
  BSC_BED: [
    {
      name: 'Evolution of Indian Education (EIE)',
      code: 'EIE',
      defaultTeacher: 'P.SAHOO, SDS, RB, JD',
      group: 'core',
    },
    {
      name: 'Understanding India (UI)',
      code: 'UI',
      defaultTeacher: 'P.SAHOO, SDS, JD',
      group: 'core',
    },
    {
      name: 'Major-2.1',
      code: 'MAJ-2.1',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Major-2.2',
      code: 'MAJ-2.2',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Minor-1',
      code: 'MNR-1',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Language-1',
      code: 'L-1',
      defaultTeacher: 'SB/UB',
      group: 'core',
    },
    {
      name: 'Seminar',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'ALL SUBJECT TEACHERS; PPR/MP/PN/HN/SB/MM/SD/PRT',
      group: 'other',
    },
    {
      name: 'Gardening',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'SDS/RB, P.SAHOO',
      group: 'other',
    },
    {
      name: 'Health & Physical Education',
      code: 'HPE',
      defaultTeacher: 'SP',
      group: 'other',
    },
    {
      name: 'Library',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'JD',
      group: 'other',
    },
  ],

  // B.Com. B.Ed. — Integrated Commerce & Education Stream
  BCOM_BED: [
    {
      name: 'Evolution of Indian Education (EIE)',
      code: 'EIE',
      defaultTeacher: 'SDS, RB',
      group: 'core',
    },
    {
      name: 'Understanding India (UI)',
      code: 'UI',
      defaultTeacher: 'SDS, RB, JD, P.SAHOO',
      group: 'core',
    },
    {
      name: 'Major-2.1',
      code: 'MAJ-2.1',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Major-2.2',
      code: 'MAJ-2.2',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Minor-1',
      code: 'MNR-1',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Language-1',
      code: 'L-1',
      defaultTeacher: 'MS/UB',
      group: 'core',
    },
    {
      name: 'Seminar',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'SKN/RD/SDS/RB/P.SAHU/MS',
      group: 'other',
    },
    {
      name: 'Gardening',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'SKN/RD/SDS/RB/P.SAHU/MS',
      group: 'other',
    },
    {
      name: 'Library',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'SDS/RB',
      group: 'other',
    },
    {
      name: 'MM (Mentor-Mentee)',
      code: 'MM',
      defaultTeacher: 'SDS/RB',
      group: 'other',
    },
    {
      name: 'GD (Group Discussion)',
      code: 'GD',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'other',
    },
    {
      name: 'Health & Physical Education',
      code: 'HPE',
      defaultTeacher: 'SP',
      group: 'other',
    },
  ],

  // B.A. B.Ed. — Integrated Arts & Education Stream
  BA_BED: [
    {
      name: 'Evolution of Indian Education (EIE)',
      code: 'EIE',
      defaultTeacher: 'JD, P.SAHOO',
      group: 'core',
    },
    {
      name: 'Understanding India (UI)',
      code: 'UI',
      defaultTeacher: 'SDS, JD, RB, P.SAHOO',
      group: 'core',
    },
    {
      name: 'Major-2.1',
      code: 'MAJ-2.1',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Major-2.2',
      code: 'MAJ-2.2',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Minor-1',
      code: 'MNR-1',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'core',
    },
    {
      name: 'Language-1',
      code: 'L-1',
      defaultTeacher: 'PN/UB',
      group: 'core',
    },
    {
      name: 'Seminar',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'ALL SUBJECT TEACHERS',
      group: 'other',
    },
    {
      name: 'Geo-Practical / Library',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'Departmental / TBA',
      group: 'other',
    },
    {
      name: 'Gardening',
      code: 'CO-CURRICULAR',
      defaultTeacher: 'JD, P.SAHOO',
      group: 'other',
    },
    {
      name: 'MM (Mentor-Mentee)',
      code: 'MM',
      defaultTeacher: 'P.SAHOO',
      group: 'other',
    },
    {
      name: 'GD (Group Discussion)',
      code: 'GD',
      defaultTeacher: 'JD, P.SAHOO',
      group: 'other',
    },
    {
      name: 'Health & Physical Education',
      code: 'HPE',
      defaultTeacher: 'SP',
      group: 'other',
    },
  ],
};

export function deriveDefaultSubjectsForBatch(batch: BatchId): SubjectDoc[] {
  return (OFFICIAL_STREAM_SUBJECTS[batch] || []).map((sub, idx) => ({
    id: `default_sub_${batch}_${idx + 1}`,
    batch,
    name: sub.name,
    code: sub.code,
    defaultTeacher: sub.defaultTeacher,
    createdByUid: 'official_master_2026',
    createdAt: null,
    updatedAt: null,
  }));
}

