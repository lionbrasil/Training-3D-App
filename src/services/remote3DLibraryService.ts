import {
  Annotation3DItem,
  AppModel3DLibraryConfig,
  Component3DMetadata,
  LocalEquipment3DModelRecord,
  Model3DLibraryConnectionStatus,
  Model3DLibrarySourceType,
  Model3DSyncStatusBadge,
  RemoteModel3DItem,
} from '../types/mining';
import { buildAuthHeaders } from './authService';
import { parseJsonResponseSafe } from '../utils/security';
import {
  downloadDriveFileAsBlobWithProgress,
  extractDriveFolderIdFromLink,
  hasDriveAccessToken,
  listDriveFolder3DModels,
} from './driveService';

export interface RemoteCatalogListResult {
  ok: boolean;
  sourceType: Exclude<Model3DLibrarySourceType, 'auto'>;
  connectionStatus: Model3DLibraryConnectionStatus;
  models: RemoteModel3DItem[];
  checkedAt: string;
  errorCode?: string;
  error?: string;
}

export interface RemoteDownloadProgress {
  percent: number;
  receivedBytes: number;
  totalBytes: number;
}

export async function listRemoteModelsForApp(params: {
  appSlugOrId?: string;
  config?: AppModel3DLibraryConfig | null;
  equipmentId?: string;
}): Promise<RemoteCatalogListResult> {
  const checkedAt = new Date().toISOString();
  const sourceUrl = params.config?.sourceUrl?.trim() || '';
  if (!sourceUrl && !params.appSlugOrId) {
    return {
      ok: true,
      sourceType: 'json_manifest',
      connectionStatus: 'untested',
      models: [],
      checkedAt,
    };
  }

  // If authenticated via Google Drive OAuth in browser and URL is a Drive folder, query Drive API directly
  const isDriveUrl =
    sourceUrl.toLowerCase().includes('drive.google.com') ||
    params.config?.sourceType === 'google_drive';
  if (isDriveUrl && hasDriveAccessToken()) {
    const folderId = extractDriveFolderIdFromLink(sourceUrl);
    if (folderId) {
      try {
        const driveFiles = await listDriveFolder3DModels(folderId);
        const mapped: RemoteModel3DItem[] = driveFiles.map((f) => ({
          id: `gdrive-${f.id}`,
          name: f.name.replace(/\.[^/.]+$/, ''),
          fileName: f.name,
          downloadUrl: f.webContentLink || `https://drive.google.com/uc?export=download&id=${encodeURIComponent(f.id)}`,
          proxyRequired: false,
          mimeType: f.mimeType || 'model/gltf-binary',
          sizeBytes: f.sizeBytes,
          updatedAt: f.modifiedTime,
          versionTag: f.modifiedTime || (f.sizeBytes ? String(f.sizeBytes) : undefined),
          equipmentId: params.equipmentId || params.config?.equipmentId,
          format: f.name.toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb',
          sourceType: 'google_drive',
          driveFileId: f.id,
        }));
        return {
          ok: true,
          sourceType: 'google_drive',
          connectionStatus: 'connected',
          models: mapped,
          checkedAt,
        };
      } catch {
        // Fallback to server listing below
      }
    }
  }

  try {
    const res = await fetch('/api/models3d/remote-list', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        appSlugOrId: params.appSlugOrId,
        sourceUrl: sourceUrl || undefined,
        sourceType: params.config?.sourceType || 'auto',
        equipmentId: params.equipmentId || params.config?.equipmentId,
      }),
    });
    const data = await parseJsonResponseSafe<Partial<RemoteCatalogListResult>>(
      res,
      'Erro ao consultar biblioteca 3D remota.'
    );
    return {
      ok: Boolean(res.ok && data.ok),
      sourceType: data.sourceType || 'json_manifest',
      connectionStatus: data.connectionStatus || (res.ok ? 'connected' : 'error'),
      models: Array.isArray(data.models) ? data.models : [],
      checkedAt: data.checkedAt || checkedAt,
      errorCode: data.errorCode,
      error: data.error || (!res.ok ? `Erro HTTP ${res.status} ao listar biblioteca 3D.` : undefined),
    };
  } catch (err) {
    return {
      ok: false,
      sourceType: 'json_manifest',
      connectionStatus: 'error',
      models: [],
      checkedAt,
      errorCode: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Sem conexão para consultar biblioteca 3D.',
    };
  }
}

