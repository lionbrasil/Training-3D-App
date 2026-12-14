import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  computeLibraryCounts,
  githubStorageService,
} from './server/services/github/github-storage';
import {
  CanonicalRole,
  defaultInstructorPermissions,
  hasAnyAdmin,
  InstructorPermissions,
  isInitialAdminEmail,
  loadAuthStore,
  normalizeCanonicalRole,
  sanitizeInstructorPermissions,
  sanitizeUserForClient,
  saveAuthStore,
  ServerUserRecord,
  signAppScopeToken,
  signSessionToken,
  verifyAppScopeToken,
  verifyFirebaseIdToken,
  verifySessionToken,
} from './server/services/auth/authService';
import {
  DeletedTombstone,
  GitHubBackupMetadata,
  GitHubBackupSnapshot,
  GitHubCollectionName,
  GitHubStorageError,
  StoreSnapshotPayload,
} from './server/services/github/types';
import {
  buildEquipmentAndroidApkProject,
  sanitizeModelFileToken,
} from './server/services/apk/apkPackageBuilder';
import {
  fetchValidatedRemoteBinaryStream,
  listRemoteModels3DFromSource,
  sanitizeModel3DLibraryConfig,
  validateRemote3DSourceUrl,
} from './server/services/remote3d/remote3dConnector';

const PORT = Number(process.env.PORT) || 3000;
function getDataDir(): string {
  return process.env.LION_DATA_DIR?.trim()
    ? path.resolve(process.env.LION_DATA_DIR.trim())
    : path.resolve(process.cwd(), 'data');
}
function getAssets3DDir(): string {
  return path.join(getDataDir(), 'assets3d');
}
function getLocalBackupsDir(): string {
  return path.join(getDataDir(), 'backups');
}
function getStorePath(): string {
  return path.join(getDataDir(), 'lion_mining_store.json');
}

const ALLOWED_3D_ASSET_EXTS = new Set(['.glb', '.gltf', '.stl', '.obj', '.pdf', '.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_AI_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_AI_ATTACHMENT_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeAssetFilename(rawName: string): string {
  const base = path.basename(rawName || 'asset.glb').replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'asset.glb';
}

function stripDangerousKeys<T>(input: T, depth = 0): T {
  if (depth > 16 || input === null || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return clean as T;
}

function isValidSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
  keyFn?: (req: express.Request) => string;
}) {
  const hits = new Map<string, number[]>();
  return {
    middleware: (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const key = options.keyFn ? options.keyFn(req) : String(req.ip || 'unknown');
      const now = Date.now();
      const cutoff = now - options.windowMs;
      const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);
      if (recent.length >= options.maxRequests) {
        const retryAfterSec = Math.max(1, Math.ceil((recent[0] + options.windowMs - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          ok: false,
          error: options.message,
          retryAfterSeconds: retryAfterSec,
        });
        return;
      }
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > 2000) {
        for (const [k, timestamps] of hits.entries()) {
          if (timestamps.every((t) => t <= cutoff)) hits.delete(k);
        }
      }
      next();
    },
    reset: (key: string) => {
      hits.delete(key);
    },
  };
}

interface StoreData extends StoreSnapshotPayload {
  contents: Record<string, unknown>[];
  equipment: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  models3d: Record<string, unknown>[];
  auditLogs: Record<string, unknown>[];
  apps: Record<string, unknown>[];
  appAccessLogs: Record<string, unknown>[];
  appCustomization?: Record<string, unknown>;
  deletedIds: string[];
  deletedEntries: DeletedTombstone[];
  lastSyncedAt: string;
}

function getSafeUsersSummaryForGitHub(): Record<string, unknown>[] {
  try {
    const authStore = loadAuthStore();
    return authStore.users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      active: Boolean(u.active),
      updatedAt: u.updatedAt || u.createdAt,
    }));
  } catch {
    return [];
  }
}

function mergeDeletedEntries(
  existing: DeletedTombstone[] = [],
  incomingIds: string[] = [],
  incomingEntries: DeletedTombstone[] = []
): DeletedTombstone[] {
  const map = new Map<string, string>();
  for (const item of [...existing, ...incomingEntries]) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const id = item.id.trim();
    const ts = item.deletedAt || new Date().toISOString();
    const prev = map.get(id);
    if (!prev || Date.parse(ts) >= Date.parse(prev)) {
      map.set(id, ts);
    }
  }
  const now = new Date().toISOString();
  for (const rawId of incomingIds) {
    const id = String(rawId || '').trim();
    if (!id) continue;
    const prev = map.get(id);
    if (!prev || Date.parse(now) >= Date.parse(prev)) {
      map.set(id, now);
    }
  }
  return Array.from(map.entries())
    .map(([id, deletedAt]) => ({ id, deletedAt }))
    .sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt))
    .slice(0, 500);
}

function sanitizeCustomizationPayload(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = stripDangerousKeys(raw as Record<string, unknown>);
  const accentColor =
    typeof obj.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accentColor)
      ? obj.accentColor
      : '#F28C28';
  return {
    appName: typeof obj.appName === 'string' ? obj.appName.trim().slice(0, 80) : 'LION MINING TRAINING',
    tagline: typeof obj.tagline === 'string' ? obj.tagline.trim().slice(0, 120) : 'CONNECTING KNOWLEDGE, MACHINES AND PEOPLE',
    heroTitle: typeof obj.heroTitle === 'string' ? obj.heroTitle.trim().slice(0, 160) : '',
    heroSubtitle: typeof obj.heroSubtitle === 'string' ? obj.heroSubtitle.trim().slice(0, 360) : '',
    heroImage: typeof obj.heroImage === 'string' ? obj.heroImage.slice(0, 2_500_000) : '',
    logoImage: typeof obj.logoImage === 'string' ? obj.logoImage.slice(0, 2_500_000) : '',
    accentColor,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt.slice(0, 40) : new Date().toISOString(),
  };
}

function isStoreEffectivelyEmpty(store: StoreData): boolean {
  return (
    store.contents.length === 0 &&
    store.equipment.length === 0 &&
    store.categories.length === 0 &&
    store.apps.length === 0 &&
    store.deletedEntries.length === 0
  );
}

function createLocalBackupSnapshot(store: StoreData, label: string, actor: string): GitHubBackupMetadata {
  const backupsDir = getLocalBackupsDir();
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }
  const now = new Date().toISOString();
  const safeSlug = String(label || 'backup')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'local';
  const id = `loc-${Date.now()}-${safeSlug}`;
  const cleanApps = store.apps.map((a) => sanitizeAppForClient(a));
  const snapshot: GitHubBackupSnapshot = {
    id,
    label: String(label || 'Backup Local').slice(0, 80),
    createdAt: now,
    createdBy: actor,
    source: 'local',
    schemaVersion: 1,
    counts: {
      equipment: store.equipment.length,
      contents: store.contents.length,
      categories: store.categories.length,
      apps: cleanApps.length,
      auditLogs: store.auditLogs.length,
    },
    data: {
      ...store,
      apps: cleanApps,
      lastSyncedAt: now,
    },
  };
  const target = path.resolve(backupsDir, `${id}.json`);
  if (!target.startsWith(backupsDir + path.sep)) {
    throw new Error('Caminho de backup local inválido.');
  }
  fs.writeFileSync(target, JSON.stringify(snapshot, null, 2), 'utf8');
  return {
    id: snapshot.id,
    label: snapshot.label,
    createdAt: snapshot.createdAt,
    createdBy: snapshot.createdBy,
    source: 'local',
    counts: snapshot.counts,
  };
}

function listLocalBackupSnapshots(): GitHubBackupMetadata[] {
  const backupsDir = getLocalBackupsDir();
  if (!fs.existsSync(backupsDir)) return [];
  const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.json'));
  const items: GitHubBackupMetadata[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(backupsDir, file), 'utf8')) as Partial<GitHubBackupSnapshot>;
      if (parsed && typeof parsed.id === 'string' && parsed.counts) {
        items.push({
          id: parsed.id,
          label: parsed.label || parsed.id,
          createdAt: parsed.createdAt || new Date(0).toISOString(),
          createdBy: parsed.createdBy || 'Sistema',
          source: 'local',
          counts: parsed.counts,
        });
      }
    } catch {
      // skip corrupted snapshot file
    }
  }
  return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 40);
}

function readLocalBackupSnapshot(backupId: string): GitHubBackupSnapshot | null {
  const backupsDir = getLocalBackupsDir();
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(backupId)) return null;
  const target = path.resolve(backupsDir, `${backupId}.json`);
  if (!target.startsWith(backupsDir + path.sep) || !fs.existsSync(target)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8')) as GitHubBackupSnapshot;
  } catch {
    return null;
  }
}

function sanitizeAppForClient(record: Record<string, unknown>): Record<string, unknown> {
  const {
    accessPinHash: _h,
    accessPinSalt: _s,
    accessPinInput: _pinInput,
    hasAccessPin: _hasPin,
    ...rest
  } = record;
  return {
    ...rest,
    accessMode: 'public',
  };
}

function ensureStore(): StoreData {
  const dataDir = getDataDir();
  const storePath = getStorePath();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(storePath)) {
    const empty: StoreData = {
      contents: [],
      equipment: [],
      categories: [],
      models3d: [],
      auditLogs: [],
      apps: [],
      appAccessLogs: [],
      deletedIds: [],
      deletedEntries: [],
      lastSyncedAt: new Date().toISOString(),
    };
    fs.writeFileSync(storePath, JSON.stringify(empty, null, 2), 'utf8');
    return empty;
  }
  try {
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const deletedEntries = mergeDeletedEntries(
      Array.isArray(parsed.deletedEntries) ? parsed.deletedEntries : [],
      Array.isArray(parsed.deletedIds) ? parsed.deletedIds : []
    );
    const cleanedApps = Array.isArray(parsed.apps)
      ? parsed.apps.map((a) => sanitizeAppForClient(a as Record<string, unknown>))
      : [];
    return {
      contents: Array.isArray(parsed.contents) ? parsed.contents : [],
      equipment: Array.isArray(parsed.equipment) ? parsed.equipment : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      models3d: Array.isArray(parsed.models3d) ? parsed.models3d : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      apps: cleanedApps,
      appAccessLogs: Array.isArray(parsed.appAccessLogs) ? parsed.appAccessLogs : [],
      appCustomization:
        parsed.appCustomization && typeof parsed.appCustomization === 'object'
          ? parsed.appCustomization
          : undefined,
      deletedEntries,
      deletedIds: deletedEntries.map((d) => d.id),
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : new Date().toISOString(),
    };
  } catch {
    return {
      contents: [],
      equipment: [],
      categories: [],
      models3d: [],
      auditLogs: [],
      apps: [],
      appAccessLogs: [],
      deletedIds: [],
      deletedEntries: [],
      lastSyncedAt: new Date().toISOString(),
    };
  }
}

function writeStore(data: StoreData): void {
  const dataDir = getDataDir();
  const storePath = getStorePath();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const normalizedDeleted = mergeDeletedEntries(data.deletedEntries, data.deletedIds);
  const cleanPayload: StoreData = {
    ...data,
    deletedEntries: normalizedDeleted,
    deletedIds: normalizedDeleted.map((d) => d.id),
  };
  const tmpPath = `${storePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cleanPayload, null, 2), 'utf8');
  fs.renameSync(tmpPath, storePath);
}

function classifyGeminiError(error: unknown): {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
} {
  const rawMessage = error instanceof Error ? error.message : String(error || 'Erro desconhecido na API Gemini.');
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    status?: number;
    code?: number | string;
    message?: string;
  };
  const explicitStatus = typeof errObj.status === 'number' ? errObj.status : undefined;
  const lower = rawMessage.toLowerCase();

  if (rawMessage.includes('GEMINI_API_KEY')) {
    return {
      status: 400,
      code: 'MISSING_API_KEY',
      message: 'Configure GEMINI_API_KEY em Settings > Secrets para habilitar os recursos de IA.',
      retryable: false,
    };
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted')) {
    return {
      status: 504,
      code: 'GATEWAY_TIMEOUT',
      message: 'Tempo limite excedido ao aguardar resposta da API Gemini. Tente novamente.',
      retryable: true,
    };
  }
  if (
    explicitStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    /\b429\b/.test(rawMessage)
  ) {
    return {
      status: 429,
      code: 'RATE_LIMIT_OR_QUOTA',
      message: 'Limite de requisições ou cota da API Gemini atingido (429). Modelos de geração de imagem podem exigir chave com faturamento ativo em Settings > Secrets.',
      retryable: true,
    };
  }
  if (
    explicitStatus === 401 ||
    lower.includes('unauthenticated') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    /\b401\b/.test(rawMessage)
  ) {
    return {
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Chave GEMINI_API_KEY inválida ou não autorizada (401). Verifique em Settings > Secrets.',
      retryable: false,
    };
  }
  if (
    explicitStatus === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('billing') ||
    /\b403\b/.test(rawMessage)
  ) {
    return {
      status: 403,
      code: 'PERMISSION_OR_BILLING_REQUIRED',
      message: 'Permissão negada ou faturamento requerido para este modelo Gemini (403). Verifique Settings > Secrets.',
      retryable: false,
    };
  }
  if (
    explicitStatus === 404 ||
    lower.includes('not_found') ||
    (lower.includes('model') && lower.includes('not found')) ||
    /\b404\b/.test(rawMessage)
  ) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: 'Modelo Gemini solicitado não encontrado ou indisponível nesta região/conta (404).',
      retryable: false,
    };
  }
  if (explicitStatus === 400 || lower.includes('invalid_argument') || /\b400\b/.test(rawMessage)) {
    return {
      status: 400,
      code: 'BAD_REQUEST',
      message: `Requisição inválida para a API Gemini (400): ${rawMessage}`,
      retryable: false,
    };
  }
  return {
    status: 500,
    code: 'UPSTREAM_ERROR',
    message: `Falha interna ou de comunicação com a API Gemini (500): ${rawMessage}`,
    retryable: true,
  };
}

async function withGeminiRetryAndTimeout<T>(
  operation: () => Promise<T>,
  options: { maxRetries?: number; timeoutMs?: number } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const timeoutMs = options.timeoutMs ?? 45_000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Gemini request timeout after ${timeoutMs}ms`));
        }, timeoutMs);
      });
      const result = await Promise.race([operation(), timeoutPromise]);
      if (timer) clearTimeout(timer);
      return result;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err;
      const classified = classifyGeminiError(err);
      if (!classified.retryable || attempt >= maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 250);
      const delayMs = 600 * Math.pow(2, attempt) + jitter;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface AuthenticatedRequest extends express.Request {
  authUser?: ServerUserRecord;
}

function getInstructorScope(user: ServerUserRecord): InstructorPermissions {
  return user.instructorPermissions || defaultInstructorPermissions();
}

const SESSION_COOKIE_NAME = 'lion_session';

function parseCookieValue(req: express.Request, name: string): string {
  const rawCookie = req.headers.cookie;
  if (!rawCookie || typeof rawCookie !== 'string') return '';
  for (const part of rawCookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return '';
}

function isHttpsRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=43200',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractRequestToken(req: express.Request): string {
  const authHeader = req.header('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = parseCookieValue(req, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return cookieToken;
  }
  const queryToken = typeof req.query.sessionToken === 'string' ? req.query.sessionToken.trim() : '';
  return queryToken;
}

function resolveRequestUser(req: express.Request): ServerUserRecord | null {
  const token = extractRequestToken(req);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const authStore = loadAuthStore();
  const user = authStore.users.find((u) => u.id === payload.sub && u.active);
  return user || null;
}

function requireAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void {
  const user = resolveRequestUser(req);
  if (!user) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Autenticação necessária para acessar este recurso.',
    });
    return;
  }
  req.authUser = user;
  next();
}

function requireCentralAccess(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void {
  const user = resolveRequestUser(req);
  if (!user) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Autenticação sem senha exclusiva do Administrador necessária para a plataforma central.',
    });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({
      ok: false,
      code: 'CENTRAL_FORBIDDEN',
      error: 'Acesso negado: a plataforma central é exclusiva do Administrador. Visitantes e Alunos acessam somente os aplicativos publicados.',
    });
    return;
  }
  req.authUser = user;
  next();
}

function requireAdminOnly(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void {
  const user = resolveRequestUser(req);
  if (!user) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Autenticação obrigatória.',
    });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({
      ok: false,
      code: 'ADMIN_ONLY',
      error: 'Acesso negado: operação exclusiva do perfil ADMINISTRADOR.',
    });
    return;
  }
  req.authUser = user;
  next();
}

function canUserAccessEquipment(user: ServerUserRecord, equipmentId: string): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'instructor') return false;
  const perms = getInstructorScope(user);
  if (perms.allEquipmentAccess) return true;
  return perms.allowedEquipmentIds.includes(equipmentId);
}

function buildPublicationCode(
  targetLabel: string,
  targetId: string,
  existingApps: Record<string, unknown>[],
  preferredCode?: unknown
): string {
  if (typeof preferredCode === 'string' && /^APP_[A-Z0-9_-]{2,40}$/.test(preferredCode.trim().toUpperCase())) {
    return preferredCode.trim().toUpperCase();
  }
  const tokenBase = (targetLabel || targetId || 'ITEM')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12) || 'ITEM';
  let seq = 1;
  const used = new Set(existingApps.map((a) => String(a.publicationCode || '').toUpperCase()));
  while (seq < 9999) {
    const candidate = `APP_${tokenBase}_${String(seq).padStart(3, '0')}`;
    if (!used.has(candidate)) return candidate;
    seq += 1;
  }
  return `APP_${tokenBase}_${Date.now().toString().slice(-4)}`;
}

function extractAssetFilenameFromUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const idx = raw.indexOf('/api/assets3d/');
  if (idx < 0) return null;
  const after = raw.slice(idx + '/api/assets3d/'.length).split('?')[0].split('#')[0];
  if (!after) return null;
  try {
    return sanitizeAssetFilename(decodeURIComponent(after));
  } catch {
    return sanitizeAssetFilename(after);
  }
}

function collectAssetFilesFromValue(val: unknown, out: Set<string>, depth = 0): void {
  if (depth > 14 || val === null || val === undefined) return;
  if (typeof val === 'string') {
    const name = extractAssetFilenameFromUrl(val);
    if (name) out.add(name);
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectAssetFilesFromValue(item, out, depth + 1);
    return;
  }
  if (typeof val === 'object') {
    for (const v of Object.values(val as Record<string, unknown>)) {
      collectAssetFilesFromValue(v, out, depth + 1);
    }
  }
}

function isAppExpired(appRec: Record<string, unknown>): boolean {
  if (typeof appRec.expiresAt !== 'string' || !appRec.expiresAt.trim()) return false;
  const expiry = Date.parse(appRec.expiresAt);
  return !Number.isNaN(expiry) && Date.now() > expiry;
}

function isSyntheticSystemPrototype(appRec: Record<string, unknown>): boolean {
  return (
    String(appRec.id || '') === 'app-prototype-ex1200-7' &&
    String(appRec.createdBy || '').trim() === 'Sistema (Protótipo Padrão)' &&
    String(appRec.ownerRole || '').trim() !== 'admin'
  );
}

function isAppCreatedByAdmin(
  appRec: Record<string, unknown>,
  authStore = loadAuthStore()
): boolean {
  if (isSyntheticSystemPrototype(appRec)) return false;
  if (String(appRec.ownerRole || '').trim() === 'admin') return true;
  const ownerId = String(appRec.ownerId || '').trim();
  if (ownerId) {
    const owner = authStore.users.find((u) => u.id === ownerId);
    if (owner) return owner.role === 'admin';
  }
  const createdBy = String(appRec.createdBy || '').trim().toLowerCase();
  if (createdBy && !ownerId) {
    return authStore.users.some(
      (u) => u.role === 'admin' && u.name.trim().toLowerCase() === createdBy
    );
  }
  return false;
}

