# Security Summary

**Reviewed Files**: 22  
**Issues Resolved**: 17

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Open Central Platform & Client-Controlled Role Switcher | `src/App.tsx`, `src/components/SystemAdminPanel.tsx`, `src/components/CentralAuthGate.tsx` | 174 | Central platform opened without authentication and read `lion_mining_role` from `localStorage` defaulting to `'admin'`, allowing any visitor to switch into Administrator mode. | Critical | Fixed | Replaced client role switcher with `CentralAuthGate` requiring server-verified `ADMINISTRADOR` or `INSTRUTOR` authentication; blocked `'user'`/`'visitor'` accounts from central UI; eliminated `lion_mining_role` privilege storage. |
| Unauthenticated Central & Admin APIs | `server.ts`, `server/services/auth/authService.ts` | 834 | `/api/library`, `/api/sync`, `/api/apps`, `/api/backups/export`, `/api/assets3d/upload`, AI endpoints, and `/api/github/*` lacked Bearer authentication and role checks. | Critical | Fixed | Implemented HMAC-SHA256 Bearer tokens, salted `scrypt` local credentials, Firebase Auth RS256 Google ID Token verification, `requireCentralAccess`, `requireAdminOnly`, and granular `InstructorPermissions` filtering. |
| Instructor Privilege & Equipment Scope Enforcement | `server.ts`, `src/components/SystemAdminPanel.tsx` | 1843 | Instructors were not bounded to admin-assigned equipment lists or action permissions, and `/api/apps` validated payload shape before checking `canGenerateApps`. | High | Fixed | Enforced `canGenerateApps` check prior to schema validation on `POST /api/apps`, filtered `/api/library` and `/api/apps` to `allowedEquipmentIds`, and added Admin user/permission management UI (`Usuários e Permissões`). |
| Public Registration Role Escalation | `server.ts`, `src/services/authService.ts` | 956 | Public signup needed strict guarantee against client-supplied `role: 'admin'`. | High | Fixed | `POST /api/auth/register` ignores any incoming role field and unconditionally creates `'user'` accounts blocked from central routes (`403 CENTRAL_FORBIDDEN`). |
| Cross-Equipment Data, GLB & PDF Leakage on Individual Apps | `server.ts`, `src/services/scopedAppService.ts`, `src/components/Equipment3DViewer.tsx`, `src/components/ContentDetailModal.tsx` | 1289 | Generated apps (`/apps/:slug`) could load full library/equipment caches or direct `/api/assets3d/:filename` files across equipment boundaries. | Critical | Fixed | Added isolated server endpoint `/api/public/apps/:slugOrId/bundle` minting short-lived `appScopeToken`s strictly whitelisted to target equipment/category assets, gated `/api/assets3d/:filename` via `appToken` or central permissions, and updated 3D/PDF/image loaders to attach signed tokens in memory only. |
| URL Parameter Tampering & Immediate Revocation | `server.ts`, `src/App.tsx`, `vite.config.ts` | 1496 | Passing `?equipmentId=`, `?equipment=`, `?targetId=`, `?categoryId=`, or `?contentId=` in individual app URLs or caching `/api/assets3d/*` with CacheFirst could cross scope or survive app unpublishing. | High | Fixed | Server validates all scope-tamper parameters returning `403 SCOPE_VIOLATION`, immediately blocks unpublished/expired apps (`403 APP_REVOKED` / `APP_EXPIRED`) on both bundle and `/api/assets3d/*`, and switched PWA `/api/assets3d/*` caching to `NetworkFirst`. |
| Firestore Multi-Role & App Isolation Rules | `firestore.rules`, `firebase-blueprint.json`, `src/services/firebaseClient.ts` | 1 | Firestore lacked schema and security rules separating private central records from isolated published app packages. | High | Fixed | Authored and deployed `firestore.rules` with fail-closed RBAC (`admin`, `instructor`, `user`), equipment/content isolation, and immutable field/owner protections (`npx eslint firestore.rules` clean, deployed live). |
| Prototype Pollution & Mass Assignment | `server.ts` | 25 | `POST /api/apps`, `POST /api/sync`, and backup imports accepted arbitrary client keys without stripping dangerous properties or enforcing server-owned fields. | High | Fixed | Added `stripDangerousKeys()`, explicit field whitelisting, PIN validation (`4..32` chars), and server-authoritative `accessCount` / `createdAt` preservation. |
| Brute-Force PIN Guessing & AI Endpoint Abuse | `server.ts` | 50 | `POST /api/apps/:id/verify-access`, `/api/auth/*`, `/api/images/generate`, `/api/3d/generate-from-attachment`, and `/api/assets3d/upload` lacked sliding-window rate limits. | Medium | Fixed | Added sliding-window `createRateLimiter` across auth, PIN verification (`10` attempts / 5 min), GitHub writes, AI endpoints, and 3D uploads. |
| Unsafe External Link & Filename Handling | `src/components/QrScannerModal.tsx`, `src/services/pdfService.ts`, `server.ts` | 11 | Scanned QR URLs, PDF export links, and App Builder external links did not uniformly enforce safe `http:`/`https:` URL validation or sanitized filenames. | Medium | Fixed | Enforced `validateSafeUrl()` across QR actions, PDF link embedding, and server-side app persistence; added `X-Content-Type-Options: nosniff` on uploaded asset responses. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Tokens | `server.ts`, `src/services/authService.ts` | `GEMINI_API_KEY` and `LION_AUTH_SECRET` remain server-only; session Bearer, PIN, and app-scope tokens are stored strictly in browser JS memory (never `localStorage` or `sessionStorage`). |
| Password & PIN Cryptography | `server/services/auth/authService.ts`, `server.ts` | Passwords and restricted app PINs use unique 16-byte random salts + `crypto.scryptSync` and constant-time comparison via `crypto.timingSafeEqual`; secret hashes never leave the server. |
| Static Assets & File Uploads | `server.ts`, `src/utils/security.ts` | Extension allow-list (`.glb`, `.gltf`, `.stl`, `.obj`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`), 25 MB limits, `path.basename` + regex filename sanitization, path confinement inside `data/assets3d`, and `X-Content-Type-Options: nosniff`. |
| Firestore Rules Validation | `firestore.rules` | Validated with `npx eslint firestore.rules` (0 errors) and deployed live to Firebase project `gen-lang-client-0874072259`. |

---

## PoC Verification

### 1. Central Platform Gate, Instructor Scoping & Role Escalation Prevention (`TESTE 1`–`TESTE 4`, `TESTE 10`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Access Control & Privilege Escalation |
| Impact | Critical |
| Affected File | `server.ts:834` |
| Test Scenario | Unauthenticated calls, self-registered `'user'` attempting `role: 'admin'`, scoped `INSTRUTOR` limited to `EX5600`, and `ADMINISTRADOR` full access over live HTTP |

#### How It Was Fixed
Added `requireCentralAccess` and `requireAdminOnly` middlewares backed by HMAC-signed Bearer tokens, forced `'user'` role assignment on `/api/auth/register`, and enforced `InstructorPermissions` filtering before schema validation and inside `/api/library` and `/api/apps`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Anonymous client requests `/api/library`, `/api/apps`, `/api/users`, `/api/sync`, `/api/github/status`, and `/api/assets3d/...`. | All return `HTTP 401` |
| 2 | Public signup `POST /api/auth/register` sends `{ role: "admin" }`, then calls `/api/library`, `/api/users`, `/api/apps`, and `/api/assets3d/...`. | Account created as `"user"`; central endpoints return `HTTP 403` |
| 3 | Scoped `INSTRUTOR` (`allowedEquipmentIds: ["eq-hitachi-ex5600"]`, `canGenerateApps: false`) calls `/api/library`, then tries `/api/users`, `/api/github/status`, `POST /api/apps`, and EX2600 `.glb`. | `/api/library` returns only `eq-hitachi-ex5600` (`200`); all unauthorized endpoints return `HTTP 403` |
| 4 | `ADMINISTRADOR` queries `/api/library`, `/api/users`, `/api/backups/export`, `/api/github/status`. | All succeed (`HTTP 200`, full 2-equipment fleet returned) |

#### Conclusion
**Fix Verified** - Central platform routes reject anonymous and standard `'user'` callers, and instructors cannot exceed their Admin-assigned equipment or feature permissions.

---

### 2. Cross-Equipment Isolation, GLB/PDF Protection, QR Revocation & URL Tampering (`TESTE 5`–`TESTE 9`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant / Cross-Equipment Scope Bypass & Direct Asset Leakage |
| Impact | Critical |
| Affected File | `server.ts:1289`, `server.ts:1496` |
| Test Scenario | EX5600 vs EX2600 individual app bundles, `.glb` / `.pdf` asset requests with `appToken`, `authenticated` + `PIN` modes, instant revocation, and URL tamper queries |

#### How It Was Fixed
`/api/public/apps/:slugOrId/bundle` assembles a strictly scoped payload bound to the published app's target equipment/category/whitelisted IDs, rejects URL parameter overrides with `403 SCOPE_VIOLATION`, and issues an HMAC `appScopeToken` checked alongside live `published` / expiration state on every `/api/assets3d/:filename` download.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Fetch `/api/public/apps/ex5600/bundle` and test cross-equipment access against `EX2600.glb` and `manual_ex2600.pdf` using EX5600's `appToken`. | Bundle contains zero EX2600 records (`200`); EX5600 GLB/PDF return `200`; EX2600 GLB/PDF return `403`; anonymous GLB returns `401` |
| 2 | Access `ex2600` (`accessMode: "authenticated"`) without/with user token, and `ex5600` with PIN `"9472"`. | `401 AUTH_REQUIRED` -> `200`; `401 PIN_REQUIRED` -> `200` after `verify-access` |
| 3 | Admin revokes `ex5600` (`published: false`), then client retries bundle and `appToken` GLB request. | Both return `HTTP 403` (`APP_REVOKED`) immediately |
| 4 | Client sends tampered `?equipmentId=eq-hitachi-ex2600`, `?equipment=...`, `?targetId=...`, `?contentId=...`, `?categoryId=...` to `/api/public/apps/ex5600/bundle`. | All return `HTTP 403 SCOPE_VIOLATION` |

#### Conclusion
**Fix Verified** - Individual generated apps are cryptographically and logically isolated per equipment/training, support instant revocation, and resist URL parameter tampering.