export async function downloadRemoteModelBinary(
  item: RemoteModel3DItem,
  options: {
    appSlugOrId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: RemoteDownloadProgress) => void;
  } = {}
): Promise<ArrayBuffer> {
  if (item.sourceType === 'google_drive' && item.driveFileId && hasDriveAccessToken()) {
    const blob = await downloadDriveFileAsBlobWithProgress(
      item.driveFileId,
      (p) => {
        options.onProgress?.({
          percent: p.percent,
          receivedBytes: p.receivedBytes,
          totalBytes: p.totalBytes || item.sizeBytes || 0,
        });
      }
    );
    return blob.arrayBuffer();
  }

  const endpoint = '/api/models3d/remote-proxy';
  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      url: item.downloadUrl,
      appSlugOrId: options.appSlugOrId,
      fileName: item.fileName,
    }),
    signal: options.signal,
  });

  if (!res.ok) {
    const errData = await parseJsonResponseSafe<{ error?: string }>(
      res,
      `Falha ao baixar arquivo 3D remoto (HTTP ${res.status}).`
    );
    throw new Error(errData.error || `Falha no download remoto (HTTP ${res.status}).`);
  }

  const contentLengthHeader = Number(res.headers.get('content-length') || 0);
  const expectedTotal = contentLengthHeader > 0 ? contentLengthHeader : item.sizeBytes || 0;

  if (!res.body) {
    const buf = await res.arrayBuffer();
    options.onProgress?.({
      percent: 100,
      receivedBytes: buf.byteLength,
      totalBytes: buf.byteLength,
    });
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;

  while (true) {
    if (options.signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Download cancelado.', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    receivedBytes += value.byteLength;
    const pct =
      expectedTotal > 0
        ? Math.min(99, Math.round((receivedBytes / expectedTotal) * 100))
        : Math.min(95, Math.round(Math.log10(receivedBytes + 10) * 14));
    options.onProgress?.({
      percent: pct,
      receivedBytes,
      totalBytes: expectedTotal,
    });
  }

  const merged = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  options.onProgress?.({
    percent: 100,
    receivedBytes,
    totalBytes: expectedTotal || receivedBytes,
  });

  return merged.buffer;
}

export function computeRemoteModelSyncStatus(
  remoteItem: RemoteModel3DItem,
  installedModels: LocalEquipment3DModelRecord[]
): { badge: Model3DSyncStatusBadge; label: string; installedMatch?: LocalEquipment3DModelRecord } {
  const match = installedModels.find((m) => {
    if (remoteItem.driveFileId && m.driveFileId && m.driveFileId === remoteItem.driveFileId) {
      return true;
    }
    if (remoteItem.driveFileId && m.remoteFileId && m.remoteFileId === remoteItem.driveFileId) {
      return true;
    }
    if (remoteItem.id && m.remoteFileId && m.remoteFileId === remoteItem.id) {
      return true;
    }
    if (remoteItem.downloadUrl && m.remoteUrl && m.remoteUrl === remoteItem.downloadUrl) {
      return true;
    }
    return m.fileName.trim().toLowerCase() === remoteItem.fileName.trim().toLowerCase();
  });

  if (!match) {
    return {
      badge: 'new_available',
      label: 'NOVO MODELO DISPONÍVEL',
    };
  }

  const shaChanged =
    Boolean(remoteItem.sha256Hint && match.sha256 && remoteItem.sha256Hint !== match.sha256);
  const tagChanged =
    Boolean(remoteItem.versionTag && match.remoteVersionTag && remoteItem.versionTag !== match.remoteVersionTag);
  const dateNewer =
    Boolean(
      remoteItem.updatedAt &&
        (match.remoteUpdatedAt || match.updatedAt || match.importedAt) &&
        Date.parse(remoteItem.updatedAt) >
          Date.parse(match.remoteUpdatedAt || match.updatedAt || match.importedAt || '') + 1000
    );
  const sizeChanged =
    Boolean(
      remoteItem.sizeBytes &&
        match.fileSizeBytes &&
        remoteItem.sizeBytes !== match.fileSizeBytes
    );

  if (shaChanged || tagChanged || dateNewer || sizeChanged) {
    return {
      badge: 'update_available',
      label: 'ATUALIZAÇÃO DISPONÍVEL',
      installedMatch: match,
    };
  }

  return {
    badge: match.isActive ? 'up_to_date' : 'already_installed',
    label: match.isActive ? 'MODELO ATUALIZADO' : 'MODELO JÁ INSTALADO',
    installedMatch: match,
  };
}

export interface ComponentCompatibilityIssue {
  needsMapping: boolean;
  unmatchedComponents: Component3DMetadata[];
  unmatchedAnnotationCount: number;
  newPartNames: string[];
  matchedComponentIds: string[];
}

export function detectComponentCompatibilityIssue(
  existingComponents: Record<string, Component3DMetadata> | undefined,
  existingAnnotations: Annotation3DItem[] | undefined,
  newPartNames: string[]
): ComponentCompatibilityIssue {
  const entries = Object.values(existingComponents || {}).filter(Boolean);
  if (entries.length === 0 || newPartNames.length === 0) {
    return {
      needsMapping: false,
      unmatchedComponents: [],
      unmatchedAnnotationCount: 0,
      newPartNames,
      matchedComponentIds: [],
    };
  }

  const normalizedPartSet = new Set(newPartNames.map((n) => n.trim().toLowerCase()));
  const unmatchedComponents: Component3DMetadata[] = [];
  const matchedComponentIds: string[] = [];

  for (const comp of entries) {
    const cid = String(comp.componentId || '').trim().toLowerCase();
    const cname = String(comp.name || '').trim().toLowerCase();
    const hasLinkedMediaOrSpec =
      Boolean(comp.functionDesc?.trim()) ||
      Boolean(comp.inspectionProcedures?.trim()) ||
      Boolean(comp.attachments && comp.attachments.length > 0);

    if (
      normalizedPartSet.has(cid) ||
      (cname && normalizedPartSet.has(cname)) ||
      newPartNames.some((p) => `glb-${p.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` === cid)
    ) {
      matchedComponentIds.push(comp.componentId);
    } else if (hasLinkedMediaOrSpec) {
      unmatchedComponents.push(comp);
    }
  }

  const unmatchedAnnotationCount = (existingAnnotations || []).filter((ann) => {
    const rawId = String(ann.componentId || '').trim();
    const cid = rawId.toLowerCase();
    return (
      Boolean(cid) &&
      !normalizedPartSet.has(cid) &&
      !matchedComponentIds.some((m) => m.toLowerCase() === cid)
    );
  }).length;

  return {
    needsMapping: unmatchedComponents.length > 0 || unmatchedAnnotationCount > 0,
    unmatchedComponents,
    unmatchedAnnotationCount,
    newPartNames,
    matchedComponentIds,
  };
}
