import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FolderSync,
  Globe,
  Layers,
  Link2,
  Lock,
  Plus,
  Power,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import {
  AppAccessLogEntry,
  AppExternalLinkItem,
  AppModuleSectionId,
  EquipmentModel,
  ScopedAppPackage,
  ScopedAppType,
  ScopedEquipmentDataSelection,
  TechnicalCategory,
  TrainingContent,
  UserRole,
} from '../types/mining';
import {
  ALL_APP_SECTIONS,
  autoDiscoverAppResources,
  buildAppExclusiveUrl,
  buildDefaultEquipmentDataSelection,
  createScopedAppPackage,
  downloadEquipmentAndroidProject,
  ensureAllEquipmentAppsOnServer,
  generatePublicationCode,
  slugifyAppName,
} from '../services/scopedAppService';
import { generateQrCodeSvg } from '../services/qrService';
import { HERO_MINING_IMAGE } from '../constants/defaults';
import { validateSafeUrl, validateUploadedFile } from '../utils/security';
import { QrCodeGeneratorStudio } from './QrCodeGeneratorStudio';
import { EquipmentAppConfigurator } from './EquipmentAppConfigurator';

export type AppBuilderSection =
  | 'home'
  | 'create'
  | 'apps'
  | 'equipments'
  | 'library'
  | 'qr'
  | 'links'
  | 'sync_contents'
  | 'settings'
  | 'share'
  | 'analytics';

