import React, {useEffect, useState} from 'react';
import {motion} from 'motion/react';
import {BellRing, CalendarClock, Check, Minus, Plus, Sparkles, X} from 'lucide-react';
import {
  BATCH_LABEL_MAP,
  formatTime24To12,
  SESSION_TAG_META,
  type BatchId,
  type BatchRoomDoc,
  type ClassroomDoc,
  type ClassSessionDoc,
  type SessionTag,
  type SubjectDoc,
  type TimetableSlotDoc,
} from '../types';

const STUDENT_PRESETS = [15, 25, 35, 50, 65];
const ALL_TAGS: SessionTag[] = [
  'regular',
  'lab',
  'quiz',
  'room_change',
  'cancelled',
  'free_period',
];

interface TeacherArrivedSheetProps {
  isOpen: boolean;
  mode: 'create' | 'volunteer';
  batch: BatchId;
  existingSession?: ClassSessionDoc | null;
  suggestedSlot?: TimetableSlotDoc | null;
  subjects: SubjectDoc[];
  classrooms: ClassroomDoc[];
  batchRooms: BatchRoomDoc[];
  onOpenProposeRooms?: () => void;
  onClose: () => void;
  onSubmit: (payload: {
    subjectName: string;
    subjectCode: string;
    teacherName: string;
    roomLabel: string;
    approxStudents: number;
    tags: SessionTag[];
    note: string;
    attendanceStarted: boolean;
  }) => Promise<void>;
}

