import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckSquare,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Paperclip,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import {
  Component3DMetadata,
  ComponentAttachmentItem,
  ComponentAttachmentKind,
  TrainingContent,
  TrainingWorkspaceMode,
  UnifiedMediaViewerItem,
} from '../types/mining';
import { openExternalLinkSafely, validateSafeUrl, validateUploadedFile } from '../utils/security';

export interface DetectedComponentInfo {
  componentId: string;
  name: string;
  defaultSpec: string;
  worldCenter: [number, number, number];
  nodeName?: string;
}

interface ComponentInspectionDrawerProps {
  component: DetectedComponentInfo | null;
  metadata?: Component3DMetadata;
  workspaceMode: TrainingWorkspaceMode;
  libraryContents?: TrainingContent[];
  onClose: () => void;
  onSaveMetadata: (next: Component3DMetadata) => void;
  onOpenMediaItem?: (item: UnifiedMediaViewerItem) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const ATTACHMENT_KIND_META: Record<
  ComponentAttachmentKind,
  { label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pdf: { label: 'Manual Técnico em PDF', shortLabel: 'Manual PDF', icon: FileText },
  hydraulic_diagram: { label: 'Diagrama Hidráulico', shortLabel: 'Hidráulica', icon: Layers },
  electrical_diagram: { label: 'Diagrama Elétrico', shortLabel: 'Elétrica', icon: Layers },
  video_operation: { label: 'Vídeo de Funcionamento', shortLabel: 'Vídeo Operação', icon: Video },
  video_maintenance: { label: 'Vídeo de Manutenção', shortLabel: 'Vídeo Manutenção', icon: Film },
  url: { label: 'URL Externa', shortLabel: 'URL Externa', icon: Link2 },
  inspection: { label: 'Procedimento de Inspeção', shortLabel: 'Inspeção', icon: Wrench },
  checklist: { label: 'Checklist', shortLabel: 'Checklist', icon: CheckSquare },
  presentation: { label: 'Apresentação Técnica', shortLabel: 'Apresentação', icon: BookOpen },
  image: { label: 'Imagem Complementar', shortLabel: 'Imagem', icon: ImageIcon },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

export const ComponentInspectionDrawer: React.FC<ComponentInspectionDrawerProps> = ({
  component,
  metadata,
  workspaceMode,
  libraryContents = [],
  onClose,
  onSaveMetadata,
  onOpenMediaItem,
  onNotify,
}) => {
  const isInstructor = workspaceMode === 'instructor';
  const [editingFields, setEditingFields] = useState(false);
  const [showAttachForm, setShowAttachForm] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<ComponentAttachmentItem | null>(null);
  const [selectedLibraryOption, setSelectedLibraryOption] = useState('');
  const [linkedContentId, setLinkedContentId] = useState<string | undefined>(undefined);
  const [linkedAttachmentId, setLinkedAttachmentId] = useState<string | undefined>(undefined);

  const [form, setForm] = useState<Component3DMetadata>({
    componentId: component?.componentId || '',
    name: metadata?.name || component?.name || '',
    technicalCode: metadata?.technicalCode || '',
    functionDesc: metadata?.functionDesc || '',
    locationDesc: metadata?.locationDesc || '',
    operationDesc: metadata?.operationDesc || '',
    characteristics: metadata?.characteristics || '',
    possibleFailures: metadata?.possibleFailures || '',
    inspectionProcedures: metadata?.inspectionProcedures || '',
    complementaryInfo: metadata?.complementaryInfo || component?.defaultSpec || '',
    opacity: metadata?.opacity ?? 1,
    hidden: metadata?.hidden ?? false,
    xray: metadata?.xray ?? false,
    offset: metadata?.offset ?? [0, 0, 0],
    attachments: metadata?.attachments || [],
    updatedAt: metadata?.updatedAt || new Date().toISOString(),
  });

  // Attachment composer state
  const [attTitle, setAttTitle] = useState('');
  const [attKind, setAttKind] = useState<ComponentAttachmentKind>('pdf');
  const [attUrl, setAttUrl] = useState('');
  const [attDesc, setAttDesc] = useState('');
  const [attFileData, setAttFileData] = useState<{
    dataUrl: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
  } | null>(null);

  useEffect(() => {
    if (!component) return;
    setForm({
      componentId: component.componentId,
      name: metadata?.name || component.name,
      technicalCode: metadata?.technicalCode || '',
      functionDesc: metadata?.functionDesc || '',
      locationDesc: metadata?.locationDesc || '',
      operationDesc: metadata?.operationDesc || '',
      characteristics: metadata?.characteristics || '',
      possibleFailures: metadata?.possibleFailures || '',
      inspectionProcedures: metadata?.inspectionProcedures || '',
      complementaryInfo: metadata?.complementaryInfo || component.defaultSpec || '',
      opacity: metadata?.opacity ?? 1,
      hidden: metadata?.hidden ?? false,
      xray: metadata?.xray ?? false,
      offset: metadata?.offset ?? [0, 0, 0],
      attachments: metadata?.attachments || [],
      updatedAt: metadata?.updatedAt || new Date().toISOString(),
    });
    setEditingFields(false);
    setShowAttachForm(false);
    setPreviewAttachment(null);
  }, [component?.componentId, metadata]);

  if (!component) return null;

  const hasTechnicalContent = Boolean(
    form.technicalCode ||
      form.functionDesc ||
      form.locationDesc ||
      form.operationDesc ||
      form.characteristics ||
      form.possibleFailures ||
      form.inspectionProcedures
  );

  const handleSaveTechnicalFields = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor) return;
    const next: Component3DMetadata = {
      ...form,
      name: form.name.trim() || component.name,
      updatedAt: new Date().toISOString(),
    };
    onSaveMetadata(next);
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
      onNotify?.(`Arquivo "${file.name}" carregado para vínculo ao componente.`, 'info');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Falha ao ler arquivo.', 'error');
    }
  };

  const handleAddAttachment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor) return;
    const trimmedTitle = attTitle.trim() || attFileData?.fileName || ATTACHMENT_KIND_META[attKind].label;
    const urlCheck = validateSafeUrl(attUrl);
    if (attUrl.trim() && !urlCheck.valid) {
      onNotify?.(urlCheck.reason || 'URL inválida.', 'error');
      return;
    }
    if (!urlCheck.normalized && !attFileData && !attDesc.trim()) {
      onNotify?.('Informe um link URL, selecione um arquivo ou descreva o procedimento.', 'error');
      return;
    }

    const newItem: ComponentAttachmentItem = {
      id: `comp-att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmedTitle,
      kind: attKind,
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

    const next: Component3DMetadata = {
      ...form,
      attachments: [newItem, ...form.attachments],
      updatedAt: new Date().toISOString(),
    };
    setForm(next);
    onSaveMetadata(next);
    setAttTitle('');
    setAttUrl('');
    setAttDesc('');
    setAttFileData(null);
    setSelectedLibraryOption('');
    setLinkedContentId(undefined);
    setLinkedAttachmentId(undefined);
    setShowAttachForm(false);
    onNotify?.(`Conteúdo "${trimmedTitle}" vinculado ao componente!`, 'success');
  };

  const libraryLinkChoices = React.useMemo(() => {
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
      if (c.url) {
        list.push({
          key: `content:${c.id}:url`,
          label: `${c.title} · Link (${c.categoryName})`,
          title: c.title,
          kind: c.categoryId === 'cat-hidraulica' ? 'hydraulic_diagram' : 'url',
          url: c.url,
          contentId: c.id,
          description: c.description,
        });
      }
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
      for (const att of c.attachments || []) {
        list.push({
          key: `att:${c.id}:${att.id}`,
          label: `${c.title} → ${att.name} (${att.kind.toUpperCase()})`,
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

  const openAttachmentUnified = (att: ComponentAttachmentItem) => {
    if (onOpenMediaItem) {
      let resolvedUrl = att.url;
      let resolvedDataUrl = att.dataUrl;
      let resolvedMime = att.mimeType;
      if (!resolvedDataUrl && !resolvedUrl && att.linkedContentId) {
        const refContent = libraryContents.find((c) => c.id === att.linkedContentId);
        const refAtt = att.linkedAttachmentId
          ? refContent?.attachments?.find((a) => a.id === att.linkedAttachmentId)
          : refContent?.attachments?.[0];
        resolvedDataUrl = refAtt?.dataUrl;
        resolvedMime = refAtt?.mimeType || resolvedMime;
        resolvedUrl = refContent?.url || refContent?.videoUrl;
      }
      const mappedKind: UnifiedMediaViewerItem['kind'] =
        att.kind === 'pdf' || resolvedMime === 'application/pdf'
          ? 'pdf'
          : att.kind === 'image' || resolvedMime?.startsWith('image/')
          ? 'image'
          : att.kind === 'video_operation' ||
            att.kind === 'video_maintenance' ||
            resolvedMime?.startsWith('video/')
          ? 'video'
          : resolvedUrl
          ? 'link'
          : 'document';

      onOpenMediaItem({
        id: att.id,
        title: att.title,
        kind: mappedKind,
        url: resolvedUrl,
        dataUrl: resolvedDataUrl,
        mimeType: resolvedMime,
        description: att.description,
        componentId: component?.componentId,
        sourceLabel: `Componente: ${form.name}`,
      });
      return;
    }
    if (att.dataUrl) {
      setPreviewAttachment(att);
      return;
    }
    if (att.url) {
      openExternalLinkSafely(att.url);
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    if (!isInstructor) return;
    const next: Component3DMetadata = {
      ...form,
      attachments: form.attachments.filter((a) => a.id !== attId),
      updatedAt: new Date().toISOString(),
    };
    setForm(next);
    onSaveMetadata(next);
    onNotify?.('Anexo desvinculado do componente.', 'info');
  };

  const infoRows: Array<{ label: string; value: string; key: keyof Component3DMetadata }> = [
    { label: 'Nome do Componente', value: form.name, key: 'name' },
    { label: 'Identificação Técnica / Código', value: form.technicalCode, key: 'technicalCode' },
    { label: 'Função do Componente', value: form.functionDesc, key: 'functionDesc' },
    { label: 'Localização no Equipamento', value: form.locationDesc, key: 'locationDesc' },
    { label: 'Funcionamento', value: form.operationDesc, key: 'operationDesc' },
    { label: 'Principais Características', value: form.characteristics, key: 'characteristics' },
    { label: 'Possíveis Falhas', value: form.possibleFailures, key: 'possibleFailures' },
    { label: 'Procedimentos de Inspeção', value: form.inspectionProcedures, key: 'inspectionProcedures' },
    { label: 'Informações Complementares', value: form.complementaryInfo, key: 'complementaryInfo' },
  ];

  return (
    <div className="bg-white dark:bg-[#131E2E] rounded-2xl border-2 border-[#F28C28]/70 overflow-hidden shadow-lg">
      {/* Header */}
      <div className="bg-[#101B2D] text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10">
        <div className="min-w-0">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] block">
            MODO INSPEÇÃO TÉCNICA DE COMPONENTE
          </span>
          <h3 className="font-display text-base font-bold truncate">{form.name}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isInstructor && (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingFields((v) => !v);
                  setShowAttachForm(false);
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  editingFields
                    ? 'bg-[#F28C28] text-[#101B2D]'
                    : 'bg-[#202A36] hover:bg-[#2c3a4a] text-white'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                {editingFields ? 'Cancelar Edição' : 'Editar Dados Técnicos'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAttachForm((v) => !v);
                  setEditingFields(false);
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  showAttachForm
                    ? 'bg-emerald-500 text-[#101B2D]'
                    : 'bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D]'
                }`}
              >
                <Paperclip className="w-3.5 h-3.5" />
                Anexar Conteúdo ao Componente
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de inspeção"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-[#202A36] hover:bg-red-600/80 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5 max-h-[680px] overflow-y-auto">
        {/* Missing Technical Info Notice */}
        {!hasTechnicalContent && !editingFields && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" />
              <span>
                Este componente ainda não possui ficha técnica completa cadastrada pelo instrutor.
              </span>
            </div>
            {isInstructor && (
              <button
                type="button"
                onClick={() => setEditingFields(true)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Inserir Dados Manualmente
              </button>
            )}
          </div>
        )}

        {/* Instructor Technical Fields Editor */}
        {editingFields && isInstructor ? (
          <form onSubmit={handleSaveTechnicalFields} className="space-y-3 bg-slate-50 dark:bg-[#1B2738] p-4 rounded-xl border border-slate-200 dark:border-[#2A394E]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Nome do Componente *
                </span>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Identificação Técnica / Tag / Part Number
                </span>
                <input
                  type="text"
                  value={form.technicalCode}
                  onChange={(e) => setForm((f) => ({ ...f, technicalCode: e.target.value }))}
                  placeholder="Ex: HYD-PMP-01 / 4712045"
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Função do Componente
                </span>
                <textarea
                  rows={2}
                  value={form.functionDesc}
                  onChange={(e) => setForm((f) => ({ ...f, functionDesc: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Localização no Equipamento
                </span>
                <textarea
                  rows={2}
                  value={form.locationDesc}
                  onChange={(e) => setForm((f) => ({ ...f, locationDesc: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Funcionamento
                </span>
                <textarea
                  rows={2}
                  value={form.operationDesc}
                  onChange={(e) => setForm((f) => ({ ...f, operationDesc: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Principais Características
                </span>
                <textarea
                  rows={2}
                  value={form.characteristics}
                  onChange={(e) => setForm((f) => ({ ...f, characteristics: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Possíveis Falhas
                </span>
                <textarea
                  rows={2}
                  value={form.possibleFailures}
                  onChange={(e) => setForm((f) => ({ ...f, possibleFailures: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Procedimentos de Inspeção
                </span>
                <textarea
                  rows={2}
                  value={form.inspectionProcedures}
                  onChange={(e) => setForm((f) => ({ ...f, inspectionProcedures: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>
            </div>

            <label className="space-y-1 text-xs block">
              <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                Informações Complementares
              </span>
              <textarea
                rows={2}
                value={form.complementaryInfo}
                onChange={(e) => setForm((f) => ({ ...f, complementaryInfo: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingFields(false)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Salvar Informações Técnicas
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {infoRows.map((row) => (
              <div
                key={String(row.key)}
                className="p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50/70 dark:bg-[#1B2738]"
              >
                <span className="text-[10px] font-mono uppercase tracking-wide text-slate-500 dark:text-[#9FB0C7] block">
                  {row.label}
                </span>
                <p className="text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] mt-1 whitespace-pre-wrap leading-relaxed">
                  {row.value?.trim() || 'Não cadastrado pelo instrutor'}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Attach Content to Component Form */}
        {showAttachForm && isInstructor && (
          <form
            onSubmit={handleAddAttachment}
            className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2738] border-2 border-emerald-500/50 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                <Paperclip className="w-4 h-4 text-emerald-500" />
                Anexar Conteúdo ao Componente: {form.name}
              </h4>
              <button
                type="button"
                onClick={() => setShowAttachForm(false)}
                className="text-xs text-slate-500 hover:text-red-500 cursor-pointer"
              >
                Fechar
              </button>
            </div>

            {libraryLinkChoices.length > 0 && (
              <label className="space-y-1 text-xs block">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Reutilizar Arquivo/Link Existente da Biblioteca Técnica (sem reenviar)
                </span>
                <select
                  value={selectedLibraryOption}
                  onChange={(e) => handlePickLibraryOption(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                >
                  <option value="">— Selecionar arquivo/link cadastrado ou enviar novo abaixo —</option>
                  {libraryLinkChoices.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Tipo de Conteúdo Vinculado
                </span>
                <select
                  value={attKind}
                  onChange={(e) => setAttKind(e.target.value as ComponentAttachmentKind)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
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
                  Título do Documento / Vídeo / Link *
                </span>
                <input
                  type="text"
                  value={attTitle}
                  onChange={(e) => setAttTitle(e.target.value)}
                  placeholder="Ex: Diagrama Bomba Principal / Procedimento Torque"
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Link URL Externa (Google Drive, YouTube, Portal)
                </span>
                <input
                  type="url"
                  value={attUrl}
                  onChange={(e) => setAttUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                />
              </label>

              <div className="space-y-1">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Arquivo Local (PDF, Imagem, PPTX, MP4 até 25 MB)
                </span>
                <label className="min-h-[40px] px-3 py-2 rounded-lg border border-dashed border-slate-400 dark:border-[#3A4D66] bg-white dark:bg-[#131E2E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] flex items-center justify-between cursor-pointer">
                  <span className="truncate">
                    {attFileData ? attFileData.fileName : 'Selecionar arquivo do computador/celular'}
                  </span>
                  <Plus className="w-4 h-4 text-[#F28C28] shrink-0" />
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.pptx,.ppt,.mp4,.webm,.docx,.xlsx,.txt"
                    onChange={handleSelectAttachmentFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <label className="space-y-1 text-xs block">
              <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                Instruções / Checklist / Observações
              </span>
              <textarea
                rows={2}
                value={attDesc}
                onChange={(e) => setAttDesc(e.target.value)}
                placeholder="Descreva os pontos principais para consulta do aluno neste componente..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                className="min-h-[40px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Vincular ao Componente
              </button>
            </div>
          </form>
        )}

        {/* Linked Component Documents, Diagrams, Videos & Checklists */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-xs sm:text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
              <Paperclip className="w-4 h-4 text-[#F28C28]" />
              Conteúdos, Manuais, Diagramas e Vídeos Vinculados ({form.attachments.length})
            </h4>
            {!isInstructor && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] inline-flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 text-sky-400" />
                Modo Aluno (Somente consulta)
              </span>
            )}
          </div>

          {form.attachments.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-[#9FB0C7] bg-slate-50 dark:bg-[#1B2738] rounded-xl p-3.5">
              Nenhum manual, diagrama, vídeo ou URL vinculado a esta peça ainda.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {form.attachments.map((att) => {
                const meta = ATTACHMENT_KIND_META[att.kind] || ATTACHMENT_KIND_META.url;
                const Icon = meta.icon;
                return (
                  <div
                    key={att.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex flex-col justify-between gap-2.5"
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

                      {isInstructor && (
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachment(att.id)}
                          title="Remover vínculo"
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/70 dark:border-[#2A394E]">
                      {att.url && (
                        <button
                          type="button"
                          onClick={() => openAttachmentUnified(att)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3 text-[#F28C28]" />
                          Abrir no App
                        </button>
                      )}
                      {(att.dataUrl || att.linkedContentId) && (
                        <>
                          <button
                            type="button"
                            onClick={() => openAttachmentUnified(att)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            Visualizar
                          </button>
                          {att.dataUrl && (
                            <a
                              href={att.dataUrl}
                              download={att.fileName || att.title}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              Baixar
                            </a>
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

        {/* Inline Attachment Preview */}
        {previewAttachment?.dataUrl && (
          <div className="rounded-xl border border-[#F28C28] bg-slate-900 text-white p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold truncate">{previewAttachment.title}</span>
              <button
                type="button"
                onClick={() => setPreviewAttachment(null)}
                className="text-xs px-2 py-1 rounded bg-[#202A36] hover:bg-red-600/80 cursor-pointer"
              >
                Fechar Prévia
              </button>
            </div>
            {previewAttachment.mimeType?.startsWith('image/') ? (
              <img
                src={previewAttachment.dataUrl}
                alt={previewAttachment.title}
                className="w-full max-h-[360px] object-contain rounded-lg bg-black"
              />
            ) : previewAttachment.mimeType?.startsWith('video/') ? (
              <video
                src={previewAttachment.dataUrl}
                controls
                className="w-full max-h-[360px] rounded-lg bg-black"
              />
            ) : previewAttachment.mimeType === 'application/pdf' ||
              previewAttachment.fileName?.toLowerCase().endsWith('.pdf') ? (
              <iframe
                src={previewAttachment.dataUrl}
                title={previewAttachment.title}
                className="w-full h-[380px] rounded-lg bg-white"
              />
            ) : (
              <p className="text-xs text-slate-300">
                Prévia direta indisponível para este formato. Clique em "Baixar" acima para abrir no dispositivo.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