interface AppBuilderHubViewProps {
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  contents: TrainingContent[];
  savedApps: ScopedAppPackage[];
  accessLogs: AppAccessLogEntry[];
  userName: string;
  userRole: UserRole;
  accentColor: string;
  canManageApps: boolean;
  onSaveApp: (pkg: ScopedAppPackage, saveMode?: 'draft' | 'publish') => Promise<ScopedAppPackage | void>;
  onAppsReplaced?: (apps: ScopedAppPackage[]) => void;
  onMutatePublication?: (
    appId: string,
    action: 'publish' | 'unpublish' | 'reactivate' | 'revoke'
  ) => Promise<void>;
  onEditEquipment?: (eq: EquipmentModel) => void;
  onDeleteApp: (appId: string) => Promise<void>;
  onLaunchApp: (pkg: ScopedAppPackage, previewMode?: boolean) => void;
  onOpenEquipment: (eq: EquipmentModel) => void;
  onOpenLibrary: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MODULE_SECTION_LABELS: Array<{ id: AppModuleSectionId; label: string }> = [
  { id: 'model3d', label: '01 · Modelo 3D & RA' },
  { id: 'manuals', label: '02 · Manuais Técnicos' },
  { id: 'diagrams', label: '03 · Diagramas' },
  { id: 'trainings', label: '04 · Treinamentos' },
  { id: 'videos', label: '05 · Vídeos' },
  { id: 'links', label: '06 · Links Externos' },
  { id: 'assessments', label: '07 · Avaliações' },
  { id: 'library', label: '08 · Biblioteca & Offline' },
];

export const AppBuilderHubView: React.FC<AppBuilderHubViewProps> = ({
  equipmentList,
  categories,
  contents,
  savedApps,
  accessLogs,
  userName,
  canManageApps,
  accentColor,
  onSaveApp,
  onAppsReplaced,
  onMutatePublication,
  onEditEquipment,
  onDeleteApp,
  onLaunchApp,
  onOpenEquipment,
  onOpenLibrary,
  onNotify,
}) => {
  const [section, setSection] = useState<AppBuilderSection>('home');
  const [qrInitialAppId, setQrInitialAppId] = useState<string | undefined>(undefined);

  // Apps Filter & Confirmation States
  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<
    'all' | 'published' | 'draft' | 'unpublished' | 'revoked'
  >('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mutatingAppId, setMutatingAppId] = useState<string | null>(null);

  // Create / Edit Form State
  const [editingAppId, setEditingAppId] = useState<string | null>(null);
  const [scopeType, setScopeType] = useState<ScopedAppType>('equipment');
  const [targetId, setTargetId] = useState<string>(equipmentList[0]?.id || '');
  const [appName, setAppName] = useState('');
  const [shortName, setShortName] = useState('');
  const [slug, setSlug] = useState('');
  const [subtitle, setSubtitle] = useState('Technical Training Application');
  const [description, setDescription] = useState('');
  const [customAccent, setCustomAccent] = useState(accentColor || '#F28C28');
  const [customTheme, setCustomTheme] = useState('#101B2D');
  const [bannerImageUrl, setBannerImageUrl] = useState('');
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>([]);
  const [selectedEquipmentData, setSelectedEquipmentData] = useState<ScopedEquipmentDataSelection>(
    () => buildDefaultEquipmentDataSelection(equipmentList[0])
  );
  const [enabledSections, setEnabledSections] = useState<AppModuleSectionId[]>(ALL_APP_SECTIONS);
  const [externalLinks, setExternalLinks] = useState<AppExternalLinkItem[]>([]);
  const [newExtTitle, setNewExtTitle] = useState('');
  const [newExtUrl, setNewExtUrl] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [published, setPublished] = useState(true);
  const [savingApp, setSavingApp] = useState(false);
  const [apkDownloadingId, setApkDownloadingId] = useState<string | null>(null);
  const [batchGenerating, setBatchGenerating] = useState(false);

  const nonHiddenContents = useMemo(() => contents.filter((c) => !c.hidden), [contents]);

  const targetEquipment = useMemo(
    () => equipmentList.find((e) => e.id === targetId) || null,
    [equipmentList, targetId]
  );

  const matchingTargetContents = useMemo(() => {
    if (scopeType === 'equipment') {
      if (!targetEquipment) return [];
      const m = targetEquipment.model.trim().toLowerCase();
      const mfg = targetEquipment.manufacturer.trim().toLowerCase();
      return nonHiddenContents.filter(
        (c) =>
          c.equipmentModel.trim().toLowerCase() === m &&
          (c.manufacturer.trim().toLowerCase() === mfg || !c.manufacturer.trim())
      );
    }
    if (scopeType === 'category') {
      return nonHiddenContents.filter((c) => c.categoryId === targetId);
    }
    return nonHiddenContents.filter((c) => c.id === targetId);
  }, [scopeType, targetEquipment, targetId, nonHiddenContents]);

  const loadTargetDefaults = (
    nextScope: ScopedAppType,
    nextTargetId: string
  ) => {
    setEditingAppId(null);
    setScopeType(nextScope);
    setTargetId(nextTargetId);

    if (nextScope === 'equipment') {
      const eq = equipmentList.find((e) => e.id === nextTargetId) || equipmentList[0];
      if (!eq) return;
      const m = eq.model.trim().toLowerCase();
      const mfg = eq.manufacturer.trim().toLowerCase();
      const matched = nonHiddenContents
        .filter(
          (c) =>
            c.equipmentModel.trim().toLowerCase() === m &&
            (c.manufacturer.trim().toLowerCase() === mfg || !c.manufacturer.trim())
        )
        .map((c) => c.id);
      setAppName(`${eq.manufacturer} ${eq.model}`);
      setShortName(eq.model.slice(0, 12));
      setSlug(slugifyAppName(eq.model));
      setSubtitle('Technical Training Application');
      setDescription(
        `Aplicativo móvel dedicado ao equipamento ${eq.manufacturer} ${eq.model} com modelo 3D, manuais, diagramas, vídeos e avaliações.`
      );
      setBannerImageUrl(eq.image || HERO_MINING_IMAGE);
      setSelectedContentIds(matched);
      setSelectedEquipmentData(buildDefaultEquipmentDataSelection(eq));
    } else if (nextScope === 'category') {
      const cat = categories.find((c) => c.id === nextTargetId) || categories[0];
      if (!cat) return;
      const matched = nonHiddenContents
        .filter((c) => c.categoryId === cat.id)
        .map((c) => c.id);
      setAppName(`${cat.name} — Lion Mining`);
      setShortName(cat.name.slice(0, 12));
      setSlug(slugifyAppName(cat.name));
      setSubtitle('Technical Category App');
      setDescription(
        `Aplicativo técnico da categoria ${cat.name} com procedimentos, manuais e links de campo.`
      );
      setBannerImageUrl(HERO_MINING_IMAGE);
      setSelectedContentIds(matched);
    } else {
      const cnt = nonHiddenContents.find((c) => c.id === nextTargetId) || nonHiddenContents[0];
      if (!cnt) return;
      setAppName(cnt.title);
      setShortName(cnt.equipmentModel.slice(0, 12) || 'Conteudo');
      setSlug(slugifyAppName(`${cnt.equipmentModel}-${cnt.title}`));
      setSubtitle(`${cnt.manufacturer} ${cnt.equipmentModel}`);
      setDescription(cnt.description || `Aplicativo dedicado ao conteúdo ${cnt.title}.`);
      setBannerImageUrl(cnt.coverImage || HERO_MINING_IMAGE);
      setSelectedContentIds([cnt.id]);
    }
    setEnabledSections(ALL_APP_SECTIONS);
    setExternalLinks([]);
    setExpiresAt('');
    setPublished(true);
  };

  const openEditorForApp = (pkg: ScopedAppPackage) => {
    setEditingAppId(pkg.id);
    setScopeType(pkg.scopeType);
    setTargetId(pkg.targetId);
    setAppName(pkg.appName);
    setShortName(pkg.shortName);
    setSlug(pkg.slug);
    setSubtitle(pkg.subtitle || 'Technical Training Application');
    setDescription(pkg.description);
    setCustomAccent(pkg.accentColor || '#F28C28');
    setCustomTheme(pkg.themeColor || '#101B2D');
    setBannerImageUrl(pkg.bannerImageUrl || pkg.iconUrl || '');
    setSelectedContentIds(pkg.selectedContentIds || []);
    setSelectedEquipmentData(
      pkg.selectedEquipmentData || buildDefaultEquipmentDataSelection(targetEquipment)
    );
    setEnabledSections(
      pkg.enabledSections?.length ? pkg.enabledSections : ALL_APP_SECTIONS
    );
    setExternalLinks(pkg.externalLinks || []);
    setExpiresAt(pkg.expiresAt || '');
    setPublished(pkg.published);
    setSection('create');
  };

  const handleUploadBannerImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify(check.error || 'Imagem inválida.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setBannerImageUrl(String(reader.result || ''));
      onNotify('Imagem personalizada aplicada ao aplicativo!', 'success');
    };
    reader.readAsDataURL(file);
  };

  const handleAddExternalLink = () => {
    if (!newExtTitle.trim() || !newExtUrl.trim()) {
      onNotify('Informe o título e o link externo.', 'error');
      return;
    }
    const check = validateSafeUrl(newExtUrl.trim());
    if (!check.valid || !check.normalized) {
      onNotify(check.reason || 'URL inválida.', 'error');
      return;
    }
    setExternalLinks((prev) => [
      ...prev,
      {
        id: `ext-${Date.now()}`,
        title: newExtTitle.trim(),
        url: check.normalized!,
        category: 'Link Adicional',
      },
    ]);
    setNewExtTitle('');
    setNewExtUrl('');
  };

  const buildPackageFromForm = async (bumpVersion: boolean): Promise<ScopedAppPackage | null> => {
    if (!appName.trim()) {
      onNotify('Informe o nome do aplicativo.', 'error');
      return null;
    }
    const existing = editingAppId
      ? savedApps.find((a) => a.id === editingAppId)
      : undefined;

    const targetLabel =
      scopeType === 'equipment'
        ? targetEquipment
          ? `${targetEquipment.manufacturer} ${targetEquipment.model}`
          : appName
        : scopeType === 'category'
        ? categories.find((c) => c.id === targetId)?.name || appName
        : nonHiddenContents.find((c) => c.id === targetId)?.title || appName;

    return createScopedAppPackage({
      existingId: existing?.id,
      publicationCode:
        existing?.publicationCode ||
        generatePublicationCode(
          scopeType === 'equipment' ? targetEquipment?.model || targetLabel : targetLabel,
          savedApps.length + 1
        ),
      slug: slugifyAppName(slug || shortName || appName),
      scopeType,
      targetId,
      targetLabel,
      appName: appName.trim(),
      shortName: shortName.trim().slice(0, 12) || appName.trim().slice(0, 12),
      subtitle: subtitle.trim(),
      description: description.trim(),
      accentColor: customAccent,
      themeColor: customTheme,
      iconUrl: bannerImageUrl || targetEquipment?.image,
      bannerImageUrl: bannerImageUrl || targetEquipment?.image,
      selectedContentIds,
      selectedEquipmentData: scopeType === 'equipment' ? selectedEquipmentData : undefined,
      enabledSections,
      externalLinks,
      version: existing
        ? bumpVersion
          ? existing.version + 1
          : existing.version
        : 1,
      published,
      accessMode: 'public',
      allowedRoles: ['admin', 'instructor', 'user', 'student', 'visitor'],
      expiresAt: expiresAt.trim() || undefined,
      accessCount: existing?.accessCount || 0,
      lastAccessedAt: existing?.lastAccessedAt,
      createdBy: existing?.createdBy || userName,
    });
  };

  const handleSaveNewOrEditedApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageApps) {
      onNotify('Apenas Administradores ou Instrutores podem criar/editar aplicativos.', 'error');
      return;
    }
    setSavingApp(true);
    try {
      const pkg = await buildPackageFromForm(Boolean(editingAppId));
      if (!pkg) return;

      await onSaveApp(pkg);
      onNotify(
        editingAppId
          ? `Aplicativo "${pkg.appName}" atualizado (v${pkg.version})!`
          : `Aplicativo "${pkg.appName}" gerado com QR Code e link exclusivo!`,
        'success'
      );
      setSection('apps');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao salvar aplicativo no servidor.',
        'error'
      );
    } finally {
      setSavingApp(false);
    }
  };

  const handlePreviewDraft = async () => {
    const pkg = await buildPackageFromForm(false);
    if (!pkg) return;
    onLaunchApp(pkg, true);
  };

  const handleSyncAppContents = async (pkg: ScopedAppPackage) => {
    const discovery = autoDiscoverAppResources({
      pkg: { ...pkg, selectedContentIds: undefined },
      equipmentList,
      categories,
      contents,
    });
    const nextIds = discovery.allTargetContents.map((c) => c.id);
    const updated: ScopedAppPackage = {
      ...pkg,
      selectedContentIds: nextIds,
      version: pkg.version + 1,
      librarySyncVersion: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await onSaveApp(updated);
    onNotify(
      `Conteúdos de "${pkg.appName}" atualizados (${nextIds.length} arquivo(s), v${updated.version}).`,
      'success'
    );
  };

  const handleDuplicateApp = async (pkg: ScopedAppPackage) => {
    const copySlug = slugifyAppName(`${pkg.slug}-copia-${Date.now().toString().slice(-3)}`);
    const dup = await createScopedAppPackage({
      slug: copySlug,
      scopeType: pkg.scopeType,
      targetId: pkg.targetId,
      targetLabel: pkg.targetLabel,
      appName: `${pkg.appName} (Cópia)`,
      shortName: `${pkg.shortName.slice(0, 9)} 2`,
      subtitle: pkg.subtitle,
      description: pkg.description,
      accentColor: pkg.accentColor,
      themeColor: pkg.themeColor,
      iconUrl: pkg.iconUrl,
      bannerImageUrl: pkg.bannerImageUrl,
      selectedContentIds: pkg.selectedContentIds,
      selectedEquipmentData: pkg.selectedEquipmentData,
      enabledSections: pkg.enabledSections,
      externalLinks: pkg.externalLinks,
      version: 1,
      published: false,
      accessMode: 'public',
      allowedRoles: ['admin', 'instructor', 'user', 'student', 'visitor'],
      createdBy: userName,
    });
    await onSaveApp(dup);
    onNotify(`Cópia criada como rascunho: ${dup.appName}`, 'success');
  };

  const handleDownloadApkProject = async (pkg: ScopedAppPackage) => {
    setApkDownloadingId(pkg.id);
    try {
      const linkedEq = equipmentList.find((e) => e.id === pkg.targetId);
      const modelLabel = linkedEq?.model || pkg.shortName || pkg.slug;
      const res = await downloadEquipmentAndroidProject(pkg.id, modelLabel, true);
      if (res.ok) {
        onNotify(`Pacote Android (${res.apkTarget}) baixado!`, 'success');
      } else {
        onNotify(res.error || 'Erro ao gerar pacote APK Android.', 'error');
      }
    } finally {
      setApkDownloadingId(null);
    }
  };

  const handleBatchGenerateEquipmentApps = async () => {
    setBatchGenerating(true);
    try {
      const res = await ensureAllEquipmentAppsOnServer();
      if (!res.ok) {
        onNotify(res.error || 'Falha ao gerar aplicativos para os equipamentos.', 'error');
        return;
      }
      onAppsReplaced?.(res.apps);
      if (res.createdCount > 0) {
        onNotify(
          `${res.createdCount} novo(s) aplicativo(s) individuais gerados e publicados sem alterar os existentes!`,
          'success'
        );
      } else {
        onNotify('Todos os equipamentos cadastrados já possuem aplicativo individual ativo.', 'info');
      }
    } finally {
      setBatchGenerating(false);
    }
  };

  const handleCopyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      onNotify('Link exclusivo copiado!', 'success');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onNotify(url, 'info');
    }
  };

  const handleDownloadAppQrSvg = async (pkg: ScopedAppPackage) => {
    const svg = await generateQrCodeSvg(pkg.shareUrl);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qr-${pkg.slug}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`QR SVG de "${pkg.shortName}" baixado!`, 'success');
  };

  const handleDownloadAppQrPng = (pkg: ScopedAppPackage) => {
    if (!pkg.qrCodeImage) return;
    const a = document.createElement('a');
    a.href = pkg.qrCodeImage;
    a.download = `qr-${pkg.slug}.png`;
    a.click();
    onNotify(`QR PNG de "${pkg.shortName}" baixado!`, 'success');
  };

  const handleExportAnalyticsCsv = () => {
    const headers = ['Data/Hora', 'Aplicativo', 'Dispositivo', 'Perfil', 'Usuário'];
    const rows = accessLogs.map((l) => [
      new Date(l.accessedAt).toLocaleString('pt-BR'),
      l.appName,
      l.deviceType,
      l.userRole,
      l.actorName,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-acessos-apps-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Relatório CSV exportado!', 'success');
  };

  const handleDownloadCapacitorConfig = () => {
    const capJson = {
      appId: 'com.lionmining.training',
      appName: 'Lion Mining Training',
      webDir: 'dist',
      server: {
        androidScheme: 'https',
        cleartext: false,
      },
    };
    const blob = new Blob([JSON.stringify(capJson, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'capacitor.config.json';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Arquivo capacitor.config.json exportado para empacotamento nativo!', 'success');
  };

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return savedApps.filter((a) => {
      const status = a.publicationStatus || (a.published ? 'published' : 'draft');
      if (appStatusFilter === 'published' && !(a.published && status === 'published')) return false;
      if (appStatusFilter === 'draft' && status !== 'draft') return false;
      if (appStatusFilter === 'unpublished' && status !== 'unpublished') return false;
      if (appStatusFilter === 'revoked' && status !== 'revoked') return false;
      if (!q) return true;
      return `${a.appName} ${a.shortName} ${a.slug} ${a.targetLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [savedApps, appSearch, appStatusFilter]);

  // Apps whose target has more available library items than currently selected
  const syncStatusByApp = useMemo(() => {
    return savedApps.map((pkg) => {
      const allMatched = autoDiscoverAppResources({
        pkg: { ...pkg, selectedContentIds: undefined },
        equipmentList,
        categories,
        contents,
      }).allTargetContents;
      const currentSet = new Set(pkg.selectedContentIds || []);
      const missingCount = allMatched.filter((c) => !currentSet.has(c.id)).length;
      return {
        pkg,
        availableTotal: allMatched.length,
        missingCount,
      };
    });
  }, [savedApps, equipmentList, categories, contents]);

  const analyticsStats = useMemo(() => {
    const totalAccesses = savedApps.reduce((acc, a) => acc + (a.accessCount || 0), 0);
    const androidCount = accessLogs.filter((l) => l.deviceType === 'Android').length;
    const iosCount = accessLogs.filter((l) => l.deviceType === 'iOS').length;
    const desktopCount = accessLogs.filter((l) => l.deviceType === 'Desktop').length;
    const topApps = [...savedApps].sort((a, b) => (b.accessCount || 0) - (a.accessCount || 0));
    return { totalAccesses, androidCount, iosCount, desktopCount, topApps };
  }, [savedApps, accessLogs]);

  // Ensure new creation form defaults cleanly if targetId is empty
  useEffect(() => {
    if (section === 'create' && !editingAppId && !appName && equipmentList[0]) {
      loadTargetDefaults('equipment', equipmentList[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  // MacroDroid-inspired 10 colorful modular tiles
  const hubTiles: Array<{
    id: AppBuilderSection;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    tileGradient: string;
  }> = [
    {
      id: 'create',
      title: 'Criar Novo Aplicativo',
      subtitle: 'Gerar app por equipamento ou conteúdo',
      icon: Plus,
      tileGradient: 'from-emerald-600 to-emerald-700',
    },
    {
      id: 'apps',
      title: 'Meus Aplicativos Publicados',
      subtitle: `${savedApps.length} aplicativo(s) no catálogo`,
      icon: Smartphone,
      tileGradient: 'from-[#F28C28] to-orange-600',
    },
    {
      id: 'equipments',
      title: 'Biblioteca de Equipamentos',
      subtitle: `${equipmentList.length} máquinas prontas para app`,
      icon: Truck,
      tileGradient: 'from-sky-600 to-blue-700',
    },
    {
      id: 'library',
      title: 'Biblioteca Técnica',
      subtitle: `${nonHiddenContents.length} manuais, PDFs e vídeos`,
      icon: BookOpen,
      tileGradient: 'from-indigo-600 to-indigo-700',
    },
    {
      id: 'qr',
      title: 'Gerar QR Code',
      subtitle: 'Apps, peças 3D, manuais e links',
      icon: QrCode,
      tileGradient: 'from-violet-600 to-purple-700',
    },
    {
      id: 'links',
      title: 'Gerar Link de Acesso',
      subtitle: 'URLs exclusivas /equipment/:nome',
      icon: Link2,
      tileGradient: 'from-amber-600 to-yellow-600',
    },
    {
      id: 'sync_contents',
      title: 'Gerenciar Conteúdos',
      subtitle: 'Sincronizar atualizações e versões',
      icon: FolderSync,
      tileGradient: 'from-teal-600 to-teal-700',
    },
    {
      id: 'settings',
      title: 'Configurações',
      subtitle: 'Segurança, PWA & Capacitor APK',
      icon: Settings,
      tileGradient: 'from-slate-700 to-slate-800',
    },
    {
      id: 'share',
      title: 'Compartilhar Aplicativos',
      subtitle: 'WhatsApp, etiquetas e impressão',
      icon: Share2,
      tileGradient: 'from-rose-600 to-pink-700',
    },
    {
      id: 'analytics',
      title: 'Relatórios de Acesso',
      subtitle: `${analyticsStats.totalAccesses} acessos registrados`,
      icon: BarChart3,
      tileGradient: 'from-cyan-600 to-cyan-700',
    },
  ];

  const ex1200App = useMemo(
    () =>
      savedApps.find(
        (a) => a.slug === 'ex1200-7' || a.id === 'app-prototype-ex1200-7'
      ) || savedApps[0] || null,
    [savedApps]
  );

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="bg-[#101B2D] text-white rounded-2xl border border-[#202A36] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {section !== 'home' && (
            <button
              type="button"
              onClick={() => setSection('home')}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
              aria-label="Voltar ao painel App Builder"
            >
              <ArrowLeft className="w-5 h-5 text-[#F28C28]" />
            </button>
          )}
          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
              APP BUILDER · GERADOR DE APLICATIVOS MÓVEIS
            </span>
            <h1 className="font-display text-xl sm:text-2xl font-bold mt-0.5">
              {section === 'home'
                ? 'Central de Aplicativos Individuais'
                : hubTiles.find((t) => t.id === section)?.title || 'Gerenciador'}
            </h1>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Transforme qualquer equipamento 3D ou conteúdo da Biblioteca Técnica em um aplicativo móvel instalável (Android, iOS e Desktop) com QR Code e link exclusivo.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ex1200App && (
            <button
              type="button"
              onClick={() => onLaunchApp(ex1200App, false)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
              Abrir App {ex1200App.shortName}
            </button>
          )}
          {canManageApps && equipmentList.length > 0 && (
            <button
              type="button"
              disabled={batchGenerating}
              onClick={handleBatchGenerateEquipmentApps}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {batchGenerating ? 'Gerando...' : 'Gerar Apps p/ Todos Equipamentos'}
            </button>
          )}
          {section !== 'create' && canManageApps && (
            <button
              type="button"
              onClick={() => {
                if (equipmentList[0]) {
                  loadTargetDefaults('equipment', equipmentList[0].id);
                }
                setSection('create');
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#F28C28]" />
              Criar Novo App
            </button>
          )}
        </div>
      </div>

      {/* SECTION: HOME HUB (10 MACRODROID-STYLE BLOCKS) */}
      {section === 'home' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {hubTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => setSection(tile.id)}
                  className={`group rounded-2xl bg-gradient-to-br ${tile.tileGradient} text-white p-4 sm:p-5 text-left flex flex-col justify-between min-h-[144px] shadow-md hover:brightness-105 hover:-translate-y-0.5 transition-all cursor-pointer`}
                >
                  <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Icon className="w-6 h-6 text-white" />
                  </div>
                  <div className="mt-4">
                    <h2 className="font-display font-bold text-sm sm:text-base leading-snug">
                      {tile.title}
                    </h2>
                    <p className="text-[11px] text-white/85 mt-1 leading-snug">
                      {tile.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Ready-to-Open Highlight for Generated Apps */}
          {savedApps.length > 0 && (
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold">
                    Aplicativos Prontos para Acesso Rápido ({savedApps.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Abra diretamente no celular ou computador, copie o link exclusivo ou baixe o QR Code.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('apps')}
                  className="text-xs font-bold text-[#F28C28] hover:underline cursor-pointer"
                >
                  Gerenciar todos em Meus Aplicativos
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {savedApps.slice(0, 6).map((pkg) => (
                  <div
                    key={pkg.id}
                    className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={pkg.bannerImageUrl || pkg.iconUrl || HERO_MINING_IMAGE}
                        alt={pkg.appName}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget as HTMLImageElement;
                          if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                        }}
                        className="w-12 h-12 rounded-xl object-cover bg-[#101B2D] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="font-display font-bold text-sm truncate">{pkg.appName}</h3>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] truncate">
                          {pkg.publicationCode ? `${pkg.publicationCode} · ` : ''}
                          /equipment/{pkg.slug} · v{pkg.publishedVersion || pkg.version} · {pkg.accessCount || 0} acesso(s)
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onLaunchApp(pkg, false)}
                        className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                        Abrir App
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(pkg.id, pkg.shareUrl)}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === pkg.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        Link
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQrInitialAppId(pkg.id);
                          setSection('qr');
                        }}
                        aria-label={`QR Code de ${pkg.appName}`}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#F28C28]" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION: CREATE / EDIT APP */}
      {section === 'create' && scopeType === 'equipment' && (
        <div className="space-y-4">
          {!editingAppId && (
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'equipment', label: 'Por Equipamento (Configurar Publicação)' },
                { id: 'category', label: 'Por Categoria' },
                { id: 'content', label: 'Conteúdo Único' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    const t = opt.id as ScopedAppType;
                    const firstId =
                      t === 'equipment'
                        ? equipmentList[0]?.id || ''
                        : t === 'category'
                        ? categories[0]?.id || ''
                        : nonHiddenContents[0]?.id || '';
                    loadTargetDefaults(t, firstId);
                  }}
                  className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-bold cursor-pointer ${
                    scopeType === opt.id
                      ? 'bg-[#101B2D] text-[#F28C28] border-[#101B2D]'
                      : 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <EquipmentAppConfigurator
            key={editingAppId || targetId || 'new-eq-app'}
            equipmentList={equipmentList}
            contents={contents}
            existingApp={editingAppId ? savedApps.find((a) => a.id === editingAppId) || null : null}
            initialEquipmentId={targetId}
            savedAppsCount={savedApps.length}
            userName={userName}
            accentColor={accentColor}
            onSaveDraft={async (pkg) => {
              const saved = await onSaveApp(pkg, 'draft');
              onNotify(`Rascunho "${pkg.appName}" salvo! O link público anterior não foi alterado.`, 'success');
              setSection('apps');
              return saved;
            }}
            onPublishApp={async (pkg) => {
              const saved = await onSaveApp(pkg, 'publish');
              onNotify(`Aplicativo "${pkg.appName}" publicado no link /equipment/${pkg.slug}!`, 'success');
              setSection('apps');
              return saved;
            }}
            onUnpublishApp={
              onMutatePublication
                ? async (appId) => {
                    await onMutatePublication(appId, 'unpublish');
                    onNotify('Aplicativo despublicado. Link bloqueado para clientes.', 'info');
                    setSection('apps');
                  }
                : undefined
            }
            onPreviewClient={(pkg) => onLaunchApp(pkg, true)}
            onEditEquipment={onEditEquipment}
            onNotify={onNotify}
            onCancel={() => setSection('apps')}
          />
        </div>
      )}

      {section === 'create' && scopeType !== 'equipment' && (
        <form onSubmit={handleSaveNewOrEditedApp} className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Builder Form */}
            <div className="lg:col-span-8 space-y-5">
              {/* 1. Target Origin */}
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
                <h2 className="font-display font-bold text-base">
                  1. Selecionar Origem do Aplicativo
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'equipment', label: 'Por Equipamento' },
                    { id: 'category', label: 'Por Categoria' },
                    { id: 'content', label: 'Conteúdo Único' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        const t = opt.id as ScopedAppType;
                        const firstId =
                          t === 'equipment'
                            ? equipmentList[0]?.id || ''
                            : t === 'category'
                            ? categories[0]?.id || ''
                            : nonHiddenContents[0]?.id || '';
                        loadTargetDefaults(t, firstId);
                      }}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                        scopeType === opt.id
                          ? 'bg-[#101B2D] text-[#F28C28] border-[#101B2D]'
                          : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1.5">
                    {scopeType === 'category'
                      ? 'Categoria Técnica'
                      : 'Treinamento / Manual da Biblioteca'}
                  </label>
                  <select
                    value={targetId}
                    onChange={(e) => loadTargetDefaults(scopeType, e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                  >
                    {scopeType === 'category'
                      ? categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))
                      : nonHiddenContents.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.equipmentModel} — {c.title}
                          </option>
                        ))}
                  </select>
                </div>
              </div>

              {/* 2. Branding & Exclusive URL */}
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
                <h2 className="font-display font-bold text-base">
                  2. Identidade Visual e Link Exclusivo
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="text-xs font-bold block mb-1">Nome do Aplicativo</label>
                    <input
                      type="text"
                      value={appName}
                      onChange={(e) => setAppName(e.target.value)}
                      required
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">
                      Nome Curto do Ícone (até 12 caracteres)
                    </label>
                    <input
                      type="text"
                      maxLength={12}
                      value={shortName}
                      onChange={(e) => setShortName(e.target.value)}
                      required
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">
                      Slug da URL Exclusiva (/equipment/{slugifyAppName(slug || shortName)})
                    </label>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder="ex1200-7"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">Subtítulo</label>
                    <input
                      type="text"
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1">Descrição do Aplicativo</label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="text-xs font-bold block mb-1">Cor de Destaque</label>
                    <input
                      type="color"
                      value={customAccent}
                      onChange={(e) => setCustomAccent(e.target.value)}
                      className="w-full h-11 rounded-xl border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">Cor do Cabeçalho</label>
                    <input
                      type="color"
                      value={customTheme}
                      onChange={(e) => setCustomTheme(e.target.value)}
                      className="w-full h-11 rounded-xl border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                    />
                  </div>
                  <label className="col-span-2 sm:col-span-1 min-h-[44px] px-3 rounded-xl border border-dashed border-[#F28C28] bg-[#F28C28]/10 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-4 h-4 text-[#F28C28]" />
                    Trocar Foto/Ícone
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadBannerImage}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {/* 3. Modules & Equipment Data */}
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
                <h2 className="font-display font-bold text-base">
                  3. Blocos Internos, Conteúdos e Links Externos
                </h2>

                <div>
                  <span className="text-xs font-bold text-slate-600 dark:text-[#9FB0C7] block mb-2">
                    Módulos Visíveis na Tela Inicial do Aplicativo:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {MODULE_SECTION_LABELS.map((m) => {
                      const active = enabledSections.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setEnabledSections((prev) =>
                              active
                                ? prev.filter((x) => x !== m.id)
                                : [...prev, m.id]
                            )
                          }
                          className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold text-left cursor-pointer ${
                            active
                              ? 'bg-[#101B2D] text-white border-[#101B2D]'
                              : 'bg-slate-50 dark:bg-[#1B2738] text-slate-500 border-slate-200 dark:border-[#2A394E]'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-[#202A36] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600 dark:text-[#9FB0C7]">
                      Conteúdos Vinculados da Biblioteca ({selectedContentIds.length}/
                      {matchingTargetContents.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedContentIds(
                          selectedContentIds.length === matchingTargetContents.length
                            ? []
                            : matchingTargetContents.map((c) => c.id)
                        )
                      }
                      className="text-xs font-semibold text-[#F28C28] hover:underline cursor-pointer"
                    >
                      {selectedContentIds.length === matchingTargetContents.length
                        ? 'Desmarcar todos'
                        : 'Selecionar todos'}
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {matchingTargetContents.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Nenhum conteúdo vinculado a esta seleção na Biblioteca Técnica ainda.
                      </p>
                    ) : (
                      matchingTargetContents.map((c) => {
                        const checked = selectedContentIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] text-xs cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedContentIds((prev) =>
                                  e.target.checked
                                    ? [...prev, c.id]
                                    : prev.filter((id) => id !== c.id)
                                )
                              }
                              className="accent-[#F28C28]"
                            />
                            <span className="font-semibold truncate flex-1">{c.title}</span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {c.categoryName}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Custom External Links */}
                <div className="pt-3 border-t border-slate-100 dark:border-[#202A36] space-y-2.5">
                  <span className="text-xs font-bold text-slate-600 dark:text-[#9FB0C7] block">
                    Links Externos Dedicados do Aplicativo (Drive, Vídeos, Portais)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      placeholder="Título do link (ex: Manual Google Drive)"
                      value={newExtTitle}
                      onChange={(e) => setNewExtTitle(e.target.value)}
                      className="flex-1 min-w-[160px] min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                    />
                    <input
                      type="url"
                      placeholder="https://..."
                      value={newExtUrl}
                      onChange={(e) => setNewExtUrl(e.target.value)}
                      className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddExternalLink}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#101B2D] text-white text-xs font-bold cursor-pointer"
                    >
                      Adicionar Link
                    </button>
                  </div>
                  {externalLinks.length > 0 && (
                    <div className="space-y-1.5">
                      {externalLinks.map((l) => (
                        <div
                          key={l.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold block truncate">{l.title}</span>
                            <span className="text-[11px] font-mono text-slate-500 truncate block">
                              {l.url}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExternalLinks((prev) => prev.filter((x) => x.id !== l.id))
                            }
                            className="p-1.5 text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Security & Publishing */}
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
                <h2 className="font-display font-bold text-base flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#F28C28]" />
                  4. Segurança, Permissões e Publicação
                </h2>

                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Acesso Livre Direto — o aplicativo abre imediatamente no navegador ou APK Android sem exigir login, senha ou conta Google. A plataforma central continua protegida para o Administrador.
                </div>

                <div>
                  <label className="text-xs font-bold block mb-1">
                    Data de Expiração do Link (Opcional)
                  </label>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full max-w-xs min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={published}
                    onChange={(e) => setPublished(e.target.checked)}
                    className="w-4 h-4 accent-[#F28C28]"
                  />
                  Publicar aplicativo imediatamente (ativo para QR Code e link exclusivo)
                </label>
              </div>
            </div>

            {/* Right Live Phone Preview */}
            <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
              <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Prévia Visual do Aplicativo Móvel
                </p>

                <div
                  className="rounded-3xl p-4 text-white text-center space-y-3 shadow-inner"
                  style={{ backgroundColor: customTheme || '#101B2D' }}
                >
                  <div className="rounded-2xl bg-white p-2 overflow-hidden">
                    <img
                      src={bannerImageUrl || targetEquipment?.image || HERO_MINING_IMAGE}
                      alt={appName}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const img = e.currentTarget as HTMLImageElement;
                        if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                      }}
                      className="w-full h-32 object-cover rounded-xl"
                    />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base truncate">
                      {appName || 'Nome do Aplicativo'}
                    </h3>
                    <p className="text-[11px] text-slate-300 truncate">{subtitle}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {enabledSections.slice(0, 4).map((secId) => (
                      <div
                        key={secId}
                        className="rounded-xl bg-white/10 px-2 py-2 text-[10px] font-semibold truncate"
                      >
                        {MODULE_SECTION_LABELS.find((m) => m.id === secId)?.label}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] bg-slate-50 dark:bg-[#1B2738] p-2.5 rounded-xl break-all">
                  {buildAppExclusiveUrl(slug || shortName || appName)}
                </div>

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={savingApp}
                    className="w-full min-h-[46px] rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingApp
                      ? 'Gerando Aplicativo...'
                      : editingAppId
                      ? 'Salvar Alterações no Aplicativo'
                      : 'Gerar Aplicativo + QR Code'}
                  </button>
                  <button
                    type="button"
                    onClick={handlePreviewDraft}
                    className="w-full min-h-[44px] rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-4 h-4 text-[#F28C28]" />
                    Visualizar Prévia Antes de Publicar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* SECTION: MY APPS MANAGEMENT */}
      {section === 'apps' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                placeholder="Buscar por nome, modelo ou /equipment/..."
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: `Todos (${savedApps.length})` },
                {
                  id: 'published',
                  label: `Publicados (${savedApps.filter((a) => a.published && (a.publicationStatus || 'published') === 'published').length})`,
                },
                {
                  id: 'draft',
                  label: `Rascunhos (${savedApps.filter((a) => (a.publicationStatus || (a.published ? 'published' : 'draft')) === 'draft').length})`,
                },
                {
                  id: 'unpublished',
                  label: `Despublicados (${savedApps.filter((a) => a.publicationStatus === 'unpublished').length})`,
                },
                {
                  id: 'revoked',
                  label: `Revogados (${savedApps.filter((a) => a.publicationStatus === 'revoked').length})`,
                },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAppStatusFilter(f.id as typeof appStatusFilter)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                    appStatusFilter === f.id
                      ? 'bg-[#101B2D] text-[#F28C28]'
                      : 'bg-slate-100 dark:bg-[#1B2738] text-slate-600 dark:text-[#9FB0C7]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredApps.length === 0 ? (
            <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-10 text-center space-y-3">
              <p className="text-sm font-semibold">Nenhum aplicativo encontrado.</p>
              <button
                type="button"
                onClick={() => {
                  if (equipmentList[0]) loadTargetDefaults('equipment', equipmentList[0].id);
                  setSection('create');
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
              >
                Configurar Primeiro Aplicativo
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredApps.map((pkg) => {
                const pubStatus = pkg.publicationStatus || (pkg.published ? 'published' : 'draft');
                const isLive = pkg.published && pubStatus === 'published';
                const statusLabel = isLive
                  ? 'Publicado'
                  : pubStatus === 'revoked'
                  ? 'Revogado'
                  : pubStatus === 'unpublished'
                  ? 'Despublicado'
                  : 'Rascunho';
                const statusClass = isLive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : pubStatus === 'revoked'
                  ? 'text-red-600 dark:text-red-400'
                  : pubStatus === 'unpublished'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400';

                const publishedSectionsCount = pkg.publicationSections
                  ? Object.values(pkg.publicationSections).filter(Boolean).length
                  : (pkg.enabledSections?.length || 0);
                const publishedContentsCount = pkg.selectedContentIds?.length ?? 0;

                return (
                  <div
                    key={pkg.id}
                    className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex items-start gap-3.5">
                      {pkg.bannerImageUrl || pkg.iconUrl ? (
                        <img
                          src={pkg.bannerImageUrl || pkg.iconUrl}
                          alt={pkg.appName}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-2xl object-cover bg-[#101B2D] shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl bg-[#101B2D] flex items-center justify-center shrink-0">
                          <Truck className="w-7 h-7 text-[#F28C28]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-display font-bold text-base truncate">
                            {pkg.appName}
                          </h3>
                          <span className={`text-xs font-bold tabular-nums ${statusClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-[#9FB0C7] truncate">
                          Modelo: <strong className="text-[#101B2D] dark:text-[#E9EDF2]">{pkg.targetLabel}</strong> · Atualizado em{' '}
                          {new Date(pkg.updatedAt).toLocaleString('pt-BR')}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#9FB0C7]">
                          {pkg.publicationCode ? `${pkg.publicationCode} · ` : ''}v
                          {pkg.publishedVersion || pkg.version} · {publishedSectionsCount} seção(ões) ·{' '}
                          {publishedContentsCount} item(ns) · {pkg.accessCount || 0} acesso(s)
                        </p>
                      </div>
                      {pkg.qrCodeImage && (
                        <img
                          src={pkg.qrCodeImage}
                          alt={`QR ${pkg.shortName}`}
                          className="w-16 h-16 rounded-lg bg-white p-1 border border-slate-200 shrink-0 hidden sm:block"
                        />
                      )}
                    </div>

                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B2738] font-mono text-[11px] text-slate-600 dark:text-[#9FB0C7] truncate">
                      {pkg.shareUrl}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onLaunchApp(pkg, false)}
                        disabled={!isLive}
                        className="min-h-[38px] px-3 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Abrir aplicativo
                      </button>
                      <button
                        type="button"
                        onClick={() => onLaunchApp(pkg, true)}
                        className="min-h-[38px] px-3 rounded-xl bg-[#101B2D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#F28C28]" />
                        Visualizar como cliente
                      </button>
                      {canManageApps && (
                        <button
                          type="button"
                          onClick={() => openEditorForApp(pkg)}
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Configurar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(pkg.id, pkg.shareUrl)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === pkg.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        Copiar link
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQrInitialAppId(pkg.id);
                          setSection('qr');
                        }}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#F28C28]" />
                        Gerar link / QR
                      </button>
                      <button
                        type="button"
                        disabled={apkDownloadingId === pkg.id}
                        onClick={() => handleDownloadApkProject(pkg)}
                        className="min-h-[38px] px-3 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                        {apkDownloadingId === pkg.id ? 'Gerando APK...' : 'Projeto APK Android'}
                      </button>
                      {canManageApps && onMutatePublication && (
                        <>
                          <button
                            type="button"
                            disabled={mutatingAppId === pkg.id}
                            onClick={async () => {
                              setMutatingAppId(pkg.id);
                              try {
                                await onMutatePublication(pkg.id, 'publish');
                                onNotify(`Publicação de "${pkg.appName}" atualizada!`, 'success');
                              } catch (err) {
                                onNotify(
                                  err instanceof Error
                                    ? err.message
                                    : 'Erro ao alterar estado de publicação do aplicativo.',
                                  'error'
                                );
                              } finally {
                                setMutatingAppId(null);
                              }
                            }}
                            className="min-h-[38px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            {isLive ? 'Atualizar publicação' : 'Publicar'}
                          </button>

                          {isLive ? (
                            <button
                              type="button"
                              disabled={mutatingAppId === pkg.id}
                              onClick={async () => {
                                setMutatingAppId(pkg.id);
                                try {
                                  await onMutatePublication(pkg.id, 'unpublish');
                                  onNotify(`Aplicativo "${pkg.appName}" despublicado.`, 'info');
                                } catch (err) {
                                  onNotify(
                                    err instanceof Error
                                      ? err.message
                                      : 'Erro ao despublicar o aplicativo.',
                                    'error'
                                  );
                                } finally {
                                  setMutatingAppId(null);
                                }
                              }}
                              className="min-h-[38px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Power className="w-3.5 h-3.5" />
                              Despublicar
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={mutatingAppId === pkg.id}
                              onClick={async () => {
                                setMutatingAppId(pkg.id);
                                try {
                                  await onMutatePublication(pkg.id, 'reactivate');
                                  onNotify(`Link de "${pkg.appName}" reativado!`, 'success');
                                } catch (err) {
                                  onNotify(
                                    err instanceof Error
                                      ? err.message
                                      : 'Erro ao reativar link do aplicativo.',
                                    'error'
                                  );
                                } finally {
                                  setMutatingAppId(null);
                                }
                              }}
                              className="min-h-[38px] px-3 rounded-xl border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Globe className="w-3.5 h-3.5" />
                              Reativar link
                            </button>
                          )}

                          {pubStatus !== 'revoked' && (
                            <button
                              type="button"
                              disabled={mutatingAppId === pkg.id}
                              onClick={async () => {
                                setMutatingAppId(pkg.id);
                                try {
                                  await onMutatePublication(pkg.id, 'revoke');
                                  onNotify(`Link de "${pkg.appName}" revogado.`, 'info');
                                } catch (err) {
                                  onNotify(
                                    err instanceof Error
                                      ? err.message
                                      : 'Erro ao revogar link do aplicativo.',
                                    'error'
                                  );
                                } finally {
                                  setMutatingAppId(null);
                                }
                              }}
                              className="min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Revogar link
                            </button>
                          )}
                        </>
                      )}

                      {canManageApps && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDuplicateApp(pkg)}
                            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CopyPlus className="w-3.5 h-3.5" />
                            Duplicar
                          </button>
                          {confirmDeleteId === pkg.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteApp(pkg.id);
                                setConfirmDeleteId(null);
                                onNotify('Aplicativo excluído.', 'info');
                              }}
                              className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              Confirmar Exclusão
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(pkg.id)}
                              className="min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Excluir
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION: EQUIPMENTS BROWSER */}
      {section === 'equipments' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {equipmentList.map((eq) => (
            <div
              key={eq.id}
              className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] overflow-hidden flex flex-col"
            >
              <img
                src={eq.image || HERO_MINING_IMAGE}
                alt={`${eq.manufacturer} ${eq.model}`}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const img = e.currentTarget as HTMLImageElement;
                  if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                }}
                className="w-full h-36 object-cover bg-[#101B2D]"
              />
              <div className="p-4 flex-1 space-y-2">
                <span className="text-[11px] font-mono text-[#F28C28] block">
                  {eq.manufacturer} · {eq.category}
                </span>
                <h3 className="font-display font-bold text-base">{eq.model}</h3>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7] line-clamp-2">
                  {eq.description}
                </p>
              </div>
              <div className="p-3.5 border-t border-slate-100 dark:border-[#202A36] flex gap-2">
                {canManageApps && (
                  <button
                    type="button"
                    onClick={() => {
                      loadTargetDefaults('equipment', eq.id);
                      setSection('create');
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
                  >
                    Gerar App deste Equipamento
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenEquipment(eq)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                >
                  Abrir 3D
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SECTION: TECHNICAL LIBRARY TO APP */}
      {section === 'library' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base">
                Transformar Categoria ou Conteúdo em Aplicativo
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Escolha uma categoria técnica ou um item da Biblioteca para gerar seu app individual sem duplicar arquivos.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold cursor-pointer"
            >
              Abrir Biblioteca Completa
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {categories
              .filter((c) => !c.hidden)
              .map((cat) => (
                <div
                  key={cat.id}
                  className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <h3 className="font-display font-bold text-sm">{cat.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
                      {nonHiddenContents.filter((c) => c.categoryId === cat.id).length} conteúdo(s) vinculados
                    </p>
                  </div>
                  {canManageApps && (
                    <button
                      type="button"
                      onClick={() => {
                        loadTargetDefaults('category', cat.id);
                        setSection('create');
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-[#101B2D] text-white text-xs font-bold cursor-pointer"
                    >
                      Gerar App da Categoria
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* SECTION: QR CODE STUDIO */}
      {section === 'qr' && (
        <QrCodeGeneratorStudio
          apps={savedApps}
          equipmentList={equipmentList}
          contents={nonHiddenContents}
          initialAppId={qrInitialAppId}
          canEditDestination={canManageApps}
          onNotify={onNotify}
        />
      )}

      {/* SECTION: EXCLUSIVE LINKS MANAGER */}
      {section === 'links' && (
        <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
          <h2 className="font-display font-bold text-lg">
            Links Exclusivos de Acesso (/equipment/:slug)
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
            Cada aplicativo possui um endereço único e funcional no navegador e ao escanear o QR Code.
          </p>

          <div className="space-y-3">
            {savedApps.map((pkg) => (
              <div
                key={pkg.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold truncate">{pkg.appName}</p>
                  <p className="text-xs font-mono text-[#F28C28] truncate mt-0.5">
                    {pkg.shareUrl}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(pkg.id, pkg.shareUrl)}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar
                  </button>
                  <button
                    type="button"
                    onClick={() => onLaunchApp(pkg, false)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                    Testar Link
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: CONTENT SYNC & VERSIONING */}
      {section === 'sync_contents' && (
        <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-lg">
                Sincronização Automática com a Biblioteca Técnica
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Os aplicativos consomem os arquivos diretamente da Biblioteca sem duplicação. Clique em Atualizar Conteúdo para incorporar novos arquivos e incrementar a versão.
              </p>
            </div>
            {canManageApps && savedApps.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  for (const item of syncStatusByApp) {
                    if (item.missingCount > 0) {
                      await handleSyncAppContents(item.pkg);
                    }
                  }
                  onNotify('Todos os aplicativos sincronizados com a Biblioteca!', 'success');
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Sincronizar Todos
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {syncStatusByApp.map(({ pkg, availableTotal, missingCount }) => (
              <div
                key={pkg.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold">
                    {pkg.appName} <span className="font-mono text-xs text-[#F28C28]">v{pkg.version}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    {pkg.selectedContentIds?.length || 0} selecionado(s) · {availableTotal} disponível(is) na Biblioteca
                    {missingCount > 0
                      ? ` · ${missingCount} novo(s) item(ns) disponível(is)`
                      : ' · Em dia'}
                  </p>
                </div>
                {canManageApps && (
                  <button
                    type="button"
                    onClick={() => handleSyncAppContents(pkg)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#F28C28]" />
                    Atualizar Conteúdo
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: SETTINGS & CAPACITOR APK */}
      {section === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-500" />
              Acesso Livre & Instalação PWA (Android, iOS e Desktop)
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
              Cada aplicativo individual abre diretamente na rota <code className="font-mono">/equipment/:slug</code> sem exigir login, senha ou conta Google, preservando isolamento completo entre equipamentos.
            </p>
            <ul className="text-xs space-y-1.5 text-slate-600 dark:text-[#9FB0C7]">
              <li>• Android Chrome / Edge: Instalação direta como PWA na tela inicial.</li>
              <li>• iPhone / iPad Safari: Instalação via Compartilhar → Adicionar à Tela de Início.</li>
              <li>• Offline-First: Pacote local salvo em IndexedDB sem apagar modelos 3D nem arquivos ao sincronizar online.</li>
            </ul>
          </div>

          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <FileCode2 className="w-5 h-5 text-[#F28C28]" />
              Exportação Android APK Individual (Projeto Gradle + GitHub Actions)
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
              Baixe o pacote completo de projeto Android (<code className="font-mono">Lion_&lt;MODELO&gt;_Android_APK_Project.zip</code>) pré-configurado com <code className="font-mono">applicationId</code> exclusivo, <code className="font-mono">offline-bundle.json</code> embutido e workflow GitHub Actions para compilar <code className="font-mono">Lion_&lt;MODELO&gt;.apk</code>.
            </p>
            {savedApps.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {savedApps.slice(0, 6).map((pkg) => (
                  <button
                    key={pkg.id}
                    type="button"
                    disabled={apkDownloadingId === pkg.id}
                    onClick={() => handleDownloadApkProject(pkg)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {apkDownloadingId === pkg.id ? 'Gerando...' : `APK ${pkg.shortName}`}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={handleDownloadCapacitorConfig}
              className="min-h-[44px] px-4 rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#F28C28]" />
              Baixar capacitor.config.json Base
            </button>
          </div>
        </div>
      )}

      {/* SECTION: SHARE CENTER */}
      {section === 'share' && (
        <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-lg">
                Central de Compartilhamento e Impressão de Etiquetas
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Imprima os cartões com QR Code para fixação nas máquinas ou compartilhe links diretamente com a equipe.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] px-4 rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer print:hidden"
            >
              <Printer className="w-4 h-4 text-[#F28C28]" />
              Imprimir Folha de QR Codes
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {savedApps.map((pkg) => (
              <div
                key={pkg.id}
                className="rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 flex flex-col items-center text-center space-y-3"
              >
                <h3 className="font-display font-bold text-sm">{pkg.appName}</h3>
                {pkg.qrCodeImage && (
                  <img
                    src={pkg.qrCodeImage}
                    alt={`QR ${pkg.appName}`}
                    className="w-40 h-40 object-contain bg-white p-2 rounded-xl border border-slate-200"
                  />
                )}
                <p className="text-[11px] font-mono text-slate-500 break-all">{pkg.shareUrl}</p>
                <div className="w-full flex gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(pkg.id, pkg.shareUrl)}
                    className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold cursor-pointer"
                  >
                    Copiar Link
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (navigator.share) {
                        try {
                          await navigator.share({
                            title: pkg.appName,
                            url: pkg.shareUrl,
                          });
                          return;
                        } catch {
                          // fallback below on cancel or unsupported context
                        }
                      }
                      await handleCopyUrl(pkg.id, pkg.shareUrl);
                    }}
                    className="flex-1 min-h-[38px] rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
                  >
                    Enviar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: ANALYTICS */}
      {section === 'analytics' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              { label: 'Total de Aplicativos', value: savedApps.length },
              { label: 'Acessos Totais', value: analyticsStats.totalAccesses },
              { label: 'Acessos Mobile (Android/iOS)', value: analyticsStats.androidCount + analyticsStats.iosCount },
              { label: 'Acessos Desktop', value: analyticsStats.desktopCount },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4"
              >
                <span className="text-xs text-slate-500 dark:text-[#9FB0C7] block">
                  {stat.label}
                </span>
                <span className="font-mono text-2xl font-bold mt-1 block tabular-nums">
                  {stat.value}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-bold text-base">
                Registro de Acessos por Aplicativo e Dispositivo
              </h2>
              <button
                type="button"
                onClick={handleExportAnalyticsCsv}
                disabled={accessLogs.length === 0}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Download className="w-4 h-4 text-[#F28C28]" />
                Exportar CSV
              </button>
            </div>

            {accessLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] py-6 text-center">
                Ainda não há acessos registrados pelos aplicativos publicados. Abra um aplicativo para gerar métricas reais.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2A394E] text-slate-500">
                      <th className="py-2 pr-3">Data / Hora</th>
                      <th className="py-2 pr-3">Aplicativo</th>
                      <th className="py-2 pr-3">Dispositivo</th>
                      <th className="py-2 pr-3">Perfil</th>
                      <th className="py-2">Usuário</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#202A36]">
                    {accessLogs.slice(0, 40).map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-3 font-mono text-[11px] tabular-nums">
                          {new Date(log.accessedAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold">{log.appName}</td>
                        <td className="py-2.5 pr-3">{log.deviceType}</td>
                        <td className="py-2.5 pr-3 font-mono">{log.userRole}</td>
                        <td className="py-2.5">{log.actorName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
