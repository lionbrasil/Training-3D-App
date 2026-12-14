import {
  AuditLogEntry,
  Equipment3DOverrideState,
  EquipmentModel,
  LibraryModel3DRecord,
  Model3DCategoryKey,
  SyncQueueItem,
  TechnicalCategory,
  TrainingContent,
} from '../types/mining';
import {
  HERO_MINING_IMAGE,
  INITIAL_CATEGORIES,
  INITIAL_EQUIPMENT,
  INITIAL_STARTER_CONTENTS,
} from '../constants/defaults';

const DB_NAME = 'lion_mining_db';
const DB_VERSION = 6;
const OPEN_TIMEOUT_MS = 3500;
const TX_TIMEOUT_MS = 4500;

const STORES = {
  CONTENTS: 'contents',
  EQUIPMENT: 'equipment',
  CATEGORIES: 'categories',
  MODELS_3D_LIBRARY: 'models3d',
  SYNC_QUEUE: 'syncQueue',
  AUDIT_LOGS: 'auditLogs',
  OFFLINE_CACHE: 'offlineCache',
  ASSETS_3D_BLOB: 'assets3dBlob',
  LIBRARY_META: 'libraryMeta',
  ISOLATED_BUNDLES: 'isolatedBundles',
  EQUIPMENT_3D_OVERRIDES: 'equipment3dOverrides',
} as const;

export interface LibraryCacheMetadata {
  key: 'central_library_meta';
  source: 'GitHub' | 'Cache Local' | 'Cache Offline IndexedDB' | 'Padrão Inicial' | 'Memória Temporária';
  lastUpdatedAt: string | null;
  lastSyncedAt: string | null;
  githubCommitSha?: string | null;
  githubConfigured?: boolean;
  lastError?: string | null;
}

export interface DatabaseInitResult {
  contents: TrainingContent[];
  equipment: EquipmentModel[];
  categories: TechnicalCategory[];
  models3d: LibraryModel3DRecord[];
  syncQueue: SyncQueueItem[];
  auditLogs: AuditLogEntry[];
  meta: LibraryCacheMetadata | null;
  storageEngine: 'indexeddb' | 'memory-fallback';
  diagnosticWarning?: string;
}

const MEMORY_META_LOCALSTORAGE_KEY = 'lion_mining_library_meta_v1';

// In-memory fallback stores if IndexedDB is blocked, disabled (private/iframe), or corrupted
const memoryStore = new Map<string, Map<string, unknown>>();
let activeDbInstance: IDBDatabase | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;
let usingMemoryFallback = false;

function getMemoryBucket(storeName: string): Map<string, unknown> {
  let bucket = memoryStore.get(storeName);
  if (!bucket) {
    bucket = new Map<string, unknown>();
    memoryStore.set(storeName, bucket);
  }
  return bucket;
}

function getKeyFieldForStore(storeName: string): string {
  if (storeName === STORES.OFFLINE_CACHE || storeName === STORES.LIBRARY_META) {
    return 'key';
  }
  if (storeName === STORES.ISOLATED_BUNDLES) {
    return 'slug';
  }
  if (storeName === STORES.EQUIPMENT_3D_OVERRIDES) {
    return 'equipmentId';
  }
  return 'id';
}

function hasValidRecordKey(item: unknown, keyField: string): item is Record<string, unknown> {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const val = (item as Record<string, unknown>)[keyField];
  return typeof val === 'string' && val.trim().length > 0;
}

export function sanitizeContentRecord(raw: unknown): TrainingContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id) return null;
  const now = new Date().toISOString();
  return {
    ...(obj as unknown as TrainingContent),
    id,
    title: typeof obj.title === 'string' ? obj.title : 'Treinamento Técnico',
    description: typeof obj.description === 'string' ? obj.description : '',
    manufacturer: typeof obj.manufacturer === 'string' ? obj.manufacturer : 'LION',
    equipmentModel: typeof obj.equipmentModel === 'string' ? obj.equipmentModel : 'Geral',
    categoryId: typeof obj.categoryId === 'string' ? obj.categoryId : 'cat-manuais',
    categoryName: typeof obj.categoryName === 'string' ? obj.categoryName : 'Manuais Técnicos',
    subcategory: typeof obj.subcategory === 'string' ? obj.subcategory : '',
    url: typeof obj.url === 'string' ? obj.url : '',
    linkOpenMode: obj.linkOpenMode === 'internal' ? 'internal' : 'external',
    coverImage: typeof obj.coverImage === 'string' ? obj.coverImage : '',
    relatedImage: typeof obj.relatedImage === 'string' ? obj.relatedImage : '',
    qrCodeImage: typeof obj.qrCodeImage === 'string' ? obj.qrCodeImage : '',
    qrCodePayload: typeof obj.qrCodePayload === 'string' ? obj.qrCodePayload : '',
    videoUrl: typeof obj.videoUrl === 'string' ? obj.videoUrl : '',
    keywords: Array.isArray(obj.keywords)
      ? obj.keywords.filter((k): k is string => typeof k === 'string')
      : [],
    attachments: Array.isArray(obj.attachments) ? obj.attachments : [],
    isFavorite: Boolean(obj.isFavorite),
    isOfflineAvailable: Boolean(obj.isOfflineAvailable),
    accessLevel: obj.accessLevel === 'restricted' ? 'restricted' : 'public',
    createdBy: typeof obj.createdBy === 'string' ? obj.createdBy : 'Sistema',
    createdByRole: typeof obj.createdByRole === 'string' ? (obj.createdByRole as TrainingContent['createdByRole']) : 'admin',
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
    syncStatus:
      obj.syncStatus === 'pending' || obj.syncStatus === 'conflict' || obj.syncStatus === 'synced'
        ? obj.syncStatus
        : 'synced',
  };
}

