import type {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {db, handleFirestoreError, OperationType} from './firebase';
import {
  OWNER_ADMIN_EMAIL,
  isConfiguredBatch,
  type BatchInstitutionDoc,
  type UniversitySetup,
  type AdminDoc,
  type AdminEmailGrantDoc,
  type BatchId,
  type BatchRoomDoc,
  type ClassroomDoc,
  type ClassSessionDoc,
  type ParsedTimetableDraftSlot,
  type SessionTag,
  type SessionVoteDoc,
  type SubjectDoc,
  type TimetableSlotDoc,
  type UserPrivateDoc,
  type VoteType,
} from '../types';

const ALLOWED_TAGS = new Set<SessionTag>([
  'regular',
  'quiz',
  'lab',
  'room_change',
  'cancelled',
  'free_period',
]);

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampString(val: string, maxLen: number): string {
  return String(val || '').trim().slice(0, maxLen);
}

function clampInt(val: number, min: number, max: number): number {
  const n = Math.round(Number(val));
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeTags(tags: SessionTag[]): SessionTag[] {
  const unique: SessionTag[] = [];
  for (const t of tags) {
    if (ALLOWED_TAGS.has(t) && !unique.includes(t)) {
      unique.push(t);
    }
    if (unique.length >= 6) break;
  }
  return unique;
}

function sanitizeHHMM(raw: string): string {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '09:00';
  const hh = clampInt(Number(m[1]), 0, 23);
  const mm = clampInt(Number(m[2]), 0, 59);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// User Profile & Admin Status
// ---------------------------------------------------------------------------
export async function fetchUserPrivate(uid: string): Promise<UserPrivateDoc | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserPrivateDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchBatchInstitution(batchId: BatchId): Promise<BatchInstitutionDoc | null> {
  const path = `batches/${batchId}`;
  try {
    const snap = await getDoc(doc(db, 'batches', batchId));
    if (!snap.exists() || snap.data().active !== true) return null;
    return {id: snap.id, ...(snap.data() as Omit<BatchInstitutionDoc, 'id'>)};
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertUserRecords(user: User, batch: BatchId): Promise<UserPrivateDoc> {
  const uid = user.uid;
  const displayName = clampString(user.displayName || user.email?.split('@')[0] || 'Student', 80);
  const email = clampString(user.email || '', 160);
  const userPath = `users/${uid}`;

  try {
    const batchSnap = isConfiguredBatch(batch) ? null : await getDoc(doc(db, 'batches', batch));
    if (batchSnap && (!batchSnap.exists() || batchSnap.data().active !== true)) {
      throw new Error('This registration link is invalid or no longer active. Ask your university admin for a new link.');
    }
    const institution = batchSnap?.exists()
      ? (batchSnap.data() as Omit<BatchInstitutionDoc, 'id'>)
      : null;
    const existingSnap = await getDoc(doc(db, 'users', uid));
    const batchWrite = writeBatch(db);
    const affiliation = institution
      ? {
          universityId: institution.universityId,
          universityName: institution.universityName,
          departmentId: institution.departmentId,
          departmentName: institution.departmentName,
          branchId: institution.branchId,
          branchName: institution.branchName,
          cohortName: institution.cohortName,
        }
      : {};

    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as UserPrivateDoc;
      if (existingData.batch === batch) {
        batchWrite.update(doc(db, 'users', uid), {
          displayName,
          updatedAt: serverTimestamp(),
        });
        batchWrite.update(doc(db, 'userProfiles', uid), {
          displayName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batchWrite.update(doc(db, 'users', uid), {
          displayName,
          batch,
          ...affiliation,
          updatedAt: serverTimestamp(),
        });
        batchWrite.update(doc(db, 'userProfiles', uid), {
          displayName,
          batch,
          ...(institution ? {universityId: institution.universityId} : {}),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      batchWrite.set(doc(db, 'users', uid), {
        uid,
        displayName,
        email,
        batch,
        ...affiliation,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batchWrite.set(
        doc(db, 'userProfiles', uid),
        {
          uid,
          displayName,
          batch,
          ...(institution ? {universityId: institution.universityId} : {}),
          updatedAt: serverTimestamp(),
        },
        {merge: false}
      );
    }

    await batchWrite.commit();
    return {uid, displayName, email, batch, ...affiliation};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function adminReassignUserBatch(
  targetUser: UserPrivateDoc,
  newBatch: BatchId
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  try {
    const wb = writeBatch(db);
    wb.update(doc(db, 'users', targetUser.uid), {
      batch: newBatch,
      updatedAt: serverTimestamp(),
    });
    wb.update(doc(db, 'userProfiles', targetUser.uid), {
      batch: newBatch,
      updatedAt: serverTimestamp(),
    });
    await wb.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function checkIsUserAdmin(user: User, batchId?: BatchId | null): Promise<boolean> {
  const emailLower = (user.email || '').trim().toLowerCase();
  if (user.emailVerified && emailLower === OWNER_ADMIN_EMAIL) {
    return true;
  }
  const uidPath = `admins/${user.uid}`;
  try {
    const checks: Array<Promise<boolean>> = [
      getDoc(doc(db, 'admins', user.uid)).then((s) => s.exists()),
    ];
    if (batchId && !isConfiguredBatch(batchId)) {
      checks.push(
        getDoc(doc(db, 'batches', batchId))
          .then((s) => s.exists() && s.data().ownerUid === user.uid)
          .catch(() => false)
      );
    }
    if (user.emailVerified && emailLower && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(emailLower)) {
      checks.push(
        getDoc(doc(db, 'adminEmails', emailLower))
          .then((s) => s.exists())
          .catch(() => false)
      );
    }
    const results = await Promise.all(checks);
    return results.some(Boolean);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, uidPath);
  }
}

export async function createUniversitySetup(
  user: User,
  setup: UniversitySetup
): Promise<UserPrivateDoc> {
      const names = {
        universityName: clampString(setup.universityName, 120),
        departmentName: clampString(setup.departmentName, 100),
        branchName: clampString(setup.branchName, 100),
        cohortName: clampString(setup.cohortName, 80),
      };
      if (Object.values(names).some((name) => name.length < 2)) {
        throw new Error('Enter at least two characters for each setup field.');
      }

      const universityRef = doc(collection(db, 'universities'));
      const departmentRef = doc(collection(db, 'universities', universityRef.id, 'departments'));
      const branchRef = doc(collection(db, 'universities', universityRef.id, 'branches'));
      const batchRef = doc(collection(db, 'batches'));
      const uid = user.uid;
      const displayName = clampString(user.displayName || user.email?.split('@')[0] || 'Admin', 80);
      const email = clampString(user.email || '', 160);
      const wb = writeBatch(db);

      wb.set(universityRef, {
        id: universityRef.id,
        name: names.universityName,
        ownerUid: uid,
        createdAt: serverTimestamp(),
      });
      wb.set(departmentRef, {
        id: departmentRef.id,
        universityId: universityRef.id,
        name: names.departmentName,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
      wb.set(branchRef, {
        id: branchRef.id,
        universityId: universityRef.id,
        departmentId: departmentRef.id,
        name: names.branchName,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });
      wb.set(batchRef, {
        id: batchRef.id,
        universityId: universityRef.id,
        universityName: names.universityName,
        departmentId: departmentRef.id,
        departmentName: names.departmentName,
        branchId: branchRef.id,
        branchName: names.branchName,
        cohortName: names.cohortName,
        ownerUid: uid,
        active: true,
        createdAt: serverTimestamp(),
      });
      wb.set(doc(db, 'users', uid), {
        uid,
        displayName,
        email,
        batch: batchRef.id,
        universityId: universityRef.id,
        universityName: names.universityName,
        departmentId: departmentRef.id,
        departmentName: names.departmentName,
        branchId: branchRef.id,
        branchName: names.branchName,
        cohortName: names.cohortName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      wb.set(doc(db, 'userProfiles', uid), {
        uid,
        displayName,
        batch: batchRef.id,
        universityId: universityRef.id,
        updatedAt: serverTimestamp(),
      });

      try {
        await wb.commit();
        return {
          uid,
          displayName,
          email,
          batch: batchRef.id,
          universityId: universityRef.id,
          universityName: names.universityName,
          departmentId: departmentRef.id,
          departmentName: names.departmentName,
          branchId: branchRef.id,
          branchName: names.branchName,
          cohortName: names.cohortName,
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `universities/${universityRef.id}`);
      }
}

// ---------------------------------------------------------------------------
// Live Class Sessions & Peer Votes
// ---------------------------------------------------------------------------
export async function triggerTeacherArrived(params: {
  batch: BatchId;
  user: User;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomLabel: string;
  approxStudents: number;
  tags: SessionTag[];
  note: string;
  attendanceStarted: boolean;
}): Promise<string> {
  const sessionId = makeSafeId('cls');
  const sessionPath = `batches/${params.batch}/sessions/${sessionId}`;
  const reporterName = clampString(
    params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    80
  );
  const subjectName = clampString(params.subjectName, 80);

  try {
    const batchWrite = writeBatch(db);
    const sessionRef = doc(db, 'batches', params.batch, 'sessions', sessionId);
    const voteRef = doc(db, 'batches', params.batch, 'sessions', sessionId, 'votes', params.user.uid);

    batchWrite.set(sessionRef, {
      batch: params.batch,
      status: 'live',
      subjectName,
      subjectCode: clampString(params.subjectCode, 24),
      teacherName: clampString(params.teacherName, 60),
      roomLabel: clampString(params.roomLabel, 40),
      approxStudents: clampInt(params.approxStudents, 0, 300),
      tags: sanitizeTags(params.tags),
      note: clampString(params.note, 200),
      attendanceStarted: Boolean(params.attendanceStarted),
      attendanceStartedAt: params.attendanceStarted ? serverTimestamp() : null,
      attendanceStartedByName: params.attendanceStarted ? reporterName : '',
      namedByUid: subjectName ? params.user.uid : '',
      namedByName: subjectName ? reporterName : '',
      reportedByUid: params.user.uid,
      reportedByName: reporterName,
      startedAt: serverTimestamp(),
      endedAt: null,
      endedByName: '',
      updatedAt: serverTimestamp(),
      confirmCount: 1,
      falseAlarmCount: 0,
    });

    batchWrite.set(voteRef, {
      voterUid: params.user.uid,
      voterName: reporterName,
      voteType: 'confirm',
      createdAt: serverTimestamp(),
    });

    await batchWrite.commit();
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, sessionPath);
  }
}

export async function volunteerUpdateSession(params: {
  batch: BatchId;
  sessionId: string;
  user: User;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomLabel: string;
  approxStudents: number;
  tags: SessionTag[];
  note: string;
  existingNamedByUid: string;
  existingNamedByName: string;
}): Promise<void> {
  const path = `batches/${params.batch}/sessions/${params.sessionId}`;
  const volunteerName = clampString(
    params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    80
  );
  const cleanSubject = clampString(params.subjectName, 80);

  try {
    await updateDoc(doc(db, 'batches', params.batch, 'sessions', params.sessionId), {
      subjectName: cleanSubject,
      subjectCode: clampString(params.subjectCode, 24),
      teacherName: clampString(params.teacherName, 60),
      roomLabel: clampString(params.roomLabel, 40),
      approxStudents: clampInt(params.approxStudents, 0, 300),
      tags: sanitizeTags(params.tags),
      note: clampString(params.note, 200),
      namedByUid: cleanSubject ? params.user.uid : params.existingNamedByUid,
      namedByName: cleanSubject ? volunteerName : params.existingNamedByName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleAttendanceAlert(params: {
  batch: BatchId;
  sessionId: string;
  user: User;
  nextValue: boolean;
}): Promise<void> {
  const path = `batches/${params.batch}/sessions/${params.sessionId}`;
  const actorName = clampString(
    params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    80
  );
  try {
    await updateDoc(doc(db, 'batches', params.batch, 'sessions', params.sessionId), {
      attendanceStarted: params.nextValue,
      attendanceStartedAt: params.nextValue ? serverTimestamp() : null,
      attendanceStartedByName: params.nextValue ? actorName : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function endLiveSession(params: {
  batch: BatchId;
  sessionId: string;
  user: User;
  endedByLabel?: string;
}): Promise<void> {
  const path = `batches/${params.batch}/sessions/${params.sessionId}`;
  const actorName = clampString(
    params.endedByLabel || params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    80
  );
  try {
    await updateDoc(doc(db, 'batches', params.batch, 'sessions', params.sessionId), {
      status: 'ended',
      endedAt: serverTimestamp(),
      endedByName: actorName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getUserVoteForSession(
  batch: BatchId,
  sessionId: string,
  uid: string
): Promise<SessionVoteDoc | null> {
  const path = `batches/${batch}/sessions/${sessionId}/votes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'batches', batch, 'sessions', sessionId, 'votes', uid));
    if (!snap.exists()) return null;
    return snap.data() as SessionVoteDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function castSessionVote(params: {
  batch: BatchId;
  session: ClassSessionDoc;
  user: User;
  voteType: VoteType;
}): Promise<{closedAsFalseAlarm: boolean}> {
  const {batch, session, user, voteType} = params;
  const path = `batches/${batch}/sessions/${session.id}`;
  const voterName = clampString(user.displayName || user.email?.split('@')[0] || 'Student', 80);

  try {
    const batchWrite = writeBatch(db);
    const sessionRef = doc(db, 'batches', batch, 'sessions', session.id);
    const voteRef = doc(db, 'batches', batch, 'sessions', session.id, 'votes', user.uid);

    batchWrite.set(voteRef, {
      voterUid: user.uid,
      voterName,
      voteType,
      createdAt: serverTimestamp(),
    });

    if (voteType === 'confirm') {
      batchWrite.update(sessionRef, {
        confirmCount: clampInt(session.confirmCount + 1, 1, 500),
        updatedAt: serverTimestamp(),
      });
      await batchWrite.commit();
      return {closedAsFalseAlarm: false};
    }

    const nextFalseCount = clampInt(session.falseAlarmCount + 1, 1, 500);
    if (nextFalseCount >= 3) {
      batchWrite.update(sessionRef, {
        falseAlarmCount: nextFalseCount,
        status: 'false_alarm',
        endedAt: serverTimestamp(),
        endedByName: 'Community Flag',
        updatedAt: serverTimestamp(),
      });
      await batchWrite.commit();
      return {closedAsFalseAlarm: true};
    }

    batchWrite.update(sessionRef, {
      falseAlarmCount: nextFalseCount,
      updatedAt: serverTimestamp(),
    });
    await batchWrite.commit();
    return {closedAsFalseAlarm: false};
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDismissSession(batch: BatchId, sessionId: string, adminName: string) {
  const path = `batches/${batch}/sessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'batches', batch, 'sessions', sessionId), {
      status: 'false_alarm',
      endedAt: serverTimestamp(),
      endedByName: clampString(`Admin (${adminName})`, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteSession(batch: BatchId, sessionId: string) {
  const path = `batches/${batch}/sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'batches', batch, 'sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Admin: Subjects CRUD
// ---------------------------------------------------------------------------
export async function createSubject(params: {
  batch: BatchId;
  name: string;
  code: string;
  defaultTeacher: string;
  adminUid: string;
}): Promise<string> {
  const id = makeSafeId('sub');
  const path = `batches/${params.batch}/subjects/${id}`;
  try {
    await setDoc(doc(db, 'batches', params.batch, 'subjects', id), {
      batch: params.batch,
      name: clampString(params.name, 80),
      code: clampString(params.code, 24),
      defaultTeacher: clampString(params.defaultTeacher, 60),
      createdByUid: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSubject(params: {
  batch: BatchId;
  id: string;
  name: string;
  code: string;
  defaultTeacher: string;
}): Promise<void> {
  const path = `batches/${params.batch}/subjects/${params.id}`;
  try {
    await updateDoc(doc(db, 'batches', params.batch, 'subjects', params.id), {
      name: clampString(params.name, 80),
      code: clampString(params.code, 24),
      defaultTeacher: clampString(params.defaultTeacher, 60),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSubject(batch: BatchId, id: string): Promise<void> {
  const path = `batches/${batch}/subjects/${id}`;
  try {
    await deleteDoc(doc(db, 'batches', batch, 'subjects', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedStreamSubjects(params: {
  batch: BatchId;
  subjects: Array<{name: string; code: string; defaultTeacher: string}>;
  existingSubjects?: SubjectDoc[];
  replaceExisting?: boolean;
  adminUid: string;
}): Promise<number> {
  const {batch, subjects, existingSubjects = [], replaceExisting = false, adminUid} = params;
  const path = `batches/${batch}/subjects`;
  try {
    const wb = writeBatch(db);
    let existing = existingSubjects;
    if (existing.length === 0 && replaceExisting) {
      const snap = await getDocs(
        query(collection(db, 'batches', batch, 'subjects'), where('batch', '==', batch), limit(150))
      );
      existing = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<SubjectDoc, 'id'>)}));
    }

    if (replaceExisting) {
      for (const old of existing) {
        wb.delete(doc(db, 'batches', batch, 'subjects', old.id));
      }
    }

    const knownNames = new Set(
      replaceExisting ? [] : existing.map((s) => s.name.trim().toLowerCase())
    );

    let added = 0;
    for (const sub of subjects) {
      const cleanName = clampString(sub.name, 80);
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (knownNames.has(key)) continue;
      knownNames.add(key);

      const id = makeSafeId('sub');
      wb.set(doc(db, 'batches', batch, 'subjects', id), {
        batch,
        name: cleanName,
        code: clampString(sub.code, 24),
        defaultTeacher: clampString(sub.defaultTeacher, 60),
        createdByUid: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added += 1;
    }

    if (added > 0 || (replaceExisting && existing.length > 0)) {
      await wb.commit();
    }
    return added;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Admin: Classrooms CRUD
// ---------------------------------------------------------------------------
export async function createClassroom(params: {
  name: string;
  location: string;
  capacity: number;
  adminUid: string;
}): Promise<string> {
  const id = makeSafeId('room');
  const path = `classrooms/${id}`;
  try {
    await setDoc(doc(db, 'classrooms', id), {
      name: clampString(params.name, 40),
      location: clampString(params.location, 60),
      capacity: clampInt(params.capacity, 1, 500),
      active: true,
      createdByUid: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateClassroom(params: {
  id: string;
  name: string;
  location: string;
  capacity: number;
  active: boolean;
}): Promise<void> {
  const path = `classrooms/${params.id}`;
  try {
    await updateDoc(doc(db, 'classrooms', params.id), {
      name: clampString(params.name, 40),
      location: clampString(params.location, 60),
      capacity: clampInt(params.capacity, 1, 500),
      active: Boolean(params.active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClassroom(id: string): Promise<void> {
  const path = `classrooms/${id}`;
  try {
    await deleteDoc(doc(db, 'classrooms', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Batch Rooms: Student Multi-Room Proposals & Batch Admin Approvals
// ---------------------------------------------------------------------------
export async function proposeBatchRooms(params: {
  batch: BatchId;
  user: User;
  isAdmin: boolean;
  rooms: Array<{
    name: string;
    subjectGroup: string;
    location: string;
    capacity: number;
  }>;
}): Promise<number> {
  const path = `batches/${params.batch}/rooms`;
  const actorName = clampString(
    params.user.displayName || params.user.email?.split('@')[0] || 'Student',
    80
  );

  const validRooms = params.rooms
    .map((r) => ({
      name: clampString(r.name, 40),
      subjectGroup: clampString(r.subjectGroup, 60),
      location: clampString(r.location, 60),
      capacity: clampInt(r.capacity, 1, 500),
    }))
    .filter((r) => r.name.length > 0)
    .slice(0, 20);

  if (validRooms.length === 0) {
    throw new Error('Add at least one room name before submitting.');
  }

  try {
    const wb = writeBatch(db);
    for (const room of validRooms) {
      const id = makeSafeId('broom');
      wb.set(doc(db, 'batches', params.batch, 'rooms', id), {
        batch: params.batch,
        name: room.name,
        subjectGroup: room.subjectGroup,
        location: room.location,
        capacity: room.capacity,
        status: params.isAdmin ? 'approved' : 'pending',
        proposedByUid: params.user.uid,
        proposedByName: actorName,
        approvedByUid: params.isAdmin ? params.user.uid : '',
        approvedByName: params.isAdmin ? actorName : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await wb.commit();
    return validRooms.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function reviewBatchRoom(params: {
  batch: BatchId;
  roomId: string;
  status: 'approved' | 'rejected';
  adminUser: User;
}): Promise<void> {
  const path = `batches/${params.batch}/rooms/${params.roomId}`;
  const adminName = clampString(
    params.adminUser.displayName || params.adminUser.email?.split('@')[0] || 'Admin',
    80
  );
  try {
    await updateDoc(doc(db, 'batches', params.batch, 'rooms', params.roomId), {
      status: params.status,
      approvedByUid: params.adminUser.uid,
      approvedByName: adminName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveAllPendingBatchRooms(params: {
  batch: BatchId;
  pendingRooms: BatchRoomDoc[];
  adminUser: User;
}): Promise<number> {
  const path = `batches/${params.batch}/rooms`;
  if (params.pendingRooms.length === 0) return 0;
  const adminName = clampString(
    params.adminUser.displayName || params.adminUser.email?.split('@')[0] || 'Admin',
    80
  );
  try {
    const wb = writeBatch(db);
    for (const room of params.pendingRooms) {
      wb.update(doc(db, 'batches', params.batch, 'rooms', room.id), {
        status: 'approved',
        approvedByUid: params.adminUser.uid,
        approvedByName: adminName,
        updatedAt: serverTimestamp(),
      });
    }
    await wb.commit();
    return params.pendingRooms.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBatchRoom(batch: BatchId, roomId: string): Promise<void> {
  const path = `batches/${batch}/rooms/${roomId}`;
  try {
    await deleteDoc(doc(db, 'batches', batch, 'rooms', roomId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Admin: Timetable CRUD & Printed Timetable Batch Apply
// ---------------------------------------------------------------------------
export async function saveTimetableSlot(params: {
  batch: BatchId;
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomLabel: string;
  adminUid: string;
}): Promise<string> {
  const slotId = params.id || makeSafeId('slot');
  const path = `batches/${params.batch}/timetableSlots/${slotId}`;
  try {
    await setDoc(doc(db, 'batches', params.batch, 'timetableSlots', slotId), {
      batch: params.batch,
      dayOfWeek: clampInt(params.dayOfWeek, 1, 6),
      startTime: sanitizeHHMM(params.startTime),
      endTime: sanitizeHHMM(params.endTime),
      subjectName: clampString(params.subjectName, 80),
      subjectCode: clampString(params.subjectCode, 24),
      teacherName: clampString(params.teacherName, 60),
      roomLabel: clampString(params.roomLabel, 40),
      updatedByUid: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    return slotId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTimetableSlot(batch: BatchId, slotId: string): Promise<void> {
  const path = `batches/${batch}/timetableSlots/${slotId}`;
  try {
    await deleteDoc(doc(db, 'batches', batch, 'timetableSlots', slotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function applyScannedTimetable(params: {
  draftSlots: ParsedTimetableDraftSlot[];
  mode: 'replace' | 'merge';
  syncCatalogs: boolean;
  existingSlotsByBatch: Partial<Record<BatchId, TimetableSlotDoc[]>>;
  existingSubjectsByBatch: Partial<Record<BatchId, SubjectDoc[]>>;
  existingClassrooms: ClassroomDoc[];
  adminUid: string;
}): Promise<{addedSlots: number; addedSubjects: number; addedRooms: number}> {
  const {
    draftSlots,
    mode,
    syncCatalogs,
    existingSlotsByBatch,
    existingSubjectsByBatch,
    existingClassrooms,
    adminUid,
  } = params;

  const affectedBatches = Array.from(new Set(draftSlots.map((s) => s.batch)));
  const ops: Array<(wb: ReturnType<typeof writeBatch>) => void> = [];

  if (mode === 'replace') {
    for (const batchId of affectedBatches) {
      const oldSlots = existingSlotsByBatch[batchId] || [];
      for (const old of oldSlots) {
        ops.push((wb) => {
          wb.delete(doc(db, 'batches', batchId, 'timetableSlots', old.id));
        });
      }
    }
  }

  let addedSlots = 0;
  for (const slot of draftSlots) {
    const cleanSubject = clampString(slot.subjectName, 80);
    if (!cleanSubject) continue;
    const slotId = makeSafeId('tt');
    addedSlots += 1;
    ops.push((wb) => {
      wb.set(doc(db, 'batches', slot.batch, 'timetableSlots', slotId), {
        batch: slot.batch,
        dayOfWeek: clampInt(slot.dayOfWeek, 1, 6),
        startTime: sanitizeHHMM(slot.startTime),
        endTime: sanitizeHHMM(slot.endTime),
        subjectName: cleanSubject,
        subjectCode: clampString(slot.subjectCode, 24),
        teacherName: clampString(slot.teacherName, 60),
        roomLabel: clampString(slot.roomLabel, 40),
        updatedByUid: adminUid,
        updatedAt: serverTimestamp(),
      });
    });
  }

  let addedSubjects = 0;
  let addedRooms = 0;

  if (syncCatalogs) {
    for (const batchId of affectedBatches) {
      const knownSubjects = new Set(
        (existingSubjectsByBatch[batchId] || []).map((s) => s.name.trim().toLowerCase())
      );
      for (const slot of draftSlots.filter((s) => s.batch === batchId)) {
        const cleanName = clampString(slot.subjectName, 80);
        const key = cleanName.toLowerCase();
        if (cleanName && !knownSubjects.has(key)) {
          knownSubjects.add(key);
          addedSubjects += 1;
          const subId = makeSafeId('sub');
          ops.push((wb) => {
            wb.set(doc(db, 'batches', batchId, 'subjects', subId), {
              batch: batchId,
              name: cleanName,
              code: clampString(slot.subjectCode, 24),
              defaultTeacher: clampString(slot.teacherName, 60),
              createdByUid: adminUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        }
      }
    }

    const knownRooms = new Set(existingClassrooms.map((r) => r.name.trim().toLowerCase()));
    for (const slot of draftSlots) {
      const cleanRoom = clampString(slot.roomLabel, 40);
      const key = cleanRoom.toLowerCase();
      if (cleanRoom && !knownRooms.has(key)) {
        knownRooms.add(key);
        addedRooms += 1;
        const roomId = makeSafeId('room');
        ops.push((wb) => {
          wb.set(doc(db, 'classrooms', roomId), {
            name: cleanRoom,
            location: '',
            capacity: 60,
            active: true,
            createdByUid: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      }
    }
  }

  // Commit in safe chunks of 400 writes per Firestore batch
  try {
    for (let i = 0; i < ops.length; i += 400) {
      const wb = writeBatch(db);
      const chunk = ops.slice(i, i + 400);
      chunk.forEach((fn) => fn(wb));
      await wb.commit();
    }
    return {addedSlots, addedSubjects, addedRooms};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batches/*/timetableSlots');
  }
}

// ---------------------------------------------------------------------------
// Admin: Member & Admin Role Management
// ---------------------------------------------------------------------------
export async function listAllUsersForAdmin(batchId?: BatchId): Promise<UserPrivateDoc[]> {
  const path = 'users';
  try {
    const usersQuery = batchId
      ? query(collection(db, 'users'), where('batch', '==', batchId), limit(150))
      : query(collection(db, 'users'), limit(150));
    const snap = await getDocs(usersQuery);
    return snap.docs.map((d) => d.data() as UserPrivateDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAdminsForAdmin(): Promise<AdminDoc[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(100)));
    return snap.docs.map((d) => d.data() as AdminDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function grantAdminRole(params: {
  targetUser: UserPrivateDoc;
  grantedByUid: string;
}): Promise<void> {
  const path = `admins/${params.targetUser.uid}`;
  try {
    await setDoc(doc(db, 'admins', params.targetUser.uid), {
      uid: params.targetUser.uid,
      displayName: clampString(params.targetUser.displayName, 80),
      email: clampString(params.targetUser.email, 160),
      grantedByUid: params.grantedByUid,
      grantedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAdminRole(targetUid: string): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listAdminEmailGrants(): Promise<AdminEmailGrantDoc[]> {
  const path = 'adminEmails';
  try {
    const snap = await getDocs(query(collection(db, 'adminEmails'), limit(100)));
    return snap.docs.map((d) => d.data() as AdminEmailGrantDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function grantAdminByEmail(params: {
  email: string;
  note: string;
  grantedByUid: string;
  grantedByEmail: string;
}): Promise<string> {
  const normalized = params.email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized) || normalized.length > 160) {
    throw new Error('Please enter a valid email address.');
  }
  const path = `adminEmails/${normalized}`;
  try {
    await setDoc(doc(db, 'adminEmails', normalized), {
      email: normalized,
      note: clampString(params.note, 100),
      grantedByUid: params.grantedByUid,
      grantedByEmail: clampString(params.grantedByEmail, 160),
      grantedAt: serverTimestamp(),
    });
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAdminByEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const path = `adminEmails/${normalized}`;
  try {
    await deleteDoc(doc(db, 'adminEmails', normalized));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Helper for fetching existing batch timetable & subjects across batches before bulk replace
export async function fetchBatchSlotsAndSubjects(batchId: BatchId): Promise<{
  slots: TimetableSlotDoc[];
  subjects: SubjectDoc[];
}> {
  const slotsPath = `batches/${batchId}/timetableSlots`;
  const subsPath = `batches/${batchId}/subjects`;
  try {
    const [slotsSnap, subsSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'batches', batchId, 'timetableSlots'), where('batch', '==', batchId), limit(150))
      ),
      getDocs(
        query(collection(db, 'batches', batchId, 'subjects'), where('batch', '==', batchId), limit(150))
      ),
    ]);
    return {
      slots: slotsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TimetableSlotDoc, 'id'>)})),
      subjects: subsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<SubjectDoc, 'id'>)})),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${slotsPath}|${subsPath}`);
  }
}
