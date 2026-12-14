import dns from 'node:dns/promises';
import net from 'node:net';

export type RemoteSourceType = 'auto' | 'google_drive' | 'json_manifest' | 'github' | 'direct_glb';
export type RemoteConnectionStatus = 'untested' | 'connected' | 'auth_required' | 'error';

export interface ServerRemoteModel3DItem {
  id: string;
  name: string;
  fileName: string;
  downloadUrl: string;
  proxyRequired: boolean;
  mimeType: string;
  sizeBytes?: number;
  updatedAt?: string;
  versionTag?: string;
  equipmentId?: string;
  format: 'glb' | 'gltf' | 'stl' | 'obj';
  sourceType: Exclude<RemoteSourceType, 'auto'>;
  driveFileId?: string;
  sha256Hint?: string;
  description?: string;
}

export interface ServerModel3DLibraryConfig {
  libraryName: string;
  equipmentId: string;
  sourceUrl: string;
  sourceType: RemoteSourceType;
  description?: string;
  connectionStatus: RemoteConnectionStatus;
  lastSyncAt?: string;
  lastSyncCount?: number;
  lastError?: string;
}

export interface RemoteListingResult {
  ok: boolean;
  sourceType: Exclude<RemoteSourceType, 'auto'>;
  connectionStatus: RemoteConnectionStatus;
  models: ServerRemoteModel3DItem[];
  checkedAt: string;
  errorCode?: string;
  error?: string;
}

const VALID_SOURCE_TYPES = new Set<RemoteSourceType>([
  'auto',
  'google_drive',
  'json_manifest',
  'github',
  'direct_glb',
]);

const VALID_CONN_STATUS = new Set<RemoteConnectionStatus>([
  'untested',
  'connected',
  'auth_required',
  'error',
]);

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^\[|\]$/g, '').toLowerCase();
  if (!ip) return true;
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1' || ip === '::') return true;
  if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;

  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

export async function validateRemote3DSourceUrl(
  rawUrl: string,
  options: { allowLoopbackTest?: boolean } = {}
): Promise<{ valid: boolean; parsed?: URL; error?: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Informe uma URL válida para a biblioteca 3D.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Formato de URL inválido. Utilize https://...' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Apenas endereços HTTP ou HTTPS são permitidos.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'URLs com credenciais embutidas não são permitidas.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopbackHost =
    host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  const allowLoopback =
    Boolean(options.allowLoopbackTest) || process.env.LION_ALLOW_LOOPBACK_TEST_URLS === '1';

  if (isLoopbackHost && allowLoopback) {
    return { valid: true, parsed };
  }

  if (
    isLoopbackHost ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return {
      valid: false,
      error: 'Endereços internos ou locais não são permitidos por segurança.',
    };
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return {
      valid: false,
      error: 'Endereços IP privados ou reservados não são permitidos.',
    };
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    if (resolved.some((addr) => isPrivateOrReservedIp(addr.address))) {
      return {
        valid: false,
        error: 'O domínio informado aponta para um endereço de rede privado bloqueado.',
      };
    }
  } catch {
    // Allow hostname when offline or DNS temporarily fails; fetch will surface clear network error
  }

  return { valid: true, parsed };
}

export function sanitizeModel3DLibraryConfig(
  raw: unknown,
  boundEquipmentId: string,
  fallbackLibraryName = 'Biblioteca 3D do Equipamento'
): ServerModel3DLibraryConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const sourceUrl = typeof obj.sourceUrl === 'string' ? obj.sourceUrl.trim().slice(0, 1200) : '';
  const libraryName =
    typeof obj.libraryName === 'string' && obj.libraryName.trim()
      ? obj.libraryName.trim().slice(0, 120)
      : fallbackLibraryName;
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 600) : undefined;
  const rawType = typeof obj.sourceType === 'string' ? (obj.sourceType.trim() as RemoteSourceType) : 'auto';
  const sourceType: RemoteSourceType = VALID_SOURCE_TYPES.has(rawType) ? rawType : 'auto';
  const rawConn =
    typeof obj.connectionStatus === 'string'
      ? (obj.connectionStatus.trim() as RemoteConnectionStatus)
      : 'untested';
  const connectionStatus: RemoteConnectionStatus = VALID_CONN_STATUS.has(rawConn)
    ? rawConn
    : 'untested';

  return {
    libraryName,
    equipmentId: boundEquipmentId || (typeof obj.equipmentId === 'string' ? obj.equipmentId.trim().slice(0, 120) : ''),
    sourceUrl,
    sourceType,
    description,
    connectionStatus,
    lastSyncAt: typeof obj.lastSyncAt === 'string' ? obj.lastSyncAt.slice(0, 48) : undefined,
    lastSyncCount:
      typeof obj.lastSyncCount === 'number' && Number.isFinite(obj.lastSyncCount)
        ? Math.max(0, Math.round(obj.lastSyncCount))
        : undefined,
    lastError: typeof obj.lastError === 'string' ? obj.lastError.slice(0, 400) : undefined,
  };
}