export function sanitizeEquipmentRecord(raw: unknown): EquipmentModel | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id) return null;
  return {
    ...(obj as unknown as EquipmentModel),
    id,
    manufacturer: typeof obj.manufacturer === 'string' ? obj.manufacturer : 'LION',
    model: typeof obj.model === 'string' ? obj.model : 'Equipamento',
    category: typeof obj.category === 'string' ? obj.category : 'Equipamento de Mineração',
    model3DType:
      obj.model3DType === 'haul_truck' || obj.model3DType === 'hydraulic_unit'
        ? obj.model3DType
        : 'excavator',
    image: typeof obj.image === 'string' && obj.image ? obj.image : HERO_MINING_IMAGE,
    operatingWeight: typeof obj.operatingWeight === 'string' ? obj.operatingWeight : 'Não cadastrado',
    enginePower: typeof obj.enginePower === 'string' ? obj.enginePower : 'Não cadastrado',
    bucketOrPayload: typeof obj.bucketOrPayload === 'string' ? obj.bucketOrPayload : 'Não cadastrado',
    hydraulicPressure: typeof obj.hydraulicPressure === 'string' ? obj.hydraulicPressure : 'Não cadastrado',
    description: typeof obj.description === 'string' ? obj.description : '',
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : new Date().toISOString(),
  };
}

export function sanitizeCategoryRecord(raw: unknown): TechnicalCategory | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id) return null;
  return {
    ...(obj as unknown as TechnicalCategory),
    id,
    name: typeof obj.name === 'string' ? obj.name : 'Categoria Técnica',
    description: typeof obj.description === 'string' ? obj.description : '',
    iconKey: typeof obj.iconKey === 'string' ? obj.iconKey : 'layers',
    order: typeof obj.order === 'number' && Number.isFinite(obj.order) ? obj.order : 99,
  };
}

function sanitizeSyncQueueRecord(raw: unknown): SyncQueueItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const entityId = typeof obj.entityId === 'string' ? obj.entityId.trim() : '';
  if (!id || !entityId) return null;
  return {
    id,
    entityType:
      obj.entityType === 'equipment' || obj.entityType === 'category' ? obj.entityType : 'content',
    operation: obj.operation === 'delete' ? 'delete' : 'upsert',
    entityId,
    payload: obj.payload,
    queuedAt: typeof obj.queuedAt === 'string' ? obj.queuedAt : new Date().toISOString(),
  };
}

function sanitizeAuditLogRecord(raw: unknown): AuditLogEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id) return null;
  return {
    id,
    action: typeof obj.action === 'string' ? obj.action : 'Ação',
    targetTitle: typeof obj.targetTitle === 'string' ? obj.targetTitle : '',
    actorName: typeof obj.actorName === 'string' ? obj.actorName : 'Sistema',
    actorRole: typeof obj.actorRole === 'string' ? (obj.actorRole as AuditLogEntry['actorRole']) : 'admin',
    timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : new Date().toISOString(),
  };
}

const VALID_MODEL_CATS = new Set<Model3DCategoryKey>([
  'excavators',
  'trucks',
  'engines',
  'hydraulic-systems',
  'electrical-systems',
  'general',
]);

export function sanitizeLibraryModel3DRecord(raw: unknown): LibraryModel3DRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id) return null;
  const fmtRaw = typeof obj.format === 'string' ? obj.format.toLowerCase().trim() : 'glb';
  const format: LibraryModel3DRecord['format'] =
    fmtRaw === 'gltf' || fmtRaw === 'obj' || fmtRaw === 'stl' ? fmtRaw : 'glb';
  const catRaw = typeof obj.category === 'string' ? (obj.category.trim() as Model3DCategoryKey) : 'general';
  const category: Model3DCategoryKey = VALID_MODEL_CATS.has(catRaw) ? catRaw : 'general';
  const now = new Date().toISOString();
  return {
    id,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Modelo 3D',
    category,
    equipmentId: typeof obj.equipmentId === 'string' ? obj.equipmentId : undefined,
    equipmentModel: typeof obj.equipmentModel === 'string' ? obj.equipmentModel : undefined,
    format,
    sizeBytes: typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) ? obj.sizeBytes : 0,
    fileName: typeof obj.fileName === 'string' ? obj.fileName : `${id}.${format}`,
    fileServerUrl: typeof obj.fileServerUrl === 'string' ? obj.fileServerUrl : undefined,
    fileDataUrl: typeof obj.fileDataUrl === 'string' ? obj.fileDataUrl : undefined,
    thumbnailDataUrl: typeof obj.thumbnailDataUrl === 'string' ? obj.thumbnailDataUrl : undefined,
    sha256: typeof obj.sha256 === 'string' ? obj.sha256 : undefined,
    meshCount: typeof obj.meshCount === 'number' ? obj.meshCount : undefined,
    isSingleMesh: typeof obj.isSingleMesh === 'boolean' ? obj.isSingleMesh : undefined,
    version: typeof obj.version === 'number' && obj.version > 0 ? obj.version : 1,
    offlineCached: Boolean(obj.offlineCached),
    notes: typeof obj.notes === 'string' ? obj.notes : undefined,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
  };
}

