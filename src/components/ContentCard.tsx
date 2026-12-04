import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Lock,
  QrCode,
  Star,
  Wrench,
} from 'lucide-react';
import { TrainingContent } from '../types/mining';

interface ContentCardProps {
  content: TrainingContent;
  canEdit?: boolean;
  canHide?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (content: TrainingContent) => void;
  onQuickEdit?: (content: TrainingContent) => void;
  onDuplicate?: (content: TrainingContent) => void;
  onToggleHide?: (content: TrainingContent) => void;
  onOpenDetail: (content: TrainingContent) => void;
  onAccessUrl: (content: TrainingContent) => void;
  onOpenQr: (content: TrainingContent) => void;
  onExportPdf: (content: TrainingContent) => void;
  onToggleOffline: (content: TrainingContent) => void;
  onToggleFavorite: (content: TrainingContent) => void;
}

export const ContentCard: React.FC<ContentCardProps> = ({
  content,
  canEdit = false,
  canHide = false,
  selectable = false,
  selected = false,
  onToggleSelect,
  onQuickEdit,
  onDuplicate,
  onToggleHide,
  onOpenDetail,
  onAccessUrl,
  onOpenQr,
  onExportPdf,
  onToggleOffline,
  onToggleFavorite,
}) => {
  const [imgError, setImgError] = useState(false);
  const displayImg = content.coverImage || content.relatedImage;

  return (
    <article
      className={`group bg-white dark:bg-[#131E2E] rounded-xl border overflow-hidden flex flex-col transition-all duration-200 hover:shadow-md ${
        selectable && selected
          ? 'border-[#F28C28] ring-2 ring-[#F28C28]/40'
          : 'border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]/70'
      }`}
    >
      {selectable && onToggleSelect && (
        <button
          type="button"
          onClick={() => onToggleSelect(content)}
          className={`w-full min-h-[40px] px-3 py-1.5 flex items-center justify-between text-xs font-bold border-b cursor-pointer transition-colors ${
            selected
              ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
              : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:bg-[#F28C28]/15'
          }`}
        >
          <span>{selected ? 'Incluído no App do Celular' : 'Selecionar para o App'}</span>
          <span
            className={`w-5 h-5 rounded flex items-center justify-center border ${
              selected
                ? 'bg-[#101B2D] text-[#F28C28] border-[#101B2D]'
                : 'bg-white dark:bg-[#131E2E] border-slate-300 dark:border-[#2A394E]'
            }`}
          >
            {selected && <Check className="w-3.5 h-3.5" />}
          </span>
        </button>
      )}
      {/* Clickable Cover Media */}
      <button
        type="button"
        onClick={() => onOpenDetail(content)}
        className="relative w-full aspect-[16/10] bg-[#101B2D] overflow-hidden text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F28C28]"
      >
        {displayImg && !imgError ? (
          <img
            src={displayImg}
            alt={`${content.manufacturer} ${content.equipmentModel} — ${content.title}`}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#101B2D] to-[#202A36] flex flex-col items-center justify-center p-4 text-center">
            <Wrench className="w-8 h-8 text-[#F28C28] mb-2" />
            <span className="text-xs font-mono text-slate-300">
              {content.manufacturer} · {content.equipmentModel}
            </span>
          </div>
        )}

        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#101B2D]/90 via-[#101B2D]/45 to-transparent" />
        <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs text-white font-medium">
          <span className="font-mono tracking-tight truncate">
            {content.manufacturer} · {content.equipmentModel}
          </span>
          {content.accessLevel === 'restricted' && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#F28C28] shrink-0">
              <Lock className="w-3 h-3" />
              Restrito
            </span>
          )}
        </div>
      </button>

      {/* Body */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-[#9FB0C7] mb-1.5">
            <span className="truncate font-medium text-[#F28C28]">
              {content.categoryName}
              {content.subcategory ? ` · ${content.subcategory}` : ''}
            </span>
            <button
              type="button"
              onClick={() => onToggleFavorite(content)}
              aria-label={content.isFavorite ? 'Remover dos favoritos' : 'Favoritar'}
              className="p-1.5 -m-1 rounded-md hover:bg-slate-100 dark:hover:bg-[#1B2738] text-slate-400 dark:text-[#7C90AB] hover:text-[#F28C28] cursor-pointer shrink-0"
            >
              <Star
                className={`w-4 h-4 ${
                  content.isFavorite ? 'fill-[#F28C28] text-[#F28C28]' : ''
                }`}
              />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenDetail(content)}
            className="text-left w-full cursor-pointer"
          >
            <h3 className="font-display font-semibold text-[15px] leading-snug text-[#101B2D] dark:text-[#E9EDF2] group-hover:text-[#F28C28] transition-colors line-clamp-2">
              {content.title}
            </h3>
          </button>

          <p className="mt-1.5 text-xs text-slate-600 dark:text-[#9FB0C7] leading-relaxed line-clamp-2">
            {content.description}
          </p>
        </div>

        {/* Status line without pills */}
        <div className="pt-2 border-t border-slate-100 dark:border-[#202A36] flex items-center justify-between text-[11px] text-slate-500 dark:text-[#9FB0C7]">
          <span className="inline-flex items-center gap-1">
            {content.isOfflineAvailable ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">Disponível Offline</span>
              </>
            ) : (
              <>
                <CloudOff className="w-3.5 h-3.5 text-slate-400 dark:text-[#7C90AB]" />
                <span>Somente Online</span>
              </>
            )}
          </span>
          <span className="font-mono">
            {content.attachments.length} anexo{content.attachments.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Action Row */}
        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => (content.url ? onAccessUrl(content) : onOpenDetail(content))}
            className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-transparent dark:border-[#2A394E] transition-colors whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
            Acessar
          </button>

          {canEdit && onQuickEdit && (
            <button
              type="button"
              onClick={() => onQuickEdit(content)}
              title="Editar conteúdo e imagens"
              aria-label="Editar conteúdo"
              className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#233246] text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Edit3 className="w-4 h-4 text-[#F28C28]" />
            </button>
          )}

          {onDuplicate && (
            <button
              type="button"
              onClick={() => onDuplicate(content)}
              title="Duplicar manual / conteúdo"
              aria-label="Duplicar conteúdo"
              className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#233246] text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4 text-[#F28C28]" />
            </button>
          )}

          {canHide && onToggleHide && (
            <button
              type="button"
              onClick={() => onToggleHide(content)}
              title={content.hidden ? 'Exibir conteúdo (Admin)' : 'Ocultar conteúdo (Admin)'}
              aria-label={content.hidden ? 'Exibir conteúdo' : 'Ocultar conteúdo'}
              className={`min-h-[44px] min-w-[44px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${
                content.hidden
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#233246] text-slate-600 dark:text-[#9FB0C7]'
              }`}
            >
              {content.hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenQr(content)}
            title="QR Code do Conteúdo"
            aria-label="Abrir QR Code"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#233246] text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onExportPdf(content)}
            title="Gerar PDF deste treinamento"
            aria-label="Gerar PDF"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#233246] text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <FileText className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onToggleOffline(content)}
            title={content.isOfflineAvailable ? 'Atualizar cache offline' : 'Baixar para Offline'}
            aria-label="Baixar para Offline"
            className={`min-h-[44px] min-w-[44px] rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${
              content.isOfflineAvailable
                ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                : 'border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28] hover:bg-slate-50 dark:hover:bg-[#233246] text-[#101B2D] dark:text-[#E9EDF2]'
            }`}
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>
    </article>
  );
};
