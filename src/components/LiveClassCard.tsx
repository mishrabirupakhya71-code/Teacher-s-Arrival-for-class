import React, {useEffect, useState} from 'react';
import {motion} from 'motion/react';
import {
  AlertOctagon,
  BellElectric,
  CheckCircle2,
  Edit3,
  Flag,
  Lock,
  LogOut,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  formatClockTime,
  formatElapsed,
  SESSION_TAG_META,
  timestampToDate,
  type ClassSessionDoc,
  type VoteType,
} from '../types';

interface LiveClassCardProps {
  session: ClassSessionDoc;
  userVote: VoteType | null;
  isAdmin: boolean;
  canInteract: boolean;
  busyAction: string | null;
  scheduledEndLabel?: string | null;
  onConfirm: (session: ClassSessionDoc) => Promise<void>;
  onFlagFalseAlarm: (session: ClassSessionDoc) => Promise<void>;
  onToggleAttendance: (session: ClassSessionDoc) => Promise<void>;
  onVolunteerEdit: (session: ClassSessionDoc) => void;
  onEndClass: (session: ClassSessionDoc) => Promise<void>;
  onAdminDismiss: (session: ClassSessionDoc) => Promise<void>;
}

const LiveElapsedClock: React.FC<{startedDate: Date | null}> = React.memo(({startedDate}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) {
        setNowMs(Date.now());
      }
    };
    const handleVisibility = () => {
      if (!document.hidden) {
        setNowMs(Date.now());
      }
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return <>{formatElapsed(startedDate, null, nowMs)}</>;
});

