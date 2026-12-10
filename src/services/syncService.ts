import {
  AppCustomization,
  AuditLogEntry,
  EquipmentModel,
  LibraryCounts,
  LibraryDataOrigin,
  LibraryGitHubState,
  SyncQueueItem,
  TechnicalCategory,
  TrainingContent,
} from '../types/mining';
import {
  clearSyncQueue,
  replaceSyncedDataLocal,
  saveLibraryCacheMeta,
} from '../db/indexedDb';
import { parseJsonResponseSafe } from '../utils/security';
import { buildAuthHeaders } from './authService';

export interface SyncResult {
  success: boolean;
  syncedAt: string;
  conflictsCount: number;
  contents?: TrainingContent[];
  equipment?: EquipmentModel[];
  categories?: TechnicalCategory[];
  auditLogs?: AuditLogEntry[];
  appCustomization?: AppCustomization;
  deletedIds?: string[];
  counts?: LibraryCounts;
  source?: LibraryDataOrigin;
  githubSync?: {
    synced: boolean;
    updatedFiles?: string[];
    commitSha?: string;
    error?: string;
    code?: string;
  };
  error?: string;
}

export interface CentralLibraryFetchPayload {
  contents?: TrainingContent[];
  equipment?: EquipmentModel[];
  categories?: TechnicalCategory[];
  auditLogs?: AuditLogEntry[];
  appCustomization?: AppCustomization;
  deletedIds?: string[];
  deletedEntries?: Array<{ id: string; deletedAt: string }>;
  lastSyncedAt?: string;
  refreshedAt?: string;
  source?: LibraryDataOrigin;
  github?: LibraryGitHubState;
  counts?: LibraryCounts;
}

export type CentralLibraryFetchOutcome =
  | {
      ok: true;
      data: CentralLibraryFetchPayload;
    }
  | {
      ok: false;
      kind: 'session_expired' | 'auth_error' | 'read_error' | 'connection_error';
      status?: number;
      error: string;
    };

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCentralLibrary(options: {
  refresh?: boolean;
  timeoutMs?: number;
  retries?: number;
} = {}): Promise<CentralLibraryFetchOutcome> {
  const timeoutMs = options.timeoutMs ?? (options.refresh ? 9000 : 5500);
  const maxRetries = options.retries ?? (options.refresh ? 1 : 0);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      kind: 'connection_error',
      error: 'Sem conexão com a internet. Utilizando cache offline local.',
    };
  }

  let lastError: CentralLibraryFetchOutcome | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const url = options.refresh ? '/api/library/refresh' : '/api/library';
      const res = await fetchWithTimeout(
        url,
        {
          method: options.refresh ? 'POST' : 'GET',
          credentials: 'include',
          headers: buildAuthHeaders(),
        },
        timeoutMs
      );

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          kind: 'session_expired',
          status: res.status,
          error: 'Sessão central expirada ou sem permissão.',
        };
      }

      if (!res.ok) {
        const errBody = await parseJsonResponseSafe<{ error?: string }>(res).catch(() => ({
          error: undefined,
        }));
        const msg = errBody.error || `Falha ao consultar biblioteca (HTTP ${res.status}).`;
        lastError = {
          ok: false,
          kind: res.status >= 500 ? 'connection_error' : 'read_error',
          status: res.status,
          error: msg,
        };
        if (res.status >= 500 && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        return lastError;
      }

      const data = await parseJsonResponseSafe<CentralLibraryFetchPayload>(
        res,
        'Resposta inválida da Biblioteca Técnica.'
      );
      return { ok: true, data };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastError = {
        ok: false,
        kind: 'connection_error',
        error: isAbort
          ? 'Tempo limite excedido ao consultar o servidor/GitHub.'
          : err instanceof Error
          ? err.message
          : 'Erro de conexão ao consultar a Biblioteca Técnica.',
      };
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      return lastError;
    }
  }

  return (
    lastError || {
      ok: false,
      kind: 'connection_error',
      error: 'Não foi possível conectar à Biblioteca Técnica.',
    }
  );
}

export async function runLibrarySync(params: {
  contents: TrainingContent[];
  equipment: EquipmentModel[];
  categories: TechnicalCategory[];
  syncQueue: SyncQueueItem[];
  auditLogs: AuditLogEntry[];
  appCustomization?: AppCustomization;
}): Promise<SyncResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      success: false,
      syncedAt: new Date().toISOString(),
      conflictsCount: 0,
      error: 'Sem conexão com a internet. Alterações salvas na fila local.',
    };
  }

  const deletedIds = params.syncQueue
    .filter((q) => q.operation === 'delete')
    .map((q) => q.entityId);

  try {
    const response = await fetchWithTimeout(
      '/api/sync',
      {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          contents: params.contents.map((c) => ({ ...c, syncStatus: 'synced' })),
          equipment: params.equipment,
          categories: params.categories,
          deletedIds,
          auditLogs: params.auditLogs.slice(0, 80),
          ...(params.appCustomization ? { appCustomization: params.appCustomization } : {}),
        }),
      },
      12_000
    );

    if (!response.ok) {
      const errData = await parseJsonResponseSafe<{ error?: string }>(
        response,
        `Falha ao sincronizar (HTTP ${response.status})`
      ).catch(() => ({ error: undefined }));
      throw new Error(errData.error || `HTTP ${response.status}`);
    }

    const data = await parseJsonResponseSafe<{
      contents: TrainingContent[];
      equipment: EquipmentModel[];
      categories: TechnicalCategory[];
      auditLogs: AuditLogEntry[];
      appCustomization?: AppCustomization;
      deletedIds?: string[];
      counts?: LibraryCounts;
      source?: LibraryDataOrigin;
      githubSync?: {
        synced: boolean;
        updatedFiles?: string[];
        commitSha?: string;
        error?: string;
        code?: string;
      };
      lastSyncedAt: string;
      conflicts?: { id: string; resolution: string }[];
    }>(response, 'Resposta de sincronização inválida.');

    const syncedContents = (data.contents || []).map((c) => ({
      ...c,
      syncStatus: 'synced' as const,
    }));

    await replaceSyncedDataLocal(
      {
        contents: syncedContents,
        equipment: data.equipment,
        categories: data.categories,
      },
      { preservePending: false }
    );
    await clearSyncQueue();

    const syncedAt = data.lastSyncedAt || new Date().toISOString();
    const resolvedSource: LibraryDataOrigin = data.githubSync?.synced
      ? 'GitHub'
      : data.source || 'Cache Local';

    await saveLibraryCacheMeta({
      source: resolvedSource,
      lastUpdatedAt: syncedAt,
      lastSyncedAt: syncedAt,
      githubCommitSha: data.githubSync?.commitSha ?? null,
      lastError: data.githubSync?.error ?? null,
    });

    return {
      success: true,
      syncedAt,
      conflictsCount: data.conflicts?.length ?? 0,
      contents: syncedContents,
      equipment: data.equipment,
      categories: data.categories,
      auditLogs: data.auditLogs,
      appCustomization: data.appCustomization,
      deletedIds: data.deletedIds,
      counts: data.counts,
      source: resolvedSource,
      githubSync: data.githubSync,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError';
    return {
      success: false,
      syncedAt: new Date().toISOString(),
      conflictsCount: 0,
      error: isAbort
        ? 'Tempo limite excedido ao sincronizar com o servidor/GitHub.'
        : error instanceof Error
        ? error.message
        : 'Falha de sincronização com o servidor.',
    };
  }
}
