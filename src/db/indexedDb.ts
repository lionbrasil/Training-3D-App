import {
  AuditLogEntry,
  EquipmentModel,
  SyncQueueItem,
  TechnicalCategory,
  TrainingContent,
} from '../types/mining';
import {
  INITIAL_CATEGORIES,
  INITIAL_EQUIPMENT,
  INITIAL_STARTER_CONTENTS,
} from '../constants/defaults';

const DB_NAME = 'lion_mining_db';
const DB_VERSION = 2;

const STORES = {
  CONTENTS: 'contents',
  EQUIPMENT: 'equipment',
  CATEGORIES: 'categories',
  SYNC_QUEUE: 'syncQueue',
  AUDIT_LOGS: 'auditLogs',
  OFFLINE_CACHE: 'offlineCache',
  ASSETS_3D_BLOB: 'assets3dBlob',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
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
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function putInStore<T>(storeName: string, item: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putManyInStore<T>(storeName: string, items: T[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearStore(storeName: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function initializeDatabase(): Promise<{
  contents: TrainingContent[];
  equipment: EquipmentModel[];
  categories: TechnicalCategory[];
  syncQueue: SyncQueueItem[];
  auditLogs: AuditLogEntry[];
}> {
  let [contents, equipment, categories, syncQueue, auditLogs] = await Promise.all([
    getAllFromStore<TrainingContent>(STORES.CONTENTS),
    getAllFromStore<EquipmentModel>(STORES.EQUIPMENT),
    getAllFromStore<TechnicalCategory>(STORES.CATEGORIES),
    getAllFromStore<SyncQueueItem>(STORES.SYNC_QUEUE),
    getAllFromStore<AuditLogEntry>(STORES.AUDIT_LOGS),
  ]);

  if (categories.length === 0) {
    categories = INITIAL_CATEGORIES;
    await putManyInStore(STORES.CATEGORIES, categories);
  }
  if (equipment.length === 0) {
    equipment = INITIAL_EQUIPMENT;
    await putManyInStore(STORES.EQUIPMENT, equipment);
  }
  if (contents.length === 0 && !localStorage.getItem('lion_mining_initialized')) {
    contents = INITIAL_STARTER_CONTENTS;
    await putManyInStore(STORES.CONTENTS, contents);
    localStorage.setItem('lion_mining_initialized', '1');
  }

  return {
    contents: contents.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    equipment: equipment.sort((a, b) => `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`)),
    categories: categories.sort((a, b) => a.order - b.order),
    syncQueue,
    auditLogs: auditLogs.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)),
  };
}

export async function saveContentLocal(content: TrainingContent): Promise<void> {
  await putInStore(STORES.CONTENTS, content);
}

export async function deleteContentLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.CONTENTS, id);
}

export async function saveEquipmentLocal(eq: EquipmentModel): Promise<void> {
  await putInStore(STORES.EQUIPMENT, eq);
}

export async function deleteEquipmentLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.EQUIPMENT, id);
}

export async function saveCategoryLocal(cat: TechnicalCategory): Promise<void> {
  await putInStore(STORES.CATEGORIES, cat);
}

export async function deleteCategoryLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.CATEGORIES, id);
}

export async function enqueueSyncOperation(item: SyncQueueItem): Promise<void> {
  await putInStore(STORES.SYNC_QUEUE, item);
}

export async function clearSyncQueue(): Promise<void> {
  await clearStore(STORES.SYNC_QUEUE);
}

export async function addAuditLogLocal(entry: AuditLogEntry): Promise<void> {
  await putInStore(STORES.AUDIT_LOGS, entry);
}

export async function cacheAssetOffline(key: string, dataUrl: string): Promise<void> {
  await putInStore(STORES.OFFLINE_CACHE, { key, dataUrl, cachedAt: new Date().toISOString() });
}

export async function getOfflineCachedAsset(key: string): Promise<string | null> {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction(STORES.OFFLINE_CACHE, 'readonly');
    const req = tx.objectStore(STORES.OFFLINE_CACHE).get(key);
    req.onsuccess = () => resolve(req.result?.dataUrl ?? null);
    req.onerror = () => resolve(null);
  });
}

async function replaceStoreContents<T>(storeName: string, items: T[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function replaceSyncedDataLocal(data: {
  contents?: TrainingContent[];
  equipment?: EquipmentModel[];
  categories?: TechnicalCategory[];
}): Promise<void> {
  if (data.contents) {
    await replaceStoreContents(STORES.CONTENTS, data.contents);
  }
  if (data.equipment) {
    await replaceStoreContents(STORES.EQUIPMENT, data.equipment);
  }
  if (data.categories) {
    await replaceStoreContents(STORES.CATEGORIES, data.categories);
  }
}

export async function fetchUrlAsDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  try {
    const response = await fetch(url);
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
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction(STORES.ASSETS_3D_BLOB, 'readonly');
    const req = tx.objectStore(STORES.ASSETS_3D_BLOB).get(id);
    req.onsuccess = () => resolve((req.result as StoredBinary3DAsset | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function deleteBinary3DAssetLocal(id: string): Promise<void> {
  await deleteFromStore(STORES.ASSETS_3D_BLOB, id);
}