export function detectRemoteSourceType(
  sourceUrl: string,
  preferred: RemoteSourceType = 'auto'
): Exclude<RemoteSourceType, 'auto'> {
  if (preferred && preferred !== 'auto') return preferred;
  const lower = sourceUrl.toLowerCase();
  if (lower.includes('drive.google.com') || lower.includes('docs.google.com')) {
    return 'google_drive';
  }
  if (/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i.test(sourceUrl) || lower.includes('api.github.com/repos/')) {
    if (!/\.(glb|gltf|json)(\?|#|$)/i.test(lower)) {
      return 'github';
    }
  }
  if (/\.(glb|gltf)(\?|#|$)/i.test(lower)) {
    return 'direct_glb';
  }
  if (/\.json(\?|#|$)/i.test(lower)) {
    return 'json_manifest';
  }
  return 'json_manifest';
}

function inferFormatFromFileName(name: string): 'glb' | 'gltf' | 'stl' | 'obj' {
  const lower = name.toLowerCase();
  if (lower.endsWith('.gltf')) return 'gltf';
  if (lower.endsWith('.stl')) return 'stl';
  if (lower.endsWith('.obj')) return 'obj';
  return 'glb';
}

function isSupported3DFileName(name: string): boolean {
  return /\.(glb|gltf)$/i.test(name.trim());
}

async function fetchWithSafeRedirects(
  url: string,
  init: RequestInit & { timeoutMs?: number; allowLoopbackTest?: boolean } = {}
): Promise<Response> {
  const { timeoutMs = 15_000, allowLoopbackTest = false, ...rest } = init;
  let currentUrl = url;
  for (let hop = 0; hop < 4; hop++) {
    const check = await validateRemote3DSourceUrl(currentUrl, { allowLoopbackTest });
    if (!check.valid) {
      throw new Error(check.error || 'URL remota bloqueada por segurança.');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        ...rest,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return res;
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Excesso de redirecionamentos HTTP ao acessar a URL remota.');
}

function parseDriveIdFromUrl(sourceUrl: string): { kind: 'folder' | 'file' | 'unknown'; id: string | null } {
  try {
    const parsed = new URL(sourceUrl);
    const folderMatch = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (folderMatch?.[1]) return { kind: 'folder', id: folderMatch[1] };
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) return { kind: 'file', id: fileMatch[1] };
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,80}$/.test(idParam)) {
      return { kind: 'file', id: idParam };
    }
  } catch {
    // ignore
  }
  return { kind: 'unknown', id: null };
}

function extractPublicDriveFolderModels(
  html: string,
  folderId: string,
  equipmentId?: string
): { requiresAuth: boolean; models: ServerRemoteModel3DItem[] } {
  const lower = html.toLowerCase();
  if (
    lower.includes('accounts.google.com/servicelogin') ||
    lower.includes('you need access') ||
    lower.includes('solicitar acesso') ||
    lower.includes('sign in') && !lower.includes('.glb')
  ) {
    return { requiresAuth: true, models: [] };
  }

  const found = new Map<string, ServerRemoteModel3DItem>();
  // Public Google Drive folder HTML embeds tuples like ["FILE_ID", ..., "ModelName.glb"]
  const filePattern = /\["([a-zA-Z0-9_-]{18,60})"[^\[\]]{0,280}?"([^"\\]{1,140}\.(?:glb|gltf))"/gi;
  let match: RegExpExecArray | null;
  while ((match = filePattern.exec(html)) !== null) {
    const fileId = match[1];
    const fileName = match[2].trim();
    if (!fileId || !fileName || fileId === folderId || !isSupported3DFileName(fileName)) continue;
    if (found.has(fileId)) continue;
    found.set(fileId, {
      id: `gdrive-${fileId}`,
      name: fileName.replace(/\.[^/.]+$/, ''),
      fileName,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      proxyRequired: true,
      mimeType: fileName.toLowerCase().endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary',
      format: inferFormatFromFileName(fileName),
      sourceType: 'google_drive',
      driveFileId: fileId,
      equipmentId,
    });
  }

  return { requiresAuth: false, models: Array.from(found.values()) };
}

function parseGitHubFolderUrl(sourceUrl: string): {
  owner: string;
  repo: string;
  branch?: string;
  subPath: string;
} | null {
  try {
    const u = new URL(sourceUrl);
    if (u.hostname.toLowerCase() === 'api.github.com') {
      const m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/contents\/?(.*)$/);
      if (!m) return null;
      return {
        owner: m[1],
        repo: m[2],
        branch: u.searchParams.get('ref') || undefined,
        subPath: (m[3] || '').replace(/^\/+|\/+$/g, ''),
      };
    }
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (parts[2] === 'tree' && parts.length >= 4) {
      return {
        owner,
        repo,
        branch: parts[3],
        subPath: parts.slice(4).join('/'),
      };
    }
    return { owner, repo, subPath: '' };
  } catch {
    return null;
  }
}

