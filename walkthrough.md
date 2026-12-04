# Security Summary

**Reviewed Files**: 14  
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Prototype Pollution & Mass Assignment | `server.ts` | 25 | `POST /api/apps`, `POST /api/sync`, and backup imports accepted arbitrary client keys without stripping dangerous properties or enforcing server-owned fields like `accessCount` and `createdAt`. | High | Fixed | Added `stripDangerousKeys()` (`__proto__`, `constructor`, `prototype`), explicit field whitelisting, PIN validation (`4..32` chars), and server-authoritative `accessCount` / `createdAt` preservation. |
| Brute-Force PIN Guessing & AI Endpoint Abuse | `server.ts` | 50 | `POST /api/apps/:id/verify-access`, `/api/images/generate`, `/api/3d/generate-from-attachment`, and `/api/assets3d/upload` lacked request rate limiting. | Medium | Fixed | Added sliding-window `createRateLimiter` (10 PIN attempts per 5 min per IP+app with reset on success; 20 req/min for AI endpoints; 30 req/min for 3D uploads). |
| Unsafe External Link & Filename Handling | `src/components/QrScannerModal.tsx`, `src/services/pdfService.ts`, `server.ts` | 11 | Scanned QR URLs, PDF export links, and App Builder external links did not uniformly enforce safe `http:`/`https:` URL validation or sanitized download/upload filenames. | Medium | Fixed | Enforced `validateSafeUrl()` across QR actions, PDF link embedding, and server-side app persistence; added `X-Content-Type-Options: nosniff` on uploaded 3D asset responses and safe fallback IDs for uploads. |
| Google Drive Query Escaping & File Size Guard | `src/services/driveService.ts` | 74 | Search input in Google Drive queries only escaped single quotes without escaping backslashes first, and binary downloads lacked a 25 MB client guard before base64 conversion. | Medium | Fixed | Escaped backslashes before single quotes (`replace(/\\/g, '\\\\').replace(/'/g, "\\'")`) and enforced a 25 MB limit prior to reading downloaded blobs as Data URLs. |
| Backup JSON Validation | `src/services/projectExportService.ts` | 82 | Imported 3D training project backups were parsed with raw `JSON.parse` without stripping dangerous keys or checking required equipment fields. | Medium | Fixed | Wrapped parsing with `stripDangerousJsonKeys()` and strict checks on `equipment.id` and `equipment.model`. |
| Unvalidated Role & App Deletion Sync | `src/App.tsx` | 48 | Stored `lion_mining_role` from `localStorage` was cast directly without allow-list checks, and deleting an app from the admin panel only filtered local state without persisting deletion to the server. | Low | Fixed | Restricted stored roles to `'admin' | 'instructor' | 'student'` with safe fallback and wired admin deletion to `handleDeleteScopedApp`. |
| Error Swallowing & Non-JSON Response Crashes | `server.ts`, `src/services/ai3dService.ts`, `src/services/scopedAppService.ts`, `src/services/syncService.ts`, `src/components/ImageStudioModal.tsx` | 1114 | Empty/invalid responses from Gemini or upstream HTTP proxies caused raw `res.json()` parsing errors or silent heuristic fallbacks masking errors. | Medium | Fixed | Added `parseJsonResponseSafe()` on client fetchers, explicit Gemini error classification (`400`, `401`, `403`, `404`, `429`, `500`, `504`), JSON `404`/`400`/`413` Express handlers, and removed silent AI fallback masking. |
| React & WebGL Fault Isolation | `src/components/ErrorBoundary.tsx`, `src/main.tsx`, `src/App.tsx`, `src/components/EquipmentDetailView.tsx`, `src/components/StandaloneMobileAppView.tsx` | 16 | Unhandled WebGL/Three.js or component errors could crash the entire application UI, and fixed bottom bars used `backdrop-blur` over `<Canvas>`. | Low | Fixed | Added `ErrorBoundary` around the root app and 3D viewers (`compact` mode) and replaced `backdrop-blur` on fixed bottom navigation bars with solid `#101B2D` surfaces. |
| 3D Asset Quota & Upload Sync Parity | `src/components/EquipmentFormModal.tsx` | 110 | Large `.GLB/.GLTF/.STL/.OBJ` files uploaded in the equipment creation/edit modal bypassed IndexedDB binary storage + XHR `/api/assets3d/upload`, risking `localStorage` quota overflow. | Medium | Fixed | Integrated `saveBinary3DAssetLocal` and XHR binary streaming to `/api/assets3d/upload` with progress feedback, keeping inline `fileDataUrl` only for assets `<= 1.5 MB`. |
| Port Binding & Production Build Guard | `server.ts` | 10 | Production Cloud Run port injection (`process.env.PORT`) and missing `dist/` guard were not handled cleanly. | Low | Fixed | Bound server to `Number(process.env.PORT) || 3000` on `0.0.0.0` and added explicit `503` JSON handling if `dist/index.html` is absent in production mode. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts` | `GEMINI_API_KEY` is read strictly from server `process.env`, verified via `/api/ai/status` as a boolean without exposing key material, and never bundled into browser code. |
| Restricted App PIN Storage | `server.ts` | Restricted app PINs are hashed per record using salted `crypto.scryptSync` and compared with `crypto.timingSafeEqual`; hashes and salts are stripped by `sanitizeAppForClient()`. |
| Static Assets & File Uploads | `server.ts`, `src/utils/security.ts` | Extension allow-list (`.glb`, `.gltf`, `.stl`, `.obj`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`), 25 MB limits, `path.basename` + regex filename sanitization, path confinement inside `data/assets3d`, and `X-Content-Type-Options: nosniff`. |
| Dependency Audit Note | `package.json`, `bun.lock` | `bun audit` reported 6 transitive advisories in `firebase` (`@grpc/grpc-js` server path) and build tooling (`vite-plugin-pwa`/`@react-three/drei` via `cross-spawn`/`glob`/`minimatch`). None are directly reachable from user inputs in the Express/browser runtime, and breaking major upgrades were avoided. |

