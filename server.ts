import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { githubStorageService } from './server/services/github/github-storage';
import {
  DeletedTombstone,
  GitHubBackupMetadata,
  GitHubBackupSnapshot,
  GitHubCollectionName,
  GitHubStorageError,
  StoreSnapshotPayload,
} from './server/services/github/types';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const ASSETS_3D_DIR = path.join(DATA_DIR, 'assets3d');
const LOCAL_BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const STORE_PATH = path.join(DATA_DIR, 'lion_mining_store.json');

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
  auditLogs: Record<string, unknown>[];
  apps: Record<string, unknown>[];
  appAccessLogs: Record<string, unknown>[];
  appCustomization?: Record<string, unknown>;
  deletedIds: string[];
  deletedEntries: DeletedTombstone[];
  lastSyncedAt: string;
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
  if (!fs.existsSync(LOCAL_BACKUPS_DIR)) {
    fs.mkdirSync(LOCAL_BACKUPS_DIR, { recursive: true });
  }
  const now = new Date().toISOString();
  const safeSlug = String(label || 'backup')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'local';
  const id = `loc-${Date.now()}-${safeSlug}`;
  const cleanApps = store.apps.map((a) => {
    const { accessPinInput: _drop, ...safe } = a;
    return safe;
  });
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
  const target = path.resolve(LOCAL_BACKUPS_DIR, `${id}.json`);
  if (!target.startsWith(LOCAL_BACKUPS_DIR + path.sep)) {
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
  if (!fs.existsSync(LOCAL_BACKUPS_DIR)) return [];
  const files = fs.readdirSync(LOCAL_BACKUPS_DIR).filter((f) => f.endsWith('.json'));
  const items: GitHubBackupMetadata[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(LOCAL_BACKUPS_DIR, file), 'utf8')) as Partial<GitHubBackupSnapshot>;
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
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(backupId)) return null;
  const target = path.resolve(LOCAL_BACKUPS_DIR, `${backupId}.json`);
  if (!target.startsWith(LOCAL_BACKUPS_DIR + path.sep) || !fs.existsSync(target)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8')) as GitHubBackupSnapshot;
  } catch {
    return null;
  }
}

function sanitizeAppForClient(record: Record<string, unknown>): Record<string, unknown> {
  const { accessPinHash, accessPinSalt, accessPinInput: _pinInput, ...rest } = record;
  return {
    ...rest,
    hasAccessPin: Boolean(accessPinHash && accessPinSalt) || Boolean(record.hasAccessPin),
  };
}

