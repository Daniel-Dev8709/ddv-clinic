# DDV CLINIC — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every clinic document (`/clinics/{clinicId}`) and every subcollection document belongs to a single verified `ownerId` (`request.auth.uid`). Unauthenticated users have zero read/write access across the entire database.
2. **Global Access Key Uniqueness**: Every `@HANDLE` in `/accessKeys/{handle}` can be claimed once (`allow create` only when `!exists`), atomically linked to a real `/clinics/{clinicId}` created by the same `ownerId`, and never overwritten by another user.
3. **Immutable History**: `/clinics/{clinicId}/movements/{movementId}` and `/clinics/{clinicId}/auditLogs/{logId}` are append-only (`allow update, delete: if false`).
4. **Terminal State Protection**: Completed/approved/rejected operational docs (`quotations`, `inventories`) cannot be modified once reaching a terminal status unless overwritten by a platform admin (`isAdmin()`).
5. **PII Isolation (Split Collection)**: Emails are strictly stored in `/users/{userId}/private/info` and readable/writable only by `userId == request.auth.uid`.
6. **Master Gate Sync**: Every subcollection check verifies the parent `/clinics/{clinicId}` document ownership/membership via `get()` after authentication and static schema validation.
7. **Server Timestamps Only**: All `createdAt` (on create) and `updatedAt` (on create/update) fields must equal `request.time`.
8. **Email Verification Required**: All write operations require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Clinic Read**: `GET /clinics/clinica-a` with `auth = null`.
2. **Cross-Tenant Blanket List**: `LIST /clinics` without `where('ownerId', '==', uid)`.
3. **Identity Spoofing on Create**: `CREATE /clinics/clinica-b` with `ownerId: "victim-uid"` while authenticated as `"attacker-uid"`.
4. **Shadow Field Injection**: `CREATE /clinics/clinica-a/supplies/sup-1` including undeclared `"isVerified": true`.
5. **ID Poisoning**: `CREATE /clinics/clinica-a/supplies/${"a".repeat(200)}` exceeding `isValidId()` 128-char / regex limit.
6. **Unverified Email Spoof**: `WRITE /clinics/clinica-a` with `email: "danielsilvacerqueira.santos@ucsal.edu.br"` and `email_verified: false`.
7. **Client Timestamp Forgery**: `CREATE /clinics/clinica-a/supplies/sup-2` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
8. **Value Poisoning on Update**: `UPDATE /clinics/clinica-a/lots/lot-1` changing `quantity` to `"unlimited"` (string) or `-50`.
9. **Immutable Field Tampering**: `UPDATE /clinics/clinica-a` attempting to change `ownerId` or `createdAt`.
10. **Audit Log Deletion / Tampering**: `DELETE` or `UPDATE /clinics/clinica-a/auditLogs/aud-1`.
11. **PII Blanket Read**: `GET /users/victim-uid/private/info` authenticated as `"attacker-uid"`.
12. **Access Key Hijacking**: `UPDATE /accessKeys/VIDA-2026` attempting to repoint `clinicId` to attacker's clinic.