export async function listRemoteModels3DFromSource(params: {
  sourceUrl: string;
  sourceType?: RemoteSourceType;
  equipmentId?: string;
  allowLoopbackTest?: boolean;
}): Promise<RemoteListingResult> {
  const checkedAt = new Date().toISOString();
  const urlCheck = await validateRemote3DSourceUrl(params.sourceUrl, {
    allowLoopbackTest: params.allowLoopbackTest,
  });
  if (!urlCheck.valid || !urlCheck.parsed) {
    return {
      ok: false,
      sourceType: 'json_manifest',
      connectionStatus: 'error',
      models: [],
      checkedAt,
      errorCode: 'INVALID_URL',
      error: urlCheck.error || 'URL de origem inválida.',
    };
  }

  const detectedType = detectRemoteSourceType(params.sourceUrl, params.sourceType || 'auto');

  try {
    if (detectedType === 'google_drive') {
      const driveInfo = parseDriveIdFromUrl(params.sourceUrl);
      if (!driveInfo.id) {
        return {
          ok: false,
          sourceType: 'google_drive',
          connectionStatus: 'error',
          models: [],
          checkedAt,
          errorCode: 'INVALID_DRIVE_LINK',
          error: 'Link do Google Drive inválido. Informe o link completo da pasta ou arquivo.',
        };
      }

      if (driveInfo.kind === 'file') {
        const directUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveInfo.id)}`;
        return {
          ok: true,
          sourceType: 'google_drive',
          connectionStatus: 'connected',
          models: [
            {
              id: `gdrive-${driveInfo.id}`,
              name: `Modelo 3D (${driveInfo.id.slice(0, 8)})`,
              fileName: `modelo_${driveInfo.id.slice(0, 8)}.glb`,
              downloadUrl: directUrl,
              proxyRequired: true,
              mimeType: 'model/gltf-binary',
              format: 'glb',
              sourceType: 'google_drive',
              driveFileId: driveInfo.id,
              equipmentId: params.equipmentId,
            },
          ],
          checkedAt,
        };
      }

      const folderRes = await fetchWithSafeRedirects(
        `https://drive.google.com/drive/folders/${encodeURIComponent(driveInfo.id)}?usp=sharing`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 LionMiningTraining/2.0',
            Accept: 'text/html,application/xhtml+xml',
          },
          allowLoopbackTest: params.allowLoopbackTest,
        }
      );

      if (folderRes.status === 401 || folderRes.status === 403) {
        return {
          ok: false,
          sourceType: 'google_drive',
          connectionStatus: 'auth_required',
          models: [],
          checkedAt,
          errorCode: 'DRIVE_AUTH_REQUIRED',
          error:
            'Esta pasta do Google Drive exige autenticação Google ou permissão de leitura pública ("Qualquer pessoa com o link").',
        };
      }

      if (!folderRes.ok) {
        return {
          ok: false,
          sourceType: 'google_drive',
          connectionStatus: 'error',
          models: [],
          checkedAt,
          errorCode: 'DRIVE_HTTP_ERROR',
          error: `Não foi possível acessar a pasta do Google Drive (HTTP ${folderRes.status}).`,
        };
      }

      const html = await folderRes.text();
      const extracted = extractPublicDriveFolderModels(html, driveInfo.id, params.equipmentId);
      if (extracted.requiresAuth) {
        return {
          ok: false,
          sourceType: 'google_drive',
          connectionStatus: 'auth_required',
          models: [],
          checkedAt,
          errorCode: 'DRIVE_AUTH_REQUIRED',
          error:
            'Pasta privada do Google Drive. Conecte sua conta Google no aplicativo ou habilite compartilhamento público de leitura.',
        };
      }
      if (extracted.models.length === 0) {
        return {
          ok: false,
          sourceType: 'google_drive',
          connectionStatus: 'auth_required',
          models: [],
          checkedAt,
          errorCode: 'DRIVE_AUTH_REQUIRED',
          error:
            'Nenhum arquivo .GLB/.GLTF público encontrado nesta pasta ou a listagem exige login Google.',
        };
      }

      return {
        ok: true,
        sourceType: 'google_drive',
        connectionStatus: 'connected',
        models: extracted.models,
        checkedAt,
      };
    }

    if (detectedType === 'github') {
      const gh = parseGitHubFolderUrl(params.sourceUrl);
      if (!gh) {
        return {
          ok: false,
          sourceType: 'github',
          connectionStatus: 'error',
          models: [],
          checkedAt,
          errorCode: 'INVALID_GITHUB_URL',
          error: 'URL do GitHub inválida.',
        };
      }
      const apiUrl = `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(
        gh.repo
      )}/contents/${gh.subPath
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/')}${gh.branch ? `?ref=${encodeURIComponent(gh.branch)}` : ''}`;

      const res = await fetchWithSafeRedirects(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'LionMiningTraining/2.0',
        },
        allowLoopbackTest: params.allowLoopbackTest,
      });
      if (!res.ok) {
        return {
          ok: false,
          sourceType: 'github',
          connectionStatus: res.status === 401 || res.status === 403 ? 'auth_required' : 'error',
          models: [],
          checkedAt,
          errorCode: 'GITHUB_ERROR',
          error: `GitHub retornou HTTP ${res.status}. Verifique se o repositório e o caminho estão acessíveis.`,
        };
      }
      const items = (await res.json()) as Array<{
        type?: string;
        name?: string;
        sha?: string;
        size?: number;
        download_url?: string;
      }>;
      const list = Array.isArray(items) ? items : [];
      const models: ServerRemoteModel3DItem[] = list
        .filter((it) => it.type === 'file' && it.name && isSupported3DFileName(it.name) && it.download_url)
        .map((it) => ({
          id: `gh-${String(it.sha || it.name).slice(0, 16)}`,
          name: String(it.name).replace(/\.[^/.]+$/, ''),
          fileName: String(it.name),
          downloadUrl: String(it.download_url),
          proxyRequired: false,
          mimeType: String(it.name).toLowerCase().endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary',
          sizeBytes: typeof it.size === 'number' ? it.size : undefined,
          versionTag: it.sha ? it.sha.slice(0, 8) : undefined,
          sha256Hint: it.sha,
          equipmentId: params.equipmentId,
          format: inferFormatFromFileName(String(it.name)),
          sourceType: 'github',
        }));

      return {
        ok: true,
        sourceType: 'github',
        connectionStatus: 'connected',
        models,
        checkedAt,
      };
    }

    if (detectedType === 'direct_glb') {
      let res = await fetchWithSafeRedirects(params.sourceUrl, {
        method: 'HEAD',
        allowLoopbackTest: params.allowLoopbackTest,
      });
      if (res.status === 405 || res.status === 501) {
        res = await fetchWithSafeRedirects(params.sourceUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-63' },
          allowLoopbackTest: params.allowLoopbackTest,
        });
      }
      if (!res.ok && res.status !== 206) {
        return {
          ok: false,
          sourceType: 'direct_glb',
          connectionStatus: res.status === 401 || res.status === 403 ? 'auth_required' : 'error',
          models: [],
          checkedAt,
          errorCode: 'HTTP_ERROR',
          error: `Arquivo 3D remoto indisponível (HTTP ${res.status}).`,
        };
      }
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) {
        return {
          ok: false,
          sourceType: 'direct_glb',
          connectionStatus: 'error',
          models: [],
          checkedAt,
          errorCode: 'INVALID_CONTENT_TYPE',
          error: 'A URL retornou uma página HTML em vez de um arquivo .GLB/.GLTF binário.',
        };
      }
      const urlPathName = decodeURIComponent(urlCheck.parsed.pathname.split('/').pop() || 'modelo.glb');
      const fileName = isSupported3DFileName(urlPathName) ? urlPathName : 'modelo_3d.glb';
      const contentLen = Number(res.headers.get('content-length') || 0);
      const lastMod = res.headers.get('last-modified') || undefined;
      const etag = res.headers.get('etag')?.replace(/"/g, '') || undefined;

      return {
        ok: true,
        sourceType: 'direct_glb',
        connectionStatus: 'connected',
        models: [
          {
            id: `direct-${Buffer.from(params.sourceUrl).toString('base64url').slice(0, 16)}`,
            name: fileName.replace(/\.[^/.]+$/, ''),
            fileName,
            downloadUrl: params.sourceUrl,
            proxyRequired: true,
            mimeType: fileName.toLowerCase().endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary',
            sizeBytes: contentLen > 0 ? contentLen : undefined,
            updatedAt: lastMod ? new Date(lastMod).toISOString() : undefined,
            versionTag: etag || lastMod,
            equipmentId: params.equipmentId,
            format: inferFormatFromFileName(fileName),
            sourceType: 'direct_glb',
          },
        ],
        checkedAt,
      };
    }

    // json_manifest (custom JSON endpoint or index)
    const res = await fetchWithSafeRedirects(params.sourceUrl, {
      headers: { Accept: 'application/json, model/gltf-binary, */*' },
      allowLoopbackTest: params.allowLoopbackTest,
    });
    if (!res.ok) {
      return {
        ok: false,
        sourceType: 'json_manifest',
        connectionStatus: res.status === 401 || res.status === 403 ? 'auth_required' : 'error',
        models: [],
        checkedAt,
        errorCode: 'MANIFEST_HTTP_ERROR',
        error: `Servidor remoto retornou HTTP ${res.status}.`,
      };
    }

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    // If server responded directly with GLB bytes even though URL had no .glb extension
    if (ctype.includes('model/gltf') || ctype.includes('application/octet-stream')) {
      const buf = await res.arrayBuffer();
      const isGlb = buf.byteLength >= 4 && new DataView(buf).getUint32(0, true) === 0x46546c67;
      if (isGlb) {
        const rawName = decodeURIComponent(urlCheck.parsed.pathname.split('/').pop() || 'modelo.glb');
        const fileName = isSupported3DFileName(rawName) ? rawName : 'modelo_3d.glb';
        return {
          ok: true,
          sourceType: 'direct_glb',
          connectionStatus: 'connected',
          models: [
            {
              id: `direct-${Buffer.from(params.sourceUrl).toString('base64url').slice(0, 16)}`,
              name: fileName.replace(/\.[^/.]+$/, ''),
              fileName,
              downloadUrl: params.sourceUrl,
              proxyRequired: true,
              mimeType: 'model/gltf-binary',
              sizeBytes: buf.byteLength,
              updatedAt: res.headers.get('last-modified') || undefined,
              equipmentId: params.equipmentId,
              format: 'glb',
              sourceType: 'direct_glb',
            },
          ],
          checkedAt,
        };
      }
    }

    const rawText = await res.text();
    if (rawText.length > 2 * 1024 * 1024) {
      return {
        ok: false,
        sourceType: 'json_manifest',
        connectionStatus: 'error',
        models: [],
        checkedAt,
        errorCode: 'MANIFEST_TOO_LARGE',
        error: 'Catálogo JSON remoto excede 2 MB.',
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        sourceType: 'json_manifest',
        connectionStatus: 'error',
        models: [],
        checkedAt,
        errorCode: 'INVALID_MANIFEST',
        error: 'A URL não retornou um arquivo .GLB direto nem um catálogo JSON válido.',
      };
    }

    const rawArray = Array.isArray(parsedJson)
      ? parsedJson
      : parsedJson && typeof parsedJson === 'object'
      ? Array.isArray((parsedJson as Record<string, unknown>).models)
        ? ((parsedJson as Record<string, unknown>).models as unknown[])
        : Array.isArray((parsedJson as Record<string, unknown>).files)
        ? ((parsedJson as Record<string, unknown>).files as unknown[])
        : []
      : [];

    const models: ServerRemoteModel3DItem[] = [];
    for (let i = 0; i < rawArray.length; i++) {
      const entry = rawArray[i];
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const rawDl = String(obj.downloadUrl || obj.url || obj.fileUrl || '').trim();
      if (!rawDl) continue;

      let resolvedDl: string;
      try {
        resolvedDl = new URL(rawDl, params.sourceUrl).toString();
      } catch {
        continue;
      }
      const dlCheck = await validateRemote3DSourceUrl(resolvedDl, {
        allowLoopbackTest: params.allowLoopbackTest,
      });
      if (!dlCheck.valid) continue;

      const fileName =
        String(obj.fileName || obj.name || resolvedDl.split('/').pop() || `modelo_${i + 1}.glb`)
          .split('?')[0]
          .trim();
      if (!isSupported3DFileName(fileName) && !isSupported3DFileName(resolvedDl.split('?')[0])) {
        continue;
      }
      const cleanFileName = isSupported3DFileName(fileName) ? fileName : `${fileName}.glb`;
      const name = String(obj.name || cleanFileName.replace(/\.[^/.]+$/, '')).trim();
      const itemEqId = typeof obj.equipmentId === 'string' ? obj.equipmentId.trim() : undefined;
      if (params.equipmentId && itemEqId && itemEqId !== params.equipmentId) {
        continue;
      }

      models.push({
        id: String(obj.id || `remote-${i + 1}-${cleanFileName.replace(/[^a-zA-Z0-9_-]/g, '')}`),
        name,
        fileName: cleanFileName,
        downloadUrl: resolvedDl,
        proxyRequired: true,
        mimeType: cleanFileName.toLowerCase().endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary',
        sizeBytes: typeof obj.sizeBytes === 'number' ? obj.sizeBytes : typeof obj.size === 'number' ? obj.size : undefined,
        updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : typeof obj.modifiedTime === 'string' ? obj.modifiedTime : undefined,
        versionTag: typeof obj.versionTag === 'string' ? obj.versionTag : typeof obj.version === 'string' || typeof obj.version === 'number' ? String(obj.version) : undefined,
        sha256Hint: typeof obj.sha256 === 'string' ? obj.sha256 : typeof obj.sha256Hint === 'string' ? obj.sha256Hint : undefined,
        description: typeof obj.description === 'string' ? obj.description : undefined,
        equipmentId: itemEqId || params.equipmentId,
        format: inferFormatFromFileName(cleanFileName),
        sourceType: 'json_manifest',
      });
    }

    return {
      ok: true,
      sourceType: 'json_manifest',
      connectionStatus: 'connected',
      models,
      checkedAt,
    };
  } catch (err) {
    return {
      ok: false,
      sourceType: detectedType,
      connectionStatus: 'error',
      models: [],
      checkedAt,
      errorCode: 'REMOTE_FETCH_FAILED',
      error: err instanceof Error ? err.message : 'Falha ao consultar biblioteca 3D remota.',
    };
  }
}

