import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CloudUpload,
  Download,
  GitBranch,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  GitHubHealthInfo,
  GitHubStatusInfo,
  PlatformBackupItem,
  PlatformHistoryData,
} from '../types/mining';
import {
  checkGitHubHealth,
  createPlatformBackup,
  fetchGitHubHistory,
  fetchGitHubStatus,
  initializeGitHubRepository,
  listPlatformBackups,
  restorePlatformBackup,
  RestoredStoreData,
  syncWithGitHubServer,
} from '../services/githubService';
import { buildAuthHeaders } from '../services/authService';

interface GitHubPersistencePanelProps {
  actorName: string;
  isOnline: boolean;
  onApplyRestoredStore: (store: RestoredStoreData) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const GitHubPersistencePanel: React.FC<GitHubPersistencePanelProps> = ({
  actorName,
  isOnline,
  onApplyRestoredStore,
  onNotify,
}) => {
  const [status, setStatus] = useState<GitHubStatusInfo | null>(null);
  const [health, setHealth] = useState<GitHubHealthInfo | null>(null);
  const [backups, setBackups] = useState<PlatformBackupItem[]>([]);
  const [history, setHistory] = useState<PlatformHistoryData | null>(null);
  const [backupLabel, setBackupLabel] = useState('');
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, bkpRes, histRes] = await Promise.all([
        fetchGitHubStatus(),
        listPlatformBackups(),
        fetchGitHubHistory(12),
      ]);
      setStatus(st);
      setBackups(bkpRes.backups || []);
      setHistory(histRes);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Não foi possível carregar dados de persistência.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleHealthCheck = async () => {
    setBusyAction('health');
    try {
      const res = await checkGitHubHealth();
      setHealth(res);
      if (res.ok) {
        onNotify(
          `Conexão verificada com ${res.owner}/${res.repo} (${res.latencyMs}ms).`,
          'success'
        );
      } else {
        onNotify(res.error || 'Repositório GitHub ainda não configurado.', 'info');
      }
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao testar conexão.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInitialize = async () => {
    setBusyAction('init');
    try {
      const res = await initializeGitHubRepository(actorName);
      onNotify(
        res.createdFiles.length > 0
          ? `Estrutura /data inicializada (${res.createdFiles.length} arquivo(s) criados).`
          : 'Estrutura /data já estava inicializada no repositório.',
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao inicializar repositório.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncGitHub = async () => {
    setBusyAction('sync');
    try {
      const res = await syncWithGitHubServer(actorName);
      await onApplyRestoredStore(res.store);
      onNotify(
        res.summary.updatedFiles.length > 0
          ? `GitHub sincronizado (${res.summary.updatedFiles.length} arquivo(s) atualizado(s)).`
          : 'Repositório GitHub já está atualizado com o estado atual.',
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro na sincronização com GitHub.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('backup');
    try {
      const label = backupLabel.trim() || `Snapshot ${new Date().toLocaleDateString('pt-BR')}`;
      const res = await createPlatformBackup(label, actorName);
      setBackupLabel('');
      if (res.githubBackup) {
        onNotify(`Backup "${label}" salvo localmente e no GitHub!`, 'success');
      } else if (res.githubError) {
        onNotify(`Backup salvo localmente. GitHub: ${res.githubError}`, 'info');
      } else {
        onNotify(`Backup local "${label}" criado com sucesso!`, 'success');
      }
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar backup.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = async (backup: PlatformBackupItem) => {
    setBusyAction(`restore-${backup.id}`);
    try {
      const res = await restorePlatformBackup({
        backupId: backup.id,
        source: backup.source,
        actor: actorName,
      });
      await onApplyRestoredStore(res.store);
      setConfirmRestoreId(null);
      onNotify(
        `Versão "${backup.label}" restaurada! Backup de segurança criado (${res.safetyBackupId}).`,
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao restaurar backup.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const configured = Boolean(status?.configured);

  return (
    <div className="space-y-6">
      {/* Status e Conexão GitHub */}
      <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <GitBranch className="w-5 h-5 text-[#F28C28]" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Persistência e Versionamento GitHub
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Armazenamento estruturado em JSON via servidor seguro (<code>/data/records</code>,{' '}
                <code>/data/backups</code> e <code>/data/history</code>).
              </p>
            </div>
          </div>

          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
              configured
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
            }`}
          >
            {configured ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Repositório Conectado
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5" />
                Aguardando Credenciais do Servidor
              </>
            )}
          </span>
        </div>

        {!configured && status && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
            <p className="font-semibold">
              Para ativar a gravação automática em nuvem no repositório GitHub existente, configure em{' '}
              <strong>Settings &gt; Secrets</strong>:
            </p>
            <p className="font-mono text-[11px]">
              Variáveis pendentes: {(status.missingEnvVars || []).join(', ') || 'GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO'}
            </p>
            <p className="text-[11px] opacity-90">
              Enquanto isso, todos os dados e snapshots de backup continuam protegidos no IndexedDB e no armazenamento local do servidor.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
            <span className="text-slate-500 dark:text-[#9FB0C7] block">Repositório</span>
            <span className="font-mono font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block truncate">
              {status?.owner && status?.repo ? `${status.owner}/${status.repo}` : 'Não informado'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
            <span className="text-slate-500 dark:text-[#9FB0C7] block">Branch Principal</span>
            <span className="font-mono font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block">
              {status?.branch || 'main'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
            <span className="text-slate-500 dark:text-[#9FB0C7] block">Último Commit SHA</span>
            <span className="font-mono font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block truncate">
              {status?.lastCommitSha ? status.lastCommitSha.slice(0, 10) : '—'}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
            <span className="text-slate-500 dark:text-[#9FB0C7] block">Última Gravação</span>
            <span className="font-mono font-semibold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block">
              {status?.lastSyncedAt
                ? new Date(status.lastSyncedAt).toLocaleString('pt-BR')
                : 'Aguardando sincronização'}
            </span>
          </div>
        </div>

        {health && (
          <div
            className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              health.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
            }`}
          >
            <span>
              {health.ok
                ? `Saúde OK (${health.latencyMs}ms) · Branch ${health.branch} acessível · Permissão de gravação: ${health.writable ? 'Sim' : 'Somente leitura'} · Estrutura /data: ${health.initialized ? 'Inicializada' : 'Pendente'}`
                : health.error || 'Falha na verificação de saúde GitHub.'}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!isOnline || busyAction !== null}
            onClick={handleHealthCheck}
            className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#F28C28]" />
            {busyAction === 'health' ? 'Verificando...' : 'Testar Conexão GitHub'}
          </button>

          <button
            type="button"
            disabled={!isOnline || !configured || busyAction !== null}
            onClick={handleInitialize}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] hover:border-[#F28C28] disabled:opacity-50 text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CloudUpload className="w-4 h-4 text-[#F28C28]" />
            {busyAction === 'init' ? 'Inicializando...' : 'Inicializar Estrutura /data'}
          </button>

          <button
            type="button"
            disabled={!isOnline || !configured || busyAction !== null}
            onClick={handleSyncGitHub}
            className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] disabled:opacity-50 text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
            {busyAction === 'sync' ? 'Sincronizando...' : 'Sincronizar com GitHub'}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={async () => {
              try {
                const res = await fetch('/api/backups/export', { headers: buildAuthHeaders() });
                if (!res.ok) {
                  throw new Error(`Acesso negado ao exportar backup (HTTP ${res.status})`);
                }
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `lion-mining-backup-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
                onNotify('Backup JSON exportado com segurança.', 'success');
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Erro ao exportar backup JSON.', 'error');
              }
            }}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] hover:border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center gap-1.5 ml-auto cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#F28C28]" />
            Exportar Backup JSON
          </button>
        </div>
      </section>

      {/* Backups e Restauração */}
      <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Archive className="w-5 h-5 text-[#F28C28]" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Backups e Restauração Segura
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Crie snapshots versionados antes de grandes alterações e restaure versões anteriores com backup prévio automático.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleCreateBackup} className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={backupLabel}
            onChange={(e) => setBackupLabel(e.target.value)}
            placeholder="Descrição do backup (ex: Pré-atualização frota EX1200)"
            maxLength={80}
            className="flex-1 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busyAction !== null}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Archive className="w-4 h-4 text-[#F28C28]" />
            {busyAction === 'backup' ? 'Salvando Backup...' : 'Criar Backup Agora'}
          </button>
        </form>

        {loading ? (
          <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">Carregando histórico de backups...</p>
        ) : backups.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
            Nenhum snapshot criado ainda. Clique em &quot;Criar Backup Agora&quot; para gerar o primeiro ponto de restauração.
          </p>
        ) : (
          <div className="space-y-2.5">
            {backups.slice(0, 10).map((bkp) => {
              const isConfirming = confirmRestoreId === bkp.id;
              return (
                <div
                  key={`${bkp.source}-${bkp.id}`}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                        {bkp.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase font-bold ${
                          bkp.source === 'github'
                            ? 'bg-[#101B2D] text-[#F28C28]'
                            : 'bg-slate-200 dark:bg-[#202A36] text-slate-700 dark:text-[#9FB0C7]'
                        }`}
                      >
                        {bkp.source === 'github' ? 'GitHub' : 'Local'}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7]">
                      {new Date(bkp.createdAt).toLocaleString('pt-BR')} · {bkp.createdBy} ·{' '}
                      {bkp.counts.equipment} equip. / {bkp.counts.contents} cont. / {bkp.counts.apps} apps
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleRestore(bkp)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                        >
                          {busyAction === `restore-${bkp.id}` ? 'Restaurando...' : 'Confirmar Restauração'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreId(null)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreId(bkp.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] hover:border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#F28C28]" />
                        Restaurar Versão
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Histórico de Commits / Alterações */}
      {history && (history.commits.length > 0 || history.changes.length > 0) && (
        <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-[#F28C28]" />
            <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
              Histórico de Versionamento e Commits
            </h2>
          </div>

          {history.commits.length > 0 && (
            <div className="space-y-2">
              {history.commits.slice(0, 6).map((c) => (
                <div
                  key={c.sha}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                      {c.message}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7]">
                      {c.authorName} · {c.date ? new Date(c.date).toLocaleString('pt-BR') : '—'}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#101B2D] text-[#F28C28]">
                    {c.sha.slice(0, 8)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
