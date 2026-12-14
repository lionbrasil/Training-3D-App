import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import { UnifiedMediaViewerItem } from '../types/mining';
import { buildAppAssetUrl } from '../services/authService';
import { validateSafeUrl } from '../utils/security';
import {
  detectUnifiedMediaKind,
  isLikelyFrameBlocked,
  resolveUnifiedMediaSource,
  toEmbeddableVideoUrl,
} from '../utils/mediaEmbedUtils';

interface EmbeddedMediaPlayerProps {
  item: UnifiedMediaViewerItem;
  appId?: string;
  compact?: boolean;
  onClose?: () => void;
}

export const EmbeddedMediaPlayer: React.FC<EmbeddedMediaPlayerProps> = ({
  item,
  appId,
  compact = false,
}) => {
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameError, setFrameError] = useState(false);
  const [embedBlockedNotice, setEmbedBlockedNotice] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const resolvedSource = useMemo(() => resolveUnifiedMediaSource(item, appId), [appId, item]);
  const detectedKind = useMemo(
    () => detectUnifiedMediaKind(item, resolvedSource),
    [item, resolvedSource]
  );

  const videoSpec = useMemo(
    () => (detectedKind === 'video' ? toEmbeddableVideoUrl(resolvedSource) : null),
    [detectedKind, resolvedSource]
  );

  const knownFrameBlocked = useMemo(
    () => (detectedKind === 'link' && resolvedSource ? isLikelyFrameBlocked(resolvedSource) : false),
    [detectedKind, resolvedSource]
  );

  const externalHref = useMemo(() => {
    if (!item.url || item.url.startsWith('data:')) return null;
    if (item.url.startsWith('/api/assets3d/')) {
      return buildAppAssetUrl(item.url, appId);
    }
    return validateSafeUrl(item.url).normalized || item.url;
  }, [appId, item.url]);

  useEffect(() => {
    setFrameLoaded(false);
    setFrameError(false);
    setEmbedBlockedNotice(false);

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
  }, [detectedKind, resolvedSource, reloadNonce]);

  const sendYouTubeCommand = (func: 'playVideo' | 'pauseVideo') => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args: '' }), '*');
    } catch {
      // ignore cross-origin postMessage restrictions
    }
  };

  if (!resolvedSource) {
    return (
      <div className="w-full h-full min-h-[220px] flex flex-col items-center justify-center p-6 text-center space-y-2.5 bg-slate-100 dark:bg-[#0D1622] rounded-xl border border-slate-200 dark:border-[#2A394E]">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <h3 className="text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
          {item.description ? item.title : 'Arquivo ou link sem endereço disponível'}
        </h3>
        <p className="text-xs text-slate-600 dark:text-[#9FB0C7] whitespace-pre-wrap max-w-md">
          {item.description ||
            'Este item não possui conteúdo em cache offline nem URL válida cadastrada.'}
        </p>
      </div>
    );
  }

  if (detectedKind === 'image') {
    return (
      <div className="w-full h-full flex flex-col gap-2 bg-slate-100 dark:bg-[#0D1622] rounded-xl p-3">
        <div className="flex-1 min-h-[220px] flex items-center justify-center overflow-auto">
          <img
            src={resolvedSource}
            alt={item.title}
            className="max-w-full max-h-full object-contain rounded-lg shadow border border-slate-200 dark:border-[#2A394E]"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-[#9FB0C7] truncate">{item.title}</span>
          <a
            href={resolvedSource}
            download={item.title.replace(/[^a-zA-Z0-9._-]+/g, '_')}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#101B2D] text-white font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-[#F28C28]" />
            Baixar Imagem
          </a>
        </div>
      </div>
    );
  }

  if (detectedKind === 'pdf') {
    return (
      <div className="w-full h-full flex flex-col min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-[#2A394E] bg-white">
        <div className="px-3 py-2 bg-[#101B2D] text-white flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="font-semibold truncate">{item.title}</span>
          <div className="flex items-center gap-2">
            <a
              href={pdfBlobUrl || resolvedSource}
              download={item.title.replace(/[^a-zA-Z0-9._-]+/g, '_')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-white font-semibold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5 text-[#F28C28]" />
              Baixar PDF
            </a>
            {externalHref && (
              <a
                href={externalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-white font-semibold inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                Abrir Externo
              </a>
            )}
          </div>
        </div>
        <iframe
          key={`pdf-${reloadNonce}`}
          src={pdfBlobUrl || resolvedSource}
          title={item.title}
          className={`w-full flex-1 border-0 bg-white ${compact ? 'min-h-[320px]' : 'min-h-[420px]'}`}
        />
      </div>
    );
  }

  if (detectedKind === 'video' && videoSpec) {
    if (videoSpec.type === 'video') {
      return (
        <div className="w-full flex flex-col gap-2 bg-black rounded-xl overflow-hidden border border-[#2A394E]">
          <div className="w-full aspect-video bg-black flex items-center justify-center">
            <video
              ref={videoRef}
              src={videoSpec.src}
              controls
              playsInline
              className="w-full h-full object-contain"
            />
          </div>
          <div className="px-3 py-2 bg-[#101B2D] text-white flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-gesture-target="true"
                onClick={() => void videoRef.current?.play()}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Reproduzir
              </button>
              <button
                type="button"
                data-gesture-target="true"
                onClick={() => videoRef.current?.pause()}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                Pausar
              </button>
            </div>
            {externalHref && (
              <a
                href={externalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 font-semibold inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                Abrir Link Original
              </a>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="w-full flex flex-col rounded-xl overflow-hidden border border-[#2A394E] bg-black">
        <div className="w-full aspect-video bg-black relative">
          <iframe
            ref={iframeRef}
            key={`yt-${videoSpec.src}-${reloadNonce}`}
            src={videoSpec.src}
            title={item.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => setFrameLoaded(true)}
            onError={() => {
              setFrameError(true);
              setEmbedBlockedNotice(true);
            }}
            className="w-full h-full border-0 bg-black"
          />
        </div>

        <div className="px-3 py-2 bg-[#101B2D] text-white flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            {videoSpec.type === 'youtube' && (
              <>
                <button
                  type="button"
                  data-gesture-target="true"
                  onClick={() => sendYouTubeCommand('playVideo')}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Reproduzir
                </button>
                <button
                  type="button"
                  data-gesture-target="true"
                  onClick={() => sendYouTubeCommand('pauseVideo')}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Pause className="w-3 h-3" />
                  Pausar
                </button>
              </>
            )}
            <button
              type="button"
              data-gesture-target="true"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Recarregar Player
            </button>
          </div>

          <button
            type="button"
            onClick={() => setEmbedBlockedNotice((v) => !v)}
            className="min-h-[34px] px-2.5 py-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 font-medium cursor-pointer"
          >
            Player bloqueado?
          </button>
        </div>

        {(embedBlockedNotice || frameError) && (
          <div className="px-3 py-2.5 bg-amber-950/80 border-t border-amber-700/60 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" />
              <span>
                Se o proprietário do vídeo restringiu incorporação externa ou você estiver offline, reproduza manualmente pelo link original abaixo.
              </span>
            </div>
            {(externalHref || videoSpec.externalUrl) && (
              <a
                href={externalHref || videoSpec.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Abrir Link Manualmente
              </a>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-[#2A394E] bg-white">
      {(knownFrameBlocked || frameError) && (
        <div className="px-3 py-2.5 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Este endereço pode restringir incorporação em iframe (X-Frame-Options/CSP). Se permanecer em branco, abra manualmente.
            </span>
          </div>
          {externalHref && (
            <a
              href={externalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#101B2D] text-white font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
              Abrir externamente
            </a>
          )}
        </div>
      )}

      {!frameLoaded && !knownFrameBlocked && !frameError && (
        <div className="px-3 py-1.5 bg-[#1B2738] text-slate-300 text-[11px] flex items-center justify-between gap-2 border-b border-white/10 shrink-0">
          <span className="truncate">Carregando conteúdo interno: {resolvedSource}</span>
          {externalHref && (
            <a
              href={externalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#F28C28] hover:underline shrink-0 font-semibold"
            >
              Abrir externo
            </a>
          )}
        </div>
      )}

      <iframe
        key={`ext-${reloadNonce}`}
        src={resolvedSource}
        title={item.title}
        sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
        onLoad={() => setFrameLoaded(true)}
        onError={() => setFrameError(true)}
        className={`w-full flex-1 border-0 bg-white ${compact ? 'min-h-[300px]' : 'min-h-[400px]'}`}
      />
    </div>
  );
};
