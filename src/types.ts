import type {Timestamp} from 'firebase/firestore';

export type BatchId = string;
export type SessionStatus = 'live' | 'ended' | 'false_alarm';
export type SessionTag =
  | 'regular'
  | 'quiz'
  | 'lab'
  | 'room_change'
  | 'cancelled'
  | 'free_period';
export type VoteType = 'confirm' | 'false_alarm';
export type RoomApprovalStatus = 'pending' | 'approved' | 'rejected';

export const OWNER_ADMIN_EMAIL = 'mishrabirupakhya71@gmail.com';

export interface BatchMeta {
  id: BatchId;
  label: string;
  tagline: string;
  gradient: string;
}

const DEFAULT_BATCH_LIST: BatchMeta[] = [
  {
    id: 'BSC_BED',
    label: 'B.Sc. B.Ed.',
    tagline: 'Science & Education',
    gradient: 'from-emerald-500 to-teal-500',
  },
  {
    id: 'BCOM_BED',
    label: 'B.Com. B.Ed.',
    tagline: 'Commerce & Education',
    gradient: 'from-sky-500 to-indigo-500',
  },
  {
    id: 'BA_BED',
    label: 'B.A. B.Ed.',
    tagline: 'Arts & Education',
    gradient: 'from-amber-500 to-orange-500',
  },
];

function loadBatchList(): BatchMeta[] {
  const configured = import.meta.env.VITE_GROUPS?.trim();
  if (!configured) return DEFAULT_BATCH_LIST;

  let groups: unknown;
  try {
    groups = JSON.parse(configured);
  } catch {
    throw new Error('VITE_GROUPS must be a valid JSON array of group objects.');
  }
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error('VITE_GROUPS must contain at least one group.');
  }

  const seenIds = new Set<string>();
  return groups.map((group: unknown, index: number) => {
    if (!group || typeof group !== 'object') {
      throw new Error(`VITE_GROUPS entry ${index + 1} must be an object.`);
    }
    const item = group as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const tagline = typeof item.tagline === 'string' ? item.tagline.trim() : '';
    const gradient =
      typeof item.gradient === 'string' && item.gradient.trim()
        ? item.gradient.trim()
        : 'from-emerald-500 to-teal-500';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !label || label.length > 80) {
      throw new Error(`VITE_GROUPS entry ${index + 1} needs a valid id and label (max 80 chars).`);
    }
    if (tagline.length > 120 || gradient.length > 120) {
      throw new Error(`VITE_GROUPS entry ${index + 1} has a tagline or gradient that is too long.`);
    }
    const normalizedId = id.toUpperCase();
    if (seenIds.has(normalizedId)) {
      throw new Error(`VITE_GROUPS contains duplicate group id "${id}".`);
    }
    seenIds.add(normalizedId);
    return {id, label, tagline, gradient};
  });
}

export const BATCH_LIST = loadBatchList();
const BUILT_IN_BATCH_LABELS: Record<BatchId, string> = Object.fromEntries(
  DEFAULT_BATCH_LIST.map(({id, label}) => [id, label])
);
const configuredBatchLabels: Record<string, string> = Object.fromEntries(
  BATCH_LIST.map(({id, label}) => [id, label])
);
const registeredBatchLabels = new Map<string, string>();

export const BATCH_LABEL_MAP: Record<BatchId, string> = new Proxy(configuredBatchLabels, {
  get(labels, batch: string) {
    return labels[batch] || BUILT_IN_BATCH_LABELS[batch] || registeredBatchLabels.get(batch) || batch;
  },
});

export function registerBatchLabel(batch: BatchId, label: string): void {
  if (batch && label.trim()) registeredBatchLabels.set(batch, label.trim());
}

export function isBuiltInBatch(batch: BatchId): boolean {
  return Object.prototype.hasOwnProperty.call(BUILT_IN_BATCH_LABELS, batch);
}

export function isConfiguredBatch(batch: BatchId): boolean {
  return BATCH_LIST.some((group) => group.id === batch);
}

export const INSTITUTION_NAME =
  import.meta.env.VITE_INSTITUTION_NAME?.trim() || 'Berhampur University';
export const DEPARTMENT_NAME =
  import.meta.env.VITE_DEPARTMENT_NAME?.trim() || 'School of Education';
