import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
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

interface InternalMediaViewerModalProps {
  item: UnifiedMediaViewerItem | null;
  appId?: string;
  returnLabel?: string;
  onClose: () => void;
}

const KNOWN_FRAME_BLOCKED_HOSTS = [
  'drive.google.com',
  'docs.google.com',
  'github.com',
  'linkedin.com',
  'facebook.com',
  'instagram.com',
  'x.com',
  'twitter.com',
];

function toEmbeddableVideoUrl(rawUrl: string): { type: 'iframe' | 'video'; src: string } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:video/') || /\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(trimmed)) {
    return { type: 'video', src: trimmed };
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return { type: 'iframe', src: `https://www.youtube.com/embed/${encodeURIComponent(v)}?rel=0` };
      if (parsed.pathname.startsWith('/shorts/')) {
        const shortId = parsed.pathname.split('/')[2];
        if (shortId) return { type: 'iframe', src: `https://www.youtube.com/embed/${encodeURIComponent(shortId)}?rel=0` };
      }
      if (parsed.pathname.startsWith('/embed/')) {
        return { type: 'iframe', src: parsed.toString() };
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return { type: 'iframe', src: `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0` };
    }
    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^\d+$/.test(id)) {
        return { type: 'iframe', src: `https://player.vimeo.com/video/${id}` };
      }
    }
  } catch {
    // fallback below
  }
  return { type: 'iframe', src: trimmed };
}

function isLikelyFrameBlocked(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return KNOWN_FRAME_BLOCKED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
  } catch {
    return false;
  }
}

export const InternalMediaViewerModal: React.FC<InternalMediaViewerModalProps> = ({
  item,
  appId,
  returnLabel = 'Voltar ao Visualizador 3D',
  onClose,
}) => {
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameError, setFrameError] = useState(false);

  const resolvedSource = useMemo(() => {
    if (!item) return '';
    if (item.dataUrl) return item.dataUrl;
    if (item.url) {
      if (item.url.startsWith('/api/assets3d/')) {
        return buildAppAssetUrl(item.url, appId);
      }
      const checked = validateSafeUrl(item.url);
      return checked.valid && checked.normalized ? checked.normalized : item.url;
    }
    return '';
  }, [appId, item]);

  const detectedKind = useMemo<UnifiedMediaViewerItem['kind']>(() => {
    if (!item) return 'document';
    if (item.kind === 'pdf' || item.mimeType === 'application/pdf' || /\.pdf(\?|#|$)/i.test(resolvedSource)) {
      return 'pdf';
    }
    if (
      item.kind === 'image' ||
      item.mimeType?.startsWith('image/') ||
      resolvedSource.startsWith('data:image/') ||
      /\.(png|jpg|jpeg|webp|svg|gif)(\?|#|$)/i.test(resolvedSource)
    ) {
      return 'image';
    }
    if (
      item.kind === 'video' ||
      item.mimeType?.startsWith('video/') ||
      resolvedSource.startsWith('data:video/') ||
      /youtube\.com|youtu\.be|vimeo\.com|\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(resolvedSource)
    ) {
      return 'video';
    }
    if (item.kind === 'link' || /^https?:\/\//i.test(resolvedSource)) {
      return 'link';
    }
    return item.kind || 'document';
  }, [item, resolvedSource]);

  useEffect(() => {
    setFrameLoaded(false);
    setFrameError(false);

    if (detectedKind !== 'pdf' || !resolvedSource.startsWith('data:application/pdf')) {
      setPdfBlobUrl(null);
      return;
    }

    let revoked = false;
    let createdUrl: string | null = null;
    try {
      const base64Part = resolvedSource.split(',')[1];
      if (base64Part) {
        const binary = atob(base64Part);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/pdf' });
        createdUrl = URL.createObjectURL(blob);
        if (!revoked) {
          setPdfBlobUrl(createdUrl);
        }
      }
    } catch {
      setPdfBlobUrl(null);
    }

    return () => {
      revoked = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [detectedKind, resolvedSource]);

  if (!item) return null;

  const videoSpec = detectedKind === 'video' ? toEmbeddableVideoUrl(resolvedSource) : null;
  const knownFrameBlocked = detectedKind === 'link' && resolvedSource ? isLikelyFrameBlocked(resolvedSource) : false;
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
        {/* Header Bar */}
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
                href={pdfBlobUrl || resolvedSource}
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

        {/* Optional description strip */}
        {item.description && (
          <div className="px-4 py-2 bg-slate-50 dark:bg-[#1B2738] border-b border-slate-200 dark:border-[#2A394E] text-xs text-slate-600 dark:text-[#9FB0C7] shrink-0">
            {item.description}
          </div>
        )}

        {/* Main Content Viewport */}
        <div className="flex-1 min-h-0 bg-slate-100 dark:bg-[#0D1622] relative flex flex-col">
          {!resolvedSource ? (
            <div className="m-auto max-w-md p-6 text-center space-y-3">
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <h3 className="text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Arquivo ou link sem endereço disponível
              </h3>
              <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                Este item não possui conteúdo em cache offline nem URL válida cadastrada.
              </p>
            </div>
          ) : detectedKind === 'image' ? (
            <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
              <img
                src={resolvedSource}
                alt={item.title}
                className="max-w-full max-h-full object-contain rounded-lg shadow-lg border border-slate-200 dark:border-[#2A394E]"
              />
            </div>
          ) : detectedKind === 'pdf' ? (
            <div className="flex-1 flex flex-col min-h-0">
              <iframe
                src={pdfBlobUrl || resolvedSource}
                title={item.title}
                className="w-full flex-1 border-0 bg-white"
              />
            </div>
          ) : detectedKind === 'video' && videoSpec ? (
            videoSpec.type === 'video' ? (
              <div className="flex-1 flex items-center justify-center p-4 bg-black">
                <video
                  src={videoSpec.src}
                  controls
                  playsInline
                  className="max-w-full max-h-full rounded-lg shadow-2xl"
                />
              </div>
            ) : (
              <iframe
                src={videoSpec.src}
                title={item.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full flex-1 border-0 bg-black"
              />
            )
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              {(knownFrameBlocked || frameError) && (
                <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>
                      Este site pode bloquear incorporação interna por política de segurança do domínio (X-Frame-Options/CSP). Caso a página fique em branco, utilize &ldquo;Abrir externamente&rdquo;.
                    </span>
                  </div>
                  {externalHref && (
                    <a
                      href={externalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-[#101B2D] text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                      Abrir externamente
                    </a>
                  )}
                </div>
              )}

              {!frameLoaded && !knownFrameBlocked && !frameError && (
                <div className="px-4 py-1.5 bg-[#1B2738] text-slate-300 text-[11px] flex items-center justify-between border-b border-white/10 shrink-0">
                  <span>Carregando conteúdo interno: {resolvedSource}</span>
                  <span>Se não exibir, use &ldquo;Abrir externamente&rdquo;</span>
                </div>
              )}

              <iframe
                src={resolvedSource}
                title={item.title}
                sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
                onLoad={() => setFrameLoaded(true)}
                onError={() => setFrameError(true)}
                className="w-full flex-1 border-0 bg-white"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
