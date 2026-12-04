import crypto from 'crypto';
import { GitHubApiClient, redactSensitiveToken } from './github-client';
import {
  DeletedTombstone,
  GitHubBackupMetadata,
  GitHubBackupSnapshot,
  GitHubChangeEntry,
  GitHubCollectionName,
  GitHubCommitSummary,
  GitHubConfigStatus,
  GitHubHealthResult,
  GitHubPutResult,
  GitHubStorageConfig,
  GitHubStorageError,
  GitHubSyncSummary,
  StoreSnapshotPayload,
} from './types';

export const GITHUB_DATA_PATHS = {
  CONFIGURATION: 'data/app/configuration.json',
  SETTINGS: 'data/app/settings.json',
  METADATA: 'data/app/metadata.json',
  EQUIPMENT: 'data/records/equipment.json',
  CONTENTS: 'data/records/contents.json',
  CATEGORIES: 'data/records/categories.json',
  APPS: 'data/records/apps.json',
  CHANGES_HISTORY: 'data/history/changes.json',
  BACKUP_INDEX: 'data/backups/backup-index.json',
} as const;

const COLLECTION_TO_PATH: Record<GitHubCollectionName, string> = {
  equipment: GITHUB_DATA_PATHS.EQUIPMENT,
  contents: GITHUB_DATA_PATHS.CONTENTS,
  categories: GITHUB_DATA_PATHS.CATEGORIES,
  apps: GITHUB_DATA_PATHS.APPS,
  auditLogs: GITHUB_DATA_PATHS.CHANGES_HISTORY,
};

function stableJsonStringify(val: unknown): string {
  return JSON.stringify(val, null, 2);
}

function mergeTombstones(
  a: DeletedTombstone[] = [],
  b: DeletedTombstone[] = [],
  legacyIds: string[] = []
): DeletedTombstone[] {
  const map = new Map<string, string>();
  for (const item of [...a, ...b]) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    const prev = map.get(item.id);
    const ts = item.deletedAt || new Date(0).toISOString();
    if (!prev || Date.parse(ts) >= Date.parse(prev)) {
      map.set(item.id, ts);
    }
  }
  for (const id of legacyIds) {
    if (typeof id === 'string' && id && !map.has(id)) {
      map.set(id, new Date().toISOString());
    }
  }
  return Array.from(map.entries())
    .map(([id, deletedAt]) => ({ id, deletedAt }))
    .sort((x, y) => Date.parse(y.deletedAt) - Date.parse(x.deletedAt))
    .slice(0, 500);
}

function mergeRecordArraysByTimestamp(
  remoteItems: Record<string, unknown>[],
  localItems: Record<string, unknown>[],
  tombstones: DeletedTombstone[]
): Record<string, unknown>[] {
  const deletedMap = new Map<string, number>();
  for (const t of tombstones) {
    deletedMap.set(t.id, Date.parse(t.deletedAt || '') || Date.now());
  }

  const byId = new Map<string, Record<string, unknown>>();
  for (const item of [...remoteItems, ...localItems]) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    if (!id) continue;

    const itemTime = Date.parse(String(item.updatedAt || item.createdAt || '')) || 0;
    const deletedTime = deletedMap.get(id);
    if (deletedTime !== undefined && (itemTime === 0 || deletedTime >= itemTime)) {
      continue;
    }

    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, item);
    } else {
      const existingTime = Date.parse(String(existing.updatedAt || existing.createdAt || '')) || 0;
      if (itemTime >= existingTime) {
        byId.set(id, item);
      }
    }
  }

  return Array.from(byId.values());
}

export function readGitHubConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): {
  config: GitHubStorageConfig | null;
  missingEnvVars: string[];
  owner: string;
  repo: string;
  branch: string;
} {
  const token = String(env.GITHUB_TOKEN || '').trim();
  const owner = String(env.GITHUB_OWNER || '').trim();
  const repo = String(env.GITHUB_REPO || '').trim();
  const branch = String(env.GITHUB_BRANCH || 'main').trim() || 'main';

  const missingEnvVars: string[] = [];
  if (!token || token === 'MY_GITHUB_TOKEN') missingEnvVars.push('GITHUB_TOKEN');
  if (!owner) missingEnvVars.push('GITHUB_OWNER');
  if (!repo) missingEnvVars.push('GITHUB_REPO');

  if (missingEnvVars.length > 0) {
    return {
      config: null,
      missingEnvVars,
      owner,
      repo,
      branch,
    };
  }

  return {
    config: { token, owner, repo, branch },
    missingEnvVars: [],
    owner,
    repo,
    branch,
  };
}