export function resetIndexedDbConnection(): void {
  if (activeDbInstance) {
    try {
      activeDbInstance.close();
    } catch {
      // ignore close errors
    }
    activeDbInstance = null;
  }
  dbPromise = null;
  usingMemoryFallback = false;
}

function ensureAllObjectStores(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(STORES.CONTENTS)) {
    const store = db.createObjectStore(STORES.CONTENTS, { keyPath: 'id' });
    store.createIndex('manufacturer', 'manufacturer', { unique: false });
    store.createIndex('equipmentModel', 'equipmentModel', { unique: false });
    store.createIndex('categoryId', 'categoryId', { unique: false });
  }
  if (!db.objectStoreNames.contains(STORES.EQUIPMENT)) {
    const store = db.createObjectStore(STORES.EQUIPMENT, { keyPath: 'id' });
    store.createIndex('manufacturer', 'manufacturer', { unique: false });
  }
  if (!db.objectStoreNames.contains(STORES.CATEGORIES)) {
    db.createObjectStore(STORES.CATEGORIES, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORES.MODELS_3D_LIBRARY)) {
    const store = db.createObjectStore(STORES.MODELS_3D_LIBRARY, { keyPath: 'id' });
    store.createIndex('category', 'category', { unique: false });
    store.createIndex('equipmentId', 'equipmentId', { unique: false });
  }
  if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
    db.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORES.AUDIT_LOGS)) {
    db.createObjectStore(STORES.AUDIT_LOGS, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORES.OFFLINE_CACHE)) {
    db.createObjectStore(STORES.OFFLINE_CACHE, { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains(STORES.ASSETS_3D_BLOB)) {
    db.createObjectStore(STORES.ASSETS_3D_BLOB, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORES.LIBRARY_META)) {
    db.createObjectStore(STORES.LIBRARY_META, { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains(STORES.ISOLATED_BUNDLES)) {
    const store = db.createObjectStore(STORES.ISOLATED_BUNDLES, { keyPath: 'slug' });
    store.createIndex('appId', 'appId', { unique: false });
  }
  if (!db.objectStoreNames.contains(STORES.EQUIPMENT_3D_OVERRIDES)) {
    db.createObjectStore(STORES.EQUIPMENT_3D_OVERRIDES, { keyPath: 'equipmentId' });
  }
}

function openDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    usingMemoryFallback = true;
    return Promise.reject(new Error('IndexedDB indisponível neste ambiente.'));
  }
  if (activeDbInstance) {
    return Promise.resolve(activeDbInstance);
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(openTimer);
      dbPromise = null;
      reject(err instanceof Error ? err : new Error(String(err || 'Falha ao abrir IndexedDB.')));
    };

    const openTimer = setTimeout(() => {
      finishReject(new Error('Tempo limite excedido ao abrir IndexedDB local (timeout/bloqueio).'));
    }, OPEN_TIMEOUT_MS);

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (syncErr) {
      finishReject(syncErr);
      return;
    }

    request.onupgradeneeded = () => {
      try {
        const db = request.result;
        ensureAllObjectStores(db);
        const upgradeTx = request.transaction;
        if (upgradeTx) {
          upgradeTx.onabort = () => {
            finishReject(upgradeTx.error || new Error('Migração do IndexedDB abortada.'));
          };
          upgradeTx.onerror = () => {
            finishReject(upgradeTx.error || new Error('Erro durante migração do IndexedDB.'));
          };
        }
      } catch (upgradeErr) {
        finishReject(upgradeErr);
      }
    };

    request.onblocked = () => {
      // Close any existing handle held by this tab and fail fast if other tab refuses to close
      if (activeDbInstance) {
        try {
          activeDbInstance.close();
        } catch {
          // ignore
        }
        activeDbInstance = null;
      }
      setTimeout(() => {
        if (!settled) {
          finishReject(new Error('Conexão ao IndexedDB bloqueada por outra aba ou atualização pendente.'));
        }
      }, 1500);
    };

    request.onsuccess = () => {
      if (settled) {
        try {
          request.result.close();
        } catch {
          // ignore
        }
        return;
      }
      settled = true;
      clearTimeout(openTimer);
      const db = request.result;
      activeDbInstance = db;
      usingMemoryFallback = false;

      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        if (activeDbInstance === db) {
          activeDbInstance = null;
        }
        dbPromise = null;
      };

      db.onclose = () => {
        if (activeDbInstance === db) {
          activeDbInstance = null;
        }
        dbPromise = null;
      };

      resolve(db);
    };

    request.onerror = () => {
      finishReject(request.error || new Error('Erro ao abrir banco IndexedDB local.'));
    };
  });

  return dbPromise;
}

