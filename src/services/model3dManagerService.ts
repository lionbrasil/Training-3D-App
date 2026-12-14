import {
  checkStorageQuotaForFile,
  delete3DModelFromCacheStorage,
  deleteBinary3DAssetLocal,
  getAllEquipment3DOverridesLocal,
  getBinary3DAssetLocal,
  getEquipment3DOverrideLocal,
  listLibraryModels3DLocal,
  save3DModelToCacheStorage,
  saveBinary3DAssetLocal,
  saveEquipment3DOverrideLocal,
} from '../db/indexedDb';
import {
  Equipment3DModelRole,
  Equipment3DModelSource,
  Equipment3DOverrideState,
  EquipmentModel,
  LocalEquipment3DModelRecord,
  Model3DAsset,
  RemoteModel3DItem,
} from '../types/mining';
import { parseJsonResponseSafe, validateLocal3DFile } from '../utils/security';
import { buildAppAssetUrl, buildAuthHeaders } from './authService';
import {
  downloadDriveFileAsBlobWithProgress,
  DriveFileItem,
} from './driveService';
import {
  computeBufferSha256,
  inferModel3DFormat,
} from './model3dLibraryService';
import { downloadRemoteModelBinary } from './remote3DLibraryService';
import {
  validateAndInspect3DFile,
  Validated3DModelReport,
} from './model3dValidatorService';

export const ORIGINAL_BUILTIN_MODEL_ID = 'default-procedural-3d';

export type ImportInstallMode = 'add' | 'replace_active' | 'set_default';

export interface ImportProgressInfo {
  stage: 'quota' | 'reading' | 'downloading' | 'validating' | 'saving' | 'done';
  percent: number;
  message: string;
  receivedBytes?: number;
  totalBytes?: number;
}

export class Duplicate3DModelError extends Error {
  existingModel: LocalEquipment3DModelRecord;

  constructor(existingModel: LocalEquipment3DModelRecord) {
    super(
      `O modelo "${existingModel.name}" (${existingModel.fileName}) já está instalado para este equipamento.`
    );
    this.name = 'Duplicate3DModelError';
    this.existingModel = existingModel;
  }
}

export interface ResolvedEquipment3DState {
  equipmentId: string;
  equipmentLabel: string;
  overrideState: Equipment3DOverrideState;
  effectiveAssets: Model3DAsset[];
  effectiveActiveAssetId: string;
  effectiveHideOriginal: boolean;
  localModels: LocalEquipment3DModelRecord[];
  originalAsset: Model3DAsset;
  hasCustomOverride: boolean;
}

export function getEquipmentDisplayLabel(equipment: Pick<EquipmentModel, 'manufacturer' | 'model'>): string {
  const mfg = (equipment.manufacturer || '').trim();
  const mdl = (equipment.model || '').trim();
  if (mfg && mdl && !mdl.toLowerCase().startsWith(mfg.toLowerCase())) {
    return `${mfg} ${mdl}`;
  }
  return mdl || mfg || 'Equipamento';
}

export function getBaseOriginalAsset(equipment: EquipmentModel): Model3DAsset {
  const publishedCustomOriginal = (equipment.model3DAssets || []).find(
    (a) => a.sourceKind !== 'procedural' && a.sourceKind !== 'ai_image_3d'
  );
  if (publishedCustomOriginal) {
    return publishedCustomOriginal;
  }
  const procedural = (equipment.model3DAssets || []).find((a) => a.id === ORIGINAL_BUILTIN_MODEL_ID);
  if (procedural) {
    return procedural;
  }
  return {
    id: ORIGINAL_BUILTIN_MODEL_ID,
    name: `${equipment.model || 'Equipamento'} (Original)`,
    sourceKind: 'procedural',
    attachedImages: [],
    createdAt: equipment.updatedAt || new Date().toISOString(),
  };
}

