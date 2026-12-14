import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Maximize2,
  Minimize2,
  Minus,
  Paperclip,
  Play,
  Plus,
  Save,
  Send,
  Trash2,
  Video,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import {
  Component3DMetadata,
  ComponentAttachmentItem,
  ComponentAttachmentKind,
  EquipmentModel,
  TrainingContent,
  UnifiedMediaViewerItem,
} from '../types/mining';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { EmbeddedMediaPlayer } from './EmbeddedMediaPlayer';
import {
  inferAttachmentKindFromUrl,
  isVideoLikeUrl,
  resolveComponentAttachmentToMediaItem,
  toEmbeddableVideoUrl,
} from '../utils/mediaEmbedUtils';
import { validateSafeUrl, validateUploadedFile } from '../utils/security';
import { askAiInstructor } from '../services/aiInstructorService';

export type SidePanelTab = 'contents' | 'specs' | 'ai';

interface Interactive3DSidePanelProps {
  equipment: EquipmentModel;
  selectedComponent: DetectedComponentInfo | null;
  allComponents: DetectedComponentInfo[];
  componentsMeta: Record<string, Component3DMetadata>;
  activeMediaItem: UnifiedMediaViewerItem | null;
  onSelectMediaItem: (item: UnifiedMediaViewerItem | null) => void;
  onSelectComponent: (componentId: string) => void;
  onSaveComponentMeta?: (nextMeta: Component3DMetadata) => void;
  libraryContents?: TrainingContent[];
  canEdit: boolean;
  appId?: string;
  appScopeToken?: string | null;
  isExpanded: boolean;
  isMinimized: boolean;
  onToggleExpand: () => void;
  onToggleMinimize: () => void;
  onClose: () => void;
  onHighlightComponent?: (componentId: string) => void;
  onSpeakText?: (text: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const ATTACHMENT_KIND_META: Record<
  ComponentAttachmentKind,
  { label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }
> = {
  video_operation: { label: 'Vídeo de Funcionamento / YouTube', shortLabel: 'Vídeo', icon: Video },
  video_maintenance: { label: 'Vídeo de Manutenção', shortLabel: 'Manutenção', icon: Film },
  pdf: { label: 'Manual Técnico em PDF', shortLabel: 'Manual PDF', icon: FileText },
  hydraulic_diagram: { label: 'Diagrama Hidráulico', shortLabel: 'Hidráulica', icon: Layers },
  electrical_diagram: { label: 'Diagrama Elétrico', shortLabel: 'Elétrica', icon: Layers },
  image: { label: 'Imagem Técnica', shortLabel: 'Imagem', icon: ImageIcon },
  url: { label: 'Link Externo / Portal', shortLabel: 'Link Externo', icon: Link2 },
  inspection: { label: 'Procedimento de Inspeção', shortLabel: 'Inspeção', icon: Wrench },
  checklist: { label: 'Checklist Operacional', shortLabel: 'Checklist', icon: CheckSquare },
  presentation: { label: 'Apresentação Técnica', shortLabel: 'Apresentação', icon: BookOpen },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

function buildEmptyMeta(comp: DetectedComponentInfo, existing?: Component3DMetadata): Component3DMetadata {
  return {
    componentId: comp.componentId,
    name: existing?.name || comp.name,
    technicalCode: existing?.technicalCode || '',
    functionDesc: existing?.functionDesc || '',
    locationDesc: existing?.locationDesc || '',
    operationDesc: existing?.operationDesc || '',
    characteristics: existing?.characteristics || '',
    possibleFailures: existing?.possibleFailures || '',
    inspectionProcedures: existing?.inspectionProcedures || '',
    complementaryInfo: existing?.complementaryInfo || comp.defaultSpec || '',
    opacity: existing?.opacity ?? 1,
    hidden: existing?.hidden ?? false,
    xray: existing?.xray ?? false,
    offset: existing?.offset ?? [0, 0, 0],
    attachments: existing?.attachments || [],
    updatedAt: existing?.updatedAt || new Date().toISOString(),
  };
}

export const Interactive3DSidePanel: React.FC<Interactive3DSidePanelProps> = ({
  equipment,
  selectedComponent,
  allComponents,
  componentsMeta,
  activeMediaItem,
  onSelectMediaItem,
  onSelectComponent,
  onSaveComponentMeta,
  libraryContents = [],
  canEdit,
  appId,
  appScopeToken,
  isExpanded,
  isMinimized,
  onToggleExpand,
  onToggleMinimize,
  onClose,
  onHighlightComponent,
  onSpeakText,
  onNotify,
}) => {
  const metadata = selectedComponent ? componentsMeta[selectedComponent.componentId] : undefined;

  const [activeTab, setActiveTab] = useState<SidePanelTab>('contents');
  const [editingFields, setEditingFields] = useState(false);
  const [showAttachForm, setShowAttachForm] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [batchText, setBatchText] = useState('');

  // Technical metadata form state
  const [form, setForm] = useState<Component3DMetadata>(() =>
    selectedComponent
      ? buildEmptyMeta(selectedComponent, metadata)
      : {
          componentId: '',
          name: '',
          technicalCode: '',
          functionDesc: '',
          locationDesc: '',
          operationDesc: '',
          characteristics: '',
          possibleFailures: '',
          inspectionProcedures: '',
          complementaryInfo: '',
          attachments: [],
          updatedAt: new Date().toISOString(),
        }
  );

  // Attachment composer state
  const [attTitle, setAttTitle] = useState('');
  const [attKind, setAttKind] = useState<ComponentAttachmentKind>('video_operation');
  const [attUrl, setAttUrl] = useState('');
  const [attDesc, setAttDesc] = useState('');
  const [selectedLibraryOption, setSelectedLibraryOption] = useState('');
  const [linkedContentId, setLinkedContentId] = useState<string | undefined>(undefined);
  const [linkedAttachmentId, setLinkedAttachmentId] = useState<string | undefined>(undefined);
  const [attFileData, setAttFileData] = useState<{
    dataUrl: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
  } | null>(null);

  // Inline AI Instructor Q&A state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<{
    question: string;
    text: string;
    recommendedAttachmentId?: string;
    recommendedAttachmentTitle?: string;
  } | null>(null);

  // Sync form when switching components or metadata updates
  useEffect(() => {
    if (!selectedComponent) return;
    setForm(buildEmptyMeta(selectedComponent, metadata));
    setEditingFields(false);
    setShowAttachForm(false);
    setAiAnswer(null);
  }, [selectedComponent?.componentId, metadata]);

  // Switch to contents tab automatically when an activeMediaItem opens for this component
  useEffect(() => {
    if (activeMediaItem) {
      setActiveTab('contents');
    }
  }, [activeMediaItem?.id]);

  const currentIndex = useMemo(() => {
    if (!selectedComponent) return -1;
    return allComponents.findIndex((c) => c.componentId === selectedComponent.componentId);
  }, [allComponents, selectedComponent]);

  const liveUrlPreviewItem = useMemo<UnifiedMediaViewerItem | null>(() => {
    const trimmed = attUrl.trim();
    if (!trimmed) return null;
    const check = validateSafeUrl(trimmed);
    if (!check.valid || !check.normalized) return null;
    if (!isVideoLikeUrl(check.normalized)) return null;
    const spec = toEmbeddableVideoUrl(check.normalized);
    if (!spec) return null;
    return {
      id: 'preview-url',
      title: attTitle.trim() || 'Prévia do Vídeo',
      kind: 'video',
      url: check.normalized,
    };
  }, [attTitle, attUrl]);

  const libraryLinkChoices = useMemo(() => {
    const list: Array<{
      key: string;
      label: string;
      title: string;
      kind: ComponentAttachmentKind;
      url?: string;
      dataUrl?: string;
      fileName?: string;
      mimeType?: string;
      fileSize?: number;
      contentId: string;
      attachmentId?: string;
      description?: string;
    }> = [];
    for (const c of libraryContents) {
      if (c.videoUrl) {
        list.push({
          key: `content:${c.id}:video`,
          label: `${c.title} · Vídeo`,
          title: `${c.title} (Vídeo)`,
          kind: 'video_operation',
          url: c.videoUrl,
          contentId: c.id,
          description: c.description,
        });
      }
      if (c.url) {
        list.push({
          key: `content:${c.id}:url`,
          label: `${c.title} · Link (${c.categoryName})`,
          title: c.title,
          kind: inferAttachmentKindFromUrl(c.url),
          url: c.url,
          contentId: c.id,
          description: c.description,
        });
      }
      for (const att of c.attachments || []) {
        list.push({
          key: `att:${c.id}:${att.id}`,
          label: `${c.title} -> ${att.name} (${att.kind.toUpperCase()})`,
          title: att.name.replace(/\.[^.]+$/, '') || c.title,
          kind:
            att.kind === 'pdf'
              ? 'pdf'
              : att.kind === 'image'
              ? 'image'
              : att.kind === 'video'
              ? 'video_maintenance'
              : 'presentation',
          dataUrl: att.dataUrl,
          fileName: att.name,
          mimeType: att.mimeType,
          fileSize: att.size,
          contentId: c.id,
          attachmentId: att.id,
          description: c.description,
        });
      }
    }
    return list;
  }, [libraryContents]);

  if (!selectedComponent) {
    return null;
  }

  const componentTitle = metadata?.name || selectedComponent.name;
  const attachments = metadata?.attachments || form.attachments || [];

  const handlePrevComponent = () => {
    if (allComponents.length <= 1) return;
    const prevIdx = currentIndex <= 0 ? allComponents.length - 1 : currentIndex - 1;
    const target = allComponents[prevIdx];
    if (target) {
      onSelectComponent(target.componentId);
      onHighlightComponent?.(target.componentId);
    }
  };

  const handleNextComponent = () => {
    if (allComponents.length <= 1) return;
    const nextIdx = (currentIndex + 1) % allComponents.length;
    const target = allComponents[nextIdx];
    if (target) {
      onSelectComponent(target.componentId);
      onHighlightComponent?.(target.componentId);
    }
  };

  const handleOpenAttachment = (att: ComponentAttachmentItem) => {
    const mediaItem = resolveComponentAttachmentToMediaItem(
      att,
      selectedComponent.componentId,
      componentTitle,
      libraryContents
    );
    onSelectMediaItem(mediaItem);
    setActiveTab('contents');
  };

  const handleSaveTechnicalFields = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !onSaveComponentMeta) return;
    const next: Component3DMetadata = {
      ...form,
      componentId: selectedComponent.componentId,
      name: form.name.trim() || selectedComponent.name,
      attachments,
      updatedAt: new Date().toISOString(),
    };
    onSaveComponentMeta(next);
    setEditingFields(false);
    onNotify?.(`Dados técnicos salvos para "${next.name}".`, 'success');
  };

