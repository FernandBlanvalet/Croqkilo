# Security Specification — Croq'Kilo Bastogne

## 1. Data Invariants
1. **Default Deny**: Every unmatched path is denied (`allow read, write: if false;`).
2. **Identity Integrity**:
   - `Registration.userId` must strictly equal `request.auth.uid` on creation and remain immutable on update.
   - `Walk.authorUid` and `Announcement.authorUid` must strictly equal `request.auth.uid` on creation and remain immutable on update.
   - `UserPublicProfile.userId` and `UserPrivateInfo.userId` must strictly match `{userId}` path param and `request.auth.uid`.
   - Regular users cannot self-assign admin roles (`/admins/{adminId}` is writable only by existing verified admins).
3. **Referential Integrity**:
   - A `Registration` cannot be created unless `/walks/$(incoming().walkId)` exists in Firestore.
4. **PII Isolation**:
   - Emails, phone numbers, and emergency contacts live exclusively in `/users/{userId}/private/info` and are readable/writable only by `isOwner(userId)` or `isAdmin()`.
   - Public `/walks` and `/announcements` contain no personal email/phone PII.
5. **Terminal State & Temporal Integrity**:
   - `createdAt` and `updatedAt` must equal `request.time` on create; `createdAt` is immutable on update and `updatedAt` must equal `request.time`.
   - Once a `Walk` reaches `completed` or `cancelled`, only an admin can modify it.
   - Once a `Registration` is `cancelled` by the user, it cannot be un-cancelled directly by a non-admin update.
6. **Verified Email**:
   - All authenticated writes and admin privilege checks require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Walk Creation**: Anonymous client attempts `create` on `/walks/walk_001`.
2. **Non-Admin Walk Creation**: Verified standard member attempts `create` on `/walks/walk_002`.
3. **Email Spoofing Admin Bypass**: User with `email: "blanvalet.fernand@gmail.com"` and `email_verified: false` attempts `create` on `/walks/walk_003`.
4. **Shadow Field Injection on Walk**: Admin attempts `create` on `/walks/walk_004` with extra ghost key `"isOfficial": true`.
5. **Registration Identity Spoofing**: Verified User A attempts `create` on `/registrations/r1` with `"userId": "userB"`.
6. **Orphan Registration**: Verified User A attempts `create` on `/registrations/r2` referencing non-existent `"walkId": "does_not_exist"`.
7. **ID Poisoning**: Verified User A attempts `create` on `/registrations/invalid$id!with/slash` or a 200-char ID.
8. **Resource Exhaustion (1MB String)**: Admin attempts `create` on `/walks/walk_005` with a 5,000-char `notes` field.
9. **Client Timestamp Forgery**: Verified User A attempts `create` on `/registrations/r3` with backdated `createdAt`.
10. **PII Blanket Read**: Verified User A attempts `get` on `/users/userB/private/info`.
11. **Unscoped List Query on Registrations**: Verified User A attempts unrestricted `list` on `/registrations` without `where('userId', '==', uid)`.
12. **Self-Privilege Escalation**: Verified User A attempts `create` on `/admins/userA`.
