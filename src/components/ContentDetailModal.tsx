import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Image as ImageIcon,
  Lock,
  QrCode,
  Sparkles,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { AttachmentFile, TrainingContent } from '../types/mining';
import { openExternalLinkSafely, validateSafeUrl, validateUploadedFile } from '../utils/security';
import { buildAppAssetUrl } from '../services/authService';

interface ContentDetailModalProps {
  content: TrainingContent;
  canEdit: boolean;
  canDelete: boolean;
  canHide?: boolean;
  onClose: () => void;
  onEdit: (content: TrainingContent) => void;
  onQuickUpdateImages?: (
    content: TrainingContent,
    updates: { coverImage?: string; relatedImage?: string }
  ) => void;
  onOpenAiImageStudio?: (initialImage?: string, onSelectGenerated?: (dataUrl: string) => void) => void;
  onDelete: (content: TrainingContent) => void;
  onToggleHide?: (content: TrainingContent) => void;
  onToggleOffline: (content: TrainingContent) => void;
  onToggleFavorite: (content: TrainingContent) => void;
  onExportPdf: (content: TrainingContent) => void;
  onOpenQr: (content: TrainingContent) => void;
  onDuplicate?: (content: TrainingContent) => void;
}

function toEmbeddableViewerUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('drive.google.com')) {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      if (fileMatch?.[1]) {
        return `https://drive.google.com/file/d/${fileMatch[1]}/preview`;
      }
      const idParam = parsed.searchParams.get('id');
      if (idParam) {
        return `https://drive.google.com/file/d/${idParam}/preview`;
      }
    }
  } catch {
    // fallback to rawUrl
  }
  return rawUrl;
}

