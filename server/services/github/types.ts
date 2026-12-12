export type GitHubCollectionName =
  | 'equipment'
  | 'contents'
  | 'categories'
  | 'apps'
  | 'auditLogs';

export interface GitHubStorageConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

export interface GitHubConfigStatus {
  configured: boolean;
  missingEnvVars: string[];
  owner: string;
  repo: string;
  branch: string;
  repositoryUrl: string | null;
  lastSyncedAt: string | null;
  lastCommitSha: string | null;
  lastError: string | null;
}

export interface GitHubFileRecord<T = unknown> {
  path: string;
  sha: string;
  size: number;
  content: T;
  htmlUrl?: string;
}

export interface GitHubPutResult {
  path: string;
  sha: string;
  commitSha: string;
  commitUrl?: string;
  message: string;
}

export interface GitHubCommitSummary {
  sha: string;
  message: string;
  authorName: string;
  date: string;
  htmlUrl?: string;
}

export interface GitHubChangeEntry {
  id: string;
  action: 'initialize' | 'create' | 'update' | 'delete' | 'sync' | 'backup' | 'restore';
  collection?: string;
  entityId?: string;
  summary: string;
  actor: string;
  commitSha?: string;
  timestamp: string;
}

export interface GitHubBackupMetadata {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  source: 'github' | 'local';
  commitSha?: string;
  counts: {
    equipment: number;
    contents: number;
    categories: number;
    apps: number;
    auditLogs: number;
  };
}

export interface DeletedTombstone {
  id: string;
  deletedAt: string;
}

export interface StoreSnapshotPayload {
  contents: Record<string, unknown>[];
  equipment: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  models3d?: Record<string, unknown>[];
  usersSummary?: Record<string, unknown>[];
  auditLogs: Record<string, unknown>[];
  apps: Record<string, unknown>[];
  appAccessLogs: Record<string, unknown>[];
  appCustomization?: Record<string, unknown>;
  deletedIds?: string[];
  deletedEntries?: DeletedTombstone[];
  lastSyncedAt: string;
}

export interface GitHubBackupSnapshot extends GitHubBackupMetadata {
  schemaVersion: number;
  data: StoreSnapshotPayload;
}

export interface GitHubHealthResult {
  ok: boolean;
  configured: boolean;
  missingEnvVars: string[];
  owner: string;
  repo: string;
  branch: string;
  repositoryReachable: boolean;
  branchReachable: boolean;
  writable: boolean;
  initialized: boolean;
  latencyMs: number;
  checkedAt: string;
  error?: string;
  errorCode?: string;
}

export interface GitHubLibraryCounts {
  equipment: number;
  components: number;
  trainings: number;
  documents: number;
  categories: number;
}

export interface GitHubSyncSummary {
  synced: boolean;
  skippedReason?: string;
  updatedFiles: string[];
  commitShas: string[];
  lastSyncedAt: string;
  counts?: GitHubLibraryCounts;
  error?: string;
}

export class GitHubStorageError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryable: boolean;

  constructor(
    message: string,
    options: { status?: number; code?: string; retryable?: boolean } = {}
  ) {
    super(message);
    this.name = 'GitHubStorageError';
    this.status = options.status ?? 500;
    this.code = options.code ?? 'GITHUB_ERROR';
    this.retryable = options.retryable ?? false;
  }
}
