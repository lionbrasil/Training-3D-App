import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/drive.file');
provider.addScope('https://www.googleapis.com/auth/drive.readonly');

let isSigningIn = false;
// Access token held strictly in memory (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  fileExtension?: string;
}

export interface DriveFolderInfo {
  id: string;
  name: string;
  webViewLink?: string;
}

export class DriveApiError extends Error {
  status: number;
  code: 'auth_required' | 'permission_denied' | 'not_found' | 'network_error';

  constructor(
    message: string,
    status: number,
    code: 'auth_required' | 'permission_denied' | 'not_found' | 'network_error'
  ) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.code = code;
  }
}

export function extractDriveFolderId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Direct Drive folder ID (typically 20-60 alphanumeric/-/_ chars, without slashes or spaces)
  if (/^[a-zA-Z0-9_-]{12,80}$/.test(trimmed) && !trimmed.includes('.')) {
    return trimmed;
  }

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (!parsed.hostname.includes('google.com')) {
      return null;
    }

    const folderMatch = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (folderMatch?.[1]) {
      return folderMatch[1];
    }

    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,80}$/.test(idParam)) {
      return idParam;
    }

    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) {
      return fileMatch[1];
    }
  } catch {
    return null;
  }

  return null;
}

function handleDriveHttpError(res: Response, resourceLabel: string): never {
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new DriveApiError(
      'Sessão do Google Drive expirada. Conecte sua conta Google novamente.',
      401,
      'auth_required'
    );
  }
  if (res.status === 403) {
    throw new DriveApiError(
      `Sem permissão de acesso para ${resourceLabel}. Verifique se a pasta foi compartilhada com sua conta Google.`,
      403,
      'permission_denied'
    );
  }
  if (res.status === 404) {
    throw new DriveApiError(
      `${resourceLabel} não encontrado no Google Drive ou acesso não autorizado.`,
      404,
      'not_found'
    );
  }
  throw new DriveApiError(
    `Erro ao consultar ${resourceLabel} no Google Drive (HTTP ${res.status}).`,
    res.status,
    'network_error'
  );
}

export function initGoogleDriveAuth(
  onAuthChange: (user: User | null, hasToken: boolean) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthChange(user, true);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthChange(user, false);
    }
  });
}

export async function signInGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Não foi possível obter o token de acesso do Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

export function hasDriveAccessToken(): boolean {
  return Boolean(cachedAccessToken);
}

export async function getDriveFolderMetadata(folderId: string): Promise<DriveFolderInfo> {
  if (!cachedAccessToken) {
    throw new DriveApiError(
      'Conecte sua conta Google para acessar a pasta do Google Drive.',
      401,
      'auth_required'
    );
  }
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    folderId
  )}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    handleDriveHttpError(res, 'a pasta informada');
  }
  const data = (await res.json()) as {
    id: string;
    name: string;
    mimeType?: string;
    webViewLink?: string;
  };
  if (data.mimeType && data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new DriveApiError(
      'O link informado aponta para um arquivo e não para uma pasta do Google Drive.',
      400,
      'not_found'
    );
  }
  return {
    id: data.id,
    name: data.name || 'Pasta do Google Drive',
    webViewLink: data.webViewLink,
  };
}