export function localRecordToModel3DAsset(
  record: LocalEquipment3DModelRecord
): Model3DAsset {
  return {
    id: record.id,
    name: record.name,
    sourceKind: record.format,
    fileName: record.fileName,
    fileSize: record.sizeBytes,
    fileServerUrl: record.fileServerUrl,
    fileDataUrl: record.fileDataUrl,
    hasLocalBlob: record.installedOffline,
    attachedImages: [],
    createdAt: record.importedAt,
  };
}

function createDefaultOverrideState(equipment: EquipmentModel): Equipment3DOverrideState {
  return {
    equipmentId: equipment.id,
    activeModelId: null,
    defaultModelId: null,
    hideOriginalModel: Boolean(equipment.hideDefaultProceduralModel),
    models: [],
    updatedAt: equipment.updatedAt || new Date().toISOString(),
  };
}

export function resolveEquipment3DStateSync(
  equipment: EquipmentModel,
  override: Equipment3DOverrideState | null
): ResolvedEquipment3DState {
  const equipmentLabel = getEquipmentDisplayLabel(equipment);
  const originalAsset = getBaseOriginalAsset(equipment);
  const state = override
    ? {
        ...override,
        equipmentId: equipment.id,
        models: Array.isArray(override.models)
          ? override.models.filter((m) => m.equipmentId === equipment.id)
          : [],
      }
    : createDefaultOverrideState(equipment);

  // Merge base equipment custom assets (from central DB) that aren't already shadowed in local override
  const baseCustomAssets = (equipment.model3DAssets || []).filter(
    (a) => a.id !== ORIGINAL_BUILTIN_MODEL_ID && a.sourceKind !== 'procedural' && a.sourceKind !== 'ai_image_3d'
  );
  const localById = new Map(state.models.map((m) => [m.id, m]));

  const combinedAssets: Model3DAsset[] = [];
  if (!state.hideOriginalModel) {
    const procAsset =
      (equipment.model3DAssets || []).find((a) => a.id === ORIGINAL_BUILTIN_MODEL_ID) || {
        id: ORIGINAL_BUILTIN_MODEL_ID,
        name: `${equipment.model} — Modelo Original`,
        sourceKind: 'procedural' as const,
        attachedImages: [],
        createdAt: equipment.updatedAt || new Date().toISOString(),
      };
    combinedAssets.push(procAsset);
  }

  for (const baseAsset of baseCustomAssets) {
    if (!localById.has(baseAsset.id)) {
      combinedAssets.push(baseAsset);
    }
  }

  for (const localRec of state.models) {
    combinedAssets.push(localRecordToModel3DAsset(localRec));
  }

  // Determine active asset cleanly, always honoring equipment-scoped default or active
  let effectiveActiveAssetId =
    state.activeModelId === ''
      ? ''
      : state.activeModelId ||
        state.defaultModelId ||
        equipment.active3DAssetId ||
        ORIGINAL_BUILTIN_MODEL_ID;

  if (effectiveActiveAssetId !== '') {
    const hasMatchingAsset = combinedAssets.some((a) => a.id === effectiveActiveAssetId);
    if (!hasMatchingAsset) {
      if (combinedAssets.length > 0) {
        effectiveActiveAssetId = combinedAssets[0].id;
      } else {
        effectiveActiveAssetId = '';
      }
    }
  }

  const effectiveHideOriginal =
    effectiveActiveAssetId === '' ||
    combinedAssets.length === 0 ||
    (state.hideOriginalModel &&
      !state.models.some((m) => m.id === effectiveActiveAssetId) &&
      !baseCustomAssets.some((a) => a.id === effectiveActiveAssetId));

  const syntheticOriginalRecord: LocalEquipment3DModelRecord = {
    id: ORIGINAL_BUILTIN_MODEL_ID,
    equipmentId: equipment.id,
    equipmentLabel,
    name: `${equipment.model} — Modelo Original`,
    fileName: originalAsset.fileName || `${equipment.model.toLowerCase().replace(/\s+/g, '_')}_original`,
    format: originalAsset.sourceKind === 'gltf' ? 'gltf' : 'glb',
    sizeBytes: originalAsset.fileSize || 0,
    source: 'builtin',
    role: 'original',
    isDefault:
      !state.defaultModelId || state.defaultModelId === ORIGINAL_BUILTIN_MODEL_ID,
    installedOffline: true,
    importedAt: equipment.updatedAt || new Date().toISOString(),
    updatedAt: equipment.updatedAt || new Date().toISOString(),
  };

  const localModelsList: LocalEquipment3DModelRecord[] = [
    ...(!state.hideOriginalModel ? [syntheticOriginalRecord] : []),
    ...state.models.map((m) => ({
      ...m,
      isDefault: state.defaultModelId === m.id || m.isDefault,
    })),
  ];

  const hasCustomOverride =
    state.models.length > 0 ||
    state.activeModelId === '' ||
    Boolean(state.activeModelId && state.activeModelId !== ORIGINAL_BUILTIN_MODEL_ID) ||
    state.hideOriginalModel;

  return {
    equipmentId: equipment.id,
    equipmentLabel,
    overrideState: state,
    effectiveAssets: combinedAssets,
    effectiveActiveAssetId,
    effectiveHideOriginal,
    localModels: localModelsList,
    originalAsset,
    hasCustomOverride,
  };
}

