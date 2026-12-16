import React, {useEffect, useMemo, useState} from 'react';
import {
  BellRing,
  CalendarDays,
  Clock,
  Download,
  FileText,
  Grid3X3,
  List,
  MapPin,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BATCH_LABEL_MAP,
  DAY_LABELS,
  formatTime24To12,
  getTodayDayOfWeek1to6,
  isSlotWithinArrivalWindow,
  timeToMinutes,
  type BatchId,
  type TimetableSlotDoc,
} from '../types';
import {
  CATEGORY_STYLES,
  classifyCourseCategory,
  MASTER_TIMETABLE_META,
  OFFICIAL_TIMETABLE_PDFS,
} from '../data/masterTimetables';

interface TimetableViewProps {
  batch: BatchId;
  homeBatch: BatchId;
  universityName?: string;
  slots: TimetableSlotDoc[];
  usingCloudOverride: boolean;
  isAdmin: boolean;
  canTriggerArrival: boolean;
  busySlotId?: string | null;
  onTriggerFromSlot: (slot: TimetableSlotDoc) => void;
  onQuickTriggerFromSlot?: (slot: TimetableSlotDoc) => void;
  onOpenAdminScanner: () => void;
}

const PERIOD_STARTS = MASTER_TIMETABLE_META.periods.map((p) => p.startTime);
const PERIOD_ENDS = MASTER_TIMETABLE_META.periods.map((p) => p.endTime);

interface GridCell {
  slot: TimetableSlotDoc | null;
  colSpan: number;
  durationBadge?: string;
}

