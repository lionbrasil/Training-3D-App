import {
  ComponentAttachmentItem,
  ComponentAttachmentKind,
  TrainingContent,
  UnifiedMediaViewerItem,
} from '../types/mining';
import { buildAppAssetUrl } from '../services/authService';
import { validateSafeUrl } from './security';

export const KNOWN_FRAME_BLOCKED_HOSTS = [
  'drive.google.com',
  'docs.google.com',
  'github.com',
  'linkedin.com',
  'facebook.com',
  'instagram.com',
  'x.com',
  'twitter.com',
];

export interface EmbeddableMediaSpec {
  type: 'youtube' | 'vimeo' | 'video' | 'iframe';
  src: string;
  videoId?: string;
  externalUrl: string;
}

export function parseYouTubeStartSeconds(rawTime: string | null): number | null {
  if (!rawTime) return null;
  const trimmed = rawTime.trim().toLowerCase();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const match = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : null;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) return v;

      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === 'embed' ||
          segments[0] === 'shorts' ||
          segments[0] === 'live' ||
          segments[0] === 'v')
      ) {
        const candidate = segments[1];
        if (candidate && /^[a-zA-Z0-9_-]{6,20}$/.test(candidate)) {
          return candidate;
        }
      }
    }
  } catch {
    // fallback regex for malformed schemes
    const regexMatch = trimmed.match(
      /(?:youtu\.be\/|youtube\.com\/(?:watch\?.*?v=|embed\/|shorts\/|live\/))([a-zA-Z0-9_-]{6,20})/i
    );
    if (regexMatch?.[1]) return regexMatch[1];
  }
  return null;
}

export function toEmbeddableVideoUrl(rawUrl: string): EmbeddableMediaSpec | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:video/') || /\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(trimmed)) {
    return { type: 'video', src: trimmed, externalUrl: trimmed };
  }

  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    let startSec: number | null = null;
    try {
      const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      startSec =
        parseYouTubeStartSeconds(parsed.searchParams.get('t')) ||
        parseYouTubeStartSeconds(parsed.searchParams.get('start'));
    } catch {
      startSec = null;
    }
    const params = new URLSearchParams({
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      enablejsapi: '1',
    });
    if (startSec) params.set('start', String(startSec));
    return {
      type: 'youtube',
      src: `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?${params.toString()}`,
      videoId: ytId,
      externalUrl: /^https?:\/\//i.test(trimmed) ? trimmed : `https://youtu.be/${ytId}`,
    };
  }

  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^\d+$/.test(id)) {
        return {
          type: 'vimeo',
          src: `https://player.vimeo.com/video/${id}`,
          videoId: id,
          externalUrl: parsed.toString(),
        };
      }
    }
    return { type: 'iframe', src: parsed.toString(), externalUrl: parsed.toString() };
  } catch {
    return { type: 'iframe', src: trimmed, externalUrl: trimmed };
  }
}

export function isLikelyFrameBlocked(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return KNOWN_FRAME_BLOCKED_HOSTS.some(
      (blocked) => host === blocked || host.endsWith(`.${blocked}`)
    );
  } catch {
    return false;
  }
}

export function isVideoLikeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:video/')) return true;
  if (extractYouTubeVideoId(trimmed)) return true;
  return /vimeo\.com|\.(mp4|webm|ogg|mov)(\?|#|$)/i.test(trimmed);
}

export function inferAttachmentKindFromUrl(rawUrl: string): ComponentAttachmentKind {
  const trimmed = rawUrl.trim();
  if (isVideoLikeUrl(trimmed)) return 'video_operation';
  if (/\.pdf(\?|#|$)/i.test(trimmed)) return 'pdf';
  if (/\.(png|jpg|jpeg|webp|gif|svg)(\?|#|$)/i.test(trimmed)) return 'image';
  return 'url';
}

export function detectUnifiedMediaKind(
  item: Pick<UnifiedMediaViewerItem, 'kind' | 'mimeType'>,
  resolvedSource: string
): UnifiedMediaViewerItem['kind'] {
  if (
    item.kind === 'pdf' ||
    item.mimeType === 'application/pdf' ||
    /\.pdf(\?|#|$)/i.test(resolvedSource)
  ) {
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
  if (item.kind === 'video' || item.mimeType?.startsWith('video/') || isVideoLikeUrl(resolvedSource)) {
    return 'video';
  }
  if (item.kind === 'link' || /^https?:\/\//i.test(resolvedSource)) {
    return 'link';
  }
  return item.kind || 'document';
}

export function resolveUnifiedMediaSource(
  item: UnifiedMediaViewerItem | null,
  appId?: string
): string {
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
}

export function resolveComponentAttachmentToMediaItem(
  att: ComponentAttachmentItem,
  componentId: string,
  componentName: string,
  libraryContents: TrainingContent[] = []
): UnifiedMediaViewerItem {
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
    resolvedUrl = refContent?.videoUrl || refContent?.url;
  }

  const probeUrl = resolvedDataUrl || resolvedUrl || '';
  const mappedKind: UnifiedMediaViewerItem['kind'] =
    att.kind === 'pdf' || resolvedMime === 'application/pdf' || /\.pdf(\?|#|$)/i.test(probeUrl)
      ? 'pdf'
      : att.kind === 'image' || resolvedMime?.startsWith('image/')
      ? 'image'
      : att.kind === 'video_operation' ||
        att.kind === 'video_maintenance' ||
        resolvedMime?.startsWith('video/') ||
        isVideoLikeUrl(probeUrl)
      ? 'video'
      : resolvedUrl
      ? 'link'
      : 'document';

  return {
    id: att.id,
    title: att.title,
    kind: mappedKind,
    url: resolvedUrl,
    dataUrl: resolvedDataUrl,
    mimeType: resolvedMime,
    description: att.description,
    componentId,
    sourceLabel: `Componente: ${componentName}`,
  };
}