export async function loadResolvedEquipment3DState(
  equipment: EquipmentModel
): Promise<ResolvedEquipment3DState> {
  const override = await getEquipment3DOverrideLocal(equipment.id);
  return resolveEquipment3DStateSync(equipment, override);
}

async function bestEffortUploadToServerIfEligible(
  id: string,
  fileName: string,
  buffer: ArrayBuffer,
  shouldAttemptServerUpload?: boolean
): Promise<{ fileServerUrl?: string; storedFileName?: string }> {
  if (!shouldAttemptServerUpload) return {};
  if (buffer.byteLength > 25 * 1024 * 1024) return {};
  if (typeof navigator !== 'undefined' && !navigator.onLine) return {};
  try {
    const res = await fetch('/api/assets3d/upload', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({
        'Content-Type': 'application/octet-stream',
        'x-asset-id': id,
        'x-file-name': encodeURIComponent(fileName),
      }),
      body: buffer,
    });
    if (!res.ok) return {};
    const data = await parseJsonResponseSafe<{
      fileName?: string;
      fileServerUrl?: string;
    }>(res);
    return {
      fileServerUrl: data.fileServerUrl,
      storedFileName: data.fileName || fileName,
    };
  } catch {
    return {};
  }
}

async function isBlobIdStillReferencedElsewhere(
  blobId: string,
  excludingEquipmentId: string
): Promise<boolean> {
  const allOverrides = await getAllEquipment3DOverridesLocal();
  for (const ov of allOverrides) {
    if (ov.equipmentId === excludingEquipmentId) continue;
    if (Array.isArray(ov.models) && ov.models.some((m) => m.id === blobId)) {
      return true;
    }
  }
  const library = await listLibraryModels3DLocal();
  if (library.some((lib) => lib.id === blobId)) {
    return true;
  }
  return false;
}