export const ContentDetailModal: React.FC<ContentDetailModalProps> = ({
  content,
  canEdit,
  canDelete,
  canHide = false,
  onClose,
  onEdit,
  onQuickUpdateImages,
  onOpenAiImageStudio,
  onDelete,
  onToggleHide,
  onToggleOffline,
  onToggleFavorite,
  onExportPdf,
  onOpenQr,
  onDuplicate,
}) => {
  const [internalViewerUrl, setInternalViewerUrl] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentFile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [coverImgError, setCoverImgError] = useState(false);
  const [relatedImgError, setRelatedImgError] = useState(false);

  useEffect(() => {
    setCoverImgError(false);
    setRelatedImgError(false);
  }, [content.id, content.coverImage, content.relatedImage]);

  const handleQuickImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'coverImage' | 'relatedImage'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onQuickUpdateImages) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) return;
    const reader = new FileReader();
    reader.onload = () => {
      onQuickUpdateImages(content, { [field]: String(reader.result || '') });
    };
    reader.readAsDataURL(file);
  };

  const safeUrl = validateSafeUrl(content.url);
  const safeVideoUrl = validateSafeUrl(content.videoUrl);

  const handleOpenPrimaryLink = () => {
    if (!safeUrl.valid || !safeUrl.normalized) return;
    if (content.linkOpenMode === 'internal') {
      setInternalViewerUrl(safeUrl.normalized);
    } else {
      openExternalLinkSafely(safeUrl.normalized);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-4xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] flex flex-col">
        {/* Top Header */}
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-5 sm:px-6 py-4 flex items-center justify-between gap-4 shrink-0 border-b border-transparent dark:border-[#2A394E]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#F28C28] font-mono truncate">
              <span>{content.manufacturer}</span>
              <span aria-hidden="true">·</span>
              <span>{content.equipmentModel}</span>
              <span aria-hidden="true">·</span>
              <span>{content.categoryName}</span>
            </div>
            <h2 className="font-display text-base sm:text-xl font-bold truncate mt-0.5">
              {content.title}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(content)}
              aria-label="Favoritar"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10 text-slate-300 hover:text-[#F28C28] cursor-pointer"
            >
              <Star className={`w-5 h-5 ${content.isFavorite ? 'fill-[#F28C28] text-[#F28C28]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-6">
          {/* Media Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-[#2A394E] bg-[#101B2D] aspect-[4/3]">
                {content.coverImage && !coverImgError ? (
                  <img
                    src={buildAppAssetUrl(content.coverImage)}
                    alt={content.title}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                    Sem imagem de capa
                  </div>
                )}
                {canEdit && onQuickUpdateImages && (
                  <div className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5">
                    <label className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#101B2D]/90 hover:bg-[#101B2D] text-white text-[11px] font-semibold border border-white/20 inline-flex items-center justify-center gap-1 cursor-pointer">
                      <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
                      Alterar Capa
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleQuickImageUpload(e, 'coverImage')}
                        className="hidden"
                      />
                    </label>
                    {onOpenAiImageStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAiImageStudio(content.coverImage || undefined, (url) =>
                            onQuickUpdateImages(content, { coverImage: url })
                          )
                        }
                        title="Gerar ou editar capa com IA"
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        IA
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-[#2A394E] bg-[#101B2D] aspect-[4/3]">
                {content.relatedImage && !relatedImgError ? (
                  <img
                    src={buildAppAssetUrl(content.relatedImage)}
                    alt={`Componente — ${content.equipmentModel}`}
                    referrerPolicy="no-referrer"
                    onError={() => setRelatedImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                    Sem imagem complementar
                  </div>
                )}
                {canEdit && onQuickUpdateImages && (
                  <div className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5">
                    <label className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#101B2D]/90 hover:bg-[#101B2D] text-white text-[11px] font-semibold border border-white/20 inline-flex items-center justify-center gap-1 cursor-pointer">
                      <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
                      Alterar Componente
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleQuickImageUpload(e, 'relatedImage')}
                        className="hidden"
                      />
                    </label>
                    {onOpenAiImageStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAiImageStudio(content.relatedImage || undefined, (url) =>
                            onQuickUpdateImages(content, { relatedImage: url })
                          )
                        }
                        title="Gerar ou editar imagem do componente com IA"
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        IA
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* QR & Quick Actions */}
            <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-[#9FB0C7]">
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">Status do Registro</span>
                {content.accessLevel === 'restricted' ? (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                    <Lock className="w-3.5 h-3.5" /> Restrito
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Autorizado
                  </span>
                )}
              </div>

              {content.qrCodeImage ? (
                <button
                  type="button"
                  onClick={() => onOpenQr(content)}
                  className="mx-auto p-2 bg-white rounded-xl border border-slate-200 hover:border-[#F28C28] transition-colors cursor-pointer"
                >
                  <img src={content.qrCodeImage} alt="QR Code" className="w-28 h-28 object-contain" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenQr(content)}
                  className="py-6 rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] text-xs text-slate-500 dark:text-[#9FB0C7] hover:border-[#F28C28] flex flex-col items-center gap-1.5 cursor-pointer"
                >
                  <QrCode className="w-6 h-6 text-[#F28C28]" />
                  Visualizar / Gerar QR Code
                </button>
              )}

              <div className="space-y-2">
                {safeUrl.normalized && (
                  <button
                    type="button"
                    onClick={handleOpenPrimaryLink}
                    className="w-full py-2.5 px-3 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    ACESSAR CONTEÚDO
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleOffline(content)}
                  className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    content.isOfflineAvailable
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400'
                      : 'bg-white dark:bg-[#131E2E] border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28]'
                  }`}
                >
                  <Download className="w-4 h-4" />
                  {content.isOfflineAvailable ? 'Disponível Offline (Atualizar)' : 'Baixar para Offline'}
                </button>
              </div>
            </div>
          </div>

          {/* Internal Web Viewer */}
          {internalViewerUrl && (
            <div className="rounded-xl border border-slate-300 dark:border-[#2A394E] overflow-hidden bg-slate-100 dark:bg-[#1B2738]">
              <div className="bg-[#202A36] text-white px-4 py-2 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 truncate">
                  <Globe className="w-4 h-4 text-[#F28C28]" />
                  Visualizador Interno: {internalViewerUrl}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={internalViewerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#F28C28] hover:underline"
                  >
                    Abrir em nova aba
                  </a>
                  <button
                    type="button"
                    onClick={() => setInternalViewerUrl(null)}
                    className="p-1 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <iframe
                src={toEmbeddableViewerUrl(internalViewerUrl)}
                title={content.title}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                className="w-full h-[360px] bg-white"
              />
            </div>
          )}

          {/* Description & Metadata */}
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] mb-1.5">
                Descrição Técnica
              </h3>
              <p className="text-sm text-[#101B2D] dark:text-[#E9EDF2] leading-relaxed whitespace-pre-line">
                {content.description || 'Nenhuma descrição técnica detalhada cadastrada.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-[#202A36] text-xs">
              <div>
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Subcategoria</span>
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  {content.subcategory || 'Geral'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Palavras-chave</span>
                <span className="font-medium text-[#101B2D] dark:text-[#E9EDF2]">
                  {content.keywords.length > 0 ? content.keywords.join(' · ') : 'Nenhuma'}
                </span>
              </div>
              {safeUrl.normalized && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 dark:text-[#9FB0C7] block">URL Vinculada</span>
                  <a
                    href={safeUrl.normalized}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#F28C28] hover:underline break-all font-medium"
                  >
                    {safeUrl.normalized}
                  </a>
                </div>
              )}
              {safeVideoUrl.normalized && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 dark:text-[#9FB0C7] block">Vídeo de Treinamento</span>
                  <a
                    href={safeVideoUrl.normalized}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#101B2D] dark:text-[#E9EDF2] hover:text-[#F28C28] font-medium mt-0.5"
                  >
                    <Video className="w-4 h-4 text-[#F28C28]" />
                    {safeVideoUrl.normalized}
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Local Offline Attachments */}
          <div className="pt-4 border-t border-slate-200 dark:border-[#2A394E]">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] mb-2.5">
              Documentos e Anexos Locais ({content.attachments.length})
            </h3>

            {content.attachments.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Nenhum PDF ou documento anexado a este treinamento.
              </p>
            ) : (
              <div className="space-y-2">
                {content.attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#F28C28] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate">{att.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] font-mono">
                          {att.kind.toUpperCase()} · {Math.max(1, Math.round(att.size / 1024))} KB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {att.dataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewAttachment((prev) => (prev?.id === att.id ? null : att))
                          }
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Visualizar
                        </button>
                      )}
                      {att.dataUrl && (
                        <a
                          href={buildAppAssetUrl(att.dataUrl)}
                          download={att.name}
                          className="px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-medium hover:bg-[#202A36] dark:hover:bg-[#2A394E] inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                          Salvar
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {previewAttachment?.dataUrl && (
              <div className="mt-4 rounded-xl border border-slate-300 dark:border-[#2A394E] overflow-hidden bg-slate-100 dark:bg-[#1B2738]">
                <div className="bg-[#202A36] text-white px-4 py-2 flex items-center justify-between text-xs">
                  <span className="truncate">{previewAttachment.name}</span>
                  <button
                    type="button"
                    onClick={() => setPreviewAttachment(null)}
                    className="p-1 hover:bg-white/10 rounded cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {previewAttachment.mimeType === 'application/pdf' ? (
                  <iframe
                    src={buildAppAssetUrl(previewAttachment.dataUrl)}
                    title={previewAttachment.name}
                    className="w-full h-[420px] bg-white"
                  />
                ) : previewAttachment.mimeType.startsWith('image/') ? (
                  <img
                    src={buildAppAssetUrl(previewAttachment.dataUrl)}
                    alt={previewAttachment.name}
                    className="w-full max-h-[420px] object-contain bg-white dark:bg-[#0E1827]"
                  />
                ) : (
                  <div className="p-6 text-xs text-slate-600 dark:text-[#9FB0C7] bg-white dark:bg-[#131E2E]">
                    Pré-visualização indisponível para este tipo de documento. Utilize o botão Salvar para abrir no dispositivo.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 bg-slate-50 dark:bg-[#0E1726] border-t border-slate-200 dark:border-[#2A394E] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
            Criado por <strong className="text-[#101B2D] dark:text-[#E9EDF2]">{content.createdBy}</strong> · Atualizado em{' '}
            {new Date(content.updatedAt).toLocaleDateString('pt-BR')}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onExportPdf(content)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-4 h-4 text-[#F28C28]" />
              Gerar PDF
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(content)}
                className="px-3.5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold hover:bg-[#202A36] dark:hover:bg-[#2A394E] inline-flex items-center gap-1.5 border border-transparent dark:border-[#2A394E] cursor-pointer"
              >
                <Edit3 className="w-4 h-4 text-[#F28C28]" />
                Editar
              </button>
            )}

            {onDuplicate && (
              <button
                type="button"
                onClick={() => onDuplicate(content)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-4 h-4 text-[#F28C28]" />
                Duplicar
              </button>
            )}

            {canHide && onToggleHide && (
              <button
                type="button"
                onClick={() => onToggleHide(content)}
                className={`px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  content.hidden
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#1B2738] border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28]'
                }`}
              >
                {content.hidden ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4 text-[#F28C28]" />
                )}
                {content.hidden ? 'Exibir' : 'Ocultar'}
              </button>
            )}

            {canDelete && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Excluir
              </button>
            )}

            {canDelete && confirmDelete && (
              <div className="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg px-2.5 py-1">
                <span className="text-xs text-red-800 dark:text-red-200 font-medium">Confirmar exclusão?</span>
                <button
                  type="button"
                  onClick={() => onDelete(content)}
                  className="px-2 py-1 rounded bg-red-600 text-white text-xs font-bold cursor-pointer"
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2 py-1 rounded bg-white dark:bg-[#1B2738] border border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] text-xs cursor-pointer"
                >
                  Não
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