export const INSTITUTION_LABEL = `${DEPARTMENT_NAME}, ${INSTITUTION_NAME}`;
export interface UniversitySetup {
  universityName: string;
  departmentName: string;
  branchName: string;
  cohortName: string;
}

export interface BatchInstitutionDoc extends UniversitySetup {
  id: BatchId;
  universityId: string;
  departmentId: string;
  branchId: string;
  ownerUid: string;
  active: boolean;
}

export const SESSION_TAG_META: Record<
  SessionTag,
  {label: string; tone: 'neutral' | 'emerald' | 'amber' | 'rose' | 'sky'}
> = {
  regular: {label: 'Regular Lecture', tone: 'emerald'},
  lab: {label: 'Lab Session', tone: 'sky'},
  quiz: {label: 'Quiz / Test', tone: 'amber'},
  room_change: {label: 'Room Changed', tone: 'amber'},
  cancelled: {label: 'Cancelled', tone: 'rose'},
  free_period: {label: 'Free Period', tone: 'neutral'},
};

export const DAY_LABELS: Record<number, {full: string; short: string}> = {
  1: {full: 'Monday', short: 'Mon'},
  2: {full: 'Tuesday', short: 'Tue'},
  3: {full: 'Wednesday', short: 'Wed'},
  4: {full: 'Thursday', short: 'Thu'},
  5: {full: 'Friday', short: 'Fri'},
  6: {full: 'Saturday', short: 'Sat'},
};