export const LiveClassCard: React.FC<LiveClassCardProps> = ({
  session,
  userVote,
  isAdmin,
  canInteract,
  busyAction,
  scheduledEndLabel,
  onConfirm,
  onFlagFalseAlarm,
  onToggleAttendance,
  onVolunteerEdit,
  onEndClass,
  onAdminDismiss,
}) => {
  const startedDate = timestampToDate(session.startedAt);
  const attendanceDate = timestampToDate(session.attendanceStartedAt);
  const isUnnamed = !session.subjectName.trim();
  const isBusy = busyAction === session.id;

  return (
    <motion.div
      initial={{opacity: 0, y: 10}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.2}}
      className={`glass-card-elevated rounded-2xl p-5 sm:p-6 ${
        session.attendanceStarted
          ? 'ring-1 ring-rose-500/50'
          : 'ring-1 ring-emerald-400/25'
      }`}
    >
      {/* Urgent Attendance Banner */}
      {session.attendanceStarted && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-rose-200">
          <div className="flex items-center gap-2.5">
            <BellElectric className="h-5 w-5 text-rose-400 shrink-0" />
            <div>
              <p className="text-sm font-bold text-rose-100">
                Attendance / Roll Call Started
              </p>
              <p className="text-xs text-rose-200/80">
                Flagged by {session.attendanceStartedByName || 'classmate'}
                {attendanceDate ? ` at ${formatClockTime(attendanceDate)}` : ''}
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-rose-300">URGENT</span>
        </div>
      )}

      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/60">
            <span className="font-semibold text-emerald-400">Live Now</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Arrived {formatClockTime(startedDate)}
            </span>
            {session.tags.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300">
                  {session.tags.map((t) => SESSION_TAG_META[t]?.label || t).join(' / ')}
                </span>
              </>
            )}
          </div>

          {isUnnamed ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h3 className="text-xl sm:text-2xl font-bold text-white/90">
                Class in Progress (Unnamed)
              </h3>
              {canInteract && (
                <button
                  type="button"
                  onClick={() => onVolunteerEdit(session)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Volunteer to Name Class</span>
                </button>
              )}
            </div>
          ) : (
            <h3 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {session.subjectName}
              {session.subjectCode ? (
                <span className="ml-2 text-base font-mono font-medium text-white/50">
                  {session.subjectCode}
                </span>
              ) : null}
            </h3>
          )}

          {/* Unboxed clean metadata row */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-white/70">
            <span className="font-mono text-white/90">
              {session.roomLabel || 'Room not set'}
            </span>
            <span aria-hidden="true" className="text-white/30">·</span>
            <span className="font-mono tabular-nums">
              ~{session.approxStudents} students
            </span>
            {session.teacherName && (
              <>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span>{session.teacherName}</span>
              </>
            )}
          </div>

          {session.note && (
            <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white/80">
              {session.note}
            </p>
          )}
        </div>

        {/* Live Running Elapsed Timer */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-right shrink-0">
          <p className="text-xs text-white/55">Elapsed</p>
          <p className="mt-0.5 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            <LiveElapsedClock startedDate={startedDate} />
          </p>
          {scheduledEndLabel && (
            <p className="mt-1 font-mono text-[11px] text-white/50 tabular-nums">
              Auto-ends {scheduledEndLabel}
            </p>
          )}
        </div>
      </div>

      {/* Attribution & Peer Trust Line */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5 text-xs text-white/60">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Reported by <strong className="text-white/90 font-medium">{session.reportedByName}</strong>
          </span>
          {session.namedByName && session.namedByName !== session.reportedByName && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Named by <strong className="text-white/90 font-medium">{session.namedByName}</strong>
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <span className="text-emerald-400">{session.confirmCount} confirmed</span>
          {session.falseAlarmCount > 0 && (
            <span className="text-rose-400">{session.falseAlarmCount}/3 flags</span>
          )}
        </div>
      </div>

      {/* Interactive Action Bar (>= 44px touch targets) — Restricted to batch members & admins */}
      {canInteract ? (
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isBusy || userVote !== null}
            onClick={() => void onConfirm(session)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
              userVote === 'confirm'
                ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{userVote === 'confirm' ? 'Confirmed' : 'Confirm Teacher Here'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onToggleAttendance(session)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
              session.attendanceStarted
                ? 'border-rose-400/50 bg-rose-500/25 text-rose-200 hover:bg-rose-500/35'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
            }`}
          >
            <ShieldAlert className="h-4 w-4" />
            <span>{session.attendanceStarted ? 'Clear Attendance Flag' : 'Attendance Started'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onVolunteerEdit(session)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-4 text-xs sm:text-sm font-semibold text-white/85 transition hover:bg-white/10 whitespace-nowrap"
          >
            <Edit3 className="h-4 w-4" />
            <span>{isUnnamed ? 'Name Class' : 'Update Details'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onEndClass(session)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 text-xs sm:text-sm font-semibold text-sky-300 transition hover:bg-sky-500/20 whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            <span>Class Ended</span>
          </button>

          <button
            type="button"
            disabled={isBusy || userVote !== null}
            onClick={() => void onFlagFalseAlarm(session)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition whitespace-nowrap ${
              userVote === 'false_alarm'
                ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                : 'border-white/12 bg-white/[0.03] text-white/60 hover:border-rose-400/40 hover:text-rose-300 disabled:opacity-45'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            <span>{userVote === 'false_alarm' ? 'Flagged' : 'False Alarm'}</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onAdminDismiss(session)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 whitespace-nowrap"
              title="Admin dismiss as false alarm"
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              <span>Admin Dismiss</span>
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white/55">
          <Lock className="h-3.5 w-3.5 shrink-0 text-white/45" />
          <span>View-only mode · Only registered members of this batch can update or verify this class.</span>
        </div>
      )}
    </motion.div>
  );
};

interface SessionRowProps {
  session: ClassSessionDoc;
  isAdmin: boolean;
  onAdminDelete?: (session: ClassSessionDoc) => Promise<void>;
}

export const SessionHistoryRow: React.FC<SessionRowProps> = ({
  session,
  isAdmin,
  onAdminDelete,
}) => {
  const started = timestampToDate(session.startedAt);
  const ended = timestampToDate(session.endedAt);

  const statusText =
    session.status === 'live'
      ? 'Live'
      : session.status === 'false_alarm'
        ? 'False Alarm'
        : 'Ended';

  const statusClass =
    session.status === 'live'
      ? 'text-emerald-400'
      : session.status === 'false_alarm'
        ? 'text-rose-400'
        : 'text-white/55';

  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] py-3.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-white/55">
          <span className={`font-semibold ${statusClass}`}>{statusText}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {formatClockTime(started)}
            {ended ? ` – ${formatClockTime(ended)}` : ''}
          </span>
          {session.attendanceStarted && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-rose-400 font-medium">Roll Call</span>
            </>
          )}
        </div>

        <p className="mt-1 text-sm sm:text-base font-semibold text-white truncate">
          {session.subjectName || 'Unnamed Class'}
        </p>

        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/60">
          <span className="font-mono">{session.roomLabel || 'No room'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">~{session.approxStudents} students</span>
          {session.tags.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{session.tags.map((t) => SESSION_TAG_META[t]?.label || t).join(', ')}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>by {session.reportedByName}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right font-mono text-xs text-white/60 tabular-nums">
          <p className="text-white/85 font-semibold">
            {ended ? formatElapsed(started, ended) : 'Running'}
          </p>
          <p className="text-emerald-400/90">{session.confirmCount}✓</p>
        </div>
        {isAdmin && onAdminDelete && (
          <button
            type="button"
            onClick={() => void onAdminDelete(session)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white/40 hover:bg-rose-500/15 hover:text-rose-300"
            aria-label="Delete session record"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};