function buildDayRowCells(daySlots: TimetableSlotDoc[]): {
  morning: GridCell[];
  afternoon: GridCell[];
} {
  const buildHalf = (startIdx: number, endIdx: number): GridCell[] => {
    const cells: GridCell[] = [];
    let idx = startIdx;
    while (idx <= endIdx) {
      const pStart = PERIOD_STARTS[idx];
      const match = daySlots.find((s) => s.startTime === pStart);
      if (match) {
        let span = 1;
        while (
          idx + span <= endIdx &&
          timeToMinutes(match.endTime) > timeToMinutes(PERIOD_ENDS[idx + span - 1])
        ) {
          span += 1;
        }
        const mins = timeToMinutes(match.endTime) - timeToMinutes(match.startTime);
        const durationBadge =
          mins === 120 ? '2 HRS' : mins === 90 ? '1.5 HRS' : undefined;
        cells.push({slot: match, colSpan: span, durationBadge});
        idx += span;
      } else {
        cells.push({slot: null, colSpan: 1});
        idx += 1;
      }
    }
    return cells;
  };

  return {
    morning: buildHalf(0, 2),
    afternoon: buildHalf(3, 5),
  };
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  batch,
  homeBatch,
  universityName,
  slots,
  usingCloudOverride,
  isAdmin,
  canTriggerArrival,
  busySlotId,
  onTriggerFromSlot,
  onQuickTriggerFromSlot,
  onOpenAdminScanner,
}) => {
  const todayDay = getTodayDayOfWeek1to6();
  const [selectedDay, setSelectedDay] = useState<number>(todayDay);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'day'>(() =>
    OFFICIAL_TIMETABLE_PDFS[batch] ? 'grid' : 'day'
  );
  const [showPdfModal, setShowPdfModal] = useState(false);

  const officialPdf = OFFICIAL_TIMETABLE_PDFS[batch];

  const daySlots = useMemo(() => {
    return slots
      .filter((s) => s.dayOfWeek === selectedDay)
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  }, [slots, selectedDay]);

  const countsByDay = useMemo(() => {
    const map: Record<number, number> = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0};
    slots.forEach((s) => {
      map[s.dayOfWeek] = (map[s.dayOfWeek] || 0) + 1;
    });
    return map;
  }, [slots]);

  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) {
        setNowTick(Date.now());
      }
    };
    const handleVisibility = () => {
      if (!document.hidden) {
        setNowTick(Date.now());
      }
    };
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const now = new Date(nowTick);
  const actualDay = now.getDay();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const isActualToday = actualDay === selectedDay;

  const isSlotLiveNow = (slot: TimetableSlotDoc) => {
    if (actualDay !== slot.dayOfWeek) return false;
    const startM = timeToMinutes(slot.startTime);
    const endM = timeToMinutes(slot.endTime);
    return nowMins >= startM && nowMins <= endM;
  };

  return (
    <div className="space-y-6">
      {/* Official Header Banner */}
      <div className="glass-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-400">
              {universityName || MASTER_TIMETABLE_META.institution} · {BATCH_LABEL_MAP[batch]}
            </p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-white">
              {officialPdf ? MASTER_TIMETABLE_META.title : 'Weekly Timetable'}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-white/60">
              {officialPdf?.streamSubtitle || BATCH_LABEL_MAP[batch]} · {MASTER_TIMETABLE_META.reference}
            </p>
            {usingCloudOverride && (
              <p className="mt-1 text-xs text-sky-400">
                Showing admin-updated custom schedule for {BATCH_LABEL_MAP[batch]}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {officialPdf && (
              <>
                <button
                  type="button"
                  onClick={() => setShowPdfModal(true)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 text-xs font-semibold text-white/85 transition hover:bg-white/10 whitespace-nowrap"
                >
                  <FileText className="h-4 w-4 text-sky-400" />
                  <span>Original PDF</span>
                </button>

                <a
                  href={officialPdf.url}
                  download
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 text-xs font-semibold text-white/85 transition hover:bg-white/10 whitespace-nowrap"
                >
                  <Download className="h-4 w-4 text-emerald-400" />
                  <span>Download</span>
                </a>
              </>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdminScanner}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 whitespace-nowrap"
              >
                <Upload className="h-4 w-4" />
                <span>Edit / Replace</span>
              </button>
            )}
          </div>
        </div>

        {/* View Toggle & Legend Row */}
        <div className="mt-5 flex flex-col md:flex-row md:items-center justify-between gap-4 border-t border-white/10 pt-4">
          {/* Course Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-white/70">
            {officialPdf && MASTER_TIMETABLE_META.legend.map((item) => {
              const style = CATEGORY_STYLES[item.category];
              return (
                <div key={item.code} className="flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-sm ${style.swatch} shrink-0`} />
                  <span className="font-semibold text-white/90">{item.code}</span>
                  <span className="text-white/50 hidden sm:inline">({item.label})</span>
                </div>
              );
            })}
          </div>

          {/* Segmented Layout Switcher */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 self-start md:self-auto shrink-0">
            {officialPdf && <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                layoutMode === 'grid'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              <span>Master Grid</span>
            </button>}
            <button
              type="button"
              onClick={() => setLayoutMode('day')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                layoutMode === 'day'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Day View</span>
            </button>
          </div>
        </div>
      </div>

      {/* MODE 1: FULL MASTER WEEKLY GRID (Mon-Sat with Prayer & Lunch Break) */}
      {layoutMode === 'grid' && (
        <div className="glass-card rounded-2xl p-4 sm:p-5 overflow-hidden">
          <p className="mb-3 text-xs text-white/55">
            {canTriggerArrival ? (
              <>
                Tap any class period to pre-fill a{' '}
                <strong className="text-white/85">Teacher Arrived</strong> alert. Scroll horizontally
                on narrow phones.
              </>
            ) : (
              <>
                Viewing <strong className="text-white/85">{BATCH_LABEL_MAP[batch]}</strong>{' '}
                timetable in read-only mode. Switch back to{' '}
                <strong className="text-emerald-300">{BATCH_LABEL_MAP[homeBatch]}</strong> to report
                teacher arrivals.
              </>
            )}
          </p>
          <div className="overflow-x-auto pb-2">
            <table className="w-full min-w-[980px] border-separate border-spacing-1.5 text-left">
              <thead>
                <tr className="text-[11px] font-mono text-white/65">
                  <th className="w-16 rounded-xl bg-white/[0.06] px-2.5 py-2.5 text-center font-sans font-bold text-white">
                    DAY
                  </th>
                  <th className="w-14 rounded-xl bg-white/[0.04] px-1.5 py-2.5 text-center text-[10px]">
                    10:15
                    <br />
                    10:30
                  </th>
                  {MASTER_TIMETABLE_META.periods.slice(0, 3).map((p) => (
                    <th
                      key={p.label}
                      className="rounded-xl bg-white/[0.06] px-3 py-2.5 text-center text-white/90"
                    >
                      {p.label}
                    </th>
                  ))}
                  <th className="w-14 rounded-xl bg-white/[0.04] px-1.5 py-2.5 text-center text-[10px]">
                    1:30
                    <br />
                    2:30
                  </th>
                  {MASTER_TIMETABLE_META.periods.slice(3, 6).map((p) => (
                    <th
                      key={p.label}
                      className="rounded-xl bg-white/[0.06] px-3 py-2.5 text-center text-white/90"
                    >
                      {p.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3, 4, 5, 6].map((dayNum, rowIdx) => {
                  const rowSlots = slots
                    .filter((s) => s.dayOfWeek === dayNum)
                    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
                  const {morning, afternoon} = buildDayRowCells(rowSlots);
                  const isTodayRow = actualDay === dayNum;

                  return (
                    <tr key={dayNum}>
                      {/* Day Label */}
                      <td
                        className={`rounded-xl border px-2.5 py-3 text-center font-bold text-xs ${
                          isTodayRow
                            ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                            : 'border-white/10 bg-white/[0.04] text-white/85'
                        }`}
                      >
                        <div>{DAY_LABELS[dayNum].short.toUpperCase()}</div>
                        {isTodayRow && (
                          <div className="mt-0.5 text-[10px] font-medium text-emerald-300">
                            Today
                          </div>
                        )}
                      </td>

                      {/* Prayer Vertical Column (spans all 6 rows) */}
                      {rowIdx === 0 && (
                        <td
                          rowSpan={6}
                          className="rounded-xl border border-white/10 bg-slate-950/90 px-1 text-center align-middle"
                        >
                          <div className="[writing-mode:vertical-rl] rotate-180 mx-auto font-mono text-[11px] font-semibold tracking-[0.28em] text-white/60">
                            PRAYER
                          </div>
                        </td>
                      )}

                      {/* Morning Periods (10:30 - 1:30) */}
                      {morning.map((cell, cIdx) => {
                        if (!cell.slot) {
                          return (
                            <td
                              key={`m-${dayNum}-${cIdx}`}
                              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-center text-xs text-white/25"
                            >
                              —
                            </td>
                          );
                        }
                        const slot = cell.slot;
                        const cat = classifyCourseCategory(slot.subjectName, slot.subjectCode);
                        const style = CATEGORY_STYLES[cat];
                        const liveNow = isSlotLiveNow(slot);
                        const canTriggerThisSlot =
                          canTriggerArrival && isSlotWithinArrivalWindow(slot, now);

                        return (
                          <td key={slot.id} colSpan={cell.colSpan} className="p-0 align-top">
                            <button
                              type="button"
                              disabled={!canTriggerThisSlot}
                              onClick={() => canTriggerThisSlot && onTriggerFromSlot(slot)}
                              className={`flex h-full min-h-[84px] w-full flex-col justify-between rounded-xl border p-2.5 text-left transition ${style.cardBg} ${style.border} ${
                                liveNow ? 'ring-2 ring-emerald-400' : ''
                              } ${!canTriggerThisSlot ? 'cursor-default' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <span
                                  className={`text-xs font-bold leading-snug ${style.titleText}`}
                                >
                                  {slot.subjectName}
                                </span>
                                {cell.durationBadge && (
                                  <span className="shrink-0 font-mono text-[10px] font-semibold text-white/80">
                                    {cell.durationBadge}
                                  </span>
                                )}
                              </div>
                              <div className="mt-2 flex items-center justify-between gap-2 text-[10px]">
                                <span className={`truncate ${style.subText}`}>
                                  {slot.teacherName || '—'}
                                </span>
                                {slot.roomLabel && (
                                  <span className="shrink-0 font-mono text-white/70">
                                    {slot.roomLabel}
                                  </span>
                                )}
                              </div>
                            </button>
                          </td>
                        );
                      })}

                      {/* Lunch Break Vertical Column (spans all 6 rows) */}
                      {rowIdx === 0 && (
                        <td
                          rowSpan={6}
                          className="rounded-xl border border-white/10 bg-slate-950/90 px-1 text-center align-middle"
                        >
                          <div className="[writing-mode:vertical-rl] rotate-180 mx-auto font-mono text-[11px] font-semibold tracking-[0.26em] text-white/60">
                            LUNCH BREAK
                          </div>
                        </td>
                      )}

                      {/* Afternoon Periods (2:30 - 5:00) */}
                      {afternoon.map((cell, cIdx) => {
                        if (!cell.slot) {
                          return (
                            <td
                              key={`a-${dayNum}-${cIdx}`}
                              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-center text-xs text-white/25"
                            >
                              —
                            </td>
                          );
                        }
                        const slot = cell.slot;
                        const cat = classifyCourseCategory(slot.subjectName, slot.subjectCode);
                        const style = CATEGORY_STYLES[cat];
                        const liveNow = isSlotLiveNow(slot);
                        const canTriggerThisSlot =
                          canTriggerArrival && isSlotWithinArrivalWindow(slot, now);

                        return (
                          <td key={slot.id} colSpan={cell.colSpan} className="p-0 align-top">
                            <button
                              type="button"
                              disabled={!canTriggerThisSlot}
                              onClick={() => canTriggerThisSlot && onTriggerFromSlot(slot)}
                              className={`flex h-full min-h-[84px] w-full flex-col justify-between rounded-xl border p-2.5 text-left transition ${style.cardBg} ${style.border} ${
                                liveNow ? 'ring-2 ring-emerald-400' : ''
                              } ${!canTriggerThisSlot ? 'cursor-default' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <span
                                  className={`text-xs font-bold leading-snug ${style.titleText}`}
                                >
                                  {slot.subjectName}
                                </span>
                                {cell.durationBadge && (
                                  <span className="shrink-0 font-mono text-[10px] font-semibold text-white/80">
                                    {cell.durationBadge}
                                  </span>
                                )}
                              </div>
                              <div className="mt-2 flex items-center justify-between gap-2 text-[10px]">
                                <span className={`truncate ${style.subText}`}>
                                  {slot.teacherName || '—'}
                                </span>
                                {slot.roomLabel && (
                                  <span className="shrink-0 font-mono text-white/70">
                                    {slot.roomLabel}
                                  </span>
                                )}
                              </div>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODE 2: DAY-BY-DAY MOBILE-FRIENDLY SCHEDULE */}
      {layoutMode === 'day' && (
        <div className="space-y-4">
          <div className="grid grid-cols-6 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5">
            {[1, 2, 3, 4, 5, 6].map((dayNum) => {
              const active = selectedDay === dayNum;
              const isToday = actualDay === dayNum;
              return (
                <button
                  key={dayNum}
                  type="button"
                  onClick={() => setSelectedDay(dayNum)}
                  className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                      : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span>{DAY_LABELS[dayNum].short}</span>
                  <span
                    className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                      active ? 'text-slate-900/80' : isToday ? 'text-emerald-400' : 'text-white/40'
                    }`}
                  >
                    {countsByDay[dayNum]} cls
                  </span>
                </button>
              );
            })}
          </div>

          <div className="glass-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-emerald-400" />
                <h3 className="text-base font-bold text-white">
                  {DAY_LABELS[selectedDay].full}
                  {isActualToday ? ' (Today)' : ''}
                </h3>
              </div>
              <span className="font-mono text-xs text-white/55 tabular-nums">
                10:15 AM – 5:00 PM · {daySlots.length} periods
              </span>
            </div>

            {/* Prayer Row */}
            <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-4 py-2.5 text-xs text-white/60">
              <span className="font-mono tabular-nums">10:15 AM – 10:30 AM</span>
              <span className="font-semibold text-white/80">Morning Prayer</span>
            </div>

            <div className="divide-y divide-white/[0.07] mt-2">
              {daySlots.map((slot, index) => {
                const startM = timeToMinutes(slot.startTime);
                const endM = timeToMinutes(slot.endTime);
                const isCurrent = isSlotLiveNow(slot);
                const cat = classifyCourseCategory(slot.subjectName, slot.subjectCode);
                const style = CATEGORY_STYLES[cat];
                const prevSlot = index > 0 ? daySlots[index - 1] : null;
                const showLunchBefore =
                  startM >= timeToMinutes('14:30') &&
                  (!prevSlot || timeToMinutes(prevSlot.endTime) <= timeToMinutes('13:30'));

                return (
                  <React.Fragment key={slot.id}>
                    {showLunchBefore && (
                      <div className="my-2 flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-4 py-2.5 text-xs text-white/60">
                        <span className="font-mono tabular-nums">1:30 PM – 2:30 PM</span>
                        <span className="font-semibold text-white/80">Lunch Break</span>
                      </div>
                    )}
                    <div
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4 ${
                        isCurrent ? 'bg-emerald-500/[0.08] -mx-3 px-3 rounded-xl' : ''
                      }`}
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <div className="w-24 shrink-0 font-mono text-xs tabular-nums">
                          <p className={isCurrent ? 'font-bold text-emerald-400' : 'text-white/85'}>
                            {formatTime24To12(slot.startTime)}
                          </p>
                          <p className="text-white/45">{formatTime24To12(slot.endTime)}</p>
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`h-2.5 w-2.5 rounded-sm ${style.swatch} shrink-0`} />
                            <p className="text-base font-bold text-white truncate">
                              {slot.subjectName}
                            </p>
                            <span className="text-xs text-white/50">{style.label}</span>
                            {isCurrent && (
                              <span className="text-xs font-semibold text-emerald-400">
                                · Current Slot
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
                            {slot.teacherName && (
                              <span className="inline-flex items-center gap-1">
                                <UserCheck className="h-3.5 w-3.5 text-white/40" />
                                {slot.teacherName}
                              </span>
                            )}
                            {slot.roomLabel && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <MapPin className="h-3.5 w-3.5 text-white/40" />
                                {slot.roomLabel}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Clock className="h-3.5 w-3.5 text-white/40" />
                              {Math.max(15, endM - startM)} min
                            </span>
                          </div>
                        </div>
                      </div>

                      {canTriggerArrival && isSlotWithinArrivalWindow(slot, now) && (
                        <button
                          type="button"
                          disabled={Boolean(busySlotId)}
                          onClick={() =>
                            onQuickTriggerFromSlot
                              ? onQuickTriggerFromSlot(slot)
                              : onTriggerFromSlot(slot)
                          }
                          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap"
                        >
                          <BellRing className="h-3.5 w-3.5" />
                          <span>
                            {busySlotId === slot.id ? 'Starting Class...' : 'Teacher Arrived'}
                          </span>
                        </button>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Official PDF Viewer Modal */}
      {showPdfModal && officialPdf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6">
          <div className="glass-card-elevated flex h-[88dvh] w-full max-w-5xl flex-col rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
              <div>
                <p className="text-sm font-bold text-white">
                  Official Timetable PDF · {BATCH_LABEL_MAP[batch]}
                </p>
                <p className="text-xs text-white/55">{MASTER_TIMETABLE_META.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={officialPdf.url}
                  download
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download PDF</span>
                </a>
                <button
                  type="button"
                  onClick={() => setShowPdfModal(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-white/65 hover:bg-white/10 hover:text-white"
                  aria-label="Close PDF preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <iframe
              src={officialPdf.url}
              title={`Official ${BATCH_LABEL_MAP[batch]} Timetable PDF`}
              className="h-full w-full flex-1 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};