  const handleSelectAttachmentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const expectedKind =
      attKind === 'image' ? 'image' : attKind === 'pdf' ? 'pdf' : 'any';
    const check = validateUploadedFile(file, expectedKind);
    if (!check.ok) {
      onNotify?.(check.error || 'Arquivo inválido.', 'error');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setAttFileData({
        dataUrl,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSize: file.size,
      });
      if (!attTitle.trim()) {
        setAttTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      onNotify?.(`Arquivo "${file.name}" carregado para vínculo.`, 'info');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Falha ao ler arquivo.', 'error');
    }
  };

  const handlePickLibraryOption = (key: string) => {
    setSelectedLibraryOption(key);
    const chosen = libraryLinkChoices.find((item) => item.key === key);
    if (!chosen) {
      setLinkedContentId(undefined);
      setLinkedAttachmentId(undefined);
      return;
    }
    setLinkedContentId(chosen.contentId);
    setLinkedAttachmentId(chosen.attachmentId);
    setAttTitle(chosen.title);
    setAttKind(chosen.kind);
    setAttUrl(chosen.url || '');
    setAttDesc(chosen.description || '');
    if (chosen.dataUrl && chosen.fileName) {
      setAttFileData({
        dataUrl: chosen.dataUrl,
        fileName: chosen.fileName,
        mimeType: chosen.mimeType || 'application/octet-stream',
        fileSize: chosen.fileSize || 0,
      });
    } else {
      setAttFileData(null);
    }
  };

