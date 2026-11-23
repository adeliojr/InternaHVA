# Security Specification — Controle de Internação Veterinária (HVA)

## 1. Data Invariants

1. **Verified Identity**: No read or write operation is permitted without an authenticated Google user with `request.auth.token.email_verified == true`.
2. **Role Escalation Prevention**: Users registering in `/users/{userId}` can only assign `role: "veterinario"` unless they are the bootstrapped clinic administrator (`adeliojr@gmail.com` with verified email).
3. **PII Isolation**:
   - Clinician emails are isolated in `/users/{userId}/private/profile` (readable/writable only by the owner or bootstrapped admin).
   - Tutor phone numbers (`telefone`) are isolated in `/patients/{patientId}/private/contact` and never stored on the clinical `/patients/{patientId}` document.
4. **Master Gate & Relational Integrity**:
   - Subcollections (`/patients/{patientId}/private/{docId}`, `/patients/{patientId}/medications/{medicationId}`, `/patients/{patientId}/evaluations/{evaluationId}`) verify parent patient existence and membership via `get()` on `get`, `create`, `update`, and `delete`.
   - Subcollection `/hospitalSettings/{settingId}/highCostMedications/{medConfigId}` verifies parent `hospitalSettings` existence and membership via `get()` on `get`, `create`, `update`, and `delete`.
   - `/administrations/{administrationId}` verifies parent patient existence via `exists()` on `create`.
5. **Terminal State Locking**:
   - Once a patient reaches `status: "alta"` or `status: "obito"`, non-admin updates are strictly rejected.
   - Once a medication reaches `status: "removida"`, non-admin updates are strictly rejected.
6. **Temporal & Ownership Immutability**:
   - `createdAt` must equal `request.time` on `create` and remain immutable on `update`.
   - `updatedAt` must equal `request.time` on `create` and `update`.
   - `ownerId` must equal `request.auth.uid` on `create` (unless admin) and remain immutable on `update`.
7. **Secure List Queries**:
   - Every `allow list` rule evaluates `resource.data` directly (`isBootstrappedAdmin() || resource.data.ownerId == request.auth.uid || request.auth.uid in resource.data.authorizedUids`) with zero `get()` or `exists()` lookups.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated Patient Read/Write**: Unauthenticated user attempts `get` or `create` on `/patients/pat_1`. -> `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: Attacker with `email: "adeliojr@gmail.com"` and `email_verified: false` attempts `list` on `/patients`. -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Role**: Normal user creates `/users/{uid}` with `role: "admin"`. -> `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection on Patient Create**: Authenticated user creates `/patients/pat_1` with valid fields plus `isVerified: true`. -> `PERMISSION_DENIED`.
5. **Client-Spoofed Timestamp**: User creates `/patients/pat_1` with `createdAt: new Date('2020-01-01')` instead of `request.time`. -> `PERMISSION_DENIED`.
6. **Owner Hijacking on Create**: User `uid_A` creates `/patients/pat_1` with `ownerId: "uid_B"`. -> `PERMISSION_DENIED`.
7. **ID Poisoning**: User attempts `create` on `/patients/invalid$id!with*spaces` or a 300-char ID. -> `PERMISSION_DENIED`.
8. **Cross-Tenant Tutor PII Read**: Non-member user `uid_B` attempts `get` on `/patients/pat_1/private/contact`. -> `PERMISSION_DENIED`.
9. **Blanket List Scraping**: User `uid_B` runs `getDocs(collection(db, 'patients'))` without filtering by `authorizedUids`. -> `PERMISSION_DENIED`.
10. **Terminal State Bypass**: Non-admin user attempts to `update` a patient whose `status` is already `"alta"`. -> `PERMISSION_DENIED`.
11. **Unbounded Array / Payload Exhaustion**: User creates `/patients/pat_1` with `diagnostico` > 1000 chars or `authorizedUids` > 30 items. -> `PERMISSION_DENIED`.
12. **Orphaned Administration Write**: User creates `/administrations/adm_1` pointing to a non-existent `patientId`. -> `PERMISSION_DENIED`.
