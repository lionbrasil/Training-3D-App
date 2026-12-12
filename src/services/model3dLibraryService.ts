import {
  deleteBinary3DAssetLocal,
  deleteLibraryModel3DLocal,
  getBinary3DAssetLocal,
  listLibraryModels3DLocal,
  replaceLibraryModels3DLocal,
  saveBinary3DAssetLocal,
  saveLibraryModel3DLocal,
} from '../db/indexedDb';
import {
  LibraryModel3DRecord,
  Model3DAsset,
  Model3DCategoryKey,
} from '../types/mining';
import { parseJsonResponseSafe, validateUploadedFile } from '../utils/security';
import { buildAppAssetUrl, buildAuthHeaders } from './authService';

export const MODEL_3D_CATEGORIES: Array<{ key: Model3DCategoryKey; label: string }> = [
  { key: 'excavators', label: 'Escavadeiras' },
  { key: 'trucks', label: 'Caminhões' },
  { key: 'engines', label: 'Motores' },
  { key: 'hydraulic-systems', label: 'Sistemas Hidráulicos' },
  { key: 'electrical-systems', label: 'Sistemas Elétricos' },
  { key: 'general', label: 'Geral' },
];

export function inferModel3DCategory(text = ''): Model3DCategoryKey {
  const hay = text.toLowerCase();
  if (hay.includes('truck') || hay.includes('caminh') || hay.includes('haul')) {
    return 'trucks';
  }
  if (hay.includes('engine') || hay.includes('motor') || hay.includes('diesel')) {
    return 'engines';
  }
  if (hay.includes('hydraul') || hay.includes('hidraul') || hay.includes('bomba') || hay.includes('cilindro')) {
    return 'hydraulic-systems';
  }
  if (hay.includes('electr') || hay.includes('eletr') || hay.includes('painel') || hay.includes('sensor')) {
    return 'electrical-systems';
  }
  if (hay.includes('excav') || hay.includes('escav') || hay.includes('ex5600') || hay.includes('ex2600') || hay.includes('ex1200')) {
    return 'excavators';
  }
  return 'general';
}

export function inferModel3DFormat(fileName: string): LibraryModel3DRecord['format'] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.gltf')) return 'gltf';
  if (lower.endsWith('.obj')) return 'obj';
  if (lower.endsWith('.stl')) return 'stl';
  return 'glb';
}

