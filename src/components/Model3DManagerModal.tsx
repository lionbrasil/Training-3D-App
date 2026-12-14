import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Eye,
  FileUp,
  FolderOpen,
  HardDrive,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  requestPersistentStorageAndEstimate,
  StorageQuotaStatus,
} from '../db/indexedDb';
import {
  DriveApiError,
  DriveFileItem,
  DriveFolderInfo,
  extractDriveFolderId,
  hasDriveAccessToken,
  initGoogleDriveAuth,
  listDriveFolder3DModels,
  signInGoogleDrive,
  signOutGoogleDrive,
} from '../services/driveService';
import { formatBytesCompact } from '../services/model3dLibraryService';
import {
  activateEquipment3DModel,
  cleanUnusedEquipment3DModels,
  deleteEquipment3DModel,
  Duplicate3DModelError,
  exportEquipment3DModelDownload,
  ImportInstallMode,
  ImportProgressInfo,
  importDeviceFileForEquipment,
  importDriveFileForEquipment,
  loadResolvedEquipment3DState,
  ORIGINAL_BUILTIN_MODEL_ID,
  ResolvedEquipment3DState,
  restoreOriginalEquipment3DModel,
  saveEquipmentDriveFolderUrl,
  saveValidatedBufferForEquipment,
  setDefaultEquipment3DModel,
} from '../services/model3dManagerService';
import {
  validateAndInspect3DFile,
  Validated3DModelReport,
} from '../services/model3dValidatorService';
import {
  Equipment3DModelRole,
  EquipmentModel,
  LocalEquipment3DModelRecord,
} from '../types/mining';
import { validateLocal3DFile } from '../utils/security';

export type Model3DManagerTab = 'device' | 'drive' | 'my_models';

interface Model3DManagerModalProps {
  isOpen: boolean;
  initialTab?: Model3DManagerTab;
  equipment: EquipmentModel;
  appId?: string;
  canSyncServer?: boolean;
  onClose: () => void;
  onStateChanged: (resolved: ResolvedEquipment3DState) => void;
}

const ROLE_LABELS: Record<Equipment3DModelRole, string> = {
  original: 'Original',
  custom: 'Personalizado',
  component: 'Componente',
  complementary: 'Complementar',
};