  const handleAddSingleAttachment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !onSaveComponentMeta) return;
    const urlCheck = validateSafeUrl(attUrl);
    if (attUrl.trim() && !urlCheck.valid) {
      onNotify?.(urlCheck.reason || 'URL inválida.', 'error');
      return;
    }
    if (!urlCheck.normalized && !attFileData && !attDesc.trim()) {
      onNotify?.('Informe um link URL, selecione um arquivo ou descreva o procedimento.', 'error');
      return;
    }

    const effectiveKind =
      urlCheck.normalized && !attFileData && attKind === 'url'
        ? inferAttachmentKindFromUrl(urlCheck.normalized)
        : attKind;

    const trimmedTitle =
      attTitle.trim() ||
      attFileData?.fileName ||
      ATTACHMENT_KIND_META[effectiveKind]?.label ||
      'Conteúdo Técnico';

    const newItem: ComponentAttachmentItem = {
      id: `comp-att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmedTitle,
      kind: effectiveKind,
      url: urlCheck.normalized || undefined,
      dataUrl: attFileData?.dataUrl,
      fileName: attFileData?.fileName,
      mimeType: attFileData?.mimeType,
      fileSize: attFileData?.fileSize,
      linkedContentId,
      linkedAttachmentId,
      description: attDesc.trim() || undefined,
      addedAt: new Date().toISOString(),
    };

    const baseMeta = buildEmptyMeta(selectedComponent, metadata);
    const next: Component3DMetadata = {
      ...baseMeta,
      attachments: [newItem, ...baseMeta.attachments],
      updatedAt: new Date().toISOString(),
    };
    onSaveComponentMeta(next);
    setAttTitle('');
    setAttUrl('');
    setAttDesc('');
    setAttFileData(null);
    setSelectedLibraryOption('');
    setLinkedContentId(undefined);
    setLinkedAttachmentId(undefined);
    setShowAttachForm(false);
    setActiveTab('contents');
    onNotify?.(`Conteúdo "${trimmedTitle}" vinculado ao componente!`, 'success');
  };

  const handleAddBatchUrls = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !onSaveComponentMeta) return;
    const lines = batchText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      onNotify?.('Cole ao menos uma URL (uma por linha).', 'error');
      return;
    }

    const createdItems: ComponentAttachmentItem[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const pipeIdx = line.indexOf('|');
      const rawTitle = pipeIdx > 0 ? line.slice(0, pipeIdx).trim() : '';
      const rawUrl = pipeIdx > 0 ? line.slice(pipeIdx + 1).trim() : line;
      const check = validateSafeUrl(rawUrl);
      if (!check.valid || !check.normalized) {
        onNotify?.(`Linha ${i + 1} ignorada (URL inválida): ${rawUrl}`, 'error');
        continue;
      }
      const kind = inferAttachmentKindFromUrl(check.normalized);
      createdItems.push({
        id: `comp-att-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        title:
          rawTitle ||
          (kind === 'video_operation'
            ? `Vídeo Técnico ${i + 1} (${componentTitle})`
            : kind === 'pdf'
            ? `Manual PDF ${i + 1}`
            : `Referência Externa ${i + 1}`),
        kind,
        url: check.normalized,
        addedAt: new Date().toISOString(),
      });
    }

    if (createdItems.length === 0) return;

    const baseMeta = buildEmptyMeta(selectedComponent, metadata);
    const next: Component3DMetadata = {
      ...baseMeta,
      attachments: [...createdItems, ...baseMeta.attachments],
      updatedAt: new Date().toISOString(),
    };
    onSaveComponentMeta(next);
    setBatchText('');
    setBatchMode(false);
    setShowAttachForm(false);
    setActiveTab('contents');
    onNotify?.(`${createdItems.length} link(s) vinculados ao componente!`, 'success');
  };

  const handleRemoveAttachment = (attId: string) => {
    if (!canEdit || !onSaveComponentMeta) return;
    const baseMeta = buildEmptyMeta(selectedComponent, metadata);
    const next: Component3DMetadata = {
      ...baseMeta,
      attachments: baseMeta.attachments.filter((a) => a.id !== attId),
      updatedAt: new Date().toISOString(),
    };
    onSaveComponentMeta(next);
    if (activeMediaItem?.id === attId) {
      onSelectMediaItem(null);
    }
    onNotify?.('Conteúdo removido deste componente.', 'info');
  };

  const handleAskAi = async (customQuestion?: string) => {
    const q = (customQuestion ?? aiQuestion).trim();
    if (!q || aiLoading) return;
    setAiLoading(true);
    if (!customQuestion) setAiQuestion('');

    try {
      const res = await askAiInstructor({
        question: q,
        language: 'pt-BR',
        equipment,
        componentsMeta,
        detectedComponents: allComponents,
        selectedComponentId: selectedComponent.componentId,
        appScopeToken,
      });

      const targetId = res.matchedComponentId || selectedComponent.componentId;
      const targetMeta = componentsMeta[targetId];
      const targetAtts = targetMeta?.attachments || [];

      setAiAnswer({
        question: q,
        text: res.answerText,
        recommendedAttachmentId: res.recommendedAttachmentId,
        recommendedAttachmentTitle: res.recommendedAttachmentTitle,
      });

      if (res.suggestedAction === 'open_content' && res.recommendedAttachmentId) {
        const att = targetAtts.find((a) => a.id === res.recommendedAttachmentId);
        if (att) {
          if (targetId !== selectedComponent.componentId) {
            onSelectComponent(targetId);
          }
          const mediaItem = resolveComponentAttachmentToMediaItem(
            att,
            targetId,
            targetMeta?.name || componentTitle,
            libraryContents
          );
          onSelectMediaItem(mediaItem);
          setActiveTab('contents');
        }
      }
    } catch {
      setAiAnswer({
        question: q,
        text: 'Não foi possível consultar o Instrutor IA agora. Verifique sua conexão e tente novamente.',
      });
    } finally {
      setAiLoading(false);
    }
  };

  // Minimized Floating Bar
  if (isMinimized) {
    return (
      <div className="bg-[#101B2D] text-white rounded-xl border border-[#F28C28]/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
        <div className="flex items-center gap-2 min-w-0">
          <Video className="w-4 h-4 text-[#F28C28] shrink-0" />
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] block">
              Área 2 Minimizada
            </span>
            <span className="text-xs font-bold truncate block">
              {componentTitle} ({attachments.length} item{attachments.length === 1 ? '' : 's'})
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-gesture-target="true"
            onClick={onToggleMinimize}
            className="min-h-[36px] px-3 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
          >
            Restaurar Painel
          </button>
          <button
            type="button"
            data-gesture-target="true"
            onClick={onClose}
            aria-label="Fechar painel lateral"
            className="min-h-[36px] min-w-[36px] rounded-lg bg-[#202A36] hover:bg-red-600/80 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const infoRows: Array<{ label: string; value: string }> = [
    { label: 'Código / Part Number', value: form.technicalCode },
    { label: 'Função', value: form.functionDesc },
    { label: 'Localização no Equipamento', value: form.locationDesc },
    { label: 'Funcionamento', value: form.operationDesc },
    { label: 'Características Principais', value: form.characteristics },
    { label: 'Possíveis Falhas', value: form.possibleFailures },
    { label: 'Procedimentos de Inspeção', value: form.inspectionProcedures },
    { label: 'Observações Técnicas', value: form.complementaryInfo },
  ];

  const hasAnyTechData = infoRows.some((r) => Boolean(r.value?.trim()));

  return (
    <aside
      aria-label="Conteúdo interativo do objeto 3D"
      className="h-full flex flex-col bg-white dark:bg-[#131E2E] rounded-xl border border-slate-200 dark:border-[#2A394E] overflow-hidden shadow-lg"
    >
      {/* Header Bar */}
      <div className="bg-[#101B2D] text-white px-3.5 py-2.5 border-b border-white/10 shrink-0 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
              <span>ÁREA 2 · OBJETO 3D INTERATIVO</span>
              {metadata?.technicalCode && (
                <span className="text-slate-300">· {metadata.technicalCode}</span>
              )}
            </div>
            <h3 className="font-display text-sm sm:text-base font-bold text-white truncate mt-0.5">
              {componentTitle}
            </h3>
            <p className="text-[11px] font-mono text-slate-400 truncate">
              ID: {selectedComponent.componentId}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onHighlightComponent && (
              <button
                type="button"
                data-gesture-target="true"
                onClick={() => onHighlightComponent(selectedComponent.componentId)}
                title="Focar peça no modelo 3D"
                className="min-h-[34px] min-w-[34px] rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[#F28C28] flex items-center justify-center cursor-pointer"
              >
                <Crosshair className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              data-gesture-target="true"
              onClick={onToggleMinimize}
              title="Minimizar painel"
              className="hidden lg:flex min-h-[34px] min-w-[34px] rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 items-center justify-center cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-gesture-target="true"
              onClick={onToggleExpand}
              title={isExpanded ? 'Restaurar largura padrão' : 'Expandir painel'}
              className="hidden lg:flex min-h-[34px] min-w-[34px] rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 items-center justify-center cursor-pointer"
            >
              {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              data-gesture-target="true"
              onClick={onClose}
              aria-label="Fechar painel interativo"
              className="min-h-[34px] min-w-[34px] rounded-lg bg-[#202A36] hover:bg-red-600/80 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Component prev/next switcher + internal tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-gesture-target="true"
              onClick={() => setActiveTab('contents')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'contents'
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              Conteúdos ({attachments.length})
            </button>
            <button
              type="button"
              data-gesture-target="true"
              onClick={() => setActiveTab('specs')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'specs'
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Ficha
            </button>
            <button
              type="button"
              data-gesture-target="true"
              onClick={() => setActiveTab('ai')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'ai'
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              Instrutor IA
            </button>
          </div>

          {allComponents.length > 1 && (
            <div className="flex items-center gap-1 text-[11px] font-mono text-slate-300">
              <button
                type="button"
                data-gesture-target="true"
                onClick={handlePrevComponent}
                title="Componente anterior"
                className="min-h-[30px] min-w-[30px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-1 tabular-nums">
                {currentIndex >= 0 ? `${currentIndex + 1}/${allComponents.length}` : allComponents.length}
              </span>
              <button
                type="button"
                data-gesture-target="true"
                onClick={handleNextComponent}
                title="Próximo componente"
                className="min-h-[30px] min-w-[30px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Scrollable Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
        {/* TAB 1: CONTEÚDOS & PLAYER INTEGRADO */}
        {activeTab === 'contents' && (
          <div className="space-y-3.5">
            {canEdit && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-[#9FB0C7]">
                  Recursos vinculados exclusivamente a este objeto 3D:
                </span>
                <button
                  type="button"
                  onClick={() => setShowAttachForm((v) => !v)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    showAttachForm
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showAttachForm ? 'Fechar Formulário' : 'Adicionar Vídeo / Link / PDF'}
                </button>
              </div>
            )}

            {/* Admin Attachment Form directly inside Area 2 */}
            {canEdit && showAttachForm && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-emerald-500/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-emerald-500" />
                    Vincular ao componente: {componentTitle}
                  </h4>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setBatchMode(false)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        !batchMode
                          ? 'bg-[#101B2D] text-[#F28C28]'
                          : 'text-slate-500 dark:text-[#9FB0C7]'
                      }`}
                    >
                      1 Item + Prévia
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchMode(true)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        batchMode
                          ? 'bg-[#101B2D] text-[#F28C28]'
                          : 'text-slate-500 dark:text-[#9FB0C7]'
                      }`}
                    >
                      Vários Links
                    </button>
                  </div>
                </div>

                {batchMode ? (
                  <form onSubmit={handleAddBatchUrls} className="space-y-2.5 text-xs">
                    <label className="space-y-1 block">
                      <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                        Cole vários links (1 por linha ou &ldquo;Título | URL&rdquo;)
                      </span>
                      <textarea
                        rows={4}
                        value={batchText}
                        onChange={(e) => setBatchText(e.target.value)}
                        placeholder={
                          'Operação do Componente | https://youtu.be/nf1peOs8qfU\nhttps://exemplo.com/manual.pdf'
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2] font-mono text-[11px]"
                      />
                    </label>
                    <div className="flex justify-end gap-2">
                      <button
                        type="submit"
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Salvar Links em Lote
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleAddSingleAttachment} className="space-y-2.5 text-xs">
                    {libraryLinkChoices.length > 0 && (
                      <label className="space-y-1 block">
                        <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                          Ou reutilizar item da Biblioteca Técnica
                        </span>
                        <select
                          value={selectedLibraryOption}
                          onChange={(e) => handlePickLibraryOption(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                        >
                          <option value="">— Inserir novo link/arquivo abaixo —</option>
                          {libraryLinkChoices.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                          Tipo
                        </span>
                        <select
                          value={attKind}
                          onChange={(e) => setAttKind(e.target.value as ComponentAttachmentKind)}
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                        >
                          {(Object.keys(ATTACHMENT_KIND_META) as ComponentAttachmentKind[]).map((k) => (
                            <option key={k} value={k}>
                              {ATTACHMENT_KIND_META[k].label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                          Título *
                        </span>
                        <input
                          type="text"
                          value={attTitle}
                          onChange={(e) => setAttTitle(e.target.value)}
                          placeholder="Ex: Vídeo de Demonstração"
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                        URL (YouTube, Vimeo, Vídeo, PDF ou Página Externa)
                      </span>
                      <input
                        type="url"
                        value={attUrl}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAttUrl(val);
                          if (isVideoLikeUrl(val)) {
                            setAttKind('video_operation');
                          }
                        }}
                        placeholder="https://youtu.be/nf1peOs8qfU"
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                      />
                    </label>

                    {/* Live Embedded Video Preview before saving */}
                    {liveUrlPreviewItem && (
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
                          Pré-visualização do Vídeo (incorporado):
                        </span>
                        <EmbeddedMediaPlayer item={liveUrlPreviewItem} appId={appId} compact />
                      </div>
                    )}

                    <div className="space-y-1">
                      <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                        Ou enviar arquivo local (PDF, Imagem, MP4)
                      </span>
                      <label className="min-h-[38px] px-3 py-1.5 rounded-lg border border-dashed border-slate-400 dark:border-[#3A4D66] bg-white dark:bg-[#131E2E] flex items-center justify-between cursor-pointer">
                        <span className="truncate">
                          {attFileData ? attFileData.fileName : 'Selecionar arquivo...'}
                        </span>
                        <Plus className="w-4 h-4 text-[#F28C28] shrink-0" />
                        <input
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.mp4,.webm,.pptx,.ppt,.docx,.xlsx,.txt"
                          onChange={handleSelectAttachmentFile}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <label className="space-y-1 block">
                      <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                        Descrição / Procedimento (opcional)
                      </span>
                      <textarea
                        rows={2}
                        value={attDesc}
                        onChange={(e) => setAttDesc(e.target.value)}
                        placeholder="Instruções técnicas exibidas ao aluno..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                      />
                    </label>

                    <div className="flex justify-end gap-2">
                      <button
                        type="submit"
                        className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Salvar no Componente
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Embedded Active Media Player inside Área 2 */}
            {activeMediaItem && (
              <div className="space-y-2 rounded-xl border border-[#F28C28]/70 bg-slate-900/95 p-2.5 text-white">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
                      Reproduzindo em Área 2
                    </span>
                    <h4 className="text-xs sm:text-sm font-bold truncate">
                      {activeMediaItem.title}
                    </h4>
                  </div>
                  <button
                    type="button"
                    data-gesture-target="true"
                    onClick={() => onSelectMediaItem(null)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    Fechar Mídia
                  </button>
                </div>
                {activeMediaItem.description && (
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {activeMediaItem.description}
                  </p>
                )}
                <EmbeddedMediaPlayer item={activeMediaItem} appId={appId} compact />
              </div>
            )}

            {/* Playlist / Linked Items exclusively for this component */}
            {attachments.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Nenhum vídeo, PDF, imagem ou link vinculado a <strong>{componentTitle}</strong> ainda.
                </p>
                {!canEdit && hasAnyTechData && (
                  <button
                    type="button"
                    data-gesture-target="true"
                    onClick={() => setActiveTab('specs')}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                  >
                    Ver Ficha Técnica
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {attachments.map((att) => {
                  const meta = ATTACHMENT_KIND_META[att.kind] || ATTACHMENT_KIND_META.url;
                  const Icon = meta.icon;
                  const isActive = activeMediaItem?.id === att.id;
                  const isVideo =
                    att.kind === 'video_operation' ||
                    att.kind === 'video_maintenance' ||
                    (att.url ? isVideoLikeUrl(att.url) : false) ||
                    Boolean(att.mimeType?.startsWith('video/'));

                  return (
                    <div
                      key={att.id}
                      className={`p-3 rounded-xl border transition-colors flex flex-col gap-2 ${
                        isActive
                          ? 'border-[#F28C28] bg-[#F28C28]/10 dark:bg-[#F28C28]/15'
                          : 'border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] font-mono font-bold text-[#F28C28] block">
                              {meta.shortLabel}
                            </span>
                            <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                              {att.title}
                            </p>
                            {att.description && (
                              <p className="text-[11px] text-slate-600 dark:text-[#9FB0C7] mt-0.5 line-clamp-2">
                                {att.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAttachment(att.id)}
                            title="Remover vínculo"
                            className="min-h-[32px] min-w-[32px] rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-950/40 flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-[#2A394E]">
                        <button
                          type="button"
                          data-gesture-target="true"
                          onClick={() => handleOpenAttachment(att)}
                          className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                            isActive
                              ? 'bg-[#101B2D] text-[#F28C28]'
                              : 'bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D]'
                          }`}
                        >
                          {isVideo ? <Play className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                          {isActive
                            ? 'Em exibição'
                            : isVideo
                            ? 'Assistir aqui'
                            : 'Abrir no Painel'}
                        </button>

                        {att.url && (
                          <a
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3 text-[#F28C28]" />
                            Link
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: FICHA TÉCNICA & EDIÇÃO */}
        {activeTab === 'specs' && (
          <div className="space-y-3">
            {canEdit && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditingFields((v) => !v)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    editingFields
                      ? 'bg-[#F28C28] text-[#101B2D]'
                      : 'bg-[#101B2D] text-white'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {editingFields ? 'Cancelar Edição' : 'Editar Ficha Técnica'}
                </button>
              </div>
            )}

            {editingFields && canEdit ? (
              <form onSubmit={handleSaveTechnicalFields} className="space-y-2.5 text-xs">
                <label className="space-y-1 block">
                  <span className="font-semibold block">Nome do Componente *</span>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Código / Tag / Part Number</span>
                  <input
                    type="text"
                    value={form.technicalCode}
                    onChange={(e) => setForm((f) => ({ ...f, technicalCode: e.target.value }))}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Função</span>
                  <textarea
                    rows={2}
                    value={form.functionDesc}
                    onChange={(e) => setForm((f) => ({ ...f, functionDesc: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Localização</span>
                  <textarea
                    rows={2}
                    value={form.locationDesc}
                    onChange={(e) => setForm((f) => ({ ...f, locationDesc: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Funcionamento</span>
                  <textarea
                    rows={2}
                    value={form.operationDesc}
                    onChange={(e) => setForm((f) => ({ ...f, operationDesc: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Características Principais</span>
                  <textarea
                    rows={2}
                    value={form.characteristics}
                    onChange={(e) => setForm((f) => ({ ...f, characteristics: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Possíveis Falhas</span>
                  <textarea
                    rows={2}
                    value={form.possibleFailures}
                    onChange={(e) => setForm((f) => ({ ...f, possibleFailures: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold block">Procedimentos de Inspeção</span>
                  <textarea
                    rows={2}
                    value={form.inspectionProcedures}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, inspectionProcedures: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738]"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Salvar Ficha Técnica
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-2">
                {!hasAnyTechData && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" />
                    <span>
                      Ficha técnica detalhada ainda não cadastrada para este componente.
                    </span>
                  </div>
                )}
                {infoRows.map((row) => (
                  <div
                    key={row.label}
                    className="p-2.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50/70 dark:bg-[#1B2738]"
                  >
                    <span className="text-[10px] font-mono uppercase tracking-wide text-slate-500 dark:text-[#9FB0C7] block">
                      {row.label}
                    </span>
                    <p className="text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 whitespace-pre-wrap leading-relaxed">
                      {row.value?.trim() || 'Não cadastrado'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: INSTRUTOR IA INTEGRADO AO OBJETO 3D */}
        {activeTab === 'ai' && (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-2">
              <p className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                Pergunte sobre <strong>{componentTitle}</strong>:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Explique o funcionamento deste sistema.',
                  'Quero assistir ao vídeo deste componente.',
                  'Quais procedimentos de inspeção deste componente?',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    data-gesture-target="true"
                    disabled={aiLoading}
                    onClick={() => void handleAskAi(prompt)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] hover:border-[#F28C28] border border-slate-200 dark:border-[#2A394E] text-[11px] font-semibold text-left cursor-pointer disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAi();
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder="Digite sua dúvida técnica..."
                className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              />
              <button
                type="submit"
                disabled={aiLoading || !aiQuestion.trim()}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] disabled:opacity-50 text-[#101B2D] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {aiLoading ? 'Consultando...' : 'Enviar'}
              </button>
            </form>

            {aiAnswer && (
              <div className="p-3.5 rounded-xl border border-[#F28C28]/60 bg-[#101B2D] text-white space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-[#F28C28]">
                    Resposta do Instrutor IA
                  </span>
                  {onSpeakText && (
                    <button
                      type="button"
                      data-gesture-target="true"
                      onClick={() => onSpeakText(aiAnswer.text)}
                      className="min-h-[30px] px-2 py-0.5 rounded bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3 text-[#F28C28]" />
                      Ouvir
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-wrap">
                  {aiAnswer.text}
                </p>

                {aiAnswer.recommendedAttachmentId && (
                  <button
                    type="button"
                    data-gesture-target="true"
                    onClick={() => {
                      const att = attachments.find(
                        (a) => a.id === aiAnswer.recommendedAttachmentId
                      );
                      if (att) handleOpenAttachment(att);
                    }}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Abrir Conteúdo: {aiAnswer.recommendedAttachmentTitle || 'Mídia Recomendada'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