---

## PoC Verification

### 1. App Creation Mass Assignment & PIN Brute-Force Protection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Mass Assignment & Missing Rate Limit on PIN Verification |
| Impact | High |
| Affected File | `server.ts:50` |
| Test Scenario | `POST /api/apps` with forged `accessCount: 999999` and `javascript:alert(1)` link, followed by 11 failed `POST /api/apps/:id/verify-access` attempts |

#### How It Was Fixed
Added an explicit allow-list sanitizer for `POST /api/apps`, URL protocol validation (`isValidSafeHttpUrl`), server-managed `accessCount`, salted `scrypt` PIN hashing, and a sliding-window rate limiter (`10` attempts per `5` minutes) on `/api/apps/:id/verify-access`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/apps` receives `{ accessCount: 999999, accessPinInput: "9876", externalLinks: [{ url: "javascript:alert(1)" }] }`. | Payload enters route handler |
| 2 | Handler strips dangerous keys, resets `accessCount` to server-side `0`, drops `javascript:` links, and hashes the PIN (`accessPinHash` omitted from response). | HTTP `200`, `accessCount: 0`, `externalLinks: []`, `hasAccessPin: true` |
| 3 | Repeated invalid PIN checks reach `pinVerifyLimiter.middleware` (`server.ts:58`). | Wrong PIN returns `401`; 11th attempt blocked with `429 Too Many Requests` |

#### Conclusion
**Fix Verified** - Forged metrics, unsafe link protocols, PIN leakage, and unlimited PIN guessing are all blocked server-side.

---

### 2. 3D Upload Path Traversal & Unsafe MIME Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Malicious Extension Upload & Path Traversal |
| Impact | High |
| Affected File | `server.ts:20` |
| Test Scenario | `POST /api/assets3d/upload` with `evil.svg`, `0`-byte body, and `../traversal_test.glb` filename |

#### How It Was Fixed
Enforced non-empty body checks, strict extension allow-lists, `sanitizeAssetFilename` (`path.basename`), `path.resolve` confinement inside `data/assets3d`, and `X-Content-Type-Options: nosniff` on served assets.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Upload `evil.svg` and empty `.glb` hit `/api/assets3d/upload`. | Both rejected with HTTP `400` |
| 2 | Upload `../traversal_test.glb` is sanitized via `path.basename` and stored only inside `data/assets3d`. | Returned `fileName` contains no `..`; `GET /api/assets3d/...` returns `200` with `X-Content-Type-Options: nosniff` |

#### Conclusion
**Fix Verified** - Disallowed active file types (like `.svg`), empty uploads, and directory traversal filenames cannot escape the upload directory or bypass MIME sniffing protection.

---

### 3. Prototype Pollution & Unsafe URL Guards (Client + Backup Import)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Prototype Pollution & Unsafe URI Schemes |
| Impact | Medium |
| Affected File | `src/utils/security.ts:5`, `src/services/projectExportService.ts:82` |
| Test Scenario | `parseProjectBackupJson` with `__proto__: { admin: true }` and `validateSafeUrl` with `javascript:alert(1)` / `data:text/html,<script>...` |

#### How It Was Fixed
Added `stripDangerousJsonKeys` across backup imports, sync routes, and client URL handlers using `validateSafeUrl` (`http:` / `https:` only).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Backup JSON containing `__proto__` passes through `stripDangerousJsonKeys` in `parseProjectBackupJson`. | Prototype keys removed; `{}.admin` remains `undefined` |
| 2 | `javascript:alert(1)`, `vbscript:msgbox(1)`, and `data:text/html,...` pass through `validateSafeUrl`. | All rejected (`valid: false`); standard `https://` URLs allowed |

#### Conclusion
**Fix Verified** - Untrusted backup JSONs and QR/link URLs cannot pollute object prototypes or inject executable script URIs.
