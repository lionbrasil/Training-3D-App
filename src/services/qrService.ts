import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { TrainingContent } from '../types/mining';
import { validateSafeUrl } from '../utils/security';

export function buildAuthorizedQrPayload(
  content: Pick<TrainingContent, 'id' | 'manufacturer' | 'equipmentModel' | 'title' | 'url'>
): string {
  const urlCheck = validateSafeUrl(content.url || '');
  if (urlCheck.valid && urlCheck.normalized) {
    return urlCheck.normalized;
  }

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://lionmining.training';
  const params = new URLSearchParams({
    contentId: content.id,
    eq: content.equipmentModel,
    mfg: content.manufacturer,
  });
  return `${baseUrl}/?${params.toString()}`;
}

export async function generateQrCodeDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 380,
    margin: 2,
    color: {
      dark: '#101B2D',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

export async function generateQrCodeSvg(payload: string): Promise<string> {
  return QRCode.toString(payload, {
    type: 'svg',
    width: 380,
    margin: 2,
    color: {
      dark: '#101B2D',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

export function decodeQrFromImageData(imageData: ImageData): string | null {
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data ?? null;
}

export async function decodeQrFromDataUrlOrFile(source: File | string): Promise<string | null> {
  const dataUrl =
    typeof source === 'string'
      ? source
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(source);
        });

  if (!dataUrl) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.floor(img.width * scale));
      canvas.height = Math.max(1, Math.floor(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      resolve(decodeQrFromImageData(imageData));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function normalizeUrlForMatch(value: string): string {
  return value.trim().replace(/\/+$/, '').toLowerCase();
}

export function matchQrPayloadToContent(payload: string, contents: TrainingContent[]): TrainingContent | null {
  const normalized = payload.trim();
  if (!normalized) return null;

  // Try matching query param contentId
  try {
    const url = new URL(normalized);
    const idParam = url.searchParams.get('contentId');
    if (idParam) {
      const found = contents.find((c) => c.id === idParam);
      if (found) return found;
    }
  } catch {
    // Check LION:// protocol or raw ID
  }

  const lionMatch = normalized.match(/training\/([^?\s]+)/i);
  if (lionMatch?.[1]) {
    const found = contents.find((c) => c.id === lionMatch[1]);
    if (found) return found;
  }

  const normalizedComparable = normalizeUrlForMatch(normalized);

  return (
    contents.find(
      (c) =>
        c.id === normalized ||
        normalizeUrlForMatch(c.qrCodePayload || '') === normalizedComparable ||
        (c.url && normalizeUrlForMatch(c.url) === normalizedComparable)
    ) ?? null
  );
}