export const TeacherArrivedSheet: React.FC<TeacherArrivedSheetProps> = ({
  isOpen,
  mode,
  batch,
  existingSession,
  suggestedSlot,
  subjects,
  classrooms,
  batchRooms,
  onOpenProposeRooms,
  onClose,
  onSubmit,
}) => {
  const [subjectName, setSubjectName] = useState('');
  const [subjectCode, setSubjectCode] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [roomLabel, setRoomLabel] = useState('');
  const [approxStudents, setApproxStudents] = useState(30);
  const [tags, setTags] = useState<SessionTag[]>(['regular']);
  const [note, setNote] = useState('');
  const [attendanceStarted, setAttendanceStarted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (mode === 'volunteer' && existingSession) {
      setSubjectName(existingSession.subjectName);
      setSubjectCode(existingSession.subjectCode);
      setTeacherName(existingSession.teacherName);
      setRoomLabel(existingSession.roomLabel);
      setApproxStudents(existingSession.approxStudents || 25);
      setTags(existingSession.tags.length > 0 ? existingSession.tags : ['regular']);
      setNote(existingSession.note);
      setAttendanceStarted(existingSession.attendanceStarted);
    } else {
      setSubjectName(suggestedSlot?.subjectName || '');
      setSubjectCode(suggestedSlot?.subjectCode || '');
      setTeacherName(suggestedSlot?.teacherName || '');
      setRoomLabel(suggestedSlot?.roomLabel || '');
      setApproxStudents(30);
      setTags(['regular']);
      setNote('');
      setAttendanceStarted(false);
    }
  }, [isOpen, mode, existingSession, suggestedSlot]);

  if (!isOpen) return null;

  const applySuggestedSlot = () => {
    if (!suggestedSlot) return;
    setSubjectName(suggestedSlot.subjectName);
    setSubjectCode(suggestedSlot.subjectCode);
    setTeacherName(suggestedSlot.teacherName);
    setRoomLabel(suggestedSlot.roomLabel);
  };

  const handleSelectSubject = (selectedName: string) => {
    setSubjectName(selectedName);
    const matched = subjects.find((s) => s.name === selectedName);
    if (matched) {
      setSubjectCode(matched.code);
      if (matched.defaultTeacher) {
        setTeacherName(matched.defaultTeacher);
      }
    }
  };

  const toggleTag = (tag: SessionTag) => {
    setTags((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((t) => t !== tag);
      }
      return [...prev, tag].slice(0, 6);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        subjectName: subjectName.trim(),
        subjectCode: subjectCode.trim(),
        teacherName: teacherName.trim(),
        roomLabel: roomLabel.trim(),
        approxStudents,
        tags,
        note: note.trim(),
        attendanceStarted,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save class update.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4">
      <motion.div
        initial={{opacity: 0, y: 28}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="glass-card-elevated w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 sm:p-6"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/20 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-emerald-400">
              {BATCH_LABEL_MAP[batch]}
            </p>
            <h2 className="mt-0.5 text-xl font-bold text-white">
              {mode === 'create' ? 'Teacher Has Arrived' : 'Volunteer & Update Class'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-white/60 hover:bg-white/10 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === 'create' && suggestedSlot && (
          <div className="mt-4 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                  <CalendarClock className="h-3.5 w-3.5" />
                  <span>Scheduled right now from timetable</span>
                </p>
                <p className="mt-1 text-sm font-bold text-white truncate">
                  {suggestedSlot.subjectName}
                </p>
                <p className="mt-0.5 text-xs text-white/65 font-mono tabular-nums">
                  {formatTime24To12(suggestedSlot.startTime)} – {formatTime24To12(suggestedSlot.endTime)}
                  {suggestedSlot.roomLabel ? ` · ${suggestedSlot.roomLabel}` : ''}
                  {suggestedSlot.teacherName ? ` · ${suggestedSlot.teacherName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={applySuggestedSlot}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Use Slot</span>
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Subject Picker */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-white/70">
                Subject (optional — anyone can volunteer to name it)
              </label>
              {subjectName && (
                <button
                  type="button"
                  onClick={() => {
                    setSubjectName('');
                    setSubjectCode('');
                  }}
                  className="text-xs text-white/50 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {subjects.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {subjects.slice(0, 12).map((sub) => {
                  const active = subjectName === sub.name;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleSelectSubject(sub.name)}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10'
                      }`}
                    >
                      {sub.name}
                    </button>
                  );
                })}
              </div>
            )}

            <input
              type="text"
              maxLength={80}
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder={
                subjects.length > 0
                  ? 'Or type a custom subject / leave blank for volunteer'
                  : 'Leave blank to let a classmate volunteer, or type subject name'
              }
              className="mt-2 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
            />
          </div>

          {/* Classroom & Teacher Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-white/70">Classroom / Room No.</label>
                {onOpenProposeRooms && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProposeRooms();
                    }}
                    className="text-[11px] font-semibold text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    + Propose Multiple Rooms
                  </button>
                )}
              </div>
              {(batchRooms.length > 0 || classrooms.length > 0) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {batchRooms.slice(0, 10).map((room) => {
                    const displayLabel = room.subjectGroup
                      ? `${room.name} (${room.subjectGroup})`
                      : room.name;
                    const active = roomLabel === room.name || roomLabel === displayLabel;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => {
                          setRoomLabel(room.name);
                          if (room.subjectGroup && !note) {
                            setNote(room.subjectGroup);
                          }
                        }}
                        className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs transition ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <span className="font-mono font-semibold">{room.name}</span>
                        {room.subjectGroup ? (
                          <span className="ml-1.5 text-[10px] text-white/55">
                            · {room.subjectGroup}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                  {classrooms.slice(0, 8).map((room) => {
                    const active = roomLabel === room.name;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => setRoomLabel(room.name)}
                        className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-mono transition ${
                          active
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10'
                        }`}
                      >
                        {room.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                type="text"
                maxLength={40}
                value={roomLabel}
                onChange={(e) => setRoomLabel(e.target.value)}
                placeholder="e.g. Room 204 or Physics Lab"
                className="mt-2 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-white/70">Teacher Name (optional)</label>
              <input
                type="text"
                maxLength={60}
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="e.g. Prof. S. Mishra"
                className="mt-2 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Approximate Student Count */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-white/70">
                Approx. students in class
              </label>
              <span className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                ~{approxStudents} students
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-xl border border-white/12 bg-white/[0.04]">
                <button
                  type="button"
                  onClick={() => setApproxStudents((n) => Math.max(0, n - 5))}
                  className="flex h-11 w-11 items-center justify-center text-white/70 hover:text-white"
                  aria-label="Decrease student count"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={approxStudents}
                  onChange={(e) =>
                    setApproxStudents(Math.max(0, Math.min(300, Number(e.target.value) || 0)))
                  }
                  className="w-16 bg-transparent text-center font-mono text-sm font-bold text-white tabular-nums focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setApproxStudents((n) => Math.min(300, n + 5))}
                  className="flex h-11 w-11 items-center justify-center text-white/70 hover:text-white"
                  aria-label="Increase student count"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              {STUDENT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setApproxStudents(preset)}
                  className={`min-h-[40px] rounded-xl border px-3 text-xs font-mono tabular-nums transition ${
                    approxStudents === preset
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10'
                  }`}
                >
                  ~{preset}
                </button>
              ))}
            </div>
          </div>

          {/* Status Tags */}
          <div>
            <label className="text-xs font-medium text-white/70">Class status tags</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALL_TAGS.map((tag) => {
                const selected = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                      selected
                        ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10'
                    }`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                    <span>{SESSION_TAG_META[tag].label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Short Room Note */}
          <div>
            <label className="text-xs font-medium text-white/70">Quick room note (optional)</label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Shifted to 2nd floor lab, bring practical notebook"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
            />
          </div>

          {mode === 'create' && (
            <label className="flex min-h-[48px] cursor-pointer items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
              <span className="text-sm font-medium text-rose-200">
                Attendance / roll call already started
              </span>
              <input
                type="checkbox"
                checked={attendanceStarted}
                onChange={(e) => setAttendanceStarted(e.target.checked)}
                className="h-5 w-5 accent-rose-500"
              />
            </label>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] rounded-xl border border-white/12 bg-white/[0.04] px-5 text-sm font-semibold text-white/80 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              <BellRing className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Broadcasting...'
                  : mode === 'create'
                    ? 'Notify Batch Now'
                    : 'Save Class Update'}
              </span>
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
