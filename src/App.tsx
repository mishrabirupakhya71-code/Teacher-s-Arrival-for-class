import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {motion} from 'motion/react';
import {
  Bell,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Clock,
  DoorOpen,
  ExternalLink,
  History,
  Lock,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {auth, db, googleProvider, handleFirestoreError, OperationType} from './lib/firebase';
import {
  adminDeleteSession,
  adminDismissSession,
  castSessionVote,
  checkIsUserAdmin,
  createUniversitySetup,
  deleteBatchRoom,
  endLiveSession,
  fetchUserPrivate,
  fetchBatchInstitution,
  getUserVoteForSession,
  proposeBatchRooms,
  toggleAttendanceAlert,
  triggerTeacherArrived,
  upsertUserRecords,
  volunteerUpdateSession,
} from './lib/firestoreService';
import {
  dispatchClassNotification,
  getBrowserNotificationPermission,
  isAndroidDevice,
  isEmbeddedIframe,
  loadNotificationPrefs,
  queryNotificationPermission,
  requestBrowserNotificationPermission,
  saveNotificationPrefs,
  subscribeNotificationPermission,
} from './lib/notifications';
import {
  BATCH_LABEL_MAP,
  BATCH_LIST,
  findCurrentOrUpcomingSlot,
  findScheduledPeriodEndForSession,
  formatShortDateTime,
  formatTime24To12,
  getShareableAppOrigin,
  isSameLocalDay,
  isBuiltInBatch,
  isConfiguredBatch,
  isSlotWithinArrivalWindow,
  parseBatchFromQuery,
  registerBatchLabel,
  timeToMinutes,
  timestampToDate,
  type BatchId,
  type BatchRoomDoc,
  type ClassroomDoc,
  type ClassSessionDoc,
  type NotificationPrefs,
  type SessionTag,
  type SubjectDoc,
  type TimetableSlotDoc,
  type UserPrivateDoc,
  type VoteType,
} from './types';
import {BatchOnboarding, SignInScreen, UniversitySetupScreen} from './components/AuthGate';
import {LiveClassCard, SessionHistoryRow} from './components/LiveClassCard';
import {StatsCard} from './components/StatsCard';
import {TeacherArrivedSheet} from './components/TeacherArrivedSheet';
import {ProposeRoomsModal} from './components/ProposeRoomsModal';
import {TimetableView} from './components/TimetableView';
import {NotificationSettingsView} from './components/NotificationSettingsView';
import {AdminPanel} from './components/AdminPanel';
import {
  OfflineIndicator,
  PWAInstallButton,
  PWAInstallPopup,
} from './components/PWAInstallButton';
import {
  deriveDefaultSubjectsForBatch,
  OFFICIAL_MASTER_TIMETABLES,
} from './data/masterTimetables';

const JOIN_BATCH_STORAGE_KEY = 'classbell_join_batch_v1';
const JOIN_BATCH_EXPIRY_MS = 30 * 60 * 1000;

function readStoredInvitedBatch(): BatchId | null {
  try {
    const raw =
      window.sessionStorage.getItem(JOIN_BATCH_STORAGE_KEY) ||
      window.localStorage.getItem(JOIN_BATCH_STORAGE_KEY);
    if (!raw) return null;
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(raw)) return raw;
    const parsed = JSON.parse(raw) as {batch?: string; ts?: number};
    if (
      parsed &&
      typeof parsed.batch === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(parsed.batch) &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts < JOIN_BATCH_EXPIRY_MS
    ) {
      return (
        BATCH_LIST.find((batch) => batch.id.toUpperCase() === parsed.batch?.toUpperCase())?.id ||
        parsed.batch
      );
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeStoredInvitedBatch(batch: BatchId | null) {
  try {
    if (!batch) {
      window.sessionStorage.removeItem(JOIN_BATCH_STORAGE_KEY);
      window.localStorage.removeItem(JOIN_BATCH_STORAGE_KEY);
      return;
    }
    const payload = JSON.stringify({batch, ts: Date.now()});
    window.sessionStorage.setItem(JOIN_BATCH_STORAGE_KEY, payload);
    window.localStorage.setItem(JOIN_BATCH_STORAGE_KEY, payload);
  } catch {
    // ignore storage errors
  }
}

function cleanInviteFromUrl() {
  try {
    const hasQuery =
      window.location.search.includes('join=') || window.location.search.includes('batch=');
    const hasPath = /\/(?:join|register)\//i.test(window.location.pathname);
    const hasHash = /join=|batch=|\/(?:join|register)\//i.test(window.location.hash);
    if (hasQuery || hasPath || hasHash) {
      window.history.replaceState({}, '', '/');
    }
  } catch {
    // ignore history errors
  }
}

type AppView = 'dashboard' | 'timetable' | 'alerts' | 'admin';

interface LiveBannerToast {
  id: string;
  title: string;
  body: string;
  urgent: boolean;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserPrivateDoc | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savingOnboarding, setSavingOnboarding] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [chooseBuiltInBatch, setChooseBuiltInBatch] = useState(false);

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [activeBatch, setActiveBatch] = useState<BatchId>(BATCH_LIST[0].id);

  // Batch invite link captured from URL (?join=..., #join=..., or /join/...)
  const [invitedBatch, setInvitedBatch] = useState<BatchId | null>(() => {
    const fromUrl = parseBatchFromQuery();
    if (fromUrl) {
      writeStoredInvitedBatch(fromUrl);
      return fromUrl;
    }
    return readStoredInvitedBatch();
  });

  // Real-time Firestore state for activeBatch
  const [sessions, setSessions] = useState<ClassSessionDoc[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [timetableSlots, setTimetableSlots] = useState<TimetableSlotDoc[]>([]);
  const [subjects, setSubjects] = useState<SubjectDoc[]>([]);
  const [classrooms, setClassrooms] = useState<ClassroomDoc[]>([]);
  const [approvedBatchRooms, setApprovedBatchRooms] = useState<BatchRoomDoc[]>([]);
  const [myProposedRooms, setMyProposedRooms] = useState<BatchRoomDoc[]>([]);
  const [adminAllBatchRooms, setAdminAllBatchRooms] = useState<BatchRoomDoc[]>([]);
  const [voteMap, setVoteMap] = useState<Record<string, VoteType | null>>({});

  // Interactive UI state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<'create' | 'volunteer'>('create');
  const [editingSession, setEditingSession] = useState<ClassSessionDoc | null>(null);
  const [slotOverrideForSheet, setSlotOverrideForSheet] = useState<TimetableSlotDoc | null>(null);
  const [proposeRoomsOpen, setProposeRoomsOpen] = useState(false);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [quickTriggerSlotId, setQuickTriggerSlotId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [roomsRefreshKey, setRoomsRefreshKey] = useState(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Battery-friendly clock: only tick while tab is visible, and sync immediately on wake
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
    const timer = window.setInterval(tick, 15000);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Track session IDs already being auto-ended so we never fire duplicate writes
  const autoEndingIdsRef = useRef<Set<string>>(new Set());

  // Notification state
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const prefsRef = useRef<NotificationPrefs>(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);
  const [notifPermission, setNotifPermission] = useState(() =>
    getBrowserNotificationPermission()
  );
  const [enablingNotif, setEnablingNotif] = useState(false);
  const [notifHelperText, setNotifHelperText] = useState<string | null>(null);
  const [notifIframeBlocked, setNotifIframeBlocked] = useState(() => isEmbeddedIframe());
  const [bannerToast, setBannerToast] = useState<LiveBannerToast | null>(null);

  const batchOptions = useMemo(
    () =>
      userProfile?.universityId
        ? [
            {
              id: userProfile.batch,
              label: userProfile.cohortName || BATCH_LABEL_MAP[userProfile.batch],
              tagline: userProfile.branchName || 'Your registered cohort',
              gradient: 'from-emerald-500 to-teal-500',
            },
          ]
        : BATCH_LIST,
    [userProfile]
  );

  useEffect(() => {
    return subscribeNotificationPermission((next) => {
      setNotifPermission(next);
      if (next === 'granted') {
        setNotifHelperText(null);
        setNotifIframeBlocked(false);
      }
    });
  }, []);

  const hydratedHomeRef = useRef(false);
  const prevHomeSessionsRef = useRef<Map<string, {status: string; attendanceStarted: boolean}>>(
    new Map()
  );

  // 1. Auth & Profile Bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setUserProfile(null);
        setIsAdmin(false);
        return;
      }

      setProfileLoading(true);
      try {
        const profile = await fetchUserPrivate(nextUser.uid);
        const adminFlag = await checkIsUserAdmin(nextUser, profile?.batch);
        if (profile?.cohortName) registerBatchLabel(profile.batch, profile.cohortName);
        setUserProfile(profile);
        setIsAdmin(adminFlag);
        const urlInvite = parseBatchFromQuery() || readStoredInvitedBatch();
        if (urlInvite) {
          if (!isConfiguredBatch(urlInvite)) {
            const inviteDetails = await fetchBatchInstitution(urlInvite);
            if (inviteDetails) {
              registerBatchLabel(urlInvite, inviteDetails.cohortName);
            }
          }
          setInvitedBatch(urlInvite);
          setActiveBatch(
            isBuiltInBatch(urlInvite) || !profile || profile.batch === urlInvite || adminFlag
              ? urlInvite
              : profile.batch
          );
        } else if (profile?.batch) {
          setActiveBatch(profile.batch);
        }
      } catch (err) {
        console.error('Failed loading user profile:', err);
      } finally {
        setProfileLoading(false);
      }
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const clearInvitedBatch = useCallback(() => {
    setInvitedBatch(null);
    writeStoredInvitedBatch(null);
    cleanInviteFromUrl();
  }, []);

  const handleSignOut = async (preserveInvite = false) => {
    if (!preserveInvite) {
      clearInvitedBatch();
    } else if (invitedBatch) {
      writeStoredInvitedBatch(invitedBatch);
    }
    await signOut(auth);
    setActiveView('dashboard');
  };

  const handleSelectOnboardingBatch = async (batch: BatchId) => {
    if (!user) return;
    setSavingOnboarding(true);
    setOnboardingError(null);
    try {
      const targetBatch = invitedBatch || batch;
      const saved = await upsertUserRecords(user, targetBatch);
      if (saved.cohortName) registerBatchLabel(saved.batch, saved.cohortName);
      setUserProfile(saved);
      setActiveBatch(targetBatch);
      clearInvitedBatch();
    } catch (err) {
      setOnboardingError(
        err instanceof Error
          ? err.message
          : 'Could not register your batch. Please try signing in again.'
      );
    } finally {
      setSavingOnboarding(false);
    }
  };

  const handleCreateUniversitySetup = async (setup: Parameters<typeof createUniversitySetup>[1]) => {
    if (!user) throw new Error('Sign in before creating a university setup.');
    setSavingOnboarding(true);
    setOnboardingError(null);
    try {
      const saved = await createUniversitySetup(user, setup);
      registerBatchLabel(saved.batch, saved.cohortName || saved.branchName || saved.batch);
      return saved;
    } finally {
      setSavingOnboarding(false);
    }
  };

  const completeUniversitySetup = (profile: UserPrivateDoc) => {
    setUserProfile(profile);
    setActiveBatch(profile.batch);
    setIsAdmin(true);
  };

  const handleChangeHomeBatch = async (batch: BatchId) => {
    if (!user || !isAdmin) return;
    const saved = await upsertUserRecords(user, batch);
    setUserProfile(saved);
    setActiveBatch(batch);
  };

  const handleUpdatePrefs = (next: NotificationPrefs) => {
    setPrefs(next);
    saveNotificationPrefs(next);
  };

  // 2. Real-time Subscriptions (Battery-Optimized: 1 single live stream on home batch)
  const uid = user?.uid;
  const homeBatch = userProfile?.batch;
  const isAdminViewActive = isAdmin && activeView === 'admin';

  // Shared helper that fires push/chime alerts when new live sessions or attendance appear on homeBatch
  const processHomeBatchSnapshot = useCallback(
    (currentDocs: ClassSessionDoc[], targetHomeBatch: BatchId, currentUid: string) => {
      if (!hydratedHomeRef.current) {
        currentDocs.forEach((s) => {
          prevHomeSessionsRef.current.set(s.id, {
            status: s.status,
            attendanceStarted: s.attendanceStarted,
          });
        });
        hydratedHomeRef.current = true;
        return;
      }

      const activePrefs = prefsRef.current;
      for (const s of currentDocs) {
        const prev = prevHomeSessionsRef.current.get(s.id);
        const isNewLive = !prev && s.status === 'live';
        const attendanceJustStarted =
          prev && !prev.attendanceStarted && s.attendanceStarted && s.status === 'live';

        if (isNewLive && s.reportedByUid !== currentUid) {
          const title = `Teacher Arrived · ${BATCH_LABEL_MAP[targetHomeBatch]}`;
          const body = `${s.subjectName || 'Class started'}${
            s.roomLabel ? ` in ${s.roomLabel}` : ''
          } — reported by ${s.reportedByName}${
            s.attendanceStarted ? ' (Attendance Started!)' : ''
          }`;
          setBannerToast({
            id: s.id,
            title,
            body,
            urgent: s.attendanceStarted,
          });
          void dispatchClassNotification({
            title,
            body,
            tag: `arrival-${s.id}`,
            urgent: s.attendanceStarted,
            prefs: activePrefs,
          });
        } else if (attendanceJustStarted) {
          const title = `Attendance Started · ${BATCH_LABEL_MAP[targetHomeBatch]}`;
          const body = `Roll call started for ${s.subjectName || 'Live Class'}${
            s.roomLabel ? ` (${s.roomLabel})` : ''
          } — flagged by ${s.attendanceStartedByName || 'classmate'}`;
          setBannerToast({
            id: `${s.id}-att`,
            title,
            body,
            urgent: true,
          });
          void dispatchClassNotification({
            title,
            body,
            tag: `attendance-${s.id}`,
            urgent: true,
            prefs: activePrefs,
          });
        }

        prevHomeSessionsRef.current.set(s.id, {
          status: s.status,
          attendanceStarted: s.attendanceStarted,
        });
      }
    },
    []
  );

  // Reset home notification hydration cache only if user or homeBatch changes
  useEffect(() => {
    hydratedHomeRef.current = false;
    prevHomeSessionsRef.current.clear();
  }, [uid, homeBatch]);

  // 2a. Active Batch Live Sessions (ALWAYS real-time; also drives home-batch alerts when activeBatch === homeBatch)
  useEffect(() => {
    if (!authReady || !uid || !homeBatch) return;

    setSessionsLoading(true);
    const sessionsPath = `batches/${activeBatch}/sessions`;
    const sessionsQuery = query(
      collection(db, 'batches', activeBatch, 'sessions'),
      where('startedAt', '>=', Timestamp.fromMillis(0)),
      orderBy('startedAt', 'desc'),
      limit(40)
    );

    const unsubSessions = onSnapshot(
      sessionsQuery,
      (snap) => {
        const docs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ClassSessionDoc, 'id'>),
        }));
        setSessions(docs);
        setSessionsLoading(false);
        if (activeBatch === homeBatch) {
          processHomeBatchSnapshot(docs, homeBatch, uid);
        }
      },
      (err) => {
        setSessionsLoading(false);
        handleFirestoreError(err, OperationType.LIST, sessionsPath);
      }
    );

    return unsubSessions;
  }, [authReady, uid, homeBatch, activeBatch, processHomeBatchSnapshot]);

  // 2b. Separate Home-Batch Alert Watcher ONLY while browsing a different batch
  useEffect(() => {
    if (!authReady || !uid || !homeBatch || activeBatch === homeBatch) return;

    const watchPath = `batches/${homeBatch}/sessions`;
    const watchQuery = query(
      collection(db, 'batches', homeBatch, 'sessions'),
      where('startedAt', '>=', Timestamp.fromMillis(0)),
      orderBy('startedAt', 'desc'),
      limit(15)
    );

    const unsub = onSnapshot(
      watchQuery,
      (snap) => {
        const currentDocs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ClassSessionDoc, 'id'>),
        }));
        processHomeBatchSnapshot(currentDocs, homeBatch, uid);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, watchPath)
    );

    return unsub;
  }, [authReady, uid, homeBatch, activeBatch, processHomeBatchSnapshot]);

  // 2c. Semi-static Batch Catalogs (Timetable, Subjects, Approved Rooms)
  // One-time getDocs fetch for students (zero idle listener drain); live onSnapshot only inside Admin console
  useEffect(() => {
    if (!authReady || !uid || !homeBatch) return;

    const slotsPath = `batches/${activeBatch}/timetableSlots`;
    const slotsQuery = query(
      collection(db, 'batches', activeBatch, 'timetableSlots'),
      where('batch', '==', activeBatch),
      limit(120)
    );

    const subjectsPath = `batches/${activeBatch}/subjects`;
    const subjectsQuery = query(
      collection(db, 'batches', activeBatch, 'subjects'),
      where('batch', '==', activeBatch),
      limit(120)
    );

    const approvedRoomsPath = `batches/${activeBatch}/rooms`;
    const approvedRoomsQuery = query(
      collection(db, 'batches', activeBatch, 'rooms'),
      where('status', '==', 'approved'),
      limit(100)
    );

    if (isAdminViewActive) {
      const unsubSlots = onSnapshot(
        slotsQuery,
        (snap) => {
          setTimetableSlots(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TimetableSlotDoc, 'id'>)}))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, slotsPath)
      );

      const unsubSubjects = onSnapshot(
        subjectsQuery,
        (snap) => {
          setSubjects(
            snap.docs
              .map((d) => ({id: d.id, ...(d.data() as Omit<SubjectDoc, 'id'>)}))
              .sort((a, b) => a.name.localeCompare(b.name))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, subjectsPath)
      );

      const unsubApprovedRooms = onSnapshot(
        approvedRoomsQuery,
        (snap) => {
          setApprovedBatchRooms(
            snap.docs
              .map((d) => ({id: d.id, ...(d.data() as Omit<BatchRoomDoc, 'id'>)}))
              .sort((a, b) => a.name.localeCompare(b.name))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, approvedRoomsPath)
      );

      return () => {
        unsubSlots();
        unsubSubjects();
        unsubApprovedRooms();
      };
    }

    let cancelled = false;
    const loadBatchCatalogs = async () => {
      try {
        const [slotsSnap, subjectsSnap, roomsSnap] = await Promise.all([
          getDocs(slotsQuery),
          getDocs(subjectsQuery),
          getDocs(approvedRoomsQuery),
        ]);
        if (cancelled) return;
        setTimetableSlots(
          slotsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TimetableSlotDoc, 'id'>)}))
        );
        setSubjects(
          subjectsSnap.docs
            .map((d) => ({id: d.id, ...(d.data() as Omit<SubjectDoc, 'id'>)}))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
        setApprovedBatchRooms(
          roomsSnap.docs
            .map((d) => ({id: d.id, ...(d.data() as Omit<BatchRoomDoc, 'id'>)}))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.LIST, slotsPath);
        }
      }
    };

    void loadBatchCatalogs();
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, homeBatch, activeBatch, isAdminViewActive, roomsRefreshKey]);

  // 2d. Student's Own Proposed Rooms (fetched on mount & after submit/withdraw, or when opening modal)
  useEffect(() => {
    if (!authReady || !uid || !homeBatch) return;

    let cancelled = false;
    const myRoomsPath = `batches/${homeBatch}/rooms`;
    const myRoomsQuery = query(
      collection(db, 'batches', homeBatch, 'rooms'),
      where('proposedByUid', '==', uid),
      limit(50)
    );

    getDocs(myRoomsQuery)
      .then((snap) => {
        if (cancelled) return;
        setMyProposedRooms(
          snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<BatchRoomDoc, 'id'>)}))
        );
      })
      .catch((err) => {
        if (!cancelled) handleFirestoreError(err, OperationType.LIST, myRoomsPath);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, homeBatch, proposeRoomsOpen, roomsRefreshKey]);

  // 2e. Admin Full Batch Rooms Listener (active ONLY while Admin console is open)
  useEffect(() => {
    if (!authReady || !uid || !homeBatch || !isAdminViewActive) {
      setAdminAllBatchRooms([]);
      return;
    }

    const adminRoomsPath = `batches/${activeBatch}/rooms`;
    const adminRoomsQuery = query(
      collection(db, 'batches', activeBatch, 'rooms'),
      where('batch', '==', activeBatch),
      limit(150)
    );
    const unsubAdminRooms = onSnapshot(
      adminRoomsQuery,
      (snap) => {
        setAdminAllBatchRooms(
          snap.docs
            .map((d) => ({id: d.id, ...(d.data() as Omit<BatchRoomDoc, 'id'>)}))
            .sort((a, b) => {
              if (a.status === 'pending' && b.status !== 'pending') return -1;
              if (a.status !== 'pending' && b.status === 'pending') return 1;
              return a.name.localeCompare(b.name);
            })
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, adminRoomsPath)
    );

    return unsubAdminRooms;
  }, [authReady, uid, homeBatch, activeBatch, isAdminViewActive]);

  // 3. Shared Classrooms (one-time getDocs for students; live onSnapshot only inside Admin console)
  useEffect(() => {
    if (!authReady || !uid || !homeBatch) return;
    const roomsPath = 'classrooms';
    const roomsQuery = query(
      collection(db, 'classrooms'),
      where('active', '==', true),
      limit(120)
    );

    if (isAdminViewActive) {
      return onSnapshot(
        roomsQuery,
        (snap) => {
          setClassrooms(
            snap.docs
              .map((d) => ({id: d.id, ...(d.data() as Omit<ClassroomDoc, 'id'>)}))
              .sort((a, b) => a.name.localeCompare(b.name))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, roomsPath)
      );
    }

    let cancelled = false;
    getDocs(roomsQuery)
      .then((snap) => {
        if (cancelled) return;
        setClassrooms(
          snap.docs
            .map((d) => ({id: d.id, ...(d.data() as Omit<ClassroomDoc, 'id'>)}))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch((err) => {
        if (!cancelled) handleFirestoreError(err, OperationType.LIST, roomsPath);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, homeBatch, isAdminViewActive]);

  // 5. Fetch current user's vote for active live sessions
  const liveSessions = useMemo(
    () => sessions.filter((s) => s.status === 'live'),
    [sessions]
  );

  const liveSessionIdsKey = liveSessions.map((s) => s.id).join(',');

  useEffect(() => {
    if (!uid || liveSessions.length === 0) return;
    let cancelled = false;

    const loadVotes = async () => {
      const entries = await Promise.all(
        liveSessions.map(async (s) => {
          const vote = await getUserVoteForSession(activeBatch, s.id, uid);
          return [s.id, vote ? vote.voteType : null] as const;
        })
      );
      if (!cancelled) {
        setVoteMap((prev) => {
          const next = {...prev};
          entries.forEach(([id, v]) => {
            next[id] = v;
          });
          return next;
        });
      }
    };

    void loadVotes();
    return () => {
      cancelled = true;
    };
  }, [uid, activeBatch, liveSessionIdsKey]);

  // Derived Dashboard Metrics
  const todaySessions = useMemo(() => {
    const now = new Date();
    return sessions.filter((s) => {
      if (s.status === 'false_alarm') return false;
      const d = timestampToDate(s.startedAt);
      return d ? isSameLocalDay(d, now) : true;
    });
  }, [sessions]);

  const completedTodaySessions = useMemo(
    () => todaySessions.filter((s) => s.status === 'ended'),
    [todaySessions]
  );

  const last5Classes = useMemo(
    () => sessions.filter((s) => s.status !== 'false_alarm').slice(0, 5),
    [sessions]
  );

  const effectiveTimetableSlots = useMemo(
    () =>
      timetableSlots.length > 0
        ? timetableSlots
        : OFFICIAL_MASTER_TIMETABLES[activeBatch] || [],
    [timetableSlots, activeBatch]
  );

  const effectiveSubjects = useMemo(
    () =>
      subjects.length > 0
        ? subjects
        : isBuiltInBatch(activeBatch)
          ? deriveDefaultSubjectsForBatch(activeBatch)
          : [],
    [subjects, activeBatch]
  );

  const nowDate = useMemo(() => new Date(nowTick), [nowTick]);

  const scheduleSummary = useMemo(
    () => findCurrentOrUpcomingSlot(effectiveTimetableSlots, nowDate),
    [effectiveTimetableSlots, nowDate]
  );

  const todayTimetableSlots = useMemo(() => {
    const jsDay = nowDate.getDay();
    if (jsDay === 0) return [];
    return effectiveTimetableSlots
      .filter((s) => s.dayOfWeek === jsDay)
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  }, [effectiveTimetableSlots, nowDate]);

  const todayScheduledCount = todayTimetableSlots.length;

  const stats = useMemo(() => {
    const primaryLive = liveSessions[0] || null;
    const totalStudentsToday = todaySessions.reduce((acc, s) => acc + (s.approxStudents || 0), 0);
    const avgStudents =
      todaySessions.length > 0 ? Math.round(totalStudentsToday / todaySessions.length) : 0;
    const activeStudents = primaryLive ? primaryLive.approxStudents : avgStudents;
    const totalConfirms = todaySessions.reduce((acc, s) => acc + (s.confirmCount || 0), 0);
    const completionPct =
      todayScheduledCount > 0
        ? Math.min(100, Math.round((todaySessions.length / todayScheduledCount) * 100))
        : null;

    return {
      primaryLive,
      activeStudents,
      totalConfirms,
      completionPct,
    };
  }, [liveSessions, todaySessions, todayScheduledCount]);

  const canPostToActiveBatch = isAdmin || userProfile?.batch === activeBatch;
  const isArrivalWindowOpen = scheduleSummary.current !== null;
  const canShowTeacherArrived = canPostToActiveBatch && isArrivalWindowOpen;
  const pendingOwnRoomCount = useMemo(
    () => myProposedRooms.filter((r) => r.status === 'pending').length,
    [myProposedRooms]
  );

  // Automatically end live classes once their scheduled timetable period finishes
  useEffect(() => {
    if (!user || !canPostToActiveBatch || liveSessions.length === 0) return;

    const liveIdSet = new Set(liveSessions.map((s) => s.id));
    autoEndingIdsRef.current.forEach((id) => {
      if (!liveIdSet.has(id)) {
        autoEndingIdsRef.current.delete(id);
      }
    });

    for (const session of liveSessions) {
      if (autoEndingIdsRef.current.has(session.id)) continue;
      const scheduleEnd = findScheduledPeriodEndForSession(
        session,
        effectiveTimetableSlots,
        nowDate
      );
      if (!scheduleEnd) continue;

      if (nowDate.getTime() >= scheduleEnd.endDate.getTime()) {
        autoEndingIdsRef.current.add(session.id);
        void endLiveSession({
          batch: activeBatch,
          sessionId: session.id,
          user,
          endedByLabel: scheduleEnd.endedByLabel,
        })
          .then(() => {
            setBannerToast({
              id: `autoend-${session.id}`,
              title: 'Class Ended Automatically',
              body: `${session.subjectName || 'Live class'} ended as scheduled at ${scheduleEnd.endTimeLabel}.`,
              urgent: false,
            });
          })
          .catch(() => {
            // Silently ignore if another batchmate already ended the session
          });
      }
    }
  }, [liveSessions, effectiveTimetableSlots, nowDate, canPostToActiveBatch, user, activeBatch]);

  // Action Handlers
  const openCreateSheet = useCallback(
    (slot?: TimetableSlotDoc | null) => {
      if (!canShowTeacherArrived) return;
      setSheetMode('create');
      setEditingSession(null);
      setSlotOverrideForSheet(slot ?? null);
      setSheetOpen(true);
    },
    [canShowTeacherArrived]
  );

  const openVolunteerSheet = useCallback(
    (session: ClassSessionDoc) => {
      if (!canPostToActiveBatch) return;
      setSheetMode('volunteer');
      setEditingSession(session);
      setSlotOverrideForSheet(null);
      setSheetOpen(true);
    },
    [canPostToActiveBatch]
  );

  const handleQuickTriggerFromSlot = useCallback(
    async (slot: TimetableSlotDoc) => {
      if (!user || !canPostToActiveBatch || quickTriggerSlotId) return;
      if (!isSlotWithinArrivalWindow(slot, new Date())) return;
      setQuickTriggerSlotId(slot.id);
      setActionError(null);
      try {
        const isLabLike = /practicum|practical|lab/i.test(slot.subjectName);
        const id = await triggerTeacherArrived({
          batch: activeBatch,
          user,
          subjectName: slot.subjectName,
          subjectCode: slot.subjectCode || '',
          teacherName: slot.teacherName || '',
          roomLabel: slot.roomLabel || '',
          approxStudents: 30,
          tags: [isLabLike ? 'lab' : 'regular'],
          note: '',
          attendanceStarted: false,
        });
        setVoteMap((prev) => ({...prev, [id]: 'confirm'}));
        setBannerToast({
          id: `quick-${id}`,
          title: `Class is now LIVE · ${BATCH_LABEL_MAP[activeBatch]}`,
          body: `${slot.subjectName}${slot.teacherName ? ` · ${slot.teacherName}` : ''}${
            slot.roomLabel ? ` · ${slot.roomLabel}` : ''
          } — batch notified instantly.`,
          urgent: false,
        });
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Unable to start class from timetable.'
        );
      } finally {
        setQuickTriggerSlotId(null);
      }
    },
    [user, canPostToActiveBatch, quickTriggerSlotId, activeBatch]
  );

  const handleProposeRoomsSubmit = async (
    rooms: Array<{name: string; subjectGroup: string; location: string; capacity: number}>
  ) => {
    if (!user || !userProfile) return;
    const targetBatch = isAdmin ? activeBatch : userProfile.batch;
    const count = await proposeBatchRooms({
      batch: targetBatch,
      user,
      isAdmin,
      rooms,
    });
    setRoomsRefreshKey((k) => k + 1);
    setBannerToast({
      id: `rooms-${Date.now()}`,
      title: isAdmin
        ? `Published ${count} Live Room${count > 1 ? 's' : ''}`
        : `Submitted ${count} Room${count > 1 ? 's' : ''} for Approval`,
      body: isAdmin
        ? `Available immediately for ${BATCH_LABEL_MAP[targetBatch]}.`
        : `Your ${BATCH_LABEL_MAP[targetBatch]} admin can now approve them to go live.`,
      urgent: false,
    });
  };

  const handleWithdrawPendingRoom = async (roomId: string) => {
    if (!userProfile) return;
    const targetBatch = isAdmin ? activeBatch : userProfile.batch;
    await deleteBatchRoom(targetBatch, roomId);
    setRoomsRefreshKey((k) => k + 1);
  };

  const handleSheetSubmit = async (payload: {
    subjectName: string;
    subjectCode: string;
    teacherName: string;
    roomLabel: string;
    approxStudents: number;
    tags: SessionTag[];
    note: string;
    attendanceStarted: boolean;
  }) => {
    if (!user) return;
    setActionError(null);

    if (sheetMode === 'create') {
      const id = await triggerTeacherArrived({
        batch: activeBatch,
        user,
        ...payload,
      });
      setVoteMap((prev) => ({...prev, [id]: 'confirm'}));
      setBannerToast({
        id: `sent-${id}`,
        title: `Alert sent to ${BATCH_LABEL_MAP[activeBatch]}`,
        body: `${payload.subjectName || 'Teacher arrived'}${
          payload.roomLabel ? ` · ${payload.roomLabel}` : ''
        }`,
        urgent: payload.attendanceStarted,
      });
    } else if (editingSession) {
      await volunteerUpdateSession({
        batch: activeBatch,
        sessionId: editingSession.id,
        user,
        subjectName: payload.subjectName,
        subjectCode: payload.subjectCode,
        teacherName: payload.teacherName,
        roomLabel: payload.roomLabel,
        approxStudents: payload.approxStudents,
        tags: payload.tags,
        note: payload.note,
        existingNamedByUid: editingSession.namedByUid,
        existingNamedByName: editingSession.namedByName,
      });
    }
  };

  const handleConfirm = async (session: ClassSessionDoc) => {
    if (!user) return;
    setBusySessionId(session.id);
    setActionError(null);
    try {
      await castSessionVote({batch: activeBatch, session, user, voteType: 'confirm'});
      setVoteMap((prev) => ({...prev, [session.id]: 'confirm'}));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to confirm.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleFlagFalseAlarm = async (session: ClassSessionDoc) => {
    if (!user) return;
    setBusySessionId(session.id);
    setActionError(null);
    try {
      const res = await castSessionVote({
        batch: activeBatch,
        session,
        user,
        voteType: 'false_alarm',
      });
      setVoteMap((prev) => ({...prev, [session.id]: 'false_alarm'}));
      if (res.closedAsFalseAlarm) {
        setBannerToast({
          id: `closed-${session.id}`,
          title: 'Alert dismissed as False Alarm',
          body: '3 students flagged this alert, so it was removed from Live Now.',
          urgent: false,
        });
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to flag alert.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleToggleAttendance = async (session: ClassSessionDoc) => {
    if (!user) return;
    setBusySessionId(session.id);
    setActionError(null);
    try {
      await toggleAttendanceAlert({
        batch: activeBatch,
        sessionId: session.id,
        user,
        nextValue: !session.attendanceStarted,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to toggle attendance alert.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleEndClass = async (session: ClassSessionDoc) => {
    if (!user) return;
    setBusySessionId(session.id);
    setActionError(null);
    try {
      await endLiveSession({batch: activeBatch, sessionId: session.id, user});
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to end class.');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleAdminDismiss = async (session: ClassSessionDoc) => {
    if (!user || !isAdmin) return;
    setBusySessionId(session.id);
    try {
      await adminDismissSession(
        activeBatch,
        session.id,
        user.displayName || user.email || 'Admin'
      );
    } finally {
      setBusySessionId(null);
    }
  };

  const handleAdminDelete = async (session: ClassSessionDoc) => {
    if (!isAdmin) return;
    await adminDeleteSession(activeBatch, session.id);
  };

  const handleEnableNotificationsQuick = async () => {
    setEnablingNotif(true);
    setNotifHelperText(null);
    try {
      const {permission: res, blockedByIframe} = await requestBrowserNotificationPermission();
      setNotifPermission(res);
      setNotifIframeBlocked(blockedByIframe || res === 'iframe-blocked');

      if (res === 'granted') {
        const nextPrefs: NotificationPrefs = {
          ...prefs,
          browserAlertsEnabled: true,
          soundEnabled: true,
          vibrateEnabled: true,
        };
        handleUpdatePrefs(nextPrefs);
        const batchLabel = userProfile ? BATCH_LABEL_MAP[userProfile.batch] : 'your batch';
        await dispatchClassNotification({
          title: `Instant Alerts On · ${batchLabel}`,
          body: 'You will be alerted the moment a teacher enters your class or roll call starts.',
          tag: 'classbell-instant-on',
          urgent: false,
          prefs: nextPrefs,
        });
        setBannerToast({
          id: `notif-on-${Date.now()}`,
          title: 'Instant Alerts Enabled',
          body: `Push notifications & chimes are now active for ${batchLabel}.`,
          urgent: false,
        });
      } else if (res === 'iframe-blocked' || blockedByIframe) {
        const nextPrefs: NotificationPrefs = {
          ...prefs,
          soundEnabled: true,
          vibrateEnabled: true,
        };
        handleUpdatePrefs(nextPrefs);
        await dispatchClassNotification({
          title: 'In-App Alerts Active',
          body: 'Open ClassBell directly in a Chrome tab to allow OS push popups.',
          tag: 'classbell-inapp-on',
          urgent: false,
          prefs: nextPrefs,
        });
        setNotifHelperText(
          'Embedded preview frames always report notifications as blocked even when Chrome allows them. Tap "Open in Chrome" below to activate phone push popups.'
        );
      } else if (res === 'ios-install-required') {
        setNotifHelperText(
          'On iPhone/iPad, tap Safari Share → Add to Home Screen first, then open ClassBell from the Home Screen icon to enable push alerts.'
        );
      } else if (res === 'denied') {
        setNotifHelperText(
          isAndroidDevice()
            ? 'Blocked in Chrome/Android. Enable Chrome Site Notifications AND phone Settings → Apps → Chrome → Notifications, then tap Reload App.'
            : 'Notifications are blocked in Chrome for this site. Click the tune/lock icon beside the URL → Notifications → Allow, then tap Reload App.'
        );
      } else if (res === 'unsupported') {
        setNotifHelperText(
          'Open ClassBell in Google Chrome on your phone to receive push alerts (in-app sound & banners are active here).'
        );
      } else {
        setNotifHelperText('Prompt closed — tap Enable Push Alerts again and click Allow.');
      }
    } finally {
      setEnablingNotif(false);
    }
  };

  const handleTestInstantAlert = async () => {
    const batchLabel = userProfile ? BATCH_LABEL_MAP[userProfile.batch] : 'your batch';
    const result = await dispatchClassNotification({
      title: `ClassBell Test · ${batchLabel}`,
      body: 'Teacher arrived — instant classroom alerts are active on this device.',
      tag: `classbell-test-${Date.now()}`,
      urgent: false,
      prefs,
    });
    setBannerToast({
      id: `test-${Date.now()}`,
      title:
        result.channel === 'in-app'
          ? 'Alert Chime Played'
          : 'Instant Push Notification Sent',
      body:
        result.channel === 'in-app'
          ? 'In-app banner & sound alert are working.'
          : `Device notification delivered for ${batchLabel}.`,
      urgent: false,
    });
  };

  // Loading / Auth Gates
  if (!authReady || profileLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="glass-card rounded-2xl px-6 py-4 text-sm text-white/70">
          Loading ClassBell...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <SignInScreen
        invitedBatch={invitedBatch}
        onSignIn={handleSignIn}
        loading={signingIn}
        error={authError}
      />
    );
  }

  if (!userProfile) {
    if (!invitedBatch && !chooseBuiltInBatch) {
      return (
        <UniversitySetupScreen
          userName={user.displayName || user.email || 'Admin'}
          saving={savingOnboarding}
          error={onboardingError}
          onCreate={handleCreateUniversitySetup}
          onComplete={completeUniversitySetup}
          onChooseBuiltIn={() => setChooseBuiltInBatch(true)}
        />
      );
    }
    return (
      <BatchOnboarding
        userName={user.displayName || user.email || 'Student'}
        lockedBatch={invitedBatch}
        onSelectBatch={handleSelectOnboardingBatch}
        saving={savingOnboarding}
        error={onboardingError}
      />
    );
  }

  const navItems: Array<{id: AppView; label: string; icon: typeof Radio}> = [
    {id: 'dashboard', label: 'Dashboard', icon: Radio},
    {id: 'timetable', label: 'Timetable', icon: CalendarDays},
    {id: 'alerts', label: 'Alerts', icon: SlidersHorizontal},
    ...(isAdmin ? [{id: 'admin' as const, label: 'Admin', icon: Shield}] : []),
  ];

  return (
    <div className="min-h-dvh pb-24 md:pb-12">
      {/* Desktop 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] glass-panel">
        <div className="mx-auto flex h-14 md:h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('dashboard')}
            className="text-lg sm:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            ClassBell
          </button>

          {/* Zone 2: Concise single-line nav links (Desktop) */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-white' : 'text-white/60 hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-emerald-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action (Desktop) / Compact Actions (Mobile) */}
          <div className="flex items-center gap-2.5 shrink-0">
            {canShowTeacherArrived ? (
              <button
                type="button"
                onClick={() => openCreateSheet(scheduleSummary.current)}
                className="hidden md:inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 whitespace-nowrap shrink-0"
              >
                <BellRing className="h-4 w-4" />
                <span>Teacher Arrived</span>
              </button>
            ) : !canPostToActiveBatch ? (
              <button
                type="button"
                onClick={() => setActiveBatch(userProfile.batch)}
                className="hidden md:inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5 text-amber-300" />
                <span>Back to {BATCH_LABEL_MAP[userProfile.batch]}</span>
              </button>
            ) : null}

            <div className="flex md:hidden items-center gap-2">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-white/65 hover:bg-white/10 hover:text-white"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Live Notification Toast */}
      {bannerToast && (
        <div className="fixed top-16 sm:top-20 right-4 left-4 sm:left-auto sm:w-96 z-50">
          <motion.div
            initial={{opacity: 0, y: -12}}
            animate={{opacity: 1, y: 0}}
            className={`glass-card-elevated rounded-2xl p-4 shadow-2xl ${
              bannerToast.urgent ? 'ring-1 ring-rose-500/60' : 'ring-1 ring-emerald-400/40'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p
                  className={`text-xs font-bold ${
                    bannerToast.urgent ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {bannerToast.title}
                </p>
                <p className="mt-1 text-xs sm:text-sm text-white/85">{bannerToast.body}</p>
              </div>
              <button
                type="button"
                onClick={() => setBannerToast(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Main Responsive Content Container (Full 1440px Presence) */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 space-y-6">
        {/* Workspace Toolbar: Batch Switcher + Account / Install */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1 overflow-x-auto">
            {batchOptions.map((b) => {
              const active = activeBatch === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setActiveBatch(b.id)}
                  className={`min-h-[40px] flex-1 sm:flex-none rounded-xl px-4 text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-white/65 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {b.label}
                </button>
              );
            })}
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs text-white/65">
            <PWAInstallButton />
            <span className="truncate max-w-[180px]">
              {userProfile.displayName}
              {isAdmin ? ' · Admin' : ''}
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.03] px-3 text-xs font-medium text-white/75 hover:bg-white/10 hover:text-white whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {actionError && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-xs sm:text-sm text-rose-200">
            {actionError}
          </div>
        )}

        {/* Active Registration Link Notice for Already-Signed-In Users */}
        {invitedBatch && (
          <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/12 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-xs sm:text-sm text-emerald-100">
              <p className="font-bold text-emerald-300">
                {BATCH_LABEL_MAP[invitedBatch]} Registration Link Opened
              </p>
              <p className="mt-0.5 text-xs text-white/75">
                {userProfile.batch === invitedBatch
                  ? `This browser is already signed in as ${userProfile.email} and registered to ${BATCH_LABEL_MAP[userProfile.batch]}.`
                  : `This browser is already signed in as ${userProfile.email} (${BATCH_LABEL_MAP[userProfile.batch]}). Sign out below if you want to register a new ${BATCH_LABEL_MAP[invitedBatch]} student account here.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleSignOut(true)}
                className="min-h-[36px] rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
              >
                Sign Out &amp; Register {BATCH_LABEL_MAP[invitedBatch]}
              </button>
              <button
                type="button"
                onClick={clearInvitedBatch}
                className="min-h-[36px] rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white/80 hover:bg-white/10"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Read-only notice when viewing another batch */}
        {!canPostToActiveBatch && (
          <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-100">
              <Lock className="h-4 w-4 text-amber-300 shrink-0" />
              <span>
                Viewing <strong>{BATCH_LABEL_MAP[activeBatch]}</strong> in read-only mode · Your
                account is registered to{' '}
                <strong className="text-emerald-300">{BATCH_LABEL_MAP[userProfile.batch]}</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveBatch(userProfile.batch)}
              className="min-h-[36px] rounded-xl bg-white px-3.5 text-xs font-bold text-slate-950 hover:bg-white/90 whitespace-nowrap"
            >
              Switch to {BATCH_LABEL_MAP[userProfile.batch]}
            </button>
          </div>
        )}

        {/* VIEW 1: LIVE DASHBOARD */}
        {activeView === 'dashboard' && (
          <div className="space-y-6">
            {/* Mobile Hero Trigger CTA (Own Batch + Within 15 Mins of Scheduled Class) */}
            {canShowTeacherArrived && (
              <div className="md:hidden">
                <button
                  type="button"
                  onClick={() => openCreateSheet(scheduleSummary.current)}
                  className="flex w-full min-h-[56px] items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 text-base font-bold text-slate-950 shadow-xl shadow-emerald-500/20 active:scale-[0.98] transition"
                >
                  <BellRing className="h-5 w-5" />
                  <span>Teacher Has Arrived — Notify Batch</span>
                </button>
              </div>
            )}

            {/* 4-Column Glass Stats Row (Styled directly after user's StatsCard) */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatsCard
                title="Live Class Status"
                value={liveSessions.length > 0 ? `${liveSessions.length} Live` : 'Quiet'}
                detail={
                  stats.primaryLive
                    ? stats.primaryLive.subjectName || 'Unnamed class running'
                    : scheduleSummary.next
                      ? `Next: ${formatTime24To12(scheduleSummary.next.startTime)}`
                      : 'Waiting for teacher'
                }
                icon={Radio}
                gradient={
                  liveSessions.length > 0
                    ? 'from-emerald-500 to-teal-500'
                    : 'from-slate-600 to-slate-700'
                }
                tone={liveSessions.length > 0 ? 'emerald' : 'sky'}
              />
              <StatsCard
                title="Classes Today"
                value={todaySessions.length}
                detail={
                  stats.completionPct !== null
                    ? `${stats.completionPct}% of ${todayScheduledCount} scheduled`
                    : `${completedTodaySessions.length} completed today`
                }
                icon={CalendarDays}
                gradient="from-sky-500 to-indigo-500"
                tone="sky"
              />
              <StatsCard
                title={liveSessions.length > 0 ? 'Students in Room' : 'Avg. Attendance'}
                value={stats.activeStudents > 0 ? `~${stats.activeStudents}` : '—'}
                detail={
                  liveSessions.length > 0
                    ? stats.primaryLive?.roomLabel || 'Room update welcome'
                    : 'Approx. per class today'
                }
                icon={Users}
                gradient="from-violet-500 to-fuchsia-500"
                tone="emerald"
              />
              <StatsCard
                title="Peer Verifications"
                value={stats.totalConfirms}
                detail={
                  stats.primaryLive?.attendanceStarted
                    ? 'Roll call active now!'
                    : 'Confirmed alerts today'
                }
                icon={CheckCircle2}
                gradient={
                  stats.primaryLive?.attendanceStarted
                    ? 'from-rose-500 to-orange-500'
                    : 'from-amber-500 to-orange-500'
                }
                tone={stats.primaryLive?.attendanceStarted ? 'rose' : 'amber'}
              />
            </section>

            {/* Main 2-Column Responsive Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Primary Column (8 cols): Live Spotlight + Today's Classes */}
              <div className="lg:col-span-8 space-y-6">
                {/* Live Now Section */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg sm:text-xl font-bold text-white">
                      Live Now · {BATCH_LABEL_MAP[activeBatch]}
                    </h2>
                    <span className="font-mono text-xs text-white/50 tabular-nums">
                      {liveSessions.length} active
                    </span>
                  </div>

                  {sessionsLoading ? (
                    <div className="glass-card rounded-2xl p-6 space-y-3 animate-pulse">
                      <div className="h-4 w-32 rounded bg-white/10" />
                      <div className="h-7 w-2/3 rounded bg-white/10" />
                      <div className="h-10 w-full rounded bg-white/10" />
                    </div>
                  ) : liveSessions.length === 0 ? (
                    <div className="glass-card rounded-2xl p-6 sm:p-8 text-center">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                        <BellRing className="h-6 w-6" />
                      </div>
                      <h3 className="mt-4 text-lg font-bold text-white">
                        No teacher reported in {BATCH_LABEL_MAP[activeBatch]} right now
                      </h3>
                      <p className="mt-1.5 text-sm text-white/60 max-w-md mx-auto">
                        {canShowTeacherArrived
                          ? 'Already sitting in the classroom? Push the button the moment the teacher walks in so every batchmate gets notified immediately.'
                          : canPostToActiveBatch
                            ? scheduleSummary.next
                              ? `The Teacher Arrived button automatically appears 15 minutes before ${scheduleSummary.next.subjectName} (${formatTime24To12(scheduleSummary.next.startTime)}).`
                              : 'The Teacher Arrived button appears automatically 15 minutes before a scheduled class starts.'
                            : `You can follow live updates here, while only registered ${BATCH_LABEL_MAP[activeBatch]} members can push alerts for this batch.`}
                      </p>
                      {canShowTeacherArrived && (
                        <button
                          type="button"
                          onClick={() => openCreateSheet(scheduleSummary.current)}
                          className="mt-5 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-6 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
                        >
                          <BellRing className="h-4 w-4" />
                          <span>Push: Teacher Arrived</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {liveSessions.map((session) => {
                        const scheduledEnd = findScheduledPeriodEndForSession(
                          session,
                          effectiveTimetableSlots,
                          nowDate
                        );
                        return (
                          <LiveClassCard
                            key={session.id}
                            session={session}
                            userVote={voteMap[session.id] ?? null}
                            isAdmin={isAdmin}
                            canInteract={canPostToActiveBatch}
                            busyAction={busySessionId}
                            scheduledEndLabel={scheduledEnd?.endTimeLabel ?? null}
                            onConfirm={handleConfirm}
                            onFlagFalseAlarm={handleFlagFalseAlarm}
                            onToggleAttendance={handleToggleAttendance}
                            onVolunteerEdit={openVolunteerSheet}
                            onEndClass={handleEndClass}
                            onAdminDismiss={handleAdminDismiss}
                          />
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Today's Classes Log */}
                <section className="glass-card rounded-2xl p-5 sm:p-6">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                    <div>
                      <h2 className="text-base sm:text-lg font-bold text-white">
                        Classes Today
                      </h2>
                      <p className="text-xs text-white/55">
                        {new Date().toLocaleDateString([], {
                          weekday: 'long',
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                        · {BATCH_LABEL_MAP[activeBatch]}
                      </p>
                    </div>
                    <span className="font-mono text-xs text-white/55 tabular-nums">
                      {todaySessions.length} logged
                    </span>
                  </div>

                  {todaySessions.length === 0 ? (
                    <p className="py-10 text-center text-sm text-white/55">
                      No classes have been logged today for {BATCH_LABEL_MAP[activeBatch]} yet.
                    </p>
                  ) : (
                    <div>
                      {todaySessions.map((session) => (
                        <SessionHistoryRow
                          key={session.id}
                          session={session}
                          isAdmin={isAdmin}
                          onAdminDelete={handleAdminDelete}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Side Column (4 cols): Up Next Timetable, Last 5 Classes, Alert Status */}
              <aside className="lg:col-span-4 space-y-5">
                {/* Smart Timetable Up Next & Today's Periods Widget (Instant 1-Tap Arrival) */}
                <div className="glass-card rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-sm font-bold text-white">From Today's Timetable</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView('timetable')}
                      className="text-xs font-medium text-emerald-400 hover:underline"
                    >
                      Full Week
                    </button>
                  </div>

                  {scheduleSummary.current ? (
                    <div className="mt-4 rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-emerald-300">
                          Scheduled Right Now
                        </p>
                        {liveSessions.some(
                          (s) =>
                            s.subjectName.trim().toLowerCase() ===
                            scheduleSummary.current!.subjectName.trim().toLowerCase()
                        ) && (
                          <span className="text-[11px] font-semibold text-emerald-300">
                            ● Live Now
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-base font-bold text-white">
                        {scheduleSummary.current.subjectName}
                      </p>
                      <p className="mt-1 font-mono text-xs text-white/65 tabular-nums">
                        {formatTime24To12(scheduleSummary.current.startTime)} –{' '}
                        {formatTime24To12(scheduleSummary.current.endTime)}
                        {scheduleSummary.current.teacherName
                          ? ` · ${scheduleSummary.current.teacherName}`
                          : ''}
                        {scheduleSummary.current.roomLabel
                          ? ` · ${scheduleSummary.current.roomLabel}`
                          : ''}
                      </p>
                      {canPostToActiveBatch && (
                        <button
                          type="button"
                          disabled={quickTriggerSlotId !== null}
                          onClick={() => void handleQuickTriggerFromSlot(scheduleSummary.current!)}
                          className="mt-3 inline-flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                        >
                          <BellRing className="h-4 w-4" />
                          <span>
                            {quickTriggerSlotId === scheduleSummary.current.id
                              ? 'Starting Class...'
                              : 'Teacher Arrived'}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : scheduleSummary.next ? (
                    <div className="mt-4 rounded-xl border border-sky-400/25 bg-sky-500/[0.08] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-sky-300 font-semibold">
                          Up Next
                          {scheduleSummary.minutesUntilNext !== null
                            ? ` · in ${scheduleSummary.minutesUntilNext} min`
                            : ''}
                        </p>
                        {liveSessions.some(
                          (s) =>
                            s.subjectName.trim().toLowerCase() ===
                            scheduleSummary.next!.subjectName.trim().toLowerCase()
                        ) && (
                          <span className="text-[11px] font-semibold text-emerald-300">
                            ● Live Now
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-base font-bold text-white">
                        {scheduleSummary.next.subjectName}
                      </p>
                      <p className="mt-1 font-mono text-xs text-white/65 tabular-nums">
                        {formatTime24To12(scheduleSummary.next.startTime)} –{' '}
                        {formatTime24To12(scheduleSummary.next.endTime)}
                        {scheduleSummary.next.teacherName
                          ? ` · ${scheduleSummary.next.teacherName}`
                          : ''}
                        {scheduleSummary.next.roomLabel
                          ? ` · ${scheduleSummary.next.roomLabel}`
                          : ''}
                      </p>
                      <p className="mt-2.5 text-[11px] text-white/50">
                        Teacher Arrived button unlocks 15 min before class starts.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 text-xs text-white/55 space-y-3">
                      <p>
                        {todayTimetableSlots.length > 0
                          ? 'All scheduled classes for today have finished.'
                          : effectiveTimetableSlots.length > 0
                            ? 'No classes scheduled for Sunday.'
                            : `No printed timetable uploaded for ${BATCH_LABEL_MAP[activeBatch]} yet.`}
                      </p>
                      {isAdmin && effectiveTimetableSlots.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveView('admin')}
                          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>Scan Printed Timetable</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Other Periods from Today's Timetable (1-Tap Instant Launch) */}
                  {(() => {
                    const highlightedId =
                      scheduleSummary.current?.id || scheduleSummary.next?.id || null;
                    const otherTodaySlots = todayTimetableSlots.filter(
                      (slot) => slot.id !== highlightedId
                    );
                    if (otherTodaySlots.length === 0) return null;

                    return (
                      <div className="mt-4 border-t border-white/10 pt-3.5">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                            Today's Other Periods
                          </p>
                          <span className="font-mono text-[11px] text-white/40 tabular-nums">
                            1-tap live
                          </span>
                        </div>
                        <div className="divide-y divide-white/[0.07]">
                          {otherTodaySlots.map((slot) => {
                            const isLive = liveSessions.some(
                              (s) =>
                                s.subjectName.trim().toLowerCase() ===
                                slot.subjectName.trim().toLowerCase()
                            );
                            const isBusy = quickTriggerSlotId === slot.id;
                            return (
                              <div
                                key={slot.id}
                                className="py-2.5 flex items-center justify-between gap-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {slot.subjectName}
                                    </p>
                                    {isLive && (
                                      <span className="shrink-0 text-[10px] font-semibold text-emerald-400">
                                        Live
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 font-mono text-[11px] text-white/50 truncate tabular-nums">
                                    {formatTime24To12(slot.startTime)}
                                    {slot.teacherName ? ` · ${slot.teacherName}` : ''}
                                  </p>
                                </div>
                                {canPostToActiveBatch && isSlotWithinArrivalWindow(slot, nowDate) && (
                                  <button
                                    type="button"
                                    disabled={quickTriggerSlotId !== null}
                                    onClick={() => void handleQuickTriggerFromSlot(slot)}
                                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <BellRing className="h-3 w-3" />
                                    <span>{isBusy ? 'Starting...' : 'Teacher Arrived'}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Major & Minor Multi-Room Directory + Student Propose Rooms */}
                <div className="glass-card rounded-2xl p-5">
                  <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <DoorOpen className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-sm font-bold text-white">
                        Major / Minor Rooms
                      </h3>
                    </div>
                    <span className="font-mono text-xs text-white/45 tabular-nums">
                      {approvedBatchRooms.length} live
                    </span>
                  </div>

                  {approvedBatchRooms.length === 0 ? (
                    <p className="mt-3 text-xs text-white/55 leading-relaxed">
                      No split rooms approved for {BATCH_LABEL_MAP[activeBatch]} yet. Students can
                      create multiple rooms for Major &amp; Minor periods — they go live once the
                      batch admin approves them.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-white/[0.07]">
                      {approvedBatchRooms.slice(0, 6).map((room) => (
                        <div key={room.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-semibold text-white truncate">
                              {room.name}
                            </p>
                            <p className="text-[11px] text-white/55 truncate">
                              {room.subjectGroup || room.location || 'Approved live room'}
                            </p>
                          </div>
                          {canShowTeacherArrived && (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateSheet({
                                  id: `room_trigger_${room.id}`,
                                  batch: activeBatch,
                                  dayOfWeek: new Date().getDay() || 1,
                                  startTime: scheduleSummary.current?.startTime || '10:30',
                                  endTime: scheduleSummary.current?.endTime || '11:30',
                                  subjectName:
                                    room.subjectGroup ||
                                    scheduleSummary.current?.subjectName ||
                                    '',
                                  subjectCode: scheduleSummary.current?.subjectCode || '',
                                  teacherName: scheduleSummary.current?.teacherName || '',
                                  roomLabel: room.name,
                                  updatedByUid: room.proposedByUid,
                                })
                              }
                              className="shrink-0 rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                            >
                              Arrived
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {canPostToActiveBatch && (
                    <button
                      type="button"
                      onClick={() => setProposeRoomsOpen(true)}
                      className="mt-3.5 flex w-full min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-3.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
                    >
                      <Plus className="h-4 w-4" />
                      <span>
                        Create Multiple Rooms
                        {pendingOwnRoomCount > 0 ? ` (${pendingOwnRoomCount} pending)` : ''}
                      </span>
                    </button>
                  )}
                </div>

                {/* Last 5 Classes Widget */}
                <div className="glass-card rounded-2xl p-5">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <History className="h-4 w-4 text-sky-400" />
                      <h3 className="text-sm font-bold text-white">Last 5 Classes</h3>
                    </div>
                    <span className="font-mono text-xs text-white/45 tabular-nums">
                      {last5Classes.length}/5
                    </span>
                  </div>

                  {last5Classes.length === 0 ? (
                    <p className="py-6 text-center text-xs text-white/50">
                      Recent classes will appear here automatically.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.07]">
                      {last5Classes.map((cls) => {
                        const started = timestampToDate(cls.startedAt);
                        return (
                          <div key={cls.id} className="py-3">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono text-white/50 tabular-nums">
                                {formatShortDateTime(started)}
                              </span>
                              <span
                                className={
                                  cls.status === 'live'
                                    ? 'font-semibold text-emerald-400'
                                    : 'text-white/45'
                                }
                              >
                                {cls.status === 'live' ? 'Live' : 'Ended'}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-semibold text-white truncate">
                              {cls.subjectName || 'Unnamed Class'}
                            </p>
                            <p className="mt-0.5 text-xs text-white/55 font-mono tabular-nums">
                              {cls.roomLabel || 'Room TBA'} · ~{cls.approxStudents} students ·{' '}
                              {cls.confirmCount}✓
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Quick Push Alert Readiness Card */}
                <div className="glass-card rounded-2xl p-5 border-emerald-400/25">
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        notifPermission === 'granted'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : notifPermission === 'denied' || notifPermission === 'iframe-blocked'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      <Bell className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-white">
                          {notifPermission === 'granted'
                            ? 'Instant Alerts Active'
                            : notifPermission === 'iframe-blocked'
                              ? 'Open in Chrome for Push Alerts'
                              : 'Turn On Instant Alerts'}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveView('alerts')}
                          className="text-[11px] font-medium text-emerald-400 hover:underline whitespace-nowrap"
                        >
                          Settings
                        </button>
                      </div>

                      <p className="mt-1 text-xs text-white/60 leading-relaxed">
                        {notifPermission === 'granted'
                          ? `Push popups, sound & banners are active for ${BATCH_LABEL_MAP[userProfile.batch]}.`
                          : notifPermission === 'iframe-blocked'
                            ? 'Preview frames always block push notifications even when Chrome allows them. Open ClassBell in a Chrome tab or installed app.'
                            : notifPermission === 'denied'
                              ? isAndroidDevice()
                                ? 'Blocked in Chrome/Android. Allow notifications in Chrome Site Settings AND Android Settings → Apps → Chrome → Notifications, then tap Reload App.'
                                : 'Notifications are blocked in Chrome. Click the tune/lock icon left of the address bar → Notifications → Allow, then Reload.'
                              : notifPermission === 'ios-install-required'
                                ? 'On iPhone/iPad, tap Share → Add to Home Screen first, then open ClassBell to enable push alerts.'
                                : notifPermission === 'unsupported'
                                  ? 'Open ClassBell in Google Chrome to enable push popups (in-app chimes still work here).'
                                  : `Get notified on your phone the second a teacher enters ${BATCH_LABEL_MAP[userProfile.batch]}.`}
                      </p>

                      {notifHelperText && (
                        <p className="mt-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-100 leading-relaxed">
                          {notifHelperText}
                        </p>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {notifPermission === 'granted' ? (
                          <button
                            type="button"
                            onClick={() => void handleTestInstantAlert()}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Send Test Alert</span>
                          </button>
                        ) : notifPermission === 'iframe-blocked' ? (
                          <a
                            href={getShareableAppOrigin()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open in Chrome Tab</span>
                          </a>
                        ) : notifPermission === 'denied' ? (
                          <>
                            <button
                              type="button"
                              disabled={enablingNotif}
                              onClick={async () => {
                                setEnablingNotif(true);
                                try {
                                  const live = await queryNotificationPermission();
                                  if (live === 'granted') {
                                    setNotifPermission('granted');
                                    handleUpdatePrefs({...prefs, browserAlertsEnabled: true});
                                    setNotifHelperText(null);
                                    return;
                                  }
                                  const {permission: afterTry} =
                                    await requestBrowserNotificationPermission();
                                  setNotifPermission(afterTry);
                                  if (afterTry === 'granted') {
                                    handleUpdatePrefs({...prefs, browserAlertsEnabled: true});
                                    setNotifHelperText(null);
                                  } else {
                                    setNotifHelperText(
                                      isAndroidDevice()
                                        ? 'Still blocked — check Chrome Site Settings & Android Settings → Apps → Chrome → Notifications, then tap Reload App.'
                                        : 'Still blocked — allow Notifications in Chrome Site Settings, then tap Reload App.'
                                    );
                                  }
                                } finally {
                                  setEnablingNotif(false);
                                }
                              }}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>{enablingNotif ? 'Checking...' : 'Re-check'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => window.location.reload()}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white/90 hover:bg-white/10"
                            >
                              <span>Reload App</span>
                            </button>
                          </>
                        ) : notifPermission === 'default' ? (
                          <button
                            type="button"
                            disabled={enablingNotif}
                            onClick={() => void handleEnableNotificationsQuick()}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                          >
                            <Bell className="h-3.5 w-3.5" />
                            <span>{enablingNotif ? 'Enabling...' : 'Enable Push Alerts'}</span>
                          </button>
                        ) : null}

                        {notifPermission !== 'granted' &&
                          notifPermission !== 'iframe-blocked' &&
                          notifIframeBlocked && (
                            <a
                              href={getShareableAppOrigin()}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white/85 hover:bg-white/10"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Open in Chrome Tab</span>
                            </a>
                          )}

                        {notifPermission !== 'granted' && (
                          <button
                            type="button"
                            onClick={() => void handleTestInstantAlert()}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-xs font-semibold text-white/75 hover:bg-white/10"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>Test Sound</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}

        {/* VIEW 2: WEEKLY TIMETABLE */}
        {activeView === 'timetable' && (
          <TimetableView
            batch={activeBatch}
            homeBatch={userProfile.batch}
            universityName={userProfile.universityName}
            slots={effectiveTimetableSlots}
            usingCloudOverride={timetableSlots.length > 0}
            isAdmin={isAdmin}
            canTriggerArrival={canPostToActiveBatch}
            busySlotId={quickTriggerSlotId}
            onTriggerFromSlot={(slot) => openCreateSheet(slot)}
            onQuickTriggerFromSlot={(slot) => void handleQuickTriggerFromSlot(slot)}
            onOpenAdminScanner={() => setActiveView('admin')}
          />
        )}

        {/* VIEW 3: ALERTS & PHONE PREFERENCES */}
        {activeView === 'alerts' && (
          <NotificationSettingsView
            homeBatch={userProfile.batch}
            batchOptions={batchOptions}
            isAdmin={isAdmin}
            prefs={prefs}
            permission={notifPermission}
            onPermissionChange={setNotifPermission}
            onUpdatePrefs={handleUpdatePrefs}
            onChangeHomeBatch={handleChangeHomeBatch}
          />
        )}

        {/* VIEW 4: ADMIN PANEL */}
        {activeView === 'admin' && isAdmin && (
          <AdminPanel
            adminUser={user}
            adminUid={user.uid}
            adminEmail={user.email || ''}
            activeBatch={activeBatch}
            batchOptions={batchOptions}
            tenantScoped={Boolean(userProfile.universityId)}
            universityName={userProfile.universityName || ''}
            onChangeBatch={setActiveBatch}
            timetableSlots={timetableSlots}
            subjects={subjects}
            classrooms={classrooms}
            batchRooms={adminAllBatchRooms}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Navigation (Compact <= 15% Sticky Cap) */}
      <nav
        aria-label="Primary mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 glass-panel md:hidden pb-safe"
      >
        <div
          className={`grid h-16 items-center ${
            navItems.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition ${
                  active ? 'text-emerald-400' : 'text-white/55 hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Teacher Arrived / Volunteer Bottom Sheet */}
      <TeacherArrivedSheet
        isOpen={sheetOpen}
        mode={sheetMode}
        batch={activeBatch}
        existingSession={editingSession}
        suggestedSlot={slotOverrideForSheet || scheduleSummary.current}
        subjects={effectiveSubjects}
        classrooms={classrooms}
        batchRooms={approvedBatchRooms}
        onOpenProposeRooms={canPostToActiveBatch ? () => setProposeRoomsOpen(true) : undefined}
        onClose={() => setSheetOpen(false)}
        onSubmit={handleSheetSubmit}
      />

      {/* Multi-Room Student Proposal Modal */}
      <ProposeRoomsModal
        isOpen={proposeRoomsOpen}
        batch={isAdmin ? activeBatch : userProfile.batch}
        isAdmin={isAdmin}
        mySubmittedRooms={myProposedRooms}
        onClose={() => setProposeRoomsOpen(false)}
        onSubmitRooms={handleProposeRoomsSubmit}
        onWithdrawPending={handleWithdrawPendingRoom}
      />

      {/* Chrome PWA Install Popup */}
      <PWAInstallPopup />

      {/* Offline PWA Banner */}
      <OfflineIndicator />
    </div>
  );
}