export interface UserPrivateDoc {
  uid: string;
  displayName: string;
  email: string;
  batch: BatchId;
  universityId?: string;
  universityName?: string;
  departmentId?: string;
  departmentName?: string;
  branchId?: string;
  branchName?: string;
  cohortName?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserPublicDoc {
  uid: string;
  displayName: string;
  batch: BatchId;
  universityId?: string;
  updatedAt?: Timestamp | null;
}

export interface AdminDoc {
  uid: string;
  displayName: string;
  email: string;
  grantedByUid: string;
  grantedAt?: Timestamp | null;
}

export interface AdminEmailGrantDoc {
  email: string;
  note: string;
  grantedByUid: string;
  grantedByEmail: string;
  grantedAt?: Timestamp | null;
}

export interface ClassroomDoc {
  id: string;
  name: string;
  location: string;
  capacity: number;
  active: boolean;
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface BatchRoomDoc {
  id: string;
  batch: BatchId;
  name: string;
  subjectGroup: string;
  location: string;
  capacity: number;
  status: RoomApprovalStatus;
  proposedByUid: string;
  proposedByName: string;
  approvedByUid: string;
  approvedByName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SubjectDoc {
  id: string;
  batch: BatchId;
  name: string;
  code: string;
  defaultTeacher: string;
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TimetableSlotDoc {
  id: string;
  batch: BatchId;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomLabel: string;
  updatedByUid: string;
  updatedAt?: Timestamp | null;
}

export interface ParsedTimetableDraftSlot {
  tempId: string;
  batch: BatchId;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomLabel: string;
}

export interface ClassSessionDoc {
  id: string;
  batch: BatchId;
  status: SessionStatus;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomLabel: string;
  approxStudents: number;
  tags: SessionTag[];
  note: string;
  attendanceStarted: boolean;
  attendanceStartedAt?: Timestamp | null;
  attendanceStartedByName: string;
  namedByUid: string;
  namedByName: string;
  reportedByUid: string;
  reportedByName: string;
  startedAt?: Timestamp | null;
  endedAt?: Timestamp | null;
  endedByName: string;
  updatedAt?: Timestamp | null;
  confirmCount: number;
  falseAlarmCount: number;
}

export interface SessionVoteDoc {
  voterUid: string;
  voterName: string;
  voteType: VoteType;
  createdAt?: Timestamp | null;
}

export interface NotificationPrefs {
  browserAlertsEnabled: boolean;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
}

export function timestampToDate(ts?: Timestamp | null): Date | null {
  if (!ts) return null;
  return typeof ts.toDate === 'function' ? ts.toDate() : null;
}

export function isSameLocalDay(date: Date, refDate = new Date()): boolean {
  return (
    date.getFullYear() === refDate.getFullYear() &&
    date.getMonth() === refDate.getMonth() &&
    date.getDate() === refDate.getDate()
  );
}

export function formatClockTime(date: Date | null): string {
  if (!date) return 'Just now';
  return date.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
}

export function formatShortDateTime(date: Date | null): string {
  if (!date) return 'Just now';
  if (isSameLocalDay(date)) {
    return `Today · ${formatClockTime(date)}`;
  }
  const dayStr = date.toLocaleDateString([], {month: 'short', day: 'numeric'});
  return `${dayStr} · ${formatClockTime(date)}`;
}

export function formatTime24To12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${period}`;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatElapsed(
  startDate: Date | null,
  endDate?: Date | null,
  nowMs = Date.now()
): string {
  if (!startDate) return '00:00';
  const endMs = endDate ? endDate.getTime() : nowMs;
  const totalSec = Math.max(0, Math.floor((endMs - startDate.getTime()) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getTodayDayOfWeek1to6(now = new Date()): number {
  const day = now.getDay();
  return day === 0 ? 1 : day;
}

export function isSlotWithinArrivalWindow(
  slot: TimetableSlotDoc,
  now = new Date()
): boolean {
  if (now.getDay() !== slot.dayOfWeek) return false;
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const startMins = timeToMinutes(slot.startTime);
  const endMins = timeToMinutes(slot.endTime);
  return nowMins >= startMins - 15 && nowMins <= endMins;
}

export function findScheduledPeriodEndForSession(
  session: ClassSessionDoc,
  slots: TimetableSlotDoc[],
  now = new Date()
): {endDate: Date; endTimeLabel: string; endedByLabel: string} | null {
  const startedAt = timestampToDate(session.startedAt);
  if (!startedAt) return null;

  // If the live session is from an earlier calendar day, close it immediately
  if (!isSameLocalDay(startedAt, now) && now.getTime() > startedAt.getTime()) {
    const endOfStartDay = new Date(
      startedAt.getFullYear(),
      startedAt.getMonth(),
      startedAt.getDate(),
      23,
      59,
      0,
      0
    );
    return {
      endDate: endOfStartDay,
      endTimeLabel: 'end of day',
      endedByLabel: 'Auto-ended (Timetable)',
    };
  }

  const startDay = startedAt.getDay();
  const startedMins = startedAt.getHours() * 60 + startedAt.getMinutes();
  const daySlots = slots
    .filter((s) => s.dayOfWeek === startDay)
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  if (daySlots.length === 0) return null;

  const candidateSlots = daySlots.filter((slot) => {
    const sStart = timeToMinutes(slot.startTime);
    const sEnd = timeToMinutes(slot.endTime);
    return startedMins >= sStart - 15 && startedMins <= sEnd;
  });

  if (candidateSlots.length === 0) return null;

  const sessionSub = session.subjectName.trim().toLowerCase();
  const sessionCode = session.subjectCode.trim().toLowerCase();

  let matched: TimetableSlotDoc | undefined;

  // Priority 1: Exact subject/code match among active window slots
  if (sessionSub || sessionCode) {
    matched = candidateSlots.find((slot) => {
      const slotSub = slot.subjectName.trim().toLowerCase();
      const slotCode = slot.subjectCode.trim().toLowerCase();
      return (
        (sessionSub && slotSub === sessionSub) ||
        (sessionCode && slotCode && slotCode === sessionCode)
      );
    });
  }

  // Priority 2: Closest slot startTime (handles unnamed or split-room custom subject names)
  if (!matched) {
    matched = [...candidateSlots].sort(
      (a, b) =>
        Math.abs(timeToMinutes(a.startTime) - startedMins) -
        Math.abs(timeToMinutes(b.startTime) - startedMins)
    )[0];
  }

  const [endH, endM] = matched.endTime.split(':').map(Number);
  const endDate = new Date(
    startedAt.getFullYear(),
    startedAt.getMonth(),
    startedAt.getDate(),
    endH || 0,
    endM || 0,
    0,
    0
  );
  const endTimeLabel = formatTime24To12(matched.endTime);

  return {
    endDate,
    endTimeLabel,
    endedByLabel: `Auto-ended (${endTimeLabel})`,
  };
}

export function findCurrentOrUpcomingSlot(
  slots: TimetableSlotDoc[],
  now = new Date()
): {
  current: TimetableSlotDoc | null;
  next: TimetableSlotDoc | null;
  minutesUntilNext: number | null;
} {
  const jsDay = now.getDay();
  if (jsDay === 0) {
    return {current: null, next: null, minutesUntilNext: null};
  }
  const todaySlots = slots
    .filter((s) => s.dayOfWeek === jsDay)
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const nowMins = now.getHours() * 60 + now.getMinutes();
  let current: TimetableSlotDoc | null = null;
  let next: TimetableSlotDoc | null = null;

  for (const slot of todaySlots) {
    const start = timeToMinutes(slot.startTime);
    const end = timeToMinutes(slot.endTime);
    if (nowMins >= start - 15 && nowMins <= end) {
      current = slot;
    } else if (start > nowMins && !next) {
      next = slot;
    }
  }

  return {
    current,
    next,
    minutesUntilNext: next ? timeToMinutes(next.startTime) - nowMins : null,
  };
}

function normalizeBatchToken(raw: string | null | undefined): BatchId | null {
  const token = (raw || '').trim();
  const canonical = token.toUpperCase().replace(/[^A-Z0-9_]/g, '');
  if (canonical === 'BSC_BED' || canonical === 'BSCBED' || canonical === 'BSC') return 'BSC_BED';
  if (canonical === 'BCOM_BED' || canonical === 'BCOMBED' || canonical === 'BCOM') return 'BCOM_BED';
  if (canonical === 'BA_BED' || canonical === 'BABED' || canonical === 'BA') return 'BA_BED';
  const configuredGroup = BATCH_LIST.find((batch) => batch.id.toUpperCase() === token.toUpperCase());
  if (configuredGroup) return configuredGroup.id;
  return /^[a-zA-Z0-9_-]{1,128}$/.test(token) ? token : null;
}

export function parseBatchFromQuery(search?: string): BatchId | null {
  if (typeof window === 'undefined' && !search) return null;

  // 1. Query string (?join=BSC_BED or ?batch=BSC_BED)
  const queryStr = search ?? window.location.search;
  if (queryStr) {
    const params = new URLSearchParams(queryStr);
    const fromQuery = normalizeBatchToken(params.get('join') || params.get('batch'));
    if (fromQuery) return fromQuery;
  }

  if (typeof window === 'undefined') return null;

  // 2. Pathname (/join/BSC_BED or /register/BSC_BED)
  const pathMatch = window.location.pathname.match(/\/(?:join|register)\/([^/?#]+)/i);
  if (pathMatch?.[1]) {
    const fromPath = normalizeBatchToken(decodeURIComponent(pathMatch[1]));
    if (fromPath) return fromPath;
  }

  // 3. Hash fragment (#join=BSC_BED, #batch=BSC_BED, #/join/BSC_BED)
  const hash = window.location.hash.replace(/^#/, '');
  if (hash) {
    const hashPathMatch = hash.match(/(?:^|\/)(?:join|register)\/([^/?#&]+)/i);
    if (hashPathMatch?.[1]) {
      const fromHashPath = normalizeBatchToken(decodeURIComponent(hashPathMatch[1]));
      if (fromHashPath) return fromHashPath;
    }
    const hashParams = new URLSearchParams(hash.includes('=') ? hash : `join=${hash}`);
    const fromHash = normalizeBatchToken(hashParams.get('join') || hashParams.get('batch'));
    if (fromHash) return fromHash;
  }

  return null;
}

export function getShareableAppOrigin(customOrigin?: string): string {
  const trimmed = (customOrigin || '').trim().replace(/\/+$/, '');
  if (trimmed && /^https?:\/\/[^/\s]+/i.test(trimmed)) {
    return trimmed;
  }
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  // AI Studio dev preview URLs (ais-dev-*) are private to the editor; convert to the public shared preview URL (ais-pre-*)
  if (/^https:\/\/ais-dev-/i.test(origin)) {
    return origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  }
  return origin;
}

export function buildBatchInviteUrl(batch: BatchId, customOrigin?: string): string {
  const origin = getShareableAppOrigin(customOrigin);
  return `${origin}/?join=${encodeURIComponent(batch)}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for cross-origin iframes (e.g. preview frames)
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}