async function runReadTransaction<T>(
  storeName: string,
  executor: (store: IDBObjectStore, finish: (val: T) => void, fail: (err: unknown) => void) => void,
  memoryFallback: () => T
): Promise<T> {
  if (usingMemoryFallback) {
    return memoryFallback();
  }
  try {
    const db = await openDB();
    if (!db.objectStoreNames.contains(storeName)) {
      return memoryFallback();
    }
    return await new Promise<T>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`Tempo limite na leitura de "${storeName}".`));
      }, TX_TIMEOUT_MS);

      const safeResolve = (val: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const safeReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };

      try {
        const tx = db.transaction(storeName, 'readonly');
        tx.onabort = () => safeReject(tx.error || new Error(`Transação de leitura abortada (${storeName}).`));
        tx.onerror = () => safeReject(tx.error || new Error(`Erro na transação de leitura (${storeName}).`));
        const store = tx.objectStore(storeName);
        executor(store, safeResolve, safeReject);
      } catch (err) {
        safeReject(err);
      }
    });
  } catch {
    usingMemoryFallback = true;
    return memoryFallback();
  }
}

async function runWriteTransaction(
  storeName: string,
  executor: (store: IDBObjectStore) => void,
  memorySync: () => void
): Promise<void> {
  // Always keep memory fallback mirror updated so offline/fallback reads remain consistent
  memorySync();

  if (usingMemoryFallback) {
    return;
  }
  try {
    const db = await openDB();
    if (!db.objectStoreNames.contains(storeName)) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`Tempo limite na gravação em "${storeName}".`));
      }, TX_TIMEOUT_MS);

      const safeResolve = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const safeReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };

      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.oncomplete = () => safeResolve();
        tx.onabort = () => safeReject(tx.error || new Error(`Transação de gravação abortada (${storeName}).`));
        tx.onerror = () => safeReject(tx.error || new Error(`Erro na transação de gravação (${storeName}).`));
        const store = tx.objectStore(storeName);
        executor(store);
      } catch (err) {
        safeReject(err);
      }
    });
  } catch {
    usingMemoryFallback = true;
  }
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  return runReadTransaction<T[]>(
    storeName,
    (store, finish, fail) => {
      const req = store.getAll();
      req.onsuccess = () => finish(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => fail(req.error);
    },
    () => Array.from(getMemoryBucket(storeName).values()) as T[]
  );
}

async function putInStore<T>(storeName: string, item: T): Promise<void> {
  const keyField = getKeyFieldForStore(storeName);
  if (!hasValidRecordKey(item, keyField)) {
    return;
  }
  const keyValue = String(item[keyField]).trim();
  await runWriteTransaction(
    storeName,
    (store) => {
      store.put(item);
    },
    () => {
      getMemoryBucket(storeName).set(keyValue, item);
    }
  );
}

async function putManyInStore<T>(storeName: string, items: T[]): Promise<void> {
  const keyField = getKeyFieldForStore(storeName);
  const deduped = new Map<string, T>();
  for (const item of items) {
    if (!hasValidRecordKey(item, keyField)) continue;
    deduped.set(String(item[keyField]).trim(), item);
  }
  if (deduped.size === 0) return;

  await runWriteTransaction(
    storeName,
    (store) => {
      for (const item of deduped.values()) {
        try {
          store.put(item);
        } catch {
          // Skip invalid item without aborting remaining valid records
        }
      }
    },
    () => {
      const bucket = getMemoryBucket(storeName);
      for (const [k, v] of deduped.entries()) {
        bucket.set(k, v);
      }
    }
  );
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return;
  await runWriteTransaction(
    storeName,
    (store) => {
      store.delete(cleanKey);
    },
    () => {
      getMemoryBucket(storeName).delete(cleanKey);
    }
  );
}

async function clearStore(storeName: string): Promise<void> {
  await runWriteTransaction(
    storeName,
    (store) => {
      store.clear();
    },
    () => {
      getMemoryBucket(storeName).clear();
    }
  );
}

