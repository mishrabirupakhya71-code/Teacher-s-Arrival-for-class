import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  DoorOpen,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldOff,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  BATCH_LABEL_MAP,
  BATCH_LIST,
  buildBatchInviteUrl,
  copyTextToClipboard,
  DAY_LABELS,
  formatTime24To12,
  getShareableAppOrigin,
  INSTITUTION_LABEL,
  OWNER_ADMIN_EMAIL,
  isBuiltInBatch,
  timeToMinutes,
  type AdminDoc,
  type AdminEmailGrantDoc,
  type BatchId,
  type BatchMeta,
  type BatchRoomDoc,
  type ClassroomDoc,
  type ParsedTimetableDraftSlot,
  type SubjectDoc,
  type TimetableSlotDoc,
  type UserPrivateDoc,
} from '../types';
import {
  adminReassignUserBatch,
  applyScannedTimetable,
  approveAllPendingBatchRooms,
  createClassroom,
  createSubject,
  deleteBatchRoom,
  deleteClassroom,
  deleteSubject,
  deleteTimetableSlot,
  fetchBatchSlotsAndSubjects,
  grantAdminByEmail,
  grantAdminRole,
  listAdminEmailGrants,
  listAdminsForAdmin,
  listAllUsersForAdmin,
  proposeBatchRooms,
  reviewBatchRoom,
  revokeAdminByEmail,
  revokeAdminRole,
  saveTimetableSlot,
  seedStreamSubjects,
  updateSubject,
} from '../lib/firestoreService';
import {
  CATEGORY_STYLES,
  classifyCourseCategory,
  deriveDefaultSubjectsForBatch,
  OFFICIAL_MASTER_TIMETABLES,
  OFFICIAL_STREAM_SUBJECTS,
} from '../data/masterTimetables';

type AdminTab = 'timetable' | 'subjects' | 'classrooms' | 'admins';

