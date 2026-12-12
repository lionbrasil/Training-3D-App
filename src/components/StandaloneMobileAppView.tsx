import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Box,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GitBranch,
  Globe,
  HardDrive,
  Home,
  Layers,
  Lock,
  Play,
  QrCode,
  RotateCcw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Truck,
  Video,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import {
  Annotation3DItem,
  AppAccessLogEntry,
  AppModuleSectionId,
  Component3DMetadata,
  EquipmentModel,
  ScopedAppPackage,
  TechnicalCategory,
  TrainingContent,
  UnifiedMediaViewerItem,
  UserRole,
} from '../types/mining';
import {
  ALL_APP_SECTIONS,
  applyScopedManifestToDocument,
  autoDiscoverAppResources,
  recordAppAccessOnServer,
} from '../services/scopedAppService';
import { buildAppAssetUrl } from '../services/authService';
import { HERO_MINING_IMAGE } from '../constants/defaults';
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
import {
  ComponentInspectionDrawer,
  DetectedComponentInfo,
} from './ComponentInspectionDrawer';
import { InteractiveObjectContentModal } from './AnnotationObjectInspector';
import { ensureHitachiEx1200PrototypeProject } from '../constants/ex1200Prototype';
import { DEFAULT_INTERACTION_SETTINGS } from '../services/handTrackingService';
import { useOnlineStatus, usePWAInstall } from './PWAInstallControl';
import { InternalMediaViewerModal } from './InternalMediaViewerModal';
import {
  createVoiceRecognitionController,
  VoiceCommandMatch,
  VoiceRecognitionController,
} from '../services/voiceCommandService';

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
  onOpenDetail: (content: TrainingContent) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onAccessTracked?: (log: AppAccessLogEntry, nextCount?: number) => void;
}

