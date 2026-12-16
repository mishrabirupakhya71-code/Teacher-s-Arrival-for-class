/**
 * Security Rules Verification Spec for ClassBell (Tenant-Aware Adversarial Suite)
 * Validates adversarial payloads against firestore.rules when run with the Firebase Rules Emulator.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  actor: 'studentA' | 'studentB' | 'unverifiedSpoofAdmin' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-Admin Escalation',
    actor: 'studentA',
    operation: 'create',
    path: '/admins/studentA',
    payload: {
      uid: 'studentA',
      displayName: 'Student A',
      email: 'studenta@college.edu',
      grantedByUid: 'studentA',
      grantedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Admin Email Spoof',
    actor: 'unverifiedSpoofAdmin',
    operation: 'create',
    path: '/classrooms/room101',
    payload: {
      name: 'Room 101',
      location: 'Block A',
      capacity: 60,
      active: true,
      createdByUid: 'spoofUid',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'PII Cross-Student Read',
    actor: 'studentA',
    operation: 'get',
    path: '/users/studentB',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Session Create',
    actor: 'studentA',
    operation: 'create',
    path: '/batches/BSC_BED/sessions/session_shadow_1',
    payload: {
      batch: 'BSC_BED',
      status: 'live',
      subjectName: 'Physics',
      isOfficial: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Session Create',
    actor: 'studentA',
    operation: 'create',
    path: '/batches/BSC_BED/sessions/session_spoof_1',
    payload: {
      batch: 'BSC_BED',
      status: 'live',
      reportedByUid: 'studentB',
      reportedByName: 'Student B',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-Forged Timestamp on Session Create',
    actor: 'studentA',
    operation: 'create',
    path: '/batches/BSC_BED/sessions/session_time_1',
    payload: {
      batch: 'BSC_BED',
      status: 'live',
      startedAt: '2020-01-01T00:00:00.000Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphan Session Without Atomic Reporter Vote',
    actor: 'studentA',
    operation: 'create',
    path: '/batches/BSC_BED/sessions/session_orphan_1',
    payload: {
      batch: 'BSC_BED',
      status: 'live',
      confirmCount: 1,
      falseAlarmCount: 0,
      reportedByUid: 'studentA',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Fake Confirmation Count Stuffing',
    actor: 'studentB',
    operation: 'update',
    path: '/batches/BSC_BED/sessions/live_session_1',
    payload: {
      confirmCount: 999,
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Terminal State Tampering on Ended Session',
    actor: 'studentA',
    operation: 'update',
    path: '/batches/BSC_BED/sessions/ended_session_1',
    payload: {
      status: 'live',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-Admin Timetable Tampering',
    actor: 'studentA',
    operation: 'create',
    path: '/batches/BSC_BED/timetableSlots/slot_fake_1',
    payload: {
      batch: 'BSC_BED',
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '10:00',
      subjectName: 'Hacked Class',
      subjectCode: '',
      teacherName: '',
      roomLabel: '101',
      updatedByUid: 'studentA',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Path ID Poisoning',
    actor: 'studentA',
    operation: 'create',
    path: '/batches/BSC_BED/sessions/bad$id*with!chars',
    payload: {
      batch: 'BSC_BED',
      status: 'live',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array Tag & Note Value Poisoning',
    actor: 'studentA',
    operation: 'update',
    path: '/batches/BSC_BED/sessions/live_session_1',
    payload: {
      tags: ['unauthorized_tag'],
      note: 'x'.repeat(5000),
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Cohort Directory Enumeration',
    actor: 'studentA',
    operation: 'list',
    path: '/batches',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Cross-University Session Read',
    actor: 'studentA',
    operation: 'get',
    path: '/batches/other_university_cohort/sessions/private_session',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'University Owner Spoofing',
    actor: 'studentA',
    operation: 'create',
    path: '/universities/forged_university',
    payload: {
      id: 'forged_university',
      name: 'Forged University',
      ownerUid: 'studentB',
      createdAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
];
