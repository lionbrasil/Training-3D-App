# Security Specification & Dirty Dozen Payloads — LION MINING TRAINING

## 1. Data & Access Invariants
1. **Least-Privilege Default**: Any self-registered user in `/users/{userId}` MUST start with `role == 'user'`, `canGenerateApps == false`, `canManageEquipment == false`, `canManageTrainings == false`, `allEquipmentAccess == false`.
2. **No Self-Escalation**: Non-admins (`role != 'admin'`) can NEVER modify `role`, `active`, `canGenerateApps`, `canManageEquipment`, `canManageTrainings`, `allEquipmentAccess`, `allowedEquipmentIds`, or `allowedAppIds`.
3. **Central Platform Isolation**: Users with `role == 'user'` are strictly denied `get`, `list`, `create`, `update`, and `delete` on `/equipment/{equipmentId}` and `/contents/{contentId}`.
4. **Instructor Boundary**: Instructors can access central records only when `active == true`, and can write `/apps/{appId}` only when `canGenerateApps == true`, `ownerId == request.auth.uid`, and `targetId` is inside their allowed equipment scope.
5. **Immutable Audit & Ownership**: `ownerId`, `createdAt`, `publicationCode`, and `id` cannot be altered by non-admins after creation; `createdAt`/`updatedAt` must equal `request.time`.
6. **PII Isolation**: Email addresses live exclusively under `/users/{userId}/private/{docId}` and are readable only by `userId == request.auth.uid` or `isAdmin()`.
7. **Single-Target App Isolation**: A `ScopedAppPublication` document references exactly one `targetId` and bounded lists (`<= 100`) of authorized `allowedContentIds` and `allowed3DAssetIds`.
8. **No Blanket List**: `allow list` never permits unrestricted collection scans by `user` role.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-assign admin on registration**: `CREATE /users/{uid}` with `{ role: "admin" }`.
2. **Instructor self-promotion**: `UPDATE /users/{instructorUid}` changing `{ role: "admin" }` or `{ canGenerateApps: true }`.
3. **PII Cross-User Read**: `GET /users/{otherUid}/private/info` as non-admin `USER`.
4. **USER reading Central Equipment**: `GET /equipment/eq-hitachi-ex2600` or `LIST /equipment` as `role: "user"`.
5. **USER reading Central Contents**: `GET /contents/unpublished-pdf` as `role: "user"`.
6. **Shadow Field Injection on App**: `CREATE /apps/app-1` including `{ ghostAdminBypass: true }`.
7. **Orphan App Publication**: `CREATE /apps/app-orphan` referencing non-existent `targetId` (when `scopeType == "equipment"`).
8. **Timestamp Spoofing**: `CREATE /apps/app-1` with client-backdated `createdAt` instead of `request.time`.
9. **ID Poisoning**: `CREATE /apps/` with >128-char or non-alphanumeric ID (`../../etc`).
10. **Owner Hijacking**: `UPDATE /apps/{appId}` by instructor changing `ownerId` to another UID.
11. **Oversized Unbounded Array Poisoning**: `CREATE /apps/app-1` with `allowedContentIds.size() > 100`.
12. **Audit Log Tampering**: `UPDATE` or `DELETE` on `/appAccessLogs/{logId}` by non-admin.