export class GitHubStorageService {
  private readonly pathLocks = new Map<string, Promise<unknown>>();
  private lastSyncedAt: string | null = null;
  private lastCommitSha: string | null = null;
  private lastError: string | null = null;
  private readonly customConfig?: GitHubStorageConfig | null;

  constructor(configOverride?: GitHubStorageConfig | null) {
    this.customConfig = configOverride;
  }

  private resolveEnvAndClient(): {
    client: GitHubApiClient | null;
    missingEnvVars: string[];
    owner: string;
    repo: string;
    branch: string;
  } {
    if (this.customConfig) {
      const client = new GitHubApiClient(this.customConfig);
      return {
        client,
        missingEnvVars: [],
        owner: this.customConfig.owner,
        repo: this.customConfig.repo,
        branch: this.customConfig.branch || 'main',
      };
    }

    const envRes = readGitHubConfigFromEnv(process.env);
    if (!envRes.config) {
      return {
        client: null,
        missingEnvVars: envRes.missingEnvVars,
        owner: envRes.owner,
        repo: envRes.repo,
        branch: envRes.branch,
      };
    }

    return {
      client: new GitHubApiClient(envRes.config),
      missingEnvVars: [],
      owner: envRes.owner,
      repo: envRes.repo,
      branch: envRes.branch,
    };
  }

  private requireClient(): GitHubApiClient {
    const resolved = this.resolveEnvAndClient();
    if (!resolved.client) {
      throw new GitHubStorageError(
        `Integração com GitHub não configurada. Variáveis ausentes em Settings > Secrets: ${resolved.missingEnvVars.join(', ')}.`,
        { status: 400, code: 'GITHUB_NOT_CONFIGURED', retryable: false }
      );
    }
    return resolved.client;
  }

  public isConfigured(): boolean {
    return this.resolveEnvAndClient().client !== null;
  }

  public getStatus(): GitHubConfigStatus {
    const { client, missingEnvVars, owner, repo, branch } = this.resolveEnvAndClient();
    return {
      configured: client !== null,
      missingEnvVars,
      owner,
      repo,
      branch,
      repositoryUrl: owner && repo ? `https://github.com/${owner}/${repo}` : null,
      lastSyncedAt: this.lastSyncedAt,
      lastCommitSha: this.lastCommitSha,
      lastError: this.lastError,
    };
  }