export async function fetchValidatedRemoteBinaryStream(params: {
  downloadUrl: string;
  maxBytes?: number;
  allowLoopbackTest?: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  contentType: string;
  contentLength?: number;
  response?: Response;
  error?: string;
}> {
  const maxBytes = params.maxBytes ?? 100 * 1024 * 1024;
  const check = await validateRemote3DSourceUrl(params.downloadUrl, {
    allowLoopbackTest: params.allowLoopbackTest,
  });
  if (!check.valid) {
    return {
      ok: false,
      status: 400,
      contentType: 'application/json',
      error: check.error || 'URL de download inválida ou bloqueada.',
    };
  }

  const upstream = await fetchWithSafeRedirects(params.downloadUrl, {
    timeoutMs: 60_000,
    allowLoopbackTest: params.allowLoopbackTest,
    headers: { 'User-Agent': 'Mozilla/5.0 LionMiningTraining/2.0' },
  });

  if (!upstream.ok) {
    return {
      ok: false,
      status: upstream.status,
      contentType: 'application/json',
      error: `Falha ao baixar arquivo 3D remoto (HTTP ${upstream.status}).`,
    };
  }

  const ctype = (upstream.headers.get('content-type') || 'model/gltf-binary').toLowerCase();
  if (ctype.includes('text/html')) {
    return {
      ok: false,
      status: 422,
      contentType: 'application/json',
      error: 'O link remoto retornou HTML (página de erro ou login) em vez de um arquivo 3D válido.',
    };
  }

  const contentLengthHeader = Number(upstream.headers.get('content-length') || 0);
  if (contentLengthHeader > maxBytes) {
    return {
      ok: false,
      status: 413,
      contentType: 'application/json',
      error: `Arquivo remoto excede o limite de ${(maxBytes / (1024 * 1024)).toFixed(0)} MB.`,
    };
  }

  return {
    ok: true,
    status: 200,
    contentType: ctype,
    contentLength: contentLengthHeader > 0 ? contentLengthHeader : undefined,
    response: upstream,
  };
}
