import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type CanonicalRole = 'admin' | 'instructor' | 'user';

export interface InstructorPermissions {
  canViewCentralLibrary: boolean;
  canManageEquipment: boolean;
  canManageTrainings: boolean;
  canGenerateApps: boolean;
  allowedEquipmentIds: string[];
  allEquipmentAccess: boolean;
}

export interface ServerUserRecord {
  id: string;
  name: string;
  email: string;
  username?: string;
  role: CanonicalRole;
  active: boolean;
  authProvider: 'google';
  googleSub?: string;
  instructorPermissions?: InstructorPermissions;
  allowedAppIds?: string[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface AuthStoreData {
  users: ServerUserRecord[];
  updatedAt: string;
}

export interface SessionTokenPayload {
  sub: string;
  role: CanonicalRole;
  email: string;
  name: string;
  iat: number;
  exp: number;
}

export interface AppScopeTokenPayload {
  kind: 'app_scope';
  appId: string;
  publicationCode: string;
  scopeType: string;
  targetId: string;
  allowedFiles: string[];
  iat: number;
  exp: number;
}

function getAuthDataDir(): string {
  return process.env.LION_DATA_DIR?.trim()
    ? path.resolve(process.env.LION_DATA_DIR.trim())
    : path.resolve(process.cwd(), 'data');
}

function getAuthStorePath(): string {
  return path.join(getAuthDataDir(), 'lion_mining_auth.json');
}

function resolvePersistentSigningSecret(): string {
  const fromEnv = process.env.LION_SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;

  const dataDir = getAuthDataDir();
  const secretPath = path.join(dataDir, '.lion_session_secret');
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

// Persistent signing secret (env override or auto-generated local key file)
const SESSION_SIGNING_SECRET = resolvePersistentSigningSecret();

export const DEFAULT_BOOTSTRAP_ADMIN_EMAIL = (
  process.env.LION_ADMIN_EMAIL?.trim() || 'robsonleao007@gmail.com'
).toLowerCase();

let cachedFirebaseProjectId: string | null = null;
function getFirebaseProjectId(): string | null {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (typeof raw.projectId === 'string' && raw.projectId.trim()) {
      cachedFirebaseProjectId = raw.projectId.trim();
      return cachedFirebaseProjectId;
    }
  } catch {
    // ignore invalid config
  }
  return null;
}

export function normalizeCanonicalRole(raw?: unknown): CanonicalRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'instructor') return 'instructor';
  return 'user';
}

export function defaultInstructorPermissions(): InstructorPermissions {
  return {
    canViewCentralLibrary: true,
    canManageEquipment: true,
    canManageTrainings: true,
    canGenerateApps: false,
    allowedEquipmentIds: [],
    allEquipmentAccess: true,
  };
}

export function sanitizeInstructorPermissions(raw: unknown): InstructorPermissions {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    canViewCentralLibrary:
      typeof obj.canViewCentralLibrary === 'boolean' ? obj.canViewCentralLibrary : true,
    canManageEquipment:
      typeof obj.canManageEquipment === 'boolean' ? obj.canManageEquipment : true,
    canManageTrainings:
      typeof obj.canManageTrainings === 'boolean' ? obj.canManageTrainings : true,
    canGenerateApps: typeof obj.canGenerateApps === 'boolean' ? obj.canGenerateApps : false,
    allEquipmentAccess:
      typeof obj.allEquipmentAccess === 'boolean' ? obj.allEquipmentAccess : false,
    allowedEquipmentIds: Array.isArray(obj.allowedEquipmentIds)
      ? obj.allowedEquipmentIds
          .filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id))
          .slice(0, 100)
      : [],
  };
}

export function sanitizeUserForClient(u: ServerUserRecord): Omit<ServerUserRecord, 'googleSub'> {
  const {
    passwordHash: _h,
    passwordSalt: _s,
    googleSub: _g,
    ...safe
  } = u as ServerUserRecord & { passwordHash?: unknown; passwordSalt?: unknown };
  return {
    ...safe,
    authProvider: 'google',
  };
}

