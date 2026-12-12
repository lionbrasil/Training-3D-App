import React, { useMemo, useState } from 'react';
import {
  AlignCenter,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  Globe,
  Hand,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  Move3d,
  Paperclip,
  Play,
  Plus,
  RotateCw,
  Scale,
  Smartphone,
  Sparkles,
  Trash2,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import {
  Annotation3DItem,
  AnnotationAnchorMode,
  AnnotationAttachmentItem,
  ScopedAppPackage,
  TrainingContent,
} from '../types/mining';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { AnnotationTransformMode } from './Scene3DOverlays';
import {
  openExternalLinkSafely,
  validateSafeUrl,
  validateUploadedFile,
} from '../utils/security';

const ATTACHMENT_KIND_OPTIONS: Array<{
  id: AnnotationAttachmentItem['kind'];
  label: string;
}> = [
  { id: 'hydraulic_diagram', label: 'Diagrama Hidráulico' },
  { id: 'electrical_diagram', label: 'Diagrama Elétrico' },
  { id: 'video_operation', label: 'Vídeo de Operação' },
  { id: 'video_maintenance', label: 'Vídeo de Manutenção' },
  { id: 'pdf', label: 'Manual / PDF Técnico' },
  { id: 'inspection', label: 'Procedimento de Inspeção' },
  { id: 'checklist', label: 'Checklist Técnico' },
  { id: 'url', label: 'Link Externo (Drive / Web)' },
  { id: 'image', label: 'Imagem / Esquema' },
  { id: 'presentation', label: 'Apresentação / Aula' },
  { id: 'library_content', label: 'Vincular Conteúdo da Biblioteca' },
  { id: 'app_builder', label: 'Vincular App Gerado (App Builder)' },
];

const ICON_OPTIONS = [
  { id: '', label: 'Sem ícone' },
  { id: 'droplets', label: 'Hidráulica (HID)' },
  { id: 'zap', label: 'Elétrica (ELE)' },
  { id: 'wrench', label: 'Inspeção (INSP)' },
  { id: 'shield', label: 'Segurança (LOTO)' },
  { id: 'gauge', label: 'Pressão / Manômetro (BAR)' },
  { id: 'book', label: 'Manual / PDF (DOC)' },
  { id: 'video', label: 'Vídeo (VID)' },
  { id: 'alert', label: 'Alerta (!)' },
  { id: 'info', label: 'Informação (i)' },
];

function getAttachmentActionLabel(kind: AnnotationAttachmentItem['kind']): string {
  switch (kind) {
    case 'hydraulic_diagram':
      return 'Abrir Diagrama Hidráulico';
    case 'electrical_diagram':
      return 'Abrir Diagrama Elétrico';
    case 'video_operation':
    case 'video_maintenance':
      return 'Assistir Vídeo';
    case 'pdf':
      return 'Abrir Manual';
    case 'inspection':
    case 'checklist':
      return 'Procedimento de Inspeção';
    case 'app_builder':
      return 'Abrir App Vinculado';
    case 'library_content':
      return 'Abrir Conteúdo da Biblioteca';
    case 'image':
      return 'Visualizar Imagem';
    default:
      return 'Abrir Link';
  }
}

function getAttachmentIcon(kind: AnnotationAttachmentItem['kind']) {
  switch (kind) {
    case 'hydraulic_diagram':
    case 'electrical_diagram':
      return GitBranch;
    case 'video_operation':
    case 'video_maintenance':
      return Play;
    case 'pdf':
      return BookOpen;
    case 'inspection':
    case 'checklist':
      return Wrench;
    case 'image':
      return ImageIcon;
    case 'app_builder':
      return Smartphone;
    case 'library_content':
      return Layers;
    default:
      return Globe;
  }
}

interface AnnotationObjectInspectorProps {
  annotation: Annotation3DItem;
  allAnnotations: Annotation3DItem[];
  detectedComponents: DetectedComponentInfo[];
  componentNamesMap: Record<string, string>;
  linkedContents: TrainingContent[];
  availableApps?: ScopedAppPackage[];
  isInstructor: boolean;
  transformMode: AnnotationTransformMode;
  onChangeTransformMode: (mode: AnnotationTransformMode) => void;
  onUpdateAnnotation: (id: string, patch: Partial<Annotation3DItem>, auditMsg?: string) => void;
  onDuplicateAnnotation: (ann: Annotation3DItem) => void;
  onDeleteAnnotation: (id: string) => void;
  onFocusAnnotation: (ann: Annotation3DItem) => void;
  onOpenInteractiveModal: (ann: Annotation3DItem) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const AnnotationObjectInspector: React.FC<AnnotationObjectInspectorProps> = ({
  annotation,
  allAnnotations,
  detectedComponents,
  componentNamesMap,
  linkedContents,
  availableApps = [],
  isInstructor,
  transformMode,
  onChangeTransformMode,
  onUpdateAnnotation,
  onDuplicateAnnotation,
  onDeleteAnnotation,
  onFocusAnnotation,
  onOpenInteractiveModal,
  onNotify,
}) => {
  const [showAttachForm, setShowAttachForm] = useState(false);
  const [attTitle, setAttTitle] = useState('');
  const [attKind, setAttKind] = useState<AnnotationAttachmentItem['kind']>('hydraulic_diagram');
  const [attUrl, setAttUrl] = useState('');
  const [attDesc, setAttDesc] = useState('');
  const [attLibraryId, setAttLibraryId] = useState('');
  const [attAppSlug, setAttAppSlug] = useState('');
  const [attDataUrl, setAttDataUrl] = useState('');
  const [attFileName, setAttFileName] = useState('');
  const [attMime, setAttMime] = useState('');
  const [attFileSize, setAttFileSize] = useState<number | undefined>(undefined);
  const [alignTargetId, setAlignTargetId] = useState<string>('');

  const scaleVec = annotation.scaleVec || [1, 1, 1];
  const rot = annotation.rotation || [0, 0, 0];
  const attachments = annotation.attachments || [];

  const anchorMode: AnnotationAnchorMode =
    annotation.anchorMode || (annotation.componentId ? 'component_surface' : 'model_point');

  const otherObjects = useMemo(
    () => allAnnotations.filter((a) => a.id !== annotation.id),
    [allAnnotations, annotation.id]
  );

  const handleUploadAttachmentFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateUploadedFile(file, 'any');
    if (!check.ok) {
      onNotify?.(check.error || 'Arquivo inválido.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      setAttDataUrl(dataUrl);
      setAttFileName(file.name);
      setAttMime(file.type);
      setAttFileSize(file.size);
      if (!attTitle.trim()) {
        setAttTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        setAttKind('pdf');
      } else if (file.type.startsWith('image/')) {
        setAttKind('image');
      }
      onNotify?.(`Arquivo "${file.name}" carregado e pronto para anexar.`, 'info');
    };
    reader.onerror = () => onNotify?.('Falha ao ler o arquivo selecionado.', 'error');
    reader.readAsDataURL(file);
  };

  const handleSaveAttachment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor) return;

    let finalTitle = attTitle.trim();
    let finalUrl = attUrl.trim();
    let finalDesc = attDesc.trim();
    let linkedContentId: string | undefined;
    let linkedAppSlug: string | undefined;

    if (attKind === 'library_content') {
      const matched = linkedContents.find((c) => c.id === attLibraryId);
      if (!matched) {
        onNotify?.('Selecione um item da Biblioteca Técnica.', 'error');
        return;
      }
      linkedContentId = matched.id;
      finalTitle = finalTitle || matched.title;
      finalUrl = finalUrl || matched.url || matched.videoUrl || '';
      finalDesc = finalDesc || matched.description;
    } else if (attKind === 'app_builder') {
      const app = availableApps.find((a) => a.slug === attAppSlug);
      if (!app) {
        onNotify?.('Selecione um aplicativo gerado no App Builder.', 'error');
        return;
      }
      linkedAppSlug = app.slug;
      finalTitle = finalTitle || `Abrir App: ${app.appName}`;
      finalUrl = app.shareUrl;
      finalDesc = finalDesc || app.description;
    }

    if (finalUrl) {
      const urlCheck = validateSafeUrl(finalUrl);
      if (!urlCheck.valid) {
        onNotify?.(urlCheck.reason || 'URL inválida.', 'error');
        return;
      }
      finalUrl = urlCheck.normalized;
    }

    if (!finalTitle) {
      onNotify?.('Informe um título para o conteúdo anexado.', 'error');
      return;
    }

    if (!finalUrl && !attDataUrl && !finalDesc && !linkedContentId && !linkedAppSlug) {
      onNotify?.(
        'Informe um link URL, envie um arquivo ou escreva o texto do procedimento.',
        'error'
      );
      return;
    }

    const newItem: AnnotationAttachmentItem = {
      id: `ann-att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: finalTitle,
      kind: attKind,
      url: finalUrl || undefined,
      dataUrl: attDataUrl || undefined,
      fileName: attFileName || undefined,
      mimeType: attMime || undefined,
      fileSize: attFileSize,
      description: finalDesc || undefined,
      linkedContentId,
      linkedAppSlug,
      addedAt: new Date().toISOString(),
    };

    onUpdateAnnotation(
      annotation.id,
      { attachments: [...attachments, newItem] },
      `Conteúdo anexado ao objeto 3D: ${newItem.title}`
    );

    setAttTitle('');
    setAttUrl('');
    setAttDesc('');
    setAttLibraryId('');
    setAttAppSlug('');
    setAttDataUrl('');
    setAttFileName('');
    setAttMime('');
    setAttFileSize(undefined);
    setShowAttachForm(false);
    onNotify?.(`Conteúdo "${newItem.title}" anexado ao objeto 3D!`, 'success');
  };

  const handleRemoveAttachment = (attId: string) => {
    if (!isInstructor) return;
    onUpdateAnnotation(
      annotation.id,
      { attachments: attachments.filter((a) => a.id !== attId) },
      'Anexo removido do objeto 3D'
    );
  };

  const handleAlignToComponent = () => {
    if (!isInstructor || !annotation.componentId) return;
    const comp = detectedComponents.find((c) => c.componentId === annotation.componentId);
    if (!comp) return;
    const nextPos: [number, number, number] = [
      Number(comp.worldCenter[0].toFixed(2)),
      Number((comp.worldCenter[1] + 0.45).toFixed(2)),
      Number(comp.worldCenter[2].toFixed(2)),
    ];
    onUpdateAnnotation(
      annotation.id,
      {
        position: nextPos,
        localOffset: [0, 0.45, 0],
      },
      `Objeto 3D alinhado ao componente ${comp.name}`
    );
    onNotify?.(`Objeto alinhado ao centro de "${comp.name}".`, 'success');
  };

  const handleAlignToGrid = () => {
    if (!isInstructor) return;
    const snap = (v: number) => Number((Math.round(v / 0.25) * 0.25).toFixed(2));
    onUpdateAnnotation(
      annotation.id,
      {
        position: [
          snap(annotation.position[0]),
          snap(annotation.position[1]),
          snap(annotation.position[2]),
        ],
      },
      'Objeto 3D alinhado à grade (0,25m)'
    );
    onNotify?.('Coordenadas alinhadas à grade espacial de 0,25m.', 'info');
  };

  const handleAlignToObject = () => {
    if (!isInstructor || !alignTargetId) return;
    const refObj = otherObjects.find((o) => o.id === alignTargetId);
    if (!refObj) return;
    onUpdateAnnotation(
      annotation.id,
      {
        position: [
          refObj.position[0],
          Number((refObj.position[1] + 0.35).toFixed(2)),
          refObj.position[2],
        ],
      },
      `Objeto alinhado com ${refObj.name || refObj.text}`
    );
    onNotify?.(`Alinhado verticalmente com "${refObj.name || refObj.text}".`, 'success');
  };

  if (!isInstructor) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
              {annotation.code || annotation.type} · {annotation.category || 'Objeto 3D'}
            </span>
            <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
              {annotation.name || annotation.text}
            </h4>
            {annotation.componentName && (
              <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                Vinculado a: {annotation.componentName}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onFocusAnnotation(annotation)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-semibold cursor-pointer"
            >
              Focar no 3D
            </button>
            <button
              type="button"
              onClick={() => onOpenInteractiveModal(annotation)}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold cursor-pointer"
            >
              Abrir Conteúdo ({attachments.length})
            </button>
          </div>
        </div>
        {(annotation.description || annotation.technicalInfo) && (
          <p className="text-slate-600 dark:text-[#9FB0C7] leading-relaxed">
            {annotation.technicalInfo || annotation.description}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3.5 text-xs">
      {/* Header & Object Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#2A394E]">
        <div className="min-w-0">
          <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
            Inspetor do Objeto 3D · {annotation.locked ? 'POSIÇÃO TRAVADA' : 'EDITÁVEL'}
          </span>
          <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
            {annotation.name || annotation.text || 'Objeto 3D'}
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenInteractiveModal(annotation)}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#101B2D] text-[#F28C28] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Testar Abertura ({attachments.length})
          </button>
          <button
            type="button"
            onClick={() => onDuplicateAnnotation(annotation)}
            title="Copiar / Duplicar objeto 3D"
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] font-semibold inline-flex items-center gap-1 hover:border-[#F28C28] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-[#F28C28]" />
            Duplicar
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateAnnotation(annotation.id, { locked: !annotation.locked })
            }
            title={annotation.locked ? 'Destravar posição 3D' : 'Travar posição 3D'}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer ${
              annotation.locked
                ? 'bg-amber-500 text-[#101B2D]'
                : 'bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E]'
            }`}
          >
            {annotation.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            {annotation.locked ? 'Travado' : 'Travar'}
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateAnnotation(annotation.id, { visible: !annotation.visible })
            }
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] cursor-pointer"
            title={annotation.visible ? 'Ocultar objeto 3D' : 'Exibir objeto 3D'}
          >
            {annotation.visible ? (
              <Eye className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-amber-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onDeleteAnnotation(annotation.id)}
            title="Excluir objeto 3D"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive 3D Transform Gizmo Mode Selector */}
      <div className="p-2.5 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
            <Move3d className="w-4 h-4 text-[#F28C28]" />
            Controles de Transformação 3D (Eixos X, Y, Z na Cena)
          </span>
          {annotation.locked && (
            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              Destrave o objeto para arrastar o gizmo 3D
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {(
            [
              { id: 'none', label: 'Sem Gizmo', icon: Check },
              { id: 'translate', label: 'Mover X/Y/Z', icon: Move3d },
              { id: 'rotate', label: 'Girar X/Y/Z', icon: RotateCw },
              { id: 'scale', label: 'Redimensionar', icon: Scale },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            const active = transformMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={annotation.locked && m.id !== 'none'}
                onClick={() => {
                  onChangeTransformMode(m.id);
                  if (m.id !== 'none') onFocusAnnotation(annotation);
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 ${
                  active
                    ? 'bg-[#F28C28] text-[#101B2D]'
                    : 'bg-slate-100 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Metadata & Component Anchoring */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="font-semibold block">Nome do Objeto</span>
          <input
            type="text"
            value={annotation.name || ''}
            onChange={(e) => onUpdateAnnotation(annotation.id, { name: e.target.value })}
            placeholder="Ex: Caixa Interativa 01"
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold block">Código de Identificação</span>
          <input
            type="text"
            value={annotation.code || ''}
            onChange={(e) => onUpdateAnnotation(annotation.id, { code: e.target.value })}
            placeholder="Ex: OBJ-HYD-01"
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold block">Categoria / Sistema</span>
          <input
            type="text"
            value={annotation.category || ''}
            onChange={(e) => onUpdateAnnotation(annotation.id, { category: e.target.value })}
            placeholder="Ex: Sistema Hidráulico"
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          />
        </label>

        <label className="sm:col-span-2 space-y-1">
          <span className="font-semibold block">Texto Exibido no 3D</span>
          <input
            type="text"
            value={annotation.text}
            onChange={(e) => onUpdateAnnotation(annotation.id, { text: e.target.value })}
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          />
        </label>

        <label className="space-y-1">
          <span className="font-semibold block">Ícone / Símbolo 3D</span>
          <select
            value={annotation.iconKey || ''}
            onChange={(e) => onUpdateAnnotation(annotation.id, { iconKey: e.target.value || undefined })}
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          >
            {ICON_OPTIONS.map((ic) => (
              <option key={ic.id} value={ic.id}>
                {ic.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-semibold block">Componente Relacionado</span>
          <select
            value={annotation.componentId || ''}
            onChange={(e) => {
              const cid = e.target.value || undefined;
              const cname = cid
                ? componentNamesMap[cid] ||
                  detectedComponents.find((c) => c.componentId === cid)?.name
                : undefined;
              onUpdateAnnotation(annotation.id, {
                componentId: cid,
                componentName: cname,
                anchorMode: cid ? 'component_surface' : 'model_point',
              });
            }}
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          >
            <option value="">Espaço Livre / Sem Peça</option>
            {detectedComponents.map((c) => (
              <option key={c.componentId} value={c.componentId}>
                {componentNamesMap[c.componentId] || c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-semibold block">Modo de Fixação (Ancoragem)</span>
          <select
            value={anchorMode}
            onChange={(e) =>
              onUpdateAnnotation(annotation.id, {
                anchorMode: e.target.value as AnnotationAnchorMode,
              })
            }
            className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          >
            <option value="component_surface">Fixar na Superfície do Componente</option>
            <option value="model_point">Fixar em Ponto do Modelo 3D</option>
            <option value="global">Fixar no Espaço Global</option>
          </select>
        </label>

        <div className="flex items-end gap-2">
          <label className="flex-1 space-y-1">
            <span className="font-semibold block">Cor</span>
            <input
              type="color"
              value={annotation.color}
              onChange={(e) => onUpdateAnnotation(annotation.id, { color: e.target.value })}
              className="w-full h-9 rounded cursor-pointer border border-slate-300 dark:border-[#2A394E]"
            />
          </label>
          <label className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(annotation.highlightAnimation)}
              onChange={(e) =>
                onUpdateAnnotation(annotation.id, { highlightAnimation: e.target.checked })
              }
              className="accent-[#F28C28]"
            />
            <span className="font-semibold">Destaque</span>
          </label>
        </div>
      </div>

      {/* Technical Description */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="font-semibold block">Descrição do Objeto</span>
          <textarea
            rows={2}
            value={annotation.description || ''}
            onChange={(e) => onUpdateAnnotation(annotation.id, { description: e.target.value })}
            placeholder="Descrição objetiva exibida ao selecionar..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold block">Informações Técnicas Complementares</span>
          <textarea
            rows={2}
            value={annotation.technicalInfo || ''}
            onChange={(e) => onUpdateAnnotation(annotation.id, { technicalInfo: e.target.value })}
            placeholder="Pressões, torque, procedimentos rápidos ou alertas..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
          />
        </label>
      </div>

      {/* Precise Numeric & Slider Transform Controls: Position X/Y/Z, Rotation X/Y/Z, Scale X/Y/Z */}
      <div className="p-3 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] space-y-2.5">
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          {(['Pos X', 'Pos Y', 'Pos Z'] as const).map((lbl, idx) => (
            <label key={lbl} className="space-y-0.5">
              <div className="flex justify-between font-mono">
                <span>{lbl}</span>
                <span className="text-[#F28C28]">{annotation.position[idx].toFixed(2)}m</span>
              </div>
              <input
                type="range"
                disabled={annotation.locked}
                min={-6}
                max={6}
                step={0.05}
                value={annotation.position[idx]}
                onChange={(e) => {
                  const nextPos: [number, number, number] = [...annotation.position] as [
                    number,
                    number,
                    number,
                  ];
                  nextPos[idx] = parseFloat(e.target.value);
                  onUpdateAnnotation(annotation.id, { position: nextPos });
                }}
                className="w-full accent-[#F28C28]"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 text-[11px]">
          {(['Girar X', 'Girar Y', 'Girar Z'] as const).map((lbl, idx) => {
            const deg = Math.round(((rot[idx] ?? 0) * 180) / Math.PI);
            return (
              <label key={lbl} className="space-y-0.5">
                <div className="flex justify-between font-mono">
                  <span>{lbl}</span>
                  <span className="text-sky-500">{deg}°</span>
                </div>
                <input
                  type="range"
                  disabled={annotation.locked}
                  min={-180}
                  max={180}
                  step={5}
                  value={deg}
                  onChange={(e) => {
                    const nextRot: [number, number, number] = [...rot] as [number, number, number];
                    nextRot[idx] = Number(((parseFloat(e.target.value) * Math.PI) / 180).toFixed(3));
                    onUpdateAnnotation(annotation.id, { rotation: nextRot });
                  }}
                  className="w-full accent-sky-400"
                />
              </label>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
          <label className="space-y-0.5">
            <div className="flex justify-between font-mono">
              <span>Tamanho</span>
              <span className="text-[#F28C28]">{annotation.size.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              disabled={annotation.locked}
              min={0.4}
              max={2.5}
              step={0.1}
              value={annotation.size}
              onChange={(e) =>
                onUpdateAnnotation(annotation.id, { size: parseFloat(e.target.value) })
              }
              className="w-full accent-[#F28C28]"
            />
          </label>
          <label className="space-y-0.5">
            <div className="flex justify-between font-mono">
              <span>Opacidade</span>
              <span className="text-[#F28C28]">
                {Math.round((annotation.opacity ?? 1) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={annotation.opacity ?? 1}
              onChange={(e) =>
                onUpdateAnnotation(annotation.id, { opacity: parseFloat(e.target.value) })
              }
              className="w-full accent-[#F28C28]"
            />
          </label>
          {(['Esc X', 'Esc Y', 'Esc Z'] as const).map((lbl, idx) => (
            <label key={lbl} className="space-y-0.5">
              <div className="flex justify-between font-mono">
                <span>{lbl}</span>
                <span className="text-emerald-500">{scaleVec[idx].toFixed(1)}x</span>
              </div>
              <input
                type="range"
                disabled={annotation.locked}
                min={0.4}
                max={2.4}
                step={0.1}
                value={scaleVec[idx]}
                onChange={(e) => {
                  const nextScale: [number, number, number] = [...scaleVec] as [
                    number,
                    number,
                    number,
                  ];
                  nextScale[idx] = parseFloat(e.target.value);
                  onUpdateAnnotation(annotation.id, { scaleVec: nextScale });
                }}
                className="w-full accent-emerald-500"
              />
            </label>
          ))}
        </div>

        {/* Alignment Tools */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
          <span className="font-semibold text-slate-500 dark:text-[#9FB0C7] inline-flex items-center gap-1">
            <AlignCenter className="w-3.5 h-3.5 text-[#F28C28]" />
            Alinhar:
          </span>
          {annotation.componentId && (
            <button
              type="button"
              disabled={annotation.locked}
              onClick={handleAlignToComponent}
              className="min-h-[30px] px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#1B2738] hover:border-[#F28C28] border border-slate-200 dark:border-[#2A394E] font-semibold cursor-pointer disabled:opacity-45"
            >
              Ao Componente
            </button>
          )}
          <button
            type="button"
            disabled={annotation.locked}
            onClick={handleAlignToGrid}
            className="min-h-[30px] px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#1B2738] hover:border-[#F28C28] border border-slate-200 dark:border-[#2A394E] font-semibold cursor-pointer disabled:opacity-45"
          >
            À Grade (0,25m)
          </button>
          {otherObjects.length > 0 && (
            <div className="inline-flex items-center gap-1">
              <select
                value={alignTargetId}
                onChange={(e) => setAlignTargetId(e.target.value)}
                className="min-h-[30px] px-2 py-0.5 rounded-md border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
              >
                <option value="">Alinhar com objeto...</option>
                {otherObjects.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name || o.text}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!alignTargetId || annotation.locked}
                onClick={handleAlignToObject}
                className="min-h-[30px] px-2.5 py-1 rounded-md bg-[#101B2D] text-white font-bold cursor-pointer disabled:opacity-45"
              >
                Aplicar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ANEXAR CONTEÚDO / LINK URL Section */}
      <div className="p-3 rounded-xl bg-white dark:bg-[#131E2E] border border-[#F28C28]/40 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Link2 className="w-4 h-4 text-[#F28C28]" />
            <span className="font-display font-bold text-[#101B2D] dark:text-[#E9EDF2]">
              ANEXAR CONTEÚDO / LINK URL ({attachments.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAttachForm((v) => !v)}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAttachForm ? 'Fechar Formulário' : 'Anexar Link / Documento'}
          </button>
        </div>

        {showAttachForm && (
          <form
            onSubmit={handleSaveAttachment}
            className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-2.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold block">Tipo de Conteúdo</span>
                <select
                  value={attKind}
                  onChange={(e) =>
                    setAttKind(e.target.value as AnnotationAttachmentItem['kind'])
                  }
                  className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                >
                  {ATTACHMENT_KIND_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-semibold block">Título do Botão / Anexo</span>
                <input
                  type="text"
                  value={attTitle}
                  onChange={(e) => setAttTitle(e.target.value)}
                  placeholder="Ex: Abrir Diagrama Hidráulico Principal"
                  className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                />
              </label>
            </div>

            {attKind === 'library_content' ? (
              <label className="space-y-1 block">
                <span className="font-semibold block">Selecionar Item da Biblioteca Técnica</span>
                <select
                  value={attLibraryId}
                  onChange={(e) => setAttLibraryId(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                >
                  <option value="">Escolha um manual, vídeo ou diagrama...</option>
                  {linkedContents.map((lc) => (
                    <option key={lc.id} value={lc.id}>
                      {lc.title} ({lc.categoryName})
                    </option>
                  ))}
                </select>
              </label>
            ) : attKind === 'app_builder' ? (
              <label className="space-y-1 block">
                <span className="font-semibold block">Selecionar Aplicativo (App Builder)</span>
                <select
                  value={attAppSlug}
                  onChange={(e) => setAttAppSlug(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                >
                  <option value="">Escolha um app gerado...</option>
                  {availableApps.map((app) => (
                    <option key={app.id} value={app.slug}>
                      {app.appName} (/{app.slug})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-semibold block">Link URL (HTTPS / Google Drive / Vídeo)</span>
                  <input
                    type="url"
                    value={attUrl}
                    onChange={(e) => setAttUrl(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                </label>
                <div className="space-y-1">
                  <span className="font-semibold block">Ou Enviar Arquivo (PDF, Imagem, MP4 até 25 MB)</span>
                  <label className="min-h-[36px] px-3 py-1 rounded-lg border border-dashed border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] inline-flex items-center gap-1.5 cursor-pointer w-full">
                    <Paperclip className="w-3.5 h-3.5 text-[#F28C28]" />
                    <span className="truncate">
                      {attFileName ? attFileName : 'Selecionar PDF / Imagem / Vídeo'}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,image/*,video/mp4,video/webm,.txt,.pptx,.docx"
                      onChange={handleUploadAttachmentFile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}

            <label className="space-y-1 block">
              <span className="font-semibold block">
                Texto do Procedimento / Observação Técnica (exibido no modal)
              </span>
              <textarea
                rows={2}
                value={attDesc}
                onChange={(e) => setAttDesc(e.target.value)}
                placeholder="Passos de inspeção, valores nominais ou notas..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAttachForm(false)}
                className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[34px] px-4 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
              >
                Salvar Anexo no Objeto 3D
              </button>
            </div>
          </form>
        )}

        {attachments.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
            Nenhum documento ou link anexado a este objeto 3D. Use o botão acima para vincular diagramas, vídeos, PDFs ou URLs externas.
          </p>
        ) : (
          <div className="space-y-1.5">
            {attachments.map((att) => {
              const Icon = getAttachmentIcon(att.kind);
              return (
                <div
                  key={att.id}
                  className="p-2 rounded-lg bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                        {att.title}
                      </p>
                      <p className="text-[10px] font-mono text-slate-500 dark:text-[#9FB0C7] truncate">
                        {ATTACHMENT_KIND_OPTIONS.find((k) => k.id === att.kind)?.label || att.kind}
                        {att.url ? ` · ${att.url}` : att.fileName ? ` · ${att.fileName}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(att.id)}
                    aria-label={`Remover anexo ${att.title}`}
                    className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded text-red-500 hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface InteractiveObjectContentModalProps {
  annotation: Annotation3DItem | null;
  linkedContents?: TrainingContent[];
  onClose: () => void;
  onOpenLinkedContent?: (content: TrainingContent) => void;
  onOpenMediaItem?: (item: import('../types/mining').UnifiedMediaViewerItem) => void;
  onFocusComponent?: (componentId: string) => void;
}

export const InteractiveObjectContentModal: React.FC<InteractiveObjectContentModalProps> = ({
  annotation,
  linkedContents = [],
  onClose,
  onOpenLinkedContent,
  onOpenMediaItem,
  onFocusComponent,
}) => {
  const [previewAttachment, setPreviewAttachment] = useState<AnnotationAttachmentItem | null>(
    null
  );

  if (!annotation) return null;

  const attachments = annotation.attachments || [];

  const handleOpenAttachment = (att: AnnotationAttachmentItem) => {
    if (att.linkedContentId && onOpenLinkedContent) {
      const matched = linkedContents.find((c) => c.id === att.linkedContentId);
      if (matched) {
        onOpenLinkedContent(matched);
        return;
      }
    }
    if (onOpenMediaItem && (att.dataUrl || att.url)) {
      const safeCheck = att.url ? validateSafeUrl(att.url) : null;
      const mappedKind: import('../types/mining').UnifiedMediaViewerItem['kind'] =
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
      onOpenMediaItem({
        id: att.id,
        title: att.title,
        kind: mappedKind,
        url: safeCheck?.valid && safeCheck.normalized ? safeCheck.normalized : att.url,
        dataUrl: att.dataUrl,
        mimeType: att.mimeType,
        description: att.description,
        componentId: annotation.componentId,
        sourceLabel: annotation.text || annotation.name || 'Objeto 3D',
      });
      return;
    }
    if (att.dataUrl || (!att.url && att.description)) {
      setPreviewAttachment(att);
      return;
    }
    if (att.url) {
      const check = validateSafeUrl(att.url);
      if (check.valid && check.normalized) {
        openExternalLinkSafely(check.normalized);
        return;
      }
    }
    if (att.description) {
      setPreviewAttachment(att);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-label={annotation.text || annotation.name || 'Conteúdo Interativo 3D'}
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#131E2E] rounded-2xl border border-[#F28C28]/60 shadow-2xl overflow-hidden text-[#101B2D] dark:text-[#E9EDF2] max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#101B2D] text-white px-5 py-4 flex items-start justify-between gap-3 border-b border-white/10">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#F28C28]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{annotation.code || 'OBJETO INTERATIVO 3D'}</span>
              {annotation.category && <span>· {annotation.category}</span>}
            </div>
            <h2 className="font-display text-lg font-bold mt-1 leading-snug">
              {annotation.text || annotation.name || 'Ponto Técnico Interativo'}
            </h2>
            {annotation.componentName && (
              <p className="text-xs text-slate-300 mt-0.5">
                Componente: {annotation.componentName}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela interativa"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
          {(annotation.technicalInfo || annotation.description) && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-1.5">
              {annotation.description && (
                <p className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  {annotation.description}
                </p>
              )}
              {annotation.technicalInfo && (
                <p className="text-slate-600 dark:text-[#9FB0C7] leading-relaxed whitespace-pre-wrap">
                  {annotation.technicalInfo}
                </p>
              )}
            </div>
          )}

          {/* Action Buttons for Attached Resources */}
          <div className="space-y-2">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7]">
              Recursos Técnicos Vinculados ({attachments.length})
            </h3>

            {attachments.length === 0 ? (
              <p className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] text-center text-slate-500 dark:text-[#9FB0C7]">
                Nenhum link, diagrama ou procedimento anexado a este ponto ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {attachments.map((att) => {
                  const Icon = getAttachmentIcon(att.kind);
                  return (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => handleOpenAttachment(att)}
                      className="min-h-[54px] p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] hover:border-[#F28C28] text-left flex items-center gap-3 cursor-pointer transition-colors"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#101B2D] text-[#F28C28] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-bold text-[#F28C28] block">
                          {getAttachmentActionLabel(att.kind)}
                        </span>
                        <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate block">
                          {att.title}
                        </span>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Inline Safe Preview for Text Procedures, Images or PDF Data URLs */}
          {previewAttachment && (
            <div className="p-3.5 rounded-xl border border-[#F28C28]/50 bg-slate-50 dark:bg-[#1B2738] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#F28C28] flex items-center gap-1.5">
                  <FileText className="w-4 h-4" />
                  {previewAttachment.title}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {previewAttachment.description && (
                <p className="whitespace-pre-wrap text-[#101B2D] dark:text-[#E9EDF2] leading-relaxed">
                  {previewAttachment.description}
                </p>
              )}
              {previewAttachment.dataUrl &&
                previewAttachment.dataUrl.startsWith('data:image/') && (
                  <img
                    src={previewAttachment.dataUrl}
                    alt={previewAttachment.title}
                    className="w-full max-h-64 object-contain rounded-lg bg-[#101B2D]"
                  />
                )}
              {previewAttachment.dataUrl &&
                previewAttachment.dataUrl.startsWith('data:application/pdf') && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                      Arquivo PDF local pronto para visualização/download.
                    </span>
                    <a
                      href={previewAttachment.dataUrl}
                      download={previewAttachment.fileName || 'manual_tecnico.pdf'}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold inline-flex items-center gap-1"
                    >
                      Baixar PDF
                    </a>
                  </div>
                )}
              {previewAttachment.url && (
                <button
                  type="button"
                  onClick={() => openExternalLinkSafely(previewAttachment.url!)}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-[#101B2D] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                  Abrir Link em Nova Aba
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-[#0E1827] border-t border-slate-200 dark:border-[#2A394E] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 text-slate-500 dark:text-[#9FB0C7]">
            <Hand className="w-3.5 h-3.5 text-[#F28C28]" />
            <span>Dica: mantenha a palma aberta para fechar esta janela por gestos.</span>
          </div>
          <div className="flex items-center gap-2">
            {annotation.componentId && onFocusComponent && (
              <button
                type="button"
                onClick={() => {
                  onFocusComponent(annotation.componentId!);
                  onClose();
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-[#2A394E] font-semibold cursor-pointer"
              >
                Focar Peça no 3D
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] font-bold cursor-pointer"
            >
              Fechar Janela
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
