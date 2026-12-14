import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  Award,
  BookOpen,
  Box,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSearch,
  FileText,
  FolderOpen,
  GraduationCap,
  Hand,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Link2,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Video,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import {
  Annotation3DItem,
  Annotation3DType,
  Equipment3DTrainingProject,
  EquipmentModel,
  EquipmentSpecFieldKey,
  GestureCommandType,
  LibraryModel3DRecord,
  Model3DAsset,
  Model3DAttachedImage,
  Scene3DImageItem,
  Scene3DImagePlacement,
  ScopedAppPackage,
  ScopedEquipmentDataSelection,
  TrainingContent,
  TrainingWorkspaceMode,
  UnifiedMediaViewerItem,
  UserRole,
} from '../types/mining';
import {
  Equipment3DViewer,
  Equipment3DViewerHandle,
} from './Equipment3DViewer';
import { Scene3DViewer } from './Scene3DViewer';
import { ErrorBoundary } from './ErrorBoundary';
import { ContentCard } from './ContentCard';
import { validateUploadedFile } from '../utils/security';
import { generateAi3DFromAttachment } from '../services/ai3dService';
import {
  buildDefaultEquipmentDataSelection,
  countSelectedEquipmentDataItems,
  loadScopedAppsLocal,
} from '../services/scopedAppService';
import {
  DetectedComponentInfo,
} from './ComponentInspectionDrawer';
import { StudioPanelTab, TrainingStudioPanels } from './TrainingStudioPanels';
import { AnnotationTransformMode } from './Scene3DOverlays';
import { InteractiveObjectContentModal } from './AnnotationObjectInspector';
import {
  buildHitachiEx1200PrototypeProject,
  ensureHitachiEx1200PrototypeProject,
} from '../constants/ex1200Prototype';
import { DEFAULT_INTERACTION_SETTINGS } from '../services/handTrackingService';
import {
  deleteBinary3DAssetLocal,
  getAllBinary3DAssetIdsLocal,
  saveBinary3DAssetLocal,
} from '../db/indexedDb';
import { resolveAssetOfflineAvailability } from '../utils/mobile3dUtils';
import {
  createEmptyTrainingProject,
  exportTrainingProjectBackupJson,
  generateTrainingProjectPdfReport,
  parseProjectBackupJson,
} from '../services/projectExportService';
import { buildAppAssetUrl, getAuthBearerToken } from '../services/authService';
import { Model3DLibraryModal } from './Model3DLibraryModal';
import { Model3DManagerModal } from './Model3DManagerModal';
import { InternalMediaViewerModal } from './InternalMediaViewerModal';
import {
  inferModel3DCategory,
  listLibraryModels3D,
  toEquipmentModel3DAsset,
  uploadAndRegisterLibraryModel3D,
} from '../services/model3dLibraryService';
import {
  activateEquipment3DModel,
  loadResolvedEquipment3DState,
  ResolvedEquipment3DState,
  resolveEquipment3DStateSync,
  restoreOriginalEquipment3DModel,
} from '../services/model3dManagerService';
import { normalizeVoiceText } from '../services/voiceCommandService';
import { useVoiceTrainingAssistant } from '../hooks/useVoiceTrainingAssistant';
import { VoiceCommandsHelpPanel } from './VoiceCommandsHelpPanel';
import {
  Interactive3DWorkspace,
  WorkspaceHandCursorState,
} from './Interactive3DWorkspace';
import {
  isVideoLikeUrl,
  resolveComponentAttachmentToMediaItem,
} from '../utils/mediaEmbedUtils';

interface EquipmentDetailViewProps {
  equipment: EquipmentModel;
  allEquipments?: EquipmentModel[];
  onSelectEquipmentById?: (equipmentId: string) => void;
  contents: TrainingContent[];
  canCreate: boolean;
  canManageEquipment?: boolean;
  canEditContent?: boolean;
  canHideContent?: boolean;
  canGenerateApp?: boolean;
  userRole?: UserRole;
  actorName?: string;
  deviceMode?: 'auto' | 'mobile' | 'desktop';
  scopedEquipmentData?: ScopedEquipmentDataSelection;
  scopedApps?: ScopedAppPackage[];
  onEditEquipment?: (equipment: EquipmentModel) => void;
  onUpdateEquipment?: (equipment: EquipmentModel, auditAction?: string) => Promise<void> | void;
  onQuickEditContent?: (content: TrainingContent) => void;
  onToggleHideContent?: (content: TrainingContent) => void;
  onDuplicateContent?: (content: TrainingContent) => void;
  onGenerateApp?: (
    equipment: EquipmentModel,
    selectedContentIds?: string[],
    selectedEquipmentData?: ScopedEquipmentDataSelection
  ) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onBack: () => void;
  onAddContentForEquipment: (equipment: EquipmentModel, defaultCategoryId?: string) => void;
  onExportEquipmentPdf: (equipment: EquipmentModel) => void;
  onOpenDetail: (content: TrainingContent) => void;
  onAccessUrl: (content: TrainingContent) => void;
  onOpenQr: (content: TrainingContent) => void;
  onExportPdf: (content: TrainingContent) => void;
  onToggleOffline: (content: TrainingContent) => void;
  onToggleFavorite: (content: TrainingContent) => void;
}

const DEFAULT_ASSET_ID = 'default-procedural-3d';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo local.'));
    reader.readAsDataURL(file);
  });
}

function upload3DBinaryWithProgress(
  file: File,
  assetId: string,
  onProgress: (pct: number) => void
): Promise<string | undefined> {
  return new Promise((resolve) => {
    try {
      const xhr = new XMLHttpRequest();
      xhr.withCredentials = true;
      xhr.open(
        'POST',
        `/api/assets3d/upload?filename=${encodeURIComponent(file.name)}`,
        true
      );
      const token = getAuthBearerToken();
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('x-asset-id', assetId);
      xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = JSON.parse(xhr.responseText) as {
              fileServerUrl?: string;
              url?: string;
            };
            resolve(data.fileServerUrl || data.url);
          } catch {
            resolve(undefined);
          }
        } else {
          resolve(undefined);
        }
      };
      xhr.onerror = () => resolve(undefined);
      xhr.send(file);
    } catch {
      resolve(undefined);
    }
  });
}