export function loadAuthStore(): AuthStoreData {
  const dataDir = getAuthDataDir();
  const storePath = getAuthStorePath();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(storePath)) {
    const empty: AuthStoreData = { users: [], updatedAt: new Date().toISOString() };
    fs.writeFileSync(storePath, JSON.stringify(empty, null, 2), 'utf8');
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as Partial<AuthStoreData>;
    const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
    const cleanedUsers: ServerUserRecord[] = rawUsers.map((u) => {
      const {
        passwordHash: _h,
        passwordSalt: _s,
        ...rest
      } = u as ServerUserRecord & { passwordHash?: unknown; passwordSalt?: unknown };
      return {
        ...rest,
        authProvider: 'google',
      };
    });
    return {
      users: cleanedUsers,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return { users: [], updatedAt: new Date().toISOString() };
  }
}

export function saveAuthStore(data: AuthStoreData): void {
  const dataDir = getAuthDataDir();
  const storePath = getAuthStorePath();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const clean: AuthStoreData = {
    users: data.users,
    updatedAt: new Date().toISOString(),
  };
  const tmp = `${storePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), 'utf8');
  fs.renameSync(tmp, storePath);
}

export function hasAnyAdmin(store?: AuthStoreData): boolean {
  const s = store || loadAuthStore();
  return s.users.some((u) => u.role === 'admin' && u.active);
}

export function isInitialAdminEmail(email: string): boolean {
  return email.trim().toLowerCase() === DEFAULT_BOOTSTRAP_ADMIN_EMAIL;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function signHmacPayload(payload: object): string {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encoded)
    .digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

function verifyHmacPayload<T extends { exp?: number }>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_SECRET)
      .update(encoded)
      .digest();
    const providedSig = base64UrlDecode(sigB64);
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;
    const decoded = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as T;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp * 1000 < Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function signSessionToken(user: ServerUserRecord, ttlSeconds = 60 * 60 * 12): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
    iat: now,
    exp: now + ttlSeconds,
  };
  return signHmacPayload(payload);
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  return verifyHmacPayload<SessionTokenPayload>(token);
}

export function signAppScopeToken(params: {
  appId: string;
  publicationCode: string;
  scopeType: string;
  targetId: string;
  allowedFiles: string[];
  ttlSeconds?: number;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: AppScopeTokenPayload = {
    kind: 'app_scope',
    appId: params.appId,
    publicationCode: params.publicationCode,
    scopeType: params.scopeType,
    targetId: params.targetId,
    allowedFiles: params.allowedFiles.slice(0, 200),
    iat: now,
    exp: now + (params.ttlSeconds ?? 60 * 60 * 6),
  };
  return signHmacPayload(payload);
}

export function verifyAppScopeToken(token: string): AppScopeTokenPayload | null {
  const payload = verifyHmacPayload<AppScopeTokenPayload>(token);
  if (!payload || payload.kind !== 'app_scope' || !payload.appId) return null;
  return payload;
}

// ============================================================================
// Firebase ID Token Verification (RS256 via Google Public X.509 Certs - No IAM)
// ============================================================================
let certCache: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAtMs) {
    return certCache.certs;
  }
  const url =
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Falha ao obter certificados públicos do Firebase (${res.status}).`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAtMs: Date.now() + Math.max(300, maxAgeSec) * 1000,
  };
  return certs;
}

export interface VerifiedFirebaseClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseClaims> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Configuração do projeto Firebase ausente no servidor.');
  }
  const segments = idToken.split('.');
  if (segments.length !== 3) {
    throw new Error('Token Firebase malformado.');
  }
  const [headerB64, payloadB64, sigB64] = segments;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo ou identificador de chave inválido no token Firebase.');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Certificado público correspondente ao token Firebase não encontrado.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(certPem, base64UrlDecode(sigB64));
  if (!isValidSig) {
    throw new Error('Assinatura digital do token Firebase inválida.');
  }

  const claims = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) {
    throw new Error('Token Firebase não pertence a este projeto.');
  }
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Emissor inválido no token Firebase.');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    throw new Error('Token Firebase expirado.');
  }
  if (typeof claims.iat !== 'number' || claims.iat > nowSec + 300) {
    throw new Error('Data de emissão inválida no token Firebase.');
  }
  if (!claims.sub || typeof claims.sub !== 'string') {
    throw new Error('Identificador de usuário ausente no token Firebase.');
  }
  if (!claims.email || claims.email_verified !== true) {
    throw new Error('A conta Google precisa estar com e-mail verificado.');
  }

  return {
    uid: claims.sub,
    email: claims.email.trim().toLowerCase(),
    emailVerified: true,
    name:
      typeof claims.name === 'string' && claims.name.trim()
        ? claims.name.trim().slice(0, 80)
        : claims.email.split('@')[0],
  };
}