function hashAppPin(pin: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyAppPinHash(pin: string, salt: string, hash: string): boolean {
  try {
    const derived = crypto.scryptSync(pin, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const empty: StoreData = {
      contents: [],
      equipment: [],
      categories: [],
      auditLogs: [],
      apps: [],
      appAccessLogs: [],
      deletedIds: [],
      deletedEntries: [],
      lastSyncedAt: new Date().toISOString(),
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(empty, null, 2), 'utf8');
    return empty;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const deletedEntries = mergeDeletedEntries(
      Array.isArray(parsed.deletedEntries) ? parsed.deletedEntries : [],
      Array.isArray(parsed.deletedIds) ? parsed.deletedIds : []
    );
    return {
      contents: Array.isArray(parsed.contents) ? parsed.contents : [],
      equipment: Array.isArray(parsed.equipment) ? parsed.equipment : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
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
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const normalizedDeleted = mergeDeletedEntries(data.deletedEntries, data.deletedIds);
  const cleanPayload: StoreData = {
    ...data,
    deletedEntries: normalizedDeleted,
    deletedIds: normalizedDeleted.map((d) => d.id),
  };
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cleanPayload, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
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

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '50mb' }));

  const pinVerifyLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 10,
    message: 'Muitas tentativas de PIN. Aguarde alguns minutos antes de tentar novamente.',
    keyFn: (req) => `${req.ip || 'unknown'}:${String(req.params.id || '')}`,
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

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      textModel: 'gemini-4-hydrogen',
      imageModel: 'gemini-nano-banana-2.1',
    });
  });

  app.post(
    '/api/assets3d/upload',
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

        if (!fs.existsSync(ASSETS_3D_DIR)) {
          fs.mkdirSync(ASSETS_3D_DIR, { recursive: true });
        }
        const storedName = `${rawAssetId}_${safeBase}`;
        const resolved = path.resolve(ASSETS_3D_DIR, storedName);
        if (!resolved.startsWith(ASSETS_3D_DIR + path.sep)) {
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

  app.get('/api/assets3d/:filename', (req, res) => {
    try {
      const safeName = sanitizeAssetFilename(String(req.params.filename || ''));
      const resolved = path.resolve(ASSETS_3D_DIR, safeName);
      if (!resolved.startsWith(ASSETS_3D_DIR + path.sep)) {
        res.status(403).json({ error: 'Caminho inválido.' });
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
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(resolved);
    } catch {
      res.status(500).json({ error: 'Erro ao servir arquivo 3D.' });
    }
  });

  app.get('/api/pwa-manifest', (req, res) => {
    const scopeType = req.query.scopeType === 'category' ? 'category' : req.query.scopeType === 'equipment' ? 'equipment' : 'global';
    const targetId = typeof req.query.targetId === 'string' ? req.query.targetId.slice(0, 120) : '';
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
        : 'Aplicativo técnico dedicado online e offline para equipamentos de mineração.';
    const themeColor =
      typeof req.query.themeColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.query.themeColor)
        ? req.query.themeColor
        : '#101B2D';

    const contentIds =
      typeof req.query.contentIds === 'string'
        ? req.query.contentIds.replace(/[^a-zA-Z0-9_,-]/g, '').slice(0, 1200)
        : '';
    const eqData =
      typeof req.query.eqData === 'string'
        ? req.query.eqData.replace(/[^a-zA-Z0-9_,:;-]/g, '').slice(0, 600)
        : '';

    const rawSlug =
      typeof req.query.slug === 'string'
        ? req.query.slug
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 48)
        : '';

    const startParams = new URLSearchParams();
    if (!rawSlug) {
      if (scopeType === 'equipment' && targetId) {
        startParams.set('appScope', 'equipment');
        startParams.set('equipmentId', targetId);
      } else if (scopeType === 'category' && targetId) {
        startParams.set('appScope', 'category');
        startParams.set('categoryId', targetId);
      }
      if (scopeType !== 'global' && targetId) {
        startParams.set('appName', appName);
        startParams.set('shortName', shortName);
        if (contentIds) {
          startParams.set('contentIds', contentIds);
        }
        if (scopeType === 'equipment' && eqData) {
          startParams.set('eqData', eqData);
        }
      }
    }
    const startUrl = rawSlug
      ? `/apps/${encodeURIComponent(rawSlug)}`
      : startParams.toString()
      ? `/?${startParams.toString()}`
      : '/';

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
        {
          src: '/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/pwa-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/pwa-maskable-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    });
  });

  app.get('/api/library', async (_req, res) => {
    let store = ensureStore();
    if (isStoreEffectivelyEmpty(store) && githubStorageService.isConfigured()) {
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
        // Keep local cache available cleanly if GitHub pull temporarily fails
      }
    }
    res.json({
      ...store,
      apps: store.apps.map(sanitizeAppForClient),
    });
  });

  app.get('/api/apps', (_req, res) => {
    const store = ensureStore();
    res.json({
      apps: store.apps.map(sanitizeAppForClient),
      accessLogs: store.appAccessLogs,
      deletedIds: store.deletedIds,
    });
  });

  app.get('/api/apps/:slugOrId', (req, res) => {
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
    res.json({ app: sanitizeAppForClient(found) });
  });

  app.post('/api/apps', (req, res) => {
    try {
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

      const cleanSlug = rawSlug
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      if (!cleanSlug) {
        res.status(400).json({ error: 'Slug inválido para o aplicativo.' });
        return;
      }

      const store = ensureStore();
      const existingIdx = store.apps.findIndex((a) => String(a.id) === id);
      const existing = existingIdx >= 0 ? store.apps[existingIdx] : undefined;

      const accessPinInput = incoming.accessPinInput;
      let accessPinHash = existing?.accessPinHash as string | undefined;
      let accessPinSalt = existing?.accessPinSalt as string | undefined;

      if (typeof accessPinInput === 'string' && accessPinInput.trim()) {
        const cleanPin = accessPinInput.trim();
        if (cleanPin.length < 4 || cleanPin.length > 32) {
          res.status(400).json({ error: 'O código PIN deve possuir entre 4 e 32 caracteres.' });
          return;
        }
        const hashed = hashAppPin(cleanPin);
        accessPinSalt = hashed.salt;
        accessPinHash = hashed.hash;
      } else if (incoming.hasAccessPin === false) {
        accessPinHash = undefined;
        accessPinSalt = undefined;
      }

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

      const scopeType =
        incoming.scopeType === 'equipment' || incoming.scopeType === 'category' || incoming.scopeType === 'content'
          ? incoming.scopeType
          : (existing?.scopeType ?? 'equipment');

      const accessMode =
        incoming.accessMode === 'public' || incoming.accessMode === 'private' || incoming.accessMode === 'restricted'
          ? incoming.accessMode
          : (existing?.accessMode ?? 'public');

      const now = new Date().toISOString();
      const record: Record<string, unknown> = {
        id,
        slug: cleanSlug,
        scopeType,
        targetId: typeof incoming.targetId === 'string' ? incoming.targetId.slice(0, 120) : (existing?.targetId ?? ''),
        targetLabel: typeof incoming.targetLabel === 'string' ? incoming.targetLabel.slice(0, 120) : (existing?.targetLabel ?? appName),
        appName,
        shortName: typeof incoming.shortName === 'string' ? incoming.shortName.trim().slice(0, 12) : (existing?.shortName ?? 'Lion App'),
        subtitle: typeof incoming.subtitle === 'string' ? incoming.subtitle.trim().slice(0, 120) : (existing?.subtitle ?? 'Technical Training Application'),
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
        enabledSections: Array.isArray(incoming.enabledSections)
          ? incoming.enabledSections.filter((s): s is string => typeof s === 'string').slice(0, 20)
          : existing?.enabledSections,
        externalLinks: sanitizedLinks,
        version: typeof incoming.version === 'number' && Number.isFinite(incoming.version) && incoming.version > 0
          ? incoming.version
          : (typeof existing?.version === 'number' ? existing.version : 1),
        published: typeof incoming.published === 'boolean' ? incoming.published : (typeof existing?.published === 'boolean' ? existing.published : true),
        accessMode,
        allowedRoles: Array.isArray(incoming.allowedRoles)
          ? incoming.allowedRoles.filter((r): r is string => ['admin', 'instructor', 'student', 'visitor'].includes(String(r)))
          : (existing?.allowedRoles ?? ['admin', 'instructor', 'student', 'visitor']),
        expiresAt: typeof incoming.expiresAt === 'string' ? incoming.expiresAt.slice(0, 40) : existing?.expiresAt,
        librarySyncVersion: typeof incoming.librarySyncVersion === 'string' ? incoming.librarySyncVersion.slice(0, 40) : existing?.librarySyncVersion,
        shareUrl: typeof incoming.shareUrl === 'string' && isValidSafeHttpUrl(incoming.shareUrl) ? incoming.shareUrl.slice(0, 500) : existing?.shareUrl,
        qrCodeImage: typeof incoming.qrCodeImage === 'string' && incoming.qrCodeImage.startsWith('data:image/') ? incoming.qrCodeImage.slice(0, 300_000) : (existing?.qrCodeImage ?? ''),
        createdBy: typeof existing?.createdBy === 'string' ? existing.createdBy : (typeof incoming.createdBy === 'string' ? incoming.createdBy.slice(0, 80) : 'Administrador'),
        createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : now,
        accessPinHash,
        accessPinSalt,
        hasAccessPin: Boolean(accessPinHash && accessPinSalt),
        accessCount: typeof existing?.accessCount === 'number' ? existing.accessCount : 0,
        lastAccessedAt: existing?.lastAccessedAt,
        updatedAt: now,
      };

      if (existingIdx >= 0) {
        store.apps[existingIdx] = record;
      } else {
        store.apps.unshift(record);
      }

      // Remove from tombstones if same ID was intentionally recreated
      store.deletedEntries = store.deletedEntries.filter((d) => d.id !== id);
      store.deletedIds = store.deletedEntries.map((d) => d.id);

      writeStore(store);

      if (githubStorageService.isConfigured()) {
        githubStorageService.syncStore(store, String(record.createdBy || 'App Builder')).catch(() => {
          // Local store preserved; manual/next sync reconciles
        });
      }

      res.json({ ok: true, app: sanitizeAppForClient(record) });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro ao salvar aplicativo no servidor.',
      });
    }
  });

  app.delete('/api/apps/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const store = ensureStore();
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
      userRole: typeof body.userRole === 'string' ? body.userRole.slice(0, 24) : 'visitor',
      actorName: typeof body.actorName === 'string' ? body.actorName.slice(0, 80) : 'Usuário de Campo',
      accessedAt: now,
    };

    store.appAccessLogs = [logEntry, ...store.appAccessLogs].slice(0, 300);
    writeStore(store);
    res.json({ ok: true, accessCount: nextCount, log: logEntry });
  });

  app.post('/api/apps/:id/verify-access', pinVerifyLimiter.middleware, (req, res) => {
    const id = String(req.params.id || '').trim();
    const body = (req.body || {}) as { pin?: string };
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    const store = ensureStore();
    const appRec = store.apps.find((a) => String(a.id) === id || String(a.slug) === id);
    if (!appRec) {
      res.status(404).json({ ok: false, error: 'Aplicativo não encontrado.' });
      return;
    }

    if (typeof appRec.expiresAt === 'string' && appRec.expiresAt.trim()) {
      const expiry = Date.parse(appRec.expiresAt);
      if (!Number.isNaN(expiry) && Date.now() > expiry) {
        res.status(403).json({ ok: false, error: 'O link de acesso deste aplicativo expirou.' });
        return;
      }
    }

    const hash = typeof appRec.accessPinHash === 'string' ? appRec.accessPinHash : '';
    const salt = typeof appRec.accessPinSalt === 'string' ? appRec.accessPinSalt : '';
    if (hash && salt) {
      if (!pin || !verifyAppPinHash(pin, salt, hash)) {
        res.status(401).json({ ok: false, error: 'Código PIN incorreto ou não autorizado.' });
        return;
      }
    }

    pinVerifyLimiter.reset(`${req.ip || 'unknown'}:${id}`);
    res.json({ ok: true });
  });

  app.post('/api/sync', async (req, res) => {
    try {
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

      // Merge contents with conflict resolution by updatedAt timestamp + tombstone enforcement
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

      // Merge equipment with conflict resolution by updatedAt timestamp + tombstone enforcement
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

      // Merge categories (respecting deletedIds tombstones so deleted categories never resurrect)
      const catMap = new Map<string, Record<string, unknown>>();
      for (const item of store.categories) {
        const id = String(item.id || '');
        if (id && !isTombstoned(id, item)) catMap.set(id, item);
      }
      for (const incoming of Array.isArray(categories) ? categories : []) {
        if (!incoming || typeof incoming !== 'object') continue;
        const id = String(incoming.id || '');
        if (id && !isTombstoned(id, incoming)) catMap.set(id, incoming);
      }

      // Merge appCustomization by updatedAt timestamp
      const cleanIncomingCustom = sanitizeCustomizationPayload(appCustomization);
      let mergedCustom = store.appCustomization;
      if (cleanIncomingCustom) {
        const existingCustomTs = Date.parse(String(store.appCustomization?.updatedAt || '')) || 0;
        const incomingCustomTs = Date.parse(String(cleanIncomingCustom.updatedAt || '')) || 0;
        if (!mergedCustom || incomingCustomTs >= existingCustomTs) {
          mergedCustom = cleanIncomingCustom;
        }
      }

      // Merge audit logs (latest 300)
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
        auditLogs: mergedLogs,
        apps: store.apps,
        appAccessLogs: store.appAccessLogs,
        appCustomization: mergedCustom,
        deletedEntries: mergedTombstones,
        deletedIds: mergedTombstones.map((d) => d.id),
        lastSyncedAt: new Date().toISOString(),
      };

      writeStore(updated);

      let githubSync: { synced: boolean; updatedFiles?: string[]; error?: string } = {
        synced: false,
      };
      if (githubStorageService.isConfigured()) {
        try {
          const ghRes = await githubStorageService.syncStore(updated, 'Sincronização Plataforma');
          updated = {
            ...updated,
            ...ghRes.merged,
            auditLogs: updated.auditLogs,
            deletedEntries: ghRes.merged.deletedEntries || updated.deletedEntries,
            deletedIds: ghRes.merged.deletedIds || updated.deletedIds,
            lastSyncedAt: ghRes.merged.lastSyncedAt,
          };
          writeStore(updated);
          githubSync = {
            synced: true,
            updatedFiles: ghRes.summary.updatedFiles,
          };
        } catch (ghErr) {
          githubSync = {
            synced: false,
            error: ghErr instanceof Error ? ghErr.message : 'Falha ao espelhar alterações no GitHub.',
          };
        }
      }

      res.json({
        ...updated,
        apps: updated.apps.map(sanitizeAppForClient),
        conflicts,
        githubSync,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erro interno ao sincronizar biblioteca.',
      });
    }
  });

  // ============================================================================
  // GITHUB PERSISTENCE, VERSIONING & BACKUP/RESTORE ROUTES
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

  app.get('/api/github/status', (_req, res) => {
    const status = githubStorageService.getStatus();
    const localBackups = listLocalBackupSnapshots();
    res.json({
      ...status,
      localBackupCount: localBackups.length,
    });
  });

  app.post('/api/github/health', async (_req, res) => {
    const health = await githubStorageService.healthCheck();
    res.status(health.ok ? 200 : health.configured ? 502 : 200).json(health);
  });

  app.post('/api/github/initialize', githubWriteLimiter.middleware, async (req, res) => {
    try {
      const store = ensureStore();
      const actor = typeof req.body?.actor === 'string' ? req.body.actor.slice(0, 80) : 'Administrador';
      const result = await githubStorageService.initialize(store, actor);
      res.json({ ok: true, ...result });
    } catch (err) {
      handleGitHubRouteError(res, err);
    }
  });

  app.post('/api/github/sync', githubWriteLimiter.middleware, async (req, res) => {
    try {
      const store = ensureStore();
      const actor = typeof req.body?.actor === 'string' ? req.body.actor.slice(0, 80) : 'Sincronização Manual';
      const result = await githubStorageService.syncStore(store, actor);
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

  app.get('/api/github/records/:collection', async (req, res) => {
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

  app.post('/api/github/records/:collection', githubWriteLimiter.middleware, async (req, res) => {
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

  app.put('/api/github/records/:collection/:id', githubWriteLimiter.middleware, async (req, res) => {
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

  app.delete('/api/github/records/:collection/:id', githubWriteLimiter.middleware, async (req, res) => {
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

  app.get('/api/github/history', async (req, res) => {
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

  app.get('/api/github/backups', async (_req, res) => {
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

  app.post('/api/github/backups', githubWriteLimiter.middleware, async (req, res) => {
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

  app.post('/api/github/backups/restore', githubWriteLimiter.middleware, async (req, res) => {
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

  app.get('/api/backups/export', (_req, res) => {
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

  app.post('/api/images/generate', aiEndpointLimiter.middleware, async (req, res) => {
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
            model: 'gemini-nano-banana-2.1',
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

  app.post('/api/3d/generate-from-attachment', aiEndpointLimiter.middleware, async (req, res) => {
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

      // Optional 3D studio render image via gemini-nano-banana-2.1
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
              model: 'gemini-nano-banana-2.1',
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

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
