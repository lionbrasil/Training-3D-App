import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Box,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Cog,
  Download,
  Droplets,
  ExternalLink,
  Eye,
  FileText,
  GitBranch,
  Globe,
  HardDrive,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  Lock,
  Mic,
  MicOff,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Smartphone,
  Thermometer,
  Truck,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  Annotation3DItem,
  AppAccessLogEntry,
  Component3DMetadata,
  EquipmentModel,
  EquipmentPublicationFieldKey,
  ScopedAppPackage,
  TechnicalCategory,
  TrainingContent,
  UnifiedMediaViewerItem,
  UserRole,
} from '../types/mining';
import {
  applyScopedManifestToDocument,
  autoDiscoverAppResources,
  normalizeSectionOrderClient,
  recordAppAccessOnServer,
} from '../services/scopedAppService';
import { buildAppAssetUrl, getAppScopeToken } from '../services/authService';
import { validateSafeUrl } from '../utils/security';
import {
  cacheAssetOffline,
  fetchUrlAsDataUrl,
  getAllBinary3DAssetIdsLocal,
  getOfflineCachedAsset,
  saveBinary3DAssetLocal,
} from '../db/indexedDb';
import { resolveAssetOfflineAvailability } from '../utils/mobile3dUtils';
import { Equipment3DViewer, Equipment3DViewerHandle } from './Equipment3DViewer';
import { ErrorBoundary } from './ErrorBoundary';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { InteractiveObjectContentModal } from './AnnotationObjectInspector';
import { DEFAULT_INTERACTION_SETTINGS } from '../services/handTrackingService';
import { useOnlineStatus, usePWAInstall } from './PWAInstallControl';
import { InternalMediaViewerModal } from './InternalMediaViewerModal';
import { Model3DManagerModal } from './Model3DManagerModal';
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
import {
  loadResolvedEquipment3DState,
  ResolvedEquipment3DState,
  resolveEquipment3DStateSync,
} from '../services/model3dManagerService';

type ClientAppViewSection =
  | 'home'
  | 'model3d'
  | 'components'
  | 'manuals'
  | 'diagrams'
  | 'videos'
  | 'inspections'
  | 'trainings'
  | 'links'
  | 'gallery'
  | 'library';

interface StandaloneMobileAppViewProps {
  pkg: ScopedAppPackage;
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  contents: TrainingContent[];
  userRole: UserRole;
  actorName: string;
  isPreviewMode?: boolean;
  deviceMode?: 'auto' | 'mobile' | 'desktop';
  onExitApp: () => void;
  onBackToVisitorPortal?: () => void;
  backButtonLabel?: string;
  onUpdateEquipment: (eq: EquipmentModel, auditAction?: string) => Promise<void>;
  onRefreshOfflineBundle?: () => Promise<boolean>;
  onOpenDetail: (content: TrainingContent) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onAccessTracked?: (log: AppAccessLogEntry, nextCount?: number) => void;
}

