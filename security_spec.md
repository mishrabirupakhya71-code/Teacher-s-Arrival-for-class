# ClassBell Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Core Data Invariants

1. **Batch Integrity**: Every batch-scoped collection (`/batches/{batchId}/...`) must have `batchId` strictly in `['BSC_BED', 'BCOM_BED', 'BA_BED']` and `data.batch == batchId`.
2. **PII Isolation**: Student emails live strictly in `/users/{userId}` and `/admins/{adminUid}`. No non-admin student may read another student's `/users/{otherUid}` document or list `/users`.
3. **Zero Privilege Escalation**: Only verified admins (bootstrapped owner `mishrabirupakhya71@gmail.com` with `email_verified == true` OR existing `/admins/{uid}` member with `email_verified == true`) can write to `/admins`, `/classrooms`, `/batches/{batchId}/subjects`, or `/batches/{batchId}/timetableSlots`.
4. **Atomic Vote & Session Sync**:
   - Creating a `/batches/{batchId}/sessions/{sessionId}` document requires `confirmCount == 1`, `falseAlarmCount == 0`, `status == 'live'`, `reportedByUid == request.auth.uid`, server timestamps, and an atomic creation of the reporter's own vote at `votes/{request.auth.uid}`.
   - Casting a peer vote (`confirm` or `false_alarm`) at `votes/{voterUid}` requires `voterUid == request.auth.uid` and an atomic update to the parent session (`updatedAt == request.time`), preventing orphaned votes or count spoofing.
5. **Terminal State Locking**: Once a session reaches `status == 'ended'` or `status == 'false_alarm'`, non-admin students are blocked from any further updates. Only verified admins may override or delete sessions.
6. **Strict Schema & Bounds**: Every string enforces exact min/max length bounds matching `firebase-blueprint.json`; `tags` is strictly bounded (`<= 6`) and allowlisted; `approxStudents` is bounded `0..300`; `dayOfWeek` is `1..6`; `startTime`/`endTime` strictly match `^([01][0-9]|2[0-3]):[0-5][0-9]$`; no shadow keys allowed.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)

1. **Self-Admin Escalation**: Student attempts `CREATE /admins/{studentUid}` with `{ uid: studentUid, ... }`.
2. **Unverified Admin Email Spoof**: User with `email: 'mishrabirupakhya71@gmail.com'` and `email_verified: false` attempts `CREATE /classrooms/room1`.
3. **PII Cross-Student Read**: Student A attempts `GET /users/{studentBUid}` or `LIST /users`.
4. **Shadow Field Injection**: Student attempts `CREATE /batches/BSC_BED/sessions/s1` including extra ghost field `isOfficial: true`.
5. **Identity Spoofing on Session Create**: Student A attempts `CREATE /batches/BSC_BED/sessions/s1` with `reportedByUid: 'studentB'`.
6. **Client-Forged Timestamp**: Student attempts `CREATE /batches/BSC_BED/sessions/s1` with `startedAt: 2020-01-01T00:00:00Z` instead of `request.time`.
7. **Orphan Session Without Initial Vote**: Student attempts `CREATE /batches/BSC_BED/sessions/s1` without atomically creating `votes/{studentUid}`.
8. **Fake Confirmation Stuffing**: Student attempts `UPDATE /batches/BSC_BED/sessions/s1` setting `confirmCount: 999`.
9. **Terminal State Tampering**: Student attempts `UPDATE /batches/BSC_BED/sessions/s1` on an already `'ended'` session to flip `status: 'live'`.
10. **Non-Admin Timetable Tampering**: Student attempts `CREATE /batches/BSC_BED/timetableSlots/slot1`.
11. **Path ID Poisoning**: Attacker attempts `CREATE /batches/BSC_BED/sessions/invalid$id!with*badchars` or a 300-char ID.
12. **Array / Value Poisoning**: Student attempts `UPDATE /batches/BSC_BED/sessions/s1` with `tags: ['hacked_tag']` or a 5,000-char `note`.
