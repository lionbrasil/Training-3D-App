import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Cog,
  Download,
  Droplets,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Gauge,
  Home,
  Laptop,
  Layers,
  Lock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Star,
  Truck,
  Video,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  AppAccessLogEntry,
  AppCustomization,
  AuditLogEntry,
  DeviceDisplayMode,
  EquipmentModel,
  IsolatedAppBundle,
  LibraryCounts,
  LibraryDataOrigin,
  LibraryGitHubState,
  LibraryLifecycleStatus,
  ScopedAppPackage,
  ScopedAppType,
  SyncQueueItem,
  TechnicalCategory,
  ThemePreference,
  TrainingContent,
  ScopedEquipmentDataSelection,
  UserSession,
} from './types/mining';
import {
  addAuditLogLocal,
  cacheAssetOffline,
  deleteCategoryLocal,
  deleteContentLocal,
  deleteEquipmentLocal,
  enqueueSyncOperation,
  fetchUrlAsDataUrl,
  initializeDatabase,
  replaceSyncedDataLocal,
  resetIndexedDbConnection,
  saveCategoryLocal,
  saveContentLocal,
  saveEquipmentLocal,
  saveLibraryCacheMeta,
} from './db/indexedDb';
import { HERO_MINING_IMAGE } from './constants/defaults';
import { fetchCentralLibrary, runLibrarySync } from './services/syncService';
import { buildAuthorizedQrPayload, generateQrCodeDataUrl } from './services/qrService';
import { PdfExportScope } from './services/pdfService';
import { DriveFileItem } from './services/driveService';
import {
  applyScopedManifestToDocument,
  countSelectedEquipmentDataItems,
  decodeScopedEquipmentData,
  deleteAppFromServer,
  fetchAppsFromServer,
  fetchIsolatedAppBundle,
  IsolatedAppBundleResponse,
  loadAppAccessLogsLocal,
  loadScopedAppsLocal,
  markEx1200PrototypeDismissed,
  mutateAppPublicationStatus,
  normalizeScopedApp,
  persistAppToServer,
  saveAppAccessLogsLocal,
  saveScopedAppsLocal,
} from './services/scopedAppService';
import {
  AuthBootstrapStatus,
  authenticateWithFirebaseIdToken,
  fetchAuthStatus,
  logoutServerSession,
  restoreCurrentSession,
} from './services/authService';
import {
  firebaseAuth,
  getRedirectAuthResultForPlatform,
  signInWithGoogleForPlatform,
  signOutFirebaseClient,
  syncScopedAppPublicationToFirestore,
  testFirestoreConnection,
} from './services/firebaseClient';
import {
  canAccessCentralPlatform,
  canAccessContent,
  canInstructorAccessEquipment,
  getRolePermissions,
  openExternalLinkSafely,
  validateSafeUrl,
} from './utils/security';
import { LionLogo } from './components/LionLogo';
import { CentralAuthGate } from './components/CentralAuthGate';
import { PWAInstallButton, useOnlineStatus, usePWAInstall } from './components/PWAInstallControl';
import { ContentCard } from './components/ContentCard';
import { ContentFormModal } from './components/ContentFormModal';
import { ContentDetailModal } from './components/ContentDetailModal';
import { QrScannerModal } from './components/QrScannerModal';
import { PdfExportModal } from './components/PdfExportModal';
import { DriveIntegrationModal } from './components/DriveIntegrationModal';
import { ImageStudioModal } from './components/ImageStudioModal';
import { EquipmentDetailView } from './components/EquipmentDetailView';
import { EquipmentFormModal } from './components/EquipmentFormModal';
import { SystemAdminPanel } from './components/SystemAdminPanel';
import { ScopedAppGeneratorModal } from './components/ScopedAppGeneratorModal';
import { AppBuilderHubView } from './components/AppBuilderHubView';
import { StandaloneMobileAppView } from './components/StandaloneMobileAppView';
import { Scene3DViewer } from './components/Scene3DViewer';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  LIBRARY_STATUS_LABELS,
  TechnicalLibraryStatusPanel,
} from './components/TechnicalLibraryStatusPanel';

type NavTab = 'dashboard' | 'library' | 'equipment' | 'app_builder' | 'tools' | 'system';

interface ToastMessage {
  id: string;
  text: string;
  type: 'success' | 'error' | 'info';
}

const DEFAULT_APP_CUSTOMIZATION: AppCustomization = {
  appName: 'LION MINING TRAINING',
  tagline: 'CONNECTING KNOWLEDGE, MACHINES AND PEOPLE',
  heroTitle: 'Treinamento Técnico para Equipamentos Pesados de Mineração',
  heroSubtitle:
    'Consulte circuitos hidráulicos, manuais técnicos, modelos 3D interativos e QR Codes de campo com disponibilidade completa online e offline.',
  heroImage: HERO_MINING_IMAGE,
  logoImage: '',
  accentColor: '#F28C28',
};

function getCategoryIcon(iconKey: string) {
  switch (iconKey) {
    case 'truck':
      return Truck;
    case 'wrench':
      return Wrench;
    case 'gauge':
      return Gauge;
    case 'droplets':
      return Droplets;
    case 'zap':
      return Zap;
    case 'flame':
      return Flame;
    case 'cog':
      return Cog;
    case 'activity':
      return Activity;
    case 'clipboard':
      return ClipboardCheck;
    case 'shield':
      return Shield;
    case 'book':
      return BookOpen;
    case 'video':
      return Video;
    default:
      return Layers;
  }
}

const ANONYMOUS_SESSION: UserSession = {
  id: 'anon',
  name: 'Visitante',
  email: '',
  role: 'visitor',
  isGoogleConnected: false,
  authenticated: false,
};

function getRouteSlugFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const pathMatch = window.location.pathname.match(/^\/(?:equipment|apps)\/([^/?#]+)/i);
  if (pathMatch?.[1]) {
    return decodeURIComponent(pathMatch[1]).trim().toLowerCase();
  }
  const params = new URLSearchParams(window.location.search);
  return (params.get('slug') || params.get('appSlug') || '').trim().toLowerCase();
}

export default function App() {
  const isOnline = useOnlineStatus();
  const { isInstallable, isIOS, install: installPwaPrompt } = usePWAInstall();

  const [directIsolatedSlug, setDirectIsolatedSlug] = useState<string>(() =>
    getRouteSlugFromLocation()
  );
  const [isolatedState, setIsolatedState] = useState<{
    status: 'loading' | 'ready' | 'auth_required' | 'blocked';
    bundle?: IsolatedAppBundle;
    code?: IsolatedAppBundleResponse['code'];
    appName?: string;
    publicationCode?: string;
    error?: string;
  }>({ status: 'loading' });
  const [isolatedAuthError, setIsolatedAuthError] = useState<string | null>(null);
  const [isolatedAuthLoading, setIsolatedAuthLoading] = useState(false);
  const [sessionHydrated, setSessionHydrated] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [loadingDb, setLoadingDb] = useState(true);
  const [libraryStatus, setLibraryStatus] = useState<LibraryLifecycleStatus>('initializing');
  const [libraryOrigin, setLibraryOrigin] = useState<LibraryDataOrigin>('Cache Offline IndexedDB');
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryGitHubState, setLibraryGitHubState] = useState<LibraryGitHubState | null>(null);
  const [isRefreshingLibrary, setIsRefreshingLibrary] = useState(false);
  const [libraryReloadNonce, setLibraryReloadNonce] = useState(0);
  const [authStatus, setAuthStatus] = useState<AuthBootstrapStatus | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [contents, setContents] = useState<TrainingContent[]>([]);
  const [equipmentList, setEquipmentList] = useState<EquipmentModel[]>([]);
  const [categories, setCategories] = useState<TechnicalCategory[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const [session, setSession] = useState<UserSession>(ANONYMOUS_SESSION);

  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('lion_mining_theme');
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'light';
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
  );

  const [deviceMode, setDeviceMode] = useState<DeviceDisplayMode>(() => {
    const saved = localStorage.getItem('lion_mining_device_mode');
    return saved === 'auto' || saved === 'mobile' || saved === 'desktop' ? saved : 'auto';
  });
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [activeMobile3DSources, setActiveMobile3DSources] = useState<string[]>([]);

  const [appConfig, setAppConfig] = useState<AppCustomization>(() => {
    try {
      const raw = localStorage.getItem('lion_mining_customization');
      if (!raw) return DEFAULT_APP_CUSTOMIZATION;
      return { ...DEFAULT_APP_CUSTOMIZATION, ...(JSON.parse(raw) as Partial<AppCustomization>) };
    } catch {
      return DEFAULT_APP_CUSTOMIZATION;
    }
  });

  const resolvedTheme: 'light' | 'dark' =
    themePreference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : themePreference;

  const isMobileLayout =
    deviceMode === 'mobile' || (deviceMode === 'auto' && isNarrowViewport);

  useEffect(() => {
    const onMobile3DEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ sourceId?: string; active?: boolean }>).detail;
      const sourceId = detail?.sourceId || 'default';
      setActiveMobile3DSources((prev) => {
        if (detail?.active) {
          return prev.includes(sourceId) ? prev : [...prev, sourceId];
        }
        return prev.filter((id) => id !== sourceId);
      });
    };
    window.addEventListener('lion:mobile-3d-active', onMobile3DEvent as EventListener);
    return () => {
      window.removeEventListener('lion:mobile-3d-active', onMobile3DEvent as EventListener);
    };
  }, []);

  const hideMobileGlobalNav = isMobileLayout && activeMobile3DSources.length > 0;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onResize = () => setIsNarrowViewport(window.innerWidth < 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const isDark = resolvedTheme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0B1320' : '#101B2D');
    }
  }, [resolvedTheme]);

  useEffect(() => {
    document.title = appConfig.appName || 'LION MINING TRAINING';
  }, [appConfig.appName]);

  const perms = useMemo(
    () => getRolePermissions(session.role, session.instructorPermissions),
    [session.role, session.instructorPermissions]
  );

  // Filters & Selections
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedManufacturerFilter, setSelectedManufacturerFilter] = useState<string>('all');
  const [onlyOfflineFilter, setOnlyOfflineFilter] = useState(false);
  const [onlyFavoritesFilter, setOnlyFavoritesFilter] = useState(false);
  const [onlyDocumentsFilter, setOnlyDocumentsFilter] = useState(false);

  const [selectedEquipment, setSelectedEquipment] = useState<EquipmentModel | null>(null);
  const [detailContent, setDetailContent] = useState<TrainingContent | null>(null);
  const [editingContent, setEditingContent] = useState<TrainingContent | null>(null);
  const [editingEquipment, setEditingEquipment] = useState<EquipmentModel | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [equipmentFormOpen, setEquipmentFormOpen] = useState(false);

  // Modals
  const [qrModalState, setQrModalState] = useState<{ open: boolean; content?: TrainingContent | null }>({
    open: false,
  });
  const [pdfModalState, setPdfModalState] = useState<{
    open: boolean;
    scope?: PdfExportScope;
    contentId?: string;
    equipmentModel?: string;
    categoryId?: string;
  }>({ open: false });
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [imageStudioState, setImageStudioState] = useState<{
    open: boolean;
    initialImage?: string;
    onApply?: (dataUrl: string) => void;
  }>({ open: false });
  const [scene3dModalOpen, setScene3dModalOpen] = useState(false);

  const [scopedApps, setScopedApps] = useState<ScopedAppPackage[]>(() => loadScopedAppsLocal());
  const [appAccessLogs, setAppAccessLogs] = useState<AppAccessLogEntry[]>(() =>
    loadAppAccessLogsLocal()
  );
  const [launchedAppState, setLaunchedAppState] = useState<{
    pkg: ScopedAppPackage;
    previewMode: boolean;
  } | null>(null);
  const [appGeneratorState, setAppGeneratorState] = useState<{
    open: boolean;
    scopeType?: ScopedAppType;
    targetId?: string;
    selectedContentIds?: string[];
    selectedEquipmentData?: ScopedEquipmentDataSelection;
  }>({ open: false });
  const [activeScopedAppBanner, setActiveScopedAppBanner] = useState<{
    scopeType: ScopedAppType;
    targetId: string;
    appName: string;
    shortName: string;
    selectedContentIds?: string[];
    selectedEquipmentData?: ScopedEquipmentDataSelection;
  } | null>(null);
  const [showScopedInstallHint, setShowScopedInstallHint] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const recordAudit = useCallback(
    async (action: string, targetTitle: string) => {
      const entry: AuditLogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        action,
        targetTitle,
        actorName: session.name,
        actorRole: session.role,
        timestamp: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 200));
      await addAuditLogLocal(entry);
    },
    [session.name, session.role]
  );

  const enqueueSync = useCallback(
    async (
      entityType: SyncQueueItem['entityType'],
      operation: SyncQueueItem['operation'],
      entityId: string,
      payload?: SyncQueueItem['payload']
    ) => {
      const queueItem: SyncQueueItem = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        entityType,
        operation,
        entityId,
        payload,
        queuedAt: new Date().toISOString(),
      };
      setSyncQueue((prev) => [...prev, queueItem]);
      await enqueueSyncOperation(queueItem);
    },
    []
  );

  const handleLogout = useCallback(async () => {
    await logoutServerSession();
    await signOutFirebaseClient();
    try {
      localStorage.removeItem('lion_mining_role');
    } catch {
      // ignore storage cleanup issues
    }
    setSession(ANONYMOUS_SESSION);
    setContents([]);
    setEquipmentList([]);
    setCategories([]);
    setAuditLogs([]);
    setSyncQueue([]);
    setScopedApps([]);
    setSelectedEquipment(null);
    setDetailContent(null);
    setLaunchedAppState(null);
    setActiveScopedAppBanner(null);
    setActiveTab('dashboard');
    setLoadingDb(true);
    try {
      const nextStatus = await fetchAuthStatus();
      setAuthStatus(nextStatus);
    } catch {
      // keep existing status
    }
  }, []);

  const loadIsolatedBundle = useCallback(async (slugToLoad: string) => {
    if (!slugToLoad) return;
    setIsolatedState((prev) => ({
      status: 'loading',
      appName: prev.appName,
      publicationCode: prev.publicationCode,
    }));
    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams();
    const res = await fetchIsolatedAppBundle(slugToLoad, {
      tamperParams: {
        equipmentId: params.get('equipmentId') || undefined,
        equipment: params.get('equipment') || undefined,
        targetId: params.get('targetId') || undefined,
        categoryId: params.get('categoryId') || undefined,
        contentId: params.get('contentId') || undefined,
      },
    });
    if (res.ok && res.bundle) {
      setIsolatedState({ status: 'ready', bundle: res.bundle });
      applyScopedManifestToDocument({
        slug: res.bundle.app.slug,
        scopeType: res.bundle.app.scopeType,
        targetId: res.bundle.app.targetId,
        appName: res.bundle.app.appName,
        shortName: res.bundle.app.shortName,
        description: res.bundle.app.description,
        themeColor: res.bundle.app.themeColor,
        selectedContentIds: res.bundle.app.selectedContentIds,
        selectedEquipmentData: res.bundle.app.selectedEquipmentData,
      });
    } else if (res.code === 'AUTH_REQUIRED') {
      setIsolatedState({
        status: 'auth_required',
        code: res.code,
        appName: res.appName,
        publicationCode: res.publicationCode,
        error: res.error,
      });
    } else {
      setIsolatedState({
        status: 'blocked',
        code: res.code,
        appName: res.appName,
        publicationCode: res.publicationCode,
        error: res.error || 'Acesso bloqueado a este aplicativo.',
      });
    }
  }, []);

  // Track browser history changes for isolated /apps/:slug navigation
  useEffect(() => {
    try {
      localStorage.removeItem('lion_mining_role');
    } catch {
      // ignore
    }
    const onPopState = () => {
      const nextSlug = getRouteSlugFromLocation();
      if (!nextSlug && launchedAppState) {
        setLaunchedAppState(null);
      }
      setDirectIsolatedSlug(nextSlug);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [launchedAppState]);

  // Hydrate persistent passwordless session (Google redirect result or HttpOnly session cookie)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const redirectResult = await getRedirectAuthResultForPlatform();
        if (redirectResult?.idToken) {
          const { session: next } = await authenticateWithFirebaseIdToken(redirectResult.idToken);
          if (active) setSession(next);
        } else {
          const restored = await restoreCurrentSession();
          if (active && restored) {
            setSession(restored);
          }
        }
      } catch {
        // fallback cleanly to visitor state
      } finally {
        if (active) setSessionHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Isolated App Mode bootstrap (/apps/:slug or ?slug=...) — never queries central APIs
  useEffect(() => {
    if (!sessionHydrated || !directIsolatedSlug || launchedAppState) return;
    setLoadingAuth(false);
    setLoadingDb(false);
    void loadIsolatedBundle(directIsolatedSlug);
  }, [sessionHydrated, directIsolatedSlug, launchedAppState, loadIsolatedBundle]);

  // Central Platform authentication bootstrap status (never blocks /apps/:slug)
  useEffect(() => {
    if (!sessionHydrated || directIsolatedSlug) return;
    let active = true;
    setLoadingAuth(true);
    fetchAuthStatus()
      .then((status) => {
        if (active) setAuthStatus(status);
      })
      .catch(() => {
        if (active) {
          setAuthStatus({
            hasAdmin: true,
            passwordlessOnly: true,
            firebaseConfigured: true,
          });
        }
      })
      .finally(() => {
        if (active) setLoadingAuth(false);
      });
    return () => {
      active = false;
    };
  }, [sessionHydrated, directIsolatedSlug]);

  const appConfigRef = useRef(appConfig);
  appConfigRef.current = appConfig;

  const handleLogoutRef = useRef(handleLogout);
  handleLogoutRef.current = handleLogout;

  const applyServerLibraryMerge = useCallback(
    async (
      dbData: Awaited<ReturnType<typeof initializeDatabase>>,
      srv: NonNullable<Extract<Awaited<ReturnType<typeof fetchCentralLibrary>>, { ok: true }>['data']>,
      mountedCheck: () => boolean
    ) => {
      let activeContents = dbData.contents;
      let activeEquipment = dbData.equipment;
      let activeCategories = dbData.categories;
      let activeAuditLogs = dbData.auditLogs;

      if (
        session.role === 'instructor' &&
        session.instructorPermissions &&
        !session.instructorPermissions.allEquipmentAccess
      ) {
        activeContents = (srv.contents || []).map((c) => ({
          ...c,
          syncStatus: 'synced' as const,
        }));
        activeEquipment = srv.equipment || [];
        activeCategories = srv.categories || activeCategories;
      } else {
        const pendingUpsertIds = new Set(
          dbData.syncQueue.filter((q) => q.operation === 'upsert').map((q) => q.entityId)
        );
        const pendingDeleteIds = new Set(
          dbData.syncQueue.filter((q) => q.operation === 'delete').map((q) => q.entityId)
        );

        const deletedTimeMap = new Map<string, number>();
        if (Array.isArray(srv.deletedEntries)) {
          for (const d of srv.deletedEntries) {
            if (d?.id) deletedTimeMap.set(d.id, Date.parse(d.deletedAt || '') || Date.now());
          }
        } else if (Array.isArray(srv.deletedIds)) {
          for (const id of srv.deletedIds) {
            if (id) deletedTimeMap.set(id, Number.MAX_SAFE_INTEGER);
          }
        }

        if (deletedTimeMap.size > 0 || pendingDeleteIds.size > 0) {
          activeContents = activeContents.filter((c) => {
            if (pendingDeleteIds.has(c.id)) return false;
            if (pendingUpsertIds.has(c.id)) return true;
            const delTs = deletedTimeMap.get(c.id);
            if (delTs === undefined) return true;
            const itemTs = Date.parse(c.updatedAt || c.createdAt || '') || 0;
            return itemTs > delTs;
          });
          activeEquipment = activeEquipment.filter((e) => {
            if (pendingDeleteIds.has(e.id)) return false;
            if (pendingUpsertIds.has(e.id)) return true;
            const delTs = deletedTimeMap.get(e.id);
            if (delTs === undefined) return true;
            const itemTs = Date.parse(e.updatedAt || '') || 0;
            return itemTs > delTs;
          });
          activeCategories = activeCategories.filter(
            (cat) => !pendingDeleteIds.has(cat.id) && (pendingUpsertIds.has(cat.id) || !deletedTimeMap.has(cat.id))
          );
        }

        let changed = false;

        if (Array.isArray(srv.contents) && srv.contents.length > 0) {
          const map = new Map<string, TrainingContent>(activeContents.map((c) => [c.id, c]));
          for (const sc of srv.contents) {
            if (!sc?.id || pendingDeleteIds.has(sc.id)) continue;
            if (pendingUpsertIds.has(sc.id)) continue;
            const local = map.get(sc.id);
            if (!local || (Date.parse(sc.updatedAt || '') || 0) >= (Date.parse(local.updatedAt || '') || 0)) {
              map.set(sc.id, { ...sc, syncStatus: 'synced' });
              changed = true;
            }
          }
          activeContents = Array.from(map.values()).sort(
            (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
          );
        }

        if (Array.isArray(srv.equipment) && srv.equipment.length > 0) {
          const map = new Map<string, EquipmentModel>(activeEquipment.map((e) => [e.id, e]));
          for (const se of srv.equipment) {
            if (!se?.id || pendingDeleteIds.has(se.id)) continue;
            if (pendingUpsertIds.has(se.id)) continue;
            const local = map.get(se.id);
            if (!local || (Date.parse(se.updatedAt || '') || 0) >= (Date.parse(local.updatedAt || '') || 0)) {
              map.set(se.id, se);
              changed = true;
            }
          }
          activeEquipment = Array.from(map.values()).sort((a, b) =>
            `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`)
          );
        }

        if (Array.isArray(srv.categories) && srv.categories.length > 0) {
          const map = new Map<string, TechnicalCategory>(activeCategories.map((c) => [c.id, c]));
          for (const scat of srv.categories) {
            if (!scat?.id || pendingDeleteIds.has(scat.id)) continue;
            if (pendingUpsertIds.has(scat.id)) continue;
            if (!map.has(scat.id)) {
              map.set(scat.id, scat);
              changed = true;
            }
          }
          activeCategories = Array.from(map.values()).sort((a, b) => a.order - b.order);
        }

        if (changed || deletedTimeMap.size > 0) {
          await replaceSyncedDataLocal(
            {
              contents: activeContents,
              equipment: activeEquipment,
              categories: activeCategories,
            },
            { preservePending: true }
          );
        }

        const serverIsEmpty =
          (!srv.contents || srv.contents.length === 0) &&
          (!srv.equipment || srv.equipment.length === 0) &&
          (!srv.categories || srv.categories.length === 0) &&
          deletedTimeMap.size === 0;
        if (
          session.role === 'admin' &&
          serverIsEmpty &&
          dbData.syncQueue.length === 0 &&
          (activeContents.length > 0 || activeEquipment.length > 0)
        ) {
          runLibrarySync({
            contents: activeContents,
            equipment: activeEquipment,
            categories: activeCategories,
            syncQueue: [],
            auditLogs: activeAuditLogs,
            appCustomization: appConfigRef.current,
          }).catch(() => {});
        }
      }

      if (srv.appCustomization) {
        const remoteTs = Date.parse(srv.appCustomization.updatedAt || '') || 0;
        const localTs = Date.parse(appConfigRef.current.updatedAt || '') || 0;
        if (remoteTs >= localTs) {
          const nextCustom = { ...DEFAULT_APP_CUSTOMIZATION, ...srv.appCustomization };
          try {
            localStorage.setItem('lion_mining_customization', JSON.stringify(nextCustom));
          } catch {
            // ignore storage errors
          }
          if (mountedCheck()) setAppConfig(nextCustom);
        }
      }

      if (Array.isArray(srv.auditLogs) && srv.auditLogs.length > activeAuditLogs.length) {
        activeAuditLogs = srv.auditLogs;
      }

      return {
        activeContents,
        activeEquipment,
        activeCategories,
        activeAuditLogs,
      };
    },
    [session.role, session.instructorPermissions]
  );

  // Initialize IndexedDB & Central GitHub Library ONLY after Admin or authorized Instructor logs in
  useEffect(() => {
    if (directIsolatedSlug) return;
    if (!session.authenticated || !canAccessCentralPlatform(session.role)) {
      return;
    }

    let mounted = true;
    const isMounted = () => mounted;
    setLoadingDb(true);
    setLibraryStatus('initializing');
    setLibraryError(null);
    void testFirestoreConnection();

    // Hard safety guard guarantees the startup loading overlay can never stall infinitely
    const hardSafetyTimer = setTimeout(() => {
      if (mounted) {
        setLoadingDb(false);
        setLibraryStatus((prev) =>
          prev === 'initializing' || prev === 'connecting_github' || prev === 'syncing'
            ? 'offline_cache'
            : prev
        );
      }
    }, 9500);

    (async () => {
      try {
        const dbData = await initializeDatabase();
        if (!mounted) return;

        let activeContents = dbData.contents;
        let activeEquipment = dbData.equipment;
        let activeCategories = dbData.categories;
        let activeAuditLogs = dbData.auditLogs;

        if (
          session.role === 'instructor' &&
          session.instructorPermissions &&
          !session.instructorPermissions.allEquipmentAccess
        ) {
          activeEquipment = activeEquipment.filter((eq) =>
            canInstructorAccessEquipment(session.role, eq.id, session.instructorPermissions)
          );
          const allowedKeys = new Set(
            activeEquipment.map(
              (eq) => `${eq.manufacturer.trim().toLowerCase()}::${eq.model.trim().toLowerCase()}`
            )
          );
          activeContents = activeContents.filter((c) =>
            allowedKeys.has(`${c.manufacturer.trim().toLowerCase()}::${c.equipmentModel.trim().toLowerCase()}`)
          );
        }

        // Hydrate immediately from safe local cache before network step
        setContents(activeContents);
        setEquipmentList(activeEquipment);
        setCategories(activeCategories);
        setSyncQueue(dbData.syncQueue);
        setAuditLogs(activeAuditLogs);
        if (dbData.meta?.lastSyncedAt) {
          setLastSyncedAt(dbData.meta.lastSyncedAt);
        }

        let resolvedOrigin: LibraryDataOrigin =
          dbData.storageEngine === 'memory-fallback'
            ? 'Memória Temporária'
            : dbData.meta?.source || 'Cache Offline IndexedDB';
        let resolvedStatus: LibraryLifecycleStatus = 'offline_cache';
        let resolvedError: string | null = dbData.diagnosticWarning || null;
        let resolvedGitHub: LibraryGitHubState | null = null;

        if (typeof navigator !== 'undefined' && navigator.onLine) {
          setLibraryStatus('connecting_github');
          const outcome = await fetchCentralLibrary({ refresh: false, timeoutMs: 5500, retries: 0 });
          if (!mounted) return;

          if (!outcome.ok) {
            if (outcome.kind === 'session_expired') {
              setLoadingDb(false);
              notify(outcome.error, 'error');
              await handleLogoutRef.current();
              return;
            }
            resolvedStatus =
              outcome.kind === 'auth_error'
                ? 'auth_error'
                : outcome.kind === 'read_error'
                ? 'read_error'
                : 'connection_error';
            resolvedError = outcome.error;
          } else {
            const srv = outcome.data;
            setLibraryStatus('syncing');
            const merged = await applyServerLibraryMerge(dbData, srv, isMounted);
            if (!mounted) return;
            activeContents = merged.activeContents;
            activeEquipment = merged.activeEquipment;
            activeCategories = merged.activeCategories;
            activeAuditLogs = merged.activeAuditLogs;

            resolvedGitHub = srv.github || null;
            if (srv.github?.status === 'auth_error') {
              resolvedStatus = 'auth_error';
              resolvedError = srv.github.error || 'Erro de autenticação no repositório GitHub.';
            } else if (srv.github?.status === 'read_error') {
              resolvedStatus = 'read_error';
              resolvedError = srv.github.error || 'Erro de leitura no repositório GitHub.';
            } else if (srv.github?.status === 'connection_error') {
              resolvedStatus = 'connection_error';
              resolvedError = srv.github.error || 'Erro de conexão com o repositório GitHub.';
            } else {
              resolvedStatus = 'loaded';
              resolvedError = dbData.diagnosticWarning || null;
            }

            resolvedOrigin =
              srv.source ||
              (srv.github?.status === 'connected' ? 'GitHub' : 'Cache Local');

            const syncStamp = srv.lastSyncedAt || new Date().toISOString();
            setLastSyncedAt(syncStamp);

            await saveLibraryCacheMeta({
              source: resolvedOrigin,
              lastUpdatedAt: syncStamp,
              lastSyncedAt: syncStamp,
              githubCommitSha: srv.github?.commitSha ?? null,
              githubConfigured: srv.github?.configured,
              lastError: resolvedError,
            });
          }
        } else {
          resolvedStatus = 'offline_cache';
        }

        if (!mounted) return;
        setContents(activeContents);
        setEquipmentList(activeEquipment);
        setCategories(activeCategories);
        setSyncQueue(dbData.syncQueue);
        setAuditLogs(activeAuditLogs);
        setLibraryOrigin(resolvedOrigin);
        setLibraryStatus(resolvedStatus);
        setLibraryError(resolvedError);
        setLibraryGitHubState(resolvedGitHub);
        setLoadingDb(false);

        for (const item of activeContents.filter((c) => c.isOfflineAvailable)) {
          if (!mounted) break;
          if (item.coverImage && !item.coverImage.startsWith('data:')) {
            const cached = await fetchUrlAsDataUrl(item.coverImage);
            if (cached) await cacheAssetOffline(item.coverImage, cached);
          }
          if (item.relatedImage && !item.relatedImage.startsWith('data:')) {
            const cached = await fetchUrlAsDataUrl(item.relatedImage);
            if (cached) await cacheAssetOffline(item.relatedImage, cached);
          }
        }

        let mergedApps = loadScopedAppsLocal().filter(
          (a) =>
            !(
              a.id === 'app-prototype-ex1200-7' &&
              a.createdBy === 'Sistema (Protótipo Padrão)' &&
              a.ownerRole !== 'admin'
            )
        );
        let mergedAccessLogs = loadAppAccessLogsLocal();
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          const srvApps = await fetchAppsFromServer();
          if (srvApps) {
            if (session.role === 'instructor') {
              mergedApps = srvApps.apps;
            } else {
              const deletedAppSet = new Set(srvApps.deletedIds || []);
              const serverById = new Map<string, ScopedAppPackage>(
                srvApps.apps.map((a) => [a.id, a])
              );
              const byId = new Map<string, ScopedAppPackage>(
                mergedApps.filter((a) => !deletedAppSet.has(a.id)).map((a) => [a.id, a])
              );
              for (const sa of srvApps.apps) {
                if (deletedAppSet.has(sa.id)) continue;
                const local = byId.get(sa.id);
                if (!local || Date.parse(sa.updatedAt || '') >= Date.parse(local.updatedAt || '')) {
                  byId.set(sa.id, sa);
                }
              }
              mergedApps = Array.from(byId.values());

              if (session.role === 'admin') {
                const unsyncedAdminApps = mergedApps.filter((a) => !serverById.has(a.id));
                for (const ua of unsyncedAdminApps) {
                  try {
                    const pushed = await persistAppToServer(ua);
                    byId.set(pushed.id, pushed);
                  } catch {
                    // keep local copy if push fails temporarily
                  }
                }
                mergedApps = Array.from(byId.values());
              }
            }
            if (srvApps.accessLogs.length > mergedAccessLogs.length) {
              mergedAccessLogs = srvApps.accessLogs;
              saveAppAccessLogsLocal(mergedAccessLogs);
            }
          }
        }

        if (session.role === 'admin') {
          saveScopedAppsLocal(mergedApps);
        }

        if (mounted) {
          setScopedApps(mergedApps);
          setAppAccessLogs(mergedAccessLogs);
        }
      } catch (err) {
        if (mounted) {
          const msg =
            err instanceof Error ? err.message : 'Erro ao inicializar Biblioteca Técnica.';
          setLibraryStatus('read_error');
          setLibraryError(msg);
          setLoadingDb(false);
          notify(msg, 'error');
        }
      } finally {
        clearTimeout(hardSafetyTimer);
        if (mounted) {
          setLoadingDb(false);
        }
      }
    })();

    return () => {
      mounted = false;
      clearTimeout(hardSafetyTimer);
    };
  }, [
    directIsolatedSlug,
    session.authenticated,
    session.role,
    session.id,
    session.instructorPermissions,
    libraryReloadNonce,
    applyServerLibraryMerge,
    notify,
  ]);

  const handleRefreshLibrary = useCallback(async () => {
    if (!session.authenticated || !canAccessCentralPlatform(session.role)) return;
    if (!isOnline) {
      setLibraryStatus('offline_cache');
      setLibraryError('Sem conexão com a internet. Exibindo cache offline local.');
      notify('Modo offline: exibindo dados salvos localmente.', 'info');
      return;
    }

    setIsRefreshingLibrary(true);
    setLibraryStatus('connecting_github');
    setLibraryError(null);
    try {
      const dbData = await initializeDatabase();
      const outcome = await fetchCentralLibrary({ refresh: true, timeoutMs: 9000, retries: 1 });
      if (!outcome.ok) {
        if (outcome.kind === 'session_expired') {
          notify(outcome.error, 'error');
          await handleLogoutRef.current();
          return;
        }
        const errStatus: LibraryLifecycleStatus =
          outcome.kind === 'auth_error'
            ? 'auth_error'
            : outcome.kind === 'read_error'
            ? 'read_error'
            : 'connection_error';
        setLibraryStatus(errStatus);
        setLibraryError(outcome.error);
        notify(outcome.error, 'error');
        return;
      }

      setLibraryStatus('syncing');
      const merged = await applyServerLibraryMerge(dbData, outcome.data, () => true);
      setContents(merged.activeContents);
      setEquipmentList(merged.activeEquipment);
      setCategories(merged.activeCategories);
      setAuditLogs(merged.activeAuditLogs);

      const srv = outcome.data;
      setLibraryGitHubState(srv.github || null);
      const nextOrigin: LibraryDataOrigin =
        srv.source || (srv.github?.status === 'connected' ? 'GitHub' : 'Cache Local');
      setLibraryOrigin(nextOrigin);

      const syncStamp = srv.refreshedAt || srv.lastSyncedAt || new Date().toISOString();
      setLastSyncedAt(syncStamp);

      if (srv.github?.status === 'auth_error') {
        setLibraryStatus('auth_error');
        setLibraryError(srv.github.error || 'Erro de autenticação no GitHub.');
      } else if (srv.github?.status === 'read_error') {
        setLibraryStatus('read_error');
        setLibraryError(srv.github.error || 'Erro de leitura no GitHub.');
      } else if (srv.github?.status === 'connection_error') {
        setLibraryStatus('connection_error');
        setLibraryError(srv.github.error || 'Erro de conexão com o GitHub.');
      } else {
        setLibraryStatus('loaded');
        setLibraryError(null);
        notify(
          nextOrigin === 'GitHub'
            ? 'Biblioteca Técnica atualizada a partir do GitHub!'
            : 'Biblioteca Técnica atualizada do servidor local!',
          'success'
        );
      }

      await saveLibraryCacheMeta({
        source: nextOrigin,
        lastUpdatedAt: syncStamp,
        lastSyncedAt: syncStamp,
        githubCommitSha: srv.github?.commitSha ?? null,
        githubConfigured: srv.github?.configured,
        lastError: srv.github?.error ?? null,
      });
    } finally {
      setIsRefreshingLibrary(false);
    }
  }, [session.authenticated, session.role, isOnline, applyServerLibraryMerge, notify]);

  const handleRetryLibrary = useCallback(() => {
    resetIndexedDbConnection();
    setLibraryError(null);
    setLibraryStatus('initializing');
    setLibraryReloadNonce((n) => n + 1);
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!session.authenticated || !canAccessCentralPlatform(session.role)) {
      return;
    }
    if (!isOnline) {
      setLibraryStatus('offline_cache');
      notify('Erro de conexão: sincronização será retomada ao reconectar.', 'error');
      return;
    }
    setIsSyncing(true);
    setLibraryStatus('syncing');
    setLibraryError(null);
    const result = await runLibrarySync({
      contents,
      equipment: equipmentList,
      categories,
      syncQueue,
      auditLogs,
      appCustomization: appConfig,
    });
    setIsSyncing(false);

    if (result.success) {
      if (result.contents) setContents(result.contents);
      if (result.equipment) setEquipmentList(result.equipment);
      if (result.categories) setCategories(result.categories);
      if (result.auditLogs) setAuditLogs(result.auditLogs);
      if (result.appCustomization) {
        const nextCustom = { ...DEFAULT_APP_CUSTOMIZATION, ...result.appCustomization };
        localStorage.setItem('lion_mining_customization', JSON.stringify(nextCustom));
        setAppConfig(nextCustom);
      }
      setSyncQueue([]);
      setLastSyncedAt(result.syncedAt);
      if (result.source) {
        setLibraryOrigin(result.source);
      }
      if (result.githubSync?.error) {
        setLibraryStatus(
          result.githubSync.code === 'GITHUB_UNAUTHORIZED' ||
            result.githubSync.code === 'GITHUB_FORBIDDEN'
            ? 'auth_error'
            : 'sync_failed'
        );
        setLibraryError(result.githubSync.error);
        notify(`Salvo no servidor local; GitHub pendente: ${result.githubSync.error}`, 'info');
      } else {
        setLibraryStatus('loaded');
        setLibraryError(null);
        if (result.githubSync?.synced) {
          setLibraryGitHubState((prev) => ({
            ...(prev || { configured: true, status: 'connected' }),
            configured: true,
            status: 'connected',
            commitSha: result.githubSync?.commitSha || prev?.commitSha,
            error: undefined,
          }));
        }
        notify(
          result.conflictsCount > 0
            ? `Sincronização concluída (${result.conflictsCount} conflito(s) resolvido(s) por timestamp).`
            : result.githubSync?.synced
            ? 'Sincronização em nuvem e GitHub concluída!'
            : 'Sincronização em nuvem concluída!',
          'success'
        );
      }
    } else {
      setLibraryStatus('sync_failed');
      setLibraryError(result.error || 'Falha de sincronização com o servidor.');
      notify(result.error || 'Sincronização pendente.', 'error');
    }
  }, [
    session.authenticated,
    session.role,
    isOnline,
    contents,
    equipmentList,
    categories,
    syncQueue,
    auditLogs,
    appConfig,
    notify,
  ]);

  // Auto-sync when connectivity returns and queue has items
  useEffect(() => {
    if (
      session.authenticated &&
      canAccessCentralPlatform(session.role) &&
      !directIsolatedSlug &&
      isOnline &&
      !loadingDb &&
      syncQueue.length > 0 &&
      !isSyncing
    ) {
      handleSyncNow();
    }
  }, [
    session.authenticated,
    session.role,
    directIsolatedSlug,
    isOnline,
    loadingDb,
    syncQueue.length,
    isSyncing,
    handleSyncNow,
  ]);

  const [showHiddenCategories, setShowHiddenCategories] = useState(false);

  const hiddenCategoryIds = useMemo(
    () => new Set(categories.filter((c) => c.hidden).map((c) => c.id)),
    [categories]
  );

  const hiddenEquipmentKeys = useMemo(
    () =>
      new Set(
        equipmentList
          .filter((e) => e.hidden)
          .map((e) => `${e.manufacturer.trim().toLowerCase()}::${e.model.trim().toLowerCase()}`)
      ),
    [equipmentList]
  );

  // Visible contents filtered by RBAC permissions and hidden visibility (content, category, equipment)
  const authorizedContents = useMemo(
    () =>
      contents.filter(
        (c) =>
          !c.hidden &&
          !hiddenCategoryIds.has(c.categoryId) &&
          !hiddenEquipmentKeys.has(
            `${c.manufacturer.trim().toLowerCase()}::${c.equipmentModel.trim().toLowerCase()}`
          ) &&
          canAccessContent(session.role, c.accessLevel)
      ),
    [contents, hiddenCategoryIds, hiddenEquipmentKeys, session.role]
  );

  const scopedAuthorizedContents = useMemo(() => {
    if (!activeScopedAppBanner?.selectedContentIds?.length) {
      return authorizedContents;
    }
    const allowed = new Set(activeScopedAppBanner.selectedContentIds);
    return authorizedContents.filter((c) => allowed.has(c.id));
  }, [authorizedContents, activeScopedAppBanner]);

  // Intelligent search across equipment, manufacturer, model, category, title, description, keywords
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedAuthorizedContents.filter((item) => {
      if (selectedCategoryFilter !== 'all' && item.categoryId !== selectedCategoryFilter) return false;
      if (
        selectedManufacturerFilter !== 'all' &&
        item.manufacturer.toLowerCase() !== selectedManufacturerFilter.toLowerCase()
      ) {
        return false;
      }
      if (onlyOfflineFilter && !item.isOfflineAvailable) return false;
      if (onlyFavoritesFilter && !item.isFavorite) return false;
      if (onlyDocumentsFilter) {
        const hasAttachments = Array.isArray(item.attachments) && item.attachments.length > 0;
        const hasExternalDocUrl = Boolean(item.url && item.url.trim());
        if (!hasAttachments && !hasExternalDocUrl) return false;
      }

      if (!q) return true;
      const haystack = [
        item.title,
        item.description,
        item.manufacturer,
        item.equipmentModel,
        item.categoryName,
        item.subcategory,
        ...item.keywords,
      ]
        .join(' ')
        .toLowerCase();
      return q.split(/\s+/).every((token) => haystack.includes(token));
    });
  }, [
    scopedAuthorizedContents,
    searchQuery,
    selectedCategoryFilter,
    selectedManufacturerFilter,
    onlyOfflineFilter,
    onlyFavoritesFilter,
    onlyDocumentsFilter,
  ]);

  const visibleEquipmentList = useMemo(
    () => equipmentList.filter((e) => !e.hidden),
    [equipmentList]
  );

  const visibleCategories = useMemo(
    () => categories.filter((c) => !c.hidden),
    [categories]
  );

  const liveLibraryCounts = useMemo<LibraryCounts>(() => {
    const componentKeys = new Set<string>();
    let docCount = 0;
    for (const eq of visibleEquipmentList) {
      const comps = eq.trainingProject?.components;
      if (comps && typeof comps === 'object') {
        for (const [compKey, compVal] of Object.entries(comps)) {
          componentKeys.add(`${eq.id}::${compVal?.componentId || compKey}`);
          if (Array.isArray(compVal?.attachments)) {
            docCount += compVal.attachments.length;
          }
        }
      }
    }
    for (const item of authorizedContents) {
      if (Array.isArray(item.attachments)) {
        docCount += item.attachments.length;
      }
      if (item.url && item.url.trim()) {
        docCount += 1;
      }
    }
    return {
      equipment: visibleEquipmentList.length,
      components: componentKeys.size,
      trainings: authorizedContents.length,
      documents: docCount,
      categories: visibleCategories.length,
    };
  }, [visibleEquipmentList, authorizedContents, visibleCategories]);

  const dashboardCategories = useMemo(
    () => (perms.canHideCategory && showHiddenCategories ? categories : visibleCategories),
    [perms.canHideCategory, showHiddenCategories, categories, visibleCategories]
  );

  const hiddenCategoryCount = useMemo(
    () => categories.filter((c) => c.hidden).length,
    [categories]
  );

  const manufacturers = useMemo(
    () => Array.from(new Set(visibleEquipmentList.map((e) => e.manufacturer))).sort(),
    [visibleEquipmentList]
  );

  const equipmentByManufacturer = useMemo(() => {
    const map = new Map<string, EquipmentModel[]>();
    for (const eq of visibleEquipmentList) {
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const text = `${eq.manufacturer} ${eq.model} ${eq.category} ${eq.description}`.toLowerCase();
        if (!text.includes(q)) continue;
      }
      const list = map.get(eq.manufacturer) || [];
      list.push(eq);
      map.set(eq.manufacturer, list);
    }
    return Array.from(map.entries());
  }, [visibleEquipmentList, searchQuery]);

  // Handlers
  const handleSaveContent = async (record: TrainingContent, isEdit: boolean) => {
    await saveContentLocal(record);
    if (record.isOfflineAvailable) {
      if (record.coverImage && !record.coverImage.startsWith('data:')) {
        const d = await fetchUrlAsDataUrl(record.coverImage);
        if (d) await cacheAssetOffline(record.coverImage, d);
      }
      if (record.relatedImage && !record.relatedImage.startsWith('data:')) {
        const d = await fetchUrlAsDataUrl(record.relatedImage);
        if (d) await cacheAssetOffline(record.relatedImage, d);
      }
    }

    setContents((prev) => {
      const exists = prev.some((c) => c.id === record.id);
      const next = exists ? prev.map((c) => (c.id === record.id ? record : c)) : [record, ...prev];
      return next;
    });

    await enqueueSync('content', 'upsert', record.id, record);

    // Auto-register equipment model if instructor typed a new one
    const eqExists = equipmentList.some(
      (e) =>
        e.manufacturer.toLowerCase() === record.manufacturer.toLowerCase() &&
        e.model.toLowerCase() === record.equipmentModel.toLowerCase()
    );
    if (!eqExists) {
      const newEq: EquipmentModel = {
        id: `eq-${record.manufacturer.toLowerCase()}-${record.equipmentModel.toLowerCase()}-${Date.now()}`,
        manufacturer: record.manufacturer,
        model: record.equipmentModel,
        category: 'Equipamento de Mineração',
        model3DType: record.equipmentModel.includes('7') || record.equipmentModel.includes('930') || record.equipmentModel.includes('EH') || record.equipmentModel.includes('DTH')
          ? 'haul_truck'
          : 'excavator',
        image: record.coverImage || HERO_MINING_IMAGE,
        operatingWeight: 'Consultar manual',
        enginePower: 'Consultar manual',
        bucketOrPayload: 'Consultar manual',
        hydraulicPressure: 'Consultar manual',
        description: `Equipamento cadastrado automaticamente a partir do treinamento "${record.title}".`,
        updatedAt: new Date().toISOString(),
      };
      setEquipmentList((prev) => [...prev, newEq]);
      await saveEquipmentLocal(newEq);
      await enqueueSync('equipment', 'upsert', newEq.id, newEq);
    }

    await recordAudit(isEdit ? 'Conteúdo editado' : 'Conteúdo cadastrado', `${record.equipmentModel} — ${record.title}`);
    setFormOpen(false);
    setEditingContent(null);
    if (detailContent?.id === record.id) setDetailContent(record);

    notify(
      isOnline
        ? 'Conteúdo salvo! Sincronização pendente em fila.'
        : 'Conteúdo salvo localmente no banco offline.',
      'success'
    );
  };

  const handleDeleteContent = async (target: TrainingContent) => {
    if (!perms.canDeleteContent) {
      notify('Apenas Administradores podem excluir conteúdos.', 'error');
      return;
    }
    await deleteContentLocal(target.id);
    setContents((prev) => prev.filter((c) => c.id !== target.id));
    await enqueueSync('content', 'delete', target.id);
    await recordAudit('Conteúdo excluído', `${target.equipmentModel} — ${target.title}`);
    setDetailContent(null);
    notify('Conteúdo excluído com sucesso.', 'info');
  };

  const handleToggleOffline = async (content: TrainingContent) => {
    const nextState = !content.isOfflineAvailable;
    if (nextState) {
      if (content.coverImage && !content.coverImage.startsWith('data:')) {
        const d = await fetchUrlAsDataUrl(content.coverImage);
        if (d) await cacheAssetOffline(content.coverImage, d);
      }
      if (content.relatedImage && !content.relatedImage.startsWith('data:')) {
        const d = await fetchUrlAsDataUrl(content.relatedImage);
        if (d) await cacheAssetOffline(content.relatedImage, d);
      }
    }
    const updated: TrainingContent = {
      ...content,
      isOfflineAvailable: nextState,
      qrCodePayload: content.qrCodePayload || buildAuthorizedQrPayload(content),
      qrCodeImage:
        content.qrCodeImage ||
        (await generateQrCodeDataUrl(content.qrCodePayload || buildAuthorizedQrPayload(content))),
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    };
    await saveContentLocal(updated);
    setContents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (detailContent?.id === updated.id) setDetailContent(updated);
    await enqueueSync('content', 'upsert', updated.id, updated);
    notify(
      nextState
        ? 'Download concluído! Conteúdo disponível offline.'
        : 'Conteúdo removido da lista prioritária offline.',
      nextState ? 'success' : 'info'
    );
  };

  const handleToggleFavorite = async (content: TrainingContent) => {
    const updated: TrainingContent = {
      ...content,
      isFavorite: !content.isFavorite,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    };
    await saveContentLocal(updated);
    setContents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (detailContent?.id === updated.id) setDetailContent(updated);
    await enqueueSync('content', 'upsert', updated.id, updated);
  };

  const handleAccessUrl = (content: TrainingContent) => {
    const check = validateSafeUrl(content.url);
    if (!check.valid || !check.normalized) {
      notify('Este treinamento não possui uma URL externa válida. Abrindo detalhes locais.', 'info');
      setDetailContent(content);
      return;
    }
    if (!isOnline) {
      notify('Você está offline. Links externos exigem internet; abrindo material salvo localmente.', 'info');
      setDetailContent(content);
      return;
    }
    if (content.linkOpenMode === 'internal') {
      setDetailContent(content);
    } else {
      openExternalLinkSafely(check.normalized);
    }
  };

  const handleSaveEquipment = async (eq: EquipmentModel) => {
    const isEdit = equipmentList.some((item) => item.id === eq.id);
    await saveEquipmentLocal(eq);
    setEquipmentList((prev) =>
      isEdit ? prev.map((item) => (item.id === eq.id ? eq : item)) : [...prev, eq]
    );
    if (selectedEquipment?.id === eq.id) {
      setSelectedEquipment(eq);
    }
    await enqueueSync('equipment', 'upsert', eq.id, eq);
    await recordAudit(isEdit ? 'Equipamento editado' : 'Equipamento cadastrado', `${eq.manufacturer} ${eq.model}`);
    setEquipmentFormOpen(false);
    setEditingEquipment(null);
    notify(`Equipamento ${eq.manufacturer} ${eq.model} salvo!`, 'success');
  };

  const handleToggleHideEquipment = async (eq: EquipmentModel) => {
    if (!perms.canHideEquipment) {
      notify('Apenas Administradores podem ocultar equipamentos.', 'error');
      return;
    }
    const updated: EquipmentModel = {
      ...eq,
      hidden: !eq.hidden,
      updatedAt: new Date().toISOString(),
    };
    await saveEquipmentLocal(updated);
    setEquipmentList((prev) => prev.map((item) => (item.id === eq.id ? updated : item)));
    if (selectedEquipment?.id === eq.id && updated.hidden) {
      setSelectedEquipment(null);
    }
    await enqueueSync('equipment', 'upsert', updated.id, updated);
    await recordAudit(updated.hidden ? 'Equipamento ocultado' : 'Equipamento exibido', `${eq.manufacturer} ${eq.model}`);
    notify(
      updated.hidden
        ? `${eq.manufacturer} ${eq.model} ocultado da frota pública.`
        : `${eq.manufacturer} ${eq.model} visível novamente na frota.`,
      'info'
    );
  };

  const handleDeleteEquipment = async (eq: EquipmentModel) => {
    if (!perms.canDeleteEquipment) {
      notify('Apenas Administradores podem excluir equipamentos.', 'error');
      return;
    }
    await deleteEquipmentLocal(eq.id);
    setEquipmentList((prev) => prev.filter((item) => item.id !== eq.id));
    if (selectedEquipment?.id === eq.id) {
      setSelectedEquipment(null);
    }
    await enqueueSync('equipment', 'delete', eq.id);
    await recordAudit('Equipamento excluído', `${eq.manufacturer} ${eq.model}`);
    notify(`Equipamento ${eq.manufacturer} ${eq.model} excluído.`, 'info');
  };

  const handleQuickUpdateEquipmentImage = async (eq: EquipmentModel, dataUrl: string) => {
    const updated: EquipmentModel = {
      ...eq,
      image: dataUrl,
      updatedAt: new Date().toISOString(),
    };
    await saveEquipmentLocal(updated);
    setEquipmentList((prev) => prev.map((item) => (item.id === eq.id ? updated : item)));
    if (selectedEquipment?.id === eq.id) setSelectedEquipment(updated);
    await enqueueSync('equipment', 'upsert', updated.id, updated);
    await recordAudit('Imagem do equipamento alterada', `${eq.manufacturer} ${eq.model}`);
    notify(`Foto de ${eq.manufacturer} ${eq.model} atualizada!`, 'success');
  };

  const handleQuickUpdateContentImages = async (
    content: TrainingContent,
    updates: { coverImage?: string; relatedImage?: string }
  ) => {
    const updated: TrainingContent = {
      ...content,
      ...updates,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    };
    await saveContentLocal(updated);
    setContents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (detailContent?.id === updated.id) setDetailContent(updated);
    await enqueueSync('content', 'upsert', updated.id, updated);
    await recordAudit('Imagem do conteúdo alterada', updated.title);
    notify('Imagem do treinamento atualizada!', 'success');
  };

  const handleToggleContentAccess = async (content: TrainingContent) => {
    const nextLevel = content.accessLevel === 'restricted' ? 'public' : 'restricted';
    const updated: TrainingContent = {
      ...content,
      accessLevel: nextLevel,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    };
    await saveContentLocal(updated);
    setContents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (detailContent?.id === updated.id) setDetailContent(updated);
    await enqueueSync('content', 'upsert', updated.id, updated);
    await recordAudit(`Acesso alterado para ${nextLevel === 'public' ? 'Público' : 'Restrito'}`, updated.title);
    notify(`Conteúdo marcado como ${nextLevel === 'public' ? 'Público' : 'Restrito'}.`, 'info');
  };

  const handleToggleHideContent = async (content: TrainingContent) => {
    if (!perms.canHideContent) {
      notify('Apenas Administradores podem ocultar conteúdos.', 'error');
      return;
    }
    const updated: TrainingContent = {
      ...content,
      hidden: !content.hidden,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    };
    await saveContentLocal(updated);
    setContents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (detailContent?.id === updated.id && updated.hidden) {
      setDetailContent(null);
    }
    await enqueueSync('content', 'upsert', updated.id, updated);
    await recordAudit(updated.hidden ? 'Conteúdo ocultado' : 'Conteúdo exibido', updated.title);
    notify(
      updated.hidden
        ? `"${updated.title}" ocultado da biblioteca e busca.`
        : `"${updated.title}" visível novamente na biblioteca.`,
      'info'
    );
  };

  const handleDuplicateContent = (content: TrainingContent) => {
    if (!perms.canCreateContent) {
      notify('Apenas Técnicos ou Administradores podem duplicar conteúdos.', 'error');
      return;
    }
    const now = new Date().toISOString();
    setEditingContent({
      ...content,
      id: '',
      title: `${content.title} (Cópia)`,
      url: '',
      qrCodeImage: '',
      qrCodePayload: '',
      createdBy: session.name,
      createdByRole: session.role,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    });
    setFormOpen(true);
    notify('Cópia preparada! Ajuste o título e cole o link do Google Drive.', 'info');
  };

  const handleUpdateCategory = async (cat: TechnicalCategory) => {
    const existing = categories.find((c) => c.id === cat.id);
    if (existing && Boolean(existing.hidden) !== Boolean(cat.hidden) && !perms.canHideCategory) {
      notify('Apenas Administradores podem ocultar ou exibir categorias.', 'error');
      return;
    }
    await saveCategoryLocal(cat);
    setCategories((prev) => prev.map((c) => (c.id === cat.id ? cat : c)));
    await enqueueSync('category', 'upsert', cat.id, cat);
    await recordAudit(
      cat.hidden ? 'Categoria ocultada' : existing?.hidden ? 'Categoria exibida' : 'Categoria atualizada',
      cat.name
    );
    notify(
      cat.hidden
        ? `Categoria "${cat.name}" ocultada.`
        : existing?.hidden
        ? `Categoria "${cat.name}" visível novamente.`
        : `Categoria "${cat.name}" atualizada!`,
      cat.hidden ? 'info' : 'success'
    );
  };

  const handleDeleteCategory = async (cat: TechnicalCategory) => {
    await deleteCategoryLocal(cat.id);
    setCategories((prev) => prev.filter((c) => c.id !== cat.id));
    await enqueueSync('category', 'delete', cat.id);
    await recordAudit('Categoria excluída', cat.name);
    notify(`Categoria "${cat.name}" excluída.`, 'info');
  };

  const handleChangeDeviceMode = (mode: DeviceDisplayMode) => {
    localStorage.setItem('lion_mining_device_mode', mode);
    setDeviceMode(mode);
    notify(
      mode === 'mobile'
        ? 'Modo Celular ativado (navegação para uma mão).'
        : mode === 'desktop'
        ? 'Modo Computador ativado (tela ampla).'
        : 'Modo Automático ativado (adapta entre Celular e Computador).',
      'info'
    );
  };

  const handleSaveAppConfig = async (next: AppCustomization) => {
    const stamped: AppCustomization = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem('lion_mining_customization', JSON.stringify(stamped));
    setAppConfig(stamped);
    await recordAudit('Personalização do app atualizada', stamped.appName);
    if (isOnline) {
      runLibrarySync({
        contents,
        equipment: equipmentList,
        categories,
        syncQueue,
        auditLogs,
        appCustomization: stamped,
      }).catch(() => {});
    }
    notify('Personalização salva com sucesso!', 'success');
  };

  const handleResetAppConfig = async () => {
    const resetVal: AppCustomization = {
      ...DEFAULT_APP_CUSTOMIZATION,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem('lion_mining_customization', JSON.stringify(resetVal));
    setAppConfig(resetVal);
    await recordAudit('Personalização restaurada', resetVal.appName);
    if (isOnline) {
      runLibrarySync({
        contents,
        equipment: equipmentList,
        categories,
        syncQueue,
        auditLogs,
        appCustomization: resetVal,
      }).catch(() => {});
    }
    notify('Identidade visual padrão restaurada.', 'info');
  };

  const handleApplyRestoredStore = useCallback(
    async (storeData: {
      contents: TrainingContent[];
      equipment: EquipmentModel[];
      categories: TechnicalCategory[];
      auditLogs?: AuditLogEntry[];
      apps?: ScopedAppPackage[];
      appCustomization?: AppCustomization;
      lastSyncedAt?: string;
    }) => {
      const nextContents = (storeData.contents || []).map((c) => ({
        ...c,
        syncStatus: 'synced' as const,
      }));
      const nextEq = storeData.equipment || [];
      const nextCats = storeData.categories || [];
      await replaceSyncedDataLocal({
        contents: nextContents,
        equipment: nextEq,
        categories: nextCats,
      });
      setContents(nextContents);
      setEquipmentList(nextEq);
      setCategories(nextCats);
      if (Array.isArray(storeData.auditLogs) && storeData.auditLogs.length > 0) {
        setAuditLogs(storeData.auditLogs);
      }
      if (Array.isArray(storeData.apps)) {
        const normalizedApps = storeData.apps.map((a) => normalizeScopedApp(a));
        saveScopedAppsLocal(normalizedApps);
        setScopedApps(normalizedApps);
      }
      if (storeData.appCustomization) {
        const nextCustom = { ...DEFAULT_APP_CUSTOMIZATION, ...storeData.appCustomization };
        localStorage.setItem('lion_mining_customization', JSON.stringify(nextCustom));
        setAppConfig(nextCustom);
      }
      if (storeData.lastSyncedAt) {
        setLastSyncedAt(storeData.lastSyncedAt);
      }
      setSyncQueue([]);
      setLibraryStatus('loaded');
      setLibraryError(null);
      setLibraryOrigin('Cache Local');
    },
    []
  );

  const handleImportDriveFile = async (file: DriveFileItem, dataUrl: string) => {
    const isImage = file.mimeType.startsWith('image/');
    const newId = `cnt-drive-${Date.now()}`;
    const qrPayload = buildAuthorizedQrPayload({
      id: newId,
      manufacturer: 'GERAL',
      equipmentModel: 'FROTA',
      title: file.name,
      url: file.webViewLink || '',
    });
    const qrImg = await generateQrCodeDataUrl(qrPayload);

    const imported: TrainingContent = {
      id: newId,
      title: file.name.replace(/\.[^.]+$/, ''),
      description: `Material técnico importado do Google Drive (${file.name}) para consulta online e offline.`,
      manufacturer: 'HITACHI',
      equipmentModel: 'EX1200-7',
      categoryId: 'cat-manuais',
      categoryName: 'Manuais Técnicos',
      subcategory: 'Importado Google Drive',
      url: file.webViewLink || '',
      linkOpenMode: 'external',
      coverImage: isImage ? dataUrl : HERO_MINING_IMAGE,
      relatedImage: '',
      qrCodeImage: qrImg,
      qrCodePayload: qrPayload,
      videoUrl: '',
      keywords: ['Google Drive', 'manual técnico', file.name],
      attachments: [
        {
          id: `att-${Date.now()}`,
          name: file.name,
          mimeType: isImage ? file.mimeType : 'application/pdf',
          size: Number(file.size || 0),
          kind: isImage ? 'image' : 'pdf',
          dataUrl,
          addedAt: new Date().toISOString(),
        },
      ],
      isFavorite: false,
      isOfflineAvailable: true,
      accessLevel: 'public',
      createdBy: session.name,
      createdByRole: session.role,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    };
    await handleSaveContent(imported, false);
    setDriveModalOpen(false);
    setDetailContent(imported);
  };

  const handleSaveScopedApp = useCallback(
    async (
      pkg: ScopedAppPackage,
      saveMode: 'draft' | 'publish' = pkg.published ? 'publish' : 'draft'
    ): Promise<ScopedAppPackage> => {
      const normalized = normalizeScopedApp({
        ...pkg,
        ownerId: pkg.ownerId || session.id,
        ownerRole: pkg.ownerRole || session.role,
      });

      if (isOnline && syncQueue.length > 0 && canAccessCentralPlatform(session.role)) {
        const syncRes = await runLibrarySync({
          contents,
          equipment: equipmentList,
          categories,
          syncQueue,
          auditLogs,
          appCustomization: appConfig,
        });
        if (syncRes.success) {
          setSyncQueue([]);
          setLastSyncedAt(syncRes.syncedAt);
        }
      }

      const savedOnServer = await persistAppToServer(normalized, saveMode);

      setScopedApps((prev) => {
        const exists = prev.some((a) => a.id === savedOnServer.id);
        const next = exists
          ? prev.map((a) => (a.id === savedOnServer.id ? savedOnServer : a))
          : [savedOnServer, ...prev];
        saveScopedAppsLocal(next);
        return next;
      });

      if (firebaseAuth.currentUser?.emailVerified) {
        syncScopedAppPublicationToFirestore({
          id: savedOnServer.id,
          publicationCode: savedOnServer.publicationCode,
          slug: savedOnServer.slug,
          scopeType: savedOnServer.scopeType,
          targetId: savedOnServer.targetId,
          published: savedOnServer.published,
          accessMode: savedOnServer.accessMode,
          allowedContentIds: savedOnServer.selectedContentIds || [],
          allowed3DAssetIds: savedOnServer.selectedEquipmentData?.selected3DAssetIds || [],
          allowedRoles: savedOnServer.allowedRoles.map(String),
        }).catch(() => {});
      }
      await recordAudit(
        saveMode === 'publish' ? 'Aplicativo publicado/atualizado' : 'Rascunho de aplicativo salvo',
        `${savedOnServer.appName} (/equipment/${savedOnServer.slug})`
      );
      return savedOnServer;
    },
    [
      session.id,
      session.role,
      isOnline,
      syncQueue,
      contents,
      equipmentList,
      categories,
      auditLogs,
      appConfig,
      recordAudit,
    ]
  );

  const handleMutateAppPublication = useCallback(
    async (
      appId: string,
      action: 'publish' | 'unpublish' | 'reactivate' | 'revoke'
    ) => {
      const updated = await mutateAppPublicationStatus(appId, action);
      setScopedApps((prev) => {
        const exists = prev.some((a) => a.id === updated.id);
        const next = exists
          ? prev.map((a) => (a.id === updated.id ? updated : a))
          : [updated, ...prev];
        saveScopedAppsLocal(next);
        return next;
      });
      if (firebaseAuth.currentUser?.emailVerified) {
        syncScopedAppPublicationToFirestore({
          id: updated.id,
          publicationCode: updated.publicationCode,
          slug: updated.slug,
          scopeType: updated.scopeType,
          targetId: updated.targetId,
          published: updated.published,
          accessMode: updated.accessMode,
          allowedContentIds: updated.selectedContentIds || [],
          allowed3DAssetIds: updated.selectedEquipmentData?.selected3DAssetIds || [],
          allowedRoles: updated.allowedRoles.map(String),
        }).catch(() => {});
      }
      const actionLabel =
        action === 'publish'
          ? 'Aplicativo publicado/atualizado'
          : action === 'unpublish'
          ? 'Aplicativo despublicado'
          : action === 'reactivate'
          ? 'Link do aplicativo reativado'
          : 'Link do aplicativo revogado';
      await recordAudit(actionLabel, `${updated.appName} (/equipment/${updated.slug})`);
    },
    [recordAudit]
  );

  const handleDeleteScopedApp = useCallback(
    async (appId: string) => {
      const target = scopedApps.find((a) => a.id === appId);
      if (target) {
        markEx1200PrototypeDismissed(target.id, target.slug);
      }
      await deleteAppFromServer(appId);
      setScopedApps((prev) => {
        const next = prev.filter((a) => a.id !== appId);
        saveScopedAppsLocal(next);
        return next;
      });
      await recordAudit('App Mobile excluído', target?.appName || appId);
    },
    [scopedApps, recordAudit]
  );

  const handleLaunchApp = useCallback((pkg: ScopedAppPackage, previewMode = false) => {
    setLaunchedAppState({ pkg, previewMode });
    if (pkg.published || previewMode) {
      void fetchIsolatedAppBundle(pkg.slug, { preview: previewMode });
    }
    if (!previewMode && typeof window !== 'undefined' && window.history.pushState) {
      window.history.pushState(
        { appSlug: pkg.slug },
        '',
        `/equipment/${encodeURIComponent(pkg.slug)}`
      );
    }
  }, []);

  const handleExitLaunchedApp = useCallback(() => {
    setLaunchedAppState(null);
    if (typeof window !== 'undefined' && window.history.replaceState) {
      window.history.replaceState({}, '', '/');
    }
    document.title = appConfig.appName || 'LION MINING TRAINING';
  }, [appConfig.appName]);

  const handleOpenVisitorApp = useCallback((slugToOpen: string) => {
    const clean = slugToOpen.trim().toLowerCase();
    if (!clean) return;
    if (typeof window !== 'undefined' && window.history.pushState) {
      window.history.pushState(
        { appSlug: clean, visitorPortal: true },
        '',
        `/equipment/${encodeURIComponent(clean)}`
      );
    }
    setDirectIsolatedSlug(clean);
  }, []);

  const handleReturnToVisitorPortal = useCallback(() => {
    setDirectIsolatedSlug('');
    setIsolatedState({ status: 'loading' });
    setDetailContent(null);
    if (typeof window !== 'undefined' && window.history.replaceState) {
      window.history.replaceState({}, '', '/');
    }
    document.title = appConfig.appName || 'LION MINING TRAINING';
  }, [appConfig.appName]);

  const offlineCount = useMemo(
    () => authorizedContents.filter((c) => c.isOfflineAvailable).length,
    [authorizedContents]
  );
  const favoritesList = useMemo(
    () => authorizedContents.filter((c) => c.isFavorite),
    [authorizedContents]
  );

  // Branch A: Direct Isolated App Route (/apps/:slug or ?slug=...) — zero Central Platform UI or unscoped data
  if (directIsolatedSlug && !launchedAppState) {
    if (isolatedState.status === 'loading') {
      return (
        <div className="min-h-screen bg-[#0B1320] text-[#E9EDF2] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#131E2E] border border-[#2A394E] p-8 text-center space-y-3">
            <div className="flex justify-center">
              <LionLogo compact appName={appConfig.appName} accentColor={appConfig.accentColor} />
            </div>
            <p className="text-xs font-mono uppercase tracking-wider text-[#F28C28]">
              Carregando Ambiente Isolado
            </p>
            <p className="text-xs text-slate-300">
              Validando credenciais e pacote exclusivo do equipamento...
            </p>
          </div>
        </div>
      );
    }

    if (isolatedState.status === 'auth_required') {
      return (
        <div className="min-h-screen bg-[#0B1320] text-[#E9EDF2] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#131E2E] border border-[#2A394E] shadow-2xl overflow-hidden">
            <div className="bg-[#101B2D] border-b border-[#202A36] px-6 py-4 flex items-center justify-between gap-2">
              <LionLogo
                compact
                appName={isolatedState.appName || 'Aplicativo Exclusivo'}
                accentColor={appConfig.accentColor}
              />
              {isolatedState.publicationCode && (
                <span className="text-[10px] font-mono text-[#F28C28]">
                  {isolatedState.publicationCode}
                </span>
              )}
            </div>
            <div className="p-6 space-y-4">
              <div className="space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
                  APLICATIVO ISOLADO DO EQUIPAMENTO
                </span>
                <h1 className="font-display text-lg font-bold text-white">
                  {isolatedState.appName || 'Acesso Autorizado Necessário'}
                </h1>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {isolatedState.error ||
                    'Este aplicativo requer identificação sem senha via conta Google autorizada para aluno/visitante.'}
                </p>
              </div>

              {isolatedAuthError && (
                <p className="text-xs text-red-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {isolatedAuthError}
                </p>
              )}

              <button
                type="button"
                disabled={isolatedAuthLoading}
                onClick={async () => {
                  setIsolatedAuthError(null);
                  setIsolatedAuthLoading(true);
                  try {
                    const { idToken } = await signInWithGoogleForPlatform();
                    const { session: next } = await authenticateWithFirebaseIdToken(idToken);
                    setSession(next);
                    await loadIsolatedBundle(directIsolatedSlug);
                  } catch (err) {
                    await signOutFirebaseClient();
                    setIsolatedAuthError(
                      err instanceof Error ? err.message : 'Falha na autenticação Google.'
                    );
                  } finally {
                    setIsolatedAuthLoading(false);
                  }
                }}
                className="w-full min-h-[46px] rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isolatedAuthLoading ? 'Validando conta Google...' : 'Entrar com Google (Sem Senha)'}
              </button>

              {!canAccessCentralPlatform(session.role) && (
                <button
                  type="button"
                  onClick={handleReturnToVisitorPortal}
                  className="w-full min-h-[40px] rounded-xl border border-[#2A394E] text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  Voltar aos Apps Publicados
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (isolatedState.status === 'blocked' || !isolatedState.bundle) {
      return (
        <div className="min-h-screen bg-[#0B1320] text-[#E9EDF2] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#131E2E] border border-red-500/40 p-6 sm:p-8 space-y-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-400 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            {isolatedState.publicationCode && (
              <span className="text-[10px] font-mono text-red-300 block">
                {isolatedState.publicationCode}
              </span>
            )}
            <h1 className="font-display text-lg font-bold text-white">
              {isolatedState.code === 'APP_DRAFT'
                ? 'Aplicativo em Rascunho / Não Publicado'
                : isolatedState.code === 'APP_REVOKED'
                ? 'Aplicativo Despublicado / Revogado'
                : isolatedState.code === 'SCOPE_VIOLATION'
                ? 'Violação de Escopo Detectada'
                : isolatedState.code === 'APP_EXPIRED'
                ? 'Acesso ao Aplicativo Expirado'
                : 'Acesso Bloqueado'}
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              {isolatedState.error ||
                'Este aplicativo não está disponível para o equipamento ou usuário informado.'}
            </p>
            {session.authenticated && (
              <button
                type="button"
                onClick={async () => {
                  await handleLogout();
                  await loadIsolatedBundle(directIsolatedSlug);
                }}
                className="w-full min-h-[44px] rounded-xl bg-[#1B2738] hover:bg-[#233247] border border-[#2A394E] text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Trocar Conta / Sair
              </button>
            )}
            {canAccessCentralPlatform(session.role) && (
              <button
                type="button"
                onClick={handleReturnToVisitorPortal}
                className="w-full min-h-[40px] rounded-xl border border-[#2A394E] text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Voltar ao Painel Central
              </button>
            )}
          </div>
        </div>
      );
    }

    const bundle = isolatedState.bundle;
    return (
      <>
        <StandaloneMobileAppView
          pkg={bundle.app}
          equipmentList={bundle.equipment ? [bundle.equipment] : []}
          categories={bundle.categories}
          contents={bundle.contents}
          userRole={session.authenticated ? session.role : 'visitor'}
          actorName={session.authenticated ? session.name : 'Visitante'}
          isPreviewMode={false}
          deviceMode={deviceMode}
          onExitApp={() => {}}
          onBackToVisitorPortal={
            canAccessCentralPlatform(session.role) ? handleReturnToVisitorPortal : undefined
          }
          backButtonLabel="Painel Central"
          onUpdateEquipment={async () => {}}
          onOpenDetail={setDetailContent}
          onNotify={notify}
        />

        {detailContent && (
          <ContentDetailModal
            content={detailContent}
            canEdit={false}
            canDelete={false}
            canHide={false}
            onClose={() => setDetailContent(null)}
            onEdit={() => {}}
            onDelete={() => {}}
            onToggleHide={() => {}}
            onToggleOffline={() =>
              notify('Modo de consulta exclusivo deste aplicativo.', 'info')
            }
            onToggleFavorite={() => {}}
            onExportPdf={(c) => setPdfModalState({ open: true, scope: 'single', contentId: c.id })}
            onOpenQr={() => {}}
          />
        )}

        {pdfModalState.open && (
          <PdfExportModal
            contents={bundle.contents}
            equipmentList={bundle.equipment ? [bundle.equipment] : []}
            categories={bundle.categories}
            userName={session.authenticated ? session.name : 'Operador'}
            initialScope={pdfModalState.scope}
            initialContentId={pdfModalState.contentId}
            initialEquipmentModel={pdfModalState.equipmentModel}
            initialCategoryId={pdfModalState.categoryId}
            onClose={() => setPdfModalState({ open: false })}
            onNotify={notify}
          />
        )}

        <div className="fixed bottom-20 right-4 z-[70] flex flex-col gap-2 max-w-sm pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2 ${
                t.type === 'success'
                  ? 'bg-[#101B2D] text-white border-emerald-500'
                  : t.type === 'error'
                  ? 'bg-red-900 text-white border-red-400'
                  : 'bg-[#202A36] text-white border-[#F28C28]'
              }`}
            >
              <span className="leading-snug">{t.text}</span>
            </div>
          ))}
        </div>
      </>
    );
  }

  // Branch B Gate: Central Platform is PRIVATE and strictly exclusive to ADMINISTRADOR and INSTRUTOR
  if (!launchedAppState) {
    if (loadingAuth) {
      return (
        <div className="min-h-screen bg-[#0B1320] text-[#E9EDF2] flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#131E2E] border border-[#2A394E] p-8 text-center space-y-3">
            <div className="flex justify-center">
              <LionLogo compact appName={appConfig.appName} accentColor={appConfig.accentColor} />
            </div>
            <p className="text-xs font-mono text-slate-300">
              Verificando política de segurança da plataforma central...
            </p>
          </div>
        </div>
      );
    }

    if (!session.authenticated || !canAccessCentralPlatform(session.role)) {
      return (
        <CentralAuthGate
          authStatus={authStatus}
          session={session}
          appName={appConfig.appName}
          logoUrl={appConfig.logoImage}
          accentColor={appConfig.accentColor}
          onAuthenticated={(nextSession) => {
            setSession(nextSession);
            setAuthStatus((prev) =>
              prev ? { ...prev, hasAdmin: true } : prev
            );
          }}
          onLogout={handleLogout}
          onOpenVisitorApp={handleOpenVisitorApp}
        />
      );
    }
  }

  if (launchedAppState) {
    return (
      <>
        <StandaloneMobileAppView
          pkg={launchedAppState.pkg}
          equipmentList={equipmentList}
          categories={categories}
          contents={authorizedContents}
          userRole={session.role}
          actorName={session.name}
          isPreviewMode={launchedAppState.previewMode}
          deviceMode={deviceMode}
          onExitApp={handleExitLaunchedApp}
          onBackToVisitorPortal={handleExitLaunchedApp}
          backButtonLabel="Painel Central"
          onUpdateEquipment={async (eq, auditAction) => {
            await saveEquipmentLocal(eq);
            setEquipmentList((prev) => prev.map((item) => (item.id === eq.id ? eq : item)));
            if (selectedEquipment?.id === eq.id) setSelectedEquipment(eq);
            await enqueueSync('equipment', 'upsert', eq.id, eq);
            await recordAudit(auditAction || 'Atualizado via App Mobile', `${eq.manufacturer} ${eq.model}`);
          }}
          onOpenDetail={setDetailContent}
          onNotify={notify}
          onAccessTracked={(log, nextCount) => {
            setAppAccessLogs((prev) => {
              const next = [log, ...prev].slice(0, 300);
              saveAppAccessLogsLocal(next);
              return next;
            });
            setScopedApps((prev) => {
              const next = prev.map((a) =>
                a.id === log.appId
                  ? {
                      ...a,
                      accessCount: typeof nextCount === 'number' ? nextCount : (a.accessCount || 0) + 1,
                      lastAccessedAt: log.accessedAt,
                    }
                  : a
              );
              saveScopedAppsLocal(next);
              return next;
            });
          }}
        />

        {detailContent && (
          <ContentDetailModal
            content={detailContent}
            canEdit={perms.canEditContent}
            canDelete={perms.canDeleteContent}
            canHide={perms.canHideContent}
            onClose={() => setDetailContent(null)}
            onEdit={(c) => {
              setEditingContent(c);
              setDetailContent(null);
              setFormOpen(true);
            }}
            onQuickUpdateImages={handleQuickUpdateContentImages}
            onOpenAiImageStudio={(initialImg, onApply) =>
              setImageStudioState({ open: true, initialImage: initialImg, onApply })
            }
            onDelete={handleDeleteContent}
            onToggleHide={handleToggleHideContent}
            onToggleOffline={handleToggleOffline}
            onToggleFavorite={handleToggleFavorite}
            onExportPdf={(c) =>
              setPdfModalState({ open: true, scope: 'single', contentId: c.id })
            }
            onOpenQr={(c) => setQrModalState({ open: true, content: c })}
          />
        )}

        <div className="fixed bottom-20 right-4 z-[70] flex flex-col gap-2 max-w-sm pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2 ${
                t.type === 'success'
                  ? 'bg-[#101B2D] text-white border-emerald-500'
                  : t.type === 'error'
                  ? 'bg-red-900 text-white border-red-400'
                  : 'bg-[#202A36] text-white border-[#F28C28]'
              }`}
            >
              <span className="leading-snug">{t.text}</span>
            </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col bg-[#E9EDF2] dark:bg-[#0B1320] text-[#101B2D] dark:text-[#E9EDF2] transition-colors duration-200 ${
        isMobileLayout ? 'pb-20' : 'pb-0'
      } ${
        deviceMode === 'mobile'
          ? 'lg:max-w-[460px] lg:mx-auto lg:border-x lg:border-slate-300 dark:lg:border-[#2A394E] lg:shadow-2xl'
          : ''
      }`}
    >
      {/* Strict 3-Zone Top Bar */}
      <header
        className={`sticky top-0 z-40 h-14 bg-[#101B2D] dark:bg-[#0E1726] text-white border-b border-[#202A36] dark:border-[#223044] px-3 sm:px-4 ${
          isMobileLayout ? '' : 'lg:px-8'
        } flex items-center justify-between gap-3 sm:gap-6`}
      >
        <button
          type="button"
          onClick={() => {
            setActiveTab('dashboard');
            setSelectedEquipment(null);
          }}
          className="cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F28C28] rounded min-w-0"
        >
          <LionLogo
            compact
            appName={appConfig.appName}
            customLogoUrl={appConfig.logoImage}
            accentColor={appConfig.accentColor}
          />
        </button>

        {!isMobileLayout && (
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
            {[
              { id: 'dashboard', label: 'Dashboard' },
              { id: 'library', label: 'Biblioteca' },
              { id: 'equipment', label: 'Equipamentos' },
              { id: 'app_builder', label: 'App Builder' },
              { id: 'tools', label: 'Ferramentas' },
              { id: 'system', label: 'Sistema' },
            ].map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => {
                  setActiveTab(nav.id as NavTab);
                  setSelectedEquipment(null);
                }}
                style={activeTab === nav.id ? { borderColor: appConfig.accentColor } : undefined}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeTab === nav.id
                    ? 'text-white font-semibold'
                    : 'border-transparent hover:text-white'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>
        )}

        <div className="shrink-0">
          {perms.canCreateContent ? (
            <button
              type="button"
              onClick={() => {
                setEditingContent(null);
                setFormOpen(true);
              }}
              style={{ backgroundColor: appConfig.accentColor }}
              className="px-3.5 sm:px-4 py-2 min-h-[44px] rounded-lg hover:brightness-95 text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              <Plus className="w-4 h-4" />
              <span className="sm:hidden">Novo</span>
              <span className="hidden sm:inline">Adicionar Conteúdo</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setQrModalState({ open: true, content: null })}
              style={{ backgroundColor: appConfig.accentColor }}
              className="px-3.5 sm:px-4 py-2 min-h-[44px] rounded-lg hover:brightness-95 text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              <QrCode className="w-4 h-4" />
              <span className="sm:hidden">QR</span>
              <span className="hidden sm:inline">Ler QR Code</span>
            </button>
          )}
        </div>
      </header>

      {/* Workspace Operational Sub-Toolbar (Search + Device Mode + Connection/Sync + Role + PWA) */}
      <div
        className={`bg-white dark:bg-[#131E2E] border-b border-slate-200 dark:border-[#2A394E] px-3 sm:px-4 ${
          isMobileLayout ? '' : 'lg:px-8'
        } py-3`}
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {/* Smart Search Input (16px on mobile prevents iOS zoom) */}
          <div className="relative flex-1 min-w-[210px] max-w-xl">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#7C90AB] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab === 'dashboard' && e.target.value.trim().length > 1) {
                  setActiveTab('library');
                }
              }}
              placeholder="Pesquisar equipamento, sistema, fabricante..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-lg bg-[#E9EDF2]/70 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] placeholder:text-slate-500 dark:placeholder:text-[#7C90AB] focus:bg-white dark:focus:bg-[#202A36] focus:border-[#F28C28] focus:outline-none"
            />
          </div>

          {/* 1-Tap Device Switcher, Connectivity, Sync & Role Controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Celular / Auto / PC Mode Switcher */}
            <div
              role="group"
              aria-label="Modo de exibição Celular ou Computador"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]"
            >
              <button
                type="button"
                onClick={() => handleChangeDeviceMode('mobile')}
                title="Modo Celular (uma mão)"
                className={`px-2.5 py-2 min-h-[40px] rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  deviceMode === 'mobile'
                    ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                    : 'text-slate-600 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Celular</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeDeviceMode('auto')}
                title="Detecção automática pela largura da tela"
                className={`px-2 py-2 min-h-[40px] rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                  deviceMode === 'auto'
                    ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                    : 'text-slate-600 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-white'
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => handleChangeDeviceMode('desktop')}
                title="Modo Computador (tela ampla)"
                className={`px-2.5 py-2 min-h-[40px] rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  deviceMode === 'desktop'
                    ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                    : 'text-slate-600 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-white'
                }`}
              >
                <Laptop className="w-3.5 h-3.5" />
                <span>PC</span>
              </button>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg border font-semibold ${
                isOnline
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
              }`}
            >
              {isOnline ? (
                <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <CloudOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              <span>{isOnline ? 'Online' : 'Offline'}</span>
              <span aria-hidden="true">·</span>
              {syncQueue.length === 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Sincronizado
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleSyncNow}
                  disabled={!isOnline || isSyncing}
                  className="underline text-amber-900 dark:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                  {syncQueue.length} pendente{syncQueue.length === 1 ? '' : 's'}
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs">
              <Shield className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
              <div className="leading-tight min-w-0">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block truncate max-w-[130px]">
                  {session.name}
                </span>
                <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-[#9FB0C7]">
                  {session.role === 'admin' ? 'Administrador' : 'Instrutor'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Encerrar sessão"
                className="ml-1 px-2 py-1 rounded-md bg-slate-200/80 dark:bg-[#202A36] hover:bg-red-500 hover:text-white text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <LogOut className="w-3 h-3" />
                Sair
              </button>
            </div>

            <PWAInstallButton />
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-3 sm:px-4 ${
          isMobileLayout ? '' : 'lg:px-8'
        } py-4 sm:py-6`}
      >
        {activeScopedAppBanner && (
          <div className="mb-4 rounded-2xl bg-[#101B2D] text-white border border-[#F28C28]/50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#F28C28] text-[#101B2D] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] block">
                  {activeScopedAppBanner.scopeType === 'equipment'
                    ? 'App Dedicado do Equipamento'
                    : 'App Dedicado da Categoria'}
                  {activeScopedAppBanner.selectedEquipmentData
                    ? ` · ${countSelectedEquipmentDataItems(activeScopedAppBanner.selectedEquipmentData)} dado(s)`
                    : ''}
                  {activeScopedAppBanner.selectedContentIds?.length
                    ? ` · ${activeScopedAppBanner.selectedContentIds.length} arquivo(s)`
                    : ''}
                </span>
                <p className="font-display font-bold text-sm truncate">
                  {activeScopedAppBanner.appName}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (isInstallable) {
                    const ok = await installPwaPrompt();
                    if (ok) {
                      notify(`App "${activeScopedAppBanner.shortName}" instalado!`, 'success');
                      return;
                    }
                  }
                  setShowScopedInstallHint((v) => !v);
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Instalar no Celular
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveScopedAppBanner(null);
                  setShowScopedInstallHint(false);
                  if (window.history.replaceState) {
                    window.history.replaceState({}, '', '/');
                  }
                }}
                className="min-h-[40px] px-3 py-2 rounded-lg bg-[#202A36] hover:bg-[#2A394E] text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Plataforma Completa
              </button>
            </div>

            {showScopedInstallHint && (
              <div className="w-full pt-2 border-t border-white/10 text-xs text-slate-200">
                {isIOS
                  ? 'No Safari (iPhone/iPad): toque em Compartilhar e depois em "Adicionar à Tela de Início".'
                  : 'No Android (Chrome/Edge): toque no menu ⋮ do navegador e selecione "Instalar aplicativo" ou "Adicionar à tela inicial".'}
              </div>
            )}
          </div>
        )}

        {loadingDb ? (
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 sm:p-12 max-w-xl mx-auto text-center space-y-5">
            <div className="w-12 h-12 rounded-xl bg-[#101B2D] dark:bg-[#1B2738] text-[#F28C28] flex items-center justify-center mx-auto">
              <RefreshCw className="w-6 h-6 animate-spin" />
            </div>
            <div className="space-y-1.5">
              <p className="font-display text-base font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                {LIBRARY_STATUS_LABELS[libraryStatus]}
              </p>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Validando armazenamento local IndexedDB e consultando dados centrais no GitHub.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
              <div
                className={`p-2 rounded-lg border ${
                  libraryStatus === 'initializing'
                    ? 'border-[#F28C28] bg-amber-50/70 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]'
                    : 'border-emerald-300 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                1. IndexedDB
              </div>
              <div
                className={`p-2 rounded-lg border ${
                  libraryStatus === 'connecting_github'
                    ? 'border-[#F28C28] bg-amber-50/70 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]'
                    : libraryStatus === 'syncing'
                    ? 'border-emerald-300 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-[#2A394E] text-slate-400'
                }`}
              >
                2. GitHub API
              </div>
              <div
                className={`p-2 rounded-lg border ${
                  libraryStatus === 'syncing'
                    ? 'border-[#F28C28] bg-amber-50/70 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]'
                    : 'border-slate-200 dark:border-[#2A394E] text-slate-400'
                }`}
              >
                3. Cache Local
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleRetryLibrary}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#F28C28]" />
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoadingDb(false);
                  setLibraryStatus('offline_cache');
                }}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold cursor-pointer"
              >
                Continuar offline
              </button>
            </div>
          </div>
        ) : activeTab === 'dashboard' ? (
          <div className="space-y-6 sm:space-y-8">
            {(libraryStatus === 'auth_error' ||
              libraryStatus === 'connection_error' ||
              libraryStatus === 'read_error' ||
              libraryStatus === 'sync_failed') && (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                      {LIBRARY_STATUS_LABELS[libraryStatus]}
                    </p>
                    <p className="text-slate-600 dark:text-[#9FB0C7] truncate sm:whitespace-normal">
                      {libraryError || 'Falha ao consultar repositório central. Operando com cache local.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRetryLibrary}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#101B2D] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#F28C28]" />
                    Tentar novamente
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('library')}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-semibold text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer"
                  >
                    Ver Status
                  </button>
                </div>
              </div>
            )}
            {/* Hero Industrial Banner (Admin Customizable) */}
            <section className="relative rounded-2xl overflow-hidden bg-[#101B2D] dark:bg-[#131E2E] text-white border border-[#202A36] dark:border-[#2A394E]">
              <div
                className={`grid ${
                  isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'
                } items-stretch`}
              >
                <div
                  className={`${
                    isMobileLayout ? 'p-5' : 'lg:col-span-7 p-6 sm:p-8 lg:p-10'
                  } flex flex-col justify-between gap-5 z-10`}
                >
                  <div>
                    <p
                      className="text-[11px] sm:text-xs font-mono uppercase tracking-wider"
                      style={{ color: appConfig.accentColor }}
                    >
                      {appConfig.tagline}
                    </p>
                    <h1
                      className={`font-display ${
                        isMobileLayout ? 'text-2xl' : 'text-2xl sm:text-4xl'
                      } font-bold leading-tight mt-2 text-balance`}
                    >
                      {appConfig.heroTitle}
                    </h1>
                    <p className="text-sm sm:text-base text-slate-300 mt-3 max-w-xl leading-relaxed">
                      {appConfig.heroSubtitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('library')}
                      style={{ backgroundColor: appConfig.accentColor }}
                      className="px-4 sm:px-5 py-2.5 min-h-[44px] rounded-lg hover:brightness-95 text-[#101B2D] text-xs font-bold cursor-pointer transition"
                    >
                      Explorar Biblioteca Técnica
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('app_builder')}
                      className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#202A36] hover:bg-[#2c3949] text-white text-xs font-semibold inline-flex items-center gap-2 border border-[#F28C28]/40 cursor-pointer"
                    >
                      <Smartphone className="w-4 h-4" style={{ color: appConfig.accentColor }} />
                      App Builder Mobile
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrModalState({ open: true, content: null })}
                      className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#202A36] hover:bg-[#2c3949] text-white text-xs font-semibold inline-flex items-center gap-2 border border-white/10 cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" style={{ color: appConfig.accentColor }} />
                      Ler QR Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setPdfModalState({ open: true, scope: 'library' })}
                      className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#202A36] hover:bg-[#2c3949] text-white text-xs font-semibold inline-flex items-center gap-2 border border-white/10 cursor-pointer"
                    >
                      <FileText className="w-4 h-4" style={{ color: appConfig.accentColor }} />
                      Gerar PDF
                    </button>
                  </div>
                </div>

                <div
                  className={
                    isMobileLayout
                      ? 'relative min-h-[190px]'
                      : 'lg:col-span-5 relative min-h-[220px] lg:min-h-full'
                  }
                >
                  <img
                    src={appConfig.heroImage || HERO_MINING_IMAGE}
                    alt="Frota de escavadeira e caminhão fora-de-estrada em operação de lavra"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const img = e.currentTarget as HTMLImageElement;
                      if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                    }}
                    className={`w-full h-full object-cover ${
                      isMobileLayout ? '' : 'lg:absolute lg:inset-0'
                    }`}
                  />
                  <div
                    className={`absolute inset-0 bg-gradient-to-t ${
                      isMobileLayout ? '' : 'lg:bg-gradient-to-r'
                    } from-[#101B2D] via-[#101B2D]/40 to-transparent`}
                  />
                </div>
              </div>

              {/* 4-Column Operational Metrics Strip */}
              <div
                className={`grid grid-cols-2 ${
                  isMobileLayout ? '' : 'lg:grid-cols-4'
                } border-t border-[#202A36] bg-[#142033] divide-y ${
                  isMobileLayout ? '' : 'lg:divide-y-0 lg:divide-x'
                } divide-[#202A36]`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab('library')}
                  className="p-4 text-left hover:bg-[#202A36]/60 transition-colors cursor-pointer min-h-[72px]"
                >
                  <span className="text-xs text-slate-400 block">Biblioteca de Treinamentos</span>
                  <span className="font-mono text-2xl font-bold text-white mt-0.5 block">
                    {authorizedContents.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('equipment')}
                  className="p-4 text-left hover:bg-[#202A36]/60 transition-colors cursor-pointer min-h-[72px]"
                >
                  <span className="text-xs text-slate-400 block">Equipamentos Cadastrados</span>
                  <span className="font-mono text-2xl font-bold text-white mt-0.5 block">
                    {visibleEquipmentList.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOnlyOfflineFilter(true);
                    setActiveTab('library');
                  }}
                  className="p-4 text-left hover:bg-[#202A36]/60 transition-colors cursor-pointer min-h-[72px]"
                >
                  <span className="text-xs text-slate-400 block">Disponíveis Offline</span>
                  <span className="font-mono text-2xl font-bold text-emerald-400 mt-0.5 block">
                    {offlineCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOnlyFavoritesFilter(true);
                    setActiveTab('library');
                  }}
                  className="p-4 text-left hover:bg-[#202A36]/60 transition-colors cursor-pointer min-h-[72px]"
                >
                  <span className="text-xs text-slate-400 block">Conteúdos Favoritos</span>
                  <span
                    className="font-mono text-2xl font-bold mt-0.5 block"
                    style={{ color: appConfig.accentColor }}
                  >
                    {favoritesList.length}
                  </span>
                </button>
              </div>
            </section>

            {/* Visible Technical Categories Grid */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Categorias Técnicas
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Selecione uma área para filtrar os treinamentos
                  </span>
                </div>

                {perms.canHideCategory && hiddenCategoryCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHiddenCategories((v) => !v)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {showHiddenCategories ? (
                      <EyeOff className="w-3.5 h-3.5 text-[#F28C28]" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
                    )}
                    {showHiddenCategories
                      ? 'Ocultar categorias ocultas'
                      : `Categorias ocultas (${hiddenCategoryCount})`}
                  </button>
                )}
              </div>

              <div
                className={`grid grid-cols-1 ${
                  isMobileLayout ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'
                } gap-3`}
              >
                {dashboardCategories.map((cat) => {
                  const Icon = getCategoryIcon(cat.iconKey);
                  const count = authorizedContents.filter((c) => c.categoryId === cat.id).length;
                  return (
                    <div
                      key={cat.id}
                      className={`rounded-xl border transition-all flex items-stretch overflow-hidden group min-h-[68px] ${
                        cat.hidden
                          ? 'bg-slate-100/80 dark:bg-[#0E1726] border-dashed border-amber-400/70 dark:border-amber-700/60 opacity-75'
                          : 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategoryFilter(cat.id);
                          setActiveTab('library');
                        }}
                        className="flex-1 p-3.5 sm:p-4 text-left flex items-start gap-3 cursor-pointer min-w-0"
                      >
                        <div className="w-10 h-10 rounded-lg bg-[#101B2D] dark:bg-[#1B2738] text-[#F28C28] flex items-center justify-center shrink-0 group-hover:bg-[#F28C28] group-hover:text-[#101B2D] transition-colors">
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display font-semibold text-sm text-[#101B2D] dark:text-[#E9EDF2] truncate">
                            {cat.name}
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] mt-0.5 font-mono">
                            {cat.hidden ? 'Oculta (Admin)' : `${count} módulo${count === 1 ? '' : 's'}`}
                          </p>
                        </div>
                      </button>

                      {perms.canGenerateScopedApp && !cat.hidden && (
                        <button
                          type="button"
                          onClick={() =>
                            setAppGeneratorState({
                              open: true,
                              scopeType: 'category',
                              targetId: cat.id,
                            })
                          }
                          title="Gerar e Compartilhar App da Categoria (Admin)"
                          aria-label={`Gerar App para categoria ${cat.name}`}
                          className="px-2.5 min-w-[44px] border-l border-slate-100 dark:border-[#202A36] text-slate-500 dark:text-[#9FB0C7] hover:text-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#1B2738] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Smartphone className="w-4 h-4" />
                        </button>
                      )}

                      {perms.canHideCategory && (
                        <button
                          type="button"
                          onClick={() => handleUpdateCategory({ ...cat, hidden: !cat.hidden })}
                          title={cat.hidden ? 'Exibir categoria (Admin)' : 'Ocultar categoria (Admin)'}
                          aria-label={cat.hidden ? `Exibir categoria ${cat.name}` : `Ocultar categoria ${cat.name}`}
                          className={`px-3 min-w-[44px] border-l flex items-center justify-center transition-colors cursor-pointer ${
                            cat.hidden
                              ? 'border-amber-300/60 dark:border-amber-800/60 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                              : 'border-slate-100 dark:border-[#202A36] text-slate-400 dark:text-[#7C90AB] hover:text-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#1B2738]'
                          }`}
                        >
                          {cat.hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Visible Equipment Only (excludes hidden equipment) */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Equipamentos Ativos da Frota ({visibleEquipmentList.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Exibindo somente equipamentos visíveis e liberados para operação e estudo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('equipment')}
                  className="text-xs font-semibold text-[#F28C28] hover:underline cursor-pointer min-h-[36px] px-2"
                >
                  Ver frota completa
                </button>
              </div>

              {visibleEquipmentList.length === 0 ? (
                <div className="bg-white dark:bg-[#131E2E] rounded-xl border border-slate-200 dark:border-[#2A394E] p-6 text-center text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Nenhum equipamento visível no momento.
                </div>
              ) : (
                <div
                  className={`grid ${
                    isMobileLayout
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                  } gap-4`}
                >
                  {visibleEquipmentList.map((eq) => {
                    const count = authorizedContents.filter(
                      (c) =>
                        c.manufacturer.trim().toLowerCase() === eq.manufacturer.trim().toLowerCase() &&
                        c.equipmentModel.trim().toLowerCase() === eq.model.trim().toLowerCase()
                    ).length;

                    return (
                      <div
                        key={eq.id}
                        className="group bg-white dark:bg-[#131E2E] rounded-xl border border-slate-200 dark:border-[#2A394E] overflow-hidden hover:border-[#F28C28] transition-all flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEquipment(eq);
                            setActiveTab('equipment');
                          }}
                          className="text-left flex-1 flex flex-col cursor-pointer"
                        >
                          <div className="relative h-32 w-full bg-[#101B2D] overflow-hidden">
                            <img
                              src={eq.image || HERO_MINING_IMAGE}
                              alt={`${eq.manufacturer} ${eq.model}`}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement;
                                if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                              }}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#101B2D]/85 via-transparent to-transparent" />
                            <span className="absolute bottom-2 left-3 text-[11px] font-mono font-bold text-[#F28C28]">
                              {eq.manufacturer}
                            </span>
                            <span className="absolute bottom-2 right-3 font-mono text-xs font-bold text-white">
                              {eq.model}
                            </span>
                          </div>
                          <div className="p-3.5 space-y-1 flex-1">
                            <p className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                              {eq.category}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7]">
                              {count} treinamento{count === 1 ? '' : 's'}
                            </p>
                          </div>
                        </button>

                        {(perms.canGenerateScopedApp || perms.canHideEquipment) && (
                          <div className="px-3.5 pb-3 pt-1.5 border-t border-slate-100 dark:border-[#202A36] flex items-center justify-between gap-2">
                            {perms.canGenerateScopedApp && (
                              <button
                                type="button"
                                onClick={() =>
                                  setAppGeneratorState({
                                    open: true,
                                    scopeType: 'equipment',
                                    targetId: eq.id,
                                  })
                                }
                                title="Gerar e Compartilhar App deste Equipamento (Admin)"
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold hover:bg-[#202A36] dark:hover:bg-[#2A394E] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Smartphone className="w-3.5 h-3.5 text-[#F28C28]" />
                                Gerar App
                              </button>
                            )}
                            {perms.canHideEquipment && (
                              <button
                                type="button"
                                onClick={() => handleToggleHideEquipment(eq)}
                                title="Ocultar equipamento (Admin)"
                                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] hover:border-[#F28C28] hover:text-[#F28C28] inline-flex items-center gap-1 ml-auto cursor-pointer"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                Ocultar
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Latest Added Contents */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                  Últimos Conteúdos Adicionados
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('library')}
                  className="text-xs font-semibold text-[#F28C28] hover:underline cursor-pointer min-h-[36px] px-2"
                >
                  Ver toda biblioteca
                </button>
              </div>

              {authorizedContents.length === 0 ? (
                <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                    Nenhum manual ou conteúdo cadastrado ainda na biblioteca.
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7] max-w-md mx-auto">
                    Adicione manuais com links do Google Drive, PDFs offline ou QR Codes para começar a montar os pacotes dos equipamentos.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {perms.canCreateContent ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingContent(null);
                          setFormOpen(true);
                        }}
                        style={{ backgroundColor: appConfig.accentColor }}
                        className="min-h-[44px] px-4 py-2 rounded-lg text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Adicionar Primeiro Conteúdo / Manual
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setQrModalState({ open: true, content: null })}
                        style={{ backgroundColor: appConfig.accentColor }}
                        className="min-h-[44px] px-4 py-2 rounded-lg text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" />
                        Ler QR Code
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  className={`grid ${
                    isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                  } gap-4`}
                >
                  {authorizedContents.slice(0, 6).map((item) => (
                    <ContentCard
                      key={item.id}
                      content={item}
                      canEdit={perms.canEditContent}
                      canHide={perms.canHideContent}
                      onQuickEdit={(c) => {
                        setEditingContent(c);
                        setFormOpen(true);
                      }}
                      onDuplicate={perms.canCreateContent ? handleDuplicateContent : undefined}
                      onToggleHide={handleToggleHideContent}
                      onOpenDetail={setDetailContent}
                      onAccessUrl={handleAccessUrl}
                      onOpenQr={(c) => setQrModalState({ open: true, content: c })}
                      onExportPdf={(c) =>
                        setPdfModalState({ open: true, scope: 'single', contentId: c.id })
                      }
                      onToggleOffline={handleToggleOffline}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Favorites Strip if any */}
            {favoritesList.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <Star className="w-4 h-4 fill-[#F28C28] text-[#F28C28]" />
                  <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Conteúdos Favoritos
                  </h2>
                </div>
                <div
                  className={`grid ${
                    isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                  } gap-4`}
                >
                  {favoritesList.slice(0, 3).map((item) => (
                    <ContentCard
                      key={`fav-${item.id}`}
                      content={item}
                      canEdit={perms.canEditContent}
                      canHide={perms.canHideContent}
                      onQuickEdit={(c) => {
                        setEditingContent(c);
                        setFormOpen(true);
                      }}
                      onDuplicate={perms.canCreateContent ? handleDuplicateContent : undefined}
                      onToggleHide={handleToggleHideContent}
                      onOpenDetail={setDetailContent}
                      onAccessUrl={handleAccessUrl}
                      onOpenQr={(c) => setQrModalState({ open: true, content: c })}
                      onExportPdf={(c) =>
                        setPdfModalState({ open: true, scope: 'single', contentId: c.id })
                      }
                      onToggleOffline={handleToggleOffline}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : activeTab === 'library' ? (
          <div className="space-y-5">
            <TechnicalLibraryStatusPanel
              status={libraryStatus}
              origin={libraryOrigin}
              isOnline={isOnline}
              isSyncing={isSyncing}
              isRefreshing={isRefreshingLibrary}
              pendingCount={syncQueue.length}
              lastSyncedAt={lastSyncedAt}
              errorMessage={libraryError}
              counts={liveLibraryCounts}
              github={libraryGitHubState}
              onlyDocumentsActive={onlyDocumentsFilter}
              onRefreshLibrary={handleRefreshLibrary}
              onSyncNow={handleSyncNow}
              onRetry={handleRetryLibrary}
              onConsultEquipment={() => setActiveTab('equipment')}
              onConsultDocuments={() => setOnlyDocumentsFilter((v) => !v)}
            />

            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Biblioteca Técnica ({searchResults.length})
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Pesquisa inteligente online e offline por equipamento, fabricante, categoria e documentos técnicos.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPdfModalState({
                        open: true,
                        scope: selectedCategoryFilter !== 'all' ? 'category' : 'library',
                        categoryId: selectedCategoryFilter !== 'all' ? selectedCategoryFilter : undefined,
                      })
                    }
                    className="px-4 py-2 min-h-[44px] rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold hover:bg-[#202A36] dark:hover:bg-[#2A394E] inline-flex items-center gap-1.5 border border-transparent dark:border-[#2A394E] cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-[#F28C28]" />
                    Gerar PDF
                  </button>

                  {perms.canCreateContent && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingContent(null);
                        setFormOpen(true);
                      }}
                      style={{ backgroundColor: appConfig.accentColor }}
                      className="px-4 py-2 min-h-[44px] rounded-lg text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Adicionar Conteúdo
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Controls (44px touch targets) */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-[#202A36]">
                <select
                  value={selectedManufacturerFilter}
                  onChange={(e) => setSelectedManufacturerFilter(e.target.value)}
                  className="px-3 py-2 min-h-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-base sm:text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]"
                >
                  <option value="all">Todos os Fabricantes</option>
                  {manufacturers.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedCategoryFilter}
                  onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                  className="px-3 py-2 min-h-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-base sm:text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]"
                >
                  <option value="all">Todas as Categorias</option>
                  {visibleCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setOnlyOfflineFilter((v) => !v)}
                  className={`px-3.5 py-2 min-h-[44px] rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    onlyOfflineFilter
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Somente Offline
                </button>

                <button
                  type="button"
                  onClick={() => setOnlyFavoritesFilter((v) => !v)}
                  className={`px-3.5 py-2 min-h-[44px] rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    onlyFavoritesFilter
                      ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" />
                  Favoritos
                </button>

                <button
                  type="button"
                  onClick={() => setOnlyDocumentsFilter((v) => !v)}
                  className={`px-3.5 py-2 min-h-[44px] rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    onlyDocumentsFilter
                      ? 'bg-[#101B2D] text-white border-[#F28C28]'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-[#F28C28]" />
                  Com Documentos
                </button>

                {(selectedCategoryFilter !== 'all' ||
                  selectedManufacturerFilter !== 'all' ||
                  onlyOfflineFilter ||
                  onlyFavoritesFilter ||
                  onlyDocumentsFilter ||
                  searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategoryFilter('all');
                      setSelectedManufacturerFilter('all');
                      setOnlyOfflineFilter(false);
                      setOnlyFavoritesFilter(false);
                      setOnlyDocumentsFilter(false);
                      setSearchQuery('');
                    }}
                    className="px-3 py-2 min-h-[44px] text-xs font-semibold text-[#F28C28] hover:underline cursor-pointer"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            </div>

            {searchResults.length === 0 ? (
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-10 text-center space-y-3">
                <p className="text-sm font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  Nenhum conteúdo encontrado para os filtros aplicados.
                </p>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Tente pesquisar por modelo (ex: EX1200-7) ou tema (ex: Hidráulica).
                </p>
              </div>
            ) : (
              <div
                className={`grid ${
                  isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                } gap-4`}
              >
                {searchResults.map((item) => (
                  <ContentCard
                    key={item.id}
                    content={item}
                    canEdit={perms.canEditContent}
                    canHide={perms.canHideContent}
                    onQuickEdit={(c) => {
                      setEditingContent(c);
                      setFormOpen(true);
                    }}
                    onToggleHide={handleToggleHideContent}
                    onDuplicate={perms.canCreateContent ? handleDuplicateContent : undefined}
                    onOpenDetail={setDetailContent}
                    onAccessUrl={handleAccessUrl}
                    onOpenQr={(c) => setQrModalState({ open: true, content: c })}
                    onExportPdf={(c) =>
                      setPdfModalState({ open: true, scope: 'single', contentId: c.id })
                    }
                    onToggleOffline={handleToggleOffline}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'equipment' ? (
          selectedEquipment ? (
            <EquipmentDetailView
              equipment={selectedEquipment}
              allEquipments={equipmentList}
              onSelectEquipmentById={(eqId) => {
                const found = equipmentList.find((item) => item.id === eqId);
                if (found) setSelectedEquipment(found);
              }}
              contents={scopedAuthorizedContents}
              canCreate={perms.canCreateContent}
              canManageEquipment={perms.canManageEquipment}
              canEditContent={perms.canEditContent}
              canHideContent={perms.canHideContent}
              canGenerateApp={perms.canGenerateScopedApp}
              userRole={session.role}
              actorName={session.name}
              deviceMode={deviceMode}
              scopedApps={scopedApps}
              scopedEquipmentData={
                activeScopedAppBanner?.scopeType === 'equipment' &&
                activeScopedAppBanner.targetId === selectedEquipment.id
                  ? activeScopedAppBanner.selectedEquipmentData
                  : undefined
              }
              onQuickEditContent={(c) => {
                setEditingContent(c);
                setFormOpen(true);
              }}
              onToggleHideContent={handleToggleHideContent}
              onDuplicateContent={handleDuplicateContent}
              onGenerateApp={(eq, selectedIds, selectedEqData) =>
                setAppGeneratorState({
                  open: true,
                  scopeType: 'equipment',
                  targetId: eq.id,
                  selectedContentIds: selectedIds,
                  selectedEquipmentData: selectedEqData,
                })
              }
              onBack={() => setSelectedEquipment(null)}
              onEditEquipment={(eq) => {
                setEditingEquipment(eq);
                setEquipmentFormOpen(true);
              }}
              onUpdateEquipment={async (eq, auditAction) => {
                await saveEquipmentLocal(eq);
                setEquipmentList((prev) => prev.map((item) => (item.id === eq.id ? eq : item)));
                setSelectedEquipment(eq);
                await enqueueSync('equipment', 'upsert', eq.id, eq);
                await recordAudit(auditAction || 'Modelo 3D atualizado', `${eq.manufacturer} ${eq.model}`);
              }}
              onNotify={notify}
              onAddContentForEquipment={(eq, defaultCategoryId) => {
                const catId = defaultCategoryId || 'cat-manuais';
                const matchedCat = categories.find((c) => c.id === catId);
                setEditingContent({
                  id: '',
                  title: '',
                  description: '',
                  manufacturer: eq.manufacturer,
                  equipmentModel: eq.model,
                  categoryId: catId,
                  categoryName: matchedCat?.name || 'Manuais Técnicos',
                  subcategory: '',
                  url: '',
                  linkOpenMode: 'external',
                  coverImage: eq.image,
                  relatedImage: '',
                  qrCodeImage: '',
                  qrCodePayload: '',
                  videoUrl: '',
                  keywords: [eq.manufacturer, eq.model],
                  attachments: [],
                  isFavorite: false,
                  isOfflineAvailable: true,
                  accessLevel: 'public',
                  createdBy: session.name,
                  createdByRole: session.role,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                  syncStatus: 'pending',
                });
                setFormOpen(true);
              }}
              onExportEquipmentPdf={(eq) =>
                setPdfModalState({ open: true, scope: 'equipment', equipmentModel: eq.model })
              }
              onOpenDetail={setDetailContent}
              onAccessUrl={handleAccessUrl}
              onOpenQr={(c) => setQrModalState({ open: true, content: c })}
              onExportPdf={(c) =>
                setPdfModalState({ open: true, scope: 'single', contentId: c.id })
              }
              onToggleOffline={handleToggleOffline}
              onToggleFavorite={handleToggleFavorite}
            />
          ) : (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-xl font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Frota Organizada por Fabricante e Modelo
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Acesse especificações, modelos 3D interativos e treinamentos dedicados de cada máquina.
                  </p>
                </div>

                {perms.canManageEquipment && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEquipment(null);
                      setEquipmentFormOpen(true);
                    }}
                    style={{ backgroundColor: appConfig.accentColor }}
                    className="px-4 py-2.5 min-h-[44px] rounded-lg hover:brightness-95 text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Novo Fabricante / Equipamento
                  </button>
                )}
              </div>

              {equipmentByManufacturer.map(([mfg, models]) => (
                <section key={mfg} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-300 dark:border-[#2A394E] pb-2">
                    <h2 className="font-display text-base font-bold text-[#101B2D] dark:text-[#E9EDF2] tracking-wide">
                      {mfg}
                    </h2>
                    <span className="font-mono text-xs text-slate-500 dark:text-[#9FB0C7]">
                      {models.length} modelo{models.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div
                    className={`grid ${
                      isMobileLayout
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                    } gap-4`}
                  >
                    {models.map((eq) => {
                      const count = authorizedContents.filter(
                        (c) =>
                          c.manufacturer.trim().toLowerCase() === eq.manufacturer.trim().toLowerCase() &&
                          c.equipmentModel.trim().toLowerCase() === eq.model.trim().toLowerCase()
                      ).length;

                      return (
                        <div
                          key={eq.id}
                          className="group bg-white dark:bg-[#131E2E] rounded-xl border border-slate-200 dark:border-[#2A394E] overflow-hidden hover:border-[#F28C28] transition-all flex flex-col"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedEquipment(eq)}
                            className="text-left flex-1 flex flex-col cursor-pointer"
                          >
                            <div className="relative h-36 bg-[#101B2D] overflow-hidden">
                              <img
                                src={eq.image || HERO_MINING_IMAGE}
                                alt={`${eq.manufacturer} ${eq.model}`}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const img = e.currentTarget as HTMLImageElement;
                                  if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                                }}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-[#101B2D]/85 via-transparent to-transparent" />
                              <span className="absolute bottom-2.5 left-3 font-mono text-sm font-bold text-white">
                                {eq.model}
                              </span>
                            </div>
                            <div className="p-3.5 space-y-1 flex-1">
                              <p className="text-xs font-semibold text-[#F28C28]">{eq.category}</p>
                              <p className="text-xs text-slate-600 dark:text-[#9FB0C7] line-clamp-2">
                                {eq.description}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-[#7C90AB] pt-1">
                                {count} treinamento{count === 1 ? '' : 's'} vinculado{count === 1 ? '' : 's'}
                              </p>
                            </div>
                          </button>
                          {perms.canGenerateScopedApp && (
                            <div className="px-3.5 pb-3 pt-1.5 border-t border-slate-100 dark:border-[#202A36] flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setAppGeneratorState({
                                    open: true,
                                    scopeType: 'equipment',
                                    targetId: eq.id,
                                  })
                                }
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold hover:bg-[#202A36] dark:hover:bg-[#2A394E] inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Smartphone className="w-3.5 h-3.5 text-[#F28C28]" />
                                Gerar App Celular
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )
        ) : activeTab === 'app_builder' ? (
          <AppBuilderHubView
            equipmentList={visibleEquipmentList}
            categories={visibleCategories}
            contents={authorizedContents}
            savedApps={scopedApps}
            accessLogs={appAccessLogs}
            userName={session.name}
            userRole={session.role}
            accentColor={appConfig.accentColor}
            canManageApps={perms.canGenerateScopedApp}
            onSaveApp={handleSaveScopedApp}
            onMutatePublication={handleMutateAppPublication}
            onEditEquipment={(eq) => {
              setEditingEquipment(eq);
              setEquipmentFormOpen(true);
            }}
            onDeleteApp={handleDeleteScopedApp}
            onLaunchApp={handleLaunchApp}
            onOpenEquipment={(eq) => {
              setSelectedEquipment(eq);
              setActiveTab('equipment');
            }}
            onOpenLibrary={() => setActiveTab('library')}
            onNotify={notify}
          />
        ) : activeTab === 'tools' ? (
          <div className="space-y-6">
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6">
              <h1 className="font-display text-xl font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Ferramentas Técnicas de Campo
              </h1>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                Leitura/geração de QR Codes, exportação de catálogos PDF offline, criação/edição de imagens e Google Drive.
              </p>

              <div
                className={`grid ${isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'} gap-4 mt-6`}
              >
                <button
                  type="button"
                  onClick={() => setQrModalState({ open: true, content: null })}
                  className="p-5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-left flex items-start gap-4 cursor-pointer transition-colors"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                    <QrCode className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                      Leitor e Gerador de QR Code
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-1 leading-relaxed">
                      Fotografe QR Codes de máquinas em campo, leia imagens da galeria ou gere códigos exclusivos para cada treinamento.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPdfModalState({ open: true, scope: 'library' })}
                  className="p-5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-left flex items-start gap-4 cursor-pointer transition-colors"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                      Gerar Catálogo PDF Offline
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-1 leading-relaxed">
                      Exporte um treinamento, equipamento, categoria ou toda a biblioteca com capa, índice, fotos, QR Codes e links clicáveis.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setImageStudioState({ open: true })}
                  className="p-5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-left flex items-start gap-4 cursor-pointer transition-colors"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                      Estúdio de Imagens Técnicas (IA)
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-1 leading-relaxed">
                      Crie ilustrações industriais ou edite fotos existentes de componentes com comandos de texto usando gemini-nano-banana-2.1.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDriveModalOpen(true)}
                  className="p-5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-left flex items-start gap-4 cursor-pointer transition-colors"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                    <Cloud className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                      Google Drive — Importação e Backup
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-1 leading-relaxed">
                      Conecte sua conta Google para importar manuais PDF diretamente para offline ou salvar backups da biblioteca na nuvem.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setScene3dModalOpen(true)}
                  className="p-5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-left flex items-start gap-4 cursor-pointer transition-colors"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                    <Box className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                      Visualizador 3D .GLB, Texturas e Prévia RA
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-1 leading-relaxed">
                      Importe arquivos .GLB/.GLTF, aplique texturas PBR (Albedo, Normal, Roughness) e prepare o cenário base para Realidade Aumentada.
                    </p>
                  </div>
                </button>

                {perms.canGenerateScopedApp && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('app_builder')}
                    className="p-5 rounded-xl border border-[#F28C28]/40 hover:border-[#F28C28] bg-[#101B2D]/5 dark:bg-[#1B2738] text-left flex items-start gap-4 cursor-pointer transition-colors"
                  >
                    <div className="w-12 h-12 rounded-xl bg-[#F28C28] text-[#101B2D] flex items-center justify-center shrink-0">
                      <Smartphone className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                        App Builder — Gerador de Aplicativos Móveis
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-[#9FB0C7] mt-1 leading-relaxed">
                        Crie aplicativos individuais instaláveis com QR Code exclusivo, links /equipment/:nome, manuais offline e visualizador 3D completo.
                      </p>
                    </div>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <SystemAdminPanel
            session={session}
            onLogout={handleLogout}
            themePreference={themePreference}
            resolvedTheme={resolvedTheme}
            onChangeTheme={(theme) => {
              localStorage.setItem('lion_mining_theme', theme);
              setThemePreference(theme);
              notify(
                theme === 'dark'
                  ? 'Tema escuro ativado para conforto em baixa luminosidade.'
                  : theme === 'light'
                  ? 'Tema claro ativado.'
                  : 'Tema ajustado para acompanhar o sistema.',
                'info'
              );
            }}
            deviceMode={deviceMode}
            onChangeDeviceMode={handleChangeDeviceMode}
            appConfig={appConfig}
            onSaveAppConfig={handleSaveAppConfig}
            onResetAppConfig={handleResetAppConfig}
            isOnline={isOnline}
            syncQueue={syncQueue}
            lastSyncedAt={lastSyncedAt}
            isSyncing={isSyncing}
            onTriggerSync={handleSyncNow}
            auditLogs={auditLogs}
            equipmentList={equipmentList}
            onAddEquipment={() => {
              setEditingEquipment(null);
              setEquipmentFormOpen(true);
            }}
            onEditEquipment={(eq) => {
              setEditingEquipment(eq);
              setEquipmentFormOpen(true);
            }}
            onQuickUpdateEquipmentImage={handleQuickUpdateEquipmentImage}
            onToggleHideEquipment={handleToggleHideEquipment}
            onDeleteEquipment={handleDeleteEquipment}
            contents={contents}
            onAddContent={() => {
              setEditingContent(null);
              setFormOpen(true);
            }}
            onEditContent={(c) => {
              setEditingContent(c);
              setFormOpen(true);
            }}
            onQuickUpdateContentImages={handleQuickUpdateContentImages}
            onToggleContentAccess={handleToggleContentAccess}
            onToggleHideContent={handleToggleHideContent}
            onDeleteContent={handleDeleteContent}
            categories={categories}
            onAddCategory={async (cat) => {
              await saveCategoryLocal(cat);
              setCategories((prev) => [...prev, cat]);
              await enqueueSync('category', 'upsert', cat.id, cat);
              await recordAudit('Categoria criada', cat.name);
              notify(`Categoria "${cat.name}" criada!`, 'success');
            }}
            onUpdateCategory={handleUpdateCategory}
            onDeleteCategory={handleDeleteCategory}
            scopedApps={scopedApps}
            onOpenAppGenerator={(scopeType, targetId) => {
              if (!perms.canGenerateScopedApp) {
                notify('Apenas Administradores podem gerar aplicativos dedicados.', 'error');
                return;
              }
              setAppGeneratorState({ open: true, scopeType: scopeType || 'equipment', targetId });
            }}
            onDeleteScopedApp={async (appId) => {
              await handleDeleteScopedApp(appId);
              notify('App gerado removido da lista e sincronizado.', 'info');
            }}
            onOpenAiImageStudio={(initialImg, onApply) =>
              setImageStudioState({ open: true, initialImage: initialImg, onApply })
            }
            onOpenDriveModal={() => setDriveModalOpen(true)}
            onApplyRestoredStore={handleApplyRestoredStore}
            onNotify={notify}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Fixed, Thumb-Reachable; hidden while inside active 3D screen to prevent overlap) */}
      <nav
        aria-label="Navegação Mobile"
        className={`${
          isMobileLayout && !hideMobileGlobalNav ? 'grid' : 'hidden'
        } fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#101B2D] dark:bg-[#0E1726] border-t border-[#202A36] dark:border-[#223044] grid-cols-5 items-center px-1 ${
          deviceMode === 'mobile' ? 'lg:max-w-[460px] lg:mx-auto' : ''
        }`}
      >
        {[
          { id: 'dashboard', label: 'Início', icon: Home },
          { id: 'library', label: 'Biblioteca', icon: BookOpen },
          { id: 'equipment', label: 'Frota', icon: Truck },
          { id: 'app_builder', label: 'Apps', icon: Smartphone },
          { id: 'system', label: 'Sistema', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id as NavTab);
                setSelectedEquipment(null);
              }}
              style={active ? { color: appConfig.accentColor } : undefined}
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

      {/* Modals */}
      {formOpen && (
        <ContentFormModal
          initialContent={editingContent?.id ? editingContent : editingContent}
          categories={perms.canHideCategory ? categories : visibleCategories}
          equipmentList={perms.canHideEquipment ? equipmentList : visibleEquipmentList}
          userName={session.name}
          userRole={session.role}
          canHide={perms.canHideContent}
          onSave={handleSaveContent}
          onClose={() => {
            setFormOpen(false);
            setEditingContent(null);
          }}
          onNotify={notify}
          onOpenAiImageStudio={(initialImg, onApply) =>
            setImageStudioState({ open: true, initialImage: initialImg, onApply })
          }
        />
      )}

      {detailContent && (
        <ContentDetailModal
          content={detailContent}
          canEdit={perms.canEditContent}
          canDelete={perms.canDeleteContent}
          canHide={perms.canHideContent}
          onClose={() => setDetailContent(null)}
          onEdit={(c) => {
            setEditingContent(c);
            setDetailContent(null);
            setFormOpen(true);
          }}
          onQuickUpdateImages={handleQuickUpdateContentImages}
          onOpenAiImageStudio={(initialImg, onApply) =>
            setImageStudioState({ open: true, initialImage: initialImg, onApply })
          }
          onDelete={handleDeleteContent}
          onToggleHide={handleToggleHideContent}
          onToggleOffline={handleToggleOffline}
          onToggleFavorite={handleToggleFavorite}
          onExportPdf={(c) =>
            setPdfModalState({ open: true, scope: 'single', contentId: c.id })
          }
          onOpenQr={(c) => setQrModalState({ open: true, content: c })}
          onDuplicate={
            perms.canCreateContent
              ? (c) => {
                  setDetailContent(null);
                  handleDuplicateContent(c);
                }
              : undefined
          }
        />
      )}

      {qrModalState.open && (
        <QrScannerModal
          initialContent={qrModalState.content}
          contents={authorizedContents}
          onClose={() => setQrModalState({ open: false })}
          onOpenContent={(c) => {
            setQrModalState({ open: false });
            setDetailContent(c);
          }}
          onSaveQrToContent={async (c, qrDataUrl, payload) => {
            const updated: TrainingContent = {
              ...c,
              qrCodeImage: qrDataUrl,
              qrCodePayload: payload,
              updatedAt: new Date().toISOString(),
              syncStatus: 'pending',
            };
            await saveContentLocal(updated);
            setContents((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            if (detailContent?.id === updated.id) setDetailContent(updated);
            await enqueueSync('content', 'upsert', updated.id, updated);
            notify(
              c.url?.trim()
                ? 'QR Code da URL Vinculada salvo!'
                : 'Novo QR Code vinculado e salvo!',
              'success'
            );
          }}
          onNotify={notify}
        />
      )}

      {pdfModalState.open && (
        <PdfExportModal
          contents={authorizedContents}
          equipmentList={visibleEquipmentList}
          categories={visibleCategories}
          userName={session.name}
          initialScope={pdfModalState.scope}
          initialContentId={pdfModalState.contentId}
          initialEquipmentModel={pdfModalState.equipmentModel}
          initialCategoryId={pdfModalState.categoryId}
          onClose={() => setPdfModalState({ open: false })}
          onNotify={notify}
        />
      )}

      {driveModalOpen && (
        <DriveIntegrationModal
          contents={authorizedContents}
          equipmentList={perms.canHideEquipment ? equipmentList : visibleEquipmentList}
          categories={perms.canHideCategory ? categories : visibleCategories}
          onImportAttachmentAsContent={handleImportDriveFile}
          onClose={() => setDriveModalOpen(false)}
          onNotify={notify}
        />
      )}

      {imageStudioState.open && (
        <ImageStudioModal
          initialImage={imageStudioState.initialImage}
          onApplyImage={imageStudioState.onApply}
          onClose={() => setImageStudioState({ open: false })}
          onNotify={notify}
        />
      )}

      {equipmentFormOpen && (
        <EquipmentFormModal
          initialEquipment={editingEquipment}
          onSave={handleSaveEquipment}
          onClose={() => {
            setEquipmentFormOpen(false);
            setEditingEquipment(null);
          }}
          onNotify={notify}
          onOpenAiImageStudio={(initialImg, onApply) =>
            setImageStudioState({ open: true, initialImage: initialImg, onApply })
          }
        />
      )}

      {appGeneratorState.open && perms.canGenerateScopedApp && (
        <ScopedAppGeneratorModal
          equipmentList={visibleEquipmentList}
          categories={visibleCategories}
          contents={authorizedContents}
          savedApps={scopedApps}
          userName={session.name}
          accentColor={appConfig.accentColor}
          initialScopeType={appGeneratorState.scopeType}
          initialTargetId={appGeneratorState.targetId}
          initialSelectedContentIds={appGeneratorState.selectedContentIds}
          initialSelectedEquipmentData={appGeneratorState.selectedEquipmentData}
          onSaveApp={handleSaveScopedApp}
          onDeleteApp={handleDeleteScopedApp}
          onOpenScopedPreview={(pkg) => {
            setAppGeneratorState({ open: false });
            handleLaunchApp(pkg, false);
          }}
          onClose={() => setAppGeneratorState({ open: false })}
          onNotify={notify}
        />
      )}

      {scene3dModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-6">
          <div className="w-full max-w-6xl">
            <ErrorBoundary
              compact
              fallbackTitle="Erro no Visualizador 3D"
              fallbackDescription="Verifique se o acelerador gráfico/WebGL do dispositivo está habilitado e tente novamente."
            >
              <Scene3DViewer
                className="!h-[100dvh] sm:!h-[86dvh] rounded-none sm:rounded-2xl"
                deviceMode={deviceMode}
                onNotify={notify}
                onClose={() => setScene3dModalOpen(false)}
              />
            </ErrorBoundary>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div
        className={`fixed ${
          isMobileLayout ? 'bottom-20' : 'bottom-5'
        } right-4 z-[70] flex flex-col gap-2 max-w-sm pointer-events-none`}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2 ${
              t.type === 'success'
                ? 'bg-[#101B2D] text-white border-emerald-500'
                : t.type === 'error'
                ? 'bg-red-900 text-white border-red-400'
                : 'bg-[#202A36] text-white border-[#F28C28]'
            }`}
          >
            <span className="leading-snug">{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
