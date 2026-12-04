import {
  AppCustomization,
  AuditLogEntry,
  EquipmentModel,
  SyncQueueItem,
  TechnicalCategory,
  TrainingContent,
} from '../types/mining';
import {
  clearSyncQueue,
  replaceSyncedDataLocal,
} from '../db/indexedDb';
import { parseJsonResponseSafe } from '../utils/security';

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
  githubSync?: {
    synced: boolean;
    updatedFiles?: string[];
    error?: string;
  };
  error?: string;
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
    const response = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: params.contents.map((c) => ({ ...c, syncStatus: 'synced' })),
        equipment: params.equipment,
        categories: params.categories,
        deletedIds,
        auditLogs: params.auditLogs.slice(0, 80),
        ...(params.appCustomization ? { appCustomization: params.appCustomization } : {}),
      }),
    });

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
      githubSync?: {
        synced: boolean;
        updatedFiles?: string[];
        error?: string;
      };
      lastSyncedAt: string;
      conflicts?: { id: string; resolution: string }[];
    }>(response, 'Resposta de sincronização inválida.');

    const syncedContents = (data.contents || []).map((c) => ({
      ...c,
      syncStatus: 'synced' as const,
    }));

    await replaceSyncedDataLocal({
      contents: syncedContents,
      equipment: data.equipment,
      categories: data.categories,
    });
    await clearSyncQueue();

    return {
      success: true,
      syncedAt: data.lastSyncedAt || new Date().toISOString(),
      conflictsCount: data.conflicts?.length ?? 0,
      contents: syncedContents,
      equipment: data.equipment,
      categories: data.categories,
      auditLogs: data.auditLogs,
      appCustomization: data.appCustomization,
      deletedIds: data.deletedIds,
      githubSync: data.githubSync,
    };
  } catch (error) {
    return {
      success: false,
      syncedAt: new Date().toISOString(),
      conflictsCount: 0,
      error: error instanceof Error ? error.message : 'Falha de sincronização com o servidor.',
    };
  }
}