function formatDatePtBr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const Model3DManagerModal: React.FC<Model3DManagerModalProps> = ({
  isOpen,
  initialTab = 'my_models',
  equipment,
  appId,
  canSyncServer = false,
  onClose,
  onStateChanged,
}) => {
  const [activeTab, setActiveTab] = useState<Model3DManagerTab>(initialTab);
  const [resolved, setResolved] = useState<ResolvedEquipment3DState | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageQuotaStatus | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Device import state
  const deviceFileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);
  const [targetReplaceModelId, setTargetReplaceModelId] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedBuffer, setStagedBuffer] = useState<ArrayBuffer | null>(null);
  const [stagedReport, setStagedReport] = useState<Validated3DModelReport | null>(null);
  const [stagedName, setStagedName] = useState('');
  const [stagedRole, setStagedRole] = useState<Equipment3DModelRole>('custom');
  const [stagedMode, setStagedMode] = useState<ImportInstallMode>('replace_active');
  const [inspectingFile, setInspectingFile] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgressInfo | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{
    existing: LocalEquipment3DModelRecord;
    source: 'device' | 'drive';
    driveFile?: DriveFileItem;
  } | null>(null);

  // Google Drive folder state
  const [driveConnected, setDriveConnected] = useState(hasDriveAccessToken());
  const [driveUserEmail, setDriveUserEmail] = useState<string | null>(null);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveFolderInput, setDriveFolderInput] = useState('');
  const [driveFolderInfo, setDriveFolderInfo] = useState<DriveFolderInfo | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [drivePreviewFileId, setDrivePreviewFileId] = useState<string | null>(null);
  const [driveInstallMode, setDriveInstallMode] = useState<ImportInstallMode>('replace_active');
  const [importingDriveFileId, setImportingDriveFileId] = useState<string | null>(null);

  // Confirmation modal state (React dialog, never window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<LocalEquipment3DModelRecord | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const refreshState = useCallback(async () => {
    const [nextResolved, nextStorage] = await Promise.all([
      loadResolvedEquipment3DState(equipment),
      requestPersistentStorageAndEstimate(),
    ]);
    setResolved(nextResolved);
    setStorageInfo(nextStorage);
    if (nextResolved.overrideState.driveFolderUrl) {
      setDriveFolderInput((prev) => prev || nextResolved.overrideState.driveFolderUrl || '');
    }
    return nextResolved;
  }, [equipment]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setStatusMessage(null);
    setDuplicateConflict(null);
    void refreshState();
  }, [isOpen, initialTab, refreshState]);

  useEffect(() => {
    const unsub = initGoogleDriveAuth((user, hasToken) => {
      setDriveConnected(hasToken);
      setDriveUserEmail(user?.email || null);
    });
    return () => unsub();
  }, []);

  const handleStageDeviceFile = async (file: File) => {
    setStatusMessage(null);
    setDuplicateConflict(null);
    const check = validateLocal3DFile(file);
    if (!check.ok) {
      setStatusMessage({ type: 'error', text: check.error || 'Arquivo 3D inválido.' });
      return;
    }

    setInspectingFile(true);
    setStagedFile(file);
    setStagedReport(null);
    setStagedBuffer(null);
    setStagedName(file.name.replace(/\.[^/.]+$/, ''));

    try {
      const buffer = await file.arrayBuffer();
      const report = await validateAndInspect3DFile(buffer, file.name);
      setStagedBuffer(buffer);
      setStagedReport(report);
      setStatusMessage({
        type: 'info',
        text: `Arquivo "${file.name}" validado (${report.meshCount} malhas, ${report.triangleCount.toLocaleString('pt-BR')} triângulos). Escolha como instalar abaixo.`,
      });
    } catch (err) {
      setStagedFile(null);
      setStagedBuffer(null);
      setStagedReport(null);
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Arquivo 3D inválido ou corrompido.',
      });
    } finally {
      setInspectingFile(false);
    }
  };

  const handleInstallStagedDeviceFile = async (replaceDuplicate = false) => {
    if (!stagedFile || !stagedBuffer) return;
    setStatusMessage(null);
    setImportProgress({
      stage: 'saving',
      percent: 40,
      message: `Instalando "${stagedFile.name}" para ${equipment.model}...`,
    });

    try {
      const res = await saveValidatedBufferForEquipment({
        equipment,
        buffer: stagedBuffer,
        fileName: stagedFile.name,
        mimeType: stagedFile.type || 'model/gltf-binary',
        customName: stagedName,
        role: stagedRole,
        source: 'device',
        mode: stagedMode,
        replaceDuplicateIfFound: replaceDuplicate,
        syncToServerIfAdmin: canSyncServer,
        onProgress: setImportProgress,
      });
      setResolved(res.resolved);
      onStateChanged(res.resolved);
      setStagedFile(null);
      setStagedBuffer(null);
      setStagedReport(null);
      setDuplicateConflict(null);
      setImportProgress(null);
      setStatusMessage({
        type: 'success',
        text: `Modelo "${res.record.name}" instalado e ativado offline para ${res.resolved.equipmentLabel}.`,
      });
      const nextQuota = await requestPersistentStorageAndEstimate();
      setStorageInfo(nextQuota);
    } catch (err) {
      setImportProgress(null);
      if (err instanceof Duplicate3DModelError) {
        setDuplicateConflict({
          existing: err.existingModel,
          source: 'device',
        });
        return;
      }
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao instalar o modelo 3D.',
      });
    }
  };

  const handleQuickReplaceModelFile = async (file: File) => {
    if (!targetReplaceModelId) return;
    setBusyActionId(targetReplaceModelId);
    setStatusMessage(null);
    try {
      const res = await importDeviceFileForEquipment({
        equipment,
        file,
        mode: 'replace_active',
        targetModelIdToReplace:
          targetReplaceModelId === ORIGINAL_BUILTIN_MODEL_ID
            ? undefined
            : targetReplaceModelId,
        syncToServerIfAdmin: canSyncServer,
        onProgress: setImportProgress,
      });
      setResolved(res.resolved);
      onStateChanged(res.resolved);
      setImportProgress(null);
      setTargetReplaceModelId(null);
      setStatusMessage({
        type: 'success',
        text: `Modelo substituído por "${res.record.name}" com preservação dos dados do equipamento.`,
      });
      const nextQuota = await requestPersistentStorageAndEstimate();
      setStorageInfo(nextQuota);
    } catch (err) {
      setImportProgress(null);
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao substituir modelo 3D.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    setDriveError(null);
    try {
      const { user } = await signInGoogleDrive();
      setDriveConnected(true);
      setDriveUserEmail(user.email || null);
      if (driveFolderInput.trim()) {
        await handleLoadDriveFolder();
      }
    } catch (err) {
      setDriveError(
        err instanceof Error ? err.message : 'Não foi possível conectar ao Google Drive.'
      );
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleDisconnectDrive = async () => {
    await signOutGoogleDrive().catch(() => {});
    setDriveConnected(false);
    setDriveUserEmail(null);
    setDriveFiles([]);
    setDriveFolderInfo(null);
  };

  const handleLoadDriveFolder = async () => {
    const raw = driveFolderInput.trim();
    const folderId = extractDriveFolderId(raw);
    if (!folderId) {
      setDriveError(
        'Informe um link válido de pasta do Google Drive (ex.: https://drive.google.com/drive/folders/...).'
      );
      return;
    }

    setDriveLoading(true);
    setDriveError(null);
    try {
      const savedResolved = await saveEquipmentDriveFolderUrl(equipment, raw);
      setResolved(savedResolved);

      const { folder, files } = await listDriveFolder3DModels(folderId);
      setDriveFolderInfo(folder);
      setDriveFiles(files);
      if (files.length === 0) {
        setDriveError(
          `Nenhum arquivo .GLB ou .GLTF encontrado na pasta "${folder.name}".`
        );
      }
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'auth_required') {
        setDriveConnected(false);
      }
      setDriveError(
        err instanceof Error ? err.message : 'Erro ao consultar pasta do Google Drive.'
      );
    } finally {
      setDriveLoading(false);
    }
  };

  const handleImportDriveFile = async (
    file: DriveFileItem,
    modeOverride?: ImportInstallMode,
    replaceDuplicate = false
  ) => {
    setImportingDriveFileId(file.id);
    setStatusMessage(null);
    setDriveError(null);
    setDuplicateConflict(null);

    try {
      const res = await importDriveFileForEquipment({
        equipment,
        driveFile: file,
        driveFolderId: driveFolderInfo?.id,
        mode: modeOverride || driveInstallMode,
        replaceDuplicateIfFound: replaceDuplicate,
        syncToServerIfAdmin: canSyncServer,
        onProgress: setImportProgress,
      });
      setResolved(res.resolved);
      onStateChanged(res.resolved);
      setImportProgress(null);
      setStatusMessage({
        type: 'success',
        text: `"${res.record.name}" importado do Google Drive e salvo offline para ${res.resolved.equipmentLabel}.`,
      });
      const nextQuota = await requestPersistentStorageAndEstimate();
      setStorageInfo(nextQuota);
    } catch (err) {
      setImportProgress(null);
      if (err instanceof Duplicate3DModelError) {
        setDuplicateConflict({
          existing: err.existingModel,
          source: 'drive',
          driveFile: file,
        });
        return;
      }
      if (err instanceof DriveApiError && err.code === 'auth_required') {
        setDriveConnected(false);
      }
      setDriveError(
        err instanceof Error ? err.message : 'Falha ao importar arquivo do Google Drive.'
      );
    } finally {
      setImportingDriveFileId(null);
    }
  };

  const handleActivateModel = async (model: LocalEquipment3DModelRecord) => {
    setBusyActionId(model.id);
    setStatusMessage(null);
    try {
      const nextResolved = await activateEquipment3DModel(equipment, model.id);
      setResolved(nextResolved);
      onStateChanged(nextResolved);
      setStatusMessage({
        type: 'success',
        text: `Modelo "${model.name}" ativado no visualizador 3D sem recarregar a página.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao ativar modelo.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSetDefaultModel = async (model: LocalEquipment3DModelRecord) => {
    setBusyActionId(model.id);
    setStatusMessage(null);
    try {
      const nextResolved = await setDefaultEquipment3DModel(equipment, model.id);
      setResolved(nextResolved);
      onStateChanged(nextResolved);
      setStatusMessage({
        type: 'success',
        text: `"${model.name}" definido como modelo padrão de ${nextResolved.equipmentLabel}.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao definir modelo padrão.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyActionId(target.id);
    setDeleteTarget(null);
    setStatusMessage(null);
    try {
      const nextResolved = await deleteEquipment3DModel(equipment, target.id);
      setResolved(nextResolved);
      onStateChanged(nextResolved);
      const nextQuota = await requestPersistentStorageAndEstimate();
      setStorageInfo(nextQuota);
      setStatusMessage({
        type: 'success',
        text: `Modelo "${target.name}" excluído. Todos os vídeos, PDFs, links e componentes do equipamento foram preservados.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao excluir modelo 3D.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRestoreOriginal = async () => {
    setBusyActionId('restore-original');
    setStatusMessage(null);
    try {
      const nextResolved = await restoreOriginalEquipment3DModel(equipment);
      setResolved(nextResolved);
      onStateChanged(nextResolved);
      setStatusMessage({
        type: 'success',
        text: `Modelo 3D original de ${nextResolved.equipmentLabel} restaurado e ativado.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao restaurar modelo original.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCleanUnused = async () => {
    setBusyActionId('clean-unused');
    setStatusMessage(null);
    try {
      const { removedCount, resolved: nextResolved } =
        await cleanUnusedEquipment3DModels(equipment);
      setResolved(nextResolved);
      onStateChanged(nextResolved);
      const nextQuota = await requestPersistentStorageAndEstimate();
      setStorageInfo(nextQuota);
      setStatusMessage({
        type: 'info',
        text:
          removedCount > 0
            ? `${removedCount} modelo(s) não utilizado(s) removido(s) com segurança.`
            : 'Nenhum modelo ocioso para limpar neste equipamento.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao limpar modelos não utilizados.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleExportModel = async (model: LocalEquipment3DModelRecord) => {
    setBusyActionId(model.id);
    setStatusMessage(null);
    try {
      await exportEquipment3DModelDownload(model, appId);
      setStatusMessage({
        type: 'success',
        text: `Download iniciado para "${model.fileName}".`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível exportar o arquivo.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const filteredDriveFiles = useMemo(() => {
    const q = driveSearch.trim().toLowerCase();
    if (!q) return driveFiles;
    return driveFiles.filter((f) => f.name.toLowerCase().includes(q));
  }, [driveFiles, driveSearch]);

  if (!isOpen) return null;

  const equipmentLabel =
    resolved?.equipmentLabel || `${equipment.manufacturer} ${equipment.model}`.trim();
  const activeId = resolved?.effectiveActiveAssetId || '';
  const localModels = resolved?.localModels || [];
  const unusedCount = localModels.filter(
    (m) => m.id !== ORIGINAL_BUILTIN_MODEL_ID && m.id !== activeId && !m.isDefault
  ).length;
  const originalMissingOrInactive =
    Boolean(resolved?.overrideState.hideOriginalModel) ||
    activeId !== ORIGINAL_BUILTIN_MODEL_ID;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 p-2 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Gerenciador de Modelos 3D"
    >
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-900/80">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Box className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold tracking-tight sm:text-lg">
                  GERENCIADOR DE MODELOS 3D
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                    Equipamento: {equipmentLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-700 tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    <HardDrive className="h-3.5 w-3.5 text-emerald-500" />
                    {localModels.length} modelo(s) local(is)
                    {storageInfo?.supported && storageInfo.usageBytes > 0
                      ? ` • ${formatBytesCompact(storageInfo.usageBytes)} usados`
                      : ''}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Fechar Gerenciador de Modelos 3D"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-slate-200 bg-slate-100/70 p-2 dark:border-slate-800 dark:bg-slate-900/50">
          <button
            type="button"
            onClick={() => setActiveTab('my_models')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
              activeTab === 'my_models'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="h-4 w-4 shrink-0" />
            <span className="truncate">Meus Modelos 3D</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('device')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
              activeTab === 'device'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <FileUp className="h-4 w-4 shrink-0" />
            <span className="truncate">Importar Dispositivo</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('drive')}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
              activeTab === 'drive'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Cloud className="h-4 w-4 shrink-0" />
            <span className="truncate">Google Drive</span>
          </button>
        </div>

        {/* Hidden native inputs */}
        <input
          ref={deviceFileInputRef}
          type="file"
          accept=".glb,.gltf,.stl,.obj,model/gltf-binary,model/gltf+json,application/octet-stream"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void handleStageDeviceFile(f);
          }}
        />
        <input
          ref={replaceFileInputRef}
          type="file"
          accept=".glb,.gltf,.stl,.obj,model/gltf-binary,model/gltf+json,application/octet-stream"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void handleQuickReplaceModelFile(f);
          }}
        />

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {/* Progress Bar */}
          {importProgress && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {importProgress.message}
                </span>
                <span className="tabular-nums">{importProgress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-amber-500 transition-all duration-200"
                  style={{ width: `${importProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {/* Status Feedback */}
          {statusMessage && (
            <div
              className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-sm ${
                statusMessage.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : statusMessage.type === 'error'
                  ? 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-200'
                  : 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {statusMessage.type === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{statusMessage.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="rounded p-1 opacity-70 hover:opacity-100"
                aria-label="Dispensar aviso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Duplicate Conflict Banner */}
          {duplicateConflict && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 text-sm">
                  <p className="font-bold text-amber-800 dark:text-amber-200">
                    Arquivo duplicado detectado neste equipamento
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    O modelo <strong>{duplicateConflict.existing.name}</strong> (
                    {duplicateConflict.existing.fileName}) já está instalado em{' '}
                    <strong>{equipmentLabel}</strong>. Deseja substituir o arquivo existente?
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDuplicateConflict(null)}
                    className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (duplicateConflict.source === 'device') {
                        void handleInstallStagedDeviceFile(true);
                      } else if (duplicateConflict.driveFile) {
                        void handleImportDriveFile(
                          duplicateConflict.driveFile,
                          driveInstallMode,
                          true
                        );
                      }
                    }}
                    className="min-h-[42px] rounded-lg bg-amber-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    Substituir existente
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: MEUS MODELOS 3D (OFFLINE LIBRARY PER EQUIPMENT) */}
          {activeTab === 'my_models' && (
            <div className="space-y-4">
              {/* Top Actions */}
              <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/60">
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  <p className="font-bold text-slate-800 dark:text-slate-200">
                    MEUS MODELOS 3D — Armazenamento Offline Local
                  </p>
                  <p className="mt-0.5">
                    Os arquivos ficam salvos somente neste equipamento ({equipmentLabel}) e funcionam sem internet.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {originalMissingOrInactive && (
                    <button
                      type="button"
                      disabled={busyActionId === 'restore-original'}
                      onClick={() => void handleRestoreOriginal()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-4 w-4 text-amber-500" />
                      Restaurar Modelo Original
                    </button>
                  )}

                  {unusedCount > 0 && (
                    <button
                      type="button"
                      disabled={busyActionId === 'clean-unused'}
                      onClick={() => void handleCleanUnused()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Sparkles className="h-4 w-4 text-sky-500" />
                      Limpar não utilizados ({unusedCount})
                    </button>
                  )}
                </div>
              </div>

              {/* Models List */}
              {localModels.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-10 text-center dark:border-slate-700 dark:bg-slate-900/40">
                  <Box className="mb-3 h-10 w-10 text-slate-400" />
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Nenhum modelo 3D ativo neste equipamento
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-400">
                    Importe um arquivo .GLB do seu celular, computador ou Google Drive, ou restaure o modelo estrutural original.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('device')}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400"
                    >
                      <Upload className="h-4 w-4" />
                      Importar GLB do Dispositivo
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRestoreOriginal()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Restaurar Original
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {localModels.map((model) => {
                    const isActive = model.id === activeId;
                    const isOriginal = model.id === ORIGINAL_BUILTIN_MODEL_ID;
                    const isBusy = busyActionId === model.id;

                    return (
                      <div
                        key={model.id}
                        className={`rounded-xl border p-4 transition ${
                          isActive
                            ? 'border-amber-500/60 bg-amber-500/5'
                            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70'
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="truncate text-sm font-extrabold sm:text-base">
                                {model.name}
                              </h3>
                              <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {model.format}
                              </span>
                              <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {ROLE_LABELS[model.role]}
                              </span>
                              {isActive && (
                                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                  Ativo na cena
                                </span>
                              )}
                              {model.isDefault && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                  <Star className="h-3 w-3" />
                                  Padrão
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums dark:text-slate-400">
                              <span>
                                Equipamento: <strong className="text-slate-800 dark:text-slate-200">{model.equipmentLabel}</strong>
                              </span>
                              <span>Arquivo: {model.fileName}</span>
                              <span>
                                Tamanho:{' '}
                                {model.sizeBytes > 0
                                  ? formatBytesCompact(model.sizeBytes)
                                  : 'Integrado'}
                              </span>
                              <span>Importado em: {formatDatePtBr(model.importedAt)}</span>
                              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {model.installedOffline ? 'Instalado Offline' : 'Remoto'}
                              </span>
                            </div>

                            {(model.meshCount || model.triangleCount) && (
                              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                                {model.meshCount ?? 0} malha(s) •{' '}
                                {(model.triangleCount ?? 0).toLocaleString('pt-BR')} triângulos •{' '}
                                {model.textureCount ?? 0} textura(s)
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Actions Row */}
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                          <button
                            type="button"
                            disabled={isBusy || isActive}
                            onClick={() => void handleActivateModel(model)}
                            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition ${
                              isActive
                                ? 'cursor-default border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-50'
                            }`}
                          >
                            <Eye className="h-4 w-4" />
                            {isActive ? 'Em Exibição' : 'Abrir'}
                          </button>

                          {!model.isDefault && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSetDefaultModel(model)}
                              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Star className="h-4 w-4 text-amber-500" />
                              Definir Padrão
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setTargetReplaceModelId(model.id);
                              replaceFileInputRef.current?.click();
                            }}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <RefreshCw className="h-4 w-4 text-sky-500" />
                            Substituir
                          </button>

                          {!isOriginal && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleExportModel(model)}
                              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Download className="h-4 w-4 text-emerald-500" />
                              Exportar / Baixar
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setDeleteTarget(model)}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/10 px-3 text-xs font-bold text-red-700 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                          >
                            <Trash2 className="h-4 w-4" />
                            Excluir
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: IMPORTAR DO DISPOSITIVO (MOBILE ANDROID + PC DRAG & DROP) */}
          {activeTab === 'device' && (
            <div className="space-y-4">
              {/* Dropzone & Large Mobile Touch CTA */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void handleStageDeviceFile(dropped);
                }}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
                  isDraggingFile
                    ? 'border-amber-500 bg-amber-500/10'
                    : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50'
                }`}
              >
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Upload className="h-7 w-7" />
                </div>
                <h3 className="text-base font-extrabold">
                  Importar Modelo 3D (.GLB ou .GLTF)
                </h3>
                <p className="mt-1 max-w-lg text-xs text-slate-600 dark:text-slate-400">
                  No computador, arraste e solte o arquivo aqui. No celular Android ou tablet, toque no botão abaixo para abrir a pasta de downloads ou gerenciador de arquivos.
                </p>

                <button
                  type="button"
                  disabled={inspectingFile}
                  onClick={() => deviceFileInputRef.current?.click()}
                  className="mt-4 inline-flex min-h-[50px] w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {inspectingFile ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Validando arquivo 3D...
                    </>
                  ) : (
                    <>
                      <FolderOpen className="h-5 w-5" />
                      Selecionar Arquivo no Dispositivo
                    </>
                  )}
                </button>
              </div>

              {/* Staged Pre-Import Validation & Config Card */}
              {stagedFile && stagedReport && (
                <div className="space-y-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/5 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Arquivo validado e íntegro
                      </span>
                      <h4 className="mt-1.5 text-sm font-extrabold">{stagedFile.name}</h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStagedFile(null);
                        setStagedBuffer(null);
                        setStagedReport(null);
                      }}
                      className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      Limpar seleção
                    </button>
                  </div>

                  {/* Geometry Stats */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                      <p className="text-[11px] text-slate-500">Tamanho</p>
                      <p className="text-sm font-extrabold tabular-nums">
                        {formatBytesCompact(stagedReport.sizeBytes)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                      <p className="text-[11px] text-slate-500">Malhas</p>
                      <p className="text-sm font-extrabold tabular-nums">
                        {stagedReport.meshCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                      <p className="text-[11px] text-slate-500">Triângulos</p>
                      <p className="text-sm font-extrabold tabular-nums">
                        {stagedReport.triangleCount.toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                      <p className="text-[11px] text-slate-500">Texturas / Materiais</p>
                      <p className="text-sm font-extrabold tabular-nums">
                        {stagedReport.textureCount} / {stagedReport.materialCount}
                      </p>
                    </div>
                  </div>

                  {stagedReport.warnings.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                      {stagedReport.warnings.join(' ')}
                    </div>
                  )}

                  {/* Options */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Nome de exibição
                      </label>
                      <input
                        type="text"
                        value={stagedName}
                        onChange={(e) => setStagedName(e.target.value)}
                        placeholder="Ex.: EX1200-7_Custom"
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Tipo do modelo
                      </label>
                      <select
                        value={stagedRole}
                        onChange={(e) => setStagedRole(e.target.value as Equipment3DModelRole)}
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="custom">Modelo personalizado (Substituto)</option>
                        <option value="complementary">Modelo complementar</option>
                        <option value="component">Subconjunto / Componente</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Ação ao instalar
                      </label>
                      <select
                        value={stagedMode}
                        onChange={(e) => setStagedMode(e.target.value as ImportInstallMode)}
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="replace_active">Substituir modelo ativo (manter backup)</option>
                        <option value="set_default">Definir como padrão do equipamento</option>
                        <option value="add">Adicionar sem substituir padrão</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleInstallStagedDeviceFile(false)}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-extrabold text-white transition hover:bg-emerald-500"
                  >
                    <CheckCircle2 className="h-5 w-5" />
                    Instalar e Salvar Offline em {equipmentLabel}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: GOOGLE DRIVE FOLDER IMPORT */}
          {activeTab === 'drive' && (
            <div className="space-y-4">
              {/* Auth Banner */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/60">
                <div className="space-y-1">
                  <p className="text-sm font-extrabold">
                    {driveConnected
                      ? 'Conta Google conectada ao Drive'
                      : 'Conectar ao Google Drive'}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {driveConnected
                      ? `Sessão ativa${driveUserEmail ? ` (${driveUserEmail})` : ''}. Pastas compartilhadas e próprias são listadas conforme suas permissões.`
                      : 'Para listar e importar modelos GLB do Google Drive, autorize o acesso somente leitura com sua conta Google.'}
                  </p>
                </div>

                {driveConnected ? (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectDrive()}
                    className="min-h-[44px] shrink-0 rounded-lg border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Desconectar Google
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={driveConnecting}
                    onClick={() => void handleConnectDrive()}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-bold text-slate-900 shadow-sm hover:bg-slate-50 disabled:opacity-50"
                  >
                    {driveConnecting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Cloud className="h-4 w-4 text-sky-600" />
                    )}
                    Sign in with Google
                  </button>
                )}
              </div>

              {/* Drive Folder Link Form */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Link ou ID da pasta do Google Drive (salvo para {equipmentLabel})
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    value={driveFolderInput}
                    onChange={(e) => setDriveFolderInput(e.target.value)}
                    placeholder="https://drive.google.com/drive/folders/1A2B3C..."
                    className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={driveLoading || !driveConnected || !driveFolderInput.trim()}
                    onClick={() => void handleLoadDriveFolder()}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    {driveLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FolderOpen className="h-4 w-4" />
                    )}
                    Listar Modelos GLB
                  </button>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={driveSearch}
                      onChange={(e) => setDriveSearch(e.target.value)}
                      placeholder="Filtrar arquivos na pasta..."
                      className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <select
                    value={driveInstallMode}
                    onChange={(e) => setDriveInstallMode(e.target.value as ImportInstallMode)}
                    className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="replace_active">Ao importar: Substituir modelo ativo</option>
                    <option value="set_default">Ao importar: Definir como padrão</option>
                    <option value="add">Ao importar: Adicionar complementar</option>
                  </select>
                </div>
              </div>

              {driveError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-800 dark:text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{driveError}</span>
                </div>
              )}

              {/* Folder Info & Files */}
              {driveFolderInfo && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      Pasta: <strong className="text-slate-900 dark:text-slate-100">{driveFolderInfo.name}</strong> ({filteredDriveFiles.length} arquivo(s) 3D)
                    </span>
                    {driveFolderInfo.webViewLink && (
                      <a
                        href={driveFolderInfo.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-sky-600 hover:underline dark:text-sky-400"
                      >
                        Abrir pasta
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {filteredDriveFiles.map((file) => {
                      const ext = file.name.toLowerCase().endsWith('.gltf') ? 'GLTF' : 'GLB';
                      const sizeBytes = Number(file.size || 0);
                      const isImportingThis = importingDriveFileId === file.id;
                      const showPreview = drivePreviewFileId === file.id;

                      return (
                        <div
                          key={file.id}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/70"
                        >
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-bold">{file.name}</span>
                                <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                  {ext}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                                Tamanho: {sizeBytes > 0 ? formatBytesCompact(sizeBytes) : '—'} •
                                Modificado: {formatDatePtBr(file.modifiedTime)}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setDrivePreviewFileId(showPreview ? null : file.id)
                                }
                                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                {showPreview ? 'Ocultar detalhes' : 'Detalhes'}
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(importingDriveFileId)}
                                onClick={() => void handleImportDriveFile(file, 'add')}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <Download className="h-4 w-4 text-sky-500" />
                                Salvar Offline
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(importingDriveFileId)}
                                onClick={() => void handleImportDriveFile(file)}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                              >
                                {isImportingThis ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-4 w-4" />
                                )}
                                Importar e Ativar
                              </button>
                            </div>
                          </div>

                          {showPreview && (
                            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                              <p>
                                <strong>ID Drive:</strong> {file.id}
                              </p>
                              <p className="mt-1">
                                <strong>Destino:</strong> {equipmentLabel} (armazenamento local offline em IndexedDB)
                              </p>
                              <p className="mt-1">
                                <strong>MIME:</strong> {file.mimeType || 'model/gltf-binary'}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mandatory Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-3d-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-600 dark:text-red-400">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 id="confirm-delete-3d-title" className="text-base font-extrabold">
                  Excluir modelo 3D
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  Tem certeza de que deseja excluir este modelo 3D? Essa ação removerá somente o arquivo selecionado, preservando os demais dados do equipamento.
                </p>
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  Modelo selecionado: <strong className="text-slate-900 dark:text-slate-100">{deleteTarget.name}</strong> ({deleteTarget.fileName})
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-extrabold text-white hover:bg-red-500"
              >
                Excluir somente modelo 3D
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