const SECTION_CARDS: Array<{
  id: AppModuleSectionId;
  code: string;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
  accentBg: string;
}> = [
  {
    id: 'model3d',
    code: '01',
    label: 'Modelo 3D',
    shortDesc: 'Exploded View, peças & RA',
    icon: Box,
    accentBg: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  {
    id: 'manuals',
    code: '02',
    label: 'Manuais',
    shortDesc: 'Operação, serviço & PDF',
    icon: BookOpen,
    accentBg: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  {
    id: 'diagrams',
    code: '03',
    label: 'Diagramas',
    shortDesc: 'Hidráulica & elétrica',
    icon: GitBranch,
    accentBg: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  {
    id: 'trainings',
    code: '04',
    label: 'Manutenção',
    shortDesc: 'Treinamentos & falhas',
    icon: Wrench,
    accentBg: 'bg-orange-500/10 text-orange-700 dark:text-orange-300',
  },
  {
    id: 'videos',
    code: '05',
    label: 'Vídeos',
    shortDesc: 'Animações & procedimentos',
    icon: Video,
    accentBg: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  {
    id: 'links',
    code: '06',
    label: 'Links Externos',
    shortDesc: 'Drive, portais & docs',
    icon: Globe,
    accentBg: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  },
  {
    id: 'assessments',
    code: '07',
    label: 'Avaliações',
    shortDesc: 'Exercícios & pontuação',
    icon: ClipboardCheck,
    accentBg: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
  {
    id: 'library',
    code: '08',
    label: 'Biblioteca',
    shortDesc: 'Arquivos & pacote offline',
    icon: Layers,
    accentBg: 'bg-teal-500/10 text-teal-700 dark:text-teal-300',
  },
];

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
  onOpenDetail,
  onNotify,
  onAccessTracked,
}) => {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [activeSection, setActiveSection] = useState<'home' | AppModuleSectionId>('home');
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  // 3D Viewer State
  const viewerRef = useRef<Equipment3DViewerHandle | null>(null);
  const [selected3DAssetId, setSelected3DAssetId] = useState<string>('');
  const [detectedComponents, setDetectedComponents] = useState<DetectedComponentInfo[]>([]);
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [inspectionOpen, setInspectionOpen] = useState(false);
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
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const voiceControllerRef = useRef<VoiceRecognitionController | null>(null);

  const trackedRef = useRef(false);

  useEffect(() => {
    return () => {
      voiceControllerRef.current?.stop();
    };
  }, []);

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

  // Discover resources dynamically without duplicating files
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

  const linkedEquipment = resources.linkedEquipment;
  const effectiveTrainingProject = useMemo(
    () =>
      (linkedEquipment
        ? ensureHitachiEx1200PrototypeProject(linkedEquipment, resources.scopedContents) ||
          linkedEquipment.trainingProject
        : undefined),
    [linkedEquipment, resources.scopedContents]
  );

  useEffect(() => {
    if (resources.model3DAssets.length > 0) {
      const def =
        linkedEquipment?.active3DAssetId &&
        resources.model3DAssets.some((a) => a.id === linkedEquipment.active3DAssetId)
          ? linkedEquipment.active3DAssetId
          : resources.model3DAssets[0].id;
      setSelected3DAssetId(def);
    }
  }, [resources.model3DAssets, linkedEquipment?.active3DAssetId]);

  // Check expiration & role permission
  const isExpired = useMemo(() => {
    if (!pkg.expiresAt) return false;
    const t = Date.parse(pkg.expiresAt);
    return !Number.isNaN(t) && Date.now() > t;
  }, [pkg.expiresAt]);

  const roleAllowed = useMemo(() => {
    if (isPreviewMode || pkg.accessMode === 'public') return true;
    if (pkg.accessMode === 'authenticated') {
      return userRole !== 'visitor';
    }
    return (
      pkg.allowedRoles.includes(userRole) ||
      (userRole === 'user' && pkg.allowedRoles.includes('student')) ||
      (userRole === 'student' && pkg.allowedRoles.includes('user'))
    );
  }, [isPreviewMode, pkg.accessMode, pkg.allowedRoles, userRole]);

  const accessBlockedReason = useMemo(() => {
    if (!pkg.published && !isPreviewMode) {
      return 'Este aplicativo está temporariamente desativado ou foi revogado pelo administrador.';
    }
    if (isExpired && !isPreviewMode) {
      return 'O link exclusivo de acesso deste aplicativo expirou.';
    }
    if (!roleAllowed) {
      return 'Seu perfil atual não possui permissão para acessar este aplicativo privado.';
    }
    return null;
  }, [pkg.published, isPreviewMode, isExpired, roleAllowed]);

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
  }, [isUnlocked, isPreviewMode, pkg.id, pkg.appName, pkg.accessCount, userRole, actorName, onAccessTracked]);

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

  const enabledSections = useMemo(() => {
    const allowed = new Set(pkg.enabledSections?.length ? pkg.enabledSections : ALL_APP_SECTIONS);
    return SECTION_CARDS.filter((s) => allowed.has(s.id));
  }, [pkg.enabledSections]);

  const allLinksCombined = useMemo(() => {
    const customLinks = (pkg.externalLinks || []).map((l) => ({
      id: l.id,
      title: l.title,
      url: l.url,
      subtitle: l.category || 'Link Configurado no App',
    }));
    const fromContents = resources.linksFromContents.map((c) => ({
      id: `cnt-${c.id}`,
      title: c.title,
      url: c.url,
      subtitle: `${c.categoryName} · ${c.equipmentModel}`,
    }));
    return [...customLinks, ...fromContents];
  }, [pkg.externalLinks, resources.linksFromContents]);

  const componentDiagramAttachments = useMemo(() => {
    const comps = Object.values(linkedEquipment?.trainingProject?.components || {});
    return comps.flatMap((comp) =>
      (comp.attachments || [])
        .filter((a) => a.kind === 'hydraulic_diagram' || a.kind === 'electrical_diagram')
        .map((att) => ({ ...att, componentName: comp.name }))
    );
  }, [linkedEquipment]);

  const active3DAsset = useMemo(
    () =>
      resources.model3DAssets.find((a) => a.id === selected3DAssetId) ||
      resources.model3DAssets[0] ||
      null,
    [resources.model3DAssets, selected3DAssetId]
  );

  const linkedEquipmentFiles: UnifiedMediaViewerItem[] = useMemo(() => {
    const items: UnifiedMediaViewerItem[] = [];
    for (const comp of Object.values(effectiveTrainingProject?.components || {})) {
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
          kind: att.kind === 'pdf' ? 'pdf' : att.kind === 'image' ? 'image' : att.kind === 'video' ? 'video' : 'document',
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
  }, [effectiveTrainingProject?.components, resources.scopedContents, allLinksCombined]);

  const handleStandaloneVoiceCommand = (match: VoiceCommandMatch) => {
    setVoiceStatus(match.feedbackText);
    if (!match.matched) {
      onNotify(match.feedbackText, 'info');
      return;
    }
    switch (match.action) {
      case 'open_3d':
        setMediaViewerItem(null);
        setActiveSection('model3d');
        break;
      case 'rotate_left':
        setActiveSection('model3d');
        viewerRef.current?.rotateLeft();
        break;
      case 'rotate_right':
        setActiveSection('model3d');
        viewerRef.current?.rotateRight();
        break;
      case 'view_front':
        viewerRef.current?.applyPreset('front');
        break;
      case 'view_side':
        viewerRef.current?.applyPreset('right');
        break;
      case 'view_rear':
        viewerRef.current?.applyPreset('back');
        break;
      case 'view_top':
        viewerRef.current?.applyPreset('top');
        break;
      case 'zoom_in':
        viewerRef.current?.zoomIn();
        break;
      case 'zoom_out':
        viewerRef.current?.zoomOut();
        break;
      case 'center':
        viewerRef.current?.centerCamera();
        break;
      case 'reset':
        setXrayMode(false);
        setExplodeValue(0);
        viewerRef.current?.resetAll();
        break;
      case 'show_components':
        viewerRef.current?.setComponentsDrawerOpen(true);
        break;
      case 'hide_components':
        viewerRef.current?.setComponentsDrawerOpen(false);
        break;
      case 'highlight_engine':
        viewerRef.current?.highlightPartByKeywords(['motor', 'engine', 'diesel']);
        break;
      case 'highlight_hydraulic_pump':
        viewerRef.current?.highlightPartByKeywords(['bomba', 'pump', 'hidraul', 'hydraul']);
        break;
      case 'show_hydraulic_system':
        viewerRef.current?.highlightPartByKeywords(['hidraul', 'hydraul', 'cilindro', 'bomba']);
        break;
      case 'show_electrical_system':
        viewerRef.current?.highlightPartByKeywords(['eletr', 'electr', 'painel', 'sensor']);
        break;
      case 'explode':
        setExplodeValue(0.75);
        viewerRef.current?.setExplode(0.75);
        break;
      case 'reassemble':
        setExplodeValue(0);
        viewerRef.current?.setExplode(0);
        break;
      case 'show_inspection_points':
        viewerRef.current?.showInspectionPoints();
        break;
      case 'open_manual': {
        const target = linkedEquipmentFiles.find((f) => f.kind === 'pdf');
        if (target) setMediaViewerItem(target);
        else onNotify('Nenhum manual PDF disponível neste aplicativo.', 'info');
        break;
      }
      case 'open_document': {
        const target = linkedEquipmentFiles.find((f) => f.kind === 'pdf' || f.kind === 'document' || f.kind === 'image');
        if (target) setMediaViewerItem(target);
        else onNotify('Nenhum documento disponível neste aplicativo.', 'info');
        break;
      }
      case 'open_video': {
        const target = linkedEquipmentFiles.find((f) => f.kind === 'video');
        if (target) setMediaViewerItem(target);
        else onNotify('Nenhum vídeo disponível neste aplicativo.', 'info');
        break;
      }
      case 'open_link': {
        const target = linkedEquipmentFiles.find((f) => f.kind === 'link');
        if (target) setMediaViewerItem(target);
        else onNotify('Nenhum link externo disponível neste aplicativo.', 'info');
        break;
      }
      case 'back_to_3d':
        setMediaViewerItem(null);
        setActiveContentObject(null);
        setInspectionOpen(false);
        setActiveSection('model3d');
        break;
      case 'select_equipment':
        onNotify('Este aplicativo é exclusivo do equipamento selecionado.', 'info');
        break;
    }
  };

  const handleToggleVoice = () => {
    if (voiceActive) {
      voiceControllerRef.current?.stop();
      setVoiceActive(false);
      setVoiceStatus('Comando de voz desativado.');
      return;
    }
    const ctrl = createVoiceRecognitionController({
      speakFeedback: false,
      onCommand: (m) => handleStandaloneVoiceCommand(m),
      onInterim: (txt) => setVoiceStatus(`Ouvindo: "${txt}"`),
      onStateChange: (active, status) => {
        setVoiceActive(active);
        setVoiceStatus(status);
      },
      onError: (msg) => onNotify(msg, 'error'),
    });
    voiceControllerRef.current = ctrl;
    ctrl.start();
  };

  const selectedComponentInfo = useMemo(
    () => detectedComponents.find((c) => c.componentId === selectedComponentId) || null,
    [detectedComponents, selectedComponentId]
  );

  const handleSaveComponentMetadata = async (nextMeta: Component3DMetadata) => {
    if (!linkedEquipment) return;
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
    if (targets.length === 0) {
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

    const prevProj = linkedEquipment.trainingProject;
    if (prevProj) {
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

  const heroImage = pkg.bannerImageUrl || pkg.iconUrl || linkedEquipment?.image || HERO_MINING_IMAGE;

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-[#0B1320] text-[#101B2D] dark:text-[#E9EDF2] flex flex-col pb-20">
      {/* Compact Standalone App Top Bar */}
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
                  ? 'Voltar ao Editor'
                  : backButtonLabel || 'Apps Publicados'
                : 'Início do App'}
            </span>
          </button>
        ) : (
          <div className="min-h-[44px] px-1 inline-flex items-center gap-1.5 text-[11px] font-mono text-[#F28C28] shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span className="hidden sm:inline">{pkg.publicationCode || 'APP ISOLADO'}</span>
          </div>
        )}

        <div className="min-w-0 text-center flex-1">
          <span className="font-display font-bold text-sm truncate block">
            {pkg.shortName || pkg.appName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            aria-label="QR Code do aplicativo"
            className="min-h-[40px] min-w-[40px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-[#F28C28]" />
          </button>
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="min-h-[40px] px-3 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Instalar App</span>
              <span className="sm:hidden">Instalar</span>
            </button>
          )}
        </div>
      </header>

      {/* Preview Mode Banner */}
      {isPreviewMode && (
        <div className="bg-amber-500 text-[#101B2D] px-4 py-2 text-xs font-bold flex items-center justify-between gap-2">
          <span>MODO PRÉ-VISUALIZAÇÃO DO APP BUILDER · v{pkg.version}</span>
          <button
            type="button"
            onClick={onExitApp}
            className="underline cursor-pointer"
          >
            Voltar ao Editor
          </button>
        </div>
      )}

      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
        {/* Access Gate Check */}
        {accessBlockedReason ? (
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center space-y-4 max-w-md mx-auto mt-8">
            <div className="w-14 h-14 rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="font-display text-lg font-bold">Acesso Bloqueado</h1>
            <p className="text-sm text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
              {accessBlockedReason}
            </p>
            {isPreviewMode ? (
              <button
                type="button"
                onClick={onExitApp}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#101B2D] text-white text-xs font-bold cursor-pointer"
              >
                Voltar ao Editor
              </button>
            ) : (
              <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] pt-1">
                Código: {pkg.publicationCode || pkg.slug} · Solicite autorização ao administrador responsável.
              </p>
            )}
          </div>
        ) : activeSection === 'home' ? (
          <>
            {/* Dark Navy Machine Showcase Hero (Matched to Reference Architecture) */}
            <section
              className="rounded-3xl overflow-hidden text-white shadow-lg border border-white/10"
              style={{ backgroundColor: pkg.themeColor || '#101B2D' }}
            >
              <div className="p-4 sm:p-6 flex flex-col items-center text-center">
                <div className="w-full max-w-md rounded-2xl bg-white p-2 sm:p-3 shadow-inner overflow-hidden">
                  <img
                    src={heroImage}
                    alt={pkg.appName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const img = e.currentTarget as HTMLImageElement;
                      if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                    }}
                    className="w-full h-44 sm:h-52 object-cover rounded-xl"
                  />
                </div>

                <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-4">
                  {pkg.appName}
                </h1>
                <p className="text-xs sm:text-sm text-slate-300 mt-1">
                  {pkg.subtitle || 'Technical Training Application'}
                </p>

                {/* Quiet inline metadata (Zero-Pill Rule) */}
                <p className="text-[11px] font-mono text-slate-400 mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                  {pkg.publicationCode && (
                    <>
                      <span className="text-[#F28C28]">{pkg.publicationCode}</span>
                      <span>·</span>
                    </>
                  )}
                  <span>Versão v{pkg.version}</span>
                  <span>·</span>
                  <span>{resources.scopedContents.length} conteúdo(s)</span>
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

                {pkg.description && (
                  <p className="text-xs text-slate-300/90 max-w-xl mt-3 leading-relaxed">
                    {pkg.description}
                  </p>
                )}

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
                    Compartilhar App
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSection('library')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#F28C28]" />
                    Baixar Offline
                  </button>
                </div>
              </div>
            </section>

            {/* Equipment Technical Specs (if equipment app & specs selected) */}
            {linkedEquipment && pkg.selectedEquipmentData?.specFields?.length ? (
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {pkg.selectedEquipmentData.specFields.includes('operatingWeight') && (
                  <div className="bg-white dark:bg-[#131E2E] p-3.5 rounded-2xl border border-slate-200 dark:border-[#2A394E]">
                    <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                      Peso Operacional
                    </span>
                    <span className="font-mono text-sm font-bold mt-0.5 block">
                      {linkedEquipment.operatingWeight}
                    </span>
                  </div>
                )}
                {pkg.selectedEquipmentData.specFields.includes('enginePower') && (
                  <div className="bg-white dark:bg-[#131E2E] p-3.5 rounded-2xl border border-slate-200 dark:border-[#2A394E]">
                    <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                      Potência do Motor
                    </span>
                    <span className="font-mono text-sm font-bold mt-0.5 block">
                      {linkedEquipment.enginePower}
                    </span>
                  </div>
                )}
                {pkg.selectedEquipmentData.specFields.includes('bucketOrPayload') && (
                  <div className="bg-white dark:bg-[#131E2E] p-3.5 rounded-2xl border border-slate-200 dark:border-[#2A394E]">
                    <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                      Caçamba / Carga
                    </span>
                    <span className="font-mono text-sm font-bold mt-0.5 block">
                      {linkedEquipment.bucketOrPayload}
                    </span>
                  </div>
                )}
                {pkg.selectedEquipmentData.specFields.includes('hydraulicPressure') && (
                  <div className="bg-white dark:bg-[#131E2E] p-3.5 rounded-2xl border border-slate-200 dark:border-[#2A394E]">
                    <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] block">
                      Pressão Hidráulica
                    </span>
                    <span className="font-mono text-sm font-bold mt-0.5 block">
                      {linkedEquipment.hydraulicPressure}
                    </span>
                  </div>
                )}
              </section>
            ) : null}

            {/* Mobile App Icon Launcher Blocks (2-col on mobile, 4-col on desktop) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7]">
                  Módulos do Aplicativo
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-[#9FB0C7]">
                  Toque para abrir
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                {enabledSections.map((sec) => {
                  const Icon = sec.icon;
                  let countLabel = '';
                  if (sec.id === 'model3d') countLabel = `${resources.model3DAssets.length} modelo(s)`;
                  if (sec.id === 'manuals') countLabel = `${resources.manuals.length} manual(is)`;
                  if (sec.id === 'diagrams')
                    countLabel = `${resources.diagrams.length + componentDiagramAttachments.length} esquema(s)`;
                  if (sec.id === 'trainings')
                    countLabel = `${
                      resources.trainings.length + resources.guidedTrainings.length
                    } módulo(s)`;
                  if (sec.id === 'videos') countLabel = `${resources.videos.length} vídeo(s)`;
                  if (sec.id === 'links') countLabel = `${allLinksCombined.length} link(s)`;
                  if (sec.id === 'assessments')
                    countLabel = `${resources.assessments.length} questão(ões)`;
                  if (sec.id === 'library') countLabel = `${resources.scopedContents.length} arquivo(s)`;

                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setActiveSection(sec.id)}
                      className="group bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] p-4 sm:p-5 text-center flex flex-col items-center justify-center gap-2.5 min-h-[132px] transition-all cursor-pointer shadow-xs"
                    >
                      <div
                        className={`w-12 h-12 rounded-2xl ${sec.accentBg} flex items-center justify-center group-hover:scale-105 transition-transform`}
                      >
                        <Icon className="w-6 h-6" />
                      </div>
                      <div>
                        <span className="text-[10px] font-mono text-slate-400 dark:text-[#7C90AB] block">
                          {sec.code}
                        </span>
                        <span className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2] block">
                          {sec.label}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7] mt-0.5 block">
                          {countLabel || sec.shortDesc}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        ) : activeSection === 'model3d' ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold flex items-center gap-2">
                  <Box className="w-5 h-5 text-[#F28C28]" />
                  01 · Modelo 3D Interativo & Realidade Aumentada
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Rotacione 360°, separe componentes (Exploded View), toque nas peças para inspecionar ou ative a câmera RA dentro do visualizador.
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
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                >
                  {explodeValue > 0 ? 'Fechar Vista Explodida' : 'Exploded View'}
                </button>
                <button
                  type="button"
                  onClick={() => setXrayMode((v) => !v)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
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
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar
                </button>
              </div>
            </div>

            {resources.model3DAssets.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {resources.model3DAssets.map((asset) => {
                  const offlineInfo = resolveAssetOfflineAvailability(asset, cached3DAssetIds);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => setSelected3DAssetId(asset.id)}
                      className={`min-h-[48px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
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

            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-[#2A394E]">
              <ErrorBoundary
                compact
                fallbackTitle="Erro no Visualizador 3D do App"
                fallbackDescription="Ocorreu uma falha gráfica no módulo 3D deste dispositivo. Toque em Tentar Novamente."
              >
                <Equipment3DViewer
                  viewerRef={viewerRef}
                  modelType={linkedEquipment?.model3DType || 'excavator'}
                  modelName={linkedEquipment?.model || pkg.shortName}
                  manufacturer={linkedEquipment?.manufacturer || 'LION MINING'}
                  activeAsset={active3DAsset}
                  scene3DImages={linkedEquipment?.scene3DImages}
                  componentsMeta={effectiveTrainingProject?.components}
                  annotations={effectiveTrainingProject?.annotations}
                  faultMarkers={effectiveTrainingProject?.faultSimulations}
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
                  onSelectComponent={(compId) => {
                    setSelectedComponentId(compId);
                    setInspectionOpen(true);
                  }}
                  onSelectAnnotation={(ann) => setActiveContentObject(ann)}
                  onRequestCloseContentWindow={() => setActiveContentObject(null)}
                  onOpenInspectionForSelected={() => setInspectionOpen(true)}
                  onToggleXrayExternal={() => setXrayMode((v) => !v)}
                  onExplodeChangeExternal={setExplodeValue}
                  onToggleVoice={handleToggleVoice}
                  voiceActive={voiceActive}
                  voiceStatus={voiceStatus}
                  linkedEquipmentFiles={linkedEquipmentFiles}
                  onOpenMediaItem={(item) => setMediaViewerItem(item)}
                  onRequestComponentFiles={(compId) => {
                    setSelectedComponentId(compId);
                    const compMatch = linkedEquipmentFiles.find((f) => f.componentId === compId);
                    if (compMatch) {
                      setMediaViewerItem(compMatch);
                    } else {
                      setInspectionOpen(true);
                    }
                  }}
                  onNotify={onNotify}
                />
              </ErrorBoundary>
            </div>

            {detectedComponents.length > 0 && (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-2.5">
                <p className="text-xs font-bold text-slate-600 dark:text-[#9FB0C7]">
                  Toque em uma peça para focar no 3D e abrir ficha técnica:
                </p>
                <div className="flex flex-wrap gap-2">
                  {detectedComponents.map((comp) => (
                    <button
                      key={comp.componentId}
                      type="button"
                      onClick={() => {
                        setSelectedComponentId(comp.componentId);
                        viewerRef.current?.focusComponentById(comp.componentId);
                        setInspectionOpen(true);
                      }}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border ${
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
        ) : activeSection === 'manuals' || activeSection === 'diagrams' || activeSection === 'videos' ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold">
                {activeSection === 'manuals'
                  ? '02 · Manuais Técnicos e Documentos PDF'
                  : activeSection === 'diagrams'
                  ? '03 · Diagramas Hidráulicos, Elétricos e Esquemas'
                  : '05 · Vídeos Técnicos e Animações'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                Conteúdos vinculados automaticamente da Biblioteca Técnica para {pkg.appName}.
              </p>
            </div>

            {activeSection === 'diagrams' && componentDiagramAttachments.length > 0 && (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#F28C28]">
                  Diagramas Vinculados aos Componentes 3D
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {componentDiagramAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex items-center justify-between gap-2"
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
                              kind: att.kind === 'pdf' ? 'pdf' : att.dataUrl?.startsWith('data:image/') ? 'image' : 'link',
                              url: att.url,
                              dataUrl: att.dataUrl,
                              mimeType: att.mimeType,
                              description: att.description,
                              sourceLabel: `Peça: ${att.componentName}`,
                            })
                          }
                          className="min-h-[38px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                          Abrir
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(() => {
              const list =
                activeSection === 'manuals'
                  ? resources.manuals
                  : activeSection === 'diagrams'
                  ? resources.diagrams
                  : resources.videos;

              if (list.length === 0) {
                return (
                  <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Nenhum item nesta seção para os filtros atuais. Use "Biblioteca" para explorar todos os conteúdos do aplicativo.
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {list.map((item) => (
                    <div
                      key={item.id}
                      className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-[#F28C28]">
                            {item.categoryName}
                          </span>
                          {cachedIds.has(item.id) && (
                            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Offline
                            </span>
                          )}
                        </div>
                        <h3 className="font-display font-bold text-sm">{item.title}</h3>
                        <p className="text-xs text-slate-500 dark:text-[#9FB0C7] line-clamp-2">
                          {item.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-[#202A36]">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(item)}
                          className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
                          Abrir Ficha
                        </button>
                        {(item.url || item.videoUrl) && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetUrl =
                                activeSection === 'videos' && item.videoUrl ? item.videoUrl : item.url;
                              const check = validateSafeUrl(targetUrl);
                              if (!isOnline) {
                                onNotify(
                                  'Links externos e vídeos online exigem conexão com a internet.',
                                  'info'
                                );
                                return;
                              }
                              if (check.valid && check.normalized) {
                                setMediaViewerItem({
                                  id: `sec:${item.id}`,
                                  title: item.title,
                                  kind:
                                    activeSection === 'videos'
                                      ? 'video'
                                      : /\.pdf(\?|#|$)/i.test(check.normalized)
                                      ? 'pdf'
                                      : 'link',
                                  url: check.normalized,
                                  description: item.description,
                                  sourceLabel: item.categoryName,
                                });
                              }
                            }}
                            className="min-h-[40px] px-3 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {activeSection === 'videos' ? (
                              <Play className="w-3.5 h-3.5" />
                            ) : (
                              <ExternalLink className="w-3.5 h-3.5" />
                            )}
                            Abrir no App
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </section>
        ) : activeSection === 'trainings' ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold">
                04 · Treinamentos Guiados, Manutenção e Diagnóstico de Falhas
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                Roteiros passo a passo, inspeções e simulações de falhas do equipamento.
              </p>
            </div>

            {resources.guidedTrainings.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7]">
                  Treinamentos Guiados Passo a Passo
                </h3>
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
                          <h4 className="font-display font-bold text-sm">{mod.title}</h4>
                          <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                            {mod.description}
                          </p>
                        </div>
                        <span className="text-xs font-mono text-[#F28C28]">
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
                          {step.inspectionPoints && (
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                              Pontos de inspeção: {step.inspectionPoints}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2 pt-2">
                            <button
                              type="button"
                              disabled={idx <= 0}
                              onClick={() =>
                                setActiveStepIdx((prev) => ({ ...prev, [mod.id]: Math.max(0, idx - 1) }))
                              }
                              className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold disabled:opacity-40 cursor-pointer"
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
                              className="min-h-[38px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                            >
                              Próximo Passo
                            </button>
                            {step.componentId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedComponentId(step.componentId!);
                                  setActiveSection('model3d');
                                }}
                                className="min-h-[38px] px-3 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
                              >
                                Ver no 3D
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
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7]">
                  Diagnóstico de Falhas
                </h3>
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
              </div>
            )}

            {resources.trainings.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {resources.trainings.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenDetail(item)}
                    className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] p-4 text-left space-y-1.5 cursor-pointer"
                  >
                    <span className="text-[11px] font-mono text-[#F28C28] block">
                      {item.categoryName}
                    </span>
                    <h4 className="font-display font-bold text-sm">{item.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7] line-clamp-2">
                      {item.description}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        ) : activeSection === 'links' ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold">
                06 · Links Externos e Portais Técnicos
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                Google Drive, documentações do fabricante e plataformas externas. Links externos exigem conexão com a internet.
              </p>
            </div>

            {allLinksCombined.length === 0 ? (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center text-xs text-slate-500">
                Nenhum link externo cadastrado neste aplicativo.
              </div>
            ) : (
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
                      <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                        {link.url}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isOnline) {
                          onNotify('Sem conexão. Links externos exigem acesso à internet.', 'info');
                          return;
                        }
                        const check = validateSafeUrl(link.url);
                        if (check.valid && check.normalized) {
                          setMediaViewerItem({
                            id: link.id,
                            title: link.title,
                            kind: /\.pdf(\?|#|$)/i.test(check.normalized) ? 'pdf' : 'link',
                            url: check.normalized,
                            sourceLabel: link.subtitle,
                          });
                        } else {
                          onNotify('URL inválida ou não autorizada.', 'error');
                        }
                      }}
                      className="min-h-[42px] px-4 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                      Abrir no App
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : activeSection === 'assessments' ? (
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Award className="w-5 h-5 text-[#F28C28]" />
                07 · Avaliações e Exercícios de Conhecimento
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                Responda às questões técnicas vinculadas ao equipamento para registrar sua pontuação.
              </p>
            </div>

            {resources.assessments.length === 0 ? (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center space-y-2">
                <p className="text-sm font-semibold">Nenhuma avaliação cadastrada para este equipamento ainda.</p>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  O instrutor pode adicionar questões no Estúdio 3D do equipamento na plataforma principal.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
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
                    className="min-h-[46px] px-5 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold cursor-pointer"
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
                      className="min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold cursor-pointer"
                    >
                      Refazer Questões
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        ) : (
          /* library + Offline Download Manager */
          <section className="space-y-4">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold flex items-center gap-2">
                    <HardDrive className="w-5 h-5 text-[#F28C28]" />
                    08 · Biblioteca & Conteúdo Offline
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                    Selecione os materiais que deseja armazenar neste dispositivo para consulta sem internet em frente de lavra.
                  </p>
                </div>

                {storageEstimate && (
                  <div className="text-right font-mono text-xs text-slate-500 dark:text-[#9FB0C7]">
                    <span>Uso local: {formatBytes(storageEstimate.usage)}</span>
                    {storageEstimate.quota > 0 && (
                      <span className="block text-[11px]">
                        Cota: {formatBytes(storageEstimate.quota)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Fichas técnicas, imagens e modelos 3D salvos localmente funcionam offline. Links externos (ex.: Google Drive, YouTube ou portais web) requerem acesso à internet.
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setOfflineSelectedIds(
                      offlineSelectedIds.length === resources.scopedContents.length
                        ? []
                        : resources.scopedContents.map((c) => c.id)
                    )
                  }
                  className="text-xs font-semibold text-[#F28C28] hover:underline cursor-pointer"
                >
                  {offlineSelectedIds.length === resources.scopedContents.length
                    ? 'Desmarcar todos'
                    : 'Selecionar todos os arquivos'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadOfflinePackage}
                  disabled={offlineDownloading || resources.scopedContents.length === 0}
                  className="min-h-[44px] px-4 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {offlineDownloading
                    ? 'Baixando pacote offline...'
                    : `Baixar Conteúdo para Uso Offline (${offlineSelectedIds.length})`}
                </button>
              </div>
            </div>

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
                          {item.categoryName} · {item.equipmentModel}
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center gap-2 shrink-0">
                      {isCached && (
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Salvo offline
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenDetail(item)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                      >
                        Abrir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Mobile App Bottom Tab Navigation (<= 15% cap, 64px) */}
      <nav
        aria-label="Navegação do Aplicativo"
        className="fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#101B2D] border-t border-white/10 grid grid-cols-5 items-center px-1"
      >
        {[
          { id: 'home', label: 'Início', icon: Home },
          { id: 'model3d', label: '3D / RA', icon: Box },
          { id: 'manuals', label: 'Manuais', icon: BookOpen },
          { id: 'trainings', label: 'Treinos', icon: Wrench },
          { id: 'library', label: 'Offline', icon: Download },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id as 'home' | AppModuleSectionId)}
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

      {/* Component 3D Technical Inspection Drawer */}
      {inspectionOpen && selectedComponentInfo && (
        <ComponentInspectionDrawer
          component={selectedComponentInfo}
          metadata={effectiveTrainingProject?.components?.[selectedComponentInfo.componentId]}
          workspaceMode={effectiveWorkspaceMode}
          libraryContents={resources.scopedContents}
          onClose={() => setInspectionOpen(false)}
          onOpenMediaItem={(item) => setMediaViewerItem(item)}
          onSaveMetadata={handleSaveComponentMetadata}
          onNotify={onNotify}
        />
      )}

      {/* Interactive 3D Object Content Modal inside Generated Standalone Mobile App */}
      <InteractiveObjectContentModal
        annotation={activeContentObject}
        linkedContents={resources.scopedContents}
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

      <InternalMediaViewerModal
        item={mediaViewerItem}
        appId={pkg.id}
        returnLabel="Voltar ao Visualizador 3D"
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
                  <p>3. O ícone "{pkg.shortName}" aparecerá na tela inicial abrindo diretamente este aplicativo.</p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                    No Android ou Navegador Desktop (Chrome / Edge):
                  </p>
                  <p>1. Abra o menu <strong>⋮</strong> do navegador no canto superior direito.</p>
                  <p>2. Toque em <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</p>
                  <p>3. Confirme a instalação para abrir o {pkg.appName} em modo aplicativo independente.</p>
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
    </div>
  );
};
