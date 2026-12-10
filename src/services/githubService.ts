import {
  AppCustomization,
  AuditLogEntry,
  EquipmentModel,
  GitHubHealthInfo,
  GitHubStatusInfo,
  PlatformBackupItem,
  PlatformHistoryData,
  ScopedAppPackage,
  TechnicalCategory,
  TrainingContent,
} from '../types/mining';
import { parseJsonResponseSafe } from '../utils/security';
import { buildAuthHeaders } from './authService';

export interface RestoredStoreData {
  contents: TrainingContent[];
  equipment: EquipmentModel[];
  categories: TechnicalCategory[];
  auditLogs: AuditLogEntry[];
  apps: ScopedAppPackage[];
  appCustomization?: AppCustomization;
  deletedIds?: string[];
  lastSyncedAt: string;
}

export async function fetchGitHubStatus(): Promise<GitHubStatusInfo> {
  const res = await fetch('/api/github/status', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return parseJsonResponseSafe<GitHubStatusInfo>(res, 'Resposta inválida do status GitHub.');
}

export async function checkGitHubHealth(): Promise<GitHubHealthInfo> {
  const res = await fetch('/api/github/health', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  return parseJsonResponseSafe<GitHubHealthInfo>(res, 'Falha ao validar saúde da conexão GitHub.');
}

export async function initializeGitHubRepository(actor: string): Promise<{
  createdFiles: string[];
  existingFiles: string[];
  commitShas: string[];
}> {
  const res = await fetch('/api/github/initialize', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ actor }),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `Falha ao inicializar repositório (HTTP ${res.status})`);
  }
  return parseJsonResponseSafe(res, 'Resposta inválida ao inicializar repositório GitHub.');
}

export async function syncWithGitHubServer(actor: string): Promise<{
  summary: { synced: boolean; updatedFiles: string[]; commitShas: string[]; lastSyncedAt: string };
  store: RestoredStoreData;
}> {
  const res = await fetch('/api/github/sync', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ actor }),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `Falha na sincronização com GitHub (HTTP ${res.status})`);
  }
  return parseJsonResponseSafe(res, 'Resposta inválida da sincronização GitHub.');
}

export async function listPlatformBackups(): Promise<{
  configured: boolean;
  backups: PlatformBackupItem[];
  remoteError?: string;
}> {
  const res = await fetch('/api/github/backups', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `Falha ao listar backups (HTTP ${res.status})`);
  }
  return parseJsonResponseSafe(res, 'Resposta inválida ao listar backups.');
}

export async function createPlatformBackup(label: string, actor: string): Promise<{
  localBackup: PlatformBackupItem;
  githubBackup: PlatformBackupItem | null;
  githubError?: string;
}> {
  const res = await fetch('/api/github/backups', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ label, actor }),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `Falha ao criar backup (HTTP ${res.status})`);
  }
  return parseJsonResponseSafe(res, 'Resposta inválida ao criar backup.');
}

export async function restorePlatformBackup(params: {
  backupId: string;
  source: 'github' | 'local';
  actor: string;
}): Promise<{ safetyBackupId: string; store: RestoredStoreData }> {
  const res = await fetch('/api/github/backups/restore', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `Falha ao restaurar backup (HTTP ${res.status})`);
  }
  return parseJsonResponseSafe(res, 'Resposta inválida ao restaurar backup.');
}

export async function fetchGitHubHistory(limit = 20): Promise<PlatformHistoryData> {
  const res = await fetch(`/api/github/history?limit=${encodeURIComponent(String(limit))}`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    const err = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({ error: undefined }));
    throw new Error(err.error || `Falha ao buscar histórico (HTTP ${res.status})`);
  }
  return parseJsonResponseSafe<PlatformHistoryData>(res, 'Resposta inválida do histórico GitHub.');
}