export async function getLibraryCacheMeta(): Promise<LibraryCacheMetadata | null> {
  const fromIdb = await runReadTransaction<LibraryCacheMetadata | null>(
    STORES.LIBRARY_META,
    (store, finish) => {
      const req = store.get('central_library_meta');
      req.onsuccess = () => finish((req.result as LibraryCacheMetadata | undefined) ?? null);
      req.onerror = () => finish(null);
    },
    () => (getMemoryBucket(STORES.LIBRARY_META).get('central_library_meta') as LibraryCacheMetadata | undefined) ?? null
  );
  if (fromIdb) return fromIdb;

  try {
    const raw = localStorage.getItem(MEMORY_META_LOCALSTORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LibraryCacheMetadata;
  } catch {
    return null;
  }
}

export async function saveLibraryCacheMeta(
  patch: Partial<Omit<LibraryCacheMetadata, 'key'>>
): Promise<LibraryCacheMetadata> {
  const prev = await getLibraryCacheMeta();
  const next: LibraryCacheMetadata = {
    key: 'central_library_meta',
    source: patch.source ?? prev?.source ?? 'Cache Local',
    lastUpdatedAt: patch.lastUpdatedAt !== undefined ? patch.lastUpdatedAt : (prev?.lastUpdatedAt ?? new Date().toISOString()),
    lastSyncedAt: patch.lastSyncedAt !== undefined ? patch.lastSyncedAt : (prev?.lastSyncedAt ?? null),
    githubCommitSha: patch.githubCommitSha !== undefined ? patch.githubCommitSha : (prev?.githubCommitSha ?? null),
    githubConfigured: patch.githubConfigured !== undefined ? patch.githubConfigured : prev?.githubConfigured,
    lastError: patch.lastError !== undefined ? patch.lastError : prev?.lastError,
  };
  await putInStore(STORES.LIBRARY_META, next);
  try {
    localStorage.setItem(MEMORY_META_LOCALSTORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota failures
  }
  return next;
}

export async function initializeDatabase(): Promise<DatabaseInitResult> {
  let diagnosticWarning: string | undefined;

  try {
    // Explicitly test open first so usingMemoryFallback reflects true state before parallel reads
    await openDB();
  } catch (err) {
    usingMemoryFallback = true;
    diagnosticWarning =
      err instanceof Error
        ? err.message
        : 'IndexedDB indisponível ou bloqueado; operando em cache de memória local.';
  }

  const [rawContents, rawEquipment, rawCategories, rawModels3d, rawSyncQueue, rawAuditLogs, meta] =
    await Promise.all([
      getAllFromStore<unknown>(STORES.CONTENTS),
      getAllFromStore<unknown>(STORES.EQUIPMENT),
      getAllFromStore<unknown>(STORES.CATEGORIES),
      getAllFromStore<unknown>(STORES.MODELS_3D_LIBRARY),
      getAllFromStore<unknown>(STORES.SYNC_QUEUE),
      getAllFromStore<unknown>(STORES.AUDIT_LOGS),
      getLibraryCacheMeta(),
    ]);

  let contents = rawContents
    .map(sanitizeContentRecord)
    .filter((item): item is TrainingContent => item !== null);
  let equipment = rawEquipment
    .map(sanitizeEquipmentRecord)
    .filter((item): item is EquipmentModel => item !== null);
  let categories = rawCategories
    .map(sanitizeCategoryRecord)
    .filter((item): item is TechnicalCategory => item !== null);
  let models3d = rawModels3d
    .map(sanitizeLibraryModel3DRecord)
    .filter((item): item is LibraryModel3DRecord => item !== null);
  const syncQueue = rawSyncQueue
    .map(sanitizeSyncQueueRecord)
    .filter((item): item is SyncQueueItem => item !== null);
  const auditLogs = rawAuditLogs
    .map(sanitizeAuditLogRecord)
    .filter((item): item is AuditLogEntry => item !== null);

  // Deduplicate in case corrupted entries existed
  const dedupById = <T extends { id: string }>(arr: T[]): T[] => {
    const m = new Map<string, T>();
    for (const item of arr) {
      m.set(item.id, item);
    }
    return Array.from(m.values());
  };

  contents = dedupById(contents);
  equipment = dedupById(equipment);
  categories = dedupById(categories);
  models3d = dedupById(models3d);

  if (categories.length === 0) {
    categories = INITIAL_CATEGORIES;
    await putManyInStore(STORES.CATEGORIES, categories);
  }
  if (equipment.length === 0) {
    equipment = INITIAL_EQUIPMENT;
    await putManyInStore(STORES.EQUIPMENT, equipment);
  }
  if (contents.length === 0 && !safeGetLocalStorageFlag('lion_mining_initialized')) {
    contents = INITIAL_STARTER_CONTENTS;
    await putManyInStore(STORES.CONTENTS, contents);
    safeSetLocalStorageFlag('lion_mining_initialized', '1');
  }

  // Mirror sanitized data into memory fallback bucket so fallback transitions stay lossless
  for (const c of contents) getMemoryBucket(STORES.CONTENTS).set(c.id, c);
  for (const e of equipment) getMemoryBucket(STORES.EQUIPMENT).set(e.id, e);
  for (const cat of categories) getMemoryBucket(STORES.CATEGORIES).set(cat.id, cat);
  for (const m of models3d) getMemoryBucket(STORES.MODELS_3D_LIBRARY).set(m.id, m);
  for (const q of syncQueue) getMemoryBucket(STORES.SYNC_QUEUE).set(q.id, q);
  for (const l of auditLogs) getMemoryBucket(STORES.AUDIT_LOGS).set(l.id, l);

  return {
    contents: contents.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)),
    equipment: equipment.sort((a, b) =>
      `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`)
    ),
    categories: categories.sort((a, b) => a.order - b.order),
    models3d: models3d.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)),
    syncQueue,
    auditLogs: auditLogs.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)),
    meta,
    storageEngine: usingMemoryFallback ? 'memory-fallback' : 'indexeddb',
    diagnosticWarning,
  };
}

function safeGetLocalStorageFlag(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetLocalStorageFlag(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore
  }
}

export async function saveContentLocal(content: TrainingContent): Promise<void> {
  const clean = sanitizeContentRecord(content);
  if (!clean) return;
  await putInStore(STORES.CONTENTS, clean);
}

export async function deleteContentLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.CONTENTS, id);
}

