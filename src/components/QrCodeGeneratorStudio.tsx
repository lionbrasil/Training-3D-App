import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  Copy,
  Download,
  FileText,
  Link2,
  Printer,
  QrCode,
  RefreshCw,
  Share2,
  ShieldAlert,
  Smartphone,
  Truck,
} from 'lucide-react';
import { EquipmentModel, ScopedAppPackage, TrainingContent } from '../types/mining';
import {
  buildAuthorizedQrPayload,
  generateQrCodeDataUrl,
  generateQrCodeSvg,
} from '../services/qrService';
import { downloadEquipmentAndroidProject } from '../services/scopedAppService';
import { validateSafeUrl } from '../utils/security';

export type QrTargetKind = 'app' | 'equipment' | 'component' | 'content' | 'custom';

interface QrCodeGeneratorStudioProps {
  apps: ScopedAppPackage[];
  equipmentList: EquipmentModel[];
  contents: TrainingContent[];
  initialAppId?: string;
  canEditDestination?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const QrCodeGeneratorStudio: React.FC<QrCodeGeneratorStudioProps> = ({
  apps,
  equipmentList,
  contents,
  initialAppId,
  canEditDestination = true,
  onNotify,
}) => {
  const [targetKind, setTargetKind] = useState<QrTargetKind>(
    initialAppId || apps.length > 0 ? 'app' : 'equipment'
  );
  const [selectedAppId, setSelectedAppId] = useState<string>(
    initialAppId || apps[0]?.id || ''
  );
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>(
    equipmentList[0]?.id || ''
  );
  const [selectedComponentId, setSelectedComponentId] = useState<string>('');
  const [contentFilter, setContentFilter] = useState<
    'all' | 'manuals' | 'diagrams' | 'videos' | 'trainings'
  >('all');
  const [selectedContentId, setSelectedContentId] = useState<string>(
    contents[0]?.id || ''
  );
  const [customUrl, setCustomUrl] = useState<string>('');
  const [overrideDestinationUrl, setOverrideDestinationUrl] = useState<string>('');
  const [editingDestination, setEditingDestination] = useState(false);

  const [qrPngUrl, setQrPngUrl] = useState<string>('');
  const [qrSvgMarkup, setQrSvgMarkup] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (initialAppId) {
      setTargetKind('app');
      setSelectedAppId(initialAppId);
      setOverrideDestinationUrl('');
      setEditingDestination(false);
    }
  }, [initialAppId]);

  const activeApp = useMemo(
    () => apps.find((a) => a.id === selectedAppId) || apps[0] || null,
    [apps, selectedAppId]
  );

  const activeEquipment = useMemo(
    () =>
      equipmentList.find((e) => e.id === selectedEquipmentId) ||
      equipmentList[0] ||
      null,
    [equipmentList, selectedEquipmentId]
  );

  const availableComponents = useMemo(() => {
    const map = activeEquipment?.trainingProject?.components || {};
    return Object.values(map);
  }, [activeEquipment]);

  useEffect(() => {
    if (availableComponents.length > 0) {
      if (!availableComponents.some((c) => c.componentId === selectedComponentId)) {
        setSelectedComponentId(availableComponents[0].componentId);
      }
    } else {
      setSelectedComponentId('');
    }
  }, [availableComponents, selectedComponentId]);

  const filteredContents = useMemo(() => {
    const visible = contents.filter((c) => !c.hidden);
    if (contentFilter === 'manuals') {
      return visible.filter(
        (c) =>
          c.categoryId === 'cat-manuais' ||
          c.attachments.some((a) => a.kind === 'pdf') ||
          c.title.toLowerCase().includes('manual')
      );
    }
    if (contentFilter === 'diagrams') {
      return visible.filter(
        (c) =>
          c.categoryId === 'cat-hidraulica' ||
          c.categoryId === 'cat-eletrica' ||
          c.title.toLowerCase().includes('diagrama')
      );
    }
    if (contentFilter === 'videos') {
      return visible.filter(
        (c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl?.trim())
      );
    }
    if (contentFilter === 'trainings') {
      return visible.filter(
        (c) =>
          c.categoryId === 'cat-diagnostico' ||
          c.categoryId === 'cat-inspecao' ||
          c.categoryId === 'cat-seguranca' ||
          c.title.toLowerCase().includes('treinamento')
      );
    }
    return visible;
  }, [contents, contentFilter]);

  useEffect(() => {
    if (
      filteredContents.length > 0 &&
      !filteredContents.some((c) => c.id === selectedContentId)
    ) {
      setSelectedContentId(filteredContents[0].id);
    }
  }, [filteredContents, selectedContentId]);

  const activeContent = useMemo(
    () =>
      filteredContents.find((c) => c.id === selectedContentId) ||
      filteredContents[0] ||
      null,
    [filteredContents, selectedContentId]
  );

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://lionmining.training';

  const computedDestination = useMemo<{
    url: string;
    label: string;
    subtitle: string;
    isRestricted: boolean;
    isRevoked?: boolean;
  }>(() => {
    if (targetKind === 'app' && activeApp) {
      return {
        url: `${origin}/equipment/${encodeURIComponent(activeApp.slug)}`,
        label: activeApp.appName,
        subtitle: `${activeApp.publicationCode ? `${activeApp.publicationCode} · ` : ''}Acesso Livre Direto · v${activeApp.version}`,
        isRestricted: false,
        isRevoked: !activeApp.published,
      };
    }
    if (targetKind === 'equipment' && activeEquipment) {
      const linkedApp = apps.find(
        (a) => a.scopeType === 'equipment' && a.targetId === activeEquipment.id && a.published
      );
      return {
        url: linkedApp
          ? `${origin}/equipment/${encodeURIComponent(linkedApp.slug)}`
          : `${origin}/?equipment=${encodeURIComponent(activeEquipment.id)}`,
        label: `${activeEquipment.manufacturer} ${activeEquipment.model}`,
        subtitle: linkedApp
          ? `App Exclusivo ${linkedApp.publicationCode || linkedApp.slug} · Acesso Livre`
          : `Equipamento Central (Requer Admin) · ${activeEquipment.category}`,
        isRestricted: !linkedApp,
        isRevoked: false,
      };
    }
    if (targetKind === 'component' && activeEquipment) {
      const comp = availableComponents.find(
        (c) => c.componentId === selectedComponentId
      );
      const url = comp
        ? `${origin}/?equipment=${encodeURIComponent(
            activeEquipment.id
          )}&component=${encodeURIComponent(comp.componentId)}`
        : `${origin}/?equipment=${encodeURIComponent(activeEquipment.id)}`;
      return {
        url,
        label: comp?.name || `${activeEquipment.model} — Componente 3D`,
        subtitle: comp?.technicalCode
          ? `${activeEquipment.manufacturer} ${activeEquipment.model} · Código ${comp.technicalCode} (Acesso Admin/Instrutor)`
          : `${activeEquipment.manufacturer} ${activeEquipment.model} · Inspeção 3D (Acesso Admin/Instrutor)`,
        isRestricted: true,
        isRevoked: false,
      };
    }
    if (targetKind === 'content' && activeContent) {
      return {
        url: buildAuthorizedQrPayload(activeContent),
        label: activeContent.title,
        subtitle: `${activeContent.manufacturer} ${activeContent.equipmentModel} · ${activeContent.categoryName}`,
        isRestricted: activeContent.accessLevel === 'restricted',
      };
    }
    return {
      url: customUrl.trim() || `${origin}/`,
      label: 'Link Autorizado Personalizado',
      subtitle: 'Destino customizado',
      isRestricted: false,
    };
  }, [
    targetKind,
    activeApp,
    apps,
    activeEquipment,
    availableComponents,
    selectedComponentId,
    activeContent,
    customUrl,
    origin,
  ]);

  const effectiveUrl = useMemo(() => {
    const raw = overrideDestinationUrl.trim() || computedDestination.url;
    return raw;
  }, [overrideDestinationUrl, computedDestination.url]);

  useEffect(() => {
    let active = true;
    const check = validateSafeUrl(effectiveUrl);
    if (!check.valid || !check.normalized) {
      setUrlError(check.reason || 'URL de destino inválida.');
      setQrPngUrl('');
      setQrSvgMarkup('');
      return;
    }
    setUrlError(null);

    Promise.all([
      generateQrCodeDataUrl(check.normalized),
      generateQrCodeSvg(check.normalized),
    ])
      .then(([png, svg]) => {
        if (!active) return;
        setQrPngUrl(png);
        setQrSvgMarkup(svg);
      })
      .catch(() => {
        if (!active) return;
        setUrlError('Não foi possível renderizar o QR Code para este endereço.');
      });

    return () => {
      active = false;
    };
  }, [effectiveUrl, refreshTick]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      onNotify?.('Link copiado para a área de transferência!', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Não foi possível copiar automaticamente.', 'error');
    }
  };

  const handleDownloadPng = () => {
    if (!qrPngUrl) return;
    const link = document.createElement('a');
    link.href = qrPngUrl;
    const fileSlug = computedDestination.label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40);
    link.download = `qr-${fileSlug || 'lion-mining'}.png`;
    link.click();
    onNotify?.('QR Code PNG baixado!', 'success');
  };

  const handleDownloadSvg = () => {
    if (!qrSvgMarkup) return;
    const blob = new Blob([qrSvgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const fileSlug = computedDestination.label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40);
    link.download = `qr-${fileSlug || 'lion-mining'}.svg`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify?.('QR Code SVG vetorial baixado!', 'success');
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `QR Code — ${computedDestination.label}`,
          text: `${computedDestination.label} (${computedDestination.subtitle})`,
          url: effectiveUrl,
        });
        return;
      } catch {
        // user cancelled or fallback to copy
      }
    }
    await handleCopy();
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Config Column */}
        <div className="lg:col-span-7 bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#F28C28]" />
              Gerador de QR Code por Destino
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-1">
              Crie QR Codes para aplicativos individuais, máquinas da frota, componentes 3D, manuais ou vídeos técnicos.
            </p>
          </div>

          {/* Target Type Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { id: 'app', label: 'Aplicativo', icon: Smartphone },
              { id: 'equipment', label: 'Equipamento', icon: Truck },
              { id: 'component', label: 'Peça 3D', icon: Box },
              { id: 'content', label: 'Conteúdo', icon: FileText },
              { id: 'custom', label: 'URL Custom', icon: Link2 },
            ].map((item) => {
              const Icon = item.icon;
              const active = targetKind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTargetKind(item.id as QrTargetKind);
                    setOverrideDestinationUrl('');
                    setEditingDestination(false);
                  }}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] border-[#101B2D] dark:border-[#F28C28]'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#9FB0C7] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Target Specific Controls */}
          {targetKind === 'app' && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] block">
                Selecionar Aplicativo Gerado
              </label>
              {apps.length === 0 ? (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Nenhum aplicativo salvo ainda. Crie um novo aplicativo no App Builder.
                </p>
              ) : (
                <select
                  value={activeApp?.id || ''}
                  onChange={(e) => {
                    setSelectedAppId(e.target.value);
                    setOverrideDestinationUrl('');
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm font-medium text-[#101B2D] dark:text-[#E9EDF2]"
                >
                  {apps.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.appName} (/equipment/{app.slug})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {(targetKind === 'equipment' || targetKind === 'component') && (
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] block mb-1.5">
                  Equipamento
                </label>
                <select
                  value={activeEquipment?.id || ''}
                  onChange={(e) => {
                    setSelectedEquipmentId(e.target.value);
                    setOverrideDestinationUrl('');
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm font-medium text-[#101B2D] dark:text-[#E9EDF2]"
                >
                  {equipmentList.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.manufacturer} {eq.model} ({eq.category})
                    </option>
                  ))}
                </select>
              </div>

              {targetKind === 'component' && (
                <div>
                  <label className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] block mb-1.5">
                    Componente / Peça 3D para Etiqueta de Inspeção
                  </label>
                  {availableComponents.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7] bg-slate-50 dark:bg-[#1B2738] p-3 rounded-xl border border-slate-200 dark:border-[#2A394E]">
                      Este equipamento ainda não possui fichas de componentes 3D cadastradas. O QR apontará para o equipamento completo.
                    </p>
                  ) : (
                    <select
                      value={selectedComponentId}
                      onChange={(e) => {
                        setSelectedComponentId(e.target.value);
                        setOverrideDestinationUrl('');
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm font-medium text-[#101B2D] dark:text-[#E9EDF2]"
                    >
                      {availableComponents.map((comp) => (
                        <option key={comp.componentId} value={comp.componentId}>
                          {comp.name} {comp.technicalCode ? `(${comp.technicalCode})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          )}

          {targetKind === 'content' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'manuals', label: 'Manuais' },
                  { id: 'diagrams', label: 'Diagramas' },
                  { id: 'videos', label: 'Vídeos' },
                  { id: 'trainings', label: 'Treinamentos' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setContentFilter(f.id as typeof contentFilter)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      contentFilter === f.id
                        ? 'bg-[#F28C28] text-[#101B2D]'
                        : 'bg-slate-100 dark:bg-[#1B2738] text-slate-600 dark:text-[#9FB0C7]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <select
                value={activeContent?.id || ''}
                onChange={(e) => {
                  setSelectedContentId(e.target.value);
                  setOverrideDestinationUrl('');
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm font-medium text-[#101B2D] dark:text-[#E9EDF2]"
              >
                {filteredContents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.equipmentModel} — {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetKind === 'custom' && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] block">
                Endereço URL Autorizado (HTTPS ou Rota Interna)
              </label>
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://drive.google.com/... ou /equipment/ex1200-7"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </div>
          )}

          {/* Destination URL Editor */}
          <div className="pt-3 border-t border-slate-100 dark:border-[#202A36] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                URL de Destino do QR Code
              </span>
              {canEditDestination && targetKind !== 'custom' && (
                <button
                  type="button"
                  onClick={() => {
                    if (editingDestination) {
                      setOverrideDestinationUrl('');
                    } else {
                      setOverrideDestinationUrl(effectiveUrl);
                    }
                    setEditingDestination((v) => !v);
                  }}
                  className="text-xs font-semibold text-[#F28C28] hover:underline cursor-pointer"
                >
                  {editingDestination ? 'Restaurar URL padrão' : 'Editar destino'}
                </button>
              )}
            </div>

            {editingDestination ? (
              <input
                type="url"
                value={overrideDestinationUrl}
                onChange={(e) => setOverrideDestinationUrl(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#F28C28] bg-white dark:bg-[#1B2738] font-mono text-xs text-[#101B2D] dark:text-[#E9EDF2]"
              />
            ) : (
              <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] font-mono text-xs text-slate-700 dark:text-[#E9EDF2] break-all">
                {effectiveUrl}
              </div>
            )}

            {urlError && (
              <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {urlError}
              </p>
            )}

            {computedDestination.isRevoked && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-300 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Aplicativo revogado ou desativado! Enquanto permanecer desativado, este QR Code retorna acesso bloqueado no servidor.
                </span>
              </div>
            )}

            {computedDestination.isRestricted && !computedDestination.isRevoked && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Este destino aponta para a plataforma central administrativa. Para acesso livre direto em campo sem login, gere/vincule um Aplicativo Individual para este equipamento.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right Preview & Download Column */}
        <div className="lg:col-span-5 bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 flex flex-col items-center text-center space-y-4 print:border-0 print:shadow-none">
          <div className="w-full text-left border-b border-slate-100 dark:border-[#202A36] pb-3">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
              Etiqueta QR Pronta para Campo
            </p>
            <h3 className="font-display font-bold text-base text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 truncate">
              {computedDestination.label}
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#9FB0C7] truncate">
              {computedDestination.subtitle}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-white border-2 border-[#101B2D]/10 shadow-sm">
            {qrPngUrl ? (
              <img
                src={qrPngUrl}
                alt={`QR Code para ${computedDestination.label}`}
                className="w-56 h-56 object-contain"
              />
            ) : (
              <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-400">
                Gerando QR Code...
              </div>
            )}
          </div>

          <div className="w-full grid grid-cols-2 gap-2.5 print:hidden">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrPngUrl}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#F28C28]" />
              Baixar PNG
            </button>
            <button
              type="button"
              onClick={handleDownloadSvg}
              disabled={!qrSvgMarkup}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#F28C28]" />
              Baixar SVG
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#F28C28] cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copiado' : 'Copiar Link'}
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#F28C28] cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              Compartilhar
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-[#F28C28] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Imprimir Etiqueta
            </button>
            <button
              type="button"
              onClick={() => {
                setRefreshTick((n) => n + 1);
                onNotify?.('QR Code regenerado com sucesso.', 'info');
              }}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Regenerar QR
            </button>
          </div>

          {(targetKind === 'app' && activeApp) || (targetKind === 'equipment' && activeEquipment && apps.some((a) => a.scopeType === 'equipment' && a.targetId === activeEquipment.id && a.published)) ? (
            <button
              type="button"
              onClick={async () => {
                const targetApp =
                  targetKind === 'app'
                    ? activeApp
                    : apps.find((a) => a.scopeType === 'equipment' && a.targetId === activeEquipment?.id && a.published);
                if (!targetApp) return;
                const modelLbl = activeEquipment?.model || targetApp.shortName || targetApp.slug;
                const res = await downloadEquipmentAndroidProject(targetApp.id, modelLbl, true);
                if (res.ok) {
                  onNotify?.(`Pacote Android (${res.apkTarget}) baixado!`, 'success');
                } else {
                  onNotify?.(res.error || 'Falha ao exportar pacote Android APK.', 'error');
                }
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer print:hidden"
            >
              <Smartphone className="w-4 h-4 text-[#F28C28]" />
              Exportar Projeto APK Android deste Equipamento
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};