export async function computeBufferSha256(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic fingerprint if crypto.subtle unavailable in non-HTTPS test contexts
  const bytes = new Uint8Array(buffer);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv32-${bytes.length}-${(h >>> 0).toString(16)}`;
}

export function checkDuplicateLibraryModel(
  existing: LibraryModel3DRecord[],
  sha256: string,
  fileName: string,
  sizeBytes: number,
  equipmentId?: string
): LibraryModel3DRecord | null {
  for (const m of existing) {
    if (sha256 && m.sha256 && m.sha256 === sha256) {
      if (!equipmentId || !m.equipmentId || m.equipmentId === equipmentId) {
        return m;
      }
    }
    if (
      m.fileName.toLowerCase() === fileName.toLowerCase() &&
      m.sizeBytes === sizeBytes &&
      (!equipmentId || m.equipmentId === equipmentId)
    ) {
      return m;
    }
  }
  return null;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toEquipmentModel3DAsset(model: LibraryModel3DRecord): Model3DAsset {
  return {
    id: model.id,
    name: model.name,
    sourceKind: model.format,
    fileName: model.fileName,
    fileSize: model.sizeBytes,
    fileServerUrl: model.fileServerUrl,
    fileDataUrl: model.fileDataUrl,
    hasLocalBlob: Boolean(model.offlineCached),
    attachedImages: model.thumbnailDataUrl
      ? [
          {
            id: `thumb-${model.id}`,
            name: `${model.name}.png`,
            mimeType: 'image/png',
            dataUrl: model.thumbnailDataUrl,
            addedAt: model.updatedAt,
          },
        ]
      : [],
    createdAt: model.createdAt,
  };
}

export async function listLibraryModels3D(
  seedRemote?: LibraryModel3DRecord[]
): Promise<LibraryModel3DRecord[]> {
  const local = await listLibraryModels3DLocal();
  let remoteList: LibraryModel3DRecord[] = Array.isArray(seedRemote) ? seedRemote : [];

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const res = await fetch('/api/models3d', {
        credentials: 'include',
        headers: buildAuthHeaders(),
      });
      if (res.ok) {
        const data = await parseJsonResponseSafe<{ models?: LibraryModel3DRecord[] }>(res);
        if (Array.isArray(data.models)) {
          remoteList = data.models;
        }
      }
    } catch {
      // Offline or unauthenticated: fallback smoothly to IndexedDB local cache
    }
  }

  const merged = new Map<string, LibraryModel3DRecord>();
  for (const item of [...local, ...remoteList]) {
    if (!item || !item.id) continue;
    const prev = merged.get(item.id);
    if (!prev) {
      merged.set(item.id, item);
    } else {
      const prevTs = Date.parse(prev.updatedAt) || 0;
      const nextTs = Date.parse(item.updatedAt) || 0;
      const chosen = nextTs >= prevTs ? item : prev;
      merged.set(item.id, {
        ...chosen,
        offlineCached: Boolean(prev.offlineCached || item.offlineCached),
        thumbnailDataUrl: chosen.thumbnailDataUrl || prev.thumbnailDataUrl || item.thumbnailDataUrl,
      });
    }
  }

  const result = Array.from(merged.values()).sort(
    (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
  );
  if (remoteList.length > 0 && result.length > 0) {
    await replaceLibraryModels3DLocal(result).catch(() => {});
  }
  return result;
}

export async function uploadAndRegisterLibraryModel3D(params: {
  file: File;
  name: string;
  category: Model3DCategoryKey;
  equipmentId?: string;
  equipmentModel?: string;
  notes?: string;
  thumbnailDataUrl?: string;
  existingModels?: LibraryModel3DRecord[];
}): Promise<LibraryModel3DRecord> {
  const check = validateUploadedFile(params.file, '3d');
  if (!check.ok) {
    throw new Error(check.error || 'Arquivo 3D inválido.');
  }

  const buffer = await params.file.arrayBuffer();
  const sha256 = await computeBufferSha256(buffer);
  const currentList = params.existingModels ?? (await listLibraryModels3DLocal());
  const duplicate = checkDuplicateLibraryModel(
    currentList,
    sha256,
    params.file.name,
    params.file.size,
    params.equipmentId
  );
  if (duplicate) {
    throw new Error(
      `Modelo duplicado detectado: "${duplicate.name}" (${duplicate.fileName}) já está salvo na Biblioteca 3D.`
    );
  }

  const format = inferModel3DFormat(params.file.name);
  const id = `m3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  // Save binary locally in IndexedDB right away so offline viewing works immediately
  await saveBinary3DAssetLocal({
    id,
    blob: new Blob([buffer], { type: params.file.type || 'application/octet-stream' }),
    fileName: params.file.name,
    mimeType: params.file.type || 'application/octet-stream',
    size: params.file.size,
    savedAt: now,
  });

  let fileServerUrl: string | undefined;
  let storedFileName = params.file.name;

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const uploadRes = await fetch('/api/assets3d/upload', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({
          'Content-Type': 'application/octet-stream',
          'x-asset-id': id,
          'x-file-name': encodeURIComponent(params.file.name),
        }),
        body: buffer,
      });
      if (uploadRes.ok) {
        const upData = await parseJsonResponseSafe<{
          fileName?: string;
          fileServerUrl?: string;
        }>(uploadRes);
        if (upData.fileServerUrl) {
          fileServerUrl = upData.fileServerUrl;
        }
        if (upData.fileName) {
          storedFileName = upData.fileName;
        }
      }
    } catch {
      // Offline upload fallback kept in IndexedDB
    }
  }

  let record: LibraryModel3DRecord = {
    id,
    name: params.name.trim() || params.file.name.replace(/\.[^/.]+$/, ''),
    category: params.category || inferModel3DCategory(`${params.name} ${params.equipmentModel || ''}`),
    equipmentId: params.equipmentId,
    equipmentModel: params.equipmentModel,
    format,
    sizeBytes: params.file.size,
    fileName: storedFileName,
    fileServerUrl,
    thumbnailDataUrl: params.thumbnailDataUrl,
    sha256,
    version: 1,
    offlineCached: true,
    notes: params.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const regRes = await fetch('/api/models3d', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(record),
      });
      if (regRes.status === 409) {
        const errBody = await parseJsonResponseSafe<{ error?: string }>(regRes).catch(() => ({ error: undefined }));
        throw new Error(errBody.error || 'Modelo duplicado já cadastrado no servidor.');
      }
      if (regRes.ok) {
        const regData = await parseJsonResponseSafe<{ model?: LibraryModel3DRecord }>(regRes);
        if (regData.model) {
          record = { ...regData.model, offlineCached: true };
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('duplicado')) {
        await deleteBinary3DAssetLocal(id).catch(() => {});
        throw err;
      }
    }
  }

  await saveLibraryModel3DLocal(record);
  return record;
}

