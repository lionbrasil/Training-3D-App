import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Link2,
  Lock,
  MessageCircle,
  Paperclip,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Truck,
  Video,
  X,
} from 'lucide-react';
import {
  AppAccessMode,
  EquipmentModel,
  EquipmentSpecFieldKey,
  ScopedAppPackage,
  ScopedAppType,
  ScopedEquipmentDataSelection,
  TechnicalCategory,
  TrainingContent,
  UserRole,
} from '../types/mining';
import {
  applyScopedManifestToDocument,
  buildDefaultEquipmentDataSelection,
  countSelectedEquipmentDataItems,
  createScopedAppPackage,
  generatePublicationCode,
} from '../services/scopedAppService';
import { usePWAInstall } from './PWAInstallControl';

interface ScopedAppGeneratorModalProps {
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  contents: TrainingContent[];
  savedApps: ScopedAppPackage[];
  userName: string;
  accentColor: string;
  initialScopeType?: ScopedAppType;
  initialTargetId?: string;
  initialSelectedContentIds?: string[];
  initialSelectedEquipmentData?: ScopedEquipmentDataSelection;
  onSaveApp: (
    pkg: ScopedAppPackage,
    saveMode?: 'draft' | 'publish'
  ) => Promise<ScopedAppPackage | void> | void;
  onDeleteApp: (appId: string) => Promise<void> | void;
  onOpenScopedPreview: (pkg: ScopedAppPackage) => void;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const ScopedAppGeneratorModal: React.FC<ScopedAppGeneratorModalProps> = ({
  equipmentList,
  categories,
  contents,
  savedApps,
  userName,
  accentColor,
  initialScopeType = 'equipment',
  initialTargetId,
  initialSelectedContentIds,
  initialSelectedEquipmentData,
  onSaveApp,
  onDeleteApp,
  onOpenScopedPreview,
  onClose,
  onNotify,
}) => {
  const { isInstallable, isIOS, install } = usePWAInstall();

  const [scopeType, setScopeType] = useState<ScopedAppType>(initialScopeType);
  const [targetId, setTargetId] = useState<string>(() => {
    if (initialTargetId) return initialTargetId;
    return initialScopeType === 'equipment'
      ? equipmentList[0]?.id || ''
      : categories[0]?.id || '';
  });

  const selectedEquipment = useMemo(
    () => equipmentList.find((e) => e.id === targetId),
    [equipmentList, targetId]
  );
  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === targetId),
    [categories, targetId]
  );

  const [appName, setAppName] = useState('');
  const [shortName, setShortName] = useState('');
  const [description, setDescription] = useState('');
  const [customAccent, setCustomAccent] = useState(accentColor || '#F28C28');
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>(
    initialSelectedContentIds || []
  );
  const [selectedEquipmentData, setSelectedEquipmentData] = useState<ScopedEquipmentDataSelection>(
    () => initialSelectedEquipmentData || buildDefaultEquipmentDataSelection(selectedEquipment)
  );
  const [itemSearch, setItemSearch] = useState('');
  const [itemKindFilter, setItemKindFilter] = useState<'all' | 'manuals' | 'attachments' | 'links'>('all');
  const [accessMode, setAccessMode] = useState<AppAccessMode>('public');
  const [allowedRoles, setAllowedRoles] = useState<Array<UserRole | 'visitor'>>([
    'admin',
    'instructor',
    'user',
    'student',
    'visitor',
  ]);
  const [expiresAt, setExpiresAt] = useState('');
  const [published, setPublished] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [activePackage, setActivePackage] = useState<ScopedAppPackage | null>(null);
  const [copied, setCopied] = useState(false);
  const [showMobileInstallSteps, setShowMobileInstallSteps] = useState(false);

  const availableItems = useMemo(() => {
    const nonHidden = contents.filter((c) => !c.hidden);
    if (scopeType === 'equipment') {
      const eq = equipmentList.find((e) => e.id === targetId);
      if (!eq) return [];
      const eqModel = eq.model.trim().toLowerCase();
      const eqMfg = eq.manufacturer.trim().toLowerCase();
      return nonHidden.filter(
        (c) =>
          c.equipmentModel.trim().toLowerCase() === eqModel &&
          (c.manufacturer.trim().toLowerCase() === eqMfg || !c.manufacturer.trim())
      );
    }
    return nonHidden.filter((c) => c.categoryId === targetId);
  }, [contents, scopeType, targetId, equipmentList]);

  const manualItems = useMemo(
    () =>
      availableItems.filter(
        (c) => c.categoryId === 'cat-manuais' || c.attachments.some((a) => a.kind === 'pdf')
      ),
    [availableItems]
  );

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return availableItems.filter((c) => {
      if (
        itemKindFilter === 'manuals' &&
        c.categoryId !== 'cat-manuais' &&
        !c.attachments.some((a) => a.kind === 'pdf')
      ) {
        return false;
      }
      if (itemKindFilter === 'attachments' && c.attachments.length === 0) {
        return false;
      }
      if (itemKindFilter === 'links' && !c.url?.trim() && !c.videoUrl?.trim()) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        c.title,
        c.categoryName,
        c.subcategory,
        c.url,
        c.videoUrl,
        ...c.attachments.map((a) => a.name),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [availableItems, itemKindFilter, itemSearch]);

  const lastScopeKeyRef = useRef<string>('');
  const appliedInitialSelectionRef = useRef<boolean>(false);

  // Sync defaults when switching scopeType or targetId (without clobbering manual edits on save)
  useEffect(() => {
    const validIds = new Set(availableItems.map((i) => i.id));
    const resolvedTarget =
      scopeType === 'equipment'
        ? equipmentList.find((e) => e.id === targetId) || equipmentList[0]
        : categories.find((c) => c.id === targetId) || categories[0];

    if (!resolvedTarget) return;
    if (resolvedTarget.id !== targetId) {
      setTargetId(resolvedTarget.id);
      return;
    }

    const scopeKey = `${scopeType}:${resolvedTarget.id}`;
    const existing = savedApps.find(
      (a) => a.scopeType === scopeType && a.targetId === resolvedTarget.id
    );

    if (lastScopeKeyRef.current !== scopeKey) {
      lastScopeKeyRef.current = scopeKey;

      if (existing) {
        setAppName(existing.appName);
        setShortName(existing.shortName);
        setDescription(existing.description);
        setCustomAccent(existing.accentColor || accentColor);
        setAccessMode((existing.accessMode as string) === 'restricted' ? 'public' : existing.accessMode || 'public');
        setAllowedRoles(existing.allowedRoles?.length ? existing.allowedRoles : ['admin', 'instructor', 'user', 'student', 'visitor']);
        setExpiresAt(existing.expiresAt || '');
        setPublished(existing.published);
        setActivePackage(existing);
      } else if (scopeType === 'equipment') {
        const eq = resolvedTarget as EquipmentModel;
        setAppName(`${eq.manufacturer} ${eq.model} — Manuais e Treinamento`);
        setShortName(eq.model.slice(0, 12));
        setDescription(
          `App dedicado para o equipamento ${eq.manufacturer} ${eq.model}: manuais, links do Google Drive e diagnósticos.`
        );
        setCustomAccent(accentColor || '#F28C28');
        setAccessMode('public');
        setAllowedRoles(['admin', 'instructor', 'user', 'student', 'visitor']);
        setExpiresAt('');
        setPublished(true);
        setActivePackage(null);
      } else {
        const cat = resolvedTarget as TechnicalCategory;
        setAppName(`${cat.name} — Lion Mining`);
        setShortName(cat.name.slice(0, 12));
        setDescription(
          `App técnico dedicado à categoria ${cat.name}: procedimentos, manuais e links de campo.`
        );
        setCustomAccent(accentColor || '#F28C28');
        setAccessMode('public');
        setAllowedRoles(['admin', 'instructor', 'user', 'student', 'visitor']);
        setExpiresAt('');
        setPublished(true);
        setActivePackage(null);
      }

      const usedInitial =
        !appliedInitialSelectionRef.current &&
        resolvedTarget.id === initialTargetId &&
        (Boolean(initialSelectedContentIds?.length) || Boolean(initialSelectedEquipmentData));

      if (
        !appliedInitialSelectionRef.current &&
        initialSelectedContentIds &&
        initialSelectedContentIds.length > 0 &&
        resolvedTarget.id === initialTargetId
      ) {
        setSelectedContentIds(initialSelectedContentIds.filter((id) => validIds.has(id)));
      } else if (existing?.selectedContentIds && existing.selectedContentIds.length > 0) {
        const kept = existing.selectedContentIds.filter((id) => validIds.has(id));
        setSelectedContentIds(kept.length > 0 ? kept : availableItems.map((i) => i.id));
      } else {
        setSelectedContentIds(availableItems.map((i) => i.id));
      }

      if (scopeType === 'equipment') {
        const eq = resolvedTarget as EquipmentModel;
        if (
          !appliedInitialSelectionRef.current &&
          initialSelectedEquipmentData &&
          resolvedTarget.id === initialTargetId
        ) {
          setSelectedEquipmentData(initialSelectedEquipmentData);
        } else if (existing?.selectedEquipmentData) {
          setSelectedEquipmentData(existing.selectedEquipmentData);
        } else {
          setSelectedEquipmentData(buildDefaultEquipmentDataSelection(eq));
        }
      }

      if (usedInitial) {
        appliedInitialSelectionRef.current = true;
      }
    } else if (existing) {
      setActivePackage(existing);
    }
  }, [
    scopeType,
    targetId,
    equipmentList,
    categories,
    savedApps,
    accentColor,
    availableItems,
    initialSelectedContentIds,
    initialSelectedEquipmentData,
    initialTargetId,
  ]);

  const toggleItemSelection = (id: string) => {
    setSelectedContentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSpecField = (field: EquipmentSpecFieldKey) => {
    setSelectedEquipmentData((prev) => ({
      ...prev,
      specFields: prev.specFields.includes(field)
        ? prev.specFields.filter((f) => f !== field)
        : [...prev.specFields, field],
    }));
  };

  const toggle3DAsset = (assetId: string) => {
    setSelectedEquipmentData((prev) => ({
      ...prev,
      selected3DAssetIds: prev.selected3DAssetIds.includes(assetId)
        ? prev.selected3DAssetIds.filter((id) => id !== assetId)
        : [...prev.selected3DAssetIds, assetId],
    }));
  };

  const equipmentCustomAssets = useMemo(
    () =>
      (selectedEquipment?.model3DAssets || []).filter(
        (a) => a.id !== 'default-procedural-3d'
      ),
    [selectedEquipment]
  );

  const selectedEquipmentDataCount =
    scopeType === 'equipment' ? countSelectedEquipmentDataItems(selectedEquipmentData) : 0;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId) {
      onNotify('Selecione um equipamento ou categoria técnica.', 'error');
      return;
    }
    if (
      scopeType === 'equipment' &&
      selectedEquipmentDataCount === 0 &&
      selectedContentIds.length === 0
    ) {
      onNotify(
        'Selecione pelo menos 1 dado do equipamento ou 1 conteúdo/manual para incluir no App.',
        'error'
      );
      return;
    }
    if (scopeType === 'category' && availableItems.length > 0 && selectedContentIds.length === 0) {
      onNotify('Selecione pelo menos 1 manual ou arquivo para incluir no App.', 'error');
      return;
    }

    const targetLabel =
      scopeType === 'equipment'
        ? selectedEquipment
          ? `${selectedEquipment.manufacturer} ${selectedEquipment.model}`
          : 'Equipamento'
        : selectedCategory?.name || 'Categoria Técnica';

    setGenerating(true);
    try {
      const existing = savedApps.find(
        (a) => a.scopeType === scopeType && a.targetId === targetId
      );
      const pkg = await createScopedAppPackage({
        existingId: existing?.id,
        publicationCode:
          existing?.publicationCode ||
          generatePublicationCode(
            scopeType === 'equipment' ? selectedEquipment?.model || targetLabel : targetLabel,
            savedApps.length + 1
          ),
        scopeType,
        targetId,
        targetLabel,
        appName: appName || targetLabel,
        shortName: shortName || targetLabel.slice(0, 12),
        description:
          description ||
          `Aplicativo técnico dedicado para ${targetLabel}.`,
        accentColor: customAccent,
        iconUrl: scopeType === 'equipment' ? selectedEquipment?.image : undefined,
        selectedContentIds,
        selectedEquipmentData:
          scopeType === 'equipment' ? selectedEquipmentData : undefined,
        published,
        accessMode,
        allowedRoles,
        expiresAt: expiresAt.trim() || undefined,
        createdBy: userName,
      });

      applyScopedManifestToDocument({
        scopeType: pkg.scopeType,
        targetId: pkg.targetId,
        appName: pkg.appName,
        shortName: pkg.shortName,
        description: pkg.description,
        themeColor: '#101B2D',
        selectedContentIds: pkg.selectedContentIds,
        selectedEquipmentData: pkg.selectedEquipmentData,
      });

      await onSaveApp(pkg);
      setActivePackage(pkg);
      onNotify(
        scopeType === 'equipment'
          ? `App "${pkg.appName}" gerado e publicado com ${selectedEquipmentDataCount} dado(s) da máquina e ${selectedContentIds.length} conteúdo(s)!`
          : `App "${pkg.appName}" gerado e publicado com ${selectedContentIds.length} arquivo(s) e QR Code!`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao gerar e salvar aplicativo no servidor.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!activePackage) return;
    try {
      await navigator.clipboard.writeText(activePackage.shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
      onNotify('Link do App copiado para compartilhar!', 'success');
    } catch {
      onNotify('Não foi possível copiar automaticamente. Copie o link exibido.', 'info');
    }
  };

  const handleNativeShare = async () => {
    if (!activePackage) return;
    const shareText = `Instale no celular o App "${activePackage.appName}": ${activePackage.description}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: activePackage.appName,
          text: shareText,
          url: activePackage.shareUrl,
        });
        onNotify('App compartilhado com sucesso!', 'success');
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }
    }
    await handleCopyShareUrl();
  };

  const handleInstallOnThisDevice = async () => {
    if (!activePackage) return;
    applyScopedManifestToDocument({
      scopeType: activePackage.scopeType,
      targetId: activePackage.targetId,
      appName: activePackage.appName,
      shortName: activePackage.shortName,
      description: activePackage.description,
      themeColor: '#101B2D',
      selectedContentIds: activePackage.selectedContentIds,
      selectedEquipmentData: activePackage.selectedEquipmentData,
    });

    if (isInstallable) {
      const ok = await install();
      if (ok) {
        onNotify(`App "${activePackage.shortName}" instalado na tela inicial!`, 'success');
        return;
      }
    }
    setShowMobileInstallSteps((v) => !v);
  };

  const whatsappHref = activePackage
    ? `https://wa.me/?text=${encodeURIComponent(
        `📲 *${activePackage.appName}*\n${activePackage.description}\n\nAbra no celular para instalar o App:\n${activePackage.shareUrl}`
      )}`
    : '#';

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-4xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-5 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-transparent dark:border-[#2A394E] shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
              <ShieldCheck className="w-4 h-4" />
              <span>Exclusivo Administrador · Instalador Mobile</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold truncate mt-0.5">
              Gerar e Compartilhar App para Celular
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Configuration Form */}
            <form onSubmit={handleGenerate} className="lg:col-span-7 space-y-4">
              {/* Scope Type Switcher */}
              <div>
                <span className="block text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] mb-2">
                  1. Tipo de Aplicativo Dedicado
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setScopeType('equipment');
                      if (equipmentList[0]) setTargetId(equipmentList[0].id);
                    }}
                    className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      scopeType === 'equipment'
                        ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] border-[#101B2D] dark:border-[#F28C28]'
                        : 'bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                    }`}
                  >
                    <Truck className="w-4 h-4" />
                    Por Equipamento
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setScopeType('category');
                      if (categories[0]) setTargetId(categories[0].id);
                    }}
                    className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      scopeType === 'category'
                        ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] border-[#101B2D] dark:border-[#F28C28]'
                        : 'bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    Por Categoria Técnica
                  </button>
                </div>
              </div>

              {/* Target Select */}
              <div>
                <label className="block text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] mb-1.5">
                  2. {scopeType === 'equipment' ? 'Selecionar Equipamento' : 'Selecionar Categoria Técnica'}
                </label>
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                >
                  {scopeType === 'equipment'
                    ? equipmentList.map((eq) => (
                        <option key={eq.id} value={eq.id}>
                          {eq.manufacturer} · {eq.model} ({eq.category})
                        </option>
                      ))
                    : categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                    Nome Completo do App *
                  </label>
                  <input
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    required
                    maxLength={80}
                    placeholder="Ex: EX1200-7 · Treinamento"
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                    Nome no Ícone do Celular (máx. 12) *
                  </label>
                  <input
                    value={shortName}
                    onChange={(e) => setShortName(e.target.value.slice(0, 12))}
                    required
                    maxLength={12}
                    placeholder="Ex: EX1200-7"
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm font-mono text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                  Descrição do Aplicativo
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={220}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                />
              </div>

              {/* Equipment Internal Data Selection (when scopeType === 'equipment') */}
              {scopeType === 'equipment' && selectedEquipment && (
                <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                      3A. Dados do Equipamento ({selectedEquipmentDataCount} selecionado(s))
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedEquipmentData(
                            buildDefaultEquipmentDataSelection(selectedEquipment)
                          )
                        }
                        className="px-2 py-1 rounded bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] cursor-pointer"
                      >
                        Todos Dados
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
                        className="px-2 py-1 rounded bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold text-slate-500 dark:text-[#9FB0C7] hover:border-[#F28C28] cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {(
                      [
                        {
                          key: 'operatingWeight' as EquipmentSpecFieldKey,
                          label: 'Peso Operacional',
                          value: selectedEquipment.operatingWeight,
                        },
                        {
                          key: 'enginePower' as EquipmentSpecFieldKey,
                          label: 'Potência Motor',
                          value: selectedEquipment.enginePower,
                        },
                        {
                          key: 'bucketOrPayload' as EquipmentSpecFieldKey,
                          label: 'Caçamba / Carga',
                          value: selectedEquipment.bucketOrPayload,
                        },
                        {
                          key: 'hydraulicPressure' as EquipmentSpecFieldKey,
                          label: 'Pressão Hidráulica',
                          value: selectedEquipment.hydraulicPressure,
                        },
                      ]
                    ).map((spec) => {
                      const checked = selectedEquipmentData.specFields.includes(spec.key);
                      return (
                        <label
                          key={spec.key}
                          className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer ${
                            checked
                              ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                              : 'bg-slate-100/60 dark:bg-[#131E2E]/50 border-slate-200 dark:border-[#2A394E] opacity-75'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSpecField(spec.key)}
                            className="w-3.5 h-3.5 mt-0.5 accent-[#F28C28] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="text-[10px] text-slate-500 dark:text-[#9FB0C7] block">
                              {spec.label}
                            </span>
                            <span className="font-mono font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate block">
                              {spec.value || 'Não informado'}
                            </span>
                          </div>
                        </label>
                      );
                    })}

                    <label
                      className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer sm:col-span-2 ${
                        selectedEquipmentData.includeDescription
                          ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                          : 'bg-slate-100/60 dark:bg-[#131E2E]/50 border-slate-200 dark:border-[#2A394E] opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedEquipmentData.includeDescription}
                        onChange={() =>
                          setSelectedEquipmentData((prev) => ({
                            ...prev,
                            includeDescription: !prev.includeDescription,
                          }))
                        }
                        className="w-3.5 h-3.5 mt-0.5 accent-[#F28C28] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] text-slate-500 dark:text-[#9FB0C7] block">
                          Descrição Técnica Geral
                        </span>
                        <span className="text-[#101B2D] dark:text-[#E9EDF2] line-clamp-2">
                          {selectedEquipment.description || 'Sem descrição cadastrada'}
                        </span>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer ${
                        selectedEquipmentData.includePhoto
                          ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                          : 'bg-slate-100/60 dark:bg-[#131E2E]/50 border-slate-200 dark:border-[#2A394E] opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedEquipmentData.includePhoto}
                        onChange={() =>
                          setSelectedEquipmentData((prev) => ({
                            ...prev,
                            includePhoto: !prev.includePhoto,
                          }))
                        }
                        className="w-3.5 h-3.5 mt-0.5 accent-[#F28C28] shrink-0"
                      />
                      <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                        Fotografia do Equipamento
                      </span>
                    </label>

                    <label
                      className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer ${
                        selectedEquipmentData.include3DModel
                          ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                          : 'bg-slate-100/60 dark:bg-[#131E2E]/50 border-slate-200 dark:border-[#2A394E] opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedEquipmentData.include3DModel}
                        onChange={() =>
                          setSelectedEquipmentData((prev) => ({
                            ...prev,
                            include3DModel: !prev.include3DModel,
                          }))
                        }
                        className="w-3.5 h-3.5 mt-0.5 accent-[#F28C28] shrink-0"
                      />
                      <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                        Modelo 3D & Cenário 3D ({(selectedEquipment.scene3DImages || []).length})
                      </span>
                    </label>

                    {equipmentCustomAssets.map((asset) => {
                      const checked = selectedEquipmentData.selected3DAssetIds.includes(asset.id);
                      return (
                        <label
                          key={asset.id}
                          className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer sm:col-span-2 ${
                            checked
                              ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                              : 'bg-slate-100/60 dark:bg-[#131E2E]/50 border-slate-200 dark:border-[#2A394E] opacity-75'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggle3DAsset(asset.id)}
                            className="w-3.5 h-3.5 mt-0.5 accent-[#F28C28] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate block">
                              Arquivo Máquina: {asset.fileName || asset.name}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500 dark:text-[#9FB0C7]">
                              {asset.sourceKind.toUpperCase()} · {asset.attachedImages.length} imagem(ns)
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Manual / File Selection for this Scoped App */}
              <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    {scopeType === 'equipment' ? '3B.' : '3.'} Selecionar Conteúdos, Manuais e Treinamentos ({selectedContentIds.length} de {availableItems.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedContentIds((prev) =>
                          Array.from(new Set([...prev, ...filteredItems.map((i) => i.id)]))
                        )
                      }
                      className="px-2 py-1 rounded bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] cursor-pointer"
                    >
                      Todos ({filteredItems.length})
                    </button>
                    {manualItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedContentIds(manualItems.map((i) => i.id))}
                        className="px-2 py-1 rounded bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold text-[#F28C28] hover:border-[#F28C28] cursor-pointer"
                      >
                        Manuais/PDFs ({manualItems.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedContentIds([])}
                      className="px-2 py-1 rounded bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold text-slate-500 dark:text-[#9FB0C7] hover:border-[#F28C28] cursor-pointer"
                    >
                      Limpar
                    </button>
                  </div>
                </div>

                {availableItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: 'Todos' },
                      { id: 'manuals', label: 'Manuais' },
                      { id: 'attachments', label: 'Com Anexos' },
                      { id: 'links', label: 'Com Links / Drive' },
                    ].map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setItemKindFilter(chip.id as typeof itemKindFilter)}
                        className={`px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                          itemKindFilter === chip.id
                            ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] border-[#101B2D] dark:border-[#F28C28]'
                            : 'bg-white dark:bg-[#131E2E] text-slate-600 dark:text-[#9FB0C7] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}

                {availableItems.length > 3 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      placeholder="Filtrar por título, nome do anexo ou link..."
                      className="w-full min-h-[36px] pl-8 pr-3 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                    />
                  </div>
                )}

                {filteredItems.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] py-2">
                    Nenhum manual, arquivo ou treinamento encontrado para esta seleção. Cadastre na Biblioteca Técnica primeiro.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                    {filteredItems.map((item) => {
                      const isChecked = selectedContentIds.includes(item.id);
                      const isDrive =
                        item.url.includes('drive.google.com') ||
                        item.url.includes('docs.google.com');
                      return (
                        <label
                          key={item.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-white dark:bg-[#131E2E] border-[#F28C28]'
                              : 'bg-slate-100/60 dark:bg-[#131E2E]/50 border-slate-200 dark:border-[#2A394E] opacity-80'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleItemSelection(item.id)}
                            className="w-4 h-4 mt-0.5 accent-[#F28C28] shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                                {item.title}
                              </p>
                              <FileText className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-[#9FB0C7] truncate">
                              {item.categoryName}
                              {item.subcategory ? ` · ${item.subcategory}` : ''}
                              {isDrive
                                ? ' · Google Drive'
                                : item.url
                                ? ' · URL Vinculada'
                                : ''}
                              {item.attachments.length > 0
                                ? ` · ${item.attachments.length} anexo(s)`
                                : ''}
                            </p>

                            {item.url && (
                              <div className="flex items-center gap-1 text-[10px] font-mono text-slate-500 dark:text-[#9FB0C7] truncate">
                                <Link2 className="w-3 h-3 text-[#F28C28] shrink-0" />
                                <span className="truncate">{item.url}</span>
                              </div>
                            )}

                            {item.videoUrl && (
                              <div className="flex items-center gap-1 text-[10px] font-mono text-slate-500 dark:text-[#9FB0C7] truncate">
                                <Video className="w-3 h-3 text-[#F28C28] shrink-0" />
                                <span className="truncate">{item.videoUrl}</span>
                              </div>
                            )}

                            {item.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {item.attachments.map((att) => (
                                  <span
                                    key={att.id}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] text-[10px] text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center gap-1 max-w-full"
                                  >
                                    <Paperclip className="w-2.5 h-2.5 text-[#F28C28] shrink-0" />
                                    <span className="truncate max-w-[180px]">{att.name}</span>
                                    <span className="font-mono text-slate-400 shrink-0">
                                      ({Math.max(1, Math.round(att.size / 1024))}KB)
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 4. Security & Publishing Policy */}
              <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#F28C28]" />
                    4. Política de Acesso & Publicação
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    {activePackage?.publicationCode ||
                      generatePublicationCode(shortName || targetId, savedApps.length + 1)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {[
                    { id: 'public', label: 'Visitante / QR' },
                    { id: 'authenticated', label: 'Login Google' },
                    { id: 'private', label: 'Privado (Perfis)' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setAccessMode(mode.id as AppAccessMode)}
                      className={`min-h-[36px] px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        accessMode === mode.id
                          ? 'bg-[#101B2D] text-[#F28C28] border-[#101B2D]'
                          : 'bg-white dark:bg-[#131E2E] border-slate-200 dark:border-[#2A394E] text-slate-600 dark:text-[#9FB0C7]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {accessMode !== 'public' && (
                  <div className="pt-1">
                    <label className="text-[11px] font-semibold block mb-1">
                      Validade do Link (opcional)
                    </label>
                    <input
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs"
                    />
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={published}
                    onChange={(e) => setPublished(e.target.checked)}
                    className="accent-[#F28C28]"
                  />
                  Publicado e ativo para acesso via link / QR Code
                </label>
              </div>

              <button
                type="submit"
                disabled={generating || !targetId}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                {generating
                  ? 'Gerando Pacote e QR Code...'
                  : activePackage
                  ? 'Atualizar App e Instalador Mobile'
                  : 'Gerar App com Instalador no Celular'}
              </button>
            </form>

            {/* Right: Mobile App Preview, Installer & Share */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-4 sm:p-5 flex flex-col justify-between gap-4">
              {activePackage ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-[#101B2D] text-white border border-[#2A394E]">
                      <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center font-display font-bold text-xs text-[#101B2D] shrink-0 overflow-hidden border border-white/15"
                        style={{ backgroundColor: activePackage.accentColor }}
                      >
                        {activePackage.iconUrl ? (
                          <img
                            src={activePackage.iconUrl}
                            alt={activePackage.shortName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          activePackage.shortName.slice(0, 4).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
                          {activePackage.publicationCode ? `${activePackage.publicationCode} · ` : ''}
                          {activePackage.scopeType === 'equipment'
                            ? 'App de Equipamento'
                            : 'App de Categoria Técnica'}
                        </span>
                        <h3 className="font-display font-bold text-sm truncate">
                          {activePackage.appName}
                        </h3>
                        <p className="text-[11px] text-slate-300 font-mono truncate">
                          Ícone: {activePackage.shortName}
                          {activePackage.selectedEquipmentData
                            ? ` · ${countSelectedEquipmentDataItems(activePackage.selectedEquipmentData)} dado(s)`
                            : ''}
                          {activePackage.selectedContentIds && activePackage.selectedContentIds.length > 0
                            ? ` · ${activePackage.selectedContentIds.length} arquivo(s)`
                            : ''}
                        </p>
                      </div>
                    </div>

                    {/* QR Code for instant mobile scan */}
                    <div className="bg-white rounded-xl p-3 border border-slate-200 flex flex-col items-center text-center gap-2">
                      <img
                        src={activePackage.qrCodeImage}
                        alt={`QR Code ${activePackage.appName}`}
                        className="w-36 h-36 object-contain"
                      />
                      <p className="text-[11px] text-slate-600 leading-snug">
                        Aponte a câmera do celular para abrir e instalar o App{' '}
                        <strong>{activePackage.shortName}</strong>.
                      </p>
                    </div>
                  </div>

                  {/* Mobile Install + Share Actions */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleInstallOnThisDevice}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Smartphone className="w-4 h-4" />
                      Instalar App neste Celular / PC
                    </button>

                    {showMobileInstallSteps && (
                      <div className="p-3 rounded-xl bg-white dark:bg-[#131E2E] border border-[#F28C28]/50 text-[11px] text-slate-700 dark:text-[#E9EDF2] space-y-1.5 leading-relaxed">
                        <p className="font-bold text-[#F28C28]">
                          Como instalar na Tela Inicial:
                        </p>
                        {isIOS ? (
                          <p>
                            No Safari (iPhone/iPad): toque em <strong>Compartilhar</strong> e selecione{' '}
                            <strong>Adicionar à Tela de Início</strong>.
                          </p>
                        ) : (
                          <p>
                            No Android (Chrome/Edge): abra o link pelo QR Code ou WhatsApp, toque no menu{' '}
                            <strong>⋮</strong> e selecione <strong>Instalar aplicativo</strong> ou{' '}
                            <strong>Adicionar à tela inicial</strong>.
                          </p>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleNativeShare}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#F28C28]" />
                        Compartilhar
                      </button>

                      <button
                        type="button"
                        onClick={handleCopyShareUrl}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#F28C28]" />
                        )}
                        {copied ? 'Copiado!' : 'Copiar Link'}
                      </button>

                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>

                      <a
                        href={activePackage.qrCodeImage}
                        download={`qrcode-app-${activePackage.shortName.toLowerCase().replace(/\s+/g, '-')}.png`}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                        Baixar QR
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenScopedPreview(activePackage)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                      Abrir App Gerado Agora
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-3 space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-[#101B2D] text-[#F28C28] flex items-center justify-center">
                    <QrCode className="w-7 h-7" />
                  </div>
                  <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                    Instalador & QR Code Pronto para Campo
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
                    Escolha o equipamento ou categoria técnica ao lado e clique em{' '}
                    <strong>Gerar App com Instalador no Celular</strong> para criar o link instalável, o manifesto móvel e o QR Code de compartilhamento.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Saved Generated Apps List */}
          {savedApps.length > 0 && (
            <section className="pt-4 border-t border-slate-200 dark:border-[#2A394E] space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7]">
                Apps Gerados pelo Administrador ({savedApps.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {savedApps.map((pkg) => (
                  <div
                    key={pkg.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex items-center justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setScopeType(pkg.scopeType);
                        setTargetId(pkg.targetId);
                        setActivePackage(pkg);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
                        {pkg.scopeType === 'equipment' ? 'Equipamento' : 'Categoria Técnica'} · {pkg.shortName}
                        {pkg.selectedContentIds?.length
                          ? ` · ${pkg.selectedContentIds.length} arquivo(s)`
                          : ''}
                      </span>
                      <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate block">
                        {pkg.appName}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setScopeType(pkg.scopeType);
                          setTargetId(pkg.targetId);
                          setActivePackage(pkg);
                        }}
                        title="Compartilhar / Instalar"
                        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-3 h-3 text-[#F28C28]" />
                        Abrir
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteApp(pkg.id)}
                        title="Excluir App gerado"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