export async function saveEquipmentLocal(eq: EquipmentModel): Promise<void> {
  const clean = sanitizeEquipmentRecord(eq);
  if (!clean) return;
  await putInStore(STORES.EQUIPMENT, clean);
}

export async function deleteEquipmentLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.EQUIPMENT, id);
}

export async function saveCategoryLocal(cat: TechnicalCategory): Promise<void> {
  const clean = sanitizeCategoryRecord(cat);
  if (!clean) return;
  await putInStore(STORES.CATEGORIES, clean);
}

export async function deleteCategoryLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.CATEGORIES, id);
}

export async function enqueueSyncOperation(item: SyncQueueItem): Promise<void> {
  const clean = sanitizeSyncQueueRecord(item);
  if (!clean) return;
  await putInStore(STORES.SYNC_QUEUE, clean);
}

export async function clearSyncQueue(): Promise<void> {
  await clearStore(STORES.SYNC_QUEUE);
}

export async function addAuditLogLocal(entry: AuditLogEntry): Promise<void> {
  const clean = sanitizeAuditLogRecord(entry);
  if (!clean) return;
  await putInStore(STORES.AUDIT_LOGS, clean);
}

export async function cacheAssetOffline(key: string, dataUrl: string): Promise<void> {
  if (!key || !dataUrl) return;
  await putInStore(STORES.OFFLINE_CACHE, { key, dataUrl, cachedAt: new Date().toISOString() });
}

export async function getOfflineCachedAsset(key: string): Promise<string | null> {
  return runReadTransaction<string | null>(
    STORES.OFFLINE_CACHE,
    (store, finish) => {
      const req = store.get(key);
      req.onsuccess = () => finish(req.result?.dataUrl ?? null);
      req.onerror = () => finish(null);
    },
    () => {
      const found = getMemoryBucket(STORES.OFFLINE_CACHE).get(key) as { dataUrl?: string } | undefined;
      return found?.dataUrl ?? null;
    }
  );
}

async function replaceStoreContents<T>(storeName: string, items: T[]): Promise<void> {
  const keyField = getKeyFieldForStore(storeName);
  const deduped = new Map<string, T>();
  for (const item of items) {
    if (!hasValidRecordKey(item, keyField)) continue;
    deduped.set(String(item[keyField]).trim(), item);
  }

  await runWriteTransaction(
    storeName,
    (store) => {
      store.clear();
      for (const item of deduped.values()) {
        try {
          store.put(item);
        } catch {
          // Guard against malformed single records aborting the whole store sync
        }
      }
    },
    () => {
      const bucket = getMemoryBucket(storeName);
      bucket.clear();
      for (const [k, v] of deduped.entries()) {
        bucket.set(k, v);
      }
    }
  );
}

export async function replaceSyncedDataLocal(
  data: {
    contents?: TrainingContent[];
    equipment?: EquipmentModel[];
    categories?: TechnicalCategory[];
  },
  options: { preservePending?: boolean } = {}
): Promise<void> {
  let pendingQueue: SyncQueueItem[] = [];
  if (options.preservePending) {
    const rawQueue = await getAllFromStore<unknown>(STORES.SYNC_QUEUE);
    pendingQueue = rawQueue
      .map(sanitizeSyncQueueRecord)
      .filter((item): item is SyncQueueItem => item !== null);
  }

  const mergeWithPending = <T extends { id: string }>(
    incoming: T[],
    existing: T[],
    entityType: SyncQueueItem['entityType']
  ): T[] => {
    const map = new Map<string, T>();
    for (const item of incoming) {
      map.set(item.id, item);
    }
    if (!options.preservePending || pendingQueue.length === 0) {
      return Array.from(map.values());
    }
    const existingById = new Map(existing.map((e) => [e.id, e]));
    for (const q of pendingQueue) {
      if (q.entityType !== entityType) continue;
      if (q.operation === 'delete') {
        map.delete(q.entityId);
      } else if (q.operation === 'upsert') {
        const localCopy = existingById.get(q.entityId) || (q.payload as T | undefined);
        if (localCopy && typeof localCopy === 'object' && localCopy.id) {
          map.set(q.entityId, localCopy);
        }
      }
    }
    return Array.from(map.values());
  };

  if (data.contents) {
    const cleanIncoming = data.contents
      .map(sanitizeContentRecord)
      .filter((c): c is TrainingContent => c !== null);
    const existingContents = options.preservePending
      ? (await getAllFromStore<unknown>(STORES.CONTENTS))
          .map(sanitizeContentRecord)
          .filter((c): c is TrainingContent => c !== null)
      : [];
    await replaceStoreContents(
      STORES.CONTENTS,
      mergeWithPending(cleanIncoming, existingContents, 'content')
    );
  }
  if (data.equipment) {
    const cleanIncoming = data.equipment
      .map(sanitizeEquipmentRecord)
      .filter((e): e is EquipmentModel => e !== null);
    const existingEquipment = options.preservePending
      ? (await getAllFromStore<unknown>(STORES.EQUIPMENT))
          .map(sanitizeEquipmentRecord)
          .filter((e): e is EquipmentModel => e !== null)
      : [];
    await replaceStoreContents(
      STORES.EQUIPMENT,
      mergeWithPending(cleanIncoming, existingEquipment, 'equipment')
    );
  }
  if (data.categories) {
    const cleanIncoming = data.categories
      .map(sanitizeCategoryRecord)
      .filter((c): c is TechnicalCategory => c !== null);
    const existingCategories = options.preservePending
      ? (await getAllFromStore<unknown>(STORES.CATEGORIES))
          .map(sanitizeCategoryRecord)
          .filter((c): c is TechnicalCategory => c !== null)
      : [];
    await replaceStoreContents(
      STORES.CATEGORIES,
      mergeWithPending(cleanIncoming, existingCategories, 'category')
    );
  }
}

