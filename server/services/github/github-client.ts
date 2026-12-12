import {
  GitHubCommitSummary,
  GitHubFileRecord,
  GitHubPutResult,
  GitHubStorageConfig,
  GitHubStorageError,
} from './types';

const GITHUB_API_BASE = 'https://api.github.com';
const DEFAULT_TIMEOUT_MS = 15_000;

export function redactSensitiveToken(text: string, token?: string): string {
  let clean = String(text || '');
  if (token && token.length >= 6) {
    clean = clean.split(token).join('[REDACTED]');
  }
  return clean.replace(/(gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/g, '[REDACTED]');
}

export function validateRepoSegment(value: string, label: string): string {
  const trimmed = String(value || '').trim();
  if (!trimmed || !/^[A-Za-z0-9_.-]{1,100}$/.test(trimmed) || trimmed.includes('..')) {
    throw new GitHubStorageError(`Configuração inválida para ${label}.`, {
      status: 400,
      code: 'INVALID_GITHUB_CONFIG',
      retryable: false,
    });
  }
  return trimmed;
}

export function validateBranchName(value: string): string {
  const trimmed = String(value || '').trim();
  if (
    !trimmed ||
    trimmed.length > 120 ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.includes('..') ||
    /[\s~^:?*[\]\\]/.test(trimmed)
  ) {
    throw new GitHubStorageError('Nome de branch GitHub inválido.', {
      status: 400,
      code: 'INVALID_GITHUB_BRANCH',
      retryable: false,
    });
  }
  return trimmed;
}

const ALLOWED_REPO_ROOT_PREFIXES = [
  'data',
  'database',
  'equipamentos',
  'treinamentos',
  'documentos',
  'models-3d',
  'thumbnails',
  'manuals',
  'documentation',
] as const;

export function normalizeRepoFilePath(rawPath: string): string {
  const cleaned = String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .trim();
  const matchesAllowedPrefix = ALLOWED_REPO_ROOT_PREFIXES.some(
    (prefix) => cleaned === prefix || cleaned.startsWith(`${prefix}/`)
  );
  if (
    !cleaned ||
    cleaned.includes('..') ||
    cleaned.includes('\0') ||
    !matchesAllowedPrefix ||
    !/^[A-Za-z0-9_./-]+$/.test(cleaned)
  ) {
    throw new GitHubStorageError(`Caminho de arquivo GitHub inválido: ${rawPath}`, {
      status: 400,
      code: 'INVALID_GITHUB_PATH',
      retryable: false,
    });
  }
  return cleaned;
}

export class GitHubApiClient {
  private readonly owner: string;
  private readonly repo: string;
  private readonly branch: string;
  private readonly token: string;

  constructor(config: GitHubStorageConfig) {
    this.token = String(config.token || '').trim();
    if (!this.token) {
      throw new GitHubStorageError('GITHUB_TOKEN não configurado no servidor.', {
        status: 400,
        code: 'MISSING_GITHUB_TOKEN',
        retryable: false,
      });
    }
    this.owner = validateRepoSegment(config.owner, 'GITHUB_OWNER');
    this.repo = validateRepoSegment(config.repo, 'GITHUB_REPO');
    this.branch = validateBranchName(config.branch || 'main');
  }

  public getTargetInfo() {
    return {
      owner: this.owner,
      repo: this.repo,
      branch: this.branch,
      repositoryUrl: `https://github.com/${this.owner}/${this.repo}`,
    };
  }

  private encodeRepoPath(repoPath: string): string {
    return repoPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  }

  private async requestJson<T>(
    apiPath: string,
    init: {
      method?: 'GET' | 'PUT' | 'DELETE';
      body?: unknown;
      allowNotFound?: boolean;
      timeoutMs?: number;
    } = {}
  ): Promise<{ status: number; data: T | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    try {
      const url = `${GITHUB_API_BASE}${apiPath}`;
      const res = await fetch(url, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'lion-mining-training-storage',
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });

      if (init.allowNotFound && res.status === 404) {
        return { status: 404, data: null };
      }

      const rawText = await res.text();
      let parsed: unknown = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { message: rawText };
        }
      }

      if (!res.ok) {
        const msgFromApi =
          parsed && typeof parsed === 'object' && 'message' in parsed
            ? String((parsed as { message?: unknown }).message || '')
            : `HTTP ${res.status}`;
        const safeApiMsg = redactSensitiveToken(msgFromApi, this.token);

        if (res.status === 401) {
          throw new GitHubStorageError(
            `Token GITHUB_TOKEN inválido ou expirado (401): ${safeApiMsg}`,
            { status: 401, code: 'GITHUB_UNAUTHORIZED', retryable: false }
          );
        }
        if (res.status === 403) {
          const remaining = res.headers.get('x-ratelimit-remaining');
          const isRateLimit = remaining === '0' || safeApiMsg.toLowerCase().includes('rate limit');
          throw new GitHubStorageError(
            isRateLimit
              ? 'Limite de requisições da API do GitHub atingido (403). Aguarde alguns instantes e tente novamente.'
              : `Permissão negada no repositório GitHub (403). Verifique se o token possui escopo de gravação Contents: ${safeApiMsg}`,
            {
              status: isRateLimit ? 429 : 403,
              code: isRateLimit ? 'GITHUB_RATE_LIMIT' : 'GITHUB_FORBIDDEN',
              retryable: isRateLimit,
            }
          );
        }
        if (res.status === 404) {
          throw new GitHubStorageError(
            `Repositório, branch ou caminho não encontrado no GitHub (404): ${safeApiMsg}`,
            { status: 404, code: 'GITHUB_NOT_FOUND', retryable: false }
          );
        }
        if (res.status === 409) {
          throw new GitHubStorageError(
            `Conflito de SHA ao gravar arquivo no GitHub (409): ${safeApiMsg}`,
            { status: 409, code: 'GITHUB_SHA_CONFLICT', retryable: true }
          );
        }
        if (res.status === 422) {
          throw new GitHubStorageError(
            `Parâmetros recusados pelo GitHub (422): ${safeApiMsg}`,
            { status: 422, code: 'GITHUB_UNPROCESSABLE', retryable: false }
          );
        }
        throw new GitHubStorageError(
          `Erro na API do GitHub (HTTP ${res.status}): ${safeApiMsg}`,
          { status: res.status >= 500 ? 502 : res.status, code: 'GITHUB_API_ERROR', retryable: res.status >= 500 }
        );
      }

      return { status: res.status, data: parsed as T };
    } catch (error) {
      if (error instanceof GitHubStorageError) {
        throw error;
      }
      const errObj = error as { name?: string; message?: string };
      if (errObj?.name === 'AbortError') {
        throw new GitHubStorageError('Tempo limite excedido ao comunicar com a API do GitHub.', {
          status: 504,
          code: 'GITHUB_TIMEOUT',
          retryable: true,
        });
      }
      throw new GitHubStorageError(
        `Falha de rede ao acessar GitHub: ${redactSensitiveToken(errObj?.message || String(error), this.token)}`,
        { status: 502, code: 'GITHUB_NETWORK_ERROR', retryable: true }
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public async getRepoInfo(): Promise<{
    fullName: string;
    defaultBranch: string;
    private: boolean;
    canPush: boolean;
  }> {
    const { data } = await this.requestJson<{
      full_name?: string;
      default_branch?: string;
      private?: boolean;
      permissions?: { push?: boolean; admin?: boolean; maintain?: boolean };
    }>(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);

    return {
      fullName: data?.full_name || `${this.owner}/${this.repo}`,
      defaultBranch: data?.default_branch || 'main',
      private: Boolean(data?.private),
      canPush: Boolean(data?.permissions?.push || data?.permissions?.admin || data?.permissions?.maintain),
    };
  }

  public async getBranchInfo(branch = this.branch): Promise<{ name: string; commitSha: string }> {
    const safeBranch = validateBranchName(branch);
    const { data } = await this.requestJson<{
      name?: string;
      commit?: { sha?: string };
    }>(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/branches/${encodeURIComponent(safeBranch)}`);

    return {
      name: data?.name || safeBranch,
      commitSha: data?.commit?.sha || '',
    };
  }

  public async getJsonFile<T = unknown>(
    rawPath: string,
    branch = this.branch
  ): Promise<GitHubFileRecord<T> | null> {
    const cleanPath = normalizeRepoFilePath(rawPath);
    const safeBranch = validateBranchName(branch);
    const encodedPath = this.encodeRepoPath(cleanPath);

    const { status, data } = await this.requestJson<{
      type?: string;
      sha?: string;
      size?: number;
      content?: string;
      encoding?: string;
      html_url?: string;
    }>(
      `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(safeBranch)}`,
      { allowNotFound: true }
    );

    if (status === 404 || !data) {
      return null;
    }

    if (Array.isArray(data) || data.type !== 'file') {
      throw new GitHubStorageError(`O caminho ${cleanPath} não representa um arquivo JSON válido.`, {
        status: 422,
        code: 'GITHUB_NOT_A_FILE',
      });
    }

    const encodedBase64 = String(data.content || '').replace(/\n/g, '');
    const decodedText = Buffer.from(encodedBase64, 'base64').toString('utf8');

    let parsedContent: T;
    try {
      parsedContent = JSON.parse(decodedText) as T;
    } catch {
      throw new GitHubStorageError(
        `Conteúdo JSON inválido encontrado em ${cleanPath} no repositório GitHub.`,
        { status: 422, code: 'INVALID_REMOTE_JSON' }
      );
    }

    return {
      path: cleanPath,
      sha: String(data.sha || ''),
      size: Number(data.size || Buffer.byteLength(decodedText, 'utf8')),
      content: parsedContent,
      htmlUrl: data.html_url,
    };
  }

  public async putJsonFile(params: {
    path: string;
    content: unknown;
    message: string;
    sha?: string;
    branch?: string;
  }): Promise<GitHubPutResult> {
    const cleanPath = normalizeRepoFilePath(params.path);
    const safeBranch = validateBranchName(params.branch || this.branch);
    const encodedPath = this.encodeRepoPath(cleanPath);

    let serialized: string;
    try {
      serialized = `${JSON.stringify(params.content, null, 2)}\n`;
    } catch {
      throw new GitHubStorageError(`Falha ao serializar JSON para ${cleanPath}.`, {
        status: 400,
        code: 'JSON_SERIALIZE_ERROR',
      });
    }

    const base64Content = Buffer.from(serialized, 'utf8').toString('base64');
    const commitMsg = String(params.message || `Update ${cleanPath}`).slice(0, 240);

    const { data } = await this.requestJson<{
      content?: { path?: string; sha?: string };
      commit?: { sha?: string; html_url?: string };
    }>(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}`, {
      method: 'PUT',
      body: {
        message: commitMsg,
        content: base64Content,
        branch: safeBranch,
        ...(params.sha ? { sha: params.sha } : {}),
      },
      timeoutMs: 25_000,
    });

    return {
      path: data?.content?.path || cleanPath,
      sha: data?.content?.sha || '',
      commitSha: data?.commit?.sha || '',
      commitUrl: data?.commit?.html_url,
      message: commitMsg,
    };
  }

  public async deleteFile(params: {
    path: string;
    message: string;
    sha: string;
    branch?: string;
  }): Promise<{ commitSha: string }> {
    const cleanPath = normalizeRepoFilePath(params.path);
    const safeBranch = validateBranchName(params.branch || this.branch);
    const encodedPath = this.encodeRepoPath(cleanPath);

    const { data } = await this.requestJson<{ commit?: { sha?: string } }>(
      `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}`,
      {
        method: 'DELETE',
        body: {
          message: String(params.message || `Delete ${cleanPath}`).slice(0, 240),
          sha: params.sha,
          branch: safeBranch,
        },
      }
    );

    return { commitSha: data?.commit?.sha || '' };
  }

  public async listDirectory(
    rawPath: string,
    branch = this.branch
  ): Promise<
    Array<{
      name: string;
      path: string;
      sha: string;
      size: number;
      type: 'file' | 'dir';
      htmlUrl?: string;
    }>
  > {
    const cleanPath = normalizeRepoFilePath(rawPath);
    const safeBranch = validateBranchName(branch);
    const encodedPath = this.encodeRepoPath(cleanPath);

    const { status, data } = await this.requestJson<
      Array<{
        name?: string;
        path?: string;
        sha?: string;
        size?: number;
        type?: string;
        html_url?: string;
      }>
    >(
      `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(safeBranch)}`,
      { allowNotFound: true }
    );

    if (status === 404 || !Array.isArray(data)) {
      return [];
    }

    return data.map((entry) => ({
      name: String(entry.name || ''),
      path: String(entry.path || ''),
      sha: String(entry.sha || ''),
      size: Number(entry.size || 0),
      type: entry.type === 'dir' ? 'dir' : 'file',
      htmlUrl: entry.html_url,
    }));
  }

  public async listCommits(options: {
    path?: string;
    branch?: string;
    perPage?: number;
    maxPages?: number;
  } = {}): Promise<GitHubCommitSummary[]> {
    const safeBranch = validateBranchName(options.branch || this.branch);
    const targetLimit = Math.min(200, Math.max(1, options.perPage ?? 20));
    const perPage = Math.min(100, targetLimit);
    const maxPages = Math.min(5, Math.max(1, options.maxPages ?? Math.ceil(targetLimit / perPage)));
    const safeFilterPath = options.path ? normalizeRepoFilePath(options.path) : undefined;

    const all: GitHubCommitSummary[] = [];
    for (let page = 1; page <= maxPages && all.length < targetLimit; page++) {
      const params = new URLSearchParams({
        sha: safeBranch,
        per_page: String(perPage),
        page: String(page),
      });
      if (safeFilterPath) {
        params.set('path', safeFilterPath);
      }

      const { status, data } = await this.requestJson<
        Array<{
          sha?: string;
          html_url?: string;
          commit?: {
            message?: string;
            author?: { name?: string; date?: string };
          };
        }>
      >(
        `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/commits?${params.toString()}`,
        { allowNotFound: true }
      );

      if (status === 404 || !Array.isArray(data) || data.length === 0) {
        break;
      }

      for (const item of data) {
        all.push({
          sha: String(item.sha || ''),
          message: String(item.commit?.message || ''),
          authorName: String(item.commit?.author?.name || 'GitHub'),
          date: String(item.commit?.author?.date || ''),
          htmlUrl: item.html_url,
        });
        if (all.length >= targetLimit) break;
      }

      if (data.length < perPage) {
        break;
      }
    }

    return all;
  }
}
