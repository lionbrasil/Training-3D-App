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

export async function listDriveFiles(query = ''): Promise<DriveFileItem[]> {
  if (!cachedAccessToken) {
    throw new Error('Conecte sua conta Google para listar arquivos do Google Drive.');
  }
  const qParts = ["trashed = false"];
  if (query.trim()) {
    const escaped = query.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const url = `https://www.googleapis.com/drive/v3/files?pageSize=20&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)&q=${encodeURIComponent(
    qParts.join(' and ')
  )}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Erro ao consultar Google Drive (${res.status}).`);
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
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Falha ao baixar arquivo do Google Drive (${res.status}).`);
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
    throw new Error(`Erro ao enviar backup para o Google Drive (${res.status}).`);
  }
  const created = (await res.json()) as { id: string; name: string };
  return created;
}