export async function updateLibraryModel3D(
  id: string,
  patch: Partial<
    Pick<
      LibraryModel3DRecord,
      'name' | 'category' | 'equipmentId' | 'equipmentModel' | 'notes' | 'thumbnailDataUrl' | 'offlineCached' | 'meshCount' | 'isSingleMesh'
    >
  >,
  currentRecord?: LibraryModel3DRecord
): Promise<LibraryModel3DRecord> {
  const existingList = await listLibraryModels3DLocal();
  const base = currentRecord || existingList.find((m) => m.id === id);
  if (!base) {
    throw new Error('Modelo 3D não encontrado na biblioteca local.');
  }

  let next: LibraryModel3DRecord = {
    ...base,
    ...patch,
    version: (base.version || 1) + 1,
    updatedAt: new Date().toISOString(),
  };

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const res = await fetch(`/api/models3d/${encodeURIComponent(id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await parseJsonResponseSafe<{ model?: LibraryModel3DRecord }>(res);
        if (data.model) {
          next = { ...data.model, offlineCached: next.offlineCached };
        }
      }
    } catch {
      // keep local update if server unreachable
    }
  }

  await saveLibraryModel3DLocal(next);
  return next;
}

export async function deleteLibraryModel3D(id: string): Promise<void> {
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      await fetch(`/api/models3d/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(),
      });
    } catch {
      // remove locally even if offline
    }
  }
  await deleteLibraryModel3DLocal(id);
  await deleteBinary3DAssetLocal(id);
}

export async function downloadModel3DForOffline(
  model: LibraryModel3DRecord,
  appId?: string
): Promise<LibraryModel3DRecord> {
  const existingBlob = await getBinary3DAssetLocal(model.id);
  if (existingBlob?.blob) {
    return updateLibraryModel3D(model.id, { offlineCached: true }, model);
  }

  if (!model.fileServerUrl && !model.fileDataUrl) {
    throw new Error('Modelo sem origem de download configurada.');
  }

  const fetchUrl = model.fileDataUrl || buildAppAssetUrl(model.fileServerUrl || '', appId);
  const res = await fetch(fetchUrl, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Não foi possível baixar o arquivo 3D para uso offline (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  await saveBinary3DAssetLocal({
    id: model.id,
    blob,
    fileName: model.fileName,
    mimeType: blob.type || 'application/octet-stream',
    size: blob.size || model.sizeBytes,
    savedAt: new Date().toISOString(),
  });

  return updateLibraryModel3D(model.id, { offlineCached: true }, model);
}