function resolveUniqueSlug(
  baseSlug: string,
  appId: string,
  existingApps: Record<string, unknown>[]
): string {
  const taken = new Set(
    existingApps
      .filter((a) => String(a.id || '') !== appId)
      .map((a) => String(a.slug || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (!taken.has(baseSlug)) return baseSlug;
  let seq = 2;
  while (seq < 999) {
    const suffix = `-${seq}`;
    const candidate = `${baseSlug.slice(0, Math.max(1, 48 - suffix.length))}${suffix}`;
    if (!taken.has(candidate)) return candidate;
    seq += 1;
  }
  return `${baseSlug.slice(0, 38)}-${Date.now().toString().slice(-6)}`;
}

const ALL_PUBLICATION_FIELDS = [
  'mainImage',
  'model3d',
  'generalInfo',
  'technicalSpecs',
  'engine',
  'hydraulicSystem',
  'electricalSystem',
  'coolingSystem',
  'undercarriage',
  'components',
  'diagrams',
  'manuals',
  'videos',
  'inspectionProcedures',
  'trainingContents',
  'externalLinks',
  'imageGallery',
] as const;

type PublicationFieldKey = (typeof ALL_PUBLICATION_FIELDS)[number];

function isNonEmptyTechnicalValue(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== 'não informado' && lower !== 'nao informado' && lower !== 'não cadastrado' && lower !== 'nao cadastrado';
}

function cleanTechnicalValue(val: unknown): string {
  return isNonEmptyTechnicalValue(val) ? String(val).trim() : '';
}

function normalizePublicationSections(
  rawSections: unknown,
  appRec?: Record<string, unknown>
): Record<PublicationFieldKey, boolean> {
  if (rawSections && typeof rawSections === 'object') {
    const src = rawSections as Record<string, unknown>;
    const out = {} as Record<PublicationFieldKey, boolean>;
    for (const key of ALL_PUBLICATION_FIELDS) {
      out[key] = Boolean(src[key]);
    }
    return out;
  }

  const eqData = (appRec?.selectedEquipmentData && typeof appRec.selectedEquipmentData === 'object'
    ? appRec.selectedEquipmentData
    : {}) as Record<string, unknown>;
  const enabled = new Set(
    Array.isArray(appRec?.enabledSections)
      ? (appRec?.enabledSections as unknown[]).map(String)
      : ['model3d', 'manuals', 'diagrams', 'trainings', 'videos', 'links', 'assessments', 'library']
  );

  const hasSpecs =
    !Array.isArray(eqData.specFields) || (eqData.specFields as unknown[]).length > 0;

  return {
    mainImage: eqData.includePhoto !== false,
    model3d: eqData.include3DModel !== false && enabled.has('model3d'),
    generalInfo: eqData.includeDescription !== false,
    technicalSpecs: hasSpecs,
    engine: false,
    hydraulicSystem: false,
    electricalSystem: false,
    coolingSystem: false,
    undercarriage: false,
    components: !Array.isArray(appRec?.allowedComponentIds) || (appRec?.allowedComponentIds as unknown[]).length > 0,
    diagrams: enabled.has('diagrams'),
    manuals: enabled.has('manuals'),
    videos: enabled.has('videos'),
    inspectionProcedures: enabled.has('assessments') || enabled.has('trainings'),
    trainingContents: enabled.has('trainings') || enabled.has('library'),
    externalLinks: enabled.has('links'),
    imageGallery: false,
  };
}

function normalizeSectionOrder(rawOrder: unknown): PublicationFieldKey[] {
  const valid = new Set<string>(ALL_PUBLICATION_FIELDS);
  const out: PublicationFieldKey[] = [];
  if (Array.isArray(rawOrder)) {
    for (const item of rawOrder) {
      const key = String(item || '') as PublicationFieldKey;
      if (valid.has(key) && !out.includes(key)) {
        out.push(key);
      }
    }
  }
  for (const key of ALL_PUBLICATION_FIELDS) {
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

function deriveEnabledSectionsFromPublication(
  pub: Record<PublicationFieldKey, boolean>
): string[] {
  const sections: string[] = [];
  if (pub.model3d) sections.push('model3d');
  if (pub.manuals) sections.push('manuals');
  if (pub.diagrams) sections.push('diagrams');
  if (pub.trainingContents || pub.inspectionProcedures) sections.push('trainings');
  if (pub.videos) sections.push('videos');
  if (pub.externalLinks) sections.push('links');
  if (pub.inspectionProcedures) sections.push('assessments');
  if (pub.manuals || pub.diagrams || pub.trainingContents || pub.videos || pub.inspectionProcedures) {
    sections.push('library');
  }
  return sections;
}

function isAppLive(appRec: Record<string, unknown>): boolean {
  if (appRec.published !== true) return false;
  const status = typeof appRec.publicationStatus === 'string' ? appRec.publicationStatus : 'published';
  if (status !== 'published') return false;
  return !isAppExpired(appRec);
}

function sanitizePublicAppSummary(record: Record<string, unknown>): Record<string, unknown> {
  return {
    id: record.id,
    slug: record.slug,
    publicationCode: record.publicationCode,
    scopeType: record.scopeType,
    targetId: record.targetId,
    targetLabel: record.targetLabel,
    appName: record.appName,
    shortName: record.shortName,
    subtitle: record.subtitle,
    description: record.description,
    accentColor: record.accentColor,
    themeColor: record.themeColor,
    iconUrl: record.iconUrl,
    bannerImageUrl: record.bannerImageUrl,
    accessMode: 'public',
    publicationStatus: record.publicationStatus || (record.published ? 'published' : 'draft'),
    version: record.publishedVersion || record.version || 1,
    createdBy: record.createdBy,
    ownerRole: record.ownerRole || 'admin',
    updatedAt: record.updatedAt,
  };
}

function filterIsolatedEquipment(
  rawEq: Record<string, unknown>,
  appRec: Record<string, unknown>
): Record<string, unknown> {
  const eq = stripDangerousKeys(JSON.parse(JSON.stringify(rawEq)) as Record<string, unknown>);
  const pubSections = normalizePublicationSections(appRec.publicationSections, appRec);
  const eqData = (appRec.selectedEquipmentData && typeof appRec.selectedEquipmentData === 'object'
    ? appRec.selectedEquipmentData
    : {}) as Record<string, unknown>;
  const allowedSpecFields = Array.isArray(eqData.specFields)
    ? new Set(eqData.specFields.map(String))
    : null;

  // Clean or strip technical specifications
  for (const field of ['operatingWeight', 'enginePower', 'bucketOrPayload', 'hydraulicPressure']) {
    if (!pubSections.technicalSpecs || (allowedSpecFields && !allowedSpecFields.has(field))) {
      eq[field] = '';
    } else {
      eq[field] = cleanTechnicalValue(eq[field]);
    }
  }

  // General Info / Description
  if (!pubSections.generalInfo || eqData.includeDescription === false) {
    eq.description = '';
  } else {
    eq.description = cleanTechnicalValue(eq.description);
  }

  // Subsystems (strictly gated per toggle and never emit placeholder strings)
  const rawSubs =
    eq.subsystems && typeof eq.subsystems === 'object'
      ? (eq.subsystems as Record<string, unknown>)
      : {};
  eq.subsystems = {
    generalInfo: pubSections.generalInfo ? cleanTechnicalValue(rawSubs.generalInfo) : '',
    engine: pubSections.engine ? cleanTechnicalValue(rawSubs.engine) : '',
    hydraulicSystem: pubSections.hydraulicSystem ? cleanTechnicalValue(rawSubs.hydraulicSystem) : '',
    electricalSystem: pubSections.electricalSystem ? cleanTechnicalValue(rawSubs.electricalSystem) : '',
    coolingSystem: pubSections.coolingSystem ? cleanTechnicalValue(rawSubs.coolingSystem) : '',
    undercarriage: pubSections.undercarriage ? cleanTechnicalValue(rawSubs.undercarriage) : '',
    inspectionProcedures: pubSections.inspectionProcedures
      ? cleanTechnicalValue(rawSubs.inspectionProcedures)
      : '',
  };

  // Main image
  if (!pubSections.mainImage || eqData.includePhoto === false) {
    eq.image = '';
  }

  // Image Gallery
  if (!pubSections.imageGallery) {
    eq.galleryImages = [];
  } else if (Array.isArray(eq.galleryImages)) {
    const selectedGalleryIds = Array.isArray(appRec.selectedGalleryIds)
      ? new Set((appRec.selectedGalleryIds as unknown[]).map(String))
      : null;
    if (selectedGalleryIds) {
      eq.galleryImages = (eq.galleryImages as Record<string, unknown>[]).filter((img) =>
        selectedGalleryIds.has(String(img.id || ''))
      );
    }
  }

  // 3D Model
  if (!pubSections.model3d || eqData.include3DModel === false) {
    eq.model3DAssets = [];
    eq.active3DAssetId = undefined;
    eq.hideDefaultProceduralModel = true;
    eq.scene3DImages = [];
  } else if (Array.isArray(eq.model3DAssets)) {
    const allowedAssetIds = Array.isArray(eqData.selected3DAssetIds)
      ? new Set(eqData.selected3DAssetIds.map(String))
      : null;
    if (allowedAssetIds) {
      eq.model3DAssets = (eq.model3DAssets as Record<string, unknown>[]).filter((a) =>
        allowedAssetIds.has(String(a.id || ''))
      );
      if ((eq.model3DAssets as unknown[]).length === 0) {
        eq.active3DAssetId = undefined;
        eq.hideDefaultProceduralModel = true;
      } else if (!eq.active3DAssetId || !allowedAssetIds.has(String(eq.active3DAssetId))) {
        const firstAsset = (eq.model3DAssets as Record<string, unknown>[])[0];
        eq.active3DAssetId = firstAsset ? firstAsset.id : undefined;
      }
    }
  } else {
    eq.model3DAssets = [];
    eq.active3DAssetId = undefined;
    eq.hideDefaultProceduralModel = true;
  }

  const allowedComponentIds = Array.isArray(appRec.allowedComponentIds)
    ? new Set((appRec.allowedComponentIds as unknown[]).map(String))
    : null;
  const allowedAttachmentIds = Array.isArray(appRec.allowedAttachmentIds)
    ? new Set((appRec.allowedAttachmentIds as unknown[]).map(String))
    : null;

  if (eq.trainingProject && typeof eq.trainingProject === 'object') {
    const tp = eq.trainingProject as Record<string, unknown>;
    if (!pubSections.components) {
      tp.components = {};
      tp.annotations = [];
    } else {
      if (tp.components && typeof tp.components === 'object') {
        const nextComponents: Record<string, unknown> = {};
        for (const [compKey, compVal] of Object.entries(tp.components as Record<string, unknown>)) {
          if (!compVal || typeof compVal !== 'object') continue;
          const compObj = { ...(compVal as Record<string, unknown>) };
          const compId = String(compObj.componentId || compKey);
          if (
            allowedComponentIds &&
            !allowedComponentIds.has(compKey) &&
            !allowedComponentIds.has(compId)
          ) {
            continue;
          }
          if (!pubSections.inspectionProcedures) {
            compObj.inspectionProcedures = '';
          }
          if (allowedAttachmentIds && Array.isArray(compObj.attachments)) {
            compObj.attachments = (compObj.attachments as Record<string, unknown>[]).filter((att) =>
              allowedAttachmentIds.has(String(att.id || ''))
            );
          }
          nextComponents[compKey] = compObj;
        }
        tp.components = nextComponents;
      }
      if (Array.isArray(tp.annotations) && allowedAttachmentIds) {
        tp.annotations = (tp.annotations as Record<string, unknown>[]).map((ann) => {
          if (!Array.isArray(ann.attachments)) return ann;
          return {
            ...ann,
            attachments: (ann.attachments as Record<string, unknown>[]).filter((att) =>
              allowedAttachmentIds.has(String(att.id || ''))
            ),
          };
        });
      }
    }

    if (!pubSections.trainingContents) {
      tp.guidedTrainings = [];
      tp.faultSimulations = [];
      tp.assessments = [];
    }
  }

  return eq;
}

function contentMatchesPublicationSections(
  content: Record<string, unknown>,
  pubSections: Record<PublicationFieldKey, boolean>
): boolean {
  const catId = String(content.categoryId || '').toLowerCase();
  const catName = String(content.categoryName || '').toLowerCase();
  const title = String(content.title || '').toLowerCase();

  const isDiagram =
    catId === 'cat-diagramas' ||
    /diagrama|esquema|blueprint|schematic/.test(catName) ||
    /diagrama|esquema|schematic/.test(title);
  if (isDiagram) return pubSections.diagrams;

  const isManual =
    catId === 'cat-manuais' ||
    /manual|cat[aá]logo|catalogo/.test(catName);
  if (isManual) return pubSections.manuals;

  const isInspection =
    catId === 'cat-inspecao' ||
    /inspe[cç][aã]o|checklist|preventiva/.test(catName);
  if (isInspection) return pubSections.inspectionProcedures;

  const isVideoOnly =
    catId === 'cat-videos' ||
    (Boolean(content.videoUrl) &&
      !String(content.url || '').trim() &&
      (!Array.isArray(content.attachments) || content.attachments.length === 0));
  if (isVideoOnly) return pubSections.videos;

  if (catId === 'cat-hidraulica' || /hidr[aá]ulic/.test(catName)) {
    return pubSections.hydraulicSystem || pubSections.trainingContents || pubSections.diagrams;
  }
  if (catId === 'cat-eletrica' || /el[eé]tric/.test(catName)) {
    return pubSections.electricalSystem || pubSections.trainingContents || pubSections.diagrams;
  }
  if (catId === 'cat-operacao' || catId === 'cat-manutencao' || catId === 'cat-treinamentos') {
    return pubSections.trainingContents || pubSections.manuals || pubSections.inspectionProcedures;
  }

  return (
    pubSections.trainingContents ||
    pubSections.manuals ||
    pubSections.diagrams ||
    pubSections.videos ||
    pubSections.inspectionProcedures
  );
}

function buildIsolatedBundleFromDraft(
  appRec: Record<string, unknown>,
  store: StoreData
): {
  app: Record<string, unknown>;
  equipment: Record<string, unknown> | null;
  categories: Record<string, unknown>[];
  contents: Record<string, unknown>[];
  allowedFileNames: string[];
  errorStatus?: number;
  errorCode?: string;
  errorMessage?: string;
} {
  const appTargetId = String(appRec.targetId || '');
  const pubSections = normalizePublicationSections(appRec.publicationSections, appRec);
  const sectionOrder = normalizeSectionOrder(appRec.sectionOrder);

  let scopedEquipment: Record<string, unknown> | null = null;
  if (appRec.scopeType === 'equipment') {
    const targetLabelNorm = String(appRec.targetLabel || '').trim().toLowerCase();
    const rawEq =
      store.equipment.find((e) => String(e.id || '') === appTargetId) ||
      store.equipment.find(
        (e) =>
          `${String(e.manufacturer || '').trim()} ${String(e.model || '').trim()}`.toLowerCase() ===
          targetLabelNorm
      );
    if (!rawEq || rawEq.hidden === true) {
      return {
        app: sanitizeAppForClient(appRec),
        equipment: null,
        categories: [],
        contents: [],
        allowedFileNames: [],
        errorStatus: 404,
        errorCode: 'TARGET_NOT_FOUND',
        errorMessage: 'Equipamento vinculado não está mais disponível.',
      };
    }
    scopedEquipment = filterIsolatedEquipment(rawEq, appRec);
  }

  const selectedContentIds = Array.isArray(appRec.selectedContentIds)
    ? new Set((appRec.selectedContentIds as unknown[]).map(String))
    : appRec.publicationSections
    ? new Set<string>()
    : null;
  const allowedAttachmentIds = Array.isArray(appRec.allowedAttachmentIds)
    ? new Set((appRec.allowedAttachmentIds as unknown[]).map(String))
    : null;

  const filteredContents = store.contents
    .filter((c) => c.hidden !== true)
    .filter((c) => {
      if (selectedContentIds !== null) {
        return selectedContentIds.has(String(c.id || ''));
      }
      if (appRec.scopeType === 'equipment' && scopedEquipment) {
        const eqModel = String(scopedEquipment.model || '').trim().toLowerCase();
        return (
          String(c.equipmentModel || '').trim().toLowerCase() === eqModel ||
          String(c.categoryName || '').trim().toLowerCase() ===
            String(scopedEquipment.category || '').trim().toLowerCase()
        );
      }
      if (appRec.scopeType === 'category') {
        return String(c.categoryId || '') === appTargetId;
      }
      if (appRec.scopeType === 'content') {
        return String(c.id || '') === appTargetId;
      }
      return false;
    })
    .filter((c) => contentMatchesPublicationSections(c, pubSections))
    .map((rawContent) => {
      const c = { ...rawContent };
      if (!pubSections.videos) {
        c.videoUrl = '';
      }
      if (!pubSections.externalLinks) {
        c.url = '';
      }
      if (allowedAttachmentIds && Array.isArray(c.attachments)) {
        c.attachments = (c.attachments as Record<string, unknown>[]).filter((att) =>
          allowedAttachmentIds.has(String(att.id || ''))
        );
      }
      return c;
    });

  const filteredCategories = store.categories.filter((cat) => {
    if (cat.hidden === true) return false;
    if (appRec.scopeType === 'category') return String(cat.id || '') === appTargetId;
    if (scopedEquipment) {
      return (
        String(cat.name || '').trim().toLowerCase() ===
          String(scopedEquipment.category || '').trim().toLowerCase() ||
        filteredContents.some((c) => String(c.categoryId || '') === String(cat.id || ''))
      );
    }
    return filteredContents.some((c) => String(c.categoryId || '') === String(cat.id || ''));
  });

  const resolvedModel3DLibraryConfig = sanitizeModel3DLibraryConfig(
    appRec.model3DLibraryConfig,
    appTargetId,
    `Biblioteca 3D · ${String(appRec.shortName || appRec.appName || appTargetId || 'Equipamento')}`
  );

  const baseSanitized = sanitizeAppForClient({
    ...appRec,
    publicationCode:
      appRec.publicationCode ||
      buildPublicationCode(String(appRec.targetLabel || ''), appTargetId, store.apps),
    publicationSections: pubSections,
    sectionOrder,
    enabledSections: deriveEnabledSectionsFromPublication(pubSections),
    externalLinks: pubSections.externalLinks
      ? Array.isArray(appRec.externalLinks)
        ? appRec.externalLinks
        : []
      : [],
    model3DLibraryConfig: resolvedModel3DLibraryConfig,
    bannerImageUrl: pubSections.mainImage ? appRec.bannerImageUrl : '',
  });

  const allowedFiles = new Set<string>();
  collectAssetFilesFromValue(scopedEquipment, allowedFiles);
  collectAssetFilesFromValue(filteredContents, allowedFiles);
  collectAssetFilesFromValue(baseSanitized, allowedFiles);

  return {
    app: baseSanitized,
    equipment: scopedEquipment,
    categories: filteredCategories,
    contents: filteredContents,
    allowedFileNames: Array.from(allowedFiles),
  };
}

function buildPublishedSnapshot(
  appRec: Record<string, unknown>,
  store: StoreData,
  actorName: string,
  nextVersion: number,
  now: string
): Record<string, unknown> {
  const built = buildIsolatedBundleFromDraft(appRec, store);
  const pubSections = normalizePublicationSections(appRec.publicationSections, appRec);
  const sectionOrder = normalizeSectionOrder(appRec.sectionOrder);
  const eqData = (appRec.selectedEquipmentData && typeof appRec.selectedEquipmentData === 'object'
    ? appRec.selectedEquipmentData
    : {}) as Record<string, unknown>;

  return {
    version: nextVersion,
    publishedAt: now,
    publishedBy: actorName,
    appName: built.app.appName,
    shortName: built.app.shortName,
    subtitle: built.app.subtitle,
    description: built.app.description,
    accentColor: built.app.accentColor,
    themeColor: built.app.themeColor,
    iconUrl: built.app.iconUrl,
    bannerImageUrl: built.app.bannerImageUrl,
    publicationSections: pubSections,
    sectionOrder,
    selectedEquipmentData: eqData,
    selectedContentIds: Array.isArray(appRec.selectedContentIds) ? appRec.selectedContentIds : [],
    allowedComponentIds: Array.isArray(appRec.allowedComponentIds) ? appRec.allowedComponentIds : [],
    allowedAttachmentIds: Array.isArray(appRec.allowedAttachmentIds) ? appRec.allowedAttachmentIds : [],
    selectedGalleryIds: Array.isArray(appRec.selectedGalleryIds) ? appRec.selectedGalleryIds : [],
    externalLinks: built.app.externalLinks || [],
    model3DLibraryConfig: built.app.model3DLibraryConfig,
    enabledSections: built.app.enabledSections || [],
    equipment: built.equipment,
    categories: built.categories,
    contents: built.contents,
    allowedFileNames: built.allowedFileNames,
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '50mb' }));

  const authLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 35,
    message: 'Muitas tentativas de autenticação em sequência. Aguarde alguns minutos.',
  });

  const aiEndpointLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 20,
    message: 'Limite de solicitações de IA excedido neste minuto. Aguarde antes de enviar novo comando.',
  });

  const uploadLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Muitos envios simultâneos de arquivos 3D. Aguarde um instante.',
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'lion-mining-training', timestamp: new Date().toISOString() });
  });

  // ============================================================================
  // AUTHENTICATION & USER MANAGEMENT ROUTES (100% Passwordless)
  // ============================================================================
  app.get('/api/auth/status', (_req, res) => {
    const authStore = loadAuthStore();
    const adminPresent = hasAnyAdmin(authStore);
    const firebaseCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    res.json({
      hasAdmin: adminPresent,
      passwordlessOnly: true,
      firebaseConfigured: fs.existsSync(firebaseCfgPath),
    });
  });

  app.post('/api/auth/firebase', authLimiter.middleware, async (req, res) => {
    try {
      const body = stripDangerousKeys(req.body || {}) as { idToken?: string };
      const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
      if (!idToken) {
        res.status(400).json({ ok: false, error: 'Token Firebase ausente.' });
        return;
      }
      const claims = await verifyFirebaseIdToken(idToken);
      const authStore = loadAuthStore();
      const idx = authStore.users.findIndex(
        (u) => u.email.toLowerCase() === claims.email || (u.googleSub && u.googleSub === claims.uid)
      );
      const isDesignatedAdmin = isInitialAdminEmail(claims.email);
      const now = new Date().toISOString();

      let userRecord: ServerUserRecord;
      if (idx >= 0) {
        const existing = authStore.users[idx];
        if (!existing.active) {
          res.status(403).json({ ok: false, error: 'Conta desativada pelo administrador.' });
          return;
        }
        userRecord = {
          ...existing,
          name: existing.name || claims.name,
          googleSub: claims.uid,
          role: isDesignatedAdmin || existing.role === 'admin' ? 'admin' : existing.role,
          authProvider: 'google',
          lastLoginAt: now,
          updatedAt: now,
        };
        authStore.users[idx] = userRecord;
      } else {
        userRecord = {
          id: `usr-${crypto.randomBytes(6).toString('hex')}`,
          name: claims.name,
          email: claims.email,
          role: isDesignatedAdmin ? 'admin' : 'user',
          active: true,
          authProvider: 'google',
          googleSub: claims.uid,
          allowedAppIds: [],
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        };
        authStore.users.unshift(userRecord);
      }
      saveAuthStore(authStore);
      const token = signSessionToken(userRecord);
      setSessionCookie(req, res, token);
      res.json({ ok: true, user: sanitizeUserForClient(userRecord), token });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Falha na validação Google/Firebase.',
      });
    }
  });

  app.get('/api/auth/session', (req, res) => {
    const user = resolveRequestUser(req);
    res.setHeader('Cache-Control', 'no-store');
    if (!user) {
      res.json({ ok: true, authenticated: false, user: null });
      return;
    }
    res.json({ ok: true, authenticated: true, user: sanitizeUserForClient(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ ok: true, user: sanitizeUserForClient(req.authUser!) });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Admin-only User & Permissions Management
  app.get('/api/users', requireAdminOnly, (_req, res) => {
    const authStore = loadAuthStore();
    res.json({ users: authStore.users.map(sanitizeUserForClient) });
  });

  app.post('/api/users', requireAdminOnly, (req, res) => {
    try {
      const body = stripDangerousKeys(req.body || {}) as {
        name?: string;
        email?: string;
        username?: string;
        role?: string;
        instructorPermissions?: unknown;
        allowedAppIds?: unknown;
      };
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 140) : '';
      const role: CanonicalRole = normalizeCanonicalRole(body.role);
      if (!name || !email || !email.includes('@')) {
        res.status(400).json({ error: 'Informe nome e e-mail válido.' });
        return;
      }

      const authStore = loadAuthStore();
      if (authStore.users.some((u) => u.email.toLowerCase() === email)) {
        res.status(409).json({ error: 'Já existe usuário cadastrado com este e-mail.' });
        return;
      }

      const now = new Date().toISOString();
      const created: ServerUserRecord = {
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        name,
        email,
        username: typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 60) : undefined,
        role,
        active: true,
        authProvider: 'google',
        instructorPermissions:
          role === 'instructor' ? sanitizeInstructorPermissions(body.instructorPermissions) : undefined,
        allowedAppIds: Array.isArray(body.allowedAppIds)
          ? body.allowedAppIds.filter((id): id is string => typeof id === 'string').slice(0, 100)
          : [],
        createdAt: now,
        updatedAt: now,
      };
      authStore.users.push(created);
      saveAuthStore(authStore);
      res.status(201).json({ ok: true, user: sanitizeUserForClient(created) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao criar usuário.' });
    }
  });

  app.put('/api/users/:id', requireAdminOnly, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const authStore = loadAuthStore();
      const idx = authStore.users.findIndex((u) => u.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }
      const existing = authStore.users[idx];
      const body = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      const nextRole: CanonicalRole =
        typeof body.role === 'string' ? normalizeCanonicalRole(body.role) : existing.role;
      const nextActive = typeof body.active === 'boolean' ? body.active : existing.active;

      if (existing.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
        const otherActiveAdmins = authStore.users.filter(
          (u) => u.id !== existing.id && u.role === 'admin' && u.active
        );
        if (otherActiveAdmins.length === 0) {
          res.status(400).json({ error: 'Não é permitido remover ou desativar o último administrador ativo.' });
          return;
        }
      }

      const updated: ServerUserRecord = {
        ...existing,
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : existing.name,
        role: nextRole,
        active: nextActive,
        authProvider: 'google',
        instructorPermissions:
          nextRole === 'instructor'
            ? body.instructorPermissions !== undefined
              ? sanitizeInstructorPermissions(body.instructorPermissions)
              : existing.instructorPermissions || defaultInstructorPermissions()
            : undefined,
        allowedAppIds: Array.isArray(body.allowedAppIds)
          ? body.allowedAppIds.filter((x): x is string => typeof x === 'string').slice(0, 100)
          : existing.allowedAppIds,
        updatedAt: new Date().toISOString(),
      };
      authStore.users[idx] = updated;
      saveAuthStore(authStore);
      res.json({ ok: true, user: sanitizeUserForClient(updated) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar usuário.' });
    }
  });

  app.delete('/api/users/:id', requireAdminOnly, (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '').trim();
    const authStore = loadAuthStore();
    const target = authStore.users.find((u) => u.id === id);
    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    if (req.authUser?.id === id) {
      res.status(400).json({ error: 'Você não pode excluir sua própria conta ativa.' });
      return;
    }
    if (target.role === 'admin') {
      const otherAdmins = authStore.users.filter((u) => u.id !== id && u.role === 'admin' && u.active);
      if (otherAdmins.length === 0) {
        res.status(400).json({ error: 'Não é permitido excluir o último administrador ativo.' });
        return;
      }
    }
    authStore.users = authStore.users.filter((u) => u.id !== id);
    saveAuthStore(authStore);
    res.json({ ok: true, deletedId: id });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      textModel: 'gemini-4-hydrogen',
      imageModel: 'gemini-3.1-flash-lite-image',
    });
  });

  app.post(
    '/api/assets3d/upload',
    requireCentralAccess,
    uploadLimiter.middleware,
    express.raw({ type: '*/*', limit: '26mb' }),
    (req, res) => {
      try {
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          res.status(400).json({ error: 'Arquivo binário vazio ou ausente.' });
          return;
        }
        if (body.length > 25 * 1024 * 1024) {
          res.status(413).json({ error: 'Arquivo excede o limite de 25 MB.' });
          return;
        }
        const cleanedId = String(req.header('x-asset-id') || '')
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 64);
        const rawAssetId = cleanedId || `asset-${Date.now()}`;
        const rawFileNameParam = req.header('x-file-name') || (typeof req.query.filename === 'string' ? req.query.filename : '') || 'modelo.glb';
        let rawFileName = rawFileNameParam;
        try {
          rawFileName = decodeURIComponent(rawFileNameParam);
        } catch {
          rawFileName = rawFileNameParam;
        }
        const safeBase = sanitizeAssetFilename(rawFileName);
        const ext = path.extname(safeBase).toLowerCase();
        if (!ALLOWED_3D_ASSET_EXTS.has(ext)) {
          res.status(400).json({ error: `Extensão de arquivo não permitida (${ext || 'desconhecida'}).` });
          return;
        }

        const assetsDir = getAssets3DDir();
        if (!fs.existsSync(assetsDir)) {
          fs.mkdirSync(assetsDir, { recursive: true });
        }
        const storedName = `${rawAssetId}_${safeBase}`;
        const resolved = path.resolve(assetsDir, storedName);
        if (!resolved.startsWith(assetsDir + path.sep)) {
          res.status(403).json({ error: 'Acesso negado ao caminho de destino.' });
          return;
        }

        fs.writeFileSync(resolved, body);
        res.json({
          ok: true,
          fileName: storedName,
          fileSize: body.length,
          fileServerUrl: `/api/assets3d/${encodeURIComponent(storedName)}`,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Erro ao salvar arquivo 3D no servidor.',
        });
      }
    }
  );

  // Strictly gated 3D/PDF asset access: requires either Central admin/instructor session OR valid non-revoked App Scope Token
  app.get('/api/assets3d/:filename', (req, res) => {
    try {
      const assetsDir = getAssets3DDir();
      const safeName = sanitizeAssetFilename(String(req.params.filename || ''));
      const resolved = path.resolve(assetsDir, safeName);
      if (!resolved.startsWith(assetsDir + path.sep)) {
        res.status(403).json({ error: 'Caminho inválido.' });
        return;
      }

      const store = ensureStore();
      const appTokenRaw =
        (typeof req.query.appToken === 'string' ? req.query.appToken.trim() : '') ||
        String(req.header('x-app-scope-token') || '').trim();

      let authorized = false;

      if (appTokenRaw) {
        const scopePayload = verifyAppScopeToken(appTokenRaw);
        if (!scopePayload) {
          res.status(403).json({ error: 'Token de aplicativo inválido ou expirado.' });
          return;
        }
        const appRec = store.apps.find((a) => String(a.id || '') === scopePayload.appId);
        if (!appRec || !isAppLive(appRec)) {
          res.status(403).json({ error: 'Acesso revogado: aplicativo despublicado, em rascunho ou expirado.' });
          return;
        }
        const liveSnapshot =
          appRec.publishedSnapshot && typeof appRec.publishedSnapshot === 'object'
            ? (appRec.publishedSnapshot as Record<string, unknown>)
            : null;
        const liveAllowedFiles = Array.isArray(liveSnapshot?.allowedFileNames)
          ? (liveSnapshot.allowedFileNames as unknown[]).map(String)
          : null;
        if (
          !scopePayload.allowedFiles.includes(safeName) ||
          (liveAllowedFiles && !liveAllowedFiles.includes(safeName))
        ) {
          res.status(403).json({ error: 'Arquivo não autorizado ou despublicado neste aplicativo individual.' });
          return;
        }
        authorized = true;
      } else {
        const user = resolveRequestUser(req);
        if (!user) {
          res.status(401).json({ error: 'Autenticação necessária para acessar arquivos 3D e documentos.' });
          return;
        }
        if (user.role === 'admin') {
          authorized = true;
        } else if (user.role === 'instructor') {
          const perms = getInstructorScope(user);
          if (perms.allEquipmentAccess) {
            authorized = true;
          } else {
            const allowedEq = store.equipment.filter((e) => perms.allowedEquipmentIds.includes(String(e.id || '')));
            const allowedSet = new Set<string>();
            collectAssetFilesFromValue(allowedEq, allowedSet);
            collectAssetFilesFromValue(store.models3d, allowedSet);
            authorized = allowedSet.has(safeName);
          }
        } else {
          res.status(403).json({ error: 'Acesso direto negado: utilize o link exclusivo do aplicativo autorizado.' });
          return;
        }
      }

      if (!authorized) {
        res.status(403).json({ error: 'Acesso negado ao arquivo.' });
        return;
      }

      if (!fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Arquivo 3D não encontrado no servidor.' });
        return;
      }
      const ext = path.extname(safeName).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.glb': 'model/gltf-binary',
        '.gltf': 'model/gltf+json',
        '.stl': 'application/octet-stream',
        '.obj': 'text/plain; charset=utf-8',
        '.pdf': 'application/pdf',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
      };
      res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(resolved);
    } catch {
      res.status(500).json({ error: 'Erro ao servir arquivo 3D.' });
    }
  });

  app.get('/api/pwa-manifest', (req, res) => {
    const rawSlug =
      typeof req.query.slug === 'string'
        ? req.query.slug
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 48)
        : '';

    const routePrefix = req.query.prefix === 'apps' ? 'apps' : 'equipment';

    if (rawSlug) {
      const store = ensureStore();
      const matched = store.apps.find((a) => String(a.slug || '').toLowerCase() === rawSlug);
      if (matched && (matched.published !== true || isAppExpired(matched))) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.json({
          id: `/${routePrefix}/${encodeURIComponent(rawSlug)}`,
          name: 'Aplicativo Indisponível',
          short_name: 'Indisponível',
          description: 'Aplicativo em rascunho, despublicado ou expirado.',
          theme_color: '#101B2D',
          background_color: '#101B2D',
          display: 'standalone',
          start_url: `/${routePrefix}/${encodeURIComponent(rawSlug)}`,
          scope: '/',
          icons: [
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          ],
        });
        return;
      }
      if (matched) {
        const startUrl = `/${routePrefix}/${encodeURIComponent(rawSlug)}`;
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.json({
          id: startUrl,
          name: String(matched.appName || 'Lion App'),
          short_name: String(matched.shortName || 'Lion App'),
          description: String(matched.description || 'Aplicativo técnico dedicado.'),
          theme_color: /^#[0-9a-fA-F]{6}$/.test(String(matched.themeColor || ''))
            ? String(matched.themeColor)
            : '#101B2D',
          background_color: '#101B2D',
          display: 'standalone',
          start_url: startUrl,
          scope: '/',
          icons: [
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        });
        return;
      }
    }

    const appName =
      typeof req.query.name === 'string' && req.query.name.trim()
        ? req.query.name.trim().slice(0, 80)
        : 'LION MINING TRAINING';
    const shortName =
      typeof req.query.shortName === 'string' && req.query.shortName.trim()
        ? req.query.shortName.trim().slice(0, 12)
        : 'Lion Mining';
    const description =
      typeof req.query.description === 'string' && req.query.description.trim()
        ? req.query.description.trim().slice(0, 220)
        : 'Plataforma privada de treinamento técnico para equipamentos de mineração.';
    const themeColor =
      typeof req.query.themeColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.query.themeColor)
        ? req.query.themeColor
        : '#101B2D';
    const startUrl = rawSlug ? `/${routePrefix}/${encodeURIComponent(rawSlug)}` : '/';

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.json({
      id: startUrl,
      name: appName,
      short_name: shortName,
      description,
      theme_color: themeColor,
      background_color: '#101B2D',
      display: 'standalone',
      start_url: startUrl,
      scope: '/',
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });

  // ============================================================================
  // VISITOR CATALOG: Published Admin-Created Apps ONLY (Zero Central Data)
  // ============================================================================
  app.get('/api/public/apps', async (req, res) => {
    try {
      let store = ensureStore();
      if (store.apps.length === 0 && githubStorageService.isConfigured()) {
        try {
          const remote = await githubStorageService.pullStore();
          if (remote) {
            const deletedEntries = mergeDeletedEntries(remote.deletedEntries, remote.deletedIds);
            store = {
              ...store,
              contents: remote.contents,
              equipment: remote.equipment,
              categories: remote.categories,
              apps: remote.apps,
              appAccessLogs: remote.appAccessLogs,
              appCustomization: remote.appCustomization || store.appCustomization,
              deletedEntries,
              deletedIds: deletedEntries.map((d) => d.id),
              lastSyncedAt: remote.lastSyncedAt || new Date().toISOString(),
            };
            writeStore(store);
          }
        } catch {
          // Keep local store cleanly if GitHub is unreachable
        }
      }
      const visibleApps = store.apps
        .filter((appRec) => isAppLive(appRec))
        .map(sanitizePublicAppSummary);

      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, apps: visibleApps });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao listar aplicativos publicados.',
      });
    }
  });

  // ============================================================================
  // ISOLATED INDIVIDUAL APP BUNDLE (Direct Open Access Per Equipment, Zero Login)
  // ============================================================================
  const handlePublicEquipmentBundle = (req: express.Request, res: express.Response) => {
    try {
      const key = String(req.params.slugOrId || '').trim().toLowerCase();
      const store = ensureStore();
      const appRec = store.apps.find(
        (a) =>
          String(a.id || '').toLowerCase() === key ||
          String(a.slug || '').toLowerCase() === key
      );

      if (!appRec) {
        res.status(404).json({ ok: false, code: 'APP_NOT_FOUND', error: 'Aplicativo individual não encontrado.' });
        return;
      }

      const requestUser = resolveRequestUser(req);
      const isCentralPreview =
        req.query.preview === '1' && Boolean(requestUser && requestUser.role === 'admin');

      const pubStatus = typeof appRec.publicationStatus === 'string' ? appRec.publicationStatus : undefined;
      if (!isCentralPreview && (appRec.published !== true || (pubStatus && pubStatus !== 'published'))) {
        res.status(403).json({
          ok: false,
          code: pubStatus === 'draft' ? 'APP_DRAFT' : 'APP_REVOKED',
          error:
            pubStatus === 'draft'
              ? 'Este aplicativo está em rascunho e ainda não foi publicado pelo administrador.'
              : 'Acesso revogado: este aplicativo foi despublicado pelo administrador.',
        });
        return;
      }

      if (isAppExpired(appRec) && !isCentralPreview) {
        res.status(403).json({
          ok: false,
          code: 'APP_EXPIRED',
          error: 'O link/QR Code de acesso deste aplicativo expirou.',
        });
        return;
      }

      // Reject manual URL parameter tampering attempting to load another equipment/target/category
      const appTargetId = String(appRec.targetId || '');
      const tamperEq =
        (typeof req.query.equipmentId === 'string' && req.query.equipmentId.trim()) ||
        (typeof req.query.equipment === 'string' && req.query.equipment.trim()) ||
        (typeof req.query.targetId === 'string' && req.query.targetId.trim()) ||
        '';
      if (tamperEq && tamperEq !== appTargetId) {
        res.status(403).json({
          ok: false,
          code: 'SCOPE_VIOLATION',
          error: 'Violação de isolamento: este aplicativo não autoriza o acesso a outros equipamentos.',
        });
        return;
      }
      const tamperCategory = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
      if (tamperCategory && (appRec.scopeType !== 'category' || tamperCategory !== appTargetId)) {
        res.status(403).json({
          ok: false,
          code: 'SCOPE_VIOLATION',
          error: 'Violação de isolamento: categoria fora do escopo autorizado.',
        });
        return;
      }

      const tamperContentId = typeof req.query.contentId === 'string' ? req.query.contentId.trim() : '';

      // Serve strictly from frozen publishedSnapshot for live client requests (guarantees Draft changes do NOT leak until Admin updates publication!)
      const snapshot =
        !isCentralPreview && appRec.publishedSnapshot && typeof appRec.publishedSnapshot === 'object'
          ? (appRec.publishedSnapshot as Record<string, unknown>)
          : null;

      if (snapshot) {
        const snapContents = Array.isArray(snapshot.contents)
          ? (snapshot.contents as Record<string, unknown>[])
          : [];
        if (tamperContentId && !snapContents.some((c) => String(c.id || '') === tamperContentId)) {
          res.status(403).json({
            ok: false,
            code: 'SCOPE_VIOLATION',
            error: 'Violação de isolamento: conteúdo solicitado não pertence a este aplicativo publicado.',
          });
          return;
        }

        const snapEquipment =
          snapshot.equipment && typeof snapshot.equipment === 'object'
            ? (snapshot.equipment as Record<string, unknown>)
            : null;
        const snapCategories = Array.isArray(snapshot.categories)
          ? (snapshot.categories as Record<string, unknown>[])
          : [];
        const snapAllowedFiles = Array.isArray(snapshot.allowedFileNames)
          ? (snapshot.allowedFileNames as unknown[]).map(String)
          : [];

        const liveApp = sanitizeAppForClient({
          ...appRec,
          appName: snapshot.appName ?? appRec.appName,
          shortName: snapshot.shortName ?? appRec.shortName,
          subtitle: snapshot.subtitle ?? appRec.subtitle,
          description: snapshot.description ?? appRec.description,
          accentColor: snapshot.accentColor ?? appRec.accentColor,
          themeColor: snapshot.themeColor ?? appRec.themeColor,
          iconUrl: snapshot.iconUrl ?? appRec.iconUrl,
          bannerImageUrl: snapshot.bannerImageUrl ?? appRec.bannerImageUrl,
          publicationSections: snapshot.publicationSections ?? appRec.publicationSections,
          sectionOrder: snapshot.sectionOrder ?? appRec.sectionOrder,
          selectedEquipmentData: snapshot.selectedEquipmentData ?? appRec.selectedEquipmentData,
          selectedContentIds: snapshot.selectedContentIds ?? appRec.selectedContentIds,
          allowedComponentIds: snapshot.allowedComponentIds ?? appRec.allowedComponentIds,
          allowedAttachmentIds: snapshot.allowedAttachmentIds ?? appRec.allowedAttachmentIds,
          selectedGalleryIds: snapshot.selectedGalleryIds ?? appRec.selectedGalleryIds,
          externalLinks: snapshot.externalLinks ?? appRec.externalLinks,
          model3DLibraryConfig: sanitizeModel3DLibraryConfig(
            snapshot.model3DLibraryConfig ?? appRec.model3DLibraryConfig,
            appTargetId
          ),
          enabledSections: snapshot.enabledSections ?? appRec.enabledSections,
          publishedVersion: snapshot.version ?? appRec.publishedVersion,
          publishedAt: snapshot.publishedAt ?? appRec.publishedAt,
          publishedSnapshot: undefined,
        });

        const appScopeToken = signAppScopeToken({
          appId: String(appRec.id),
          publicationCode: String(liveApp.publicationCode || ''),
          scopeType: String(appRec.scopeType || 'equipment'),
          targetId: appTargetId,
          allowedFiles: snapAllowedFiles,
        });

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          app: liveApp,
          equipment: snapEquipment,
          categories: snapCategories,
          contents: snapContents,
          appScopeToken,
          serverTime: new Date().toISOString(),
        });
        return;
      }

      // Dynamic evaluation for Admin Preview OR legacy pre-snapshot published records
      const built = buildIsolatedBundleFromDraft(appRec, store);
      if (built.errorStatus) {
        res.status(built.errorStatus).json({
          ok: false,
          code: built.errorCode || 'TARGET_NOT_FOUND',
          error: built.errorMessage || 'Equipamento vinculado não disponível.',
        });
        return;
      }

      if (tamperContentId && !built.contents.some((c) => String(c.id || '') === tamperContentId)) {
        res.status(403).json({
          ok: false,
          code: 'SCOPE_VIOLATION',
          error: 'Violação de isolamento: conteúdo solicitado não pertence a este aplicativo.',
        });
        return;
      }

      const appScopeToken = signAppScopeToken({
        appId: String(appRec.id),
        publicationCode: String(built.app.publicationCode || ''),
        scopeType: String(appRec.scopeType || 'equipment'),
        targetId: appTargetId,
        allowedFiles: built.allowedFileNames,
      });

      const responseApp = { ...built.app };
      delete responseApp.publishedSnapshot;

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        app: responseApp,
        equipment: built.equipment,
        categories: built.categories,
        contents: built.contents,
        appScopeToken,
        isPreview: isCentralPreview,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao montar pacote isolado do aplicativo.',
      });
    }
  };

  app.get('/api/public/apps/:slugOrId/bundle', handlePublicEquipmentBundle);
  app.get('/api/public/equipment/:slugOrId', handlePublicEquipmentBundle);

  type GitHubLibraryStatusCode =
    | 'connected'
    | 'not_configured'
    | 'auth_error'
    | 'read_error'
    | 'connection_error';

  const classifyGitHubLibraryError = (err: unknown): {
    status: GitHubLibraryStatusCode;
    code: string;
    message: string;
  } => {
    const ghErr = err instanceof GitHubStorageError ? err : null;
    const msg = err instanceof Error ? err.message : String(err || 'Erro ao consultar GitHub.');
    if (
      ghErr?.code === 'GITHUB_UNAUTHORIZED' ||
      ghErr?.code === 'GITHUB_FORBIDDEN' ||
      ghErr?.code === 'MISSING_GITHUB_TOKEN' ||
      ghErr?.status === 401 ||
      ghErr?.status === 403
    ) {
      return { status: 'auth_error', code: ghErr?.code || 'GITHUB_AUTH_ERROR', message: msg };
    }
    if (
      ghErr?.code === 'INVALID_REMOTE_JSON' ||
      ghErr?.code === 'GITHUB_NOT_A_FILE' ||
      ghErr?.code === 'GITHUB_NOT_FOUND' ||
      ghErr?.code === 'GITHUB_UNPROCESSABLE'
    ) {
      return { status: 'read_error', code: ghErr?.code || 'GITHUB_READ_ERROR', message: msg };
    }
    return {
      status: 'connection_error',
      code: ghErr?.code || 'GITHUB_CONNECTION_ERROR',
      message: msg,
    };
  };

  const mergeRemoteStoreIntoLocal = (
    local: StoreData,
    remote: StoreSnapshotPayload
  ): StoreData => {
    const deletedEntries = mergeDeletedEntries(
      local.deletedEntries,
      remote.deletedIds || [],
      remote.deletedEntries || []
    );
    const delMap = new Map<string, number>();
    for (const d of deletedEntries) {
      delMap.set(d.id, Date.parse(d.deletedAt || '') || Date.now());
    }
    const mergeByTimestamp = (
      localArr: Record<string, unknown>[],
      remoteArr: Record<string, unknown>[]
    ): Record<string, unknown>[] => {
      const byId = new Map<string, Record<string, unknown>>();
      for (const item of [...localArr, ...remoteArr]) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.id || '').trim();
        if (!id) continue;
        const itemTs = Date.parse(String(item.updatedAt || item.createdAt || '')) || 0;
        const delTs = delMap.get(id);
        if (delTs !== undefined && (itemTs === 0 || delTs >= itemTs)) continue;
        const prev = byId.get(id);
        if (!prev) {
          byId.set(id, item);
        } else {
          const prevTs = Date.parse(String(prev.updatedAt || prev.createdAt || '')) || 0;
          if (itemTs >= prevTs) {
            byId.set(id, item);
          }
        }
      }
      return Array.from(byId.values());
    };

    const localCustomTs = Date.parse(String(local.appCustomization?.updatedAt || '')) || 0;
    const remoteCustomTs = Date.parse(String(remote.appCustomization?.updatedAt || '')) || 0;

    return {
      contents: mergeByTimestamp(local.contents, remote.contents || []),
      equipment: mergeByTimestamp(local.equipment, remote.equipment || []),
      categories: mergeByTimestamp(local.categories, remote.categories || []),
      models3d: mergeByTimestamp(local.models3d || [], remote.models3d || []),
      apps: mergeByTimestamp(local.apps, remote.apps || []).map(sanitizeAppForClient),
      appAccessLogs:
        (remote.appAccessLogs || []).length > local.appAccessLogs.length
          ? remote.appAccessLogs
          : local.appAccessLogs,
      auditLogs: local.auditLogs,
      appCustomization:
        remoteCustomTs >= localCustomTs
          ? remote.appCustomization || local.appCustomization
          : local.appCustomization || remote.appCustomization,
      deletedEntries,
      deletedIds: deletedEntries.map((d) => d.id),
      lastSyncedAt: remote.lastSyncedAt || new Date().toISOString(),
    };
  };

  const loadCentralLibrary = async (options: { pullFromGitHub?: boolean } = {}) => {
    let store = ensureStore();
    const ghStatusInfo = githubStorageService.getStatus();
    const configured = ghStatusInfo.configured;
    let source: 'GitHub' | 'Cache Local' = 'Cache Local';
    let githubStatus: GitHubLibraryStatusCode = configured ? 'connected' : 'not_configured';
    let githubError: string | undefined;
    let githubErrorCode: string | undefined;

    if (configured && options.pullFromGitHub !== false) {
      try {
        const timeoutMs = 4500;
        const remote = await Promise.race<StoreSnapshotPayload | null>([
          githubStorageService.pullStore(),
          new Promise<never>((_resolve, reject) =>
            setTimeout(
              () =>
                reject(
                  new GitHubStorageError(
                    'Tempo limite ao consultar repositório central GitHub.',
                    { status: 504, code: 'GITHUB_TIMEOUT', retryable: true }
                  )
                ),
              timeoutMs
            )
          ),
        ]);

        if (remote) {
          store = mergeRemoteStoreIntoLocal(store, remote);
          writeStore(store);
          source = 'GitHub';
          githubStatus = 'connected';
        } else {
          githubStatus = 'connected';
        }
      } catch (err) {
        const classified = classifyGitHubLibraryError(err);
        githubStatus = classified.status;
        githubErrorCode = classified.code;
        githubError = classified.message;
      }
    }

    const latestStatus = githubStorageService.getStatus();
    return {
      store,
      source,
      github: {
        configured,
        status: githubStatus,
        owner: latestStatus.owner,
        repo: latestStatus.repo,
        branch: latestStatus.branch,
        commitSha: latestStatus.lastCommitSha,
        error: githubError,
        code: githubErrorCode,
      },
    };
  };

  const buildScopedLibraryResponse = (
    user: NonNullable<AuthenticatedRequest['authUser']>,
    loaded: Awaited<ReturnType<typeof loadCentralLibrary>>
  ) => {
    const { store, source, github } = loaded;
    if (user.role === 'instructor') {
      const perms = getInstructorScope(user);
      if (!perms.allEquipmentAccess) {
        const allowedEqSet = new Set(perms.allowedEquipmentIds);
        const scopedEq = store.equipment.filter((e) => allowedEqSet.has(String(e.id || '')));
        const scopedModels = new Set(scopedEq.map((e) => String(e.model || '').trim().toLowerCase()));
        const scopedCats = new Set(scopedEq.map((e) => String(e.category || '').trim().toLowerCase()));
        const scopedContents = store.contents.filter((c) => {
          const modelMatch = scopedModels.has(String(c.equipmentModel || '').trim().toLowerCase());
          const catMatch = scopedCats.has(String(c.categoryName || '').trim().toLowerCase());
          return modelMatch || catMatch;
        });
        const scopedApps = store.apps.filter(
          (a) =>
            String(a.ownerId || '') === user.id ||
            (a.scopeType === 'equipment' && allowedEqSet.has(String(a.targetId || '')))
        );
        return {
          ...store,
          equipment: scopedEq,
          contents: scopedContents,
          apps: scopedApps.map(sanitizeAppForClient),
          auditLogs: [],
          appAccessLogs: [],
          source,
          github: {
            configured: github.configured,
            status: github.status,
            commitSha: github.commitSha,
            error: github.error,
            code: github.code,
          },
          counts: computeLibraryCounts({
            equipment: scopedEq,
            contents: scopedContents,
            categories: store.categories,
          }),
        };
      }
    }

    return {
      ...store,
      apps: store.apps.map(sanitizeAppForClient),
      source,
      github,
      counts: computeLibraryCounts(store),
    };
  };

  // ============================================================================
  // CENTRAL PLATFORM DATA ROUTES (Admin & Authorized Instructors ONLY)
  // ============================================================================
  app.get('/api/library', requireCentralAccess, async (req: AuthenticatedRequest, res) => {
    const localOnly = req.query.localOnly === '1';
    const loaded = await loadCentralLibrary({ pullFromGitHub: !localOnly });
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildScopedLibraryResponse(req.authUser!, loaded));
  });

  app.post('/api/library/refresh', requireCentralAccess, async (req: AuthenticatedRequest, res) => {
    const loaded = await loadCentralLibrary({ pullFromGitHub: true });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      refreshedAt: new Date().toISOString(),
      ...buildScopedLibraryResponse(req.authUser!, loaded),
    });
  });

  // ============================================================================
  // INDEPENDENT 3D MODEL LIBRARY CRUD ROUTES (Central Admin)
  // ============================================================================
  const VALID_3D_FORMATS = new Set(['glb', 'gltf', 'obj', 'stl']);

  app.get('/api/models3d', requireCentralAccess, (_req, res) => {
    const store = ensureStore();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, models: store.models3d });
  });

  app.post('/api/models3d', requireCentralAccess, (req, res) => {
    try {
      const body = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      const fileName = typeof body.fileName === 'string' ? sanitizeAssetFilename(body.fileName) : '';
      const rawFmt = typeof body.format === 'string' ? body.format.toLowerCase().trim() : '';
      if (!name || !fileName || !VALID_3D_FORMATS.has(rawFmt)) {
        res.status(400).json({
          error: 'Informe nome, arquivo e formato válido (glb, gltf, obj ou stl).',
        });
        return;
      }

      const store = ensureStore();
      const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim().slice(0, 128) : undefined;
      const incomingEqId = typeof body.equipmentId === 'string' ? body.equipmentId.trim().slice(0, 100) : undefined;

      if (sha256) {
        const duplicate = store.models3d.find(
          (m) => String(m.sha256 || '') === sha256 && (!incomingEqId || String(m.equipmentId || '') === incomingEqId)
        );
        if (duplicate) {
          res.status(409).json({
            error: `Modelo 3D duplicado já existe na biblioteca ("${String(duplicate.name || fileName)}").`,
            existingModel: duplicate,
          });
          return;
        }
      }

      const now = new Date().toISOString();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim().slice(0, 100)
          : `m3d-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

      const record: Record<string, unknown> = {
        id,
        name,
        category: typeof body.category === 'string' ? body.category.trim().slice(0, 60) : 'general',
        equipmentId: incomingEqId,
        equipmentModel: typeof body.equipmentModel === 'string' ? body.equipmentModel.trim().slice(0, 120) : undefined,
        format: rawFmt,
        sizeBytes: typeof body.sizeBytes === 'number' && Number.isFinite(body.sizeBytes) ? body.sizeBytes : 0,
        fileName,
        fileServerUrl: typeof body.fileServerUrl === 'string' ? body.fileServerUrl.slice(0, 400) : undefined,
        thumbnailDataUrl:
          typeof body.thumbnailDataUrl === 'string' && body.thumbnailDataUrl.startsWith('data:image/')
            ? body.thumbnailDataUrl.slice(0, 400_000)
            : undefined,
        sha256,
        meshCount: typeof body.meshCount === 'number' ? body.meshCount : undefined,
        isSingleMesh: typeof body.isSingleMesh === 'boolean' ? body.isSingleMesh : undefined,
        version: typeof body.version === 'number' && body.version > 0 ? body.version : 1,
        offlineCached: Boolean(body.offlineCached),
        notes: typeof body.notes === 'string' ? body.notes.slice(0, 800) : undefined,
        createdAt: typeof body.createdAt === 'string' ? body.createdAt : now,
        updatedAt: now,
      };

      const existingIdx = store.models3d.findIndex((m) => String(m.id || '') === id);
      if (existingIdx >= 0) {
        store.models3d[existingIdx] = record;
      } else {
        store.models3d.unshift(record);
      }
      store.deletedEntries = store.deletedEntries.filter((d) => d.id !== id);
      store.deletedIds = store.deletedEntries.map((d) => d.id);
      writeStore(store);

      if (githubStorageService.isConfigured()) {
        githubStorageService
          .syncStore({ ...store, usersSummary: getSafeUsersSummaryForGitHub() }, 'Biblioteca 3D')
          .catch(() => {});
      }

      res.status(201).json({ ok: true, model: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao cadastrar modelo 3D.' });
    }
  });

  app.put('/api/models3d/:id', requireCentralAccess, (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const store = ensureStore();
      const idx = store.models3d.findIndex((m) => String(m.id || '') === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Modelo 3D não encontrado na biblioteca.' });
        return;
      }
      const existing = store.models3d[idx];
      const patch = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      const now = new Date().toISOString();
      const updated: Record<string, unknown> = {
        ...existing,
        ...(typeof patch.name === 'string' && patch.name.trim() ? { name: patch.name.trim().slice(0, 120) } : {}),
        ...(typeof patch.category === 'string' ? { category: patch.category.trim().slice(0, 60) } : {}),
        ...(typeof patch.equipmentId === 'string' ? { equipmentId: patch.equipmentId.trim().slice(0, 100) } : {}),
        ...(typeof patch.equipmentModel === 'string' ? { equipmentModel: patch.equipmentModel.trim().slice(0, 120) } : {}),
        ...(typeof patch.notes === 'string' ? { notes: patch.notes.slice(0, 800) } : {}),
        ...(typeof patch.offlineCached === 'boolean' ? { offlineCached: patch.offlineCached } : {}),
        ...(typeof patch.meshCount === 'number' ? { meshCount: patch.meshCount } : {}),
        ...(typeof patch.isSingleMesh === 'boolean' ? { isSingleMesh: patch.isSingleMesh } : {}),
        ...(typeof patch.thumbnailDataUrl === 'string' && patch.thumbnailDataUrl.startsWith('data:image/')
          ? { thumbnailDataUrl: patch.thumbnailDataUrl.slice(0, 400_000) }
          : {}),
        version: (typeof existing.version === 'number' ? existing.version : 1) + 1,
        updatedAt: now,
      };
      store.models3d[idx] = updated;
      writeStore(store);

      if (githubStorageService.isConfigured()) {
        githubStorageService
          .syncStore({ ...store, usersSummary: getSafeUsersSummaryForGitHub() }, 'Atualização Biblioteca 3D')
          .catch(() => {});
      }

      res.json({ ok: true, model: updated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar modelo 3D.' });
    }
  });

  app.delete('/api/models3d/:id', requireCentralAccess, (req, res) => {
    const id = String(req.params.id || '').trim();
    const store = ensureStore();
    const existing = store.models3d.find((m) => String(m.id || '') === id);
    if (!existing) {
      res.status(404).json({ error: 'Modelo 3D não encontrado.' });
      return;
    }
    store.models3d = store.models3d.filter((m) => String(m.id || '') !== id);
    store.deletedEntries = mergeDeletedEntries(store.deletedEntries, [id]);
    store.deletedIds = store.deletedEntries.map((d) => d.id);
    writeStore(store);

    if (githubStorageService.isConfigured()) {
      githubStorageService
        .syncStore({ ...store, usersSummary: getSafeUsersSummaryForGitHub() }, 'Exclusão Biblioteca 3D')
        .catch(() => {});
    }

    res.json({ ok: true, deletedId: id });
  });

  app.get('/api/apps', requireCentralAccess, (req: AuthenticatedRequest, res) => {
    const store = ensureStore();
    const user = req.authUser!;
    let visibleApps = store.apps;
    if (user.role === 'instructor') {
      const perms = getInstructorScope(user);
      if (!perms.allEquipmentAccess) {
        const allowedEqSet = new Set(perms.allowedEquipmentIds);
        visibleApps = store.apps.filter(
          (a) =>
            String(a.ownerId || '') === user.id ||
            (a.scopeType === 'equipment' && allowedEqSet.has(String(a.targetId || '')))
        );
      }
    }
    res.json({
      apps: visibleApps.map(sanitizeAppForClient),
      accessLogs: user.role === 'admin' ? store.appAccessLogs : [],
      deletedIds: store.deletedIds,
    });
  });

  app.get('/api/apps/:slugOrId', requireCentralAccess, (req: AuthenticatedRequest, res) => {
    const key = String(req.params.slugOrId || '').trim().toLowerCase();
    const store = ensureStore();
    const found = store.apps.find(
      (a) =>
        String(a.id || '').toLowerCase() === key ||
        String(a.slug || '').toLowerCase() === key
    );
    if (!found) {
      res.status(404).json({ error: 'Aplicativo não encontrado.' });
      return;
    }
    const user = req.authUser!;
    if (user.role === 'instructor' && found.scopeType === 'equipment' && !canUserAccessEquipment(user, String(found.targetId || ''))) {
      res.status(403).json({ error: 'Instrutor sem permissão para acessar este aplicativo.' });
      return;
    }
    res.json({ app: sanitizeAppForClient(found) });
  });

  app.post('/api/apps', requireCentralAccess, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (user.role === 'instructor') {
        const perms = getInstructorScope(user);
        if (!perms.canGenerateApps) {
          res.status(403).json({ error: 'Instrutor não autorizado a gerar ou editar aplicativos individuais.' });
          return;
        }
      }

      const rawBody = req.body;
      if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        res.status(400).json({ error: 'Payload inválido para aplicativo.' });
        return;
      }
      const incoming = stripDangerousKeys(rawBody as Record<string, unknown>);
      const id = typeof incoming.id === 'string' ? incoming.id.trim().slice(0, 100) : '';
      const appName = typeof incoming.appName === 'string' ? incoming.appName.trim().slice(0, 80) : '';
      const rawSlug = typeof incoming.slug === 'string' ? incoming.slug.trim() : '';
      if (!id || !appName || !rawSlug) {
        res.status(400).json({ error: 'Campos obrigatórios: id, appName e slug.' });
        return;
      }

      const scopeType =
        incoming.scopeType === 'equipment' || incoming.scopeType === 'category' || incoming.scopeType === 'content'
          ? incoming.scopeType
          : 'equipment';
      const targetId = typeof incoming.targetId === 'string' ? incoming.targetId.slice(0, 120) : '';

      if (user.role === 'instructor') {
        if (scopeType === 'equipment' && targetId && !canUserAccessEquipment(user, targetId)) {
          res.status(403).json({ error: 'Instrutor não autorizado a publicar aplicativo para este equipamento.' });
          return;
        }
      }

      const baseSlug = rawSlug
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      if (!baseSlug) {
        res.status(400).json({ error: 'Slug inválido para o aplicativo.' });
        return;
      }

      const store = ensureStore();
      const existingIdx = store.apps.findIndex((a) => String(a.id) === id);
      const existing = existingIdx >= 0 ? store.apps[existingIdx] : undefined;
      const cleanSlug = resolveUniqueSlug(baseSlug, id, store.apps);

      const sanitizedLinks = Array.isArray(incoming.externalLinks)
        ? incoming.externalLinks
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .filter((item) => isValidSafeHttpUrl(item.url))
            .slice(0, 50)
            .map((item) => ({
              id: typeof item.id === 'string' ? item.id.slice(0, 64) : `lnk-${Date.now()}`,
              title: typeof item.title === 'string' ? item.title.trim().slice(0, 120) : 'Link Técnico',
              url: String(item.url).trim().slice(0, 1000),
              description: typeof item.description === 'string' ? item.description.slice(0, 300) : undefined,
            }))
        : (existing?.externalLinks ?? []);

      // Individual equipment apps are always direct free-access (no login, password, or Google auth)
      const accessMode = 'public';

      const resolvedTargetId = targetId || String(existing?.targetId ?? '');
      const resolvedTargetLabel =
        typeof incoming.targetLabel === 'string' && incoming.targetLabel.trim()
          ? incoming.targetLabel.slice(0, 120)
          : String(existing?.targetLabel ?? appName);

      const publicationCode = buildPublicationCode(
        resolvedTargetLabel,
        resolvedTargetId,
        store.apps.filter((a) => String(a.id) !== id),
        incoming.publicationCode || existing?.publicationCode
      );

      const now = new Date().toISOString();
      const resolvedOwnerId =
        typeof existing?.ownerId === 'string' && existing.ownerId ? existing.ownerId : user.id;
      const resolvedOwnerRole =
        user.role === 'admin'
          ? 'admin'
          : typeof existing?.ownerRole === 'string' && existing.ownerRole
          ? existing.ownerRole
          : user.role;

      const saveMode: 'draft' | 'publish' =
        incoming.saveMode === 'draft' || incoming.publicationStatus === 'draft' || incoming.published === false
          ? 'draft'
          : 'publish';

      const pubSections = normalizePublicationSections(
        incoming.publicationSections ?? existing?.publicationSections,
        {
          selectedEquipmentData:
            incoming.selectedEquipmentData && typeof incoming.selectedEquipmentData === 'object'
              ? incoming.selectedEquipmentData
              : existing?.selectedEquipmentData,
          enabledSections: Array.isArray(incoming.enabledSections)
            ? incoming.enabledSections
            : existing?.enabledSections,
          allowedComponentIds: Array.isArray(incoming.allowedComponentIds)
            ? incoming.allowedComponentIds
            : existing?.allowedComponentIds,
        }
      );
      const sectionOrder = normalizeSectionOrder(incoming.sectionOrder ?? existing?.sectionOrder);
      const derivedEnabled = deriveEnabledSectionsFromPublication(pubSections);

      const draftVersion =
        typeof incoming.version === 'number' && Number.isFinite(incoming.version) && incoming.version > 0
          ? incoming.version
          : (typeof existing?.version === 'number' ? existing.version : 1);

      const baseRecord: Record<string, unknown> = {
        id,
        publicationCode,
        slug: cleanSlug,
        scopeType,
        targetId: resolvedTargetId,
        targetLabel: resolvedTargetLabel,
        ownerId: resolvedOwnerId,
        ownerRole: resolvedOwnerRole,
        appName,
        shortName: typeof incoming.shortName === 'string' ? incoming.shortName.trim().slice(0, 12) : (existing?.shortName ?? 'Lion App'),
        subtitle: typeof incoming.subtitle === 'string' ? incoming.subtitle.trim().slice(0, 120) : (existing?.subtitle ?? 'Aplicativo Técnico Individual'),
        description: typeof incoming.description === 'string' ? incoming.description.trim().slice(0, 2000) : (existing?.description ?? ''),
        accentColor: typeof incoming.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(incoming.accentColor) ? incoming.accentColor : (existing?.accentColor ?? '#F28C28'),
        themeColor: typeof incoming.themeColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(incoming.themeColor) ? incoming.themeColor : (existing?.themeColor ?? '#101B2D'),
        iconUrl: typeof incoming.iconUrl === 'string' ? incoming.iconUrl.slice(0, 2_000_000) : existing?.iconUrl,
        bannerImageUrl: typeof incoming.bannerImageUrl === 'string' ? incoming.bannerImageUrl.slice(0, 2_000_000) : existing?.bannerImageUrl,
        selectedContentIds: Array.isArray(incoming.selectedContentIds)
          ? incoming.selectedContentIds.filter((c): c is string => typeof c === 'string').slice(0, 500)
          : existing?.selectedContentIds,
        selectedEquipmentData:
          incoming.selectedEquipmentData && typeof incoming.selectedEquipmentData === 'object'
            ? incoming.selectedEquipmentData
            : existing?.selectedEquipmentData,
        publicationSections: pubSections,
        sectionOrder,
        allowedComponentIds: Array.isArray(incoming.allowedComponentIds)
          ? incoming.allowedComponentIds.filter((c): c is string => typeof c === 'string').slice(0, 500)
          : existing?.allowedComponentIds,
        allowedAttachmentIds: Array.isArray(incoming.allowedAttachmentIds)
          ? incoming.allowedAttachmentIds.filter((c): c is string => typeof c === 'string').slice(0, 500)
          : existing?.allowedAttachmentIds,
        selectedGalleryIds: Array.isArray(incoming.selectedGalleryIds)
          ? incoming.selectedGalleryIds.filter((c): c is string => typeof c === 'string').slice(0, 200)
          : existing?.selectedGalleryIds,
        allowedUserIds: Array.isArray(incoming.allowedUserIds)
          ? incoming.allowedUserIds.filter((c): c is string => typeof c === 'string').slice(0, 500)
          : existing?.allowedUserIds,
        enabledSections:
          Array.isArray(incoming.enabledSections) && !incoming.publicationSections
            ? incoming.enabledSections.filter((s): s is string => typeof s === 'string').slice(0, 20)
            : derivedEnabled,
        externalLinks: sanitizedLinks,
        model3DLibraryConfig: sanitizeModel3DLibraryConfig(
          incoming.model3DLibraryConfig ?? existing?.model3DLibraryConfig,
          resolvedTargetId,
          `Biblioteca 3D · ${resolvedTargetLabel}`
        ),
        version: draftVersion,
        accessMode,
        allowedRoles: ['admin', 'instructor', 'user', 'student', 'visitor'],
        expiresAt: typeof incoming.expiresAt === 'string' ? incoming.expiresAt.slice(0, 40) : existing?.expiresAt,
        librarySyncVersion: typeof incoming.librarySyncVersion === 'string' ? incoming.librarySyncVersion.slice(0, 40) : existing?.librarySyncVersion,
        shareUrl: typeof incoming.shareUrl === 'string' && isValidSafeHttpUrl(incoming.shareUrl) ? incoming.shareUrl.slice(0, 500) : existing?.shareUrl,
        qrCodeImage: typeof incoming.qrCodeImage === 'string' && incoming.qrCodeImage.startsWith('data:image/') ? incoming.qrCodeImage.slice(0, 300_000) : (existing?.qrCodeImage ?? ''),
        createdBy:
          user.role === 'admin' && typeof incoming.createdBy === 'string' && incoming.createdBy.trim()
            ? incoming.createdBy.trim().slice(0, 100)
            : typeof existing?.createdBy === 'string'
            ? existing.createdBy
            : user.name,
        createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : now,
        accessCount: typeof existing?.accessCount === 'number' ? existing.accessCount : 0,
        lastAccessedAt: existing?.lastAccessedAt,
        lastEditedAt: now,
        updatedAt: now,
      };

      const actorName = user.name || String(baseRecord.createdBy || 'Admin');
      let record: Record<string, unknown>;
      if (saveMode === 'draft') {
        const hadPublished = Boolean(existing?.published === true && existing?.publishedSnapshot);
        record = {
          ...baseRecord,
          published: typeof existing?.published === 'boolean' ? existing.published : false,
          publicationStatus:
            typeof existing?.publicationStatus === 'string' && existing.publicationStatus !== 'draft'
              ? existing.publicationStatus
              : 'draft',
          publishedVersion: typeof existing?.publishedVersion === 'number' ? existing.publishedVersion : 0,
          publishedAt: existing?.publishedAt,
          publishedSnapshot: existing?.publishedSnapshot ?? null,
          hasUnpublishedChanges: hadPublished,
        };
      } else {
        const nextPubVersion =
          (typeof existing?.publishedVersion === 'number' ? existing.publishedVersion : 0) + 1;
        const snapshot = buildPublishedSnapshot(baseRecord, store, actorName, nextPubVersion, now);
        record = {
          ...baseRecord,
          published: true,
          publicationStatus: 'published',
          publishedVersion: nextPubVersion,
          publishedAt: now,
          hasUnpublishedChanges: false,
          publishedSnapshot: snapshot,
        };
      }

      if (existingIdx >= 0) {
        store.apps[existingIdx] = record;
      } else {
        store.apps.unshift(record);
      }

      store.deletedEntries = store.deletedEntries.filter((d) => d.id !== id);
      store.deletedIds = store.deletedEntries.map((d) => d.id);

      writeStore(store);

      try {
        if (githubStorageService.isConfigured()) {
          githubStorageService.syncStore(store, String(record.createdBy || 'App Builder')).catch(() => {});
        }
      } catch {
        // Non-blocking GitHub sync
      }

      res.json({ ok: true, app: sanitizeAppForClient(record) });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao salvar aplicativo no servidor.',
      });
    }
  });

  // Explicit Publication Lifecycle Endpoints (Publish / Update Publication / Unpublish / Reactivate / Revoke)
  const mutateAppPublication = (
    req: AuthenticatedRequest,
    res: express.Response,
    action: 'publish' | 'unpublish' | 'reactivate' | 'revoke'
  ) => {
    try {
      const id = String(req.params.id || '').trim();
      const store = ensureStore();
      const idx = store.apps.findIndex((a) => String(a.id) === id || String(a.slug) === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Aplicativo não encontrado.' });
        return;
      }
      const existing = store.apps[idx];
      const user = req.authUser!;
      if (user.role !== 'admin') {
        const perms = getInstructorScope(user);
        if (!perms.canGenerateApps || String(existing.ownerId || '') !== user.id) {
          res.status(403).json({ error: 'Apenas o administrador autorizado pode alterar o status de publicação.' });
          return;
        }
      }

      const now = new Date().toISOString();
      let updated: Record<string, unknown>;

      if (action === 'publish') {
        const nextPubVersion =
          (typeof existing.publishedVersion === 'number' ? existing.publishedVersion : 0) + 1;
        const snapshot = buildPublishedSnapshot(existing, store, user.name || 'Admin', nextPubVersion, now);
        updated = {
          ...existing,
          published: true,
          publicationStatus: 'published',
          publishedVersion: nextPubVersion,
          publishedAt: now,
          hasUnpublishedChanges: false,
          publishedSnapshot: snapshot,
          updatedAt: now,
        };
      } else if (action === 'unpublish') {
        updated = {
          ...existing,
          published: false,
          publicationStatus: 'unpublished',
          updatedAt: now,
        };
      } else if (action === 'reactivate') {
        const hasSnap = Boolean(existing.publishedSnapshot && typeof existing.publishedSnapshot === 'object');
        const nextPubVersion =
          typeof existing.publishedVersion === 'number' && existing.publishedVersion > 0
            ? existing.publishedVersion
            : 1;
        const snapshot = hasSnap
          ? existing.publishedSnapshot
          : buildPublishedSnapshot(existing, store, user.name || 'Admin', nextPubVersion, now);
        updated = {
          ...existing,
          published: true,
          publicationStatus: 'published',
          publishedVersion: nextPubVersion,
          publishedAt: existing.publishedAt || now,
          expiresAt: undefined,
          publishedSnapshot: snapshot,
          updatedAt: now,
        };
      } else {
        updated = {
          ...existing,
          published: false,
          publicationStatus: 'revoked',
          publishedSnapshot: null,
          updatedAt: now,
        };
      }

      store.apps[idx] = updated;
      writeStore(store);

      try {
        if (githubStorageService.isConfigured()) {
          githubStorageService.syncStore(store, `Publicação (${action}): ${String(updated.appName || id)}`).catch(() => {});
        }
      } catch {
        // Non-blocking GitHub sync
      }

      res.json({ ok: true, app: sanitizeAppForClient(updated) });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao atualizar publicação do aplicativo.',
      });
    }
  };

  app.post('/api/apps/:id/publish', requireCentralAccess, (req: AuthenticatedRequest, res) =>
    mutateAppPublication(req, res, 'publish')
  );
  app.post('/api/apps/:id/unpublish', requireCentralAccess, (req: AuthenticatedRequest, res) =>
    mutateAppPublication(req, res, 'unpublish')
  );
  app.post('/api/apps/:id/reactivate', requireCentralAccess, (req: AuthenticatedRequest, res) =>
    mutateAppPublication(req, res, 'reactivate')
  );
  app.post('/api/apps/:id/revoke', requireCentralAccess, (req: AuthenticatedRequest, res) =>
    mutateAppPublication(req, res, 'revoke')
  );

  // Idempotent batch generator: ensures every registered equipment has its own free-access individual app without altering customized ones
  app.post('/api/apps/ensure-equipment-apps', requireCentralAccess, (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (user.role !== 'admin') {
        const perms = getInstructorScope(user);
        if (!perms.canGenerateApps) {
          res.status(403).json({ error: 'Apenas administrador ou instrutor autorizado pode gerar aplicativos.' });
          return;
        }
      }

      const store = ensureStore();
      const now = new Date().toISOString();
      const origin =
        (typeof req.headers.origin === 'string' && /^https?:\/\//i.test(req.headers.origin)
          ? req.headers.origin
          : '') ||
        `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;

      let createdCount = 0;
      const createdApps: Record<string, unknown>[] = [];

      for (const eq of store.equipment) {
        if (eq.hidden === true) continue;
        const eqId = String(eq.id || '').trim();
        if (!eqId) continue;
        if (user.role === 'instructor' && !canUserAccessEquipment(user, eqId)) continue;

        const alreadyExists = store.apps.some(
          (a) => a.scopeType === 'equipment' && String(a.targetId || '') === eqId
        );
        if (alreadyExists) continue;

        const eqName = String(eq.name || eq.model || 'Equipamento').trim();
        const eqModel = String(eq.model || eqName).trim();
        const eqManufacturer = String(eq.manufacturer || '').trim();
        const rawSlugBase = `${eqManufacturer ? `${eqManufacturer}-` : ''}${eqModel}`
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || `eq-${Date.now()}`;

        const newId = `app-${eqId}-${Date.now().toString(36)}`;
        const cleanSlug = resolveUniqueSlug(rawSlugBase, newId, store.apps);
        const publicationCode = buildPublicationCode(eqModel, eqId, store.apps);
        const pubSections = normalizePublicationSections(undefined, {});
        const sectionOrder = normalizeSectionOrder(undefined);
        const shareUrl = `${origin.replace(/\/+$/, '')}/equipment/${encodeURIComponent(cleanSlug)}`;

        const matchingContentIds = store.contents
          .filter((c) => c.hidden !== true)
          .filter(
            (c) =>
              String(c.equipmentModel || '').trim().toLowerCase() === eqModel.toLowerCase() ||
              String(c.categoryName || '').trim().toLowerCase() === String(eq.category || '').trim().toLowerCase()
          )
          .map((c) => String(c.id || ''))
          .filter(Boolean);

        const baseRecord: Record<string, unknown> = {
          id: newId,
          publicationCode,
          slug: cleanSlug,
          scopeType: 'equipment',
          targetId: eqId,
          targetLabel: eqManufacturer ? `${eqManufacturer} ${eqModel}` : eqModel,
          ownerId: user.id,
          ownerRole: user.role,
          appName: `Lion ${eqModel}`.slice(0, 80),
          shortName: eqModel.slice(0, 12) || 'Lion App',
          subtitle: `${eqManufacturer ? `${eqManufacturer} • ` : ''}${String(eq.category || 'Equipamento')}`.slice(0, 120),
          description: String(eq.description || `Aplicativo técnico exclusivo de ${eqName}.`).slice(0, 2000),
          accentColor: '#F28C28',
          themeColor: '#101B2D',
          iconUrl: typeof eq.image === 'string' && !eq.image.startsWith('data:') ? eq.image : undefined,
          selectedContentIds: matchingContentIds,
          selectedEquipmentData: {
            includeSpecs: true,
            includeDescription: true,
            includeSubsystems: true,
            includeComponents: true,
            include3DModel: true,
            includePhoto: true,
          },
          publicationSections: pubSections,
          sectionOrder,
          enabledSections: deriveEnabledSectionsFromPublication(pubSections),
          externalLinks: [],
          version: 1,
          accessMode: 'public',
          allowedRoles: ['admin', 'instructor', 'user', 'student', 'visitor'],
          shareUrl,
          qrCodeImage: '',
          createdBy: user.name || 'Administrador',
          createdAt: now,
          accessCount: 0,
          lastEditedAt: now,
          updatedAt: now,
        };

        const snapshot = buildPublishedSnapshot(baseRecord, store, user.name || 'Administrador', 1, now);
        const fullRecord: Record<string, unknown> = {
          ...baseRecord,
          published: true,
          publicationStatus: 'published',
          publishedVersion: 1,
          publishedAt: now,
          hasUnpublishedChanges: false,
          publishedSnapshot: snapshot,
        };

        store.apps.unshift(fullRecord);
        createdApps.push(sanitizeAppForClient(fullRecord));
        createdCount += 1;
      }

      if (createdCount > 0) {
        writeStore(store);
        if (githubStorageService.isConfigured()) {
          githubStorageService.syncStore(store, `Geração em lote (${createdCount} apps)`).catch(() => {});
        }
      }

      res.json({
        ok: true,
        createdCount,
        createdApps,
        apps: store.apps.map(sanitizeAppForClient),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao gerar aplicativos para os equipamentos.',
      });
    }
  });

  // Per-Equipment Android APK Project Exporter (Admin Draft/Published OR Direct Live App)
  const serveAndroidApkProject = (req: express.Request, res: express.Response, allowDraftForAdmin: boolean) => {
    try {
      const key = String(req.params.slugOrId || '').trim().toLowerCase();
      const store = ensureStore();
      const appRec = store.apps.find(
        (a) =>
          String(a.id || '').toLowerCase() === key ||
          String(a.slug || '').toLowerCase() === key
      );
      if (!appRec) {
        res.status(404).json({ error: 'Aplicativo individual não encontrado para exportação Android.' });
        return;
      }

      if (!allowDraftForAdmin && !isAppLive(appRec)) {
        res.status(403).json({ error: 'Aplicativo em rascunho, despublicado ou expirado.' });
        return;
      }

      const snapshot =
        !allowDraftForAdmin && appRec.publishedSnapshot && typeof appRec.publishedSnapshot === 'object'
          ? (appRec.publishedSnapshot as Record<string, unknown>)
          : null;

      let bundleApp: Record<string, unknown>;
      let bundleEquipment: Record<string, unknown> | null;
      let bundleCategories: Record<string, unknown>[];
      let bundleContents: Record<string, unknown>[];

      if (snapshot) {
        bundleApp = sanitizeAppForClient({
          ...appRec,
          appName: snapshot.appName ?? appRec.appName,
          shortName: snapshot.shortName ?? appRec.shortName,
          subtitle: snapshot.subtitle ?? appRec.subtitle,
          description: snapshot.description ?? appRec.description,
          accentColor: snapshot.accentColor ?? appRec.accentColor,
          themeColor: snapshot.themeColor ?? appRec.themeColor,
          publicationSections: snapshot.publicationSections ?? appRec.publicationSections,
          sectionOrder: snapshot.sectionOrder ?? appRec.sectionOrder,
          externalLinks: snapshot.externalLinks ?? appRec.externalLinks,
          model3DLibraryConfig: sanitizeModel3DLibraryConfig(
            snapshot.model3DLibraryConfig ?? appRec.model3DLibraryConfig,
            String(appRec.targetId || '')
          ),
          publishedVersion: snapshot.version ?? appRec.publishedVersion,
          publishedSnapshot: undefined,
        });
        bundleEquipment =
          snapshot.equipment && typeof snapshot.equipment === 'object'
            ? (snapshot.equipment as Record<string, unknown>)
            : null;
        bundleCategories = Array.isArray(snapshot.categories)
          ? (snapshot.categories as Record<string, unknown>[])
          : [];
        bundleContents = Array.isArray(snapshot.contents)
          ? (snapshot.contents as Record<string, unknown>[])
          : [];
      } else {
        const built = buildIsolatedBundleFromDraft(appRec, store);
        if (built.errorStatus) {
          res.status(built.errorStatus).json({ error: built.errorMessage || 'Equipamento não disponível.' });
          return;
        }
        bundleApp = built.app;
        bundleEquipment = built.equipment;
        bundleCategories = built.categories;
        bundleContents = built.contents;
      }

      const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
      const proto = forwardedProto || req.protocol || 'https';
      const host = req.get('host') || `localhost:${PORT}`;
      const configuredUrl = process.env.APP_URL?.trim();
      const serverOrigin = configuredUrl && /^https?:\/\//i.test(configuredUrl)
        ? configuredUrl
        : `${proto}://${host}`;

      const builtZip = buildEquipmentAndroidApkProject({
        app: bundleApp,
        equipment: bundleEquipment,
        categories: bundleCategories,
        contents: bundleContents,
        serverOrigin,
      });

      const safeDownloadName = `${sanitizeModelFileToken(builtZip.modelToken)}`;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="Lion_${safeDownloadName}_Android_APK_Project.zip"`);
      res.setHeader('X-Lion-APK-Target', builtZip.apkFileName);
      res.setHeader('X-Lion-Application-Id', builtZip.applicationId);
      res.setHeader('Cache-Control', 'no-store');
      res.send(builtZip.zipBuffer);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao gerar pacote Android APK do equipamento.',
      });
    }
  };

  app.get('/api/apps/:slugOrId/android-project', requireCentralAccess, (req: AuthenticatedRequest, res) => {
    serveAndroidApkProject(req, res, true);
  });

  app.get('/api/public/equipment/:slugOrId/android-project', (req, res) => {
    serveAndroidApkProject(req, res, false);
  });

  app.delete('/api/apps/:id', requireCentralAccess, (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '').trim();
    const store = ensureStore();
    const existing = store.apps.find((a) => String(a.id) === id);
    const user = req.authUser!;
    if (user.role !== 'admin') {
      const perms = getInstructorScope(user);
      if (!perms.canGenerateApps || !existing || String(existing.ownerId || '') !== user.id) {
        res.status(403).json({ error: 'Apenas o administrador ou criador autorizado pode excluir este aplicativo.' });
        return;
      }
    }
    store.apps = store.apps.filter((a) => String(a.id) !== id);
    store.deletedEntries = mergeDeletedEntries(store.deletedEntries, id ? [id] : []);
    store.deletedIds = store.deletedEntries.map((d) => d.id);
    writeStore(store);

    if (githubStorageService.isConfigured()) {
      githubStorageService.syncStore(store, 'Exclusão de Aplicativo').catch(() => {});
    }

    res.json({ ok: true, deletedId: id, deletedIds: store.deletedIds });
  });

  app.post('/api/apps/:id/track', (req, res) => {
    const id = String(req.params.id || '').trim();
    const store = ensureStore();
    const idx = store.apps.findIndex((a) => String(a.id) === id || String(a.slug) === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Aplicativo não encontrado para registro de acesso.' });
      return;
    }

    const appRec = store.apps[idx];
    if (!isAppLive(appRec)) {
      res.status(403).json({ error: 'Aplicativo em rascunho, despublicado ou expirado.' });
      return;
    }

    const now = new Date().toISOString();
    const nextCount = (typeof appRec.accessCount === 'number' ? appRec.accessCount : 0) + 1;
    store.apps[idx] = {
      ...appRec,
      accessCount: nextCount,
      lastAccessedAt: now,
    };

    const body = (req.body || {}) as Record<string, unknown>;
    const allowedDevices = new Set(['Android', 'iOS', 'Desktop']);
    const deviceType = allowedDevices.has(String(body.deviceType))
      ? String(body.deviceType)
      : 'Desktop';

    const logEntry: Record<string, unknown> = {
      id: typeof body.id === 'string' ? body.id.slice(0, 64) : `acc-${Date.now()}`,
      appId: String(appRec.id),
      appName: String(appRec.appName || body.appName || 'Aplicativo'),
      deviceType,
      userRole: typeof body.userRole === 'string' ? body.userRole.slice(0, 24) : 'user',
      actorName: typeof body.actorName === 'string' ? body.actorName.slice(0, 80) : 'Usuário de Campo',
      accessedAt: now,
    };

    store.appAccessLogs = [logEntry, ...store.appAccessLogs].slice(0, 300);
    writeStore(store);
    res.json({ ok: true, accessCount: nextCount, log: logEntry });
  });

  app.post('/api/sync', requireCentralAccess, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      const body = stripDangerousKeys(req.body || {}) as {
        contents?: Record<string, unknown>[];
        equipment?: Record<string, unknown>[];
        categories?: Record<string, unknown>[];
        deletedIds?: string[];
        auditLogs?: Record<string, unknown>[];
        appCustomization?: Record<string, unknown>;
      };
      const {
        contents = [],
        equipment = [],
        categories = [],
        deletedIds = [],
        auditLogs = [],
        appCustomization,
      } = body;

      const store = ensureStore();
      const incomingDeleted = Array.isArray(deletedIds) ? deletedIds.map((d) => String(d)) : [];

      if (user.role === 'instructor') {
        const perms = getInstructorScope(user);
        const liveIds = new Set([
          ...store.equipment.map((e) => String(e.id || '')),
          ...store.contents.map((c) => String(c.id || '')),
          ...store.categories.map((c) => String(c.id || '')),
        ]);
        const attemptingLiveDelete = incomingDeleted.some((id) => liveIds.has(id));
        if (attemptingLiveDelete) {
          res.status(403).json({
            error: 'Instrutores não têm permissão para excluir itens da base central.',
          });
          return;
        }
        if (Array.isArray(equipment) && equipment.length > 0) {
          const existingEqById = new Map(store.equipment.map((e) => [String(e.id || ''), e]));
          for (const incEq of equipment) {
            const eqId = String(incEq?.id || '');
            if (!eqId) continue;
            const prev = existingEqById.get(eqId);
            const changed = !prev || JSON.stringify(prev) !== JSON.stringify(incEq);
            if (changed) {
              if (!perms.canManageEquipment || !canUserAccessEquipment(user, eqId)) {
                res.status(403).json({
                  error: 'Instrutor sem permissão para cadastrar ou editar este equipamento.',
                });
                return;
              }
            }
          }
        }
        if (Array.isArray(contents) && contents.length > 0 && !perms.canManageTrainings) {
          const existingContentById = new Map(store.contents.map((c) => [String(c.id || ''), c]));
          const modifiedContent = contents.some((c) => {
            const cid = String(c?.id || '');
            const prev = existingContentById.get(cid);
            return !prev || JSON.stringify(prev) !== JSON.stringify(c);
          });
          if (modifiedContent) {
            res.status(403).json({
              error: 'Instrutor sem permissão para cadastrar ou editar treinamentos.',
            });
            return;
          }
        }
      }

      const mergedTombstones = mergeDeletedEntries(store.deletedEntries, incomingDeleted);
      const tombstoneTimeMap = new Map<string, number>();
      for (const t of mergedTombstones) {
        tombstoneTimeMap.set(t.id, Date.parse(t.deletedAt) || Date.now());
      }
      const isTombstoned = (id: string, item?: Record<string, unknown>): boolean => {
        if (!id) return true;
        if (incomingDeleted.includes(id)) return true;
        const delTs = tombstoneTimeMap.get(id);
        if (delTs === undefined) return false;
        const itemTs = Date.parse(String(item?.updatedAt || item?.createdAt || '')) || 0;
        return itemTs === 0 || delTs >= itemTs;
      };

      const contentMap = new Map<string, Record<string, unknown>>();
      for (const item of store.contents) {
        const id = String(item.id || '');
        if (id && !isTombstoned(id, item)) {
          contentMap.set(id, item);
        }
      }
      const conflicts: { id: string; resolution: string }[] = [];
      for (const incoming of Array.isArray(contents) ? contents : []) {
        if (!incoming || typeof incoming !== 'object') continue;
        const id = String(incoming.id || '');
        if (!id || isTombstoned(id, incoming)) continue;
        const existing = contentMap.get(id);
        if (!existing) {
          contentMap.set(id, incoming);
        } else {
          const existingTime = Date.parse(String(existing.updatedAt || 0)) || 0;
          const incomingTime = Date.parse(String(incoming.updatedAt || 0)) || 0;
          if (incomingTime >= existingTime) {
            contentMap.set(id, incoming);
          } else {
            conflicts.push({ id, resolution: 'server-newer-kept' });
          }
        }
      }

      const eqMap = new Map<string, Record<string, unknown>>();
      for (const item of store.equipment) {
        const id = String(item.id || '');
        if (id && !isTombstoned(id, item)) eqMap.set(id, item);
      }
      for (const incoming of Array.isArray(equipment) ? equipment : []) {
        if (!incoming || typeof incoming !== 'object') continue;
        const id = String(incoming.id || '');
        if (!id || isTombstoned(id, incoming)) continue;
        const existing = eqMap.get(id);
        if (!existing) {
          eqMap.set(id, incoming);
        } else {
          const existingTime = Date.parse(String(existing.updatedAt || 0)) || 0;
          const incomingTime = Date.parse(String(incoming.updatedAt || 0)) || 0;
          if (incomingTime >= existingTime) {
            eqMap.set(id, incoming);
          } else {
            conflicts.push({ id, resolution: 'server-newer-kept' });
          }
        }
      }

      // Only Admin modifies categories and platform customization
      const catMap = new Map<string, Record<string, unknown>>();
      for (const item of store.categories) {
        const id = String(item.id || '');
        if (id && !isTombstoned(id, item)) catMap.set(id, item);
      }
      if (user.role === 'admin') {
        for (const incoming of Array.isArray(categories) ? categories : []) {
          if (!incoming || typeof incoming !== 'object') continue;
          const id = String(incoming.id || '');
          if (id && !isTombstoned(id, incoming)) catMap.set(id, incoming);
        }
      }

      let mergedCustom = store.appCustomization;
      if (user.role === 'admin') {
        const cleanIncomingCustom = sanitizeCustomizationPayload(appCustomization);
        if (cleanIncomingCustom) {
          const existingCustomTs = Date.parse(String(store.appCustomization?.updatedAt || '')) || 0;
          const incomingCustomTs = Date.parse(String(cleanIncomingCustom.updatedAt || '')) || 0;
          if (!mergedCustom || incomingCustomTs >= existingCustomTs) {
            mergedCustom = cleanIncomingCustom;
          }
        }
      }

      const logMap = new Map<string, Record<string, unknown>>();
      for (const log of [...store.auditLogs, ...(Array.isArray(auditLogs) ? auditLogs : [])]) {
        if (!log || typeof log !== 'object') continue;
        const id = String(log.id || '');
        if (id) logMap.set(id, log);
      }
      const mergedLogs = Array.from(logMap.values())
        .sort((a, b) => Date.parse(String(b.timestamp || 0)) - Date.parse(String(a.timestamp || 0)))
        .slice(0, 300);

      let updated: StoreData = {
        contents: Array.from(contentMap.values()),
        equipment: Array.from(eqMap.values()),
        categories: Array.from(catMap.values()),
        models3d: store.models3d,
        auditLogs: mergedLogs,
        apps: store.apps,
        appAccessLogs: store.appAccessLogs,
        appCustomization: mergedCustom,
        deletedEntries: mergedTombstones,
        deletedIds: mergedTombstones.map((d) => d.id),
        lastSyncedAt: new Date().toISOString(),
      };

      writeStore(updated);

      let githubSync: {
        synced: boolean;
        updatedFiles?: string[];
        commitSha?: string;
        error?: string;
        code?: string;
      } = {
        synced: false,
      };
      if (githubStorageService.isConfigured() && user.role === 'admin') {
        try {
          const ghRes = await githubStorageService.syncStore(
            { ...updated, usersSummary: getSafeUsersSummaryForGitHub() },
            'Sincronização Plataforma'
          );
          updated = {
            ...updated,
            ...ghRes.merged,
            auditLogs: updated.auditLogs,
            deletedEntries: ghRes.merged.deletedEntries || updated.deletedEntries,
            deletedIds: ghRes.merged.deletedIds || updated.deletedIds,
            lastSyncedAt: ghRes.merged.lastSyncedAt,
          };
          writeStore(updated);
          const commitShas = ghRes.summary.commitShas || [];
          githubSync = {
            synced: true,
            updatedFiles: ghRes.summary.updatedFiles,
            commitSha: commitShas[commitShas.length - 1],
          };
        } catch (ghErr) {
          const classified = classifyGitHubLibraryError(ghErr);
          githubSync = {
            synced: false,
            error: classified.message,
            code: classified.code,
          };
        }
      }

      res.json({
        ...updated,
        apps: updated.apps.map(sanitizeAppForClient),
        conflicts,
        counts: computeLibraryCounts(updated),
        source: githubSync.synced ? 'GitHub' : 'Cache Local',
        githubSync,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro interno ao sincronizar biblioteca.',
      });
    }
  });

  // ============================================================================
  // GITHUB PERSISTENCE, VERSIONING & BACKUP/RESTORE ROUTES (Admin ONLY)
  // ============================================================================
  const githubWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Muitas operações de gravação no GitHub em sequência. Aguarde um instante.',
  });

  const handleGitHubRouteError = (res: express.Response, err: unknown) => {
    if (err instanceof GitHubStorageError) {
      res.status(err.status).json({ error: err.message, code: err.code, retryable: err.retryable });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erro inesperado no serviço de persistência GitHub.',
      code: 'GITHUB_UNEXPECTED_ERROR',
    });
  };

  const ALLOWED_GH_COLLECTIONS = new Set<string>(['equipment', 'contents', 'categories', 'apps', 'auditLogs']);

  app.get('/api/github/status', requireAdminOnly, (_req, res) => {
    try {
      const status = githubStorageService.getStatus();
      const localBackups = listLocalBackupSnapshots();
      res.json({
        ...status,
        localBackupCount: localBackups.length,
      });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.post('/api/github/health', requireAdminOnly, async (_req, res) => {
    const health = await githubStorageService.healthCheck();
    res.status(health.ok ? 200 : health.configured ? 502 : 200).json(health);
  });

  app.post('/api/github/initialize', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const store = ensureStore();
      const actor = typeof req.body?.actor === 'string' ? req.body.actor.slice(0, 80) : 'Administrador';
      const result = await githubStorageService.initialize(
        { ...store, usersSummary: getSafeUsersSummaryForGitHub() },
        actor
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.post('/api/github/sync', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const store = ensureStore();
      const actor = typeof req.body?.actor === 'string' ? req.body.actor.slice(0, 80) : 'Sincronização Manual';
      const result = await githubStorageService.syncStore(
        { ...store, usersSummary: getSafeUsersSummaryForGitHub() },
        actor
      );
      const updatedStore: StoreData = {
        ...store,
        ...result.merged,
        auditLogs: store.auditLogs,
        deletedEntries: result.merged.deletedEntries || store.deletedEntries,
        deletedIds: result.merged.deletedIds || store.deletedIds,
        lastSyncedAt: result.merged.lastSyncedAt,
      };
      writeStore(updatedStore);
      res.json({
        ok: true,
        summary: result.summary,
        store: {
          ...updatedStore,
          apps: updatedStore.apps.map(sanitizeAppForClient),
        },
      });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.get('/api/github/records/:collection', requireAdminOnly, async (req, res) => {
    try {
      const collection = String(req.params.collection || '') as GitHubCollectionName;
      if (!ALLOWED_GH_COLLECTIONS.has(collection)) {
        res.status(400).json({ error: 'Coleção GitHub inválida.' });
        return;
      }
      const items = await githubStorageService.list(collection);
      res.json({
        collection,
        items: collection === 'apps' ? items.map(sanitizeAppForClient) : items,
      });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.post('/api/github/records/:collection', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const collection = String(req.params.collection || '');
      if (!ALLOWED_GH_COLLECTIONS.has(collection) || collection === 'auditLogs') {
        res.status(400).json({ error: 'Coleção inválida para criação.' });
        return;
      }
      const body = stripDangerousKeys(req.body || {}) as {
        record?: Record<string, unknown>;
        actor?: string;
      };
      if (!body.record || typeof body.record !== 'object' || Array.isArray(body.record)) {
        res.status(400).json({ error: 'Campo "record" inválido.' });
        return;
      }
      const out = await githubStorageService.create(
        collection as Exclude<GitHubCollectionName, 'auditLogs'>,
        body.record,
        typeof body.actor === 'string' ? body.actor.slice(0, 80) : 'Administrador'
      );
      res.status(201).json({ ok: true, ...out });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.put('/api/github/records/:collection/:id', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const collection = String(req.params.collection || '');
      const id = String(req.params.id || '').trim();
      if (!ALLOWED_GH_COLLECTIONS.has(collection) || collection === 'auditLogs') {
        res.status(400).json({ error: 'Coleção inválida para atualização.' });
        return;
      }
      const body = stripDangerousKeys(req.body || {}) as {
        patch?: Record<string, unknown>;
        actor?: string;
      };
      if (!body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch)) {
        res.status(400).json({ error: 'Campo "patch" inválido.' });
        return;
      }
      const out = await githubStorageService.update(
        collection as Exclude<GitHubCollectionName, 'auditLogs'>,
        id,
        body.patch,
        typeof body.actor === 'string' ? body.actor.slice(0, 80) : 'Administrador'
      );
      res.json({ ok: true, ...out });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.delete('/api/github/records/:collection/:id', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const collection = String(req.params.collection || '');
      const id = String(req.params.id || '').trim();
      if (!ALLOWED_GH_COLLECTIONS.has(collection) || collection === 'auditLogs') {
        res.status(400).json({ error: 'Coleção inválida para exclusão.' });
        return;
      }
      const actor = typeof req.query.actor === 'string' ? req.query.actor.slice(0, 80) : 'Administrador';
      const out = await githubStorageService.delete(
        collection as Exclude<GitHubCollectionName, 'auditLogs'>,
        id,
        actor
      );
      res.json({ ok: true, ...out });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.get('/api/github/history', requireAdminOnly, async (req, res) => {
    try {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      if (!githubStorageService.isConfigured()) {
        const store = ensureStore();
        res.json({
          configured: false,
          commits: [],
          changes: store.auditLogs.slice(0, limit).map((l) => ({
            id: String(l.id || ''),
            action: 'update',
            summary: `${String(l.action || '')}: ${String(l.targetTitle || '')}`,
            actor: String(l.actorName || 'Sistema'),
            timestamp: String(l.timestamp || new Date().toISOString()),
          })),
        });
        return;
      }
      const history = await githubStorageService.getHistory(limit);
      res.json({ configured: true, ...history });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.get('/api/github/backups', requireAdminOnly, async (_req, res) => {
    try {
      const localBackups = listLocalBackupSnapshots();
      let remoteBackups: GitHubBackupMetadata[] = [];
      let remoteError: string | undefined;
      if (githubStorageService.isConfigured()) {
        try {
          remoteBackups = await githubStorageService.listBackups();
        } catch (err) {
          remoteError = err instanceof Error ? err.message : 'Erro ao listar backups no GitHub.';
        }
      }
      const combined = [...remoteBackups, ...localBackups].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );
      res.json({
        configured: githubStorageService.isConfigured(),
        backups: combined,
        remoteError,
      });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.post('/api/github/backups', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const body = stripDangerousKeys(req.body || {}) as { label?: string; actor?: string };
      const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Backup Manual';
      const actor = typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim().slice(0, 80) : 'Administrador';
      const store = ensureStore();

      // Always create a local safety snapshot first
      const localBackup = createLocalBackupSnapshot(store, label, actor);
      let githubBackup: GitHubBackupMetadata | null = null;
      let githubError: string | undefined;

      if (githubStorageService.isConfigured()) {
        try {
          githubBackup = await githubStorageService.backup(store, label, actor);
        } catch (err) {
          githubError = err instanceof Error ? err.message : 'Erro ao gravar backup no GitHub.';
        }
      }

      res.json({
        ok: true,
        localBackup,
        githubBackup,
        githubError,
      });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.post('/api/github/backups/restore', requireAdminOnly, githubWriteLimiter.middleware, async (req, res) => {
    try {
      const body = stripDangerousKeys(req.body || {}) as {
        backupId?: string;
        source?: 'github' | 'local';
        actor?: string;
      };
      const backupId = typeof body.backupId === 'string' ? body.backupId.trim() : '';
      const actor = typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim().slice(0, 80) : 'Administrador';
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(backupId)) {
        res.status(400).json({ error: 'Identificador de backup inválido.' });
        return;
      }

      const currentStore = ensureStore();
      let restoredPayload: StoreSnapshotPayload;
      let safetyBackupId: string;

      const preferLocal = body.source === 'local' || backupId.startsWith('loc-') || !githubStorageService.isConfigured();
      if (preferLocal) {
        const snapshot = readLocalBackupSnapshot(backupId);
        if (!snapshot || !snapshot.data) {
          res.status(404).json({ error: `Backup local "${backupId}" não encontrado.` });
          return;
        }
        const safety = createLocalBackupSnapshot(currentStore, `Pré-restauração (${backupId})`, actor);
        safetyBackupId = safety.id;
        restoredPayload = snapshot.data;
      } else {
        const safety = createLocalBackupSnapshot(currentStore, `Pré-restauração local (${backupId})`, actor);
        const ghRes = await githubStorageService.restore(backupId, currentStore, actor);
        restoredPayload = ghRes.restored;
        safetyBackupId = ghRes.safetyBackupId || safety.id;
      }

      const deletedEntries = mergeDeletedEntries(
        restoredPayload.deletedEntries || [],
        restoredPayload.deletedIds || []
      );
      const nextStore: StoreData = {
        contents: Array.isArray(restoredPayload.contents) ? restoredPayload.contents : [],
        equipment: Array.isArray(restoredPayload.equipment) ? restoredPayload.equipment : [],
        categories: Array.isArray(restoredPayload.categories) ? restoredPayload.categories : [],
        models3d: Array.isArray(restoredPayload.models3d) ? restoredPayload.models3d : currentStore.models3d,
        auditLogs: Array.isArray(restoredPayload.auditLogs) ? restoredPayload.auditLogs : currentStore.auditLogs,
        apps: Array.isArray(restoredPayload.apps) ? restoredPayload.apps : [],
        appAccessLogs: Array.isArray(restoredPayload.appAccessLogs) ? restoredPayload.appAccessLogs : [],
        appCustomization: restoredPayload.appCustomization,
        deletedEntries,
        deletedIds: deletedEntries.map((d) => d.id),
        lastSyncedAt: new Date().toISOString(),
      };
      writeStore(nextStore);

      res.json({
        ok: true,
        safetyBackupId,
        store: {
          ...nextStore,
          apps: nextStore.apps.map(sanitizeAppForClient),
        },
      });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.get('/api/backups/export', requireAdminOnly, (_req, res) => {
    const store = ensureStore();
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      service: 'lion-mining-training',
      schemaVersion: 1,
      data: {
        ...store,
        apps: store.apps.map(sanitizeAppForClient),
      },
    };
    const fileName = `lion-mining-backup-${new Date().toISOString().slice(0, 10)}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(JSON.stringify(exportPayload, null, 2));
  });

  app.post('/api/images/generate', requireCentralAccess, aiEndpointLimiter.middleware, async (req, res) => {
    try {
      const { prompt, aspectRatio, imageSize, sourceImageBase64, sourceImageMimeType } = (req.body || {}) as {
        prompt?: string;
        aspectRatio?: string;
        imageSize?: string;
        sourceImageBase64?: string;
        sourceImageMimeType?: string;
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Informe uma descrição textual para gerar ou editar a imagem.' });
        return;
      }
      if (prompt.trim().length > 4000) {
        res.status(400).json({ error: 'A descrição textual excede o limite de 4.000 caracteres.' });
        return;
      }

      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];

      if (sourceImageBase64 && typeof sourceImageBase64 === 'string') {
        const cleanBase64 = (
          sourceImageBase64.includes(',') ? sourceImageBase64.split(',')[1] : sourceImageBase64
        ).trim();
        const resolvedMime =
          typeof sourceImageMimeType === 'string' && ALLOWED_AI_IMAGE_MIMES.has(sourceImageMimeType)
            ? sourceImageMimeType
            : 'image/png';
        if (cleanBase64.length > 14_000_000) {
          res.status(413).json({ error: 'A imagem base excede o limite de 10 MB para processamento de IA.' });
          return;
        }
        if (cleanBase64) {
          parts.push({
            inlineData: {
              data: cleanBase64,
              mimeType: resolvedMime,
            },
          });
        }
      }

      const ai = getGenAIClient();
      parts.push({ text: prompt.trim() });

      const allowedRatios = ['1:1', '3:4', '4:3', '9:16', '16:9'];
      const ratio = aspectRatio && allowedRatios.includes(aspectRatio) ? aspectRatio : '4:3';
      const allowedSizes = ['1K', '2K', '4K'];
      const size = imageSize && allowedSizes.includes(imageSize) ? imageSize : '1K';

      const response = await withGeminiRetryAndTimeout(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite-image',
            contents: { parts },
            config: {
              imageConfig: {
                aspectRatio: ratio,
                imageSize: size,
              },
            },
          }),
        { maxRetries: 2, timeoutMs: 45_000 }
      );

      let imageUrl: string | null = null;
      let textOutput = '';

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          textOutput += part.text;
        }
      }

      if (!imageUrl) {
        res.status(422).json({
          error: textOutput.trim() || 'O modelo Gemini não retornou nenhuma imagem para este comando.',
        });
        return;
      }

      res.json({ imageUrl, text: textOutput });
    } catch (error) {
      const classified = classifyGeminiError(error);
      res.status(classified.status).json({
        error: classified.message,
        code: classified.code,
      });
    }
  });

  app.post('/api/3d/generate-from-attachment', requireCentralAccess, aiEndpointLimiter.middleware, async (req, res) => {
    try {
      const {
        fileName,
        mimeType,
        dataUrl,
        snapshotDataUrl,
        equipmentContext,
        customPrompt,
      } = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        dataUrl?: string;
        snapshotDataUrl?: string;
        equipmentContext?: {
          manufacturer?: string;
          model?: string;
          category?: string;
        };
        customPrompt?: string;
      };

      const visualSource =
        dataUrl && dataUrl.startsWith('data:image/')
          ? dataUrl
          : snapshotDataUrl && snapshotDataUrl.startsWith('data:image/')
          ? snapshotDataUrl
          : dataUrl && dataUrl.startsWith('data:application/pdf')
          ? dataUrl
          : null;

      if (!visualSource && !customPrompt?.trim() && !fileName?.trim() && !equipmentContext?.model?.trim()) {
        res.status(400).json({
          error: 'Envie uma imagem, PDF, prompt ou contexto de equipamento para gerar o modelo/render 3D.',
        });
        return;
      }

      const analysisParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];

      if (visualSource) {
        const match = visualSource.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) {
          res.status(400).json({ error: 'Formato dataUrl base64 inválido no anexo enviado.' });
          return;
        }
        const resolvedMime = match[1] || mimeType || 'image/png';
        if (!ALLOWED_AI_ATTACHMENT_MIMES.has(resolvedMime)) {
          res.status(400).json({ error: `Tipo de mídia não suportado pela análise 3D (${resolvedMime}).` });
          return;
        }
        if (match[2].length > 16_000_000) {
          res.status(413).json({ error: 'Anexo visual excede o tamanho máximo suportado (~12 MB) para análise por IA.' });
          return;
        }
        analysisParts.push({
          inlineData: {
            mimeType: resolvedMime,
            data: match[2],
          },
        });
      }

      const ai = getGenAIClient();

      const contextText = [
        `Equipamento: ${equipmentContext?.manufacturer || ''} ${equipmentContext?.model || ''} (${equipmentContext?.category || 'Mineração'}).`,
        fileName ? `Arquivo anexado: ${fileName} (${mimeType || 'desconhecido'}).` : '',
        customPrompt ? `Instrução do usuário: ${customPrompt.slice(0, 2000)}` : '',
        'Analise a imagem ou arquivo anexado e identifique os implementos e peças móveis para treinamento técnico 3D em mineração.',
        'Retorne um JSON com: detectedKind (excavator, haul_truck ou hydraulic_unit), summary (resumo técnico curto em português), parts (lista de 3 a 6 nomes curtos de implementos/peças móveis em português), e cadRenderPrompt (prompt detalhado em inglês para gerar um render 3D isométrico estilo CAD industrial em fundo azul-marinho escuro #101B2D com iluminação metálica e cilindros hidráulicos destacados).',
      ]
        .filter(Boolean)
        .join('\n');

      analysisParts.push({ text: contextText });

      const analysisRes = await withGeminiRetryAndTimeout(
        () =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts: analysisParts },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  detectedKind: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  parts: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  cadRenderPrompt: { type: Type.STRING },
                },
              },
            },
          }),
        { maxRetries: 2, timeoutMs: 45_000 }
      );

      const rawAnalysisText = (analysisRes.text ?? '').trim();
      if (!rawAnalysisText) {
        res.status(502).json({
          error: 'O modelo gemini-4-hydrogen retornou resposta vazia para este anexo.',
          code: 'EMPTY_MODEL_RESPONSE',
        });
        return;
      }

      let parsed: Partial<{
        detectedKind: string;
        summary: string;
        parts: unknown[];
        cadRenderPrompt: string;
      }>;
      try {
        parsed = JSON.parse(rawAnalysisText);
      } catch {
        res.status(502).json({
          error: 'A resposta estruturada do modelo gemini-4-hydrogen não veio em JSON válido.',
          code: 'INVALID_MODEL_JSON',
        });
        return;
      }

      const blueprint: {
        detectedKind: 'excavator' | 'haul_truck' | 'hydraulic_unit';
        summary: string;
        parts: string[];
        cadRenderPrompt: string;
      } = {
        detectedKind:
          parsed.detectedKind === 'haul_truck' || parsed.detectedKind === 'hydraulic_unit'
            ? parsed.detectedKind
            : 'excavator',
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : 'Conjunto 3D técnico analisado com implementos articulados.',
        parts:
          Array.isArray(parsed.parts) && parsed.parts.length > 0
            ? parsed.parts.map((p) => String(p)).slice(0, 6)
            : ['Estrutura Principal', 'Cilindros Hidráulicos', 'Implemento Frontal'],
        cadRenderPrompt:
          typeof parsed.cadRenderPrompt === 'string' && parsed.cadRenderPrompt.trim()
            ? parsed.cadRenderPrompt.trim()
            : 'High-precision isometric 3D CAD studio render of heavy mining equipment and hydraulic implements on dark navy #101B2D studio floor, brushed steel and industrial orange #F28C28 metallic finish, crisp bevels, dramatic rim lighting.',
      };

      // Optional 3D studio render image via gemini-3.1-flash-lite-image
      let ai3DImageUrl: string | null = null;
      let imageError: string | null = null;

      try {
        const imageSource =
          dataUrl && dataUrl.startsWith('data:image/')
            ? dataUrl
            : snapshotDataUrl && snapshotDataUrl.startsWith('data:image/')
            ? snapshotDataUrl
            : null;

        const imgParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
        if (imageSource) {
          const match = imageSource.match(/^data:([^;]+);base64,(.+)$/);
          if (match && ALLOWED_AI_IMAGE_MIMES.has(match[1])) {
            imgParts.push({
              inlineData: {
                mimeType: match[1] || 'image/png',
                data: match[2],
              },
            });
          }
        }
        imgParts.push({
          text: `${blueprint.cadRenderPrompt} Convert the reference equipment/component into a clean 3D isometric CAD visualization for heavy mining technical training. Clean studio dark navy background #101B2D, sharp metallic edges, realistic hydraulic cylinders, no text watermarks.`,
        });

        const imgResponse = await withGeminiRetryAndTimeout(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite-image',
              contents: { parts: imgParts },
              config: {
                imageConfig: {
                  aspectRatio: '4:3',
                  imageSize: '1K',
                },
              },
            }),
          { maxRetries: 1, timeoutMs: 45_000 }
        );

        for (const part of imgResponse.candidates?.[0]?.content?.parts ?? []) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType ?? 'image/png';
            ai3DImageUrl = `data:${mime};base64,${part.inlineData.data}`;
          }
        }

        if (!ai3DImageUrl) {
          imageError = 'O modelo de imagem não retornou render 3D para este anexo.';
        }
      } catch (imgErr) {
        const classifiedImg = classifyGeminiError(imgErr);
        imageError = `${classifiedImg.message} A análise estrutural 3D foi preservada.`;
      }

      res.json({
        blueprint,
        ai3DImageUrl,
        imageError,
      });
    } catch (error) {
      const classified = classifyGeminiError(error);
      res.status(classified.status).json({
        error: classified.message,
        code: classified.code,
      });
    }
  });

  app.post('/api/ai/instructor-ask', aiEndpointLimiter.middleware, async (req, res) => {
    try {
      const user = resolveRequestUser(req);
      const appTokenRaw =
        (typeof req.query.appToken === 'string' ? req.query.appToken.trim() : '') ||
        String(req.header('x-app-scope-token') || '').trim();

      let authorized = Boolean(user);
      if (!authorized && appTokenRaw) {
        const scopePayload = verifyAppScopeToken(appTokenRaw);
        if (scopePayload) {
          const store = ensureStore();
          const appRec = store.apps.find((a) => String(a.id || '') === scopePayload.appId);
          if (appRec && isAppLive(appRec)) {
            authorized = true;
          }
        }
      }

      if (!authorized) {
        res.status(401).json({
          error: 'Sessão administrativa ou token de aplicativo publicado necessário para consultar o instrutor IA.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }

      const body = stripDangerousKeys(req.body || {}) as {
        question?: string;
        language?: string;
        equipment?: {
          manufacturer?: string;
          model?: string;
          category?: string;
          description?: string;
          operatingWeight?: string;
          enginePower?: string;
          hydraulicPressure?: string;
          subsystems?: Record<string, string>;
        };
        selectedComponent?: {
          componentId?: string;
          name?: string;
          technicalCode?: string;
          functionDesc?: string;
          locationDesc?: string;
          operationDesc?: string;
          characteristics?: string;
          possibleFailures?: string;
          inspectionProcedures?: string;
          attachments?: Array<{
            id?: string;
            title?: string;
            kind?: string;
            url?: string;
            description?: string;
          }>;
        } | null;
        components?: Array<{
          componentId?: string;
          name?: string;
          technicalCode?: string;
          functionDesc?: string;
          locationDesc?: string;
          operationDesc?: string;
          attachments?: Array<{
            id?: string;
            title?: string;
            kind?: string;
            url?: string;
            description?: string;
          }>;
        }>;
        activeTrainingStep?: {
          title?: string;
          instruction?: string;
          inspectionPoints?: string;
          componentName?: string;
        } | null;
      };

      const question = typeof body.question === 'string' ? body.question.trim().slice(0, 800) : '';
      if (!question) {
        res.status(400).json({ error: 'Informe a pergunta para o instrutor IA.' });
        return;
      }

      const lang = body.language === 'en' ? 'en' : 'pt-BR';
      const eqInfo = body.equipment || {};
      const componentsList = Array.isArray(body.components) ? body.components.slice(0, 40) : [];

      const systemInstruction = [
        'Você é o Instrutor Técnico de Mineração do sistema Lion Mining Training.',
        lang === 'en'
          ? 'Answer in clear, natural English suitable for spoken audio (2 to 4 concise sentences, no markdown bullets or asterisks).'
          : 'Responda em português brasileiro claro e natural, adequado para narração por voz (2 a 4 frases objetivas, sem asteriscos, listas markdown ou códigos técnicos desnecessários).',
        'REGRA CRÍTICA: Use apenas os dados reais cadastrados do equipamento, componentes e seus anexos (attachments) fornecidos no contexto.',
        'Nunca invente especificações numéricas, pressões, potências, códigos ou URLs/vídeos que não estejam em attachments.',
        'Se um dado técnico específico ou vídeo não estiver cadastrado, diga claramente que não foi cadastrado pelo instrutor.',
        'Quando o aluno perguntar onde fica ou pedir explicação sobre um componente listado, preencha targetComponentId com o componentId exato, explique com base nos dados reais e mencione se houver vídeo/manual cadastrado em attachments.',
        'Quando o aluno pedir para assistir ao vídeo ou abrir um manual/link/conteúdo de um componente (ex: "Quero assistir ao vídeo deste componente"), e houver item correspondente em attachments, preencha suggestedAction como "open_content", targetAttachmentId com o id exato do anexo e targetComponentId com o componentId.',
      ].join('\n');

      const promptPayload = JSON.stringify(
        {
          question,
          equipment: eqInfo,
          selectedComponent: body.selectedComponent || null,
          activeTrainingStep: body.activeTrainingStep || null,
          availableComponents: componentsList,
        },
        null,
        2
      );

      const ai = getGenAIClient();
      const response = await withGeminiRetryAndTimeout(
        () =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: promptPayload,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  answer: {
                    type: Type.STRING,
                    description: 'Resposta falada clara e objetiva para o aluno.',
                  },
                  targetComponentId: {
                    type: Type.STRING,
                    description: 'componentId exato de availableComponents caso a pergunta se refira a um componente específico, ou string vazia.',
                  },
                  targetAttachmentId: {
                    type: Type.STRING,
                    description: 'id exato de um item em attachments do componente selecionado/alvo para abrir ou recomendar, ou string vazia.',
                  },
                  suggestedAction: {
                    type: Type.STRING,
                    description: 'Uma de: none, highlight_component, show_inspection, open_content, rotate_start, rotate_stop, zoom_in, zoom_out',
                  },
                },
              },
            },
          }),
        { maxRetries: 1, timeoutMs: 25_000 }
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'O instrutor IA não retornou resposta para esta pergunta.',
          code: 'EMPTY_MODEL_RESPONSE',
        });
        return;
      }

      let parsed: {
        answer?: string;
        targetComponentId?: string;
        targetAttachmentId?: string;
        suggestedAction?: string;
      } = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = { answer: rawText, targetComponentId: '', targetAttachmentId: '', suggestedAction: 'none' };
      }

      const validActions = new Set([
        'none',
        'highlight_component',
        'show_inspection',
        'open_content',
        'rotate_start',
        'rotate_stop',
        'zoom_in',
        'zoom_out',
      ]);

      const targetComponentId =
        typeof parsed.targetComponentId === 'string' &&
        componentsList.some((c) => String(c.componentId || '') === parsed.targetComponentId)
          ? parsed.targetComponentId
          : '';

      const targetComponentObj =
        (targetComponentId &&
          componentsList.find((c) => String(c.componentId || '') === targetComponentId)) ||
        body.selectedComponent ||
        null;
      const targetAttachments = Array.isArray(targetComponentObj?.attachments)
        ? targetComponentObj.attachments
        : [];
      const targetAttachmentId =
        typeof parsed.targetAttachmentId === 'string' &&
        targetAttachments.some((a) => String(a.id || '') === parsed.targetAttachmentId)
          ? parsed.targetAttachmentId
          : '';

      res.json({
        ok: true,
        answer:
          typeof parsed.answer === 'string' && parsed.answer.trim()
            ? parsed.answer.trim()
            : 'Não encontrei detalhes suficientes para responder. Pode reformular sua pergunta?',
        targetComponentId,
        targetAttachmentId,
        suggestedAction:
          typeof parsed.suggestedAction === 'string' && validActions.has(parsed.suggestedAction)
            ? parsed.suggestedAction
            : targetAttachmentId
            ? 'open_content'
            : targetComponentId
            ? 'highlight_component'
            : 'none',
      });
    } catch (error) {
      const classified = classifyGeminiError(error);
      res.status(classified.status).json({
        error: classified.message,
        code: classified.code,
      });
    }
  });

  // ============================================================================
  // PER-APP REMOTE 3D MODEL LIBRARY TEST, SAVE, LIST & STREAM PROXY ROUTES
  // ============================================================================
  const findAppRecordBySlugOrId = (store: StoreData, keyRaw: string) => {
    const key = String(keyRaw || '').trim().toLowerCase();
    if (!key) return undefined;
    return store.apps.find(
      (a) => String(a.id || '').toLowerCase() === key || String(a.slug || '').toLowerCase() === key
    );
  };

  app.post('/api/models3d/remote-test', requireCentralAccess, async (req, res) => {
    try {
      const body = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
      const sourceType =
        typeof body.sourceType === 'string'
          ? (body.sourceType.trim() as 'auto' | 'google_drive' | 'json_manifest' | 'github' | 'direct_glb')
          : 'auto';
      const equipmentId = typeof body.equipmentId === 'string' ? body.equipmentId.trim() : undefined;

      const result = await listRemoteModels3DFromSource({
        sourceUrl,
        sourceType,
        equipmentId,
      });
      res.status(result.ok ? 200 : result.connectionStatus === 'auth_required' ? 200 : 400).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        connectionStatus: 'error',
        models: [],
        checkedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Erro ao testar URL da biblioteca 3D.',
      });
    }
  });

  app.patch('/api/apps/:id/model-library', requireCentralAccess, async (req: AuthenticatedRequest, res) => {
    try {
      const appKey = String(req.params.id || '').trim();
      const store = ensureStore();
      const idx = store.apps.findIndex(
        (a) =>
          String(a.id || '').toLowerCase() === appKey.toLowerCase() ||
          String(a.slug || '').toLowerCase() === appKey.toLowerCase()
      );
      if (idx < 0) {
        res.status(404).json({ error: 'Aplicativo individual não encontrado.' });
        return;
      }

      const existing = store.apps[idx];
      const user = req.authUser!;
      if (user.role !== 'admin') {
        const perms = getInstructorScope(user);
        if (!perms.canGenerateApps || String(existing.ownerId || '') !== user.id) {
          res.status(403).json({ error: 'Apenas administrador ou instrutor autorizado pode configurar a URL 3D deste aplicativo.' });
          return;
        }
      }

      const body = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      const boundEquipmentId = String(existing.targetId || '');
      const candidateConfig = body.model3DLibraryConfig ?? body;
      const sanitized = sanitizeModel3DLibraryConfig(
        candidateConfig,
        boundEquipmentId,
        `Biblioteca 3D · ${String(existing.shortName || existing.appName || boundEquipmentId)}`
      );

      if (!sanitized) {
        res.status(400).json({ error: 'Configuração de biblioteca 3D inválida.' });
        return;
      }

      if (sanitized.sourceUrl) {
        const urlCheck = await validateRemote3DSourceUrl(sanitized.sourceUrl);
        if (!urlCheck.valid) {
          res.status(400).json({ error: urlCheck.error || 'URL de origem inválida ou bloqueada.' });
          return;
        }
      }

      const now = new Date().toISOString();
      const updatedSnapshot =
        existing.publishedSnapshot && typeof existing.publishedSnapshot === 'object'
          ? {
              ...(existing.publishedSnapshot as Record<string, unknown>),
              model3DLibraryConfig: sanitized,
            }
          : existing.publishedSnapshot;

      const updated: Record<string, unknown> = {
        ...existing,
        model3DLibraryConfig: sanitized,
        publishedSnapshot: updatedSnapshot,
        updatedAt: now,
        lastEditedAt: now,
      };
      store.apps[idx] = updated;
      writeStore(store);

      if (githubStorageService.isConfigured()) {
        githubStorageService
          .syncStore({ ...store, usersSummary: getSafeUsersSummaryForGitHub() }, 'URL Biblioteca 3D por Aplicativo')
          .catch(() => {});
      }

      res.json({ ok: true, app: sanitizeAppForClient(updated), model3DLibraryConfig: sanitized });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao salvar URL da biblioteca 3D do aplicativo.',
      });
    }
  });

  app.post('/api/models3d/remote-list', async (req, res) => {
    try {
      const centralUser = resolveRequestUser(req);
      const isCentral =
        Boolean(centralUser) && (centralUser!.role === 'admin' || centralUser!.role === 'instructor');

      const body = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      const appSlugOrId = typeof body.appSlugOrId === 'string' ? body.appSlugOrId.trim() : '';
      const store = ensureStore();

      let targetSourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
      let targetSourceType =
        typeof body.sourceType === 'string'
          ? (body.sourceType.trim() as 'auto' | 'google_drive' | 'json_manifest' | 'github' | 'direct_glb')
          : 'auto';
      let targetEquipmentId = typeof body.equipmentId === 'string' ? body.equipmentId.trim() : undefined;

      if (appSlugOrId) {
        const appRec = findAppRecordBySlugOrId(store, appSlugOrId);
        if (!appRec) {
          res.status(404).json({ ok: false, models: [], error: 'Aplicativo individual não encontrado.' });
          return;
        }
        if (!isCentral && !isAppLive(appRec)) {
          res.status(403).json({ ok: false, models: [], error: 'Aplicativo não publicado ou expirado.' });
          return;
        }
        const snap =
          appRec.publishedSnapshot && typeof appRec.publishedSnapshot === 'object'
            ? (appRec.publishedSnapshot as Record<string, unknown>)
            : null;
        const appLibCfg = sanitizeModel3DLibraryConfig(
          snap?.model3DLibraryConfig ?? appRec.model3DLibraryConfig,
          String(appRec.targetId || '')
        );
        if (!isCentral || !targetSourceUrl) {
          targetSourceUrl = appLibCfg?.sourceUrl || '';
          targetSourceType = appLibCfg?.sourceType || 'auto';
          targetEquipmentId = String(appRec.targetId || '');
        }
      } else if (!isCentral) {
        res.status(401).json({
          ok: false,
          models: [],
          error: 'Identificador do aplicativo ou sessão administrativa necessário para consultar biblioteca 3D.',
        });
        return;
      }

      if (!targetSourceUrl) {
        res.json({
          ok: true,
          sourceType: 'json_manifest',
          connectionStatus: 'untested',
          models: [],
          checkedAt: new Date().toISOString(),
        });
        return;
      }

      const result = await listRemoteModels3DFromSource({
        sourceUrl: targetSourceUrl,
        sourceType: targetSourceType,
        equipmentId: targetEquipmentId,
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        connectionStatus: 'error',
        models: [],
        checkedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Erro ao listar modelos 3D remotos.',
      });
    }
  });

  const handleRemote3DProxy = async (req: express.Request, res: express.Response) => {
    try {
      const centralUser = resolveRequestUser(req);
      const isCentral =
        Boolean(centralUser) && (centralUser!.role === 'admin' || centralUser!.role === 'instructor');

      const body =
        req.method === 'POST' && req.body && typeof req.body === 'object'
          ? stripDangerousKeys(req.body as Record<string, unknown>)
          : {};
      const downloadUrl =
        typeof body.url === 'string'
          ? body.url.trim()
          : typeof req.query.url === 'string'
          ? req.query.url.trim()
          : '';
      const appSlugOrId =
        typeof body.appSlugOrId === 'string'
          ? body.appSlugOrId.trim()
          : typeof req.query.appSlugOrId === 'string'
          ? req.query.appSlugOrId.trim()
          : '';

      if (!downloadUrl) {
        res.status(400).json({ error: 'Parâmetro url ausente.' });
        return;
      }

      if (!isCentral) {
        if (!appSlugOrId) {
          res.status(401).json({ error: 'Identificador do aplicativo obrigatório para download remoto.' });
          return;
        }
        const store = ensureStore();
        const appRec = findAppRecordBySlugOrId(store, appSlugOrId);
        if (!appRec || !isAppLive(appRec)) {
          res.status(403).json({ error: 'Aplicativo não publicado ou indisponível.' });
          return;
        }
        const snap =
          appRec.publishedSnapshot && typeof appRec.publishedSnapshot === 'object'
            ? (appRec.publishedSnapshot as Record<string, unknown>)
            : null;
        const appLibCfg = sanitizeModel3DLibraryConfig(
          snap?.model3DLibraryConfig ?? appRec.model3DLibraryConfig,
          String(appRec.targetId || '')
        );
        if (!appLibCfg?.sourceUrl) {
          res.status(403).json({ error: 'Este aplicativo não possui biblioteca 3D remota configurada.' });
          return;
        }

        // Strict isolation: verify the requested file belongs to this app's configured sourceUrl
        const configuredCheck = await validateRemote3DSourceUrl(appLibCfg.sourceUrl);
        const requestedCheck = await validateRemote3DSourceUrl(downloadUrl);
        if (!configuredCheck.valid || !requestedCheck.valid || !configuredCheck.parsed || !requestedCheck.parsed) {
          res.status(400).json({ error: requestedCheck.error || 'URL remota inválida.' });
          return;
        }

        const sameExactUrl = downloadUrl === appLibCfg.sourceUrl;
        const sameOrigin = configuredCheck.parsed.origin === requestedCheck.parsed.origin;
        const isListedInAppCatalog = async (): Promise<boolean> => {
          const listing = await listRemoteModels3DFromSource({
            sourceUrl: appLibCfg.sourceUrl,
            sourceType: appLibCfg.sourceType,
            equipmentId: String(appRec.targetId || ''),
          });
          return listing.models.some((m) => m.downloadUrl === downloadUrl);
        };

        if (!sameExactUrl && !sameOrigin) {
          const listed = await isListedInAppCatalog();
          if (!listed) {
            res.status(403).json({
              error: 'Acesso bloqueado: o arquivo solicitado não pertence à biblioteca 3D configurada para este equipamento.',
            });
            return;
          }
        }
      }

      const maxBytes = 100 * 1024 * 1024;
      const upstream = await fetchValidatedRemoteBinaryStream({
        downloadUrl,
        maxBytes,
      });

      if (!upstream.ok || !upstream.response) {
        res.status(upstream.status || 400).json({ error: upstream.error || 'Falha ao obter arquivo 3D remoto.' });
        return;
      }

      res.setHeader('Content-Type', upstream.contentType || 'model/gltf-binary');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      if (upstream.contentLength) {
        res.setHeader('Content-Length', String(upstream.contentLength));
      }

      const reader = upstream.response.body?.getReader();
      if (!reader) {
        const buf = Buffer.from(await upstream.response.arrayBuffer());
        if (buf.byteLength > maxBytes) {
          res.status(413).json({ error: 'Arquivo 3D excede limite de 100 MB.' });
          return;
        }
        res.send(buf);
        return;
      }

      let totalRead = 0;
      let aborted = false;
      req.on('close', () => {
        aborted = true;
        reader.cancel().catch(() => {});
      });

      try {
        while (!aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalRead += value.byteLength;
          if (totalRead > maxBytes) {
            reader.cancel().catch(() => {});
            if (!res.headersSent) {
              res.status(413).json({ error: 'Arquivo 3D excede o limite de 100 MB.' });
            } else {
              res.destroy();
            }
            return;
          }
          if (!res.write(Buffer.from(value))) {
            await new Promise<void>((resolve) => res.once('drain', resolve));
          }
        }
        if (!aborted && !res.writableEnded) {
          res.end();
        }
      } catch (streamErr) {
        if (!res.headersSent) {
          res.status(502).json({
            error: streamErr instanceof Error ? streamErr.message : 'Erro durante transferência do arquivo 3D.',
          });
        } else if (!res.writableEnded) {
          res.destroy();
        }
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Erro interno ao transferir arquivo 3D remoto.',
        });
      }
    }
  };

  app.get('/api/models3d/remote-proxy', handleRemote3DProxy);
  app.post('/api/models3d/remote-proxy', handleRemote3DProxy);

  return app;
}

export function attachApiErrorHandlers(app: express.Express): void {
  // Never swallow unmatched /api/* routes into SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint de API não encontrado.' });
  });

  // Malformed JSON / oversized payload JSON error handler
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
      res.status(400).json({ error: 'Corpo JSON inválido ou malformado.' });
      return;
    }
    if (e?.type === 'entity.too.large' || e?.status === 413) {
      res.status(413).json({ error: 'Tamanho do payload excede o limite permitido.' });
      return;
    }
    if (req.path.startsWith('/api')) {
      res.status(500).json({ error: 'Erro interno inesperado no servidor de API.' });
      return;
    }
    next(err);
  });
}

async function startServer() {
  const app = createApiApp();
  attachApiErrorHandlers(app);

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled ? { hmr: false, ws: false } : { ws: { server: httpServer } }),
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
class ErrorOverlay extends HTMLElement {}
const sheetsMap = new Map();
function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
    }
    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).json({
          error: 'Build de produção não encontrado. Execute "npm run build" antes de iniciar o servidor.',
        });
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LION MINING TRAINING server running on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.LION_DISABLE_AUTOSTART !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