export const EquipmentDetailView: React.FC<EquipmentDetailViewProps> = ({
  equipment,
  allEquipments = [],
  onSelectEquipmentById,
  contents,
  canCreate,
  canManageEquipment = false,
  canEditContent = false,
  canHideContent = false,
  canGenerateApp = false,
  userRole,
  actorName = 'Usuário',
  scopedEquipmentData,
  scopedApps,
  deviceMode = 'auto',
  onEditEquipment,
  onUpdateEquipment,
  onQuickEditContent,
  onToggleHideContent,
  onDuplicateContent,
  onGenerateApp,
  onNotify,
  onBack,
  onAddContentForEquipment,
  onExportEquipmentPdf,
  onOpenDetail,
  onAccessUrl,
  onOpenQr,
  onExportPdf,
  onToggleOffline,
  onToggleFavorite,
}) => {
  const viewerRef = useRef<Equipment3DViewerHandle | null>(null);
  const splitWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const [offline3DCachedIds, setOffline3DCachedIds] = useState<Set<string>>(() => new Set());
  const [filterTab, setFilterTab] = useState<'all' | 'manuals' | 'videos' | 'diag' | 'hidraulica'>('all');
  const [viewMode, setViewMode] = useState<'3d' | 'photo'>('3d');
  const [selected3DHint, setSelected3DHint] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedAppIds, setSelectedAppIds] = useState<string[]>([]);
  const [selectedEquipmentData, setSelectedEquipmentData] = useState<ScopedEquipmentDataSelection>(
    () => buildDefaultEquipmentDataSelection(equipment)
  );
  const [showFilesPanel, setShowFilesPanel] = useState(true);
  const [filesPanelSearch, setFilesPanelSearch] = useState('');
  const [filesPanelKind, setFilesPanelKind] = useState<'all' | 'manuals' | 'attachments' | 'links'>('all');

  const canUseInstructorMode =
    userRole === 'admin' || userRole === 'instructor' || canManageEquipment;
  const [workspaceMode, setWorkspaceMode] = useState<TrainingWorkspaceMode>(() =>
    canUseInstructorMode ? 'instructor' : 'student'
  );
  const canEditStudio = canUseInstructorMode && workspaceMode === 'instructor';

  const [detectedComponents, setDetectedComponents] = useState<DetectedComponentInfo[]>([]);
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [xrayMode, setXrayMode] = useState(false);
  const [explodeValue, setExplodeValue] = useState(0);
  const [optimizeTextures, setOptimizeTextures] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioPanelTab>('components');
  const [showStudioPanel, setShowStudioPanel] = useState(true);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [transformMode, setTransformMode] = useState<AnnotationTransformMode>('translate');
  const [activeContentObject, setActiveContentObject] = useState<Annotation3DItem | null>(null);
  const [lastDetectedGesture, setLastDetectedGesture] = useState<{
    gesture: GestureCommandType;
    targetId?: string;
    at: number;
  } | null>(null);
  const availableApps = useMemo(
    () => (scopedApps ? scopedApps : loadScopedAppsLocal()),
    [scopedApps, equipment.id]
  );
  const [placementAnnotationDraft, setPlacementAnnotationDraft] = useState<{
    active: boolean;
    type: Annotation3DType;
    text: string;
    color: string;
  }>({
    active: false,
    type: 'interactive_box',
    text: 'Ponto de Inspeção',
    color: '#F28C28',
  });
  const [uploadProgress, setUploadProgress] = useState<{
    active: boolean;
    label: string;
    pct: number;
  } | null>(null);

  const [projectedImageUrl, setProjectedImageUrl] = useState<string | null>(null);
  const [aiPromptInput, setAiPromptInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ text: string; kind: 'info' | 'warning' } | null>(null);
  const [confirmRemoveAssetId, setConfirmRemoveAssetId] = useState<string | null>(null);
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [fullscreenImageModal, setFullscreenImageModal] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [pendingAction3D, setPendingAction3D] = useState<'fullscreen' | 'photo' | null>(null);
  const [scene3dLabOpen, setScene3dLabOpen] = useState(false);
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [modelManagerOpen, setModelManagerOpen] = useState(false);
  const [resolved3DState, setResolved3DState] = useState<ResolvedEquipment3DState | null>(null);
  const [libraryModels, setLibraryModels] = useState<LibraryModel3DRecord[]>([]);
  const [mediaViewerItem, setMediaViewerItem] = useState<UnifiedMediaViewerItem | null>(null);
  const [sideMediaItem, setSideMediaItem] = useState<UnifiedMediaViewerItem | null>(null);
  const [area2Cursor, setArea2Cursor] = useState<WorkspaceHandCursorState | null>(null);

  useEffect(() => {
    if (!canUseInstructorMode) {
      setWorkspaceMode('student');
    }
  }, [canUseInstructorMode]);

  useEffect(() => {
    setProjectedImageUrl(null);
    setAiNotice(null);
    setSelected3DHint(null);
    setSelectedComponentId(null);
    setInspectionOpen(false);
    setSideMediaItem(null);
    setArea2Cursor(null);
    setXrayMode(false);
    setExplodeValue(0);
    setSelectedAnnotationId(null);
    setActiveContentObject(null);
    setLastDetectedGesture(null);
    setPlacementAnnotationDraft((prev) => ({ ...prev, active: false }));
    setConfirmRemoveAssetId(null);
    setCapturedPhotoUrl(null);
    setFullscreenImageModal(null);
    setPendingAction3D(null);
    setSelectionMode(false);
    setSelectedAppIds([]);
    setSelectedEquipmentData(buildDefaultEquipmentDataSelection(equipment));
    setFilesPanelSearch('');
    setFilesPanelKind('all');
    setScene3dLabOpen(false);
  }, [equipment.id]);

  useEffect(() => {
    let active = true;
    getAllBinary3DAssetIdsLocal()
      .then((ids) => {
        if (active) setOffline3DCachedIds(new Set(ids));
      })
      .catch(() => undefined);
    listLibraryModels3D()
      .then((list) => {
        if (active) setLibraryModels(list);
      })
      .catch(() => undefined);
    loadResolvedEquipment3DState(equipment)
      .then((state) => {
        if (active) setResolved3DState(state);
      })
      .catch(() => {
        if (active) setResolved3DState(resolveEquipment3DStateSync(equipment, null));
      });
    return () => {
      active = false;
    };
  }, [equipment.id, equipment.model3DAssets?.length, equipment.active3DAssetId, equipment.hideDefaultProceduralModel]);

  useEffect(() => {
    if (!pendingAction3D || viewMode !== '3d') return;
    const timer = window.setTimeout(() => {
      if (pendingAction3D === 'fullscreen') {
        viewerRef.current?.enterFullscreenOnly3D();
      } else if (pendingAction3D === 'photo') {
        const snap = viewerRef.current?.takePhotoSnapshot();
        if (snap) setCapturedPhotoUrl(snap);
      }
      setPendingAction3D(null);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [pendingAction3D, viewMode]);

  useEffect(() => {
    if (!fullscreenImageModal) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setFullscreenImageModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenImageModal]);

  useEffect(() => {
    if (!scopedEquipmentData) return;
    if (!scopedEquipmentData.include3DModel && scopedEquipmentData.includePhoto) {
      setViewMode('photo');
    } else if (scopedEquipmentData.include3DModel) {
      setViewMode('3d');
    }
  }, [scopedEquipmentData]);

  // Independent 3D assets list: merges central assets + per-equipment local IndexedDB overrides
  const assetsList: Model3DAsset[] = useMemo(() => {
    if (resolved3DState && resolved3DState.equipmentId === equipment.id && resolved3DState.hasCustomOverride) {
      return resolved3DState.effectiveAssets;
    }
    const saved = equipment.model3DAssets || [];
    const filteredSaved = scopedEquipmentData
      ? saved.filter(
          (a) =>
            a.id === DEFAULT_ASSET_ID ||
            scopedEquipmentData.selected3DAssetIds.includes(a.id)
        )
      : saved;
    if (equipment.hideDefaultProceduralModel) {
      return filteredSaved.filter((a) => a.id !== DEFAULT_ASSET_ID);
    }
    const hasDefault = filteredSaved.some((a) => a.id === DEFAULT_ASSET_ID);
    if (hasDefault) return filteredSaved;
    const defaultEntry: Model3DAsset = {
      id: DEFAULT_ASSET_ID,
      name: `Modelo 3D Padrão (${equipment.model})`,
      sourceKind: 'procedural',
      attachedImages: [],
      createdAt: equipment.updatedAt || new Date().toISOString(),
    };
    return [defaultEntry, ...filteredSaved];
  }, [equipment, scopedEquipmentData, resolved3DState]);

  const activeAssetId =
    resolved3DState && resolved3DState.equipmentId === equipment.id && resolved3DState.hasCustomOverride
      ? resolved3DState.effectiveActiveAssetId
      : equipment.active3DAssetId === ''
      ? ''
      : equipment.active3DAssetId || assetsList[0]?.id || '';
  const activeAsset = useMemo(
    () => (activeAssetId ? assetsList.find((a) => a.id === activeAssetId) || assetsList[0] || null : null),
    [assetsList, activeAssetId]
  );
  const is3DStageEmpty = activeAsset === null;

  // Determine active texture shown on the 3D scene display board
  const effectiveTextureUrl = useMemo(() => {
    if (projectedImageUrl) return projectedImageUrl;
    if (activeAsset?.ai3DImageUrl) return activeAsset.ai3DImageUrl;
    const firstImg = activeAsset?.attachedImages?.[0];
    return firstImg?.ai3DImageUrl || firstImg?.dataUrl || null;
  }, [projectedImageUrl, activeAsset]);

  const availableGalleryImages = useMemo(() => {
    const list: Array<{ id: string; label: string; url: string }> = [];
    if (equipment.image) {
      list.push({
        id: 'eq-photo',
        label: `Foto ${equipment.model}`,
        url: equipment.image,
      });
    }
    if (activeAsset?.ai3DImageUrl) {
      list.push({
        id: 'ai-3d-render',
        label: 'Render 3D IA',
        url: activeAsset.ai3DImageUrl,
      });
    }
    for (const img of activeAsset?.attachedImages || []) {
      list.push({
        id: img.id,
        label: img.name.replace(/\.[^.]+$/, ''),
        url: img.ai3DImageUrl || img.dataUrl,
      });
    }
    return list;
  }, [equipment.image, equipment.model, activeAsset]);

  const handleSceneImagesChange = async (
    nextImages: Scene3DImageItem[],
    auditAction?: string
  ) => {
    if (!onUpdateEquipment) return;
    const updated: EquipmentModel = {
      ...equipment,
      scene3DImages: nextImages,
      updatedAt: new Date().toISOString(),
    };
    await onUpdateEquipment(updated, auditAction || 'Cenário 3D atualizado');
  };

  const handleAddImageTo3DScene = async (
    name: string,
    imageUrl: string,
    placement: Scene3DImagePlacement = 'stand'
  ) => {
    const current = equipment.scene3DImages || [];
    const idx = current.length;
    const staggerX = ((idx % 5) - 2) * 1.15;
    const position: [number, number, number] =
      placement === 'backdrop'
        ? [staggerX * 0.6, 2.3, -4.8]
        : placement === 'floor'
        ? [staggerX, 0.04, 2.6]
        : placement === 'floating'
        ? [2.8 + (idx % 3) * 0.5, 2.2, -1.2]
        : [-2.4 + (idx % 4) * 1.6, 1.45, -3.2];

    const item: Scene3DImageItem = {
      id: `s3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      imageUrl,
      placement,
      position,
      rotationY: placement === 'floating' ? -0.45 : placement === 'stand' ? 0.15 : 0,
      scale: placement === 'backdrop' ? 1.5 : placement === 'floor' ? 1.15 : 1.0,
      opacity: 1,
      visible: true,
      addedAt: new Date().toISOString(),
    };
    const next = [...current, item];
    setViewMode('3d');
    await handleSceneImagesChange(next, `Imagem adicionada ao cenário 3D: ${name}`);
    onNotify?.(`Imagem "${name}" colocada no cenário 3D!`, 'success');
  };

  const persistAssets = async (
    nextAssets: Model3DAsset[],
    nextActiveId: string,
    auditAction: string,
    extraPatch?: Partial<EquipmentModel>
  ) => {
    if (!onUpdateEquipment) return;
    const updated: EquipmentModel = {
      ...equipment,
      ...extraPatch,
      model3DAssets: nextAssets,
      active3DAssetId: nextActiveId,
      updatedAt: new Date().toISOString(),
    };
    await onUpdateEquipment(updated, auditAction);
  };

  const handleRemoveCurrentModelFromView = async () => {
    const removingDefault = activeAsset?.id === DEFAULT_ASSET_ID;
    const nextLocal = await activateEquipment3DModel(equipment, '').catch(() => null);
    if (nextLocal) setResolved3DState(nextLocal);
    if (canEditStudio && onUpdateEquipment) {
      await persistAssets(
        assetsList,
        '',
        'Modelo 3D removido da visualização principal (arquivos preservados)',
        removingDefault ? { hideDefaultProceduralModel: true } : undefined
      );
    }
    setSelected3DHint(null);
    setSelectedComponentId(null);
    onNotify?.('Visualização 3D limpa. Todos os arquivos continuam salvos no Gerenciador 3D.', 'info');
  };

  const handleRestoreDefaultModel = async () => {
    const nextLocal = await restoreOriginalEquipment3DModel(equipment).catch(() => null);
    if (nextLocal) setResolved3DState(nextLocal);
    const hasDefault = assetsList.some((a) => a.id === DEFAULT_ASSET_ID);
    const nextAssets = hasDefault
      ? assetsList
      : [
          {
            id: DEFAULT_ASSET_ID,
            name: `Modelo 3D Padrão (${equipment.model})`,
            sourceKind: 'procedural' as const,
            attachedImages: [],
            createdAt: new Date().toISOString(),
          },
          ...assetsList,
        ];
    if (canEditStudio && onUpdateEquipment) {
      await persistAssets(nextAssets, DEFAULT_ASSET_ID, 'Modelo 3D padrão restaurado', {
        hideDefaultProceduralModel: false,
      });
    }
    setViewMode('3d');
    onNotify?.('Modelo 3D padrão restaurado na tela.', 'success');
  };

  const runAiForAttachment = async (params: {
    targetAssetId: string;
    targetImageId?: string;
    fileName?: string;
    mimeType?: string;
    dataUrl?: string;
    customPrompt?: string;
    latestAssetsSnapshot?: Model3DAsset[];
  }) => {
    setAiBusy(true);
    setAiNotice(null);
    try {
      const canvasSnapshot = viewerRef.current?.captureSnapshot() || undefined;
      const result = await generateAi3DFromAttachment({
        fileName: params.fileName,
        mimeType: params.mimeType,
        dataUrl: params.dataUrl,
        snapshotDataUrl: canvasSnapshot,
        equipmentContext: {
          manufacturer: equipment.manufacturer,
          model: equipment.model,
          category: equipment.category,
        },
        customPrompt: params.customPrompt || aiPromptInput.trim() || undefined,
      });

      const baseAssets = params.latestAssetsSnapshot || assetsList;
      const updatedAssets = baseAssets.map((asset) => {
        if (asset.id !== params.targetAssetId) return asset;
        const updatedImages = params.targetImageId
          ? asset.attachedImages.map((img) =>
              img.id === params.targetImageId
                ? {
                    ...img,
                    ai3DImageUrl: result.ai3DImageUrl || img.ai3DImageUrl,
                    aiBlueprintNote: result.blueprint.summary,
                  }
                : img
            )
          : asset.attachedImages;

        return {
          ...asset,
          ai3DImageUrl: result.ai3DImageUrl || asset.ai3DImageUrl,
          aiDetectedKind: result.blueprint.detectedKind,
          aiPartsSummary: result.blueprint.parts,
          attachedImages: updatedImages,
        };
      });

      await persistAssets(updatedAssets, params.targetAssetId, 'Imagem/Análise 3D gerada com IA');
      if (result.ai3DImageUrl) {
        setProjectedImageUrl(result.ai3DImageUrl);
        onNotify?.('Imagem 3D criada com IA e vinculada ao modelo!', 'success');
        setAiNotice({
          text: `IA identificou: ${result.blueprint.parts.join(', ')}. ${result.blueprint.summary}`,
          kind: 'info',
        });
      } else if (result.imageError) {
        setAiNotice({
          text: `${result.imageError} Peças identificadas: ${result.blueprint.parts.join(', ')}.`,
          kind: 'warning',
        });
        onNotify?.('Análise estrutural 3D concluída pela IA.', 'info');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao gerar imagem 3D com IA.';
      setAiNotice({ text: msg, kind: 'warning' });
      onNotify?.(msg, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const allMachineContents = useMemo(() => {
    const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
    const eqModel = norm(equipment.model);
    const eqMfg = norm(equipment.manufacturer);
    return contents.filter(
      (c) =>
        norm(c.equipmentModel) === eqModel &&
        (norm(c.manufacturer) === eqMfg || !norm(c.manufacturer))
    );
  }, [contents, equipment.model, equipment.manufacturer]);

  const trainingProject: Equipment3DTrainingProject = useMemo(
    () =>
      ensureHitachiEx1200PrototypeProject(equipment, allMachineContents) ||
      equipment.trainingProject ||
      createEmptyTrainingProject(),
    [equipment, allMachineContents]
  );

  const activeScenario = useMemo(
    () =>
      trainingProject.scenarios.find((s) => s.id === trainingProject.activeScenarioId) ||
      null,
    [trainingProject.scenarios, trainingProject.activeScenarioId]
  );

  const selectedComponentInfo = useMemo(() => {
    if (selectedComponentId) {
      const found = detectedComponents.find((c) => c.componentId === selectedComponentId);
      if (found) return found;
      const meta = trainingProject.components[selectedComponentId];
      if (meta) {
        return {
          componentId: selectedComponentId,
          name: meta.name || selectedComponentId,
          defaultSpec: meta.functionDesc || '',
          worldCenter: [0, 0, 0] as [number, number, number],
        };
      }
    }
    return detectedComponents[0] || null;
  }, [detectedComponents, selectedComponentId, trainingProject.components]);

  const openComponentInsideSidePanel = (
    compId: string,
    options?: { attachmentId?: string; autoPlayFirst?: boolean; fallbackName?: string }
  ) => {
    setSelectedComponentId(compId);
    const det = detectedComponents.find((c) => c.componentId === compId);
    const meta = trainingProject.components[compId];
    const compName = meta?.name || det?.name || options?.fallbackName || compId;
    setSelected3DHint(compName);
    setInspectionOpen(true);

    const atts = meta?.attachments || [];
    if (options?.attachmentId) {
      const chosen = atts.find((a) => a.id === options.attachmentId);
      if (chosen) {
        setSideMediaItem(
          resolveComponentAttachmentToMediaItem(chosen, compId, compName, allMachineContents)
        );
        return;
      }
    }

    if (options?.autoPlayFirst) {
      const preferred =
        atts.find(
          (a) =>
            a.kind === 'video_operation' ||
            a.kind === 'video_maintenance' ||
            (a.url ? isVideoLikeUrl(a.url) : false)
        ) || atts[0];
      if (preferred) {
        setSideMediaItem(
          resolveComponentAttachmentToMediaItem(preferred, compId, compName, allMachineContents)
        );
        return;
      }
    }

    setSideMediaItem((prev) => (prev && prev.componentId === compId ? prev : null));
  };

  const persistTrainingProject = async (
    nextProject: Equipment3DTrainingProject,
    auditAction?: string
  ) => {
    if (!onUpdateEquipment) return;
    const updated: EquipmentModel = {
      ...equipment,
      trainingProject: {
        ...nextProject,
        updatedAt: new Date().toISOString(),
      },
      updatedAt: new Date().toISOString(),
    };
    await onUpdateEquipment(updated, auditAction || 'Projeto de treinamento 3D atualizado');
  };

  const processUploaded3DFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    const is3D = ['.glb', '.gltf', '.stl', '.obj'].some((ext) => lower.endsWith(ext));
    const isImg = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf';

    if (is3D) {
      const check = validateUploadedFile(file, '3d');
      if (!check.ok) {
        onNotify?.(check.error || 'Arquivo 3D inválido.', 'error');
        return;
      }
    } else if (isImg) {
      const check = validateUploadedFile(file, 'image');
      if (!check.ok) {
        onNotify?.(check.error || 'Imagem inválida.', 'error');
        return;
      }
    } else if (isPdf) {
      const check = validateUploadedFile(file, 'pdf');
      if (!check.ok) {
        onNotify?.(check.error || 'PDF inválido.', 'error');
        return;
      }
    } else {
      onNotify?.('Selecione um arquivo 3D (.glb, .gltf, .stl, .obj), Imagem ou PDF.', 'error');
      return;
    }

    try {
      const sourceKind: Model3DAsset['sourceKind'] = lower.endsWith('.glb')
        ? 'glb'
        : lower.endsWith('.gltf')
        ? 'gltf'
        : lower.endsWith('.stl')
        ? 'stl'
        : lower.endsWith('.obj')
        ? 'obj'
        : 'ai_image_3d';

      const newId = `m3d-${Date.now()}`;
      setUploadProgress({
        active: true,
        label: `Carregando ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)...`,
        pct: 12,
      });

      // Persist native binary Blob in IndexedDB for instant local loading up to 25 MB
      await saveBinary3DAssetLocal({
        id: newId,
        fileName: file.name,
        mimeType: file.type || (is3D ? `model/${sourceKind}` : 'application/octet-stream'),
        size: file.size,
        blob: file,
        savedAt: new Date().toISOString(),
      });
      setUploadProgress({
        active: true,
        label: `Enviando binário para servidor (${file.name})...`,
        pct: 32,
      });

      const fileServerUrl = await upload3DBinaryWithProgress(file, newId, (upPct) => {
        const scaled = Math.min(88, 32 + Math.round(upPct * 0.55));
        setUploadProgress({
          active: true,
          label: `Enviando ${file.name}... ${scaled}%`,
          pct: scaled,
        });
      });

      // Only convert small assets or images into inline dataUrl so JSON sync stays fast
      const shouldInlineDataUrl = isImg || file.size < 1.5 * 1024 * 1024;
      const dataUrl = shouldInlineDataUrl ? await readFileAsDataUrl(file) : undefined;

      setUploadProgress({
        active: true,
        label: `Finalizando registro de ${file.name}...`,
        pct: 95,
      });

      const attachedImages: Model3DAttachedImage[] =
        isImg && dataUrl
          ? [
              {
                id: `m3d-img-${Date.now()}`,
                name: file.name,
                mimeType: file.type || 'image/png',
                dataUrl,
                addedAt: new Date().toISOString(),
              },
            ]
          : [];

      const newAsset: Model3DAsset = {
        id: newId,
        name: file.name.replace(/\.[^.]+$/, ''),
        sourceKind,
        fileName: file.name,
        fileSize: file.size,
        fileDataUrl: (is3D || isPdf) && dataUrl ? dataUrl : undefined,
        fileServerUrl,
        hasLocalBlob: true,
        attachedImages,
        createdAt: new Date().toISOString(),
      };

      const nextAssets = [...assetsList, newAsset];
      await persistAssets(nextAssets, newId, `Arquivo 3D inserido: ${file.name}`);
      if (is3D) {
        uploadAndRegisterLibraryModel3D({
          file,
          name: newAsset.name,
          category: inferModel3DCategory(`${equipment.category} ${equipment.model} ${file.name}`),
          equipmentId: equipment.id,
          equipmentModel: equipment.model,
          existingModels: libraryModels,
        })
          .then((reg) => setLibraryModels((prev) => [reg, ...prev.filter((m) => m.id !== reg.id)]))
          .catch(() => undefined);
      }
      setUploadProgress(null);
      setViewMode('3d');
      if (isImg && dataUrl) setProjectedImageUrl(dataUrl);
      onNotify?.(
        `Arquivo "${file.name}" (${(file.size / (1024 * 1024)).toFixed(2)} MB) carregado com sucesso!`,
        'success'
      );

      // Automatically trigger AI 3D image/blueprint generation when file or image is attached!
      await runAiForAttachment({
        targetAssetId: newId,
        targetImageId: attachedImages[0]?.id,
        fileName: file.name,
        mimeType: file.type || (is3D ? `model/${sourceKind}` : 'application/octet-stream'),
        dataUrl: (isImg || isPdf) && dataUrl ? dataUrl : undefined,
        latestAssetsSnapshot: nextAssets,
      });
    } catch (err) {
      setUploadProgress(null);
      onNotify?.(err instanceof Error ? err.message : 'Erro ao inserir arquivo 3D.', 'error');
    }
  };

  // Insert a new 3D file (.glb, .gltf, .stl, .obj) up to 25 MB OR PDF/Image converted to 3D asset
  const handleInsert3DFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploaded3DFile(file);
  };

  // Attach image onto the currently selected 3D file & trigger AI 3D creation
  const handleAttachImageTo3D = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeAsset) return;

    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify?.(check.error || 'Imagem inválida.', 'error');
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const newImage: Model3DAttachedImage = {
        id: `m3d-img-${Date.now()}`,
        name: file.name,
        mimeType: file.type || 'image/png',
        dataUrl,
        addedAt: new Date().toISOString(),
      };

      const nextAssets = assetsList.map((asset) =>
        asset.id === activeAsset.id
          ? { ...asset, attachedImages: [newImage, ...asset.attachedImages] }
          : asset
      );

      await persistAssets(nextAssets, activeAsset.id, `Imagem anexada ao 3D: ${file.name}`);
      setProjectedImageUrl(dataUrl);
      onNotify?.('Imagem anexada ao modelo 3D! Criando imagem 3D com IA...', 'success');

      await runAiForAttachment({
        targetAssetId: activeAsset.id,
        targetImageId: newImage.id,
        fileName: file.name,
        mimeType: file.type || 'image/png',
        dataUrl,
        latestAssetsSnapshot: nextAssets,
      });
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao anexar imagem.', 'error');
    }
  };

  const handleRemove3DAsset = async (asset: Model3DAsset) => {
    if (asset.id === DEFAULT_ASSET_ID) {
      await handleRemoveCurrentModelFromView();
      setConfirmRemoveAssetId(null);
      return;
    }
    const nextAssets = assetsList.filter((a) => a.id !== asset.id);
    const nextActiveId =
      activeAssetId === asset.id ? nextAssets[0]?.id || '' : activeAssetId;
    setConfirmRemoveAssetId(null);
    setProjectedImageUrl(null);
    await deleteBinary3DAssetLocal(asset.id);
    await persistAssets(nextAssets, nextActiveId, `Arquivo 3D removido: ${asset.name}`);
    onNotify?.(`Arquivo 3D "${asset.name}" removido.`, 'info');
  };

  const handleRemoveAttachedImage = async (assetId: string, imageId: string) => {
    const removedImg = assetsList
      .find((a) => a.id === assetId)
      ?.attachedImages.find((img) => img.id === imageId);
    const nextAssets = assetsList.map((asset) =>
      asset.id === assetId
        ? {
            ...asset,
            attachedImages: asset.attachedImages.filter((img) => img.id !== imageId),
          }
        : asset
    );
    if (
      removedImg &&
      (projectedImageUrl === removedImg.dataUrl || projectedImageUrl === removedImg.ai3DImageUrl)
    ) {
      setProjectedImageUrl(null);
    }
    await persistAssets(nextAssets, activeAssetId, 'Imagem removida do arquivo 3D');
    onNotify?.('Imagem removida do modelo 3D.', 'info');
  };

  const equipmentManuals = useMemo(
    () =>
      allMachineContents.filter(
        (c) =>
          c.categoryId === 'cat-manuais' ||
          c.attachments.some((a) => a.kind === 'pdf') ||
          c.title.toLowerCase().includes('manual')
      ),
    [allMachineContents]
  );

  const machineContents = useMemo(() => {
    if (filterTab === 'manuals') {
      return equipmentManuals;
    }
    if (filterTab === 'videos') {
      return allMachineContents.filter((c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl));
    }
    if (filterTab === 'diag') {
      return allMachineContents.filter(
        (c) => c.categoryId === 'cat-diagnostico' || c.categoryId === 'cat-inspecao'
      );
    }
    if (filterTab === 'hidraulica') {
      return allMachineContents.filter((c) => c.categoryId === 'cat-hidraulica');
    }
    return allMachineContents;
  }, [allMachineContents, equipmentManuals, filterTab]);

  const custom3DAssets = useMemo(
    () => (equipment.model3DAssets || []).filter((a) => a.id !== DEFAULT_ASSET_ID),
    [equipment.model3DAssets]
  );

  const directEquipmentPdfs = useMemo(
    () =>
      custom3DAssets.filter(
        (a) =>
          a.fileName?.toLowerCase().endsWith('.pdf') ||
          a.fileDataUrl?.startsWith('data:application/pdf')
      ),
    [custom3DAssets]
  );

  const fileStats = useMemo(() => {
    let attachmentsCount = 0;
    let linksCount = 0;
    for (const c of allMachineContents) {
      attachmentsCount += c.attachments.length;
      if (c.url?.trim()) linksCount += 1;
      if (c.videoUrl?.trim()) linksCount += 1;
    }
    return {
      attachmentsCount,
      linksCount,
      assetsCount: custom3DAssets.length,
    };
  }, [allMachineContents, custom3DAssets.length]);

  const linkedEquipmentFiles: UnifiedMediaViewerItem[] = useMemo(() => {
    const items: UnifiedMediaViewerItem[] = [];
    for (const comp of Object.values(trainingProject.components || {})) {
      for (const att of comp.attachments || []) {
        const mappedKind: UnifiedMediaViewerItem['kind'] =
          att.kind === 'pdf' || att.mimeType === 'application/pdf'
            ? 'pdf'
            : att.kind === 'image' || att.mimeType?.startsWith('image/')
            ? 'image'
            : att.kind === 'video_operation' ||
              att.kind === 'video_maintenance' ||
              att.mimeType?.startsWith('video/')
            ? 'video'
            : att.url
            ? 'link'
            : 'document';
        items.push({
          id: `comp:${comp.componentId}:${att.id}`,
          title: att.title,
          kind: mappedKind,
          url: att.url,
          dataUrl: att.dataUrl,
          mimeType: att.mimeType,
          description: att.description,
          componentId: comp.componentId,
          sourceLabel: `Componente: ${comp.name}`,
        });
      }
    }
    for (const c of allMachineContents) {
      for (const att of c.attachments || []) {
        items.push({
          id: `cnt:${c.id}:${att.id}`,
          title: att.name || c.title,
          kind:
            att.kind === 'pdf'
              ? 'pdf'
              : att.kind === 'image'
              ? 'image'
              : att.kind === 'video'
              ? 'video'
              : 'document',
          dataUrl: att.dataUrl,
          mimeType: att.mimeType,
          description: c.description,
          sourceLabel: c.categoryName,
        });
      }
      if (c.videoUrl) {
        items.push({
          id: `cnt:${c.id}:video`,
          title: `${c.title} (Vídeo)`,
          kind: 'video',
          url: c.videoUrl,
          description: c.description,
          sourceLabel: c.categoryName,
        });
      }
      if (c.url) {
        items.push({
          id: `cnt:${c.id}:url`,
          title: c.title,
          kind: /\.pdf(\?|#|$)/i.test(c.url) ? 'pdf' : 'link',
          url: c.url,
          description: c.description,
          sourceLabel: c.categoryName,
        });
      }
    }
    for (const pdfAsset of directEquipmentPdfs) {
      items.push({
        id: `asset:${pdfAsset.id}`,
        title: pdfAsset.name,
        kind: 'pdf',
        url: pdfAsset.fileServerUrl,
        dataUrl: pdfAsset.fileDataUrl,
        mimeType: 'application/pdf',
        sourceLabel: 'Documento do Equipamento',
      });
    }
    return items;
  }, [trainingProject.components, allMachineContents, directEquipmentPdfs]);

  const {
    voiceActive,
    voiceEngineState,
    voiceStatus,
    instructorSpeaking,
    instructorSubtitle,
    voiceHelpOpen,
    setVoiceHelpOpen,
    guidedModuleId,
    guidedStepIdx,
    setGuidedPosition,
    toggleVoice: handleToggleVoice,
    stopSpeakingNow,
    speakText,
    submitVoiceText,
  } = useVoiceTrainingAssistant({
    equipment,
    viewerRef,
    detectedComponents,
    componentsMeta: trainingProject.components,
    selectedComponentId,
    guidedModules: trainingProject.guidedTrainings,
    hasModel3D: !scopedEquipmentData || scopedEquipmentData.include3DModel,
    canAccessComponents: true,
    onSelectComponent: (cid, openInsp) => {
      openComponentInsideSidePanel(cid, { autoPlayFirst: true });
      if (openInsp) setInspectionOpen(true);
    },
    onOpen3D: () => {
      setMediaViewerItem(null);
      setViewMode('3d');
    },
    onBackTo3D: () => {
      setMediaViewerItem(null);
      setActiveContentObject(null);
      setSideMediaItem(null);
      setInspectionOpen(false);
      setViewMode('3d');
    },
    onShowComponents: () => {
      setStudioTab('components');
      setShowStudioPanel(true);
    },
    onHideComponents: () => {
      setShowStudioPanel(false);
    },
    onShowInspectionPoints: () => {
      setStudioTab('annotations');
      setShowStudioPanel(true);
    },
    onChangeExplode: (val) => {
      setExplodeValue(val);
    },
    onResetAll3D: () => {
      setXrayMode(false);
      setExplodeValue(0);
    },
    onOpenManual: () => {
      const target = linkedEquipmentFiles.find((f) => f.kind === 'pdf');
      if (target) setMediaViewerItem(target);
      else onNotify?.('Nenhum manual PDF vinculado a este equipamento.', 'info');
    },
    onOpenDocument: () => {
      const target = linkedEquipmentFiles.find(
        (f) => f.kind === 'pdf' || f.kind === 'document' || f.kind === 'image'
      );
      if (target) setMediaViewerItem(target);
      else onNotify?.('Nenhum documento vinculado a este equipamento.', 'info');
    },
    onOpenVideo: () => {
      const target = linkedEquipmentFiles.find((f) => f.kind === 'video');
      if (target) setMediaViewerItem(target);
      else onNotify?.('Nenhum vídeo vinculado a este equipamento.', 'info');
    },
    onOpenLink: () => {
      const target = linkedEquipmentFiles.find((f) => f.kind === 'link');
      if (target) setMediaViewerItem(target);
      else onNotify?.('Nenhum link externo vinculado a este equipamento.', 'info');
    },
    onOpenComponentMedia: (compId, attachmentId) => {
      setViewMode('3d');
      openComponentInsideSidePanel(compId, {
        attachmentId,
        autoPlayFirst: !attachmentId,
      });
      viewerRef.current?.focusComponentById(compId);
    },
    onSelectEquipmentQuery: (query) => {
      const q = normalizeVoiceText(query);
      const found = allEquipments.find((eq) =>
        normalizeVoiceText(`${eq.manufacturer} ${eq.model}`).includes(q)
      );
      if (found && onSelectEquipmentById) {
        onSelectEquipmentById(found.id);
        onNotify?.(`Equipamento selecionado: ${found.manufacturer} ${found.model}`, 'success');
      } else {
        onNotify?.(`Equipamento "${query}" não encontrado.`, 'info');
      }
    },
    onOpenTrainingStep: () => {
      setStudioTab('guided');
      setShowStudioPanel(true);
    },
    onCompleteStep: (_modId, stepId, finishModule) => {
      const mod = trainingProject.guidedTrainings.find((m) => m.id === _modId);
      const prevProg = trainingProject.studentProgress || {
        completedStepIds: [],
        completedTrainingIds: [],
        solvedFaultIds: [],
        answeredQuestionIds: [],
        correctAnswersCount: 0,
        lastActivityAt: new Date().toISOString(),
      };
      const completedStepIds = Array.from(new Set([...prevProg.completedStepIds, stepId]));
      const completedTrainingIds =
        finishModule && mod
          ? Array.from(new Set([...prevProg.completedTrainingIds, mod.id]))
          : prevProg.completedTrainingIds;
      persistTrainingProject({
        ...trainingProject,
        studentProgress: {
          ...prevProg,
          completedStepIds,
          completedTrainingIds,
          lastActivityAt: new Date().toISOString(),
        },
      });
    },
    onNotify,
  });

  const panelFilteredContents = useMemo(() => {
    const q = filesPanelSearch.trim().toLowerCase();
    return allMachineContents.filter((item) => {
      if (
        filesPanelKind === 'manuals' &&
        item.categoryId !== 'cat-manuais' &&
        !item.attachments.some((a) => a.kind === 'pdf')
      ) {
        return false;
      }
      if (filesPanelKind === 'attachments' && item.attachments.length === 0) {
        return false;
      }
      if (filesPanelKind === 'links' && !item.url?.trim() && !item.videoUrl?.trim()) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.title,
        item.categoryName,
        item.subcategory,
        item.description,
        item.url,
        item.videoUrl,
        ...item.attachments.map((a) => a.name),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allMachineContents, filesPanelKind, filesPanelSearch]);

  const resolveDefaultCategoryForTab = (): string => {
    if (filterTab === 'hidraulica') return 'cat-hidraulica';
    if (filterTab === 'videos') return 'cat-videos';
    if (filterTab === 'diag') return 'cat-diagnostico';
    return 'cat-manuais';
  };

  const toggleSelectForApp = (content: TrainingContent) => {
    setSelectedAppIds((prev) =>
      prev.includes(content.id) ? prev.filter((id) => id !== content.id) : [...prev, content.id]
    );
  };

  const toggleSpecFieldForApp = (field: EquipmentSpecFieldKey) => {
    setSelectedEquipmentData((prev) => ({
      ...prev,
      specFields: prev.specFields.includes(field)
        ? prev.specFields.filter((f) => f !== field)
        : [...prev.specFields, field],
    }));
  };

  const toggle3DAssetForApp = (assetId: string) => {
    setSelectedEquipmentData((prev) => ({
      ...prev,
      selected3DAssetIds: prev.selected3DAssetIds.includes(assetId)
        ? prev.selected3DAssetIds.filter((id) => id !== assetId)
        : [...prev.selected3DAssetIds, assetId],
    }));
  };

  const selectedDataCount = countSelectedEquipmentDataItems(selectedEquipmentData);

  const visibleSpecEntries = useMemo(() => {
    const allSpecs: Array<{ key: EquipmentSpecFieldKey; label: string; value: string }> = [
      { key: 'operatingWeight', label: 'Peso Operacional / PBV', value: equipment.operatingWeight },
      { key: 'enginePower', label: 'Potência do Motor', value: equipment.enginePower },
      { key: 'bucketOrPayload', label: 'Caçamba / Carga Útil', value: equipment.bucketOrPayload },
      { key: 'hydraulicPressure', label: 'Pressão Hidráulica Máx.', value: equipment.hydraulicPressure },
    ];
    if (!scopedEquipmentData) return allSpecs;
    return allSpecs.filter((s) => scopedEquipmentData.specFields.includes(s.key));
  }, [equipment, scopedEquipmentData]);

  const show3DTab = !scopedEquipmentData || scopedEquipmentData.include3DModel;
  const showPhotoTab = !scopedEquipmentData || scopedEquipmentData.includePhoto;
  const showVisualStage = show3DTab || showPhotoTab;
  const showDescriptionText = !scopedEquipmentData || scopedEquipmentData.includeDescription;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:text-[#F28C28] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar para Frota
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canManageEquipment && onEditEquipment && (
            <button
              type="button"
              onClick={() => onEditEquipment(equipment)}
              className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-4 h-4 text-[#F28C28]" />
              Editar Ficha / Foto
            </button>
          )}

          <button
            type="button"
            onClick={() => onExportEquipmentPdf(equipment)}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#F28C28]" />
            PDF do Equipamento
          </button>

          {canGenerateApp && onGenerateApp && (
            <button
              type="button"
              onClick={() =>
                onGenerateApp(
                  equipment,
                  selectedAppIds.length > 0 ? selectedAppIds : undefined,
                  selectedEquipmentData
                )
              }
              className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-semibold border border-transparent dark:border-[#2A394E] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Smartphone className="w-4 h-4 text-[#F28C28]" />
              {selectedAppIds.length > 0
                ? `Gerar App (${selectedDataCount} dados · ${selectedAppIds.length} itens)`
                : `Gerar App (${selectedDataCount} dados)`}
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              onClick={() => onAddContentForEquipment(equipment, resolveDefaultCategoryForTab())}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Novo Conteúdo
            </button>
          )}
        </div>
      </div>

      {/* Hero Machine Card + 3D/Photo Switch */}
      <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-[#2A394E] flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-mono font-semibold text-[#F28C28]">
              {equipment.manufacturer} · {equipment.category}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-1">
              {equipment.manufacturer} {equipment.model}
            </h1>
            {showDescriptionText && (
              <p className="text-sm text-slate-600 dark:text-[#9FB0C7] mt-2 max-w-3xl leading-relaxed">
                {equipment.description}
              </p>
            )}
          </div>

          {showVisualStage && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#1B2738] rounded-lg shrink-0">
              {show3DTab && (
                <button
                  type="button"
                  onClick={() => setViewMode('3d')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    viewMode === '3d'
                      ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                      : 'text-slate-600 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-[#E9EDF2]'
                  }`}
                >
                  <Box
                    className={`w-3.5 h-3.5 ${
                      viewMode === '3d' ? 'text-[#F28C28] dark:text-[#101B2D]' : 'text-[#F28C28]'
                    }`}
                  />
                  Modelo 3D Interativo
                </button>
              )}
              {showPhotoTab && (
                <button
                  type="button"
                  onClick={() => setViewMode('photo')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    viewMode === 'photo'
                      ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                      : 'text-slate-600 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-[#E9EDF2]'
                  }`}
                >
                  Fotografia
                </button>
              )}
            </div>
          )}
        </div>

        {showVisualStage && (
        <div className="p-4 sm:p-6 bg-slate-50/70 dark:bg-[#0E1827] space-y-5">
          {/* Interactive 3D Studio Mode & Quick Toolbar */}
          {viewMode === '3d' && show3DTab && (
            <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] p-3 flex flex-wrap items-center justify-between gap-2.5">
              {/* Role / Workspace Mode Switcher */}
              <div className="flex flex-wrap items-center gap-2">
                {canUseInstructorMode ? (
                  <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#1B2738]">
                    <button
                      type="button"
                      onClick={() => setWorkspaceMode('instructor')}
                      className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        workspaceMode === 'instructor'
                          ? 'bg-[#F28C28] text-[#101B2D]'
                          : 'text-slate-600 dark:text-[#9FB0C7]'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Modo Instrutor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWorkspaceMode('student');
                        setPlacementAnnotationDraft((p) => ({ ...p, active: false }));
                      }}
                      className={`min-h-[36px] px-3 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        workspaceMode === 'student'
                          ? 'bg-[#101B2D] dark:bg-sky-500 text-white'
                          : 'text-slate-600 dark:text-[#9FB0C7]'
                      }`}
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      Modo Aluno
                    </button>
                  </div>
                ) : (
                  <span className="min-h-[36px] px-3 py-1 rounded-lg bg-[#101B2D] text-sky-300 text-xs font-bold inline-flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5" />
                    Modo Aluno (Treinamento Interativo)
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setInspectionOpen(true)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28]/15 border border-[#F28C28]/50 text-[#101B2D] dark:text-[#F28C28] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F28C28]/25"
                >
                  <FileSearch className="w-3.5 h-3.5 text-[#F28C28]" />
                  Modo Inspeção
                </button>
              </div>

              {/* Quick Studio Module Shortcuts */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'components', label: 'Peças 3D', icon: Layers },
                    { id: 'annotations', label: 'Objetos & Setas', icon: MapPin },
                    { id: 'scenarios', label: 'Cenários 3D', icon: Compass },
                    { id: 'guided', label: 'Guiado', icon: GraduationCap },
                    { id: 'faults', label: 'Falhas', icon: AlertOctagon },
                    { id: 'interaction', label: 'Gestos & RA', icon: Hand },
                    { id: 'assessments', label: 'Avaliação & Exportar', icon: Award },
                  ] as Array<{
                    id: StudioPanelTab;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((item) => {
                  const Icon = item.icon;
                  const active = showStudioPanel && studioTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (active) {
                          setShowStudioPanel(false);
                        } else {
                          setStudioTab(item.id);
                          setShowStudioPanel(true);
                        }
                      }}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                        active
                          ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] border-[#F28C28]'
                          : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {item.label}
                    </button>
                  );
                })}

                {canEditStudio &&
                  equipment.model3DType === 'excavator' &&
                  trainingProject.annotations.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const proto = buildHitachiEx1200PrototypeProject(allMachineContents);
                        persistTrainingProject(
                          proto,
                          `Protótipo interativo 3D carregado para ${equipment.model}`
                        );
                        setStudioTab('annotations');
                        setShowStudioPanel(true);
                        onNotify?.(
                          'Protótipo interativo Hitachi EX1200-7 carregado com objetos e gestos!',
                          'success'
                        );
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Carregar Protótipo EX1200-7
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setXrayMode((v) => !v)}
                  className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                    xrayMode
                      ? 'bg-sky-600 text-white border-sky-400'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Raio-X
                </button>

                <button
                  type="button"
                  onClick={() => setLibraryModalOpen(true)}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border bg-[#F28C28]/15 text-[#101B2D] dark:text-[#F28C28] border-[#F28C28]/50 hover:bg-[#F28C28]/25"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Biblioteca 3D ({libraryModels.length})
                </button>

                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                    voiceEngineState === 'error'
                      ? 'bg-red-600 text-white border-red-400'
                      : instructorSpeaking || voiceEngineState === 'speaking'
                      ? 'bg-amber-400 text-[#101B2D] border-amber-300'
                      : voiceEngineState === 'processing'
                      ? 'bg-sky-500 text-white border-sky-400'
                      : voiceActive || voiceEngineState === 'listening'
                      ? 'bg-emerald-600 text-white border-emerald-400'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  {instructorSpeaking || voiceEngineState === 'speaking' ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : voiceActive ? (
                    <Mic className="w-3.5 h-3.5" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5" />
                  )}
                  {instructorSpeaking || voiceEngineState === 'speaking'
                    ? 'Instrutor falando'
                    : voiceEngineState === 'processing'
                    ? 'Processando...'
                    : voiceEngineState === 'error'
                    ? 'Erro Voz'
                    : voiceActive
                    ? 'Ouvindo...'
                    : 'Comando de Voz'}
                </button>

                {instructorSpeaking && (
                  <button
                    type="button"
                    onClick={() => stopSpeakingNow()}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer bg-red-600 hover:bg-red-500 text-white border border-red-400"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    Pare agora
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setVoiceHelpOpen(true)}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]"
                  title="Ver comandos de voz e enviar pergunta"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#F28C28]" />
                  Ajuda Voz
                </button>

                <button
                  type="button"
                  onClick={() => setScene3dLabOpen(true)}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]"
                >
                  <Box className="w-3.5 h-3.5 text-[#F28C28]" />
                  Scene3DViewer .GLB
                </button>
              </div>
            </div>
          )}

          {/* Optional user-authorized texture optimization toggle when large 3D files are active */}
          {viewMode === '3d' &&
            show3DTab &&
            activeAsset &&
            activeAsset.sourceKind !== 'procedural' && (
              <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-[#9FB0C7]">
                  Qualidade original preservada por padrão ({activeAsset.fileName || activeAsset.name}
                  {activeAsset.fileSize
                    ? ` · ${(activeAsset.fileSize / (1024 * 1024)).toFixed(2)} MB`
                    : ''}
                  ).
                </span>
                <label className="inline-flex items-center gap-2 font-semibold text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={optimizeTextures}
                    onChange={(ev) => setOptimizeTextures(ev.target.checked)}
                    className="rounded border-slate-300 text-[#F28C28] focus:ring-[#F28C28]"
                  />
                  Otimizar texturas (&gt;1024px) com minha autorização
                </label>
              </div>
            )}

          {viewMode === '3d' && show3DTab ? (
            <Interactive3DWorkspace
              equipment={equipment}
              selectedComponent={selectedComponentInfo}
              allComponents={detectedComponents}
              componentsMeta={trainingProject.components}
              panelOpen={inspectionOpen}
              activeMediaItem={sideMediaItem}
              onSelectMediaItem={setSideMediaItem}
              onSelectComponent={(cid) =>
                openComponentInsideSidePanel(cid, { autoPlayFirst: true })
              }
              onSaveComponentMeta={(nextMeta) => {
                persistTrainingProject(
                  {
                    ...trainingProject,
                    components: {
                      ...trainingProject.components,
                      [nextMeta.componentId]: nextMeta,
                    },
                  },
                  `Conteúdo do componente 3D atualizado: ${nextMeta.name}`
                );
              }}
              onClosePanel={() => {
                setInspectionOpen(false);
                setSideMediaItem(null);
                setArea2Cursor(null);
              }}
              libraryContents={allMachineContents}
              canEdit={canEditStudio}
              onHighlightComponent={(cid) => viewerRef.current?.focusComponentById(cid)}
              onSpeakText={(txt) =>
                speakText(txt, { language: 'pt-BR', interrupt: true, force: true })
              }
              onNotify={onNotify}
              workspaceRef={splitWorkspaceRef}
              area2Cursor={area2Cursor}
            >
              {({ splitOpen }) => (
                <ErrorBoundary
                  compact
                  fallbackTitle="Erro ao carregar ambiente 3D"
                  fallbackDescription="Um problema gráfico/WebGL interrompeu a renderização 3D. Clique em Tentar Novamente para restaurar."
                >
                  <Equipment3DViewer
                    viewerRef={viewerRef}
                    fillParent={splitOpen}
                    gestureWorkspaceRef={splitOpen ? splitWorkspaceRef : undefined}
                    onWorkspaceArea2Cursor={setArea2Cursor}
                    modelType={equipment.model3DType}
                    modelName={equipment.model}
                    manufacturer={equipment.manufacturer}
                    activeAsset={activeAsset}
                    activeTextureImageUrl={effectiveTextureUrl}
                    scene3DImages={equipment.scene3DImages || []}
                    availableGalleryImages={availableGalleryImages}
                    componentsMeta={trainingProject.components}
                    annotations={trainingProject.annotations}
                    faultMarkers={trainingProject.faultSimulations}
                    activeScenario={activeScenario}
                    selectedComponentId={selectedComponentId}
                    selectedAnnotationId={selectedAnnotationId}
                    xrayMode={xrayMode}
                    optimizeTextures={optimizeTextures}
                    workspaceMode={workspaceMode}
                    deviceMode={deviceMode}
                    offlineCachedIds={offline3DCachedIds}
                    onAssetCachedOffline={(assetId) => {
                      setOffline3DCachedIds((prev) => {
                        const next = new Set(prev);
                        next.add(assetId);
                        return next;
                      });
                    }}
                    interactionSettings={
                      trainingProject.interactionSettings || DEFAULT_INTERACTION_SETTINGS
                    }
                    transformMode={transformMode}
                    placementAnnotationDraft={placementAnnotationDraft}
                    onPartSelected={(partTitle) => setSelected3DHint(partTitle)}
                    onComponentsDetected={setDetectedComponents}
                    onSelectComponent={(cid, meta) => {
                      openComponentInsideSidePanel(cid, {
                        autoPlayFirst: true,
                        fallbackName: meta?.name,
                      });
                    }}
                    onPlaceAnnotationAtPoint={(point, cid, cname) => {
                      if (!canEditStudio) return;
                      const nowIso = new Date().toISOString();
                      const newAnn: Annotation3DItem = {
                        id: `ann-${Date.now()}`,
                        type: placementAnnotationDraft.type,
                        name:
                          placementAnnotationDraft.text.trim() ||
                          cname ||
                          'Objeto Técnico 3D',
                        code: `OBJ-${String(trainingProject.annotations.length + 1).padStart(2, '0')}`,
                        text:
                          placementAnnotationDraft.text.trim() ||
                          cname ||
                          'Ponto de Inspeção',
                        componentId: cid,
                        componentName: cname,
                        anchorMode: cid ? 'component_surface' : 'model_point',
                        position: point,
                        rotation: [0, 0, 0],
                        scaleVec: [1, 1, 1],
                        opacity: 1,
                        color: placementAnnotationDraft.color || '#F28C28',
                        size: 1,
                        thickness: 1,
                        visible: true,
                        attachments: [],
                        createdBy: actorName,
                        updatedAt: nowIso,
                      };
                      persistTrainingProject(
                        {
                          ...trainingProject,
                          annotations: [...trainingProject.annotations, newAnn],
                        },
                        `Objeto 3D adicionado: ${newAnn.text}`
                      );
                      setSelectedAnnotationId(newAnn.id);
                      setPlacementAnnotationDraft((prev) => ({ ...prev, active: false }));
                      setStudioTab('annotations');
                      setShowStudioPanel(true);
                      onNotify?.(`Objeto "${newAnn.text}" fixado no modelo 3D!`, 'success');
                    }}
                    onSelectAnnotation={(ann) => {
                      setSelectedAnnotationId(ann.id);
                      if (ann.componentId) {
                        const firstAtt = ann.attachments?.[0];
                        if (firstAtt && (firstAtt.url || firstAtt.dataUrl)) {
                          openComponentInsideSidePanel(ann.componentId);
                          setSideMediaItem({
                            id: firstAtt.id,
                            title: firstAtt.title,
                            kind:
                              firstAtt.kind === 'pdf'
                                ? 'pdf'
                                : firstAtt.kind === 'image'
                                ? 'image'
                                : firstAtt.kind === 'video_operation' ||
                                  firstAtt.kind === 'video_maintenance'
                                ? 'video'
                                : 'link',
                            url: firstAtt.url,
                            dataUrl: firstAtt.dataUrl,
                            mimeType: firstAtt.mimeType,
                            description: firstAtt.description,
                            componentId: ann.componentId,
                            sourceLabel: ann.text || ann.name || 'Objeto 3D',
                          });
                        } else {
                          openComponentInsideSidePanel(ann.componentId, { autoPlayFirst: true });
                        }
                      } else if (
                        workspaceMode === 'student' ||
                        ann.type === 'interactive_box' ||
                        ann.type === 'info_balloon' ||
                        ann.type === 'inspection_point' ||
                        ((ann.attachments?.length || 0) > 0 && transformMode === 'none')
                      ) {
                        setActiveContentObject(ann);
                      }
                      if (workspaceMode === 'instructor') {
                        setStudioTab('annotations');
                        setShowStudioPanel(true);
                      }
                    }}
                    onUpdateAnnotationTransform={(annId, pos, rot, scaleVec, localOffset) => {
                      if (!canEditStudio) return;
                      persistTrainingProject({
                        ...trainingProject,
                        annotations: trainingProject.annotations.map((a) =>
                          a.id === annId
                            ? {
                                ...a,
                                position: pos,
                                rotation: rot,
                                scaleVec,
                                localOffset: localOffset ?? a.localOffset,
                                updatedAt: new Date().toISOString(),
                              }
                            : a
                        ),
                      });
                    }}
                    onChangeInteractionSettings={(nextSettings) => {
                      persistTrainingProject(
                        {
                          ...trainingProject,
                          interactionSettings: nextSettings,
                        },
                        'Configurações de interação por gestos atualizadas'
                      );
                    }}
                    onGestureDetected={(gesture, targetId) =>
                      setLastDetectedGesture({ gesture, targetId, at: Date.now() })
                    }
                    onOpenInteractionSettings={() => {
                      setStudioTab('interaction');
                      setShowStudioPanel(true);
                    }}
                    onRequestCloseContentWindow={() => {
                      setActiveContentObject(null);
                      setSideMediaItem(null);
                    }}
                    onOpenInspectionForSelected={() => {
                      const targetId =
                        selectedComponentId || detectedComponents[0]?.componentId || null;
                      if (targetId) {
                        openComponentInsideSidePanel(targetId, { autoPlayFirst: true });
                      } else {
                        setInspectionOpen(true);
                      }
                    }}
                    onToggleXrayExternal={() => setXrayMode((v) => !v)}
                    onExplodeChangeExternal={(val) => setExplodeValue(val)}
                    onSceneImagesChange={handleSceneImagesChange}
                    onPhotoCaptured={(dataUrl) => setCapturedPhotoUrl(dataUrl)}
                    onNotify={onNotify}
                    emptyScene={is3DStageEmpty}
                    onOpenModelManager={() => setModelManagerOpen(true)}
                    onOpenLibrary={() => setLibraryModalOpen(true)}
                    onImport3DFile={(file) => {
                      processUploaded3DFile(file);
                    }}
                    onRemoveCurrentModel={handleRemoveCurrentModelFromView}
                    onToggleVoice={handleToggleVoice}
                    voiceActive={voiceActive}
                    voiceEngineState={voiceEngineState}
                    voiceStatus={voiceStatus}
                    instructorSpeaking={instructorSpeaking}
                    instructorSubtitle={instructorSubtitle}
                    onStopSpeaking={() => stopSpeakingNow()}
                    onHelpVoice={() => setVoiceHelpOpen(true)}
                    onManualVoiceTranscript={(txt) => submitVoiceText(txt)}
                    linkedEquipmentFiles={linkedEquipmentFiles}
                    onOpenMediaItem={(item) => {
                      if (item.componentId) {
                        openComponentInsideSidePanel(item.componentId);
                        setSideMediaItem(item);
                      } else {
                        setMediaViewerItem(item);
                      }
                    }}
                    onRequestComponentFiles={(compId) => {
                      openComponentInsideSidePanel(compId, { autoPlayFirst: true });
                    }}
                  />
                </ErrorBoundary>
              )}
            </Interactive3DWorkspace>
          ) : showPhotoTab ? (
            <div className="w-full h-[380px] rounded-xl overflow-hidden bg-[#101B2D] border border-slate-200 dark:border-[#2A394E]">
              {equipment.image ? (
                <img
                  src={equipment.image}
                  alt={`${equipment.manufacturer} ${equipment.model}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-300">
                  <Wrench className="w-8 h-8 text-[#F28C28]" />
                </div>
              )}
            </div>
          ) : null}

          {selected3DHint && viewMode === '3d' && show3DTab && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F28C28]/40 bg-white dark:bg-[#131E2E] px-3.5 py-2.5">
              <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                Componente selecionado no modelo 3D:{' '}
                <strong className="text-[#101B2D] dark:text-[#E9EDF2]">
                  {selected3DHint}
                </strong>
              </p>
              <button
                type="button"
                onClick={() => setInspectionOpen(true)}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSearch className="w-3.5 h-3.5" />
                Inspecionar &amp; Anexar Conteúdo
              </button>
            </div>
          )}

          {/* Training Studio Panel (Inspection, Annotations, Scenarios, Guided, Faults, Assessments & Export) */}
          {viewMode === '3d' && show3DTab && showStudioPanel && (
            <TrainingStudioPanels
              activeTab={studioTab}
              onChangeTab={setStudioTab}
              workspaceMode={workspaceMode}
              equipment={equipment}
              project={trainingProject}
              detectedComponents={detectedComponents}
              selectedComponentId={selectedComponentId}
              xrayMode={xrayMode}
              explodeValue={explodeValue}
              placementAnnotationDraft={placementAnnotationDraft}
              linkedContents={allMachineContents}
              availableApps={availableApps}
              selectedAnnotationId={selectedAnnotationId}
              onSelectAnnotationId={setSelectedAnnotationId}
              transformMode={transformMode}
              onChangeTransformMode={setTransformMode}
              onFocusAnnotation={(ann) => {
                setSelectedAnnotationId(ann.id);
                if (ann.componentId) {
                  viewerRef.current?.focusComponentById(ann.componentId);
                }
              }}
              onOpenInteractiveModal={(ann) => setActiveContentObject(ann)}
              lastDetectedGesture={lastDetectedGesture}
              actorName={actorName}
              onUpdateProject={(next, audit) => persistTrainingProject(next, audit)}
              onSelectComponent={(cid, openInsp) => {
                openComponentInsideSidePanel(cid, { autoPlayFirst: true });
                if (openInsp) setInspectionOpen(true);
              }}
              onFocusComponent={(cid) => viewerRef.current?.focusComponentById(cid)}
              onToggleXray={() => setXrayMode((v) => !v)}
              onChangeExplode={(val) => {
                setExplodeValue(val);
                viewerRef.current?.setExplode(val);
              }}
              onResetAll3D={() => {
                setXrayMode(false);
                setExplodeValue(0);
                setSelectedComponentId(null);
                setSelected3DHint(null);
                viewerRef.current?.resetAll();
              }}
              onChangePlacementDraft={setPlacementAnnotationDraft}
              onExportGlb={() => viewerRef.current?.exportAsGlb()}
              onExportJsonBackup={() => {
                exportTrainingProjectBackupJson(
                  equipment,
                  trainingProject,
                  allMachineContents.map((c) => c.id),
                  actorName
                );
                onNotify?.('Backup JSON do projeto 3D exportado!', 'success');
              }}
              onImportJsonBackup={async (file) => {
                try {
                  const rawText = await file.text();
                  const parsed = parseProjectBackupJson(rawText);
                  await persistTrainingProject(
                    parsed.trainingProject,
                    `Backup JSON restaurado: ${file.name}`
                  );
                  onNotify?.('Projeto 3D restaurado do backup JSON!', 'success');
                } catch (err) {
                  onNotify?.(
                    err instanceof Error ? err.message : 'Backup JSON inválido.',
                    'error'
                  );
                }
              }}
              onExportPdfReport={async () => {
                const snap = viewerRef.current?.captureSnapshot() || undefined;
                await generateTrainingProjectPdfReport({
                  equipment,
                  project: trainingProject,
                  linkedContents: allMachineContents,
                  exportedBy: actorName,
                  snapshotDataUrl: snap,
                });
                onNotify?.('Relatório técnico em PDF exportado!', 'success');
              }}
              onNotify={onNotify}
              controlledModuleId={guidedModuleId}
              controlledStepIdx={guidedStepIdx}
              onChangeGuidedPosition={setGuidedPosition}
              onSpeakText={(txt) =>
                speakText(txt, { language: 'pt-BR', interrupt: true, force: true, rememberAsInstruction: true })
              }
            />
          )}

          {/* 3D Files, Image Attachments & AI 3D Render Studio */}
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-2">
                  <Box className="w-4 h-4 text-[#F28C28]" />
                  Arquivos 3D (até 25 MB), Imagens Anexadas e IA 3D ({assetsList.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-0.5">
                  Insira arquivos 3D (.GLB, .GLTF, .STL, .OBJ até 25 MB), anexe imagens para exibir no cenário 3D e gere renders 3D com IA.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModelManagerOpen(true)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Layers className="w-4 h-4" />
                  Gerenciador de Modelos 3D
                </button>
                {equipment.hideDefaultProceduralModel && (
                  <button
                    type="button"
                    onClick={handleRestoreDefaultModel}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 text-[#F28C28]" />
                    Restaurar Modelo Padrão
                  </button>
                )}
                {show3DTab && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (viewMode !== '3d') {
                          setViewMode('3d');
                          setPendingAction3D('fullscreen');
                        } else {
                          viewerRef.current?.enterFullscreenOnly3D();
                        }
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-bold border border-sky-400/50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4 text-sky-400" />
                      Tela Cheia (Só Imagem 3D)
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (viewMode !== '3d') {
                          setViewMode('3d');
                          setPendingAction3D('photo');
                        } else {
                          const snap = viewerRef.current?.takePhotoSnapshot();
                          if (snap) setCapturedPhotoUrl(snap);
                        }
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      Tirar Foto
                    </button>
                  </>
                )}

                {canEditStudio && (
                  <>
                    <label className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-bold inline-flex items-center gap-1.5 border border-transparent dark:border-[#2A394E] hover:border-[#F28C28] cursor-pointer">
                      <Upload className="w-4 h-4 text-[#F28C28]" />
                      Inserir Arquivo 3D / PDF (25 MB)
                      <input
                        type="file"
                        accept=".glb,.gltf,.stl,.obj,application/pdf,image/*"
                        onChange={handleInsert3DFile}
                        className="hidden"
                      />
                    </label>

                    <label className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                      <ImageIcon className="w-4 h-4" />
                      Anexar Imagem no 3D
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleAttachImageTo3D}
                        className="hidden"
                      />
                    </label>
                  </>
                )}
              </div>
            </div>

            {uploadProgress?.active && (
              <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-300 dark:border-sky-800/70 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-sky-900 dark:text-sky-200">
                  <span>{uploadProgress.label}</span>
                  <span>{uploadProgress.pct}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-sky-200 dark:bg-[#1B2738] overflow-hidden">
                  <div
                    className="h-full bg-[#F28C28] transition-all duration-200"
                    style={{ width: `${uploadProgress.pct}%` }}
                  />
                </div>
              </div>
            )}

            {capturedPhotoUrl && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={capturedPhotoUrl}
                    alt={`Foto 3D ${equipment.model}`}
                    className="w-20 h-14 object-cover rounded-lg border border-emerald-400/50 bg-[#101B2D] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      Foto 3D Capturada
                    </p>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      PNG salvo automaticamente. Você pode ampliar em tela cheia ou anexar ao modelo 3D.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setFullscreenImageModal({
                        url: capturedPhotoUrl,
                        title: `Foto 3D — ${equipment.manufacturer} ${equipment.model}`,
                      })
                    }
                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101B2D] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                    Tela Cheia
                  </button>
                  <a
                    href={capturedPhotoUrl}
                    download={`${equipment.model}_3D_Foto.png`}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar PNG
                  </a>
                  {canEditStudio && activeAsset && (
                    <button
                      type="button"
                      onClick={async () => {
                        const newImage: Model3DAttachedImage = {
                          id: `m3d-snap-${Date.now()}`,
                          name: `Foto_3D_${equipment.model}_${new Date().toLocaleTimeString('pt-BR').replace(/:/g, '-')}.png`,
                          mimeType: 'image/png',
                          dataUrl: capturedPhotoUrl,
                          addedAt: new Date().toISOString(),
                        };
                        const nextAssets = assetsList.map((asset) =>
                          asset.id === activeAsset.id
                            ? { ...asset, attachedImages: [newImage, ...asset.attachedImages] }
                            : asset
                        );
                        await persistAssets(
                          nextAssets,
                          activeAsset.id,
                          `Foto 3D anexada ao modelo: ${equipment.model}`
                        );
                        onNotify?.('Foto salva nas Imagens Anexadas do modelo 3D!', 'success');
                      }}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Anexar no 3D
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCapturedPhotoUrl(null)}
                    aria-label="Fechar prévia da foto"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200/50 dark:hover:bg-emerald-900/40 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* 3D Files Selector Cards (Switch & Remove) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {assetsList.map((asset) => {
                const isSelected = asset.id === activeAsset?.id;
                const isConfirming = confirmRemoveAssetId === asset.id;
                const offlineBadge = resolveAssetOfflineAvailability(asset, offline3DCachedIds);
                return (
                  <div
                    key={asset.id}
                    className={`rounded-xl border p-3.5 transition-all space-y-2.5 ${
                      isSelected
                        ? 'border-[#F28C28] bg-[#F28C28]/10 dark:bg-[#F28C28]/10'
                        : 'border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setProjectedImageUrl(null);
                          persistAssets(assetsList, asset.id, `Modelo 3D ativo: ${asset.name}`);
                          setViewMode('3d');
                        }}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-[#101B2D] text-[#F28C28] text-[10px] font-mono font-bold uppercase">
                            {asset.sourceKind === 'procedural'
                              ? 'Padrão 3D'
                              : asset.sourceKind === 'ai_image_3d'
                              ? 'IA 3D'
                              : asset.sourceKind.toUpperCase()}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              offlineBadge.availability === 'offline_ready'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : offlineBadge.availability === 'local_device'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {offlineBadge.label}
                          </span>
                          {isSelected && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              <Check className="w-3 h-3" />
                              Ativo
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate mt-1">
                          {asset.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                          {asset.attachedImages.length} imagem(ns) anexada(s)
                        </p>
                      </button>

                      {canEditStudio && asset.id !== DEFAULT_ASSET_ID && (
                        isConfirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRemove3DAsset(asset)}
                              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveAssetId(null)}
                              className="min-h-[36px] px-2 py-1 rounded-lg bg-slate-200 dark:bg-[#202A36] text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveAssetId(asset.id)}
                            title="Remover arquivo 3D"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>

                    {asset.aiPartsSummary && asset.aiPartsSummary.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {asset.aiPartsSummary.slice(0, 4).map((p, idx) => (
                          <span
                            key={`${asset.id}-p-${idx}`}
                            className="px-1.5 py-0.5 rounded bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[10px] text-slate-600 dark:text-[#9FB0C7]"
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* AI 3D Generation Controls Bar */}
            {canEditStudio && activeAsset && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  value={aiPromptInput}
                  onChange={(e) => setAiPromptInput(e.target.value)}
                  placeholder="Instrução opcional para IA (ex: destacar cilindros da lança em 3D isométrico)..."
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-base sm:text-xs text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() =>
                    runAiForAttachment({
                      targetAssetId: activeAsset.id,
                      targetImageId: activeAsset.attachedImages[0]?.id,
                      fileName: activeAsset.fileName || activeAsset.name,
                      mimeType: activeAsset.attachedImages[0]?.mimeType,
                      dataUrl: activeAsset.attachedImages[0]?.dataUrl || activeAsset.fileDataUrl,
                    })
                  }
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  <Sparkles className={`w-4 h-4 ${aiBusy ? 'animate-spin' : ''}`} />
                  {aiBusy ? 'Gerando Imagem 3D com IA...' : 'Criar Imagem 3D com IA'}
                </button>
              </div>
            )}

            {aiNotice && (
              <div
                className={`p-3 rounded-xl border text-xs ${
                  aiNotice.kind === 'warning'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                {aiNotice.text}
              </div>
            )}

            {/* Attached Images Gallery + AI 3D Render Outputs */}
            {activeAsset && (activeAsset.attachedImages.length > 0 || activeAsset.ai3DImageUrl) && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-[#9FB0C7]">
                    Imagens Anexadas & Renders 3D IA — {activeAsset.name}
                  </h3>
                  {effectiveTextureUrl && (
                    <button
                      type="button"
                      onClick={() => setProjectedImageUrl(null)}
                      className="text-[11px] font-semibold text-[#F28C28] hover:underline cursor-pointer"
                    >
                      Restaurar projeção padrão no painel 3D
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {activeAsset.ai3DImageUrl && (
                    <div className="rounded-xl border border-[#F28C28]/60 bg-[#101B2D] text-white p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F28C28]">
                          <Sparkles className="w-3.5 h-3.5" />
                          Render 3D Gerado por IA
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              activeAsset.ai3DImageUrl &&
                              setFullscreenImageModal({
                                url: activeAsset.ai3DImageUrl,
                                title: `Render 3D IA — ${equipment.manufacturer} ${equipment.model}`,
                              })
                            }
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202A36] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                            Tela Cheia
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProjectedImageUrl(activeAsset.ai3DImageUrl || null);
                              setViewMode('3d');
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202A36] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
                            Projetar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              activeAsset.ai3DImageUrl &&
                              handleAddImageTo3DScene(
                                `Render IA ${equipment.model}`,
                                activeAsset.ai3DImageUrl,
                                'stand'
                              )
                            }
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Colocar no Cenário 3D
                          </button>
                        </div>
                      </div>
                      <img
                        src={activeAsset.ai3DImageUrl}
                        alt="Render 3D IA"
                        className="w-full h-44 object-cover rounded-lg border border-white/10"
                      />
                    </div>
                  )}

                  {activeAsset.attachedImages.map((img) => (
                    <div
                      key={img.id}
                      className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                          {img.name}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setFullscreenImageModal({
                                url: img.ai3DImageUrl || img.dataUrl,
                                title: img.name,
                              })
                            }
                            title="Tela Cheia"
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                            Tela Cheia
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProjectedImageUrl(img.ai3DImageUrl || img.dataUrl);
                              setViewMode('3d');
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
                            Exibir
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleAddImageTo3DScene(
                                img.name.replace(/\.[^.]+$/, ''),
                                img.ai3DImageUrl || img.dataUrl,
                                'stand'
                              )
                            }
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Cenário 3D
                          </button>

                          {canEditStudio && (
                            <button
                              type="button"
                              onClick={() => handleRemoveAttachedImage(activeAsset.id, img.id)}
                              title="Remover imagem anexada"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className={`grid ${img.ai3DImageUrl ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                        <div>
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-[#9FB0C7] block mb-1">
                            Imagem Original
                          </span>
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            className="w-full h-32 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E] bg-[#101B2D]"
                          />
                        </div>
                        {img.ai3DImageUrl && (
                          <div>
                            <span className="text-[10px] font-semibold text-[#F28C28] block mb-1">
                              Versão 3D IA
                            </span>
                            <img
                              src={img.ai3DImageUrl}
                              alt={`${img.name} 3D`}
                              className="w-full h-32 object-cover rounded-lg border border-[#F28C28]/50 bg-[#101B2D]"
                            />
                          </div>
                        )}
                      </div>

                      {img.aiBlueprintNote && (
                        <p className="text-[11px] text-slate-600 dark:text-[#9FB0C7] leading-snug">
                          {img.aiBlueprintNote}
                        </p>
                      )}

                      {canEditStudio && (
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() =>
                            runAiForAttachment({
                              targetAssetId: activeAsset.id,
                              targetImageId: img.id,
                              fileName: img.name,
                              mimeType: img.mimeType,
                              dataUrl: img.dataUrl,
                            })
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#F28C28]" />
                          {img.ai3DImageUrl ? 'Recriar Imagem 3D com IA' : 'Gerar Imagem 3D com IA'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Technical Specs Strip */}
        {visibleSpecEntries.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-[#2A394E] border-t border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]">
            {visibleSpecEntries.map((spec) => (
              <div key={spec.key} className="p-4">
                <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                  {spec.label}
                </span>
                <span className="font-mono tabular-nums text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block">
                  {spec.value}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Dedicated Manuals & PDFs Section inside Equipment */}
      <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-[#2A394E] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#F28C28]" />
              Manuais e PDFs — {equipment.manufacturer} {equipment.model} ({equipmentManuals.length + directEquipmentPdfs.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-0.5">
              Selecione, visualize, edite ou duplique manuais técnicos, links do Google Drive e PDFs vinculados a este equipamento.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(equipmentManuals.length > 0 || directEquipmentPdfs.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  const manualIds = equipmentManuals.map((m) => m.id);
                  const allManualsSelected =
                    manualIds.length > 0 && manualIds.every((id) => selectedAppIds.includes(id));
                  if (allManualsSelected) {
                    setSelectedAppIds((prev) => prev.filter((id) => !manualIds.includes(id)));
                  } else {
                    setSelectionMode(true);
                    setSelectedAppIds((prev) => Array.from(new Set([...prev, ...manualIds])));
                    setSelectedEquipmentData((prev) => ({
                      ...prev,
                      selected3DAssetIds: Array.from(
                        new Set([
                          ...prev.selected3DAssetIds,
                          ...directEquipmentPdfs.map((p) => p.id),
                        ])
                      ),
                    }));
                  }
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5 text-[#F28C28]" />
                {equipmentManuals.length > 0 &&
                equipmentManuals.every((m) => selectedAppIds.includes(m.id))
                  ? 'Desmarcar Manuais'
                  : `Selecionar Manuais (${equipmentManuals.length})`}
              </button>
            )}

            {canGenerateApp && onGenerateApp && selectedAppIds.length > 0 && (
              <button
                type="button"
                onClick={() => onGenerateApp(equipment, selectedAppIds, selectedEquipmentData)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-bold border border-[#F28C28]/60 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#F28C28]" />
                Gerar App ({selectedAppIds.length})
              </button>
            )}

            {canCreate && (
              <button
                type="button"
                onClick={() => onAddContentForEquipment(equipment, 'cat-manuais')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Adicionar Manual (Drive / PDF)
              </button>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3 bg-slate-50/60 dark:bg-[#0E1827]/60">
          {equipmentManuals.length === 0 && directEquipmentPdfs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] p-5 text-center space-y-2.5">
              <p className="text-xs font-medium text-slate-600 dark:text-[#9FB0C7]">
                Nenhum manual ou PDF vinculado ainda ao {equipment.manufacturer} {equipment.model}.
              </p>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => onAddContentForEquipment(equipment, 'cat-manuais')}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar Manual / PDF agora
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {equipmentManuals.map((manual) => {
                const isSelected = selectedAppIds.includes(manual.id);
                const isDrive =
                  manual.url.includes('drive.google.com') ||
                  manual.url.includes('docs.google.com');
                const pdfAttachments = manual.attachments.filter((a) => a.kind === 'pdf');

                return (
                  <div
                    key={`manual-${manual.id}`}
                    className={`p-3.5 rounded-xl border transition-colors space-y-2.5 ${
                      isSelected
                        ? 'bg-white dark:bg-[#131E2E] border-[#F28C28] ring-1 ring-[#F28C28]/40'
                        : 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {
                            setSelectionMode(true);
                            toggleSelectForApp(manual);
                          }}
                          aria-label={`Selecionar manual ${manual.title}`}
                          className="mt-1 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#F28C28]">
                            <span className="font-semibold">{manual.categoryName}</span>
                            {manual.subcategory && (
                              <span className="text-slate-500 dark:text-[#9FB0C7]">
                                · {manual.subcategory}
                              </span>
                            )}
                            {pdfAttachments.length > 0 && (
                              <span className="text-sky-700 dark:text-sky-400 font-semibold">
                                · {pdfAttachments.length} PDF(s)
                              </span>
                            )}
                            {isDrive && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                · Google Drive
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenDetail(manual)}
                            className="text-left font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2] hover:text-[#F28C28] transition-colors cursor-pointer block max-w-full truncate"
                          >
                            {manual.title}
                          </button>
                          {manual.description && (
                            <p className="text-[11px] text-slate-600 dark:text-[#9FB0C7] line-clamp-1 mt-0.5">
                              {manual.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {manual.url && (
                          <button
                            type="button"
                            onClick={() => onAccessUrl(manual)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                            {isDrive ? 'Abrir Drive' : 'Abrir Link'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenDetail(manual)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
                          Abrir / PDF
                        </button>
                        {canEditContent && onQuickEditContent && (
                          <button
                            type="button"
                            onClick={() => onQuickEditContent(manual)}
                            title="Editar manual ou link"
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#F28C28]" />
                            Editar
                          </button>
                        )}
                        {canCreate && onDuplicateContent && (
                          <button
                            type="button"
                            onClick={() => onDuplicateContent(manual)}
                            title="Duplicar manual"
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5 text-[#F28C28]" />
                            Duplicar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenQr(manual)}
                          title="QR Code do manual"
                          aria-label={`QR Code de ${manual.title}`}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {(manual.url || manual.attachments.length > 0) && (
                      <div className="pl-0 sm:pl-6 space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#202A36]">
                        {manual.url && (
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9FB0C7] min-w-0">
                            <Link2 className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                            <span className="font-semibold shrink-0">
                              {isDrive ? 'Google Drive:' : 'URL Vinculada:'}
                            </span>
                            <span className="font-mono truncate">{manual.url}</span>
                          </div>
                        )}
                        {manual.attachments.map((att) => (
                          <div
                            key={`manual-att-${att.id}`}
                            className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#1B2738] border border-slate-200/80 dark:border-[#2A394E] text-[11px]"
                          >
                            <span className="flex items-center gap-1.5 min-w-0 text-[#101B2D] dark:text-[#E9EDF2]">
                              <FileText className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                              <span className="font-medium truncate">{att.name}</span>
                              <span className="font-mono text-slate-400 dark:text-[#7C90AB] shrink-0">
                                ({att.kind.toUpperCase()} · {Math.max(1, Math.round(att.size / 1024))} KB)
                              </span>
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => onOpenDetail(manual)}
                                className="text-[11px] font-semibold text-[#F28C28] hover:underline cursor-pointer"
                              >
                                Visualizar
                              </button>
                              {att.dataUrl && (
                                <a
                                  href={att.dataUrl}
                                  download={att.name}
                                  className="text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:text-[#F28C28] inline-flex items-center gap-1"
                                >
                                  <Download className="w-3 h-3" />
                                  Baixar PDF
                                </a>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {directEquipmentPdfs.map((pdfAsset) => {
                const isAssetChecked = selectedEquipmentData.selected3DAssetIds.includes(pdfAsset.id);
                return (
                  <div
                    key={`direct-pdf-${pdfAsset.id}`}
                    className={`p-3.5 rounded-xl border transition-colors flex flex-wrap items-center justify-between gap-2.5 ${
                      isAssetChecked
                        ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                        : 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isAssetChecked}
                        onChange={() => toggle3DAssetForApp(pdfAsset.id)}
                        aria-label={`Selecionar PDF ${pdfAsset.fileName || pdfAsset.name}`}
                        className="w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                      />
                      <FileText className="w-4 h-4 text-[#F28C28] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                          {pdfAsset.fileName || pdfAsset.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] font-mono">
                          PDF anexado diretamente ao equipamento
                          {pdfAsset.fileSize
                            ? ` · ${Math.max(1, Math.round(pdfAsset.fileSize / 1024))} KB`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {pdfAsset.fileDataUrl && (
                        <a
                          href={pdfAsset.fileDataUrl}
                          download={pdfAsset.fileName || `${pdfAsset.name}.pdf`}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                          Baixar PDF
                        </a>
                      )}
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => onAddContentForEquipment(equipment, 'cat-manuais')}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#F28C28]" />
                          Cadastrar na Biblioteca
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Filtered Training Library for Equipment */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
            Biblioteca Técnica — {equipment.model} ({machineContents.length})
          </h2>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#131E2E] rounded-lg border border-slate-200 dark:border-[#2A394E]">
            {[
              { id: 'all', label: 'Todos' },
              { id: 'hidraulica', label: 'Hidráulica' },
              { id: 'manuals', label: 'Manuais e PDFs' },
              { id: 'videos', label: 'Vídeos' },
              { id: 'diag', label: 'Diagnóstico e Inspeção' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id as typeof filterTab)}
                className={`min-h-[38px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  filterTab === t.id
                    ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                    : 'text-slate-600 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-[#E9EDF2]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Unified Equipment Internal Data + Linked Training Files Explorer + App Selector */}
        <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-[#2A394E] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#F28C28]" />
                Dados Vinculados ao Equipamento — {equipment.manufacturer} {equipment.model}
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-0.5 font-mono tabular-nums">
                {4 + 3 + fileStats.assetsCount} dados internos da máquina · {allMachineContents.length} conteúdo(s) vinculado(s) · {fileStats.attachmentsCount} anexo(s) · {fileStats.linksCount} link(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canCreate && (
                <button
                  type="button"
                  onClick={() => onAddContentForEquipment(equipment, resolveDefaultCategoryForTab())}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {filterTab === 'manuals' ? 'Adicionar Manual (Drive / PDF)' : 'Adicionar Conteúdo / Manual'}
                </button>
              )}

              {canGenerateApp && onGenerateApp && (
                <button
                  type="button"
                  onClick={() =>
                    onGenerateApp(
                      equipment,
                      selectedAppIds.length > 0
                        ? selectedAppIds
                        : allMachineContents.map((c) => c.id),
                      selectedEquipmentData
                    )
                  }
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-bold border border-[#F28C28]/60 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 text-[#F28C28]" />
                  {`Gerar App (${selectedDataCount} dados · ${
                    selectedAppIds.length > 0 ? selectedAppIds.length : allMachineContents.length
                  } conteúdos)`}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowFilesPanel((v) => !v)}
                className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
              >
                {showFilesPanel ? (
                  <>
                    <ChevronUp className="w-4 h-4 text-[#F28C28]" />
                    Recolher Dados
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4 text-[#F28C28]" />
                    Mostrar Dados ({allMachineContents.length + 7 + custom3DAssets.length})
                  </>
                )}
              </button>
            </div>
          </div>

          {showFilesPanel && (
            <div className="p-4 sm:p-5 space-y-5 bg-slate-50/60 dark:bg-[#0E1827]/60">
              {/* Block 1: Internal Equipment Data (Specs, Description, Photo, 3D, Machine Files) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                      01. Dados Internos do Equipamento (Ficha Técnica, 3D e Arquivos da Máquina)
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                      {canGenerateApp
                        ? 'Marque os dados do equipamento que devem fazer parte do App para celular.'
                        : 'Especificações técnicas, modelo 3D e arquivos vinculados diretamente à máquina.'}
                    </p>
                  </div>

                  {canGenerateApp && onGenerateApp && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEquipmentData(buildDefaultEquipmentDataSelection(equipment));
                          setSelectedAppIds(allMachineContents.map((c) => c.id));
                          setSelectionMode(true);
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] cursor-pointer"
                      >
                        Selecionar Tudo ({4 + 3 + custom3DAssets.length + allMachineContents.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedEquipmentData(buildDefaultEquipmentDataSelection(equipment))
                        }
                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] cursor-pointer"
                      >
                        Todos Dados ({4 + 3 + custom3DAssets.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedEquipmentData({
                            specFields: [],
                            includeDescription: false,
                            includePhoto: false,
                            include3DModel: false,
                            selected3DAssetIds: [],
                          })
                        }
                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-slate-500 dark:text-[#9FB0C7] hover:border-red-400 cursor-pointer"
                      >
                        Limpar Dados
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {(
                    [
                      {
                        key: 'operatingWeight' as EquipmentSpecFieldKey,
                        label: 'Peso Operacional / PBV',
                        value: equipment.operatingWeight,
                      },
                      {
                        key: 'enginePower' as EquipmentSpecFieldKey,
                        label: 'Potência do Motor',
                        value: equipment.enginePower,
                      },
                      {
                        key: 'bucketOrPayload' as EquipmentSpecFieldKey,
                        label: 'Caçamba / Carga Útil',
                        value: equipment.bucketOrPayload,
                      },
                      {
                        key: 'hydraulicPressure' as EquipmentSpecFieldKey,
                        label: 'Pressão Hidráulica Máx.',
                        value: equipment.hydraulicPressure,
                      },
                    ]
                  ).map((spec) => {
                    const checked = selectedEquipmentData.specFields.includes(spec.key);
                    return (
                      <label
                        key={spec.key}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors ${
                          canGenerateApp ? 'cursor-pointer' : ''
                        } ${
                          checked || !canGenerateApp
                            ? 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                            : 'bg-slate-100/70 dark:bg-[#131E2E]/50 border-slate-200/70 dark:border-[#2A394E]/60 opacity-70'
                        }`}
                      >
                        {canGenerateApp && onGenerateApp && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSpecFieldForApp(spec.key)}
                            className="mt-0.5 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                            Ficha Técnica · {spec.label}
                          </span>
                          <span className="text-xs font-mono tabular-nums font-bold text-[#101B2D] dark:text-[#E9EDF2] block truncate">
                            {spec.value || 'Não informado'}
                          </span>
                        </div>
                      </label>
                    );
                  })}

                  {/* Description */}
                  <label
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors md:col-span-2 ${
                      canGenerateApp ? 'cursor-pointer' : ''
                    } ${
                      selectedEquipmentData.includeDescription || !canGenerateApp
                        ? 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                        : 'bg-slate-100/70 dark:bg-[#131E2E]/50 border-slate-200/70 dark:border-[#2A394E]/60 opacity-70'
                    }`}
                  >
                    {canGenerateApp && onGenerateApp && (
                      <input
                        type="checkbox"
                        checked={selectedEquipmentData.includeDescription}
                        onChange={() =>
                          setSelectedEquipmentData((prev) => ({
                            ...prev,
                            includeDescription: !prev.includeDescription,
                          }))
                        }
                        className="mt-0.5 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                        Descrição Técnica Geral
                      </span>
                      <span className="text-xs text-[#101B2D] dark:text-[#E9EDF2] block leading-snug">
                        {equipment.description || 'Sem descrição técnica cadastrada.'}
                      </span>
                    </div>
                  </label>

                  {/* Photo */}
                  <label
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors ${
                      canGenerateApp ? 'cursor-pointer' : ''
                    } ${
                      selectedEquipmentData.includePhoto || !canGenerateApp
                        ? 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                        : 'bg-slate-100/70 dark:bg-[#131E2E]/50 border-slate-200/70 dark:border-[#2A394E]/60 opacity-70'
                    }`}
                  >
                    {canGenerateApp && onGenerateApp && (
                      <input
                        type="checkbox"
                        checked={selectedEquipmentData.includePhoto}
                        onChange={() =>
                          setSelectedEquipmentData((prev) => ({
                            ...prev,
                            includePhoto: !prev.includePhoto,
                          }))
                        }
                        className="mt-0.5 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                        Fotografia do Equipamento
                      </span>
                      <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] block truncate">
                        {equipment.image
                          ? `${equipment.manufacturer} ${equipment.model} · Imagem vinculada`
                          : 'Imagem padrão da categoria'}
                      </span>
                    </div>
                  </label>

                  {/* Interactive 3D & Scene */}
                  <label
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors ${
                      canGenerateApp ? 'cursor-pointer' : ''
                    } ${
                      selectedEquipmentData.include3DModel || !canGenerateApp
                        ? 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                        : 'bg-slate-100/70 dark:bg-[#131E2E]/50 border-slate-200/70 dark:border-[#2A394E]/60 opacity-70'
                    }`}
                  >
                    {canGenerateApp && onGenerateApp && (
                      <input
                        type="checkbox"
                        checked={selectedEquipmentData.include3DModel}
                        onChange={() =>
                          setSelectedEquipmentData((prev) => ({
                            ...prev,
                            include3DModel: !prev.include3DModel,
                          }))
                        }
                        className="mt-0.5 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                        Modelo 3D Interativo & Cenário 3D
                      </span>
                      <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] block truncate">
                        {equipment.model3DType === 'excavator'
                          ? 'Escavadeira Hidráulica 3D'
                          : equipment.model3DType === 'haul_truck'
                          ? 'Caminhão Fora-de-Estrada 3D'
                          : 'Unidade Hidráulica 3D'}{' '}
                        · {(equipment.scene3DImages || []).length} imagem(ns) no cenário
                      </span>
                    </div>
                  </label>
                </div>

                {/* Custom 3D / PDF / Image Assets attached directly to the Equipment */}
                {custom3DAssets.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] block">
                      Arquivos 3D / PDFs / Imagens Anexados na Máquina ({custom3DAssets.length})
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {custom3DAssets.map((asset) => {
                        const checked = selectedEquipmentData.selected3DAssetIds.includes(asset.id);
                        return (
                          <label
                            key={asset.id}
                            className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors ${
                              canGenerateApp ? 'cursor-pointer' : ''
                            } ${
                              checked || !canGenerateApp
                                ? 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                                : 'bg-slate-100/70 dark:bg-[#131E2E]/50 border-slate-200/70 dark:border-[#2A394E]/60 opacity-70'
                            }`}
                          >
                            {canGenerateApp && onGenerateApp && (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggle3DAssetForApp(asset.id)}
                                className="mt-0.5 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate block">
                                {asset.fileName || asset.name}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] block">
                                {asset.sourceKind.toUpperCase()} · {asset.attachedImages.length} imagem(ns)
                                {asset.ai3DImageUrl ? ' · Render IA 3D' : ''}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Block 2: Linked Contents, Manuals, URLs & Attachments */}
              <div className="pt-4 border-t border-slate-200 dark:border-[#2A394E] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#F28C28]" />
                      02. Conteúdos, Manuais, Links e Anexos Vinculados ({allMachineContents.length})
                    </h4>
                  </div>
                </div>

                {allMachineContents.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: 'all', label: `Todos (${allMachineContents.length})` },
                        {
                          id: 'manuals',
                          label: `Manuais (${
                            allMachineContents.filter(
                              (c) =>
                                c.categoryId === 'cat-manuais' ||
                                c.attachments.some((a) => a.kind === 'pdf')
                            ).length
                          })`,
                        },
                        {
                          id: 'attachments',
                          label: `Com Anexos (${
                            allMachineContents.filter((c) => c.attachments.length > 0).length
                          })`,
                        },
                        {
                          id: 'links',
                          label: `Com Links/Drive (${
                            allMachineContents.filter((c) => Boolean(c.url?.trim() || c.videoUrl?.trim()))
                              .length
                          })`,
                        },
                      ].map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => setFilesPanelKind(chip.id as typeof filesPanelKind)}
                          className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                            filesPanelKind === chip.id
                              ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] border-[#101B2D] dark:border-[#F28C28]'
                              : 'bg-white dark:bg-[#131E2E] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={filesPanelSearch}
                          onChange={(e) => setFilesPanelSearch(e.target.value)}
                          placeholder="Buscar arquivo ou link..."
                          className="w-full min-h-[36px] pl-8 pr-3 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectionMode(true);
                            setSelectedAppIds((prev) =>
                              Array.from(
                                new Set([...prev, ...panelFilteredContents.map((c) => c.id)])
                              )
                            );
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckSquare className="w-3.5 h-3.5 text-[#F28C28]" />
                          Selecionar Filtrados ({panelFilteredContents.length})
                        </button>

                        {selectedAppIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedAppIds([])}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] hover:border-red-400 cursor-pointer"
                          >
                            Limpar ({selectedAppIds.length})
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

              {panelFilteredContents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7] py-3">
                  {allMachineContents.length === 0
                    ? `Nenhum conteúdo, manual ou treinamento vinculado ainda ao ${equipment.manufacturer} ${equipment.model}.`
                    : 'Nenhum arquivo ou link encontrado para o filtro aplicado.'}
                </p>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {panelFilteredContents.map((item) => {
                    const isChecked = selectedAppIds.includes(item.id);
                    const isDrive =
                      item.url.includes('drive.google.com') ||
                      item.url.includes('docs.google.com');

                    return (
                      <div
                        key={`panel-${item.id}`}
                        className={`p-3 rounded-xl border transition-colors flex flex-col gap-2 ${
                          isChecked
                            ? 'bg-white dark:bg-[#131E2E] border-[#F28C28] ring-1 ring-[#F28C28]/40'
                            : 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setSelectionMode(true);
                                toggleSelectForApp(item);
                              }}
                              aria-label={`Selecionar ${item.title}`}
                              className="mt-1 w-4 h-4 accent-[#F28C28] shrink-0 cursor-pointer"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#F28C28]">
                                <span className="font-semibold">{item.categoryName}</span>
                                {item.subcategory && (
                                  <span className="text-slate-500 dark:text-[#9FB0C7]">
                                    · {item.subcategory}
                                  </span>
                                )}
                                <span
                                  className={
                                    item.isOfflineAvailable
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-400 dark:text-[#7C90AB]'
                                  }
                                >
                                  · {item.isOfflineAvailable ? 'Offline' : 'Online'}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onOpenDetail(item)}
                                className="text-left font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2] hover:text-[#F28C28] transition-colors cursor-pointer truncate max-w-full block"
                              >
                                {item.title}
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {item.url && (
                              <button
                                type="button"
                                onClick={() => onAccessUrl(item)}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3 text-[#F28C28]" />
                                {isDrive ? 'Abrir Drive' : 'Abrir Link'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenDetail(item)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3 text-[#F28C28]" />
                              Detalhes
                            </button>
                            {canEditContent && onQuickEditContent && (
                              <button
                                type="button"
                                onClick={() => onQuickEditContent(item)}
                                title="Editar conteúdo / manual"
                                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3 text-[#F28C28]" />
                                Editar
                              </button>
                            )}
                            {canCreate && onDuplicateContent && (
                              <button
                                type="button"
                                onClick={() => onDuplicateContent(item)}
                                title="Duplicar conteúdo / manual"
                                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Copy className="w-3 h-3 text-[#F28C28]" />
                                Duplicar
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Linked URLs & Attached Files Detail */}
                        {(item.url || item.videoUrl || item.attachments.length > 0) && (
                          <div className="pl-0 sm:pl-6 space-y-1.5 border-t border-slate-100 dark:border-[#202A36] pt-2">
                            {item.url && (
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9FB0C7] min-w-0">
                                <Link2 className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                <span className="font-semibold shrink-0">
                                  {isDrive ? 'Google Drive:' : 'URL Vinculada:'}
                                </span>
                                <span className="font-mono truncate">{item.url}</span>
                              </div>
                            )}
                            {item.videoUrl && (
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9FB0C7] min-w-0">
                                <Video className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                <span className="font-semibold shrink-0">Vídeo:</span>
                                <span className="font-mono truncate">{item.videoUrl}</span>
                              </div>
                            )}
                            {item.attachments.map((att) => (
                              <div
                                key={att.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#1B2738] border border-slate-200/80 dark:border-[#2A394E] text-[11px]"
                              >
                                <span className="flex items-center gap-1.5 min-w-0 text-[#101B2D] dark:text-[#E9EDF2]">
                                  <FileText className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                  <span className="font-medium truncate">{att.name}</span>
                                  <span className="font-mono text-slate-400 dark:text-[#7C90AB] shrink-0">
                                    ({att.kind.toUpperCase()} · {Math.max(1, Math.round(att.size / 1024))} KB)
                                  </span>
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenDetail(item)}
                                    className="text-[11px] font-semibold text-[#F28C28] hover:underline cursor-pointer"
                                  >
                                    Abrir
                                  </button>
                                  {att.dataUrl && (
                                    <a
                                      href={att.dataUrl}
                                      download={att.name}
                                      className="text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:text-[#F28C28] inline-flex items-center gap-1"
                                    >
                                      <Download className="w-3 h-3" />
                                      Baixar
                                    </a>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              </div>
            </div>
          )}
        </div>

        {allMachineContents.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectionMode((prev) => !prev)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
                  selectionMode
                    ? 'bg-[#101B2D] dark:bg-[#F28C28]/20 text-white dark:text-[#F28C28] border-[#F28C28]'
                    : 'bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] border-slate-300 dark:border-[#2A394E] hover:border-[#F28C28]'
                }`}
              >
                <CheckSquare className="w-4 h-4 text-[#F28C28]" />
                {selectionMode ? 'Modo Seleção nos Cartões Ativo' : 'Selecionar nos Cartões'}
              </button>
              {selectedAppIds.length > 0 && (
                <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] px-2">
                  {selectedAppIds.length} selecionado(s)
                </span>
              )}
            </div>

            {(selectionMode || selectedAppIds.length > 0) && (
              <div className="flex flex-wrap items-center gap-2">
                {machineContents.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedAppIds((prev) =>
                        Array.from(new Set([...prev, ...machineContents.map((c) => c.id)]))
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-700 dark:text-[#9FB0C7] hover:border-[#F28C28] cursor-pointer"
                  >
                    Selecionar Todos da Aba ({machineContents.length})
                  </button>
                )}
                {selectedAppIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const targets = allMachineContents.filter((c) =>
                          selectedAppIds.includes(c.id)
                        );
                        targets.forEach((c) => onToggleOffline(c));
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Offline ({selectedAppIds.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedAppIds([])}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-600 dark:text-[#9FB0C7] hover:border-red-400 cursor-pointer"
                    >
                      Limpar ({selectedAppIds.length})
                    </button>
                  </>
                )}
                {canGenerateApp && onGenerateApp && (
                  <button
                    type="button"
                    onClick={() =>
                      onGenerateApp(
                        equipment,
                        selectedAppIds.length > 0
                          ? selectedAppIds
                          : machineContents.map((c) => c.id),
                        selectedEquipmentData
                      )
                    }
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-bold border border-[#F28C28]/60 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4 text-[#F28C28]" />
                    Gerar App ({selectedDataCount} dados · {selectedAppIds.length > 0 ? selectedAppIds.length : machineContents.length} conteúdos)
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {machineContents.length === 0 ? (
          <div className="bg-white dark:bg-[#131E2E] rounded-xl border border-slate-200 dark:border-[#2A394E] p-8 text-center">
            <p className="text-sm font-medium text-slate-600 dark:text-[#9FB0C7]">
              Nenhum treinamento encontrado nesta aba para o equipamento {equipment.manufacturer} {equipment.model}.
            </p>
            {canCreate && (
              <button
                type="button"
                onClick={() => onAddContentForEquipment(equipment, resolveDefaultCategoryForTab())}
                className="mt-4 min-h-[44px] px-4 py-2 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {filterTab === 'manuals'
                  ? 'Adicionar Primeiro Manual (Drive / PDF)'
                  : 'Cadastrar Primeiro Treinamento'}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {machineContents.map((content) => (
              <ContentCard
                key={content.id}
                content={content}
                canEdit={canEditContent}
                canHide={canHideContent}
                onQuickEdit={onQuickEditContent}
                onToggleHide={onToggleHideContent}
                onDuplicate={canCreate ? onDuplicateContent : undefined}
                selectable={selectionMode}
                selected={selectedAppIds.includes(content.id)}
                onToggleSelect={toggleSelectForApp}
                onOpenDetail={onOpenDetail}
                onAccessUrl={onAccessUrl}
                onOpenQr={onOpenQr}
                onExportPdf={onExportPdf}
                onToggleOffline={onToggleOffline}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        )}
      </section>

      {/* Pure Fullscreen Image Modal (Only 3D Render / Photo) */}
      {fullscreenImageModal && (
        <div
          className="fixed inset-0 z-50 bg-[#070D17] flex items-center justify-center p-4"
          onClick={() => setFullscreenImageModal(null)}
        >
          <div className="fixed top-4 right-4 z-10 flex items-center gap-2">
            <a
              href={fullscreenImageModal.url}
              download={`${equipment.model}_Imagem_3D.png`}
              onClick={(e) => e.stopPropagation()}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Baixar Foto
            </a>
            <button
              type="button"
              onClick={() => setFullscreenImageModal(null)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#101B2D] border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4 text-red-400" />
              Fechar
            </button>
          </div>
          <img
            src={fullscreenImageModal.url}
            alt={fullscreenImageModal.title}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full object-contain rounded-lg"
          />
        </div>
      )}

      {/* Interactive 3D Object Content Overlay (Accessible for unlinked/standalone annotations) */}
      <InteractiveObjectContentModal
        annotation={activeContentObject}
        linkedContents={allMachineContents}
        onClose={() => setActiveContentObject(null)}
        onOpenLinkedContent={(content) => {
          setActiveContentObject(null);
          onOpenDetail(content);
        }}
        onOpenMediaItem={(item) => setMediaViewerItem(item)}
        onFocusComponent={(cid) => {
          setSelectedComponentId(cid);
          viewerRef.current?.focusComponentById(cid);
        }}
      />

      <Model3DLibraryModal
        isOpen={libraryModalOpen}
        models={libraryModels}
        equipments={allEquipments.length > 0 ? allEquipments : [equipment]}
        currentEquipmentId={equipment.id}
        activeModelId={activeAsset?.id}
        canEditLibrary={canEditStudio}
        onClose={() => setLibraryModalOpen(false)}
        onSelectModel={(model) => {
          const converted = toEquipmentModel3DAsset(model);
          const merged = [converted, ...assetsList.filter((a) => a.id !== converted.id)];
          persistAssets(merged, converted.id, `Modelo 3D trocado pela Biblioteca: ${model.name}`);
          setViewMode('3d');
          setLibraryModalOpen(false);
          onNotify?.(`Modelo "${model.name}" exibido na tela 3D.`, 'success');
        }}
        onClearViewerModel={() => {
          handleRemoveCurrentModelFromView();
          setLibraryModalOpen(false);
        }}
        onModelsChanged={(nextModels) => {
          setLibraryModels(nextModels);
          if (activeAsset && activeAsset.id !== DEFAULT_ASSET_ID && !nextModels.some((m) => m.id === activeAsset.id)) {
            const cleaned = assetsList.filter((a) => a.id !== activeAsset.id);
            persistAssets(cleaned, cleaned[0]?.id || '', 'Modelo ativo removido da Biblioteca 3D');
          }
        }}
        onNotify={(msg, type) => onNotify?.(msg, type)}
      />

      <Model3DManagerModal
        isOpen={modelManagerOpen}
        equipment={equipment}
        canSyncServer={canEditStudio}
        onClose={() => setModelManagerOpen(false)}
        onStateChanged={(nextResolved) => {
          setResolved3DState(nextResolved);
          setViewMode('3d');
          getAllBinary3DAssetIdsLocal()
            .then((ids) => setOffline3DCachedIds(new Set(ids)))
            .catch(() => undefined);
        }}
      />

      <InternalMediaViewerModal
        item={mediaViewerItem}
        returnLabel="Voltar ao Visualizador 3D"
        onClose={() => setMediaViewerItem(null)}
      />

      {scene3dLabOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-6">
          <div className="w-full max-w-6xl">
            <ErrorBoundary
              compact
              fallbackTitle="Erro no Laboratório Three.js"
              fallbackDescription="Verifique a integridade do arquivo GLB/GLTF selecionado e tente novamente."
            >
              <Scene3DViewer
                className="!h-[100dvh] sm:!h-[86dvh] rounded-none sm:rounded-2xl"
                deviceMode={deviceMode}
                initialModelUrl={
                  activeAsset &&
                  (activeAsset.sourceKind === 'glb' || activeAsset.sourceKind === 'gltf')
                    ? buildAppAssetUrl(activeAsset.fileServerUrl || activeAsset.fileDataUrl || '') || undefined
                    : undefined
                }
                initialModelName={
                  activeAsset &&
                  (activeAsset.sourceKind === 'glb' || activeAsset.sourceKind === 'gltf')
                    ? activeAsset.name
                    : `${equipment.manufacturer} ${equipment.model}`
                }
                initialTextureUrl={effectiveTextureUrl || undefined}
                onNotify={onNotify}
                onClose={() => setScene3dLabOpen(false)}
              />
            </ErrorBoundary>
          </div>
        </div>
      )}
      <VoiceCommandsHelpPanel
        open={voiceHelpOpen}
        onClose={() => setVoiceHelpOpen(false)}
        voiceActive={voiceActive}
        voiceEngineState={voiceEngineState}
        voiceStatus={voiceStatus}
        instructorSpeaking={instructorSpeaking}
        instructorSubtitle={instructorSubtitle}
        onToggleVoice={handleToggleVoice}
        onStopSpeaking={() => stopSpeakingNow()}
        onSubmitCommandText={(txt) => submitVoiceText(txt)}
      />
    </div>
  );
};