export async function saveValidatedBufferForEquipment(params: {
  equipment: EquipmentModel;
  buffer: ArrayBuffer;
  fileName: string;
  mimeType?: string;
  customName?: string;
  role?: Equipment3DModelRole;
  source: Equipment3DModelSource;
  mode: ImportInstallMode;
  replaceDuplicateIfFound?: boolean;
  targetModelIdToReplace?: string;
  driveFileId?: string;
  driveFolderId?: string;
  remoteUrl?: string;
  remoteFileId?: string;
  remoteVersionTag?: string;
  remoteUpdatedAt?: string;
  sourceUrlOrigin?: string;
  syncToServerIfAdmin?: boolean;
  skipQuotaCheck?: boolean;
  onProgress?: (info: ImportProgressInfo) => void;
}): Promise<{
  record: LocalEquipment3DModelRecord;
  report: Validated3DModelReport;
  resolved: ResolvedEquipment3DState;
}> {
  const {
    equipment,
    buffer,
    fileName,
    mimeType = 'model/gltf-binary',
    customName,
    role = 'custom',
    source,
    mode,
    replaceDuplicateIfFound = false,
    targetModelIdToReplace,
    driveFileId,
    driveFolderId,
    remoteUrl,
    remoteFileId,
    remoteVersionTag,
    remoteUpdatedAt,
    sourceUrlOrigin,
    syncToServerIfAdmin = false,
    skipQuotaCheck = false,
    onProgress,
  } = params;

  if (!skipQuotaCheck) {
    onProgress?.({
      stage: 'quota',
      percent: 45,
      message: 'Verificando espaço disponível no armazenamento do dispositivo...',
    });
    const quotaCheck = await checkStorageQuotaForFile(buffer.byteLength);
    if (!quotaCheck.enoughSpace) {
      throw new Error(
        quotaCheck.reason ||
          'Espaço de armazenamento insuficiente no dispositivo para salvar este modelo 3D offline.'
      );
    }
  }

  onProgress?.({
    stage: 'validating',
    percent: 58,
    message: 'Validando geometria e integridade do arquivo 3D...',
  });

  // Strict rollback safety: validate BEFORE modifying active override or deleting previous model
  const report = await validateAndInspect3DFile(buffer, fileName);
  const sha256 = await computeBufferSha256(buffer);
  const currentOverride =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const duplicate = !targetModelIdToReplace
    ? currentOverride.models.find(
        (m) =>
          (m.sha256 && m.sha256 === sha256) ||
          (m.fileName.toLowerCase() === fileName.toLowerCase() &&
            m.sizeBytes === buffer.byteLength)
      )
    : undefined;

  if (duplicate && !replaceDuplicateIfFound) {
    throw new Duplicate3DModelError(duplicate);
  }

  onProgress?.({
    stage: 'saving',
    percent: 82,
    message: 'Instalando modelo 3D no armazenamento offline...',
  });

  const now = new Date().toISOString();
  const targetId =
    targetModelIdToReplace ||
    (duplicate && replaceDuplicateIfFound
      ? duplicate.id
      : `eq3d-${equipment.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);

  const cleanFileName = fileName.trim();
  const displayName =
    customName?.trim() || cleanFileName.replace(/\.[^/.]+$/, '');

  // Store binary in BOTH IndexedDB ASSETS_3D_BLOB and Cache Storage for resilient offline access
  const resolvedMime = mimeType || 'model/gltf-binary';
  const blob = new Blob([buffer], { type: resolvedMime });
  await saveBinary3DAssetLocal({
    id: targetId,
    blob,
    fileName: cleanFileName,
    mimeType: resolvedMime,
    size: buffer.byteLength,
    savedAt: now,
  });
  await save3DModelToCacheStorage(targetId, blob, cleanFileName, resolvedMime).catch(() => {});

  const serverResult = await bestEffortUploadToServerIfEligible(
    targetId,
    cleanFileName,
    buffer,
    syncToServerIfAdmin
  );

  const existingModel = currentOverride.models.find((m) => m.id === targetId);
  const shouldBeDefault =
    mode === 'set_default' ||
    Boolean(existingModel?.isDefault) ||
    currentOverride.defaultModelId === targetId;

  const newRecord: LocalEquipment3DModelRecord = {
    id: targetId,
    equipmentId: equipment.id,
    equipmentLabel: getEquipmentDisplayLabel(equipment),
    name: displayName,
    fileName: serverResult.storedFileName || cleanFileName,
    format: inferModel3DFormat(cleanFileName),
    sizeBytes: buffer.byteLength,
    source,
    role,
    isDefault: shouldBeDefault,
    installedOffline: true,
    sha256,
    meshCount: report.meshCount,
    materialCount: report.materialCount,
    textureCount: report.textureCount,
    triangleCount: report.triangleCount,
    partNames: report.partNames,
    driveFileId: driveFileId || existingModel?.driveFileId,
    driveFolderId: driveFolderId || existingModel?.driveFolderId,
    remoteUrl: remoteUrl || existingModel?.remoteUrl,
    remoteFileId: remoteFileId || existingModel?.remoteFileId,
    remoteVersionTag: remoteVersionTag || existingModel?.remoteVersionTag,
    remoteUpdatedAt: remoteUpdatedAt || existingModel?.remoteUpdatedAt,
    sourceUrlOrigin: sourceUrlOrigin || existingModel?.sourceUrlOrigin,
    fileServerUrl: serverResult.fileServerUrl || existingModel?.fileServerUrl,
    importedAt: existingModel?.importedAt || now,
    updatedAt: now,
  };

  let nextModels = existingModel
    ? currentOverride.models.map((m) => (m.id === targetId ? newRecord : m))
    : [newRecord, ...currentOverride.models];

  if (shouldBeDefault) {
    nextModels = nextModels.map((m) => ({
      ...m,
      isDefault: m.id === targetId,
    }));
  }

  const nextActiveId =
    mode === 'replace_active' || mode === 'set_default' || targetModelIdToReplace
      ? targetId
      : currentOverride.activeModelId || targetId;

  const nextDefaultId = shouldBeDefault
    ? targetId
    : currentOverride.defaultModelId;

  const nextHideOriginal =
    mode === 'replace_active' || mode === 'set_default'
      ? true
      : currentOverride.hideOriginalModel;

  const nextState: Equipment3DOverrideState = {
    ...currentOverride,
    equipmentId: equipment.id,
    activeModelId: nextActiveId,
    defaultModelId: nextDefaultId,
    hideOriginalModel: nextHideOriginal,
    models: nextModels,
    updatedAt: now,
  };

  await saveEquipment3DOverrideLocal(nextState);

  onProgress?.({
    stage: 'done',
    percent: 100,
    message: 'Modelo 3D instalado e pronto para visualização offline.',
  });

  return {
    record: newRecord,
    report,
    resolved: resolveEquipment3DStateSync(equipment, nextState),
  };
}

export async function importDeviceFileForEquipment(params: {
  equipment: EquipmentModel;
  file: File;
  customName?: string;
  role?: Equipment3DModelRole;
  mode?: ImportInstallMode;
  replaceDuplicateIfFound?: boolean;
  targetModelIdToReplace?: string;
  syncToServerIfAdmin?: boolean;
  onProgress?: (info: ImportProgressInfo) => void;
}) {
  const check = validateLocal3DFile(params.file);
  if (!check.ok) {
    throw new Error(check.error || 'Arquivo 3D inválido.');
  }

  params.onProgress?.({
    stage: 'reading',
    percent: 20,
    message: `Lendo "${params.file.name}" do dispositivo...`,
  });

  const buffer = await params.file.arrayBuffer();
  return saveValidatedBufferForEquipment({
    equipment: params.equipment,
    buffer,
    fileName: params.file.name,
    mimeType: params.file.type || 'model/gltf-binary',
    customName: params.customName,
    role: params.role,
    source: 'device',
    mode: params.mode || 'replace_active',
    replaceDuplicateIfFound: params.replaceDuplicateIfFound,
    targetModelIdToReplace: params.targetModelIdToReplace,
    syncToServerIfAdmin: params.syncToServerIfAdmin,
    onProgress: params.onProgress,
  });
}

export async function importDriveFileForEquipment(params: {
  equipment: EquipmentModel;
  driveFile: DriveFileItem;
  driveFolderId?: string;
  customName?: string;
  role?: Equipment3DModelRole;
  mode?: ImportInstallMode;
  replaceDuplicateIfFound?: boolean;
  syncToServerIfAdmin?: boolean;
  onProgress?: (info: ImportProgressInfo) => void;
}) {
  const check = validateLocal3DFile({
    name: params.driveFile.name,
    size: Number(params.driveFile.size || 1024),
  });
  if (!check.ok) {
    throw new Error(check.error || 'Arquivo do Google Drive inválido.');
  }

  params.onProgress?.({
    stage: 'downloading',
    percent: 5,
    message: `Baixando "${params.driveFile.name}" do Google Drive...`,
  });

  const { buffer } = await downloadDriveFileAsBlobWithProgress(
    params.driveFile,
    (pct) => {
      const scaled = Math.min(52, Math.max(8, Math.round(pct * 0.52)));
      params.onProgress?.({
        stage: 'downloading',
        percent: scaled,
        message: `Baixando do Google Drive (${pct}%)...`,
      });
    }
  );

  return saveValidatedBufferForEquipment({
    equipment: params.equipment,
    buffer,
    fileName: params.driveFile.name,
    mimeType: params.driveFile.mimeType || 'model/gltf-binary',
    customName: params.customName,
    role: params.role,
    source: 'google_drive',
    mode: params.mode || 'replace_active',
    replaceDuplicateIfFound: params.replaceDuplicateIfFound,
    driveFileId: params.driveFile.id,
    driveFolderId: params.driveFolderId,
    syncToServerIfAdmin: params.syncToServerIfAdmin,
    onProgress: params.onProgress,
  });
}

export async function installRemoteModel3DForEquipment(params: {
  equipment: EquipmentModel;
  remoteItem: RemoteModel3DItem;
  appSlugOrId?: string;
  sourceUrlOrigin?: string;
  preloadedBuffer?: ArrayBuffer;
  customName?: string;
  role?: Equipment3DModelRole;
  mode?: ImportInstallMode;
  replaceDuplicateIfFound?: boolean;
  targetModelIdToReplace?: string;
  syncToServerIfAdmin?: boolean;
  signal?: AbortSignal;
  onProgress?: (info: ImportProgressInfo) => void;
}) {
  const { remoteItem } = params;
  if (remoteItem.sizeBytes && remoteItem.sizeBytes > 0) {
    params.onProgress?.({
      stage: 'quota',
      percent: 4,
      message: 'Verificando espaço disponível antes do download...',
    });
    const quota = await checkStorageQuotaForFile(remoteItem.sizeBytes);
    if (!quota.enoughSpace) {
      throw new Error(
        quota.reason ||
          'Espaço de armazenamento insuficiente no dispositivo para baixar e instalar este modelo.'
      );
    }
  }

  let buffer = params.preloadedBuffer;
  if (!buffer) {
    params.onProgress?.({
      stage: 'downloading',
      percent: 6,
      receivedBytes: 0,
      totalBytes: remoteItem.sizeBytes || 0,
      message: `Baixando "${remoteItem.fileName}" da biblioteca configurada...`,
    });

    buffer = await downloadRemoteModelBinary(remoteItem, {
      appSlugOrId: params.appSlugOrId,
      signal: params.signal,
      onProgress: (p) => {
        const scaled = Math.min(54, Math.max(8, Math.round(p.percent * 0.54)));
        params.onProgress?.({
          stage: 'downloading',
          percent: scaled,
          receivedBytes: p.receivedBytes,
          totalBytes: p.totalBytes,
          message: `Baixando "${remoteItem.fileName}" (${p.percent}%)...`,
        });
      },
    });
  }

  return saveValidatedBufferForEquipment({
    equipment: params.equipment,
    buffer,
    fileName: remoteItem.fileName,
    mimeType: remoteItem.mimeType || 'model/gltf-binary',
    customName: params.customName || remoteItem.name,
    role: params.role || 'custom',
    source: remoteItem.sourceType === 'google_drive' ? 'google_drive' : 'remote_url',
    mode: params.mode || 'replace_active',
    replaceDuplicateIfFound: params.replaceDuplicateIfFound,
    targetModelIdToReplace: params.targetModelIdToReplace,
    driveFileId: remoteItem.driveFileId,
    remoteUrl: remoteItem.downloadUrl,
    remoteFileId: remoteItem.driveFileId || remoteItem.id,
    remoteVersionTag: remoteItem.versionTag,
    remoteUpdatedAt: remoteItem.updatedAt,
    sourceUrlOrigin: params.sourceUrlOrigin,
    syncToServerIfAdmin: params.syncToServerIfAdmin,
    onProgress: params.onProgress,
  });
}

export async function activateEquipment3DModel(
  equipment: EquipmentModel,
  modelId: string
): Promise<ResolvedEquipment3DState> {
  const current =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const isOriginal = modelId === ORIGINAL_BUILTIN_MODEL_ID;
  const nextState: Equipment3DOverrideState = {
    ...current,
    equipmentId: equipment.id,
    activeModelId: modelId,
    hideOriginalModel: isOriginal ? false : current.hideOriginalModel,
    updatedAt: new Date().toISOString(),
  };

  await saveEquipment3DOverrideLocal(nextState);
  return resolveEquipment3DStateSync(equipment, nextState);
}

export async function setDefaultEquipment3DModel(
  equipment: EquipmentModel,
  modelId: string
): Promise<ResolvedEquipment3DState> {
  const current =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const isOriginal = modelId === ORIGINAL_BUILTIN_MODEL_ID;
  const nextModels = current.models.map((m) => ({
    ...m,
    isDefault: !isOriginal && m.id === modelId,
  }));

  const nextState: Equipment3DOverrideState = {
    ...current,
    equipmentId: equipment.id,
    activeModelId: modelId,
    defaultModelId: modelId,
    hideOriginalModel: isOriginal ? false : current.hideOriginalModel,
    models: nextModels,
    updatedAt: new Date().toISOString(),
  };

  await saveEquipment3DOverrideLocal(nextState);
  return resolveEquipment3DStateSync(equipment, nextState);
}

/**
 * Deletes ONLY the selected 3D model file/override for this equipment.
 * NEVER deletes videos, PDFs, external links, technical specs, or component metadata.
 */
export async function deleteEquipment3DModel(
  equipment: EquipmentModel,
  modelId: string
): Promise<ResolvedEquipment3DState> {
  const current =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const now = new Date().toISOString();

  if (modelId === ORIGINAL_BUILTIN_MODEL_ID) {
    const nextFallbackId =
      current.models.find((m) => m.isDefault)?.id ||
      current.models[0]?.id ||
      null;
    const nextState: Equipment3DOverrideState = {
      ...current,
      equipmentId: equipment.id,
      hideOriginalModel: true,
      activeModelId:
        current.activeModelId === ORIGINAL_BUILTIN_MODEL_ID
          ? nextFallbackId
          : current.activeModelId,
      defaultModelId:
        current.defaultModelId === ORIGINAL_BUILTIN_MODEL_ID
          ? nextFallbackId
          : current.defaultModelId,
      updatedAt: now,
    };
    await saveEquipment3DOverrideLocal(nextState);
    return resolveEquipment3DStateSync(equipment, nextState);
  }

  const nextModels = current.models.filter((m) => m.id !== modelId);
  const stillReferenced = await isBlobIdStillReferencedElsewhere(
    modelId,
    equipment.id
  );
  if (!stillReferenced) {
    await deleteBinary3DAssetLocal(modelId).catch(() => {});
    await delete3DModelFromCacheStorage(modelId).catch(() => {});
  }

  let nextActiveId = current.activeModelId;
  if (nextActiveId === modelId) {
    nextActiveId =
      nextModels.find((m) => m.isDefault)?.id ||
      nextModels[0]?.id ||
      (!current.hideOriginalModel ? ORIGINAL_BUILTIN_MODEL_ID : null);
  }

  let nextDefaultId = current.defaultModelId;
  if (nextDefaultId === modelId) {
    nextDefaultId =
      nextModels[0]?.id ||
      (!current.hideOriginalModel ? ORIGINAL_BUILTIN_MODEL_ID : null);
  }

  const nextState: Equipment3DOverrideState = {
    ...current,
    equipmentId: equipment.id,
    models: nextModels,
    activeModelId: nextActiveId,
    defaultModelId: nextDefaultId,
    updatedAt: now,
  };

  await saveEquipment3DOverrideLocal(nextState);
  return resolveEquipment3DStateSync(equipment, nextState);
}

export async function restoreOriginalEquipment3DModel(
  equipment: EquipmentModel
): Promise<ResolvedEquipment3DState> {
  const current =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const nextState: Equipment3DOverrideState = {
    ...current,
    equipmentId: equipment.id,
    hideOriginalModel: false,
    activeModelId: ORIGINAL_BUILTIN_MODEL_ID,
    defaultModelId: ORIGINAL_BUILTIN_MODEL_ID,
    models: current.models.map((m) => ({ ...m, isDefault: false })),
    updatedAt: new Date().toISOString(),
  };

  await saveEquipment3DOverrideLocal(nextState);
  return resolveEquipment3DStateSync(equipment, nextState);
}

export async function cleanUnusedEquipment3DModels(
  equipment: EquipmentModel
): Promise<{ removedCount: number; resolved: ResolvedEquipment3DState }> {
  const current =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const keepIds = new Set<string>();
  if (current.activeModelId) keepIds.add(current.activeModelId);
  if (current.defaultModelId) keepIds.add(current.defaultModelId);

  const toRemove = current.models.filter((m) => !keepIds.has(m.id));
  for (const model of toRemove) {
    const referencedElsewhere = await isBlobIdStillReferencedElsewhere(
      model.id,
      equipment.id
    );
    if (!referencedElsewhere) {
      await deleteBinary3DAssetLocal(model.id).catch(() => {});
      await delete3DModelFromCacheStorage(model.id).catch(() => {});
    }
  }

  const nextState: Equipment3DOverrideState = {
    ...current,
    equipmentId: equipment.id,
    models: current.models.filter((m) => keepIds.has(m.id)),
    updatedAt: new Date().toISOString(),
  };

  await saveEquipment3DOverrideLocal(nextState);
  return {
    removedCount: toRemove.length,
    resolved: resolveEquipment3DStateSync(equipment, nextState),
  };
}

export async function saveEquipmentDriveFolderUrl(
  equipment: EquipmentModel,
  driveFolderUrl: string
): Promise<ResolvedEquipment3DState> {
  const current =
    (await getEquipment3DOverrideLocal(equipment.id)) ||
    createDefaultOverrideState(equipment);

  const nextState: Equipment3DOverrideState = {
    ...current,
    equipmentId: equipment.id,
    driveFolderUrl: driveFolderUrl.trim() || undefined,
    updatedAt: new Date().toISOString(),
  };

  await saveEquipment3DOverrideLocal(nextState);
  return resolveEquipment3DStateSync(equipment, nextState);
}

export async function exportEquipment3DModelDownload(
  model: LocalEquipment3DModelRecord,
  appId?: string
): Promise<void> {
  const localBlob = await getBinary3DAssetLocal(model.id);
  let blob = localBlob?.blob || null;

  if (!blob && (model.fileServerUrl || model.fileDataUrl)) {
    const url = model.fileDataUrl || buildAppAssetUrl(model.fileServerUrl || '', appId);
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`Não foi possível baixar "${model.fileName}" (HTTP ${res.status}).`);
    }
    blob = await res.blob();
  }

  if (!blob) {
    throw new Error(
      'Arquivo binário deste modelo não está disponível para exportação (modelo estrutural interno).'
    );
  }

  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = model.fileName || `${model.name}.${model.format}`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