interface AdminPanelProps {
  adminUser: User;
  adminUid: string;
  adminEmail: string;
  activeBatch: BatchId;
  batchOptions: BatchMeta[];
  tenantScoped: boolean;
  universityName: string;
  onChangeBatch: (batch: BatchId) => void;
  timetableSlots: TimetableSlotDoc[];
  subjects: SubjectDoc[];
  classrooms: ClassroomDoc[];
  batchRooms: BatchRoomDoc[];
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  adminUser,
  adminUid,
  adminEmail,
  activeBatch,
  batchOptions,
  tenantScoped,
  universityName,
  onChangeBatch,
  timetableSlots,
  subjects,
  classrooms,
  batchRooms,
}) => {
  const [tab, setTab] = useState<AdminTab>('timetable');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Printed timetable scanner states
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanTargetBatch, setScanTargetBatch] = useState<BatchId | 'AUTO'>(activeBatch);
  const [scanning, setScanning] = useState(false);
  const [scanWarnings, setScanWarnings] = useState<string[]>([]);
  const [draftSlots, setDraftSlots] = useState<ParsedTimetableDraftSlot[]>([]);
  const [applyMode, setApplyMode] = useState<'replace' | 'merge'>('replace');
  const [syncCatalogs, setSyncCatalogs] = useState(true);
  const [publishingDraft, setPublishingDraft] = useState(false);

  // Manual single-slot form
  const [manualDay, setManualDay] = useState(1);
  const [manualStart, setManualStart] = useState('10:30');
  const [manualEnd, setManualEnd] = useState('11:30');
  const [manualSubject, setManualSubject] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualTeacher, setManualTeacher] = useState('');
  const [manualRoom, setManualRoom] = useState('');
  const [savingSlot, setSavingSlot] = useState(false);

  // Subjects CRUD
  const [newSubName, setNewSubName] = useState('');
  const [newSubCode, setNewSubCode] = useState('');
  const [newSubTeacher, setNewSubTeacher] = useState('');
  const [savingSubject, setSavingSubject] = useState(false);
  const [syncingSubjects, setSyncingSubjects] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubCode, setEditSubCode] = useState('');
  const [editSubTeacher, setEditSubTeacher] = useState('');

  // Classrooms & Batch Multi-Room Approvals
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomSubjectGroup, setNewRoomSubjectGroup] = useState('');
  const [newRoomLocation, setNewRoomLocation] = useState('');
  const [newRoomCapacity, setNewRoomCapacity] = useState(40);
  const [savingRoom, setSavingRoom] = useState(false);
  const [reviewingRoomId, setReviewingRoomId] = useState<string | null>(null);
  const [copiedBatchLink, setCopiedBatchLink] = useState<BatchId | null>(null);
  const [customShareOrigin, setCustomShareOrigin] = useState<string>(() => {
    try {
      return window.localStorage.getItem('classbell_share_origin_v1') || '';
    } catch {
      return '';
    }
  });

  // Admins & Members + Email Admin Grants
  const [allUsers, setAllUsers] = useState<UserPrivateDoc[]>([]);
  const [adminDocs, setAdminDocs] = useState<AdminDoc[]>([]);
  const [emailGrants, setEmailGrants] = useState<AdminEmailGrantDoc[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [updatingAdminUid, setUpdatingAdminUid] = useState<string | null>(null);

  // Send Admin Role by Email Form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [grantingEmail, setGrantingEmail] = useState(false);
  const [lastGrantedEmail, setLastGrantedEmail] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const pendingBatchRooms = useMemo(
    () => batchRooms.filter((r) => r.status === 'pending'),
    [batchRooms]
  );
  const approvedBatchRooms = useMemo(
    () => batchRooms.filter((r) => r.status === 'approved'),
    [batchRooms]
  );
  const rejectedBatchRooms = useMemo(
    () => batchRooms.filter((r) => r.status === 'rejected'),
    [batchRooms]
  );

  useEffect(() => {
    setScanTargetBatch(activeBatch);
    setEditingSubjectId(null);
  }, [activeBatch]);

  const usingDefaultSubjects = isBuiltInBatch(activeBatch) && subjects.length === 0;
  const displayedSubjects = useMemo(
    () =>
      subjects.length > 0
        ? subjects
        : isBuiltInBatch(activeBatch)
          ? deriveDefaultSubjectsForBatch(activeBatch)
          : [],
    [subjects, activeBatch]
  );

  const coreSubjects = useMemo(
    () =>
      displayedSubjects.filter((s) => classifyCourseCategory(s.name, s.code) !== 'COCURRICULAR'),
    [displayedSubjects]
  );

  const otherSubjects = useMemo(
    () =>
      displayedSubjects.filter((s) => classifyCourseCategory(s.name, s.code) === 'COCURRICULAR'),
    [displayedSubjects]
  );

  const showToast = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage((curr) => (curr === msg ? null : curr)), 5000);
  };

  const loadMembers = async () => {
    setLoadingMembers(true);
    setErrorMessage(null);
    try {
      let u: UserPrivateDoc[];
      let a: AdminDoc[];
      let e: AdminEmailGrantDoc[];
      if (tenantScoped) {
        u = await listAllUsersForAdmin(activeBatch);
        a = [];
        e = [];
      } else {
        [u, a, e] = await Promise.all([
          listAllUsersForAdmin(),
          listAdminsForAdmin(),
          listAdminEmailGrants(),
        ]);
      }
      setAllUsers(u);
      setAdminDocs(a);
      setEmailGrants(e);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load members.');
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    if (tab === 'admins') {
      void loadMembers();
    }
  }, [tab, activeBatch, tenantScoped]);

  const handleLoadOfficialIntoDraft = () => {
    const official = OFFICIAL_MASTER_TIMETABLES[activeBatch] || [];
    if (!official?.length) {
      showToast(`No built-in timetable is configured for ${BATCH_LABEL_MAP[activeBatch]}.`);
      return;
    }
    setDraftSlots(
      official.map((slot, idx) => ({
        tempId: `official_${Date.now()}_${idx}`,
        batch: slot.batch,
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
        subjectName: slot.subjectName,
        subjectCode: slot.subjectCode,
        teacherName: slot.teacherName,
        roomLabel: slot.roomLabel,
      }))
    );
    setScanWarnings([]);
    setApplyMode('replace');
    showToast(
      `Loaded ${official.length} official 2026–27 periods for ${BATCH_LABEL_MAP[activeBatch]}. Edit any cell below and click Publish.`
    );
  };

  const handleScanFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setScanning(true);
    setErrorMessage(null);
    setScanWarnings([]);

    try {
      const fileDataBase64 = await fileToBase64(file);
      const res = await fetch('/api/timetable/parse', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          fileDataBase64,
          mimeType: file.type || 'image/jpeg',
          targetBatch: scanTargetBatch === 'AUTO' ? undefined : scanTargetBatch,
        }),
      });

      const payload = (await res.json()) as {
        slots?: Array<Omit<ParsedTimetableDraftSlot, 'tempId'>>;
        warnings?: string[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Could not scan timetable image.');
      }

      const extracted = (payload.slots || []).map((s, idx) => ({
        ...s,
        tempId: `draft_${Date.now()}_${idx}`,
      }));

      setDraftSlots(extracted);
      setScanWarnings(payload.warnings || []);

      if (extracted.length === 0) {
        setErrorMessage(
          'No class slots were detected. Try a sharper, well-lit photo or PDF of the printed timetable.'
        );
      } else {
        showToast(`Extracted ${extracted.length} periods! Review below and publish when ready.`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to parse timetable.');
    } finally {
      setScanning(false);
    }
  };

  const updateDraftField = <K extends keyof ParsedTimetableDraftSlot>(
    tempId: string,
    field: K,
    value: ParsedTimetableDraftSlot[K]
  ) => {
    setDraftSlots((prev) =>
      prev.map((row) => (row.tempId === tempId ? {...row, [field]: value} : row))
    );
  };

  const addBlankDraftRow = () => {
    setDraftSlots((prev) => [
      ...prev,
      {
        tempId: `draft_manual_${Date.now()}`,
        batch: scanTargetBatch === 'AUTO' ? activeBatch : scanTargetBatch,
        dayOfWeek: 1,
        startTime: '10:30',
        endTime: '11:30',
        subjectName: '',
        subjectCode: '',
        teacherName: '',
        roomLabel: '',
      },
    ]);
  };

  const handlePublishDraft = async () => {
    const validRows = draftSlots.filter((r) => r.subjectName.trim().length > 0);
    if (validRows.length === 0) {
      setErrorMessage('Add at least one period with a subject name before publishing.');
      return;
    }

    setPublishingDraft(true);
    setErrorMessage(null);
    try {
      const affectedBatches = Array.from(new Set(validRows.map((r) => r.batch)));
      const existingSlotsByBatch: Partial<Record<BatchId, TimetableSlotDoc[]>> = {};
      const existingSubjectsByBatch: Partial<Record<BatchId, SubjectDoc[]>> = {};

      await Promise.all(
        affectedBatches.map(async (b) => {
          const data = await fetchBatchSlotsAndSubjects(b);
          existingSlotsByBatch[b] = data.slots;
          existingSubjectsByBatch[b] = data.subjects;
        })
      );

      const summary = await applyScannedTimetable({
        draftSlots: validRows,
        mode: applyMode,
        syncCatalogs,
        existingSlotsByBatch,
        existingSubjectsByBatch,
        existingClassrooms: classrooms,
        adminUid,
      });

      setDraftSlots([]);
      setScanWarnings([]);
      showToast(
        `Published ${summary.addedSlots} periods${
          syncCatalogs
            ? ` · synced ${summary.addedSubjects} new subjects & ${summary.addedRooms} new rooms`
            : ''
        }.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to publish timetable.');
    } finally {
      setPublishingDraft(false);
    }
  };

  const handleAddManualSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualSubject.trim()) return;
    setSavingSlot(true);
    setErrorMessage(null);
    try {
      await saveTimetableSlot({
        batch: activeBatch,
        dayOfWeek: manualDay,
        startTime: manualStart,
        endTime: manualEnd,
        subjectName: manualSubject,
        subjectCode: manualCode,
        teacherName: manualTeacher,
        roomLabel: manualRoom,
        adminUid,
      });
      setManualSubject('');
      setManualCode('');
      setManualTeacher('');
      setManualRoom('');
      showToast('Added period to weekly timetable.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save period.');
    } finally {
      setSavingSlot(false);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubName.trim()) return;
    setSavingSubject(true);
    setErrorMessage(null);
    try {
      if (usingDefaultSubjects) {
        const baseList = (OFFICIAL_STREAM_SUBJECTS[activeBatch] || []).map((s) => ({
          name: s.name,
          code: s.code,
          defaultTeacher: s.defaultTeacher,
        }));
        baseList.push({
          name: newSubName.trim(),
          code: newSubCode.trim(),
          defaultTeacher: newSubTeacher.trim(),
        });
        await seedStreamSubjects({
          batch: activeBatch,
          subjects: baseList,
          replaceExisting: false,
          adminUid,
        });
      } else {
        await createSubject({
          batch: activeBatch,
          name: newSubName,
          code: newSubCode,
          defaultTeacher: newSubTeacher,
          adminUid,
        });
      }
      setNewSubName('');
      setNewSubCode('');
      setNewSubTeacher('');
      showToast(`Added subject to ${BATCH_LABEL_MAP[activeBatch]}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add subject.');
    } finally {
      setSavingSubject(false);
    }
  };

  const startEditingSubject = (sub: SubjectDoc) => {
    setEditingSubjectId(sub.id);
    setEditSubName(sub.name);
    setEditSubCode(sub.code);
    setEditSubTeacher(sub.defaultTeacher);
  };

  const handleSaveEditedSubject = async (sub: SubjectDoc) => {
    if (!editSubName.trim()) return;
    setSavingSubject(true);
    setErrorMessage(null);
    try {
      if (usingDefaultSubjects) {
        const updatedList = displayedSubjects.map((item) =>
          item.id === sub.id
            ? {
                name: editSubName.trim(),
                code: editSubCode.trim(),
                defaultTeacher: editSubTeacher.trim(),
              }
            : {
                name: item.name,
                code: item.code,
                defaultTeacher: item.defaultTeacher,
              }
        );
        await seedStreamSubjects({
          batch: activeBatch,
          subjects: updatedList,
          replaceExisting: false,
          adminUid,
        });
      } else {
        await updateSubject({
          batch: activeBatch,
          id: sub.id,
          name: editSubName,
          code: editSubCode,
          defaultTeacher: editSubTeacher,
        });
      }
      setEditingSubjectId(null);
      showToast(`Updated "${editSubName.trim()}" for ${BATCH_LABEL_MAP[activeBatch]}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update subject.');
    } finally {
      setSavingSubject(false);
    }
  };

  const handleDeleteSubjectRow = async (sub: SubjectDoc) => {
    setSavingSubject(true);
    setErrorMessage(null);
    try {
      if (usingDefaultSubjects) {
        const remaining = displayedSubjects
          .filter((item) => item.id !== sub.id)
          .map((item) => ({
            name: item.name,
            code: item.code,
            defaultTeacher: item.defaultTeacher,
          }));
        await seedStreamSubjects({
          batch: activeBatch,
          subjects: remaining,
          replaceExisting: false,
          adminUid,
        });
      } else {
        await deleteSubject(activeBatch, sub.id);
      }
      if (editingSubjectId === sub.id) {
        setEditingSubjectId(null);
      }
      showToast(`Removed "${sub.name}" from ${BATCH_LABEL_MAP[activeBatch]}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete subject.');
    } finally {
      setSavingSubject(false);
    }
  };

  const handleSyncAllStreamsToCloud = async () => {
    setSyncingSubjects(true);
    setErrorMessage(null);
    try {
      let totalAdded = 0;
      let syncedGroups = 0;
      for (const batchMeta of BATCH_LIST) {
        const defaults = OFFICIAL_STREAM_SUBJECTS[batchMeta.id];
        if (!defaults?.length) continue;
        const existingData = await fetchBatchSlotsAndSubjects(batchMeta.id);
        const added = await seedStreamSubjects({
          batch: batchMeta.id,
          subjects: defaults,
          existingSubjects: existingData.subjects,
          replaceExisting: false,
          adminUid,
        });
        totalAdded += added;
        syncedGroups += 1;
      }
      showToast(
        syncedGroups === 0
          ? 'No built-in subject catalogs are configured for these groups.'
          : totalAdded > 0
            ? `Synced ${totalAdded} built-in subjects across ${syncedGroups} group${syncedGroups === 1 ? '' : 's'}.`
            : `Built-in subjects are already synced across ${syncedGroups} group${syncedGroups === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to sync subjects to cloud.');
    } finally {
      setSyncingSubjects(false);
    }
  };

  const handleRestoreOfficialStreamSubjects = async () => {
    const defaults = OFFICIAL_STREAM_SUBJECTS[activeBatch];
    if (!defaults?.length) {
      setErrorMessage(`No built-in subject catalog is configured for ${BATCH_LABEL_MAP[activeBatch]}.`);
      return;
    }
    setSyncingSubjects(true);
    setErrorMessage(null);
    try {
      const added = await seedStreamSubjects({
        batch: activeBatch,
        subjects: defaults,
        existingSubjects: subjects,
        replaceExisting: true,
        adminUid,
      });
      setEditingSubjectId(null);
      showToast(
        `Restored ${added} official 2026–27 subjects & teachers for ${BATCH_LABEL_MAP[activeBatch]}.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to restore official subjects.');
    } finally {
      setSyncingSubjects(false);
    }
  };

  const handleAddBatchRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    setSavingRoom(true);
    setErrorMessage(null);
    try {
      await proposeBatchRooms({
        batch: activeBatch,
        user: adminUser,
        isAdmin: true,
        rooms: [
          {
            name: newRoomName,
            subjectGroup: newRoomSubjectGroup,
            location: newRoomLocation,
            capacity: newRoomCapacity,
          },
        ],
      });
      setNewRoomName('');
      setNewRoomSubjectGroup('');
      setNewRoomLocation('');
      setNewRoomCapacity(40);
      showToast(`Added live room to ${BATCH_LABEL_MAP[activeBatch]}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add room.');
    } finally {
      setSavingRoom(false);
    }
  };

  const handleReviewBatchRoom = async (room: BatchRoomDoc, status: 'approved' | 'rejected') => {
    setReviewingRoomId(room.id);
    setErrorMessage(null);
    try {
      await reviewBatchRoom({
        batch: activeBatch,
        roomId: room.id,
        status,
        adminUser,
      });
      showToast(
        status === 'approved'
          ? `Approved "${room.name}" — it is now live for ${BATCH_LABEL_MAP[activeBatch]}.`
          : `Rejected room proposal "${room.name}".`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update room status.');
    } finally {
      setReviewingRoomId(null);
    }
  };

  const handleApproveAllPending = async () => {
    if (pendingBatchRooms.length === 0) return;
    setReviewingRoomId('ALL');
    setErrorMessage(null);
    try {
      const count = await approveAllPendingBatchRooms({
        batch: activeBatch,
        pendingRooms: pendingBatchRooms,
        adminUser,
      });
      showToast(`Approved all ${count} pending rooms for ${BATCH_LABEL_MAP[activeBatch]}!`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to approve pending rooms.');
    } finally {
      setReviewingRoomId(null);
    }
  };

  const handleUpdateShareOrigin = (value: string) => {
    setCustomShareOrigin(value);
    try {
      const cleaned = value.trim();
      if (cleaned) {
        window.localStorage.setItem('classbell_share_origin_v1', cleaned);
      } else {
        window.localStorage.removeItem('classbell_share_origin_v1');
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleCopyBatchRegistrationLink = async (batch: BatchId, includeMessage = false) => {
    const url = buildBatchInviteUrl(batch, customShareOrigin);
    const text = includeMessage
      ? `Join ClassBell for ${BATCH_LABEL_MAP[batch]} (${universityName || 'your university'}) using your official cohort link so your account is verified for ${BATCH_LABEL_MAP[batch]} teacher-arrival alerts:\n${url}`
      : url;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedBatchLink(batch);
      showToast(
        includeMessage
          ? `Copied ${BATCH_LABEL_MAP[batch]} WhatsApp registration message!`
          : `Copied ${BATCH_LABEL_MAP[batch]} registration link!`
      );
      window.setTimeout(() => setCopiedBatchLink((curr) => (curr === batch ? null : curr)), 2500);
    } else {
      showToast(`Tap the link box to select & copy: ${url}`);
    }
  };

  const handleReassignStudentBatch = async (member: UserPrivateDoc, nextBatch: BatchId) => {
    if (member.batch === nextBatch) return;
    setUpdatingAdminUid(member.uid);
    setErrorMessage(null);
    try {
      await adminReassignUserBatch(member, nextBatch);
      showToast(`Moved ${member.displayName} to ${BATCH_LABEL_MAP[nextBatch]}.`);
      await loadMembers();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to reassign batch.');
    } finally {
      setUpdatingAdminUid(null);
    }
  };

  const handleAddClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    setSavingRoom(true);
    setErrorMessage(null);
    try {
      await createClassroom({
        name: newRoomName,
        location: newRoomLocation,
        capacity: newRoomCapacity,
        adminUid,
      });
      setNewRoomName('');
      setNewRoomLocation('');
      setNewRoomCapacity(60);
      showToast('Added shared campus classroom.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add classroom.');
    } finally {
      setSavingRoom(false);
    }
  };

  const handleGrantAdminByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteEmail.trim().toLowerCase();
    if (!cleaned) return;
    setGrantingEmail(true);
    setErrorMessage(null);
    try {
      const granted = await grantAdminByEmail({
        email: cleaned,
        note: inviteNote.trim(),
        grantedByUid: adminUid,
        grantedByEmail: adminEmail || OWNER_ADMIN_EMAIL,
      });
      setLastGrantedEmail(granted);
      setInviteEmail('');
      setInviteNote('');
      showToast(`Admin role granted to ${granted}. They have full admin access as soon as they sign in.`);
      await loadMembers();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to grant admin role by email.');
    } finally {
      setGrantingEmail(false);
    }
  };

  const handleRevokeEmailGrant = async (email: string) => {
    setUpdatingAdminUid(email);
    setErrorMessage(null);
    try {
      await revokeAdminByEmail(email);
      const matchingUidDoc = adminDocs.find((a) => a.email.toLowerCase() === email.toLowerCase());
      if (matchingUidDoc) {
        await revokeAdminRole(matchingUidDoc.uid);
      }
      if (lastGrantedEmail === email) {
        setLastGrantedEmail(null);
      }
      showToast(`Revoked admin role for ${email}.`);
      await loadMembers();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to revoke email admin role.');
    } finally {
      setUpdatingAdminUid(null);
    }
  };

  const buildInviteMessage = (targetEmail: string) => {
    const appUrl = getShareableAppOrigin(customShareOrigin);
    return `You have been granted Admin access on ClassBell (${INSTITUTION_LABEL}).\n\nSign in with Google using ${targetEmail} to manage timetables, subjects, classrooms, and live class alerts:\n${appUrl}`;
  };

  const buildMailtoHref = (targetEmail: string) => {
    const subject = encodeURIComponent('ClassBell Admin Access Granted');
    const body = encodeURIComponent(buildInviteMessage(targetEmail));
    return `mailto:${encodeURIComponent(targetEmail)}?subject=${subject}&body=${body}`;
  };

  const handleCopyInvite = async (targetEmail: string) => {
    const ok = await copyTextToClipboard(buildInviteMessage(targetEmail));
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2500);
    } else {
      showToast('Copy failed — use the Open Email Draft button instead.');
    }
  };

  const adminUidSet = useMemo(() => new Set(adminDocs.map((a) => a.uid)), [adminDocs]);
  const adminEmailSet = useMemo(
    () => new Set(emailGrants.map((g) => g.email.toLowerCase())),
    [emailGrants]
  );
  const signedInEmails = useMemo(
    () => new Set(allUsers.map((u) => u.email.toLowerCase())),
    [allUsers]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        BATCH_LABEL_MAP[u.batch].toLowerCase().includes(q)
    );
  }, [allUsers, memberSearch]);

  const handleToggleAdmin = async (member: UserPrivateDoc) => {
    if (member.email.toLowerCase() === OWNER_ADMIN_EMAIL) return;
    setUpdatingAdminUid(member.uid);
    setErrorMessage(null);
    try {
      const hasUidAdmin = adminUidSet.has(member.uid);
      const hasEmailAdmin = adminEmailSet.has(member.email.toLowerCase());
      if (hasUidAdmin || hasEmailAdmin) {
        if (hasUidAdmin) await revokeAdminRole(member.uid);
        if (hasEmailAdmin) await revokeAdminByEmail(member.email);
        showToast(`Removed admin access from ${member.displayName}.`);
      } else {
        await grantAdminRole({targetUser: member, grantedByUid: adminUid});
        showToast(`Promoted ${member.displayName} to Admin.`);
      }
      await loadMembers();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update admin role.');
    } finally {
      setUpdatingAdminUid(null);
    }
  };

  const sortedActiveSlots = useMemo(() => {
    return [...timetableSlots].sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      return timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    });
  }, [timetableSlots]);

  return (
    <div className="space-y-6">
      {/* Header + Batch Context */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-400">Admin Console</p>
          <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-white">
            {tenantScoped ? universityName : 'Timetables, Catalogs & Roles'}
          </h2>
          <p className="mt-1 text-sm text-white/60">
            {tenantScoped
              ? 'Add your cohort timetable and subjects, then share the registration link with students.'
              : 'Scan printed timetables to refresh schedules anytime, manage subjects & rooms, and send admin roles to any email.'}
          </p>
        </div>

        {(tab === 'timetable' || tab === 'subjects' || tab === 'classrooms') && (
          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
            {batchOptions.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onChangeBatch(b.id)}
                className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                  activeBatch === b.id
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Admin Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        {(
          [
            {id: 'timetable', label: 'Printed Timetable', icon: FileSpreadsheet},
            {id: 'subjects', label: `Subjects (${displayedSubjects.length})`, icon: BookOpen},
            {
              id: 'classrooms',
              label:
                pendingBatchRooms.length > 0
                  ? `Rooms (${pendingBatchRooms.length} pending)`
                  : `Rooms (${approvedBatchRooms.length + classrooms.length})`,
              icon: DoorOpen,
            },
            {id: 'admins', label: tenantScoped ? 'Registration' : 'Batch Links & Admins', icon: Users},
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
                active
                  ? 'bg-white text-slate-950'
                  : 'border border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-sm text-rose-200">
          {errorMessage}
        </div>
      )}

      {/* TAB 1: PRINTED TIMETABLE SCANNER & EDITOR */}
      {tab === 'timetable' && (
        <div className="space-y-6">
          <div className="glass-card-elevated rounded-2xl p-5 sm:p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-white">
                  {tenantScoped ? 'Build Cohort Timetable' : 'Scan or Edit Printed Timetable'}
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-white/65 max-w-2xl">
                  {tenantScoped
                    ? 'Add periods manually for your university, then publish them for students.'
                    : 'Built-in timetable data is available for some groups. Upload a printed schedule or add periods manually to set up any other group.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {OFFICIAL_MASTER_TIMETABLES[activeBatch]?.length ? (
                  <button
                    type="button"
                    onClick={handleLoadOfficialIntoDraft}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 whitespace-nowrap"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Edit Built-in Timetable</span>
                  </button>
                ) : null}

                {!tenantScoped && <select
                  value={scanTargetBatch}
                  onChange={(e) => setScanTargetBatch(e.target.value as BatchId | 'AUTO')}
                  className="min-h-[44px] rounded-xl border border-white/15 bg-slate-900 px-3 text-xs font-semibold text-white focus:border-emerald-400 focus:outline-none"
                >
                  {batchOptions.map((option) => (
                    <option key={option.id} value={option.id}>Target: {option.label}</option>
                  ))}
                  <option value="AUTO">Auto-detect all groups</option>
                </select>}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleScanFileChange}
                  className="hidden"
                />

                {!tenantScoped && <button
                  type="button"
                  disabled={scanning}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 text-xs sm:text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
                >
                  {scanning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Reading Timetable...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>Upload Photo or PDF</span>
                    </>
                  )}
                </button>}
              </div>
            </div>

            {scanWarnings.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs text-amber-200 space-y-1">
                <p className="font-semibold">Scanner notes — please double-check:</p>
                {scanWarnings.map((w, i) => (
                  <p key={i}>• {w}</p>
                ))}
              </div>
            )}

            {draftSlots.length > 0 && (
              <div className="mt-6 border-t border-white/10 pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-base font-bold text-white">
                      Review Draft Periods ({draftSlots.length})
                    </h4>
                    <p className="text-xs text-white/55">
                      Edit any cell inline before publishing to students.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={addBlankDraftRow}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-xs font-semibold text-white hover:bg-white/10"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Row</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftSlots([])}
                      className="min-h-[38px] rounded-xl border border-white/10 px-3 text-xs text-white/60 hover:text-white"
                    >
                      Discard
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="bg-white/[0.04] text-white/60">
                      <tr>
                        <th className="px-2.5 py-2.5">Batch</th>
                        <th className="px-2.5 py-2.5">Day</th>
                        <th className="px-2.5 py-2.5">Start</th>
                        <th className="px-2.5 py-2.5">End</th>
                        <th className="px-2.5 py-2.5">Subject</th>
                        <th className="px-2.5 py-2.5">Room</th>
                        <th className="px-2.5 py-2.5">Teacher</th>
                        <th className="px-2.5 py-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.07]">
                      {draftSlots.map((row) => (
                        <tr key={row.tempId}>
                          <td className="p-2">
                            <select
                              value={row.batch}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'batch', e.target.value as BatchId)
                              }
                              className="h-9 rounded-lg border border-white/10 bg-slate-900 px-2 text-xs text-white"
                            >
                              {batchOptions.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={row.dayOfWeek}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'dayOfWeek', Number(e.target.value))
                              }
                              className="h-9 rounded-lg border border-white/10 bg-slate-900 px-2 text-xs text-white"
                            >
                              {[1, 2, 3, 4, 5, 6].map((d) => (
                                <option key={d} value={d}>
                                  {DAY_LABELS[d].short}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="time"
                              value={row.startTime}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'startTime', e.target.value)
                              }
                              className="h-9 rounded-lg border border-white/10 bg-white/[0.05] px-2 font-mono text-xs text-white"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="time"
                              value={row.endTime}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'endTime', e.target.value)
                              }
                              className="h-9 rounded-lg border border-white/10 bg-white/[0.05] px-2 font-mono text-xs text-white"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              maxLength={80}
                              value={row.subjectName}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'subjectName', e.target.value)
                              }
                              placeholder="Subject name"
                              className="h-9 w-full min-w-[160px] rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-xs text-white"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              maxLength={40}
                              value={row.roomLabel}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'roomLabel', e.target.value)
                              }
                              placeholder="Room"
                              className="h-9 w-24 rounded-lg border border-white/10 bg-white/[0.05] px-2 font-mono text-xs text-white"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              maxLength={60}
                              value={row.teacherName}
                              onChange={(e) =>
                                updateDraftField(row.tempId, 'teacherName', e.target.value)
                              }
                              placeholder="Teacher"
                              className="h-9 w-32 rounded-lg border border-white/10 bg-white/[0.05] px-2 text-xs text-white"
                            />
                          </td>
                          <td className="p-2">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftSlots((prev) =>
                                  prev.filter((item) => item.tempId !== row.tempId)
                                )
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/45 hover:bg-rose-500/15 hover:text-rose-300"
                              aria-label="Remove row"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setApplyMode('replace')}
                        className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition ${
                          applyMode === 'replace'
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-white/10 text-white/60 hover:text-white'
                        }`}
                      >
                        Replace Batch Timetable (Recommended)
                      </button>
                      <button
                        type="button"
                        onClick={() => setApplyMode('merge')}
                        className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition ${
                          applyMode === 'merge'
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-white/10 text-white/60 hover:text-white'
                        }`}
                      >
                        Merge with Existing
                      </button>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-white/70 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncCatalogs}
                        onChange={(e) => setSyncCatalogs(e.target.checked)}
                        className="h-4 w-4 accent-emerald-500"
                      />
                      <span>Auto-add newly detected subjects & classrooms to official catalogs</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={publishingDraft}
                    onClick={() => void handlePublishDraft()}
                    className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    <Check className="h-4 w-4" />
                    <span>{publishingDraft ? 'Publishing...' : 'Publish Timetable'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleAddManualSlot}
              className="glass-card rounded-2xl p-5 lg:col-span-4 space-y-3.5 self-start"
            >
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-sky-400" />
                <h3 className="text-base font-bold text-white">Add Single Period</h3>
              </div>
              <p className="text-xs text-white/55">
                Add a custom period override to {BATCH_LABEL_MAP[activeBatch]} in the cloud.
              </p>

              <div>
                <label className="text-xs text-white/65">Day</label>
                <select
                  value={manualDay}
                  onChange={(e) => setManualDay(Number(e.target.value))}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-slate-900 px-3 text-sm text-white"
                >
                  {[1, 2, 3, 4, 5, 6].map((d) => (
                    <option key={d} value={d}>
                      {DAY_LABELS[d].full}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-white/65">Start</label>
                  <input
                    type="time"
                    required
                    value={manualStart}
                    onChange={(e) => setManualStart(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 font-mono text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-white/65">End</label>
                  <input
                    type="time"
                    required
                    value={manualEnd}
                    onChange={(e) => setManualEnd(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 font-mono text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-white/65">Subject Name</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={manualSubject}
                  onChange={(e) => setManualSubject(e.target.value)}
                  placeholder="e.g. MAJ-2.1"
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-white/65">Room</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={manualRoom}
                    onChange={(e) => setManualRoom(e.target.value)}
                    placeholder="Room 204"
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35"
                  />
                </div>
                <div>
                  <label className="text-xs text-white/65">Teacher</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={manualTeacher}
                    onChange={(e) => setManualTeacher(e.target.value)}
                    placeholder="P.SAHOO"
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingSlot}
                className="w-full min-h-[44px] rounded-xl bg-white text-sm font-bold text-slate-950 hover:bg-white/90 disabled:opacity-60"
              >
                {savingSlot ? 'Adding...' : 'Add Period'}
              </button>
            </form>

            <div className="glass-card rounded-2xl p-5 lg:col-span-8">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-base font-bold text-white">
                  Cloud Overrides — {BATCH_LABEL_MAP[activeBatch]}
                </h3>
                <span className="font-mono text-xs text-white/55 tabular-nums">
                  {sortedActiveSlots.length > 0
                    ? `${sortedActiveSlots.length} custom periods`
                    : tenantScoped
                      ? 'No timetable published'
                      : OFFICIAL_MASTER_TIMETABLES[activeBatch]?.length
                        ? 'Using built-in master timetable'
                        : 'No timetable published yet'}
                </span>
              </div>

              {sortedActiveSlots.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-sm text-white/65">
                    {OFFICIAL_MASTER_TIMETABLES[activeBatch]?.length
                      ? `Students currently see the built-in timetable for ${BATCH_LABEL_MAP[activeBatch]}.`
                      : `No timetable has been published for ${BATCH_LABEL_MAP[activeBatch]} yet.`}
                  </p>
                  <p className="text-xs text-white/45">
                    Load a built-in timetable when available, upload a printed schedule, or add
                    periods manually to publish this group's schedule.
                  </p>
                  {!tenantScoped && (
                    <p className="text-xs text-white/45">
                      Upload a printed schedule or add periods manually whenever you want to publish
                      custom revisions.
                    </p>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.07] max-h-[480px] overflow-y-auto pr-1">
                  {sortedActiveSlots.map((slot) => (
                    <div
                      key={slot.id}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-white/55 font-mono tabular-nums">
                          <span className="font-sans font-semibold text-emerald-400">
                            {DAY_LABELS[slot.dayOfWeek]?.short}
                          </span>
                          <span>
                            {formatTime24To12(slot.startTime)} – {formatTime24To12(slot.endTime)}
                          </span>
                          {slot.roomLabel && <span>· {slot.roomLabel}</span>}
                        </div>
                        <p className="mt-0.5 font-semibold text-white truncate">
                          {slot.subjectName}
                          {slot.teacherName ? (
                            <span className="ml-2 font-normal text-xs text-white/55">
                              ({slot.teacherName})
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteTimetableSlot(activeBatch, slot.id)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/40 hover:bg-rose-500/15 hover:text-rose-300"
                        aria-label="Delete period"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUBJECTS CATALOG */}
      {tab === 'subjects' && (
        <div className="space-y-5">
          {/* Stream Switcher & Sync Bar */}
          <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white">
                Group Subjects & Assigned Teachers
              </h3>
              <p className="mt-0.5 text-xs text-white/60">
                Add and manage the subject catalog for each group. Built-in catalogs are available
                for the default B.Ed. groups.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!tenantScoped && (
                <button
                  type="button"
                  disabled={syncingSubjects}
                  onClick={() => void handleSyncAllStreamsToCloud()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{syncingSubjects ? 'Syncing...' : 'Sync Built-in Catalogs to Cloud'}</span>
                </button>
              )}
              {!tenantScoped &&
                OFFICIAL_STREAM_SUBJECTS[activeBatch]?.length &&
                !usingDefaultSubjects && (
                <button
                  type="button"
                  disabled={syncingSubjects}
                  onClick={() => void handleRestoreOfficialStreamSubjects()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-60 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restore {BATCH_LABEL_MAP[activeBatch]} Defaults</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleAddSubject}
              className="glass-card rounded-2xl p-5 lg:col-span-4 space-y-3.5 self-start"
            >
              <h3 className="text-base font-bold text-white">
                Add Subject ({BATCH_LABEL_MAP[activeBatch]})
              </h3>
              <div>
                <label className="text-xs text-white/65">Subject Name</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="e.g. Evolution of Indian Education (EIE)"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-white/65">Paper Code (optional)</label>
                <input
                  type="text"
                  maxLength={24}
                  value={newSubCode}
                  onChange={(e) => setNewSubCode(e.target.value)}
                  placeholder="e.g. EIE, UI, MAJ-2.1, L-1"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 font-mono text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-white/65">Assigned Teacher(s)</label>
                <input
                  type="text"
                  maxLength={60}
                  value={newSubTeacher}
                  onChange={(e) => setNewSubTeacher(e.target.value)}
                  placeholder="e.g. P.SAHOO, SDS, RB, JD"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={savingSubject}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {savingSubject ? 'Saving...' : 'Add Subject'}
              </button>
            </form>

            <div className="glass-card rounded-2xl p-5 lg:col-span-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-base font-bold text-white">
                    {BATCH_LABEL_MAP[activeBatch]} Subjects ({displayedSubjects.length})
                  </h3>
                  <p className="text-xs text-white/50">
                    {usingDefaultSubjects
                      ? 'Built-in 2026–27 official stream list · edits auto-save to cloud'
                      : 'Cloud-synced stream subject catalog'}
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
                  {batchOptions.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onChangeBatch(b.id)}
                      className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition whitespace-nowrap ${
                        activeBatch === b.id
                          ? 'bg-white text-slate-950'
                          : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              {(
                [
                  {title: 'Core Subjects', items: coreSubjects},
                  {title: 'Co-Curricular & Others', items: otherSubjects},
                ] as const
              ).map((section) =>
                section.items.length === 0 ? null : (
                  <div key={section.title} className="space-y-1">
                    <div className="flex items-center justify-between px-1 pb-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                        {section.title}
                      </p>
                      <span className="font-mono text-[11px] text-white/40 tabular-nums">
                        {section.items.length}
                      </span>
                    </div>
                    <div className="divide-y divide-white/[0.07] rounded-xl border border-white/10 bg-white/[0.02]">
                      {section.items.map((sub) => {
                        const cat = classifyCourseCategory(sub.name, sub.code);
                        const style = CATEGORY_STYLES[cat];
                        const isEditing = editingSubjectId === sub.id;

                        return (
                          <div key={sub.id} className="p-3.5 sm:px-4">
                            {isEditing ? (
                              <div className="space-y-3">
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                  <div className="sm:col-span-5">
                                    <label className="text-[11px] text-white/55">Subject Name</label>
                                    <input
                                      type="text"
                                      maxLength={80}
                                      value={editSubName}
                                      onChange={(e) => setEditSubName(e.target.value)}
                                      className="mt-1 w-full min-h-[40px] rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                    />
                                  </div>
                                  <div className="sm:col-span-3">
                                    <label className="text-[11px] text-white/55">Code</label>
                                    <input
                                      type="text"
                                      maxLength={24}
                                      value={editSubCode}
                                      onChange={(e) => setEditSubCode(e.target.value)}
                                      className="mt-1 w-full min-h-[40px] rounded-lg border border-white/15 bg-slate-900 px-2.5 font-mono text-xs text-white focus:border-emerald-400 focus:outline-none"
                                    />
                                  </div>
                                  <div className="sm:col-span-4">
                                    <label className="text-[11px] text-white/55">Teachers</label>
                                    <input
                                      type="text"
                                      maxLength={60}
                                      value={editSubTeacher}
                                      onChange={(e) => setEditSubTeacher(e.target.value)}
                                      className="mt-1 w-full min-h-[40px] rounded-lg border border-white/15 bg-slate-900 px-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                                    />
                                  </div>
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingSubjectId(null)}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 px-3 text-xs text-white/70 hover:text-white"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                    <span>Cancel</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingSubject || !editSubName.trim()}
                                    onClick={() => void handleSaveEditedSubject(sub)}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Save</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0">
                                  <span
                                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-sm ${style.swatch}`}
                                  />
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-white">
                                      {sub.name}
                                      {sub.code ? (
                                        <span className="ml-2 font-mono text-xs font-medium text-white/45">
                                          {sub.code}
                                        </span>
                                      ) : null}
                                    </p>
                                    <p className="mt-0.5 text-xs text-emerald-300/85">
                                      <span className="text-white/45">Teachers: </span>
                                      {sub.defaultTeacher || 'TBA'}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => startEditingSubject(sub)}
                                    className="flex h-9 w-9 items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white"
                                    aria-label={`Edit ${sub.name}`}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingSubject}
                                    onClick={() => void handleDeleteSubjectRow(sub)}
                                    className="flex h-9 w-9 items-center justify-center rounded-lg text-white/45 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                                    aria-label={`Delete ${sub.name}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BATCH MULTI-ROOM APPROVALS & CLASSROOMS DIRECTORY */}
      {tab === 'classrooms' && (
        <div className="space-y-6">
          {/* Pending Approval Queue */}
          <div className="glass-card-elevated rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Student Multi-Room Approval Queue · {BATCH_LABEL_MAP[activeBatch]}</span>
                </p>
                <h3 className="mt-0.5 text-lg font-bold text-white">
                  Pending Rooms ({pendingBatchRooms.length})
                </h3>
                <p className="mt-0.5 text-xs text-white/60">
                  Students can propose multiple rooms for parallel Major &amp; Minor classes.
                  Approve a room below to make it live immediately for {BATCH_LABEL_MAP[activeBatch]}.
                </p>
              </div>
              {pendingBatchRooms.length > 0 && (
                <button
                  type="button"
                  disabled={reviewingRoomId !== null}
                  onClick={() => void handleApproveAllPending()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {reviewingRoomId === 'ALL'
                      ? 'Approving...'
                      : `Approve All (${pendingBatchRooms.length})`}
                  </span>
                </button>
              )}
            </div>

            {pendingBatchRooms.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.02] py-6 text-center text-xs text-white/50">
                No pending room proposals for {BATCH_LABEL_MAP[activeBatch]} right now.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.07] rounded-xl border border-amber-400/25 bg-amber-500/[0.04]">
                {pendingBatchRooms.map((room) => {
                  const busy = reviewingRoomId === room.id || reviewingRoomId === 'ALL';
                  return (
                    <div
                      key={room.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white">
                          <span className="font-mono">{room.name}</span>
                          {room.subjectGroup ? (
                            <span className="ml-2 font-sans text-xs font-medium text-emerald-300">
                              · {room.subjectGroup}
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 text-xs text-white/60">
                          {room.location || 'Main Campus'} · {room.capacity} seats · Proposed by{' '}
                          <strong className="text-white/85">{room.proposedByName}</strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewBatchRoom(room, 'approved')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Approve &amp; Go Live</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewBatchRoom(room, 'rejected')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Add Live Batch Room Form */}
            <form
              onSubmit={handleAddBatchRoom}
              className="glass-card rounded-2xl p-5 lg:col-span-4 space-y-3.5 self-start"
            >
              <h3 className="text-base font-bold text-white">
                Add Live Room ({BATCH_LABEL_MAP[activeBatch]})
              </h3>
              <div>
                <label className="text-xs text-white/65">Room Name / Number</label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="e.g. Room 204 or Physics Lab"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35"
                />
              </div>
              <div>
                <label className="text-xs text-white/65">Major / Minor Group (optional)</label>
                <input
                  type="text"
                  maxLength={60}
                  value={newRoomSubjectGroup}
                  onChange={(e) => setNewRoomSubjectGroup(e.target.value)}
                  placeholder="e.g. Major-2.1 · Physics"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35"
                />
              </div>
              <div>
                <label className="text-xs text-white/65">Building / Floor (optional)</label>
                <input
                  type="text"
                  maxLength={60}
                  value={newRoomLocation}
                  onChange={(e) => setNewRoomLocation(e.target.value)}
                  placeholder="e.g. School of Education Block"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 text-sm text-white placeholder:text-white/35"
                />
              </div>
              <div>
                <label className="text-xs text-white/65">Approx. Seating Capacity</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={newRoomCapacity}
                  onChange={(e) => setNewRoomCapacity(Number(e.target.value) || 40)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-3 font-mono text-sm text-white"
                />
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={savingRoom}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {savingRoom ? 'Saving...' : `Add Live to ${BATCH_LABEL_MAP[activeBatch]}`}
                </button>
                {!tenantScoped && <button
                  type="button"
                  disabled={savingRoom || !newRoomName.trim()}
                  onClick={(e) => void handleAddClassroom(e)}
                  className="w-full min-h-[40px] rounded-xl border border-white/12 bg-white/[0.04] text-xs font-semibold text-white/75 hover:bg-white/10 disabled:opacity-50"
                >
                  Add as Shared Room (All 3 Batches)
                </button>}
              </div>
            </form>

            {/* Approved Live Rooms & Shared Classrooms List */}
            <div className="glass-card rounded-2xl p-5 lg:col-span-8 space-y-5">
              <div>
                <h3 className="text-base font-bold text-white border-b border-white/10 pb-3">
                  Live Approved Rooms — {BATCH_LABEL_MAP[activeBatch]} ({approvedBatchRooms.length})
                </h3>
                {approvedBatchRooms.length === 0 ? (
                  <p className="py-6 text-center text-xs text-white/50">
                    No approved multi-rooms for {BATCH_LABEL_MAP[activeBatch]} yet. Add one on the
                    left or approve student proposals above.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.07]">
                    {approvedBatchRooms.map((room) => (
                      <div key={room.id} className="flex items-center justify-between gap-4 py-3.5">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            <span className="font-mono">{room.name}</span>
                            {room.subjectGroup ? (
                              <span className="ml-2 text-xs font-medium text-emerald-300">
                                · {room.subjectGroup}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs text-white/55">
                            {room.location || 'Main Campus'} · Capacity {room.capacity} · Approved
                            by {room.approvedByName || 'Admin'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void deleteBatchRoom(activeBatch, room.id)}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/45 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label={`Delete ${room.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {rejectedBatchRooms.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-white/50 border-b border-white/10 pb-2">
                    Rejected Proposals ({rejectedBatchRooms.length})
                  </p>
                  <div className="divide-y divide-white/[0.07]">
                    {rejectedBatchRooms.map((room) => (
                      <div key={room.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0 text-xs text-white/55">
                          <span className="font-mono text-white/75">{room.name}</span>
                          {room.subjectGroup ? ` · ${room.subjectGroup}` : ''} (by{' '}
                          {room.proposedByName})
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleReviewBatchRoom(room, 'approved')}
                            className="rounded-lg border border-emerald-400/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/15"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteBatchRoom(activeBatch, room.id)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/40 hover:text-rose-300"
                            aria-label={`Delete ${room.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {classrooms.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-white border-b border-white/10 pb-2.5">
                    Shared Campus Rooms ({classrooms.length})
                  </h4>
                  <div className="divide-y divide-white/[0.07]">
                    {classrooms.map((room) => (
                      <div key={room.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-mono text-sm font-semibold text-white">{room.name}</p>
                          <p className="text-xs text-white/55">
                            {room.location || 'Main Campus'} · Capacity {room.capacity}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void deleteClassroom(room.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-white/45 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label={`Delete ${room.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BATCH REGISTRATION LINKS + SEND ADMIN ROLE BY EMAIL + SIGNED-IN MEMBERS */}
      {tab === 'admins' && tenantScoped && (
        <div className="space-y-5">
          <section className="glass-card-elevated rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-emerald-300">
              <Link2 className="h-4 w-4" />
              <span className="text-xs font-semibold">Student registration</span>
            </div>
            <h3 className="text-lg font-bold text-white">{BATCH_LABEL_MAP[activeBatch]}</h3>
            <p className="text-sm text-white/65">
              Share this link with students in {universityName}. They sign in with Google and are
              enrolled in this cohort automatically.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                readOnly
                value={buildBatchInviteUrl(activeBatch, customShareOrigin)}
                aria-label="Cohort registration link"
                onClick={(event) => event.currentTarget.select()}
                className="min-w-0 flex-1 rounded-xl border border-white/12 bg-slate-950/60 px-3 text-xs text-white/80"
              />
              <button
                type="button"
                onClick={() => void handleCopyBatchRegistrationLink(activeBatch)}
                className="min-h-[42px] rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950"
              >
                {copiedBatchLink === activeBatch ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <p className="text-xs text-white/50">
              Students need a verified Google account. Only members enrolled in this cohort can
              post arrival alerts.
            </p>
          </section>
          <section className="glass-card rounded-2xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-white">Registered students ({allUsers.length})</h4>
            {allUsers.map((member) => (
              <p key={member.uid} className="border-t border-white/[0.07] pt-3 text-sm text-white/75">
                {member.displayName} <span className="text-white/40">· {member.email}</span>
              </p>
            ))}
            {allUsers.length === 0 && (
              <p className="text-xs text-white/50">No students have joined this cohort yet.</p>
            )}
          </section>
        </div>
      )}
      {tab === 'admins' && !tenantScoped && (
        <div className="space-y-6">
          {/* Batch-Specific Student Registration Links */}
          <div className="glass-card-elevated rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <div className="flex items-center gap-2 text-sky-400">
                <Link2 className="h-4 w-4" />
                <span className="text-xs font-semibold">Anti-Chaos Batch-Locked Registration</span>
              </div>
              <h3 className="mt-1 text-lg font-bold text-white">
                Batch-Specific Student Registration Links
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-white/60">
                Share each stream's unique link in its own class group. Students who register
                through a link have that batch embedded in their account so they can press{' '}
                <strong className="text-white/85">Teacher Arrived</strong> and propose rooms only
                for their own class, while still viewing all other classes in read-only mode.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <label className="text-[11px] font-semibold text-white/65">
                  Public / Shared App URL (automatically uses your shareable app address)
                </label>
                <input
                  type="url"
                  value={customShareOrigin}
                  onChange={(e) => handleUpdateShareOrigin(e.target.value)}
                  placeholder={getShareableAppOrigin()}
                  className="mt-1 w-full min-h-[38px] rounded-lg border border-white/12 bg-white/[0.04] px-3 font-mono text-xs text-white placeholder:text-emerald-300/80 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              {customShareOrigin && (
                <button
                  type="button"
                  onClick={() => handleUpdateShareOrigin('')}
                  className="min-h-[36px] self-end rounded-lg border border-white/15 bg-white/[0.05] px-3 text-xs font-semibold text-white/75 hover:bg-white/10 whitespace-nowrap"
                >
                  Use Default
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {batchOptions.map((b) => {
                const url = buildBatchInviteUrl(b.id, customShareOrigin);
                const copied = copiedBatchLink === b.id;
                return (
                  <div
                    key={b.id}
                    className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-white">{b.label}</p>
                      <p className="text-[11px] text-white/50">{b.tagline}</p>
                      <input
                        type="text"
                        readOnly
                        aria-label={`${b.label} registration link`}
                        value={url}
                        onClick={(e) => e.currentTarget.select()}
                        className="mt-2.5 w-full rounded-lg border border-white/10 bg-slate-950/70 px-2.5 py-2 font-mono text-[11px] text-emerald-300 focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyBatchRegistrationLink(b.id, false)}
                        className="flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{copied ? 'Copied!' : 'Copy Link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyBatchRegistrationLink(b.id, true)}
                        className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] px-2.5 text-xs font-semibold text-white/80 hover:bg-white/10 whitespace-nowrap"
                      >
                        Share
                      </button>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ${b.label} registration link`}
                        aria-label={`Open ${b.label} registration link`}
                        className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] text-white/80 hover:bg-white/10 hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Send Admin Role by Email Card */}
          <div className="glass-card-elevated rounded-2xl p-5 sm:p-6 space-y-5">
            <div>
              <div className="flex items-center gap-2 text-emerald-400">
                <Mail className="h-4 w-4" />
                <span className="text-xs font-semibold">Instant Email Role Assignment</span>
              </div>
              <h3 className="mt-1 text-lg font-bold text-white">
                Send Admin Role to a User's Email
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-white/60">
                Enter any student or CR's Google email address — even if they haven't signed into
                ClassBell yet. They automatically receive Admin permissions (including approving
                student room requests) as soon as they sign in with that email.
              </p>
            </div>

            <form
              onSubmit={handleGrantAdminByEmail}
              className="grid grid-cols-1 md:grid-cols-12 gap-3"
            >
              <div className="md:col-span-5">
                <label className="text-xs text-white/65">Recipient Google Email</label>
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="classmate.cr@gmail.com"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="md:col-span-4">
                <label className="text-xs text-white/65">Role Label / Batch (optional)</label>
                <input
                  type="text"
                  maxLength={100}
                  value={inviteNote}
                  onChange={(e) => setInviteNote(e.target.value)}
                  placeholder="e.g. Department Batch Admin"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="md:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={grantingEmail}
                  className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 text-xs sm:text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
                >
                  <Send className="h-4 w-4" />
                  <span>{grantingEmail ? 'Granting...' : 'Grant Admin Role'}</span>
                </button>
              </div>
            </form>

            {/* Instant Share / Email Draft Strip after Granting */}
            {lastGrantedEmail && (
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-300">
                    Admin Role Activated for {lastGrantedEmail}
                  </p>
                  <p className="mt-0.5 text-xs text-white/70">
                    Send them the invite via email or copy the message for WhatsApp so they can sign
                    in right away.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={buildMailtoHref(lastGrantedEmail)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>Open Email Draft</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite(lastGrantedEmail)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{copiedInvite ? 'Copied!' : 'Copy Invite Link'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Active Email Grants List */}
            {emailGrants.length > 0 && (
              <div className="border-t border-white/10 pt-4">
                <p className="text-xs font-semibold text-white/65 mb-2">
                  Admin Roles Sent by Email ({emailGrants.length})
                </p>
                <div className="divide-y divide-white/[0.07]">
                  {emailGrants.map((grant) => {
                    const hasSignedIn = signedInEmails.has(grant.email.toLowerCase());
                    const isOwner = grant.email.toLowerCase() === OWNER_ADMIN_EMAIL;
                    const busy = updatingAdminUid === grant.email;
                    return (
                      <div
                        key={grant.email}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {grant.email}
                            {grant.note ? (
                              <span className="ml-2 font-normal text-xs text-white/55">
                                · {grant.note}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs text-white/55">
                            <span className={hasSignedIn ? 'text-emerald-400' : 'text-amber-300'}>
                              {hasSignedIn ? 'Active Admin' : 'Pre-authorized (awaiting sign-in)'}
                            </span>{' '}
                            · granted by {grant.grantedByEmail}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={buildMailtoHref(grant.email)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3 text-xs font-medium text-white/80 hover:bg-white/10 whitespace-nowrap"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Email Invite</span>
                          </a>
                          {!isOwner && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRevokeEmailGrant(grant.email)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 whitespace-nowrap"
                            >
                              <ShieldOff className="h-3.5 w-3.5" />
                              <span>{busy ? 'Revoking...' : 'Revoke'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Signed-in Students Directory with Admin Batch Reassignment */}
          <div className="glass-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">Signed-In Students</h3>
                <p className="text-xs text-white/55">
                  Reassign a student's locked batch (if they opened the wrong link) or toggle Admin
                  privileges.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search name, email, batch..."
                  className="w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.04] pl-9 pr-3 text-xs text-white placeholder:text-white/40 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            {loadingMembers ? (
              <div className="flex items-center justify-center py-10 text-sm text-white/60 gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading signed-in students...</span>
              </div>
            ) : filteredMembers.length === 0 ? (
              <p className="py-10 text-center text-sm text-white/55">
                No matching students found yet. Share the batch registration links above so students
                can join their stream.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.07]">
                {filteredMembers.map((member) => {
                  const isOwner = member.email.toLowerCase() === OWNER_ADMIN_EMAIL;
                  const isMemberAdmin =
                    isOwner ||
                    adminUidSet.has(member.uid) ||
                    adminEmailSet.has(member.email.toLowerCase());
                  const busy = updatingAdminUid === member.uid;
                  return (
                    <div
                      key={member.uid}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {member.displayName}
                          {isOwner && (
                            <span className="ml-2 text-xs font-medium text-emerald-400">
                              · Primary Owner
                            </span>
                          )}
                          {!isOwner && isMemberAdmin && (
                            <span className="ml-2 text-xs font-medium text-sky-400">· Admin</span>
                          )}
                        </p>
                        <p className="text-xs text-white/55 truncate">{member.email}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Batch for ${member.displayName}`}
                          disabled={busy}
                          value={member.batch}
                          onChange={(e) =>
                            void handleReassignStudentBatch(member, e.target.value as BatchId)
                          }
                          className="min-h-[40px] rounded-xl border border-white/12 bg-slate-900 px-3 text-xs font-semibold text-white focus:border-emerald-400 focus:outline-none disabled:opacity-50"
                        >
                          {batchOptions.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.label}
                            </option>
                          ))}
                        </select>

                        {!isOwner && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleAdmin(member)}
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition whitespace-nowrap ${
                              isMemberAdmin
                                ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            }`}
                          >
                            {isMemberAdmin ? (
                              <>
                                <ShieldOff className="h-3.5 w-3.5" />
                                <span>{busy ? 'Updating...' : 'Remove Admin'}</span>
                              </>
                            ) : (
                              <>
                                <Shield className="h-3.5 w-3.5" />
                                <span>{busy ? 'Updating...' : 'Make Admin'}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