export async function fetchUrlAsDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export interface StoredBinary3DAsset {
  id: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  size: number;
  savedAt: string;
}

export async function saveBinary3DAssetLocal(record: StoredBinary3DAsset): Promise<void> {
  await putInStore(STORES.ASSETS_3D_BLOB, record);
}

export async function getBinary3DAssetLocal(id: string): Promise<StoredBinary3DAsset | null> {
  return runReadTransaction<StoredBinary3DAsset | null>(
    STORES.ASSETS_3D_BLOB,
    (store, finish) => {
      const req = store.get(id);
      req.onsuccess = () => finish((req.result as StoredBinary3DAsset | undefined) ?? null);
      req.onerror = () => finish(null);
    },
    () => (getMemoryBucket(STORES.ASSETS_3D_BLOB).get(id) as StoredBinary3DAsset | undefined) ?? null
  );
}

export async function deleteBinary3DAssetLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.ASSETS_3D_BLOB, id);
}

export async function getAllBinary3DAssetIdsLocal(): Promise<string[]> {
  return runReadTransaction<string[]>(
    STORES.ASSETS_3D_BLOB,
    (store, finish) => {
      const req = store.getAllKeys();
      req.onsuccess = () =>
        finish(Array.isArray(req.result) ? req.result.map((k) => String(k)) : []);
      req.onerror = () => finish([]);
    },
    () => Array.from(getMemoryBucket(STORES.ASSETS_3D_BLOB).keys())
  );
}

export async function listLibraryModels3DLocal(): Promise<LibraryModel3DRecord[]> {
  const raw = await getAllFromStore<unknown>(STORES.MODELS_3D_LIBRARY);
  return raw
    .map(sanitizeLibraryModel3DRecord)
    .filter((item): item is LibraryModel3DRecord => item !== null)
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
}

export async function saveLibraryModel3DLocal(record: LibraryModel3DRecord): Promise<void> {
  const clean = sanitizeLibraryModel3DRecord(record);
  if (!clean) return;
  await putInStore(STORES.MODELS_3D_LIBRARY, clean);
}

export async function deleteLibraryModel3DLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.MODELS_3D_LIBRARY, id);
}

export async function replaceLibraryModels3DLocal(items: LibraryModel3DRecord[]): Promise<void> {
  const clean = items
    .map(sanitizeLibraryModel3DRecord)
    .filter((m): m is LibraryModel3DRecord => m !== null);
  await replaceStoreContents(STORES.MODELS_3D_LIBRARY, clean);
}

export interface StoredIsolatedAppBundle {
  slug: string;
  appId: string;
  bundle: unknown;
  savedAt: string;
}

export async function saveIsolatedAppBundleLocal(
  slug: string,
  appId: string,
  bundle: unknown
): Promise<void> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return;
  const record: StoredIsolatedAppBundle = {
    slug: cleanSlug,
    appId: appId.trim() || cleanSlug,
    bundle,
    savedAt: new Date().toISOString(),
  };
  await putInStore(STORES.ISOLATED_BUNDLES, record);
}

export async function getIsolatedAppBundleLocal<T = unknown>(
  slugOrId: string
): Promise<T | null> {
  const key = slugOrId.trim().toLowerCase();
  if (!key) return null;
  const all = await getAllFromStore<StoredIsolatedAppBundle>(STORES.ISOLATED_BUNDLES);
  const found = all.find(
    (entry) =>
      entry &&
      (String(entry.slug || '').toLowerCase() === key ||
        String(entry.appId || '').toLowerCase() === key)
  );
  return found && found.bundle ? (found.bundle as T) : null;
}

export async function listIsolatedAppBundlesLocal(): Promise<StoredIsolatedAppBundle[]> {
  const all = await getAllFromStore<StoredIsolatedAppBundle>(STORES.ISOLATED_BUNDLES);
  return all.filter((entry) => Boolean(entry && entry.slug && entry.bundle));
}

export async function getEquipment3DOverrideLocal(
  equipmentId: string
): Promise<Equipment3DOverrideState | null> {
  const cleanId = equipmentId.trim();
  if (!cleanId) return null;
  return runReadTransaction<Equipment3DOverrideState | null>(
    STORES.EQUIPMENT_3D_OVERRIDES,
    (store, finish) => {
      const req = store.get(cleanId);
      req.onsuccess = () => finish((req.result as Equipment3DOverrideState | undefined) ?? null);
      req.onerror = () => finish(null);
    },
    () =>
      (getMemoryBucket(STORES.EQUIPMENT_3D_OVERRIDES).get(cleanId) as
        | Equipment3DOverrideState
        | undefined) ?? null
  );
}