function isRealText(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !/^(n[aã]o\s*(informad[oa]|cadastrad[oa])|n\/a|-|none)$/i.test(trimmed);
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const StandaloneMobileAppView: React.FC<StandaloneMobileAppViewProps> = ({
  pkg,
  equipmentList,
  categories,
  contents,
  userRole,
  actorName,
  isPreviewMode = false,
  deviceMode = 'auto',
  onExitApp,
  onBackToVisitorPortal,
  backButtonLabel,
  onUpdateEquipment,
  onRefreshOfflineBundle,
  onOpenDetail,
  onNotify,
  onAccessTracked,
}) => {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [activeSection, setActiveSection] = useState<ClientAppViewSection>('home');
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  // 3D Viewer State
  const viewerRef = useRef<Equipment3DViewerHandle | null>(null);
  const splitWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const [selected3DAssetId, setSelected3DAssetId] = useState<string>('');
  const [resolved3DState, setResolved3DState] = useState<ResolvedEquipment3DState | null>(null);
  const [modelManagerOpen, setModelManagerOpen] = useState(false);
  const [detectedComponents, setDetectedComponents] = useState<DetectedComponentInfo[]>([]);
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [sideMediaItem, setSideMediaItem] = useState<UnifiedMediaViewerItem | null>(null);
  const [area2Cursor, setArea2Cursor] = useState<WorkspaceHandCursorState | null>(null);
  const [xrayMode, setXrayMode] = useState(false);
  const [explodeValue, setExplodeValue] = useState(0);

  // Offline Manager State
  const [offlineDownloading, setOfflineDownloading] = useState(false);
  const [offlineSelectedIds, setOfflineSelectedIds] = useState<string[]>([]);
  const [cachedIds, setCachedIds] = useState<Set<string>>(new Set());
  const [cached3DAssetIds, setCached3DAssetIds] = useState<Set<string>>(new Set());
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number } | null>(
    null
  );

  // Guided Training & Quiz State
  const [activeStepIdx, setActiveStepIdx] = useState<Record<string, number>>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [activeContentObject, setActiveContentObject] = useState<Annotation3DItem | null>(null);
  const [mediaViewerItem, setMediaViewerItem] = useState<UnifiedMediaViewerItem | null>(null);

  const trackedRef = useRef(false);

  // Apply dedicated PWA manifest to <head>
  useEffect(() => {
    applyScopedManifestToDocument({
      slug: pkg.slug,
      scopeType: pkg.scopeType,
      targetId: pkg.targetId,
      appName: pkg.appName,
      shortName: pkg.shortName,
      description: pkg.description,
      themeColor: pkg.themeColor || '#101B2D',
      selectedContentIds: pkg.selectedContentIds,
      selectedEquipmentData: pkg.selectedEquipmentData,
    });
  }, [pkg]);

  // Strictly filtered resources following the 17 publication toggles
  const resources = useMemo(
    () =>
      autoDiscoverAppResources({
        pkg,
        equipmentList,
        categories,
        contents,
      }),
    [pkg, equipmentList, categories, contents]
  );

  const pubSections = resources.pubSections;
  const linkedEquipment = resources.linkedEquipment;
  const sectionOrder = useMemo(
    () => normalizeSectionOrderClient(pkg.sectionOrder),
    [pkg.sectionOrder]
  );
  const effectiveTrainingProject = linkedEquipment?.trainingProject;

  useEffect(() => {
    if (!linkedEquipment) {
      setResolved3DState(null);
      return;
    }
    let active = true;
    loadResolvedEquipment3DState(linkedEquipment)
      .then((state) => {
        if (active) setResolved3DState(state);
      })
      .catch(() => {
        if (active) setResolved3DState(resolveEquipment3DStateSync(linkedEquipment, null));
      });
    return () => {
      active = false;
    };
  }, [linkedEquipment]);

  const effective3DAssets = useMemo(() => {
    if (
      resolved3DState &&
      linkedEquipment &&
      resolved3DState.equipmentId === linkedEquipment.id &&
      resolved3DState.hasCustomOverride
    ) {
      return resolved3DState.effectiveAssets;
    }
    return resources.model3DAssets;
  }, [resolved3DState, linkedEquipment, resources.model3DAssets]);

  useEffect(() => {
    if (
      resolved3DState &&
      linkedEquipment &&
      resolved3DState.equipmentId === linkedEquipment.id &&
      resolved3DState.hasCustomOverride
    ) {
      setSelected3DAssetId(resolved3DState.effectiveActiveAssetId);
      return;
    }
    if (effective3DAssets.length > 0) {
      const def =
        linkedEquipment?.active3DAssetId &&
        effective3DAssets.some((a) => a.id === linkedEquipment.active3DAssetId)
          ? linkedEquipment.active3DAssetId
          : effective3DAssets[0].id;
      setSelected3DAssetId(def);
    } else {
      setSelected3DAssetId('');
    }
  }, [effective3DAssets, linkedEquipment, resolved3DState]);

  // Check expiration & role permission
  const isExpired = useMemo(() => {
    if (!pkg.expiresAt) return false;
    const t = Date.parse(pkg.expiresAt);
    return !Number.isNaN(t) && Date.now() > t;
  }, [pkg.expiresAt]);

  const accessBlockedReason = useMemo(() => {
    if (!pkg.published && !isPreviewMode) {
      return 'Este aplicativo está temporariamente despublicado ou foi revogado pelo administrador.';
    }
    if (isExpired && !isPreviewMode) {
      return 'O link exclusivo de acesso deste aplicativo expirou.';
    }
    return null;
  }, [pkg.published, isPreviewMode, isExpired]);

  const effectiveWorkspaceMode: 'student' | 'instructor' =
    userRole === 'admin' && isPreviewMode ? 'instructor' : 'student';

  const isUnlocked = !accessBlockedReason;

  // Record access log once unlocked
  useEffect(() => {
    if (!isUnlocked || isPreviewMode || trackedRef.current) return;
    trackedRef.current = true;
    recordAppAccessOnServer({
      appId: pkg.id,
      appName: pkg.appName,
      userRole,
      actorName,
    }).then((log) => {
      if (log) onAccessTracked?.(log, (pkg.accessCount || 0) + 1);
    });
  }, [
    isUnlocked,
    isPreviewMode,
    pkg.id,
    pkg.appName,
    pkg.accessCount,
    userRole,
    actorName,
    onAccessTracked,
  ]);

  // Refresh storage estimate & check offline cached items
  useEffect(() => {
    setOfflineSelectedIds(resources.scopedContents.map((c) => c.id));
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          setStorageEstimate({
            usage: est.usage || 0,
            quota: est.quota || 0,
          });
        })
        .catch(() => {});
    }

    Promise.all(
      resources.scopedContents.map(async (c) => {
        const key = c.coverImage || `offline-content-${c.id}`;
        const cached = await getOfflineCachedAsset(key);
        return cached ? c.id : null;
      })
    ).then((hits) => {
      setCachedIds(new Set(hits.filter((x): x is string => Boolean(x))));
    });

    getAllBinary3DAssetIdsLocal()
      .then((ids) => setCached3DAssetIds(new Set(ids)))
      .catch(() => undefined);
  }, [resources.scopedContents, resources.model3DAssets.length]);

  const allLinksCombined = useMemo(() => {
    if (!pubSections.externalLinks) return [];
    const customLinks = (pkg.externalLinks || []).map((l) => ({
      id: l.id,
      title: l.title,
      url: l.url,
      subtitle: l.category || 'Link Publicado',
    }));
    const fromContents = resources.linksFromContents.map((c) => ({
      id: `cnt-${c.id}`,
      title: c.title,
      url: c.url,
      subtitle: `${c.categoryName} · ${c.equipmentModel}`,
    }));
    return [...customLinks, ...fromContents];
  }, [pubSections.externalLinks, pkg.externalLinks, resources.linksFromContents]);

  const publishedComponents = useMemo(() => {
    if (!pubSections.components) return [];
    return Object.values(effectiveTrainingProject?.components || {});
  }, [pubSections.components, effectiveTrainingProject?.components]);

  const filteredDetectedComponents = useMemo(() => {
    if (!pubSections.components) return [];
    const allowedSet = Array.isArray(pkg.allowedComponentIds)
      ? new Set(pkg.allowedComponentIds)
      : null;
    if (!allowedSet) return detectedComponents;
    return detectedComponents.filter((c) => allowedSet.has(c.componentId));
  }, [pubSections.components, pkg.allowedComponentIds, detectedComponents]);

  const componentDiagramAttachments = useMemo(() => {
    if (!pubSections.diagrams) return [];
    const comps = Object.values(effectiveTrainingProject?.components || {});
    return comps.flatMap((comp) =>
      (comp.attachments || [])
        .filter((a) => a.kind === 'hydraulic_diagram' || a.kind === 'electrical_diagram')
        .map((att) => ({ ...att, componentName: comp.name }))
    );
  }, [pubSections.diagrams, effectiveTrainingProject]);

  const componentInspectionEntries = useMemo(() => {
    if (!pubSections.inspectionProcedures) return [];
    return publishedComponents
      .filter((c) => isRealText(c.inspectionProcedures))
      .map((c) => ({
        componentId: c.componentId,
        name: c.name,
        inspectionProcedures: c.inspectionProcedures!,
      }));
  }, [pubSections.inspectionProcedures, publishedComponents]);

  const galleryImages = useMemo(
    () => (pubSections.imageGallery ? linkedEquipment?.galleryImages || [] : []),
    [pubSections.imageGallery, linkedEquipment?.galleryImages]
  );

  const active3DAsset = useMemo(() => {
    if (!pubSections.model3d) return null;
    if (
      resolved3DState &&
      linkedEquipment &&
      resolved3DState.equipmentId === linkedEquipment.id &&
      resolved3DState.hasCustomOverride &&
      resolved3DState.effectiveHideOriginal &&
      effective3DAssets.length === 0
    ) {
      return null;
    }
    if (!selected3DAssetId && resolved3DState?.effectiveHideOriginal) {
      return null;
    }
    return (
      effective3DAssets.find((a) => a.id === selected3DAssetId) ||
      effective3DAssets[0] ||
      null
    );
  }, [pubSections.model3d, effective3DAssets, selected3DAssetId, resolved3DState, linkedEquipment]);

  const hasModel3D = pubSections.model3d && Boolean(linkedEquipment) && (effective3DAssets.length > 0 || Boolean(resolved3DState?.hasCustomOverride));

  const generalInfoText = useMemo(() => {
    if (!pubSections.generalInfo) return '';
    if (isRealText(linkedEquipment?.subsystems?.generalInfo)) {
      return linkedEquipment!.subsystems!.generalInfo!.trim();
    }
    if (isRealText(linkedEquipment?.description)) {
      return linkedEquipment!.description.trim();
    }
    if (isRealText(pkg.description)) {
      return pkg.description.trim();
    }
    return '';
  }, [
    pubSections.generalInfo,
    linkedEquipment?.subsystems?.generalInfo,
    linkedEquipment?.description,
    pkg.description,
  ]);

  const technicalSpecItems = useMemo(() => {
    if (!pubSections.technicalSpecs || !linkedEquipment) return [];
    const allowedFields = pkg.selectedEquipmentData?.specFields || [];
    const items: Array<{ key: string; label: string; value: string }> = [];
    if (
      allowedFields.includes('operatingWeight') &&
      isRealText(linkedEquipment.operatingWeight)
    ) {
      items.push({
        key: 'operatingWeight',
        label: 'Peso Operacional',
        value: linkedEquipment.operatingWeight,
      });
    }
    if (allowedFields.includes('enginePower') && isRealText(linkedEquipment.enginePower)) {
      items.push({
        key: 'enginePower',
        label: 'Potência do Motor',
        value: linkedEquipment.enginePower,
      });
    }
    if (
      allowedFields.includes('bucketOrPayload') &&
      isRealText(linkedEquipment.bucketOrPayload)
    ) {
      items.push({
        key: 'bucketOrPayload',
        label: 'Caçamba / Carga',
        value: linkedEquipment.bucketOrPayload,
      });
    }
    if (
      allowedFields.includes('hydraulicPressure') &&
      isRealText(linkedEquipment.hydraulicPressure)
    ) {
      items.push({
        key: 'hydraulicPressure',
        label: 'Pressão Hidráulica',
        value: linkedEquipment.hydraulicPressure,
      });
    }
    return items;
  }, [pubSections.technicalSpecs, linkedEquipment, pkg.selectedEquipmentData?.specFields]);

  const heroImage = useMemo(() => {
    if (!pubSections.mainImage) return '';
    const candidate = linkedEquipment?.image || pkg.bannerImageUrl || pkg.iconUrl || '';
    return isRealText(candidate) ? candidate : '';
  }, [pubSections.mainImage, linkedEquipment?.image, pkg.bannerImageUrl, pkg.iconUrl]);

  const linkedEquipmentFiles: UnifiedMediaViewerItem[] = useMemo(() => {
    const items: UnifiedMediaViewerItem[] = [];
    for (const comp of publishedComponents) {
      for (const att of comp.attachments || []) {
        items.push({
          id: `comp:${comp.componentId}:${att.id}`,
          title: att.title,
          kind:
            att.kind === 'pdf' || att.mimeType === 'application/pdf'
              ? 'pdf'
              : att.kind === 'image' || att.mimeType?.startsWith('image/')
              ? 'image'
              : att.kind === 'video_operation' || att.kind === 'video_maintenance'
              ? 'video'
              : att.url
              ? 'link'
              : 'document',
          url: att.url,
          dataUrl: att.dataUrl,
          mimeType: att.mimeType,
          description: att.description,
          componentId: comp.componentId,
          sourceLabel: `Componente: ${comp.name}`,
        });
      }
    }
    for (const c of resources.scopedContents) {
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
      if (pubSections.videos && c.videoUrl) {
        items.push({
          id: `cnt:${c.id}:video`,
          title: `${c.title} (Vídeo)`,
          kind: 'video',
          url: c.videoUrl,
          description: c.description,
          sourceLabel: c.categoryName,
        });
      }
      if (pubSections.externalLinks && c.url) {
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
    for (const link of allLinksCombined) {
      if (!items.some((i) => i.url === link.url)) {
        items.push({
          id: `link:${link.id}`,
          title: link.title,
          kind: 'link',
          url: link.url,
          sourceLabel: link.subtitle,
        });
      }
    }
    return items;
  }, [
    publishedComponents,
    resources.scopedContents,
    pubSections.videos,
    pubSections.externalLinks,
    allLinksCombined,
  ]);

  // Active populated keys among the 17 fields
  const populatedKeys = useMemo(() => {
    const map: Record<EquipmentPublicationFieldKey, boolean> = {
      mainImage: Boolean(heroImage),
      model3d: hasModel3D,
      generalInfo: Boolean(generalInfoText),
      technicalSpecs: technicalSpecItems.length > 0,
      engine: pubSections.engine && isRealText(linkedEquipment?.subsystems?.engine),
      hydraulicSystem:
        pubSections.hydraulicSystem && isRealText(linkedEquipment?.subsystems?.hydraulicSystem),
      electricalSystem:
        pubSections.electricalSystem && isRealText(linkedEquipment?.subsystems?.electricalSystem),
      coolingSystem:
        pubSections.coolingSystem && isRealText(linkedEquipment?.subsystems?.coolingSystem),
      undercarriage:
        pubSections.undercarriage && isRealText(linkedEquipment?.subsystems?.undercarriage),
      components: publishedComponents.length > 0,
      diagrams:
        pubSections.diagrams &&
        (resources.diagrams.length > 0 || componentDiagramAttachments.length > 0),
      manuals: pubSections.manuals && resources.manuals.length > 0,
      videos: pubSections.videos && resources.videos.length > 0,
      inspectionProcedures:
        pubSections.inspectionProcedures &&
        (isRealText(linkedEquipment?.subsystems?.inspectionProcedures) ||
          resources.inspections.length > 0 ||
          componentInspectionEntries.length > 0),
      trainingContents:
        pubSections.trainingContents &&
        (resources.trainings.length > 0 ||
          resources.guidedTrainings.length > 0 ||
          resources.faultSimulations.length > 0 ||
          resources.assessments.length > 0),
      externalLinks: allLinksCombined.length > 0,
      imageGallery: galleryImages.length > 0,
    };
    return map;
  }, [
    heroImage,
    hasModel3D,
    generalInfoText,
    technicalSpecItems.length,
    pubSections,
    linkedEquipment?.subsystems,
    publishedComponents.length,
    resources.diagrams.length,
    componentDiagramAttachments.length,
    resources.manuals.length,
    resources.videos.length,
    resources.inspections.length,
    componentInspectionEntries.length,
    resources.trainings.length,
    resources.guidedTrainings.length,
    resources.faultSimulations.length,
    resources.assessments.length,
    allLinksCombined.length,
    galleryImages.length,
  ]);

  const orderedVisibleSections = useMemo(
    () =>
      sectionOrder.filter(
        (key) => key !== 'mainImage' && pubSections[key] && populatedKeys[key]
      ),
    [sectionOrder, pubSections, populatedKeys]
  );

  const hasOfflineAssets = resources.scopedContents.length > 0 || resources.model3DAssets.length > 0;

  // Dynamic bottom nav tabs built ONLY from published + populated modules
  const bottomNavTabs = useMemo(() => {
    const tabs: Array<{
      id: ClientAppViewSection;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [{ id: 'home', label: 'Início', icon: Home }];

    const candidateByKey: Partial<
      Record<
        EquipmentPublicationFieldKey,
        { id: ClientAppViewSection; label: string; icon: React.ComponentType<{ className?: string }> }
      >
    > = {
      model3d: { id: 'model3d', label: '3D / RA', icon: Box },
      manuals: { id: 'manuals', label: 'Manuais', icon: BookOpen },
      diagrams: { id: 'diagrams', label: 'Diagramas', icon: GitBranch },
      components: { id: 'components', label: 'Peças', icon: Cog },
      videos: { id: 'videos', label: 'Vídeos', icon: Video },
      inspectionProcedures: { id: 'inspections', label: 'Inspeção', icon: ClipboardCheck },
      trainingContents: { id: 'trainings', label: 'Treinos', icon: Wrench },
      externalLinks: { id: 'links', label: 'Links', icon: Globe },
      imageGallery: { id: 'gallery', label: 'Galeria', icon: ImageIcon },
    };

    for (const key of sectionOrder) {
      if (!pubSections[key] || !populatedKeys[key]) continue;
      const candidate = candidateByKey[key];
      if (candidate && !tabs.some((t) => t.id === candidate.id) && tabs.length < 4) {
        tabs.push(candidate);
      }
    }

    if (hasOfflineAssets && tabs.length < 5) {
      tabs.push({ id: 'library', label: 'Offline', icon: Download });
    }
    return tabs;
  }, [sectionOrder, pubSections, populatedKeys, hasOfflineAssets]);

  const {
    voiceActive,
    voiceEngineState,
    voiceStatus,
    instructorSpeaking,
    instructorSubtitle,
    voiceHelpOpen,
    setVoiceHelpOpen,
    toggleVoice: handleToggleVoice,
    stopSpeakingNow,
    speakText,
    submitVoiceText,
  } = useVoiceTrainingAssistant({
    equipment: linkedEquipment,
    viewerRef,
    detectedComponents: filteredDetectedComponents,
    componentsMeta: pubSections.components ? effectiveTrainingProject?.components : {},
    selectedComponentId,
    guidedModules: pubSections.trainingContents ? resources.guidedTrainings : [],
    hasModel3D,
    canAccessComponents: pubSections.components,
    appScopeToken: getAppScopeToken(pkg.id),
    onSelectComponent: (cid, openInsp) => {
      if (!pubSections.components) return;
      if (openInsp) {
        openComponentInsideSidePanel(cid);
      } else {
        setSelectedComponentId(cid);
      }
    },
    onOpenComponentMedia: (cid, attId) => {
      if (!pubSections.components) return;
      if (hasModel3D) setActiveSection('model3d');
      openComponentInsideSidePanel(cid, {
        attachmentId: attId,
        autoPlayFirst: !attId,
      });
    },
    onOpen3D: () => {
      if (!hasModel3D) return;
      setMediaViewerItem(null);
      setActiveSection('model3d');
    },
    onBackTo3D: () => {
      setMediaViewerItem(null);
      setActiveContentObject(null);
      setInspectionOpen(false);
      setSideMediaItem(null);
      setArea2Cursor(null);
      if (hasModel3D) setActiveSection('model3d');
      else setActiveSection('home');
    },
    onShowComponents: () => {
      if (!pubSections.components) return;
      viewerRef.current?.setComponentsDrawerOpen(true);
    },
    onHideComponents: () => {
      viewerRef.current?.setComponentsDrawerOpen(false);
    },
    onShowInspectionPoints: () => {
      viewerRef.current?.showInspectionPoints();
    },
    onChangeExplode: (val) => setExplodeValue(val),
    onResetAll3D: () => {
      setXrayMode(false);
      setExplodeValue(0);
    },
    onOpenManual: () => {
      const target = linkedEquipmentFiles.find((f) => f.kind === 'pdf');
      if (target) setMediaViewerItem(target);
      else onNotify('Nenhum manual PDF disponível neste aplicativo.', 'info');
    },
    onOpenDocument: () => {
      const target = linkedEquipmentFiles.find(
        (f) => f.kind === 'pdf' || f.kind === 'document' || f.kind === 'image'
      );
      if (target) setMediaViewerItem(target);
      else onNotify('Nenhum documento disponível neste aplicativo.', 'info');
    },
    onOpenVideo: () => {
      if (selectedComponentId && pubSections.components) {
        const compMeta = effectiveTrainingProject?.components?.[selectedComponentId];
        const compAtt = (compMeta?.attachments || []).find(
          (a) =>
            a.kind === 'video_operation' ||
            a.kind === 'video_maintenance' ||
            (a.url ? isVideoLikeUrl(a.url) : false)
        );
        if (compAtt) {
          openComponentInsideSidePanel(selectedComponentId, { attachmentId: compAtt.id });
          return;
        }
      }
      const target = linkedEquipmentFiles.find((f) => f.kind === 'video');
      if (target) {
        if (target.componentId && pubSections.components && hasModel3D) {
          setActiveSection('model3d');
          setSelectedComponentId(target.componentId);
          setInspectionOpen(true);
          setSideMediaItem(target);
        } else {
          setMediaViewerItem(target);
        }
      } else {
        onNotify('Nenhum vídeo disponível neste aplicativo.', 'info');
      }
    },
    onOpenLink: () => {
      const target = linkedEquipmentFiles.find((f) => f.kind === 'link');
      if (target) setMediaViewerItem(target);
      else onNotify('Nenhum link externo disponível neste aplicativo.', 'info');
    },
    onOpenTrainingStep: (moduleId, stepIdx) => {
      setActiveStepIdx((prev) => ({ ...prev, [moduleId]: stepIdx }));
    },
    onNotify,
  });

  const selectedComponentInfo = useMemo(() => {
    if (selectedComponentId) {
      const found = filteredDetectedComponents.find((c) => c.componentId === selectedComponentId);
      if (found) return found;
      if (pubSections.components) {
        const meta = effectiveTrainingProject?.components?.[selectedComponentId];
        if (meta) {
          return {
            componentId: selectedComponentId,
            name: meta.name || selectedComponentId,
            defaultSpec: meta.functionDesc || '',
            worldCenter: [0, 0, 0] as [number, number, number],
          };
        }
      }
    }
    return filteredDetectedComponents[0] || null;
  }, [
    filteredDetectedComponents,
    selectedComponentId,
    pubSections.components,
    effectiveTrainingProject?.components,
  ]);

  const workspaceEquipment: EquipmentModel = useMemo(
    () =>
      linkedEquipment || {
        id: pkg.targetId || pkg.id,
        manufacturer: '',
        model: pkg.shortName || pkg.appName,
        category: '',
        model3DType: 'excavator',
        image: pkg.bannerImageUrl || pkg.iconUrl || '',
        operatingWeight: '',
        enginePower: '',
        bucketOrPayload: '',
        hydraulicPressure: '',
        description: pkg.description || '',
        updatedAt: pkg.updatedAt,
      },
    [linkedEquipment, pkg]
  );

  function openComponentInsideSidePanel(
    compId: string,
    options?: { attachmentId?: string; autoPlayFirst?: boolean; fallbackName?: string }
  ) {
    if (!pubSections.components) return;
    setSelectedComponentId(compId);
    setInspectionOpen(true);

    const meta = effectiveTrainingProject?.components?.[compId];
    const det = filteredDetectedComponents.find((c) => c.componentId === compId);
    const compName = meta?.name || det?.name || options?.fallbackName || compId;
    const atts = meta?.attachments || [];

    if (options?.attachmentId) {
      const chosen = atts.find((a) => a.id === options.attachmentId);
      if (chosen) {
        setSideMediaItem(
          resolveComponentAttachmentToMediaItem(chosen, compId, compName, resources.scopedContents)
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
          resolveComponentAttachmentToMediaItem(
            preferred,
            compId,
            compName,
            resources.scopedContents
          )
        );
        return;
      }
    }

    setSideMediaItem((prev) => (prev && prev.componentId === compId ? prev : null));
  }

  const handleSaveComponentMetadata = async (nextMeta: Component3DMetadata) => {
    if (!linkedEquipment || !isPreviewMode) return;
    const prevProj = linkedEquipment.trainingProject || {
      components: {},
      annotations: [],
      scenarios: [],
      guidedTrainings: [],
      faultSimulations: [],
      assessments: [],
      updatedAt: new Date().toISOString(),
    };
    const updatedEq: EquipmentModel = {
      ...linkedEquipment,
      updatedAt: new Date().toISOString(),
      trainingProject: {
        ...prevProj,
        components: {
          ...prevProj.components,
          [nextMeta.componentId]: nextMeta,
        },
        updatedAt: new Date().toISOString(),
      },
    };
    await onUpdateEquipment(updatedEq, `Dados do componente ${nextMeta.name} salvos no App`);
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        onNotify(`Aplicativo "${pkg.shortName}" instalado na tela inicial!`, 'success');
        return;
      }
    }
    setShowInstallModal(true);
  };

  const handleDownloadOfflinePackage = async () => {
    const targets = resources.scopedContents.filter((c) => offlineSelectedIds.includes(c.id));
    if (targets.length === 0 && resources.model3DAssets.length === 0) {
      onNotify('Selecione ao menos um item para salvar offline.', 'info');
      return;
    }
    setOfflineDownloading(true);
    let savedCount = 0;
    const newlyCached = new Set(cachedIds);

    for (const item of targets) {
      try {
        await cacheAssetOffline(
          `offline-content-${item.id}`,
          JSON.stringify({
            id: item.id,
            title: item.title,
            description: item.description,
            categoryName: item.categoryName,
            equipmentModel: item.equipmentModel,
            cachedAt: new Date().toISOString(),
          })
        );
        if (item.coverImage) {
          if (item.coverImage.startsWith('data:')) {
            await cacheAssetOffline(item.coverImage, item.coverImage);
          } else if (isOnline) {
            const d = await fetchUrlAsDataUrl(item.coverImage);
            if (d) await cacheAssetOffline(item.coverImage, d);
          }
        }
        newlyCached.add(item.id);
        savedCount++;
      } catch {
        // skip failing external asset while keeping remaining cache
      }
    }

    const newlyCached3D = new Set(cached3DAssetIds);
    for (const asset of resources.model3DAssets) {
      if (
        asset.sourceKind !== 'glb' &&
        asset.sourceKind !== 'gltf' &&
        asset.sourceKind !== 'stl' &&
        asset.sourceKind !== 'obj'
      ) {
        continue;
      }
      if (newlyCached3D.has(asset.id)) continue;
      try {
        const rawUrl = asset.fileServerUrl || asset.fileDataUrl;
        if (!rawUrl) continue;
        if (asset.fileServerUrl && !isOnline) continue;
        const url = asset.fileServerUrl ? buildAppAssetUrl(asset.fileServerUrl, pkg.id) : rawUrl;
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) continue;
        const blob = await res.blob();
        await saveBinary3DAssetLocal({
          id: asset.id,
          fileName: asset.fileName || `${asset.name}.glb`,
          mimeType: blob.type || 'model/gltf-binary',
          size: blob.size,
          blob,
          savedAt: new Date().toISOString(),
        });
        newlyCached3D.add(asset.id);
      } catch {
        // Keep partial package resilience when an individual 3D model fails to download
      }
    }
    setCached3DAssetIds(newlyCached3D);

    setCachedIds(newlyCached);
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      setStorageEstimate({ usage: est.usage || 0, quota: est.quota || 0 });
    }
    setOfflineDownloading(false);
    onNotify(
      `${savedCount} item(ns) armazenado(s) localmente para uso offline! Links externos continuam dependendo de internet.`,
      'success'
    );
  };

  const [refreshingOnlineSync, setRefreshingOnlineSync] = useState(false);

  const handleRefreshOnlineContentPreservingOffline = async () => {
    if (!isOnline) {
      onNotify('Você está offline. Os dados salvos localmente continuam disponíveis normalmente.', 'info');
      return;
    }
    setRefreshingOnlineSync(true);
    try {
      let updated = false;
      if (onRefreshOfflineBundle) {
        updated = await onRefreshOfflineBundle();
      }
      if (updated) {
        onNotify(
          'Conteúdo atualizado com a versão mais recente publicada. Seus arquivos e modelos 3D offline foram preservados.',
          'success'
        );
      } else {
        onNotify(
          'Não foi possível atualizar agora. Os arquivos já salvos offline permaneceram intactos.',
          'info'
        );
      }
    } finally {
      setRefreshingOnlineSync(false);
    }
  };

  const handleShareApp = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: pkg.appName,
          text: pkg.description || `Acesse o aplicativo técnico ${pkg.appName}`,
          url: pkg.shareUrl,
        });
        return;
      } catch {
        // ignore cancel
      }
    }
    try {
      await navigator.clipboard.writeText(pkg.shareUrl);
      onNotify('Link exclusivo do aplicativo copiado!', 'success');
    } catch {
      onNotify(pkg.shareUrl, 'info');
    }
  };

  const handleSubmitQuiz = async () => {
    setQuizSubmitted(true);
    if (!linkedEquipment) return;
    const questions = resources.assessments;
    if (questions.length === 0) return;

    const correctCount = questions.reduce(
      (acc, q) => (quizAnswers[q.id] === q.correctIndex ? acc + 1 : acc),
      0
    );

    if (isPreviewMode && linkedEquipment.trainingProject) {
      const prevProj = linkedEquipment.trainingProject;
      const updatedEq: EquipmentModel = {
        ...linkedEquipment,
        trainingProject: {
          ...prevProj,
          studentProgress: {
            completedStepIds: prevProj.studentProgress?.completedStepIds || [],
            completedTrainingIds: prevProj.studentProgress?.completedTrainingIds || [],
            solvedFaultIds: prevProj.studentProgress?.solvedFaultIds || [],
            answeredQuestionIds: questions.map((q) => q.id),
            correctAnswersCount: correctCount,
            lastActivityAt: new Date().toISOString(),
          },
        },
      };
      await onUpdateEquipment(updatedEq, `Avaliação respondida no App ${pkg.shortName}`);
    }
    onNotify(`Avaliação concluída: ${correctCount} de ${questions.length} acerto(s).`, 'success');
  };

  const openContentItem = (item: TrainingContent) => {
    if (item.attachments.length > 0 && !isPreviewMode) {
      const primary = item.attachments[0];
      setMediaViewerItem({
        id: `cnt:${item.id}:${primary.id}`,
        title: primary.name || item.title,
        kind:
          primary.kind === 'pdf'
            ? 'pdf'
            : primary.kind === 'image'
            ? 'image'
            : primary.kind === 'video'
            ? 'video'
            : 'document',
        dataUrl: primary.dataUrl,
        url: primary.externalUrl,
        mimeType: primary.mimeType,
        description: item.description,
        sourceLabel: item.categoryName,
      });
      return;
    }
    onOpenDetail(item);
  };

  const openUrlInsideApp = (
    id: string,
    title: string,
    rawUrl: string,
    sourceLabel: string,
    forceVideo = false
  ) => {
    if (!isOnline) {
      onNotify('Sem conexão. Links externos e vídeos online exigem acesso à internet.', 'info');
      return;
    }
    const check = validateSafeUrl(rawUrl);
    if (!check.valid || !check.normalized) {
      onNotify('URL inválida ou não autorizada.', 'error');
      return;
    }
    setMediaViewerItem({
      id,
      title,
      kind: forceVideo
        ? 'video'
        : /\.pdf(\?|#|$)/i.test(check.normalized)
        ? 'pdf'
        : 'link',
      url: check.normalized,
      sourceLabel,
    });
  };

  const renderSubsystemCard = (
    title: string,
    text: string,
    icon: React.ReactNode
  ) => (
    <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
          {icon}
        </div>
        <h2 className="font-display text-sm sm:text-base font-bold text-[#101B2D] dark:text-[#E9EDF2]">
          {title}
        </h2>
      </div>
      <p className="text-xs sm:text-sm text-slate-600 dark:text-[#C5D1E0] leading-relaxed whitespace-pre-line">
        {text}
      </p>
    </section>
  );

  const renderContentCard = (item: TrainingContent, isVideoSection = false) => (
    <div
      key={item.id}
      className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-col justify-between gap-3"
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-[#F28C28]">{item.categoryName}</span>
          {cachedIds.has(item.id) && (
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Offline
            </span>
          )}
        </div>
        <h3 className="font-display font-bold text-sm">{item.title}</h3>
        {isRealText(item.description) && (
          <p className="text-xs text-slate-500 dark:text-[#9FB0C7] line-clamp-2">
            {item.description}
          </p>
        )}
        {item.attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {item.attachments.map((att) => (
              <button
                key={att.id}
                type="button"
                onClick={() =>
                  setMediaViewerItem({
                    id: `att:${item.id}:${att.id}`,
                    title: att.name,
                    kind:
                      att.kind === 'pdf'
                        ? 'pdf'
                        : att.kind === 'image'
                        ? 'image'
                        : att.kind === 'video'
                        ? 'video'
                        : 'document',
                    dataUrl: att.dataUrl,
                    url: att.externalUrl,
                    mimeType: att.mimeType,
                    description: item.description,
                    sourceLabel: item.title,
                  })
                }
                className="min-h-[36px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#1B2738] hover:border-[#F28C28] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#F28C28]" />
                <span className="truncate max-w-[180px]">{att.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-[#202A36]">
        <button
          type="button"
          onClick={() => openContentItem(item)}
          className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
          Abrir Conteúdo
        </button>
        {((isVideoSection && item.videoUrl) || (pubSections.externalLinks && item.url)) && (
          <button
            type="button"
            onClick={() => {
              const targetUrl =
                isVideoSection && item.videoUrl ? item.videoUrl : item.url;
              openUrlInsideApp(
                `sec:${item.id}`,
                item.title,
                targetUrl,
                item.categoryName,
                isVideoSection
              );
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            {isVideoSection ? (
              <Play className="w-3.5 h-3.5" />
            ) : (
              <ExternalLink className="w-3.5 h-3.5" />
            )}
            Abrir
          </button>
        )}
      </div>
    </div>
  );

  const renderHomeOrderedBlock = (key: EquipmentPublicationFieldKey) => {
    switch (key) {
      case 'generalInfo':
        return renderSubsystemCard(
          'Informações Gerais',
          generalInfoText,
          <Info className="w-4 h-4" />
        );

      case 'technicalSpecs':
        return (
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7]">
              Especificações Técnicas
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {technicalSpecItems.map((spec) => (
                <div
                  key={spec.key}
                  className="bg-white dark:bg-[#131E2E] p-3.5 rounded-2xl border border-slate-200 dark:border-[#2A394E]"
                >
                  <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                    {spec.label}
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums mt-0.5 block">
                    {spec.value}
                  </span>
                </div>
              ))}
            </div>
          </section>
        );

      case 'engine':
        return renderSubsystemCard(
          'Motor',
          linkedEquipment!.subsystems!.engine!,
          <Cog className="w-4 h-4" />
        );

      case 'hydraulicSystem':
        return renderSubsystemCard(
          'Sistema Hidráulico',
          linkedEquipment!.subsystems!.hydraulicSystem!,
          <Droplets className="w-4 h-4" />
        );

      case 'electricalSystem':
        return renderSubsystemCard(
          'Sistema Elétrico',
          linkedEquipment!.subsystems!.electricalSystem!,
          <Zap className="w-4 h-4" />
        );

      case 'coolingSystem':
        return renderSubsystemCard(
          'Sistema de Arrefecimento',
          linkedEquipment!.subsystems!.coolingSystem!,
          <Thermometer className="w-4 h-4" />
        );

      case 'undercarriage':
        return renderSubsystemCard(
          'Material Rodante',
          linkedEquipment!.subsystems!.undercarriage!,
          <Truck className="w-4 h-4" />
        );

      case 'model3d':
        return (
          <section className="bg-[#101B2D] text-white rounded-2xl border border-white/10 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Box className="w-5 h-5 text-[#F28C28]" />
                <h2 className="font-display text-base font-bold">
                  Modelo 3D Interativo
                </h2>
              </div>
              <p className="text-xs text-slate-300 tabular-nums">
                {resources.model3DAssets.length} modelo(s) 3D publicado(s) com rotação 360°, raio-X e realidade aumentada.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('model3d')}
              className="min-h-[44px] px-4 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Box className="w-4 h-4" />
              Abrir Visualizador 3D
            </button>
          </section>
        );

      case 'components':
        return (
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold flex items-center gap-2">
                <Cog className="w-4 h-4 text-[#F28C28]" />
                Componentes Publicados ({publishedComponents.length})
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('components')}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#1B2738] text-xs font-semibold hover:text-[#F28C28] cursor-pointer"
              >
                Ver Todos
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {publishedComponents.slice(0, 4).map((comp) => (
                <div
                  key={comp.componentId}
                  className="p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold truncate">{comp.name}</span>
                    {isRealText(comp.technicalCode) && (
                      <span className="text-[10px] font-mono text-[#F28C28]">
                        {comp.technicalCode}
                      </span>
                    )}
                  </div>
                  {isRealText(comp.functionDesc) && (
                    <p className="text-[11px] text-slate-600 dark:text-[#9FB0C7] line-clamp-2">
                      {comp.functionDesc}
                    </p>
                  )}
                  {(comp.attachments?.length || 0) > 0 && (
                    <p className="text-[10px] font-mono text-slate-500">
                      {comp.attachments.length} anexo(s) técnico(s)
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        );

      case 'manuals':
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-[#F28C28]" />
                Manuais Técnicos ({resources.manuals.length})
              </h2>
              {resources.manuals.length > 2 && (
                <button
                  type="button"
                  onClick={() => setActiveSection('manuals')}
                  className="text-xs font-semibold text-[#F28C28] cursor-pointer"
                >
                  Ver todos
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {resources.manuals.map((item) => renderContentCard(item))}
            </div>
          </section>
        );

      case 'diagrams':
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-[#F28C28]" />
                Diagramas ({resources.diagrams.length + componentDiagramAttachments.length})
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('diagrams')}
                className="text-xs font-semibold text-[#F28C28] cursor-pointer"
              >
                Abrir seção
              </button>
            </div>
            {resources.diagrams.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resources.diagrams.map((item) => renderContentCard(item))}
              </div>
            )}
            {componentDiagramAttachments.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {componentDiagramAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{att.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] truncate">
                        Peça: {att.componentName}
                      </p>
                    </div>
                    {(att.url || att.dataUrl) && (
                      <button
                        type="button"
                        onClick={() =>
                          setMediaViewerItem({
                            id: att.id,
                            title: att.title,
                            kind:
                              att.kind === 'pdf'
                                ? 'pdf'
                                : att.dataUrl?.startsWith('data:image/')
                                ? 'image'
                                : 'link',
                            url: att.url,
                            dataUrl: att.dataUrl,
                            mimeType: att.mimeType,
                            description: att.description,
                            sourceLabel: `Peça: ${att.componentName}`,
                          })
                        }
                        className="min-h-[40px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Abrir
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'videos':
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5">
                <Video className="w-4 h-4 text-[#F28C28]" />
                Vídeos ({resources.videos.length})
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {resources.videos.map((item) => renderContentCard(item, true))}
            </div>
          </section>
        );

      case 'inspectionProcedures':
        return (
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#F28C28]" />
                Procedimentos de Inspeção
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('inspections')}
                className="text-xs font-semibold text-[#F28C28] cursor-pointer"
              >
                Abrir guia
              </button>
            </div>
            {isRealText(linkedEquipment?.subsystems?.inspectionProcedures) && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-[#C5D1E0] leading-relaxed whitespace-pre-line">
                {linkedEquipment!.subsystems!.inspectionProcedures}
              </p>
            )}
            {componentInspectionEntries.length > 0 && (
              <div className="space-y-2">
                {componentInspectionEntries.slice(0, 3).map((entry) => (
                  <div
                    key={entry.componentId}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]"
                  >
                    <p className="text-xs font-bold">{entry.name}</p>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-0.5 whitespace-pre-line">
                      {entry.inspectionProcedures}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {resources.inspections.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resources.inspections.map((item) => renderContentCard(item))}
              </div>
            )}
          </section>
        );

      case 'trainingContents':
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-[#F28C28]" />
                Conteúdos de Treinamento
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('trainings')}
                className="text-xs font-semibold text-[#F28C28] cursor-pointer"
              >
                Abrir seção
              </button>
            </div>
            {resources.trainings.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resources.trainings.map((item) => renderContentCard(item))}
              </div>
            )}
            {(resources.guidedTrainings.length > 0 ||
              resources.faultSimulations.length > 0 ||
              resources.assessments.length > 0) && (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600 dark:text-[#9FB0C7] tabular-nums">
                  {resources.guidedTrainings.length} roteiro(s) guiado(s) ·{' '}
                  {resources.faultSimulations.length} diagnóstico(s) ·{' '}
                  {resources.assessments.length} questão(ões)
                </p>
                <button
                  type="button"
                  onClick={() => setActiveSection('trainings')}
                  className="min-h-[42px] px-4 rounded-xl bg-[#101B2D] text-white text-xs font-bold cursor-pointer"
                >
                  Iniciar Treinamentos
                </button>
              </div>
            )}
          </section>
        );

      case 'externalLinks':
        return (
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#F28C28]" />
              Links Externos ({allLinksCombined.length})
            </h2>
            <div className="space-y-2">
              {allLinksCombined.map((link) => (
                <div
                  key={link.id}
                  className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{link.title}</p>
                    <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] truncate">
                      {link.subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openUrlInsideApp(link.id, link.title, link.url, link.subtitle)
                    }
                    className="min-h-[44px] px-4 rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                    Abrir
                  </button>
                </div>
              ))}
            </div>
          </section>
        );

      case 'imageGallery':
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-[#F28C28]" />
                Galeria de Imagens ({galleryImages.length})
              </h2>
              {galleryImages.length > 4 && (
                <button
                  type="button"
                  onClick={() => setActiveSection('gallery')}
                  className="text-xs font-semibold text-[#F28C28] cursor-pointer"
                >
                  Ver todas
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {galleryImages.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() =>
                    setMediaViewerItem({
                      id: `gal:${img.id}`,
                      title: img.title,
                      kind: 'image',
                      url: img.url,
                      sourceLabel: img.angle || pkg.appName,
                    })
                  }
                  className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] overflow-hidden text-left cursor-pointer"
                >
                  <img
                    src={buildAppAssetUrl(img.url, pkg.id)}
                    alt={img.title}
                    className="w-full h-32 object-cover bg-slate-900"
                  />
                  <div className="p-2.5">
                    <p className="text-xs font-bold truncate">{img.title}</p>
                    {img.angle && (
                      <p className="text-[10px] font-mono text-slate-500 truncate">
                        {img.angle}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-[#0B1320] text-[#101B2D] dark:text-[#E9EDF2] flex flex-col pb-20">
      {/* Compact Standalone Equipment App Top Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[#101B2D] text-white border-b border-white/10 px-3 sm:px-6 flex items-center justify-between gap-2">
        {activeSection !== 'home' || isPreviewMode || onBackToVisitorPortal ? (
          <button
            type="button"
            onClick={() => {
              if (activeSection !== 'home') {
                setActiveSection('home');
              } else if (isPreviewMode) {
                onExitApp();
              } else if (onBackToVisitorPortal) {
                onBackToVisitorPortal();
              }
            }}
            className="min-h-[44px] px-2.5 rounded-lg hover:bg-white/10 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[#F28C28]" />
            <span>
              {activeSection === 'home'
                ? isPreviewMode
                  ? 'Voltar ao Configurador'
                  : backButtonLabel || 'Painel Central'
                : 'Início'}
            </span>
          </button>
        ) : (
          <div className="min-h-[44px] px-1 inline-flex items-center gap-1.5 text-[11px] font-mono text-[#F28C28] shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span className="hidden sm:inline">{pkg.publicationCode || pkg.shortName}</span>
          </div>
        )}

        <div className="min-w-0 text-center flex-1">
          <span className="font-display font-bold text-sm truncate block">
            {pkg.shortName || pkg.appName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pkg.qrCodeImage && (
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              aria-label="QR Code do aplicativo"
              className="min-h-[44px] min-w-[44px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-[#F28C28]" />
            </button>
          )}
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="min-h-[44px] px-3 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Instalar App</span>
              <span className="sm:hidden">Instalar</span>
            </button>
          )}
        </div>
      </header>

      {/* Admin Preview Banner */}
      {isPreviewMode && (
        <div className="bg-amber-500 text-[#101B2D] px-4 py-2 text-xs font-bold flex items-center justify-between gap-2">
          <span>
            PRÉ-VISUALIZAÇÃO COMO CLIENTE · v{pkg.version} ({orderedVisibleSections.length} seção(ões) ativa(s))
          </span>
          <button
            type="button"
            onClick={onExitApp}
            className="underline cursor-pointer"
          >
            Voltar ao Configurador
          </button>
        </div>
      )}

      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
        {accessBlockedReason ? (
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center space-y-4 max-w-md mx-auto mt-8">
            <div className="w-14 h-14 rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="font-display text-lg font-bold">Acesso Indisponível</h1>
            <p className="text-sm text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
              {accessBlockedReason}
            </p>
            {isPreviewMode && (
              <button
                type="button"
                onClick={onExitApp}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#101B2D] text-white text-xs font-bold cursor-pointer"
              >
                Voltar ao Configurador
              </button>
            )}
          </div>
        ) : activeSection === 'home' ? (
          <>
            {/* Showcase Hero — Image shown strictly when mainImage is published AND registered */}
            <section
              className="rounded-3xl overflow-hidden text-white shadow-lg border border-white/10"
              style={{ backgroundColor: pkg.themeColor || '#101B2D' }}
            >
              <div className="p-4 sm:p-6 flex flex-col items-center text-center">
                {heroImage && (
                  <div className="w-full max-w-md rounded-2xl bg-white p-2 sm:p-3 shadow-inner overflow-hidden">
                    <img
                      src={buildAppAssetUrl(heroImage, pkg.id)}
                      alt={pkg.appName}
                      referrerPolicy="no-referrer"
                      className="w-full h-44 sm:h-52 object-cover rounded-xl"
                    />
                  </div>
                )}

                <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-3">
                  {pkg.appName}
                </h1>
                {isRealText(pkg.subtitle) && (
                  <p className="text-xs sm:text-sm text-slate-300 mt-1">{pkg.subtitle}</p>
                )}

                <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                  {pkg.publicationCode && (
                    <>
                      <span className="text-[#F28C28]">{pkg.publicationCode}</span>
                      <span>·</span>
                    </>
                  )}
                  <span>Versão v{pkg.publishedVersion || pkg.version}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    {isOnline ? (
                      <Wifi className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <WifiOff className="w-3 h-3 text-amber-400" />
                    )}
                    {isOnline ? 'Online' : 'Modo Offline'}
                  </span>
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    style={{ backgroundColor: pkg.accentColor || '#F28C28' }}
                    className="min-h-[44px] px-4 py-2 rounded-xl text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" />
                    {isInstalled ? 'App Instalado' : 'Instalar no Celular'}
                  </button>
                  <button
                    type="button"
                    onClick={handleShareApp}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    Compartilhar
                  </button>
                  {hasOfflineAssets && (
                    <button
                      type="button"
                      onClick={() => setActiveSection('library')}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#F28C28]" />
                      Baixar Offline
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Ordered Published Sections (strictly selected & populated) */}
            {orderedVisibleSections.length === 0 && !heroImage ? (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center space-y-2">
                <p className="text-sm font-bold">Nenhum conteúdo publicado nesta página.</p>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  O administrador ainda não selecionou seções ou arquivos preenchidos para este equipamento.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {orderedVisibleSections.map((key) => (
                  <React.Fragment key={key}>{renderHomeOrderedBlock(key)}</React.Fragment>
                ))}
              </div>
            )}
          </>
        ) : activeSection === 'model3d' && hasModel3D ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold flex items-center gap-2">
                  <Box className="w-5 h-5 text-[#F28C28]" />
                  Modelo 3D Interativo & Realidade Aumentada
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Rotacione 360°, separe peças na vista explodida ou ative a câmera RA.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = explodeValue > 0 ? 0 : 0.7;
                    setExplodeValue(next);
                    viewerRef.current?.setExplode(next);
                  }}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                >
                  {explodeValue > 0 ? 'Fechar Vista Explodida' : 'Exploded View'}
                </button>
                <button
                  type="button"
                  onClick={() => setXrayMode((v) => !v)}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    xrayMode
                      ? 'bg-[#F28C28] text-[#101B2D]'
                      : 'bg-slate-100 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2]'
                  }`}
                >
                  Raio-X
                </button>
                <button
                  type="button"
                  onClick={() => {
                    viewerRef.current?.resetAll();
                    setExplodeValue(0);
                    setXrayMode(false);
                  }}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar
                </button>
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
                    voiceEngineState === 'error'
                      ? 'bg-red-600 text-white border-red-400'
                      : instructorSpeaking || voiceEngineState === 'speaking'
                      ? 'bg-amber-400 text-[#101B2D] border-amber-300'
                      : voiceEngineState === 'processing'
                      ? 'bg-sky-500 text-white border-sky-400'
                      : voiceActive || voiceEngineState === 'listening'
                      ? 'bg-emerald-600 text-white border-emerald-400'
                      : 'bg-slate-100 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E]'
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
                    : 'Voz'}
                </button>
                {instructorSpeaking && (
                  <button
                    type="button"
                    onClick={() => stopSpeakingNow()}
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    Parar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setVoiceHelpOpen(true)}
                  aria-label="Comandos de voz disponíveis"
                  className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#F28C28]" />
                  Ajuda Voz
                </button>
                {linkedEquipment && (
                  <button
                    type="button"
                    onClick={() => setModelManagerOpen(true)}
                    className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Layers className="w-4 h-4" />
                    Gerenciador 3D
                  </button>
                )}
              </div>
            </div>

            {effective3DAssets.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {effective3DAssets.map((asset) => {
                  const offlineInfo = resolveAssetOfflineAvailability(asset, cached3DAssetIds);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => setSelected3DAssetId(asset.id)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                        active3DAsset?.id === asset.id
                          ? 'bg-[#101B2D] text-[#F28C28]'
                          : 'bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E]'
                      }`}
                    >
                      <span>{asset.name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          offlineInfo.availability === 'offline_ready'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : offlineInfo.availability === 'local_device'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {offlineInfo.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <Interactive3DWorkspace
              equipment={workspaceEquipment}
              selectedComponent={selectedComponentInfo}
              allComponents={filteredDetectedComponents}
              componentsMeta={pubSections.components ? effectiveTrainingProject?.components || {} : {}}
              panelOpen={Boolean(pubSections.components && inspectionOpen && linkedEquipment)}
              activeMediaItem={sideMediaItem}
              onSelectMediaItem={setSideMediaItem}
              onSelectComponent={(cid) =>
                openComponentInsideSidePanel(cid, { autoPlayFirst: true })
              }
              onSaveComponentMeta={handleSaveComponentMetadata}
              onClosePanel={() => {
                setInspectionOpen(false);
                setSideMediaItem(null);
                setArea2Cursor(null);
              }}
              libraryContents={resources.scopedContents}
              canEdit={effectiveWorkspaceMode === 'instructor' && isPreviewMode}
              appId={pkg.id}
              appScopeToken={getAppScopeToken(pkg.id)}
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
                  fallbackTitle="Erro no Visualizador 3D do App"
                  fallbackDescription="Ocorreu uma falha gráfica no módulo 3D deste dispositivo. Toque em Tentar Novamente."
                >
                  <Equipment3DViewer
                    viewerRef={viewerRef}
                    fillParent={splitOpen}
                    gestureWorkspaceRef={splitOpen ? splitWorkspaceRef : undefined}
                    onWorkspaceArea2Cursor={setArea2Cursor}
                    modelType={linkedEquipment?.model3DType || 'excavator'}
                    modelName={linkedEquipment?.model || pkg.shortName}
                    manufacturer={linkedEquipment?.manufacturer || ''}
                    activeAsset={active3DAsset}
                    emptyScene={!active3DAsset}
                    onOpenModelManager={linkedEquipment ? () => setModelManagerOpen(true) : undefined}
                    scene3DImages={linkedEquipment?.scene3DImages}
                    componentsMeta={pubSections.components ? effectiveTrainingProject?.components : {}}
                    annotations={pubSections.components ? effectiveTrainingProject?.annotations : []}
                    faultMarkers={
                      pubSections.trainingContents ? effectiveTrainingProject?.faultSimulations : []
                    }
                    selectedComponentId={selectedComponentId}
                    selectedAnnotationId={activeContentObject?.id || null}
                    xrayMode={xrayMode}
                    workspaceMode={effectiveWorkspaceMode}
                    deviceMode={deviceMode}
                    activeAppId={pkg.id}
                    offlineCachedIds={cached3DAssetIds}
                    onAssetCachedOffline={(assetId) => {
                      setCached3DAssetIds((prev) => {
                        const next = new Set(prev);
                        next.add(assetId);
                        return next;
                      });
                    }}
                    interactionSettings={
                      effectiveTrainingProject?.interactionSettings || DEFAULT_INTERACTION_SETTINGS
                    }
                    onComponentsDetected={setDetectedComponents}
                    onSelectComponent={(compId, meta) => {
                      openComponentInsideSidePanel(compId, {
                        autoPlayFirst: true,
                        fallbackName: meta?.name,
                      });
                    }}
                    onSelectAnnotation={(ann) => {
                      if (!pubSections.components) return;
                      if (ann.componentId) {
                        const firstAtt = ann.attachments?.[0];
                        if (firstAtt && (firstAtt.url || firstAtt.dataUrl)) {
                          openComponentInsideSidePanel(ann.componentId, {
                            fallbackName: ann.componentName || ann.name || ann.text,
                          });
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
                          openComponentInsideSidePanel(ann.componentId, {
                            autoPlayFirst: true,
                            fallbackName: ann.componentName || ann.name || ann.text,
                          });
                        }
                      } else {
                        setActiveContentObject(ann);
                      }
                    }}
                    onRequestCloseContentWindow={() => setActiveContentObject(null)}
                    onOpenInspectionForSelected={() => {
                      if (!pubSections.components) return;
                      if (selectedComponentId) {
                        openComponentInsideSidePanel(selectedComponentId, { autoPlayFirst: true });
                      } else {
                        setInspectionOpen(true);
                      }
                    }}
                    onToggleXrayExternal={() => setXrayMode((v) => !v)}
                    onExplodeChangeExternal={setExplodeValue}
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
                      if (item.componentId && pubSections.components) {
                        setSelectedComponentId(item.componentId);
                        setInspectionOpen(true);
                        setSideMediaItem(item);
                      } else {
                        setMediaViewerItem(item);
                      }
                    }}
                    onRequestComponentFiles={(compId) => {
                      openComponentInsideSidePanel(compId, { autoPlayFirst: true });
                    }}
                    onNotify={onNotify}
                  />
                </ErrorBoundary>
              )}
            </Interactive3DWorkspace>

            {pubSections.components && filteredDetectedComponents.length > 0 && (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-2.5">
                <p className="text-xs font-bold text-slate-600 dark:text-[#9FB0C7]">
                  Toque em uma peça publicada para focar no 3D e abrir conteúdos ao lado:
                </p>
                <div className="flex flex-wrap gap-2">
                  {filteredDetectedComponents.map((comp) => (
                    <button
                      key={comp.componentId}
                      type="button"
                      onClick={() => {
                        openComponentInsideSidePanel(comp.componentId, { autoPlayFirst: true });
                        viewerRef.current?.focusComponentById(comp.componentId);
                      }}
                      className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border ${
                        selectedComponentId === comp.componentId
                          ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                          : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E]'
                      }`}
                    >
                      {comp.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : activeSection === 'components' && pubSections.components ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Cog className="w-5 h-5 text-[#F28C28]" />
                Componentes do Equipamento ({publishedComponents.length})
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {publishedComponents.map((comp) => (
                <div
                  key={comp.componentId}
                  className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display font-bold text-sm">{comp.name}</h3>
                      {isRealText(comp.technicalCode) && (
                        <span className="text-[11px] font-mono text-[#F28C28]">
                          {comp.technicalCode}
                        </span>
                      )}
                    </div>
                    {hasModel3D && (
                      <button
                        type="button"
                        onClick={() => {
                          openComponentInsideSidePanel(comp.componentId, { autoPlayFirst: true });
                          setActiveSection('model3d');
                          setTimeout(() => {
                            viewerRef.current?.focusComponentById(comp.componentId);
                          }, 250);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Focar 3D
                      </button>
                    )}
                  </div>
                  {isRealText(comp.functionDesc) && (
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                      {comp.functionDesc}
                    </p>
                  )}
                  {isRealText(comp.characteristics) && (
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7] whitespace-pre-line">
                      {comp.characteristics}
                    </p>
                  )}
                  {pubSections.inspectionProcedures && isRealText(comp.inspectionProcedures) && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] text-xs">
                      <span className="font-bold block mb-0.5">Inspeção:</span>
                      {comp.inspectionProcedures}
                    </div>
                  )}
                  {(comp.attachments?.length || 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {comp.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() =>
                            setMediaViewerItem({
                              id: `comp:${comp.componentId}:${att.id}`,
                              title: att.title,
                              kind:
                                att.kind === 'pdf'
                                  ? 'pdf'
                                  : att.kind === 'image'
                                  ? 'image'
                                  : att.kind === 'video_operation' ||
                                    att.kind === 'video_maintenance'
                                  ? 'video'
                                  : 'link',
                              url: att.url,
                              dataUrl: att.dataUrl,
                              mimeType: att.mimeType,
                              description: att.description,
                              sourceLabel: `Componente: ${comp.name}`,
                            })
                          }
                          className="min-h-[38px] px-3 rounded-lg bg-[#F28C28]/15 text-[#101B2D] dark:text-[#F28C28] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          {att.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ) : activeSection === 'manuals' ||
          activeSection === 'diagrams' ||
          activeSection === 'videos' ||
          activeSection === 'inspections' ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold">
                {activeSection === 'manuals'
                  ? 'Manuais Técnicos'
                  : activeSection === 'diagrams'
                  ? 'Diagramas Hidráulicos e Elétricos'
                  : activeSection === 'inspections'
                  ? 'Procedimentos de Inspeção'
                  : 'Vídeos Técnicos'}
              </h2>
            </div>

            {activeSection === 'diagrams' && componentDiagramAttachments.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {componentDiagramAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="p-3.5 rounded-2xl border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{att.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] truncate">
                        Peça: {att.componentName}
                      </p>
                    </div>
                    {(att.url || att.dataUrl) && (
                      <button
                        type="button"
                        onClick={() =>
                          setMediaViewerItem({
                            id: att.id,
                            title: att.title,
                            kind:
                              att.kind === 'pdf'
                                ? 'pdf'
                                : att.dataUrl?.startsWith('data:image/')
                                ? 'image'
                                : 'link',
                            url: att.url,
                            dataUrl: att.dataUrl,
                            mimeType: att.mimeType,
                            description: att.description,
                            sourceLabel: `Peça: ${att.componentName}`,
                          })
                        }
                        className="min-h-[40px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                        Abrir
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {activeSection === 'inspections' &&
              isRealText(linkedEquipment?.subsystems?.inspectionProcedures) &&
              renderSubsystemCard(
                'Checklist Geral de Inspeção',
                linkedEquipment!.subsystems!.inspectionProcedures!,
                <ClipboardCheck className="w-4 h-4" />
              )}

            {activeSection === 'inspections' &&
              componentInspectionEntries.map((entry) =>
                renderSubsystemCard(
                  `Inspeção · ${entry.name}`,
                  entry.inspectionProcedures,
                  <Activity className="w-4 h-4" />
                )
              )}

            {(() => {
              const list =
                activeSection === 'manuals'
                  ? resources.manuals
                  : activeSection === 'diagrams'
                  ? resources.diagrams
                  : activeSection === 'inspections'
                  ? resources.inspections
                  : resources.videos;

              if (list.length === 0) return null;

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {list.map((item) => renderContentCard(item, activeSection === 'videos'))}
                </div>
              );
            })()}
          </section>
        ) : activeSection === 'trainings' && pubSections.trainingContents ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold">
                Treinamentos e Diagnóstico Técnico
              </h2>
            </div>

            {resources.guidedTrainings.length > 0 && (
              <div className="space-y-3">
                {resources.guidedTrainings.map((mod) => {
                  const idx = activeStepIdx[mod.id] || 0;
                  const step = mod.steps[idx];
                  return (
                    <div
                      key={mod.id}
                      className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display font-bold text-sm">{mod.title}</h3>
                          <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                            {mod.description}
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-[#F28C28]">
                          Passo {Math.min(idx + 1, mod.steps.length)}/{mod.steps.length}
                        </span>
                      </div>

                      {step && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-2">
                          <p className="text-xs font-bold">
                            {step.order}. {step.title}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
                            {step.instruction}
                          </p>
                          {pubSections.inspectionProcedures && isRealText(step.inspectionPoints) && (
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                              Pontos de inspeção: {step.inspectionPoints}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2 pt-2">
                            <button
                              type="button"
                              disabled={idx <= 0}
                              onClick={() =>
                                setActiveStepIdx((prev) => ({
                                  ...prev,
                                  [mod.id]: Math.max(0, idx - 1),
                                }))
                              }
                              className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold disabled:opacity-40 cursor-pointer"
                            >
                              Anterior
                            </button>
                            <button
                              type="button"
                              disabled={idx >= mod.steps.length - 1}
                              onClick={() =>
                                setActiveStepIdx((prev) => ({
                                  ...prev,
                                  [mod.id]: Math.min(mod.steps.length - 1, idx + 1),
                                }))
                              }
                              className="min-h-[40px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                            >
                              Próximo Passo
                            </button>
                            {hasModel3D && step.componentId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedComponentId(step.componentId!);
                                  setActiveSection('model3d');
                                }}
                                className="min-h-[40px] px-3 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
                              >
                                Ver no 3D
                              </button>
                            )}
                            {(step.narrationText || step.instruction) && (
                              <button
                                type="button"
                                onClick={() =>
                                  speakText(step.narrationText || step.instruction, {
                                    language: 'pt-BR',
                                    interrupt: true,
                                    force: true,
                                    rememberAsInstruction: true,
                                  })
                                }
                                className="min-h-[40px] px-3 rounded-lg bg-slate-200 dark:bg-[#202A36] text-[#101B2D] dark:text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Volume2 className="w-3.5 h-3.5 text-[#F28C28]" />
                                Ouvir
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {resources.faultSimulations.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resources.faultSimulations.map((fault) => (
                  <div
                    key={fault.id}
                    className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-500" />
                        {fault.title}
                      </span>
                      <span className="text-[11px] font-mono uppercase text-slate-500">
                        {fault.severity}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                      <strong>Sintoma:</strong> {fault.symptom}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                      <strong>Ação Corretiva:</strong> {fault.correctiveAction}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {resources.assessments.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display text-base font-bold flex items-center gap-2">
                  <Award className="w-5 h-5 text-[#F28C28]" />
                  Avaliação Técnica
                </h3>
                {resources.assessments.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-3"
                  >
                    <p className="text-sm font-bold">
                      {qIdx + 1}. {q.question}
                    </p>
                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => {
                        const chosen = quizAnswers[q.id] === oIdx;
                        const isRight = quizSubmitted && oIdx === q.correctIndex;
                        const isWrong = quizSubmitted && chosen && oIdx !== q.correctIndex;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            onClick={() => {
                              if (quizSubmitted) return;
                              setQuizAnswers((prev) => ({ ...prev, [q.id]: oIdx }));
                            }}
                            className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl border text-left text-xs font-medium cursor-pointer transition-colors ${
                              isRight
                                ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold'
                                : isWrong
                                ? 'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300'
                                : chosen
                                ? 'bg-[#101B2D] text-white border-[#101B2D]'
                                : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {quizSubmitted && q.explanation && (
                      <p className="text-xs text-slate-600 dark:text-[#9FB0C7] bg-slate-50 dark:bg-[#1B2738] p-2.5 rounded-lg">
                        <strong>Explicação:</strong> {q.explanation}
                      </p>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSubmitQuiz}
                    className="min-h-[44px] px-5 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold cursor-pointer"
                  >
                    Finalizar Avaliação
                  </button>
                  {quizSubmitted && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuizAnswers({});
                        setQuizSubmitted(false);
                      }}
                      className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold cursor-pointer"
                    >
                      Refazer
                    </button>
                  )}
                </div>
              </div>
            )}

            {resources.trainings.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resources.trainings.map((item) => renderContentCard(item))}
              </div>
            )}
          </section>
        ) : activeSection === 'links' && pubSections.externalLinks ? (
          <section className="space-y-3">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold">Links Externos Publicados</h2>
            </div>
            <div className="space-y-2.5">
              {allLinksCombined.map((link) => (
                <div
                  key={link.id}
                  className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display font-bold text-sm truncate">{link.title}</h3>
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7] truncate">
                      {link.subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openUrlInsideApp(link.id, link.title, link.url, link.subtitle)
                    }
                    className="min-h-[44px] px-4 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                    Abrir
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : activeSection === 'gallery' && pubSections.imageGallery ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-[#F28C28]" />
                Galeria de Imagens ({galleryImages.length})
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {galleryImages.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() =>
                    setMediaViewerItem({
                      id: `gal:${img.id}`,
                      title: img.title,
                      kind: 'image',
                      url: img.url,
                      sourceLabel: img.angle || pkg.appName,
                    })
                  }
                  className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] overflow-hidden text-left cursor-pointer"
                >
                  <img
                    src={buildAppAssetUrl(img.url, pkg.id)}
                    alt={img.title}
                    className="w-full h-48 object-cover bg-slate-900"
                  />
                  <div className="p-3">
                    <p className="text-sm font-bold truncate">{img.title}</p>
                    {img.angle && (
                      <p className="text-xs font-mono text-slate-500">{img.angle}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : hasOfflineAssets ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold flex items-center gap-2">
                    <HardDrive className="w-5 h-5 text-[#F28C28]" />
                    Pacote Offline do Equipamento
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                    Salve neste dispositivo os conteúdos e modelos 3D publicados para consulta em campo sem internet.
                  </p>
                </div>

                {storageEstimate && (
                  <div className="text-right font-mono text-xs tabular-nums text-slate-500 dark:text-[#9FB0C7]">
                    <span>Uso local: {formatBytes(storageEstimate.usage)}</span>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Apenas os materiais publicados neste aplicativo podem ser baixados offline.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadOfflinePackage}
                  disabled={offlineDownloading}
                  className="min-h-[44px] px-4 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {offlineDownloading
                    ? 'Baixando pacote offline...'
                    : `Salvar Offline (${offlineSelectedIds.length + resources.model3DAssets.length} item(ns))`}
                </button>

                {onRefreshOfflineBundle && (
                  <button
                    type="button"
                    onClick={handleRefreshOnlineContentPreservingOffline}
                    disabled={refreshingOnlineSync || !isOnline}
                    className="min-h-[44px] px-4 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white border border-slate-300 dark:border-[#2A394E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 text-[#F28C28] ${refreshingOnlineSync ? 'animate-spin' : ''}`} />
                    {refreshingOnlineSync ? 'Sincronizando...' : 'Atualizar Online (Preserva Offline)'}
                  </button>
                )}
              </div>
            </div>

            {resources.scopedContents.length > 0 && (
              <div className="space-y-2.5">
                {resources.scopedContents.map((item) => {
                  const checked = offlineSelectedIds.includes(item.id);
                  const isCached = cachedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-3.5 flex items-center justify-between gap-3"
                    >
                      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setOfflineSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, item.id]
                                : prev.filter((id) => id !== item.id)
                            );
                          }}
                          className="w-4 h-4 accent-[#F28C28] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{item.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] truncate">
                            {item.categoryName}
                          </p>
                        </div>
                      </label>

                      <div className="flex items-center gap-2 shrink-0">
                        {isCached && (
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Offline
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => openContentItem(item)}
                          className="min-h-[40px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                        >
                          Abrir
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-6 text-center space-y-3">
            <p className="text-sm font-semibold">Seção indisponível.</p>
            <button
              type="button"
              onClick={() => setActiveSection('home')}
              className="min-h-[44px] px-4 rounded-xl bg-[#101B2D] text-white text-xs font-bold cursor-pointer"
            >
              Voltar ao Início
            </button>
          </section>
        )}
      </main>

      {/* Dynamic Bottom Navigation Bar — shows ONLY active, populated modules */}
      {isUnlocked && bottomNavTabs.length > 1 && (
        <nav
          aria-label="Navegação do Aplicativo"
          style={{ gridTemplateColumns: `repeat(${bottomNavTabs.length}, minmax(0, 1fr))` }}
          className="fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#101B2D] border-t border-white/10 grid items-center px-1"
        >
          {bottomNavTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                style={active ? { color: pkg.accentColor || '#F28C28' } : undefined}
                className={`flex flex-col items-center justify-center min-h-[44px] text-[10px] font-medium cursor-pointer ${
                  active ? '' : 'text-slate-300'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="mt-0.5 truncate max-w-full">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Interactive 3D Object Content Modal */}
      {pubSections.components && (
        <InteractiveObjectContentModal
          annotation={activeContentObject}
          linkedContents={resources.scopedContents}
          onClose={() => setActiveContentObject(null)}
          onOpenLinkedContent={(content) => {
            setActiveContentObject(null);
            openContentItem(content);
          }}
          onOpenMediaItem={(item) => setMediaViewerItem(item)}
          onFocusComponent={(cid) => {
            setSelectedComponentId(cid);
            viewerRef.current?.focusComponentById(cid);
          }}
        />
      )}

      <InternalMediaViewerModal
        item={mediaViewerItem}
        appId={pkg.id}
        returnLabel="Voltar ao Aplicativo"
        onClose={() => setMediaViewerItem(null)}
      />

      {/* Install PWA Instructions Modal */}
      {showInstallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">
                Instalar {pkg.shortName} no Celular
              </h3>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1B2738] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-[#9FB0C7] space-y-2.5 leading-relaxed">
              {isIOS ? (
                <>
                  <p className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                    No iPhone / iPad (Safari):
                  </p>
                  <p>1. Toque no botão <strong>Compartilhar</strong> na barra inferior do Safari.</p>
                  <p>2. Selecione <strong>Adicionar à Tela de Início</strong>.</p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                    No Android ou Navegador Desktop (Chrome / Edge):
                  </p>
                  <p>1. Abra o menu <strong>⋮</strong> do navegador no canto superior direito.</p>
                  <p>2. Toque em <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowInstallModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      {/* Exclusive App QR Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm truncate">{pkg.appName}</h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1B2738] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {pkg.qrCodeImage && (
              <div className="p-3 bg-white rounded-xl inline-block border border-slate-200">
                <img
                  src={pkg.qrCodeImage}
                  alt={`QR Code de ${pkg.appName}`}
                  className="w-48 h-48 object-contain"
                />
              </div>
            )}
            <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] break-all">
              {pkg.shareUrl}
            </p>
            <button
              type="button"
              onClick={handleShareApp}
              className="w-full min-h-[44px] rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-[#F28C28]" />
              Compartilhar Link Exclusivo
            </button>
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

      {linkedEquipment && (
        <Model3DManagerModal
          isOpen={modelManagerOpen}
          equipment={linkedEquipment}
          appId={pkg.id}
          canSyncServer={false}
          onClose={() => setModelManagerOpen(false)}
          onStateChanged={(nextResolved) => {
            setResolved3DState(nextResolved);
            setSelected3DAssetId(nextResolved.effectiveActiveAssetId);
            getAllBinary3DAssetIdsLocal()
              .then((ids) => setCached3DAssetIds(new Set(ids)))
              .catch(() => undefined);
          }}
        />
      )}
    </div>
  );
};