  private async withPathLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.pathLocks.get(filePath) || Promise.resolve();
    const run = previous.catch(() => undefined).then(fn);
    const tracked = run.finally(() => {
      if (this.pathLocks.get(filePath) === tracked) {
        this.pathLocks.delete(filePath);
      }
    });
    this.pathLocks.set(filePath, tracked);
    return run;
  }

  private async writeJsonWithRetry<T>(
    filePath: string,
    buildNextContent: (current: T | null) => T,
    commitMessage: string,
    options: { skipIfUnchanged?: boolean; maxRetries?: number } = {}
  ): Promise<{ putResult: GitHubPutResult | null; data: T; unchanged: boolean }> {
    const client = this.requireClient();
    const maxRetries = options.maxRetries ?? 3;

    return this.withPathLock(filePath, async () => {
      let attempt = 0;
      while (true) {
        const existing = await client.getJsonFile<T>(filePath);
        const nextContent = buildNextContent(existing ? existing.content : null);

        if (
          options.skipIfUnchanged &&
          existing &&
          stableJsonStringify(existing.content) === stableJsonStringify(nextContent)
        ) {
          return {
            putResult: null,
            data: existing.content,
            unchanged: true,
          };
        }

        try {
          const putResult = await client.putJsonFile({
            path: filePath,
            content: nextContent,
            message: commitMessage,
            sha: existing?.sha,
          });
          this.lastSyncedAt = new Date().toISOString();
          this.lastCommitSha = putResult.commitSha || this.lastCommitSha;
          this.lastError = null;
          return {
            putResult,
            data: nextContent,
            unchanged: false,
          };
        } catch (err) {
          const ghErr = err instanceof GitHubStorageError ? err : null;
          if (ghErr?.code === 'GITHUB_SHA_CONFLICT' && attempt < maxRetries) {
            attempt += 1;
            const backoffMs = 200 * attempt + Math.floor(Math.random() * 150);
            await new Promise((r) => setTimeout(r, backoffMs));
            continue;
          }
          const safeMsg = redactSensitiveToken(
            err instanceof Error ? err.message : String(err),
            process.env.GITHUB_TOKEN
          );
          this.lastError = safeMsg;
          throw err;
        }
      }
    });
  }

  public async read<T = unknown>(filePath: string): Promise<T | null> {
    const client = this.requireClient();
    const record = await client.getJsonFile<T>(filePath);
    return record ? record.content : null;
  }

  public async healthCheck(): Promise<GitHubHealthResult> {
    const startedAt = Date.now();
    const { client, missingEnvVars, owner, repo, branch } = this.resolveEnvAndClient();
    const checkedAt = new Date().toISOString();

    if (!client) {
      return {
        ok: false,
        configured: false,
        missingEnvVars,
        owner,
        repo,
        branch,
        repositoryReachable: false,
        branchReachable: false,
        writable: false,
        initialized: false,
        latencyMs: Date.now() - startedAt,
        checkedAt,
        error: `Variáveis de ambiente ausentes: ${missingEnvVars.join(', ')}.`,
        errorCode: 'GITHUB_NOT_CONFIGURED',
      };
    }

    let repositoryReachable = false;
    let branchReachable = false;
    let writable = false;
    let initialized = false;

    try {
      const repoInfo = await client.getRepoInfo();
      repositoryReachable = true;
      writable = repoInfo.canPush;

      await client.getBranchInfo(branch);
      branchReachable = true;

      const metadata = await client.getJsonFile<Record<string, unknown>>(GITHUB_DATA_PATHS.METADATA);
      initialized = Boolean(metadata);
      this.lastError = null;

      return {
        ok: true,
        configured: true,
        missingEnvVars: [],
        owner,
        repo,
        branch,
        repositoryReachable,
        branchReachable,
        writable,
        initialized,
        latencyMs: Date.now() - startedAt,
        checkedAt,
      };
    } catch (err) {
      const ghErr = err instanceof GitHubStorageError ? err : null;
      const safeErr = redactSensitiveToken(
        err instanceof Error ? err.message : String(err),
        process.env.GITHUB_TOKEN
      );
      this.lastError = safeErr;
      return {
        ok: false,
        configured: true,
        missingEnvVars: [],
        owner,
        repo,
        branch,
        repositoryReachable,
        branchReachable,
        writable,
        initialized,
        latencyMs: Date.now() - startedAt,
        checkedAt,
        error: safeErr,
        errorCode: ghErr?.code || 'GITHUB_HEALTH_FAILED',
      };
    }
  }

  private async appendChangeLog(entry: Omit<GitHubChangeEntry, 'id' | 'timestamp'>): Promise<void> {
    const newEntry: GitHubChangeEntry = {
      id: `chg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };

    await this.writeJsonWithRetry<{ entries: GitHubChangeEntry[] }>(
      GITHUB_DATA_PATHS.CHANGES_HISTORY,
      (current) => ({
        entries: [newEntry, ...(Array.isArray(current?.entries) ? current.entries : [])].slice(0, 400),
      }),
      `[lion-mining] history: ${entry.action} ${entry.collection || ''}`.trim()
    );
  }

  public async initialize(
    seedStore: StoreSnapshotPayload,
    actor = 'Administrador'
  ): Promise<{
    createdFiles: string[];
    existingFiles: string[];
    commitShas: string[];
  }> {
    const client = this.requireClient();
    const now = new Date().toISOString();

    const filesToEnsure: Array<{ path: string; payload: unknown; message: string }> = [
      {
        path: GITHUB_DATA_PATHS.CONFIGURATION,
        payload: seedStore.appCustomization || {
          appName: 'LION MINING TRAINING',
          tagline: 'CONNECTING KNOWLEDGE, MACHINES AND PEOPLE',
          accentColor: '#F28C28',
          updatedAt: now,
        },
        message: '[lion-mining] init configuration.json',
      },
      {
        path: GITHUB_DATA_PATHS.SETTINGS,
        payload: {
          schemaVersion: 1,
          storageMode: 'github-contents-api',
          deletedEntries: seedStore.deletedEntries || [],
          updatedAt: now,
        },
        message: '[lion-mining] init settings.json',
      },
      {
        path: GITHUB_DATA_PATHS.EQUIPMENT,
        payload: { items: seedStore.equipment || [], updatedAt: now },
        message: '[lion-mining] init equipment.json',
      },
      {
        path: GITHUB_DATA_PATHS.CONTENTS,
        payload: { items: seedStore.contents || [], updatedAt: now },
        message: '[lion-mining] init contents.json',
      },
      {
        path: GITHUB_DATA_PATHS.CATEGORIES,
        payload: { items: seedStore.categories || [], updatedAt: now },
        message: '[lion-mining] init categories.json',
      },
      {
        path: GITHUB_DATA_PATHS.APPS,
        payload: {
          items: seedStore.apps || [],
          accessLogs: seedStore.appAccessLogs || [],
          updatedAt: now,
        },
        message: '[lion-mining] init apps.json',
      },
      {
        path: GITHUB_DATA_PATHS.BACKUP_INDEX,
        payload: { backups: [] as GitHubBackupMetadata[], updatedAt: now },
        message: '[lion-mining] init backup-index.json',
      },
      {
        path: GITHUB_DATA_PATHS.CHANGES_HISTORY,
        payload: {
          entries: [
            {
              id: `chg-init-${Date.now()}`,
              action: 'initialize',
              summary: 'Estrutura inicial de persistência GitHub criada.',
              actor,
              timestamp: now,
            },
          ] as GitHubChangeEntry[],
        },
        message: '[lion-mining] init changes.json',
      },
      {
        path: GITHUB_DATA_PATHS.METADATA,
        payload: {
          appId: 'lion-mining-training',
          schemaVersion: 1,
          initializedAt: now,
          updatedAt: now,
          counts: {
            equipment: (seedStore.equipment || []).length,
            contents: (seedStore.contents || []).length,
            categories: (seedStore.categories || []).length,
            apps: (seedStore.apps || []).length,
          },
        },
        message: '[lion-mining] init metadata.json',
      },
    ];

    const createdFiles: string[] = [];
    const existingFiles: string[] = [];
    const commitShas: string[] = [];

    for (const fileSpec of filesToEnsure) {
      const existing = await client.getJsonFile(fileSpec.path);
      if (existing) {
        existingFiles.push(fileSpec.path);
        continue;
      }
      const res = await this.writeJsonWithRetry(
        fileSpec.path,
        () => fileSpec.payload,
        fileSpec.message
      );
      createdFiles.push(fileSpec.path);
      if (res.putResult?.commitSha) commitShas.push(res.putResult.commitSha);
    }

    return { createdFiles, existingFiles, commitShas };
  }

  public async list(collection: GitHubCollectionName): Promise<Record<string, unknown>[]> {
    const filePath = COLLECTION_TO_PATH[collection];
    if (!filePath) {
      throw new GitHubStorageError(`Coleção desconhecida: ${String(collection)}`, {
        status: 400,
        code: 'INVALID_COLLECTION',
      });
    }

    if (collection === 'auditLogs') {
      const data = await this.read<{ entries?: Record<string, unknown>[] }>(filePath);
      return Array.isArray(data?.entries) ? data.entries : [];
    }

    const data = await this.read<{ items?: Record<string, unknown>[] }>(filePath);
    return Array.isArray(data?.items) ? data.items : [];
  }

  public async create(
    collection: Exclude<GitHubCollectionName, 'auditLogs'>,
    record: Record<string, unknown>,
    actor = 'Administrador'
  ): Promise<{ record: Record<string, unknown>; commitSha?: string }> {
    const filePath = COLLECTION_TO_PATH[collection];
    const id = String(record?.id || '').trim();
    if (!id) {
      throw new GitHubStorageError('Registro precisa possuir um campo "id" válido.', {
        status: 400,
        code: 'MISSING_RECORD_ID',
      });
    }

    const now = new Date().toISOString();
    const stamped: Record<string, unknown> = {
      ...record,
      id,
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : now,
    };

    const res = await this.writeJsonWithRetry<{ items: Record<string, unknown>[]; updatedAt: string }>(
      filePath,
      (current) => {
        const items = Array.isArray(current?.items) ? [...current.items] : [];
        if (items.some((x) => String(x.id) === id)) {
          throw new GitHubStorageError(
            `Já existe um registro com id "${id}" em ${collection}.`,
            { status: 409, code: 'DUPLICATE_RECORD_ID', retryable: false }
          );
        }
        return {
          items: [stamped, ...items],
          updatedAt: now,
        };
      },
      `[lion-mining] create ${collection}: ${id}`
    );

    await this.appendChangeLog({
      action: 'create',
      collection,
      entityId: id,
      summary: `Registro criado em ${collection} (${id})`,
      actor,
      commitSha: res.putResult?.commitSha,
    });

    return { record: stamped, commitSha: res.putResult?.commitSha };
  }

  public async update(
    collection: Exclude<GitHubCollectionName, 'auditLogs'>,
    id: string,
    patch: Record<string, unknown>,
    actor = 'Administrador'
  ): Promise<{ record: Record<string, unknown>; commitSha?: string }> {
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw new GitHubStorageError('ID do registro é obrigatório para atualização.', {
        status: 400,
        code: 'MISSING_RECORD_ID',
      });
    }

    const filePath = COLLECTION_TO_PATH[collection];
    const now = new Date().toISOString();
    let updatedRecord: Record<string, unknown> | null = null;

    const res = await this.writeJsonWithRetry<{ items: Record<string, unknown>[]; updatedAt: string }>(
      filePath,
      (current) => {
        const items = Array.isArray(current?.items) ? [...current.items] : [];
        const idx = items.findIndex((x) => String(x.id) === cleanId);
        if (idx < 0) {
          throw new GitHubStorageError(
            `Registro "${cleanId}" não encontrado em ${collection}.`,
            { status: 404, code: 'RECORD_NOT_FOUND', retryable: false }
          );
        }
        updatedRecord = {
          ...items[idx],
          ...patch,
          id: cleanId,
          updatedAt: now,
        };
        items[idx] = updatedRecord;
        return {
          items,
          updatedAt: now,
        };
      },
      `[lion-mining] update ${collection}: ${cleanId}`
    );

    await this.appendChangeLog({
      action: 'update',
      collection,
      entityId: cleanId,
      summary: `Registro atualizado em ${collection} (${cleanId})`,
      actor,
      commitSha: res.putResult?.commitSha,
    });

    return { record: updatedRecord!, commitSha: res.putResult?.commitSha };
  }

  public async delete(
    collection: Exclude<GitHubCollectionName, 'auditLogs'>,
    id: string,
    actor = 'Administrador'
  ): Promise<{ deletedId: string; commitSha?: string }> {
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw new GitHubStorageError('ID do registro é obrigatório para exclusão.', {
        status: 400,
        code: 'MISSING_RECORD_ID',
      });
    }

    const filePath = COLLECTION_TO_PATH[collection];
    const now = new Date().toISOString();

    const res = await this.writeJsonWithRetry<{ items: Record<string, unknown>[]; updatedAt: string }>(
      filePath,
      (current) => {
        const items = Array.isArray(current?.items) ? current.items : [];
        const exists = items.some((x) => String(x.id) === cleanId);
        if (!exists) {
          throw new GitHubStorageError(
            `Registro "${cleanId}" não encontrado em ${collection}.`,
            { status: 404, code: 'RECORD_NOT_FOUND', retryable: false }
          );
        }
        return {
          items: items.filter((x) => String(x.id) !== cleanId),
          updatedAt: now,
        };
      },
      `[lion-mining] delete ${collection}: ${cleanId}`
    );

    // Record tombstone in settings.json so stale clients don't resurrect the record
    await this.writeJsonWithRetry<{
      schemaVersion: number;
      storageMode: string;
      deletedEntries: DeletedTombstone[];
      updatedAt: string;
    }>(
      GITHUB_DATA_PATHS.SETTINGS,
      (current) => ({
        schemaVersion: current?.schemaVersion || 1,
        storageMode: current?.storageMode || 'github-contents-api',
        deletedEntries: mergeTombstones(current?.deletedEntries || [], [
          { id: cleanId, deletedAt: now },
        ]),
        updatedAt: now,
      }),
      `[lion-mining] tombstone ${cleanId}`
    );

    await this.appendChangeLog({
      action: 'delete',
      collection,
      entityId: cleanId,
      summary: `Registro removido de ${collection} (${cleanId})`,
      actor,
      commitSha: res.putResult?.commitSha,
    });

    return { deletedId: cleanId, commitSha: res.putResult?.commitSha };
  }

  public async pullStore(): Promise<StoreSnapshotPayload | null> {
    this.requireClient();
    const [config, settings, equipmentDoc, contentsDoc, categoriesDoc, appsDoc] =
      await Promise.all([
        this.read<Record<string, unknown>>(GITHUB_DATA_PATHS.CONFIGURATION),
        this.read<{ deletedEntries?: DeletedTombstone[]; updatedAt?: string }>(
          GITHUB_DATA_PATHS.SETTINGS
        ),
        this.read<{ items?: Record<string, unknown>[] }>(GITHUB_DATA_PATHS.EQUIPMENT),
        this.read<{ items?: Record<string, unknown>[] }>(GITHUB_DATA_PATHS.CONTENTS),
        this.read<{ items?: Record<string, unknown>[] }>(GITHUB_DATA_PATHS.CATEGORIES),
        this.read<{
          items?: Record<string, unknown>[];
          accessLogs?: Record<string, unknown>[];
        }>(GITHUB_DATA_PATHS.APPS),
      ]);

    const hasAnyData = Boolean(
      equipmentDoc || contentsDoc || categoriesDoc || appsDoc || config || settings
    );
    if (!hasAnyData) {
      return null;
    }

    const deletedEntries = Array.isArray(settings?.deletedEntries) ? settings.deletedEntries : [];
    const deletedIds = deletedEntries.map((d) => d.id);

    return {
      contents: Array.isArray(contentsDoc?.items) ? contentsDoc.items : [],
      equipment: Array.isArray(equipmentDoc?.items) ? equipmentDoc.items : [],
      categories: Array.isArray(categoriesDoc?.items) ? categoriesDoc.items : [],
      apps: Array.isArray(appsDoc?.items) ? appsDoc.items : [],
      appAccessLogs: Array.isArray(appsDoc?.accessLogs) ? appsDoc.accessLogs : [],
      auditLogs: [],
      appCustomization: config || undefined,
      deletedIds,
      deletedEntries,
      lastSyncedAt: settings?.updatedAt || new Date().toISOString(),
    };
  }

  public async syncStore(
    localStore: StoreSnapshotPayload,
    actor = 'Sincronização Automática'
  ): Promise<{ merged: StoreSnapshotPayload; summary: GitHubSyncSummary }> {
    const now = new Date().toISOString();
    const remote = await this.pullStore();

    const mergedTombstones = mergeTombstones(
      remote?.deletedEntries || [],
      localStore.deletedEntries || [],
      localStore.deletedIds || []
    );

    const mergedContents = mergeRecordArraysByTimestamp(
      remote?.contents || [],
      localStore.contents || [],
      mergedTombstones
    );
    const mergedEquipment = mergeRecordArraysByTimestamp(
      remote?.equipment || [],
      localStore.equipment || [],
      mergedTombstones
    );
    const mergedCategories = mergeRecordArraysByTimestamp(
      remote?.categories || [],
      localStore.categories || [],
      mergedTombstones
    );
    const mergedApps = mergeRecordArraysByTimestamp(
      remote?.apps || [],
      localStore.apps || [],
      mergedTombstones
    ).map((appRec) => {
      const { accessPinInput: _drop, ...safe } = appRec;
      return safe;
    });

    const accessLogMap = new Map<string, Record<string, unknown>>();
    for (const log of [...(remote?.appAccessLogs || []), ...(localStore.appAccessLogs || [])]) {
      const id = String(log.id || '');
      if (id) accessLogMap.set(id, log);
    }
    const mergedAccessLogs = Array.from(accessLogMap.values())
      .sort((a, b) => Date.parse(String(b.accessedAt || 0)) - Date.parse(String(a.accessedAt || 0)))
      .slice(0, 300);

    const localConfigTime = Date.parse(String(localStore.appCustomization?.updatedAt || '')) || 0;
    const remoteConfigTime = Date.parse(String(remote?.appCustomization?.updatedAt || '')) || 0;
    const mergedConfig =
      localConfigTime >= remoteConfigTime
        ? localStore.appCustomization || remote?.appCustomization
        : remote?.appCustomization || localStore.appCustomization;

    const updatedFiles: string[] = [];
    const commitShas: string[] = [];

    const writeStep = async (path: string, payload: unknown, msg: string) => {
      const res = await this.writeJsonWithRetry(path, () => payload, msg, {
        skipIfUnchanged: true,
      });
      if (!res.unchanged && res.putResult) {
        updatedFiles.push(path);
        if (res.putResult.commitSha) commitShas.push(res.putResult.commitSha);
      }
    };

    await writeStep(
      GITHUB_DATA_PATHS.EQUIPMENT,
      { items: mergedEquipment },
      `[lion-mining] sync equipment (${mergedEquipment.length})`
    );
    await writeStep(
      GITHUB_DATA_PATHS.CONTENTS,
      { items: mergedContents },
      `[lion-mining] sync contents (${mergedContents.length})`
    );
    await writeStep(
      GITHUB_DATA_PATHS.CATEGORIES,
      { items: mergedCategories },
      `[lion-mining] sync categories (${mergedCategories.length})`
    );
    await writeStep(
      GITHUB_DATA_PATHS.APPS,
      { items: mergedApps, accessLogs: mergedAccessLogs },
      `[lion-mining] sync apps (${mergedApps.length})`
    );
    if (mergedConfig) {
      await writeStep(
        GITHUB_DATA_PATHS.CONFIGURATION,
        mergedConfig,
        '[lion-mining] sync configuration'
      );
    }
    await writeStep(
      GITHUB_DATA_PATHS.SETTINGS,
      {
        schemaVersion: 1,
        storageMode: 'github-contents-api',
        deletedEntries: mergedTombstones,
      },
      '[lion-mining] sync settings & tombstones'
    );

    if (updatedFiles.length > 0) {
      await writeStep(
        GITHUB_DATA_PATHS.METADATA,
        {
          appId: 'lion-mining-training',
          schemaVersion: 1,
          updatedAt: now,
          counts: {
            equipment: mergedEquipment.length,
            contents: mergedContents.length,
            categories: mergedCategories.length,
            apps: mergedApps.length,
          },
        },
        '[lion-mining] update metadata snapshot'
      );

      await this.appendChangeLog({
        action: 'sync',
        summary: `Sincronização concluída (${updatedFiles.length} arquivo(s) atualizado(s))`,
        actor,
        commitSha: commitShas[commitShas.length - 1],
      });
    }

    const merged: StoreSnapshotPayload = {
      contents: mergedContents,
      equipment: mergedEquipment,
      categories: mergedCategories,
      apps: mergedApps,
      appAccessLogs: mergedAccessLogs,
      auditLogs: localStore.auditLogs || [],
      appCustomization: mergedConfig,
      deletedIds: mergedTombstones.map((d) => d.id),
      deletedEntries: mergedTombstones,
      lastSyncedAt: now,
    };

    this.lastSyncedAt = now;
    return {
      merged,
      summary: {
        synced: true,
        updatedFiles,
        commitShas,
        lastSyncedAt: now,
      },
    };
  }

  public async backup(
    store: StoreSnapshotPayload,
    label = 'Backup Manual',
    actor = 'Administrador'
  ): Promise<GitHubBackupMetadata> {
    this.requireClient();
    const now = new Date().toISOString();
    const safeSlug = String(label || 'backup')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'manual';
    const backupId = `bkp-${Date.now()}-${safeSlug}`;
    const backupPath = `data/backups/${backupId}.json`;

    const cleanApps = (store.apps || []).map((a) => {
      const { accessPinInput: _drop, ...safe } = a;
      return safe;
    });

    const snapshot: GitHubBackupSnapshot = {
      id: backupId,
      label: String(label || 'Backup Manual').slice(0, 80),
      createdAt: now,
      createdBy: actor,
      source: 'github',
      schemaVersion: 1,
      counts: {
        equipment: (store.equipment || []).length,
        contents: (store.contents || []).length,
        categories: (store.categories || []).length,
        apps: cleanApps.length,
        auditLogs: (store.auditLogs || []).length,
      },
      data: {
        ...store,
        apps: cleanApps,
        lastSyncedAt: now,
      },
    };

    const putRes = await this.writeJsonWithRetry(
      backupPath,
      () => snapshot,
      `[lion-mining] backup ${backupId}: ${snapshot.label}`
    );

    const metadata: GitHubBackupMetadata = {
      id: backupId,
      label: snapshot.label,
      createdAt: now,
      createdBy: actor,
      source: 'github',
      commitSha: putRes.putResult?.commitSha,
      counts: snapshot.counts,
    };

    await this.writeJsonWithRetry<{ backups: GitHubBackupMetadata[]; updatedAt: string }>(
      GITHUB_DATA_PATHS.BACKUP_INDEX,
      (current) => ({
        backups: [metadata, ...(Array.isArray(current?.backups) ? current.backups : [])].slice(0, 40),
        updatedAt: now,
      }),
      `[lion-mining] update backup index (${backupId})`
    );

    await this.appendChangeLog({
      action: 'backup',
      entityId: backupId,
      summary: `Backup criado no GitHub: ${snapshot.label}`,
      actor,
      commitSha: putRes.putResult?.commitSha,
    });

    return metadata;
  }

  public async listBackups(): Promise<GitHubBackupMetadata[]> {
    const index = await this.read<{ backups?: GitHubBackupMetadata[] }>(
      GITHUB_DATA_PATHS.BACKUP_INDEX
    );
    return Array.isArray(index?.backups) ? index.backups : [];
  }

  public async restore(
    backupId: string,
    currentStore: StoreSnapshotPayload,
    actor = 'Administrador'
  ): Promise<{ restored: StoreSnapshotPayload; safetyBackupId: string }> {
    const cleanId = String(backupId || '').trim();
    if (!/^[A-Za-z0-9_-]{3,80}$/.test(cleanId)) {
      throw new GitHubStorageError('Identificador de backup inválido.', {
        status: 400,
        code: 'INVALID_BACKUP_ID',
      });
    }

    const snapshot = await this.read<GitHubBackupSnapshot>(`data/backups/${cleanId}.json`);
    if (!snapshot || !snapshot.data || !Array.isArray(snapshot.data.contents)) {
      throw new GitHubStorageError(`Backup "${cleanId}" não encontrado ou corrompido no GitHub.`, {
        status: 404,
        code: 'BACKUP_NOT_FOUND',
      });
    }

    // Create automatic pre-restore safety backup before overwriting active records
    const safety = await this.backup(
      currentStore,
      `Pré-restauração automática (${cleanId})`,
      actor
    );

    const now = new Date().toISOString();
    const restored: StoreSnapshotPayload = {
      contents: Array.isArray(snapshot.data.contents) ? snapshot.data.contents : [],
      equipment: Array.isArray(snapshot.data.equipment) ? snapshot.data.equipment : [],
      categories: Array.isArray(snapshot.data.categories) ? snapshot.data.categories : [],
      apps: Array.isArray(snapshot.data.apps) ? snapshot.data.apps : [],
      appAccessLogs: Array.isArray(snapshot.data.appAccessLogs) ? snapshot.data.appAccessLogs : [],
      auditLogs: Array.isArray(snapshot.data.auditLogs) ? snapshot.data.auditLogs : [],
      appCustomization: snapshot.data.appCustomization,
      deletedIds: Array.isArray(snapshot.data.deletedIds) ? snapshot.data.deletedIds : [],
      deletedEntries: Array.isArray(snapshot.data.deletedEntries)
        ? snapshot.data.deletedEntries
        : [],
      lastSyncedAt: now,
    };

    await Promise.all([
      this.writeJsonWithRetry(
        GITHUB_DATA_PATHS.EQUIPMENT,
        () => ({ items: restored.equipment }),
        `[lion-mining] restore equipment from ${cleanId}`
      ),
      this.writeJsonWithRetry(
        GITHUB_DATA_PATHS.CONTENTS,
        () => ({ items: restored.contents }),
        `[lion-mining] restore contents from ${cleanId}`
      ),
      this.writeJsonWithRetry(
        GITHUB_DATA_PATHS.CATEGORIES,
        () => ({ items: restored.categories }),
        `[lion-mining] restore categories from ${cleanId}`
      ),
      this.writeJsonWithRetry(
        GITHUB_DATA_PATHS.APPS,
        () => ({ items: restored.apps, accessLogs: restored.appAccessLogs }),
        `[lion-mining] restore apps from ${cleanId}`
      ),
      this.writeJsonWithRetry(
        GITHUB_DATA_PATHS.SETTINGS,
        () => ({
          schemaVersion: 1,
          storageMode: 'github-contents-api',
          deletedEntries: restored.deletedEntries || [],
        }),
        `[lion-mining] restore settings from ${cleanId}`
      ),
      ...(restored.appCustomization
        ? [
            this.writeJsonWithRetry(
              GITHUB_DATA_PATHS.CONFIGURATION,
              () => restored.appCustomization,
              `[lion-mining] restore configuration from ${cleanId}`
            ),
          ]
        : []),
    ]);

    await this.appendChangeLog({
      action: 'restore',
      entityId: cleanId,
      summary: `Plataforma restaurada para o backup "${snapshot.label}" (backup de segurança: ${safety.id})`,
      actor,
    });

    return { restored, safetyBackupId: safety.id };
  }

  public async getHistory(limit = 20): Promise<{
    commits: GitHubCommitSummary[];
    changes: GitHubChangeEntry[];
  }> {
    const client = this.requireClient();
    const [commits, changesDoc] = await Promise.all([
      client.listCommits({ path: 'data', perPage: limit }),
      this.read<{ entries?: GitHubChangeEntry[] }>(GITHUB_DATA_PATHS.CHANGES_HISTORY),
    ]);

    return {
      commits,
      changes: Array.isArray(changesDoc?.entries) ? changesDoc.entries.slice(0, limit) : [],
    };
  }
}

export const githubStorageService = new GitHubStorageService();