export async function saveEquipment3DOverrideLocal(
  state: Equipment3DOverrideState
): Promise<void> {
  if (!state || !state.equipmentId.trim()) return;
  await putInStore(STORES.EQUIPMENT_3D_OVERRIDES, {
    ...state,
    equipmentId: state.equipmentId.trim(),
    updatedAt: state.updatedAt || new Date().toISOString(),
  });
}

export async function deleteEquipment3DOverrideLocal(equipmentId: string): Promise<void> {
  const cleanId = equipmentId.trim();
  if (!cleanId) return;
  await deleteFromStore(STORES.EQUIPMENT_3D_OVERRIDES, cleanId);
}

export async function getAllEquipment3DOverridesLocal(): Promise<Equipment3DOverrideState[]> {
  return getAllFromStore<Equipment3DOverrideState>(STORES.EQUIPMENT_3D_OVERRIDES);
}

export interface StorageQuotaStatus {
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  supported: boolean;
}

export async function requestPersistentStorageAndEstimate(): Promise<StorageQuotaStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { persisted: false, usageBytes: 0, quotaBytes: 0, supported: false };
  }
  let persisted = false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && typeof navigator.storage.persist === 'function') {
      persisted = await navigator.storage.persist();
    }
  } catch {
    persisted = false;
  }

  let usageBytes = 0;
  let quotaBytes = 0;
  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      usageBytes = Number(est.usage || 0);
      quotaBytes = Number(est.quota || 0);
    }
  } catch {
    // ignore estimate errors
  }

  return {
    persisted,
    usageBytes,
    quotaBytes,
    supported: true,
  };
}

export const CACHE_3D_MODELS_NAME = 'lion-mining-3d-cache-v1';

function build3DCacheRequestKey(assetId: string): string {
  const safeId = encodeURIComponent(assetId.trim());
  return `/offline-3d-models/${safeId}.glb`;
}

export async function save3DModelToCacheStorage(params: {
  id: string;
  blob: Blob;
  fileName: string;
  mimeType?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;
  try {
    const cache = await window.caches.open(CACHE_3D_MODELS_NAME);
    const key = build3DCacheRequestKey(params.id);
    const response = new Response(params.blob, {
      status: 200,
      headers: {
        'Content-Type': params.mimeType || 'model/gltf-binary',
        'Content-Length': String(params.blob.size),
        'X-Lion-File-Name': encodeURIComponent(params.fileName || 'model.glb'),
        'X-Lion-Cached-At': new Date().toISOString(),
      },
    });
    await cache.put(key, response);
    return true;
  } catch {
    return false;
  }
}

export async function get3DModelFromCacheStorage(
  assetId: string
): Promise<{ blob: Blob; fileName: string; mimeType: string } | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(CACHE_3D_MODELS_NAME);
    const match = await cache.match(build3DCacheRequestKey(assetId));
    if (!match) return null;
    const blob = await match.blob();
    if (!blob || blob.size <= 0) return null;
    const rawName = match.headers.get('X-Lion-File-Name') || `${assetId}.glb`;
    let fileName = rawName;
    try {
      fileName = decodeURIComponent(rawName);
    } catch {
      fileName = rawName;
    }
    return {
      blob,
      fileName,
      mimeType: match.headers.get('Content-Type') || 'model/gltf-binary',
    };
  } catch {
    return null;
  }
}

export async function delete3DModelFromCacheStorage(assetId: string): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(CACHE_3D_MODELS_NAME);
    await cache.delete(build3DCacheRequestKey(assetId));
  } catch {
    // ignore cache cleanup error
  }
}

export interface StorageQuotaCheckResult {
  ok: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  availableBytes: number;
  requiredBytes: number;
  reason?: string;
}

export async function checkStorageQuotaForFile(
  requiredBytes: number
): Promise<StorageQuotaCheckResult> {
  const status = await requestPersistentStorageAndEstimate();
  if (!status.supported || status.quotaBytes <= 0) {
    return {
      ok: true,
      persisted: status.persisted,
      usageBytes: status.usageBytes,
      quotaBytes: status.quotaBytes,
      availableBytes: Number.MAX_SAFE_INTEGER,
      requiredBytes,
    };
  }
  const availableBytes = Math.max(0, status.quotaBytes - status.usageBytes);
  // Reserve 15% safety headroom alongside the file size
  const neededWithHeadroom = Math.round(Math.max(0, requiredBytes) * 1.15);
  if (requiredBytes > 0 && availableBytes < neededWithHeadroom) {
    const reqMb = (requiredBytes / (1024 * 1024)).toFixed(1);
    const availMb = (availableBytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      persisted: status.persisted,
      usageBytes: status.usageBytes,
      quotaBytes: status.quotaBytes,
      availableBytes,
      requiredBytes,
      reason: `Espaço insuficiente no dispositivo: o modelo requer ~${reqMb} MB, mas há ${availMb} MB disponíveis no armazenamento local. Exclua modelos antigos não utilizados.`,
    };
  }
  return {
    ok: true,
    persisted: status.persisted,
    usageBytes: status.usageBytes,
    quotaBytes: status.quotaBytes,
    availableBytes,
    requiredBytes,
  };
}