export async function listDriveFolder3DModels(
  folderId: string,
  query = ''
): Promise<{ folder: DriveFolderInfo; files: DriveFileItem[] }> {
  if (!cachedAccessToken) {
    throw new DriveApiError(
      'Conecte sua conta Google para listar os arquivos GLB da pasta.',
      401,
      'auth_required'
    );
  }
  const folder = await getDriveFolderMetadata(folderId);
  const safeFolderId = folder.id.replace(/'/g, "\\'");
  const qParts = [
    `'${safeFolderId}' in parents`,
    'trashed = false',
    "mimeType != 'application/vnd.google-apps.folder'",
  ];
  if (query.trim()) {
    const escaped = query.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }

  const url =
    `https://www.googleapis.com/drive/v3/files?pageSize=100` +
    `&supportsAllDrives=true&includeItemsFromAllDrives=true` +
    `&orderBy=modifiedTime%20desc` +
    `&fields=${encodeURIComponent('files(id,name,mimeType,modifiedTime,size,webViewLink,fileExtension)')}` +
    `&q=${encodeURIComponent(qParts.join(' and '))}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    handleDriveHttpError(res, 'os arquivos da pasta');
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  const allowed3DFiles = (data.files || []).filter((item) => {
    const lower = (item.name || '').toLowerCase();
    return lower.endsWith('.glb') || lower.endsWith('.gltf');
  });

  return { folder, files: allowed3DFiles };
}

export async function downloadDriveFileAsBlobWithProgress(
  file: DriveFileItem,
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void,
  maxBytes = 100 * 1024 * 1024
): Promise<{ blob: Blob; buffer: ArrayBuffer }> {
  if (!cachedAccessToken) {
    throw new DriveApiError(
      'Conecte sua conta Google para baixar o arquivo 3D do Google Drive.',
      401,
      'auth_required'
    );
  }

  const declaredSize = Number(file.size || 0);
  if (declaredSize > maxBytes) {
    throw new Error(
      `O arquivo "${file.name}" (${(declaredSize / (1024 * 1024)).toFixed(1)} MB) excede o limite de ${(
        maxBytes /
        (1024 * 1024)
      ).toFixed(0)} MB para armazenamento local.`
    );
  }

  const endpoint = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    file.id
  )}?alt=media&supportsAllDrives=true`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    handleDriveHttpError(res, `o arquivo "${file.name}"`);
  }

  const headerLength = Number(res.headers.get('Content-Length') || 0);
  const totalBytes = declaredSize > 0 ? declaredSize : headerLength;

  if (!res.body || typeof res.body.getReader !== 'function') {
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error(`O arquivo "${file.name}" excede o limite permitido.`);
    }
    onProgress?.(100, buffer.byteLength, buffer.byteLength);
    return {
      blob: new Blob([buffer], { type: file.mimeType || 'model/gltf-binary' }),
      buffer,
    };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      loadedBytes += value.byteLength;
      if (loadedBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`O download de "${file.name}" excedeu o limite máximo local.`);
      }
      chunks.push(value);
      const pct = totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : 50;
      onProgress?.(pct, loadedBytes, totalBytes || loadedBytes);
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: file.mimeType || 'model/gltf-binary' });
  const buffer = await blob.arrayBuffer();
  onProgress?.(100, buffer.byteLength, buffer.byteLength);
  return { blob, buffer };
}

export async function listDriveFiles(query = ''): Promise<DriveFileItem[]> {
  if (!cachedAccessToken) {
    throw new Error('Conecte sua conta Google para listar arquivos do Google Drive.');
  }
  const qParts = ["trashed = false"];
  if (query.trim()) {
    const escaped = query.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const url = `https://www.googleapis.com/drive/v3/files?pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)&q=${encodeURIComponent(
    qParts.join(' and ')
  )}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    handleDriveHttpError(res, 'arquivos do Google Drive');
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files || [];
}

export async function downloadDriveFileAsDataUrl(file: DriveFileItem): Promise<string> {
  if (!cachedAccessToken) {
    throw new Error('Conecte sua conta Google para importar arquivos do Google Drive.');
  }
  const declaredSize = Number(file.size || 0);
  if (declaredSize > 25 * 1024 * 1024) {
    throw new Error('O arquivo no Google Drive excede o limite de 25 MB para importação direta.');
  }
  const isWorkspaceDoc = file.mimeType.startsWith('application/vnd.google-apps.');
  const endpoint = isWorkspaceDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=application/pdf`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    handleDriveHttpError(res, `o arquivo "${file.name}"`);
  }
  const blob = await res.blob();
  if (blob.size > 25 * 1024 * 1024) {
    throw new Error('O arquivo baixado do Google Drive excede o limite de 25 MB.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function backupLibraryToDrive(fileName: string, jsonPayload: unknown): Promise<{ id: string; name: string }> {
  if (!cachedAccessToken) {
    throw new Error('Conecte sua conta Google para salvar backup no Google Drive.');
  }
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
  };
  const boundary = 'lion_mining_drive_boundary_2026';
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(jsonPayload, null, 2)}\r\n` +
    `--${boundary}--`;

  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cachedAccessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    handleDriveHttpError(res, 'o backup no Google Drive');
  }
  const created = (await res.json()) as { id: string; name: string };
  return created;
}
