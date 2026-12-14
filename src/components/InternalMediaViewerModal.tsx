import React, { useMemo } from 'react';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  PlayCircle,
  X,
} from 'lucide-react';
import { UnifiedMediaViewerItem } from '../types/mining';
import { buildAppAssetUrl } from '../services/authService';
import { validateSafeUrl } from '../utils/security';
import { detectUnifiedMediaKind, resolveUnifiedMediaSource } from '../utils/mediaEmbedUtils';
import { EmbeddedMediaPlayer } from './EmbeddedMediaPlayer';

interface InternalMediaViewerModalProps {
  item: UnifiedMediaViewerItem | null;
  appId?: string;
  returnLabel?: string;
  onClose: () => void;
}

export const InternalMediaViewerModal: React.FC<InternalMediaViewerModalProps> = ({
  item,
  appId,
  returnLabel = 'Voltar ao Visualizador 3D',
  onClose,
}) => {
  const resolvedSource = useMemo(() => resolveUnifiedMediaSource(item, appId), [appId, item]);
  const detectedKind = useMemo<UnifiedMediaViewerItem['kind']>(
    () => (item ? detectUnifiedMediaKind(item, resolvedSource) : 'document'),
    [item, resolvedSource]
  );

  if (!item) return null;

  const externalHref =
    item.url && !item.url.startsWith('data:')
      ? item.url.startsWith('/api/assets3d/')
        ? buildAppAssetUrl(item.url, appId)
        : validateSafeUrl(item.url).normalized || item.url
      : null;

  const kindIcon =
    detectedKind === 'pdf' ? (
      <FileText className="w-4 h-4 text-[#F28C28]" />
    ) : detectedKind === 'video' ? (
      <PlayCircle className="w-4 h-4 text-[#F28C28]" />
    ) : detectedKind === 'image' ? (
      <ImageIcon className="w-4 h-4 text-[#F28C28]" />
    ) : (
      <Globe className="w-4 h-4 text-[#F28C28]" />
    );

  return (
    <div
      className="fixed inset-0 z-[95] bg-[#0B121C]/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
    >
      <div className="w-full max-w-5xl h-[92vh] bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="bg-[#101B2D] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 py-2 rounded-lg bg-[#F28C28] hover:bg-[#df7d1c] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{returnLabel}</span>
            </button>
            <div className="min-w-0 flex items-center gap-2">
              {kindIcon}
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-white truncate">{item.title}</h2>
                {item.sourceLabel && (
                  <p className="text-[11px] text-slate-300 truncate">{item.sourceLabel}</p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {resolvedSource && (detectedKind === 'pdf' || detectedKind === 'image') && (
              <a
                href={resolvedSource}
                download={item.title.replace(/[^a-zA-Z0-9._-]+/g, '_')}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                <span className="hidden sm:inline">Baixar</span>
              </a>
            )}
            {externalHref && (
              <a
                href={externalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                <span>Abrir externamente</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar visualizador interno"
              className="min-h-[40px] min-w-[40px] p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {item.description && (
          <div className="px-4 py-2 bg-slate-50 dark:bg-[#1B2738] border-b border-slate-200 dark:border-[#2A394E] text-xs text-slate-600 dark:text-[#9FB0C7] shrink-0">
            {item.description}
          </div>
        )}

        <div className="flex-1 min-h-0 bg-slate-100 dark:bg-[#0D1622] p-2 sm:p-3 flex flex-col">
          <EmbeddedMediaPlayer item={item} appId={appId} />
        </div>
      </div>
    </div>
  );
};
