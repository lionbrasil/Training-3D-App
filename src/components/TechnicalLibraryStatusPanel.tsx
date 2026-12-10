import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  FileText,
  GitBranch,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import {
  LibraryCounts,
  LibraryDataOrigin,
  LibraryGitHubState,
  LibraryLifecycleStatus,
} from '../types/mining';

export const LIBRARY_STATUS_LABELS: Record<LibraryLifecycleStatus, string> = {
  initializing: 'Inicializando biblioteca',
  connecting_github: 'Conectando ao GitHub',
  syncing: 'Sincronizando dados',
  loaded: 'Biblioteca carregada',
  offline_cache: 'Biblioteca disponível offline',
  connection_error: 'Erro de conexão',
  auth_error: 'Erro de autenticação',
  read_error: 'Erro de leitura',
  sync_failed: 'Falha de sincronização',
};

interface TechnicalLibraryStatusPanelProps {
  status: LibraryLifecycleStatus;
  origin: LibraryDataOrigin;
  isOnline: boolean;
  isSyncing: boolean;
  isRefreshing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  counts: LibraryCounts;
  github: LibraryGitHubState | null;
  onlyDocumentsActive: boolean;
  onRefreshLibrary: () => void;
  onSyncNow: () => void;
  onRetry: () => void;
  onConsultEquipment: () => void;
  onConsultDocuments: () => void;
}

export const TechnicalLibraryStatusPanel: React.FC<TechnicalLibraryStatusPanelProps> = ({
  status,
  origin,
  isOnline,
  isSyncing,
  isRefreshing,
  pendingCount,
  lastSyncedAt,
  errorMessage,
  counts,
  github,
  onlyDocumentsActive,
  onRefreshLibrary,
  onSyncNow,
  onRetry,
  onConsultEquipment,
  onConsultDocuments,
}) => {
  const isErrorState =
    status === 'connection_error' ||
    status === 'auth_error' ||
    status === 'read_error' ||
    status === 'sync_failed';

  const isBusy =
    status === 'initializing' ||
    status === 'connecting_github' ||
    status === 'syncing' ||
    isSyncing ||
    isRefreshing;

  const formattedLastUpdate = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Aguardando sincronização';

  const connectionLabel = !isOnline
    ? 'Offline (modo local)'
    : github?.configured
    ? github.status === 'connected'
      ? `Online · GitHub (${github.owner && github.repo ? `${github.owner}/${github.repo}` : 'conectado'})`
      : github.status === 'auth_error'
      ? 'Online · Falha de autenticação GitHub'
      : github.status === 'read_error'
      ? 'Online · Erro de leitura no GitHub'
      : 'Online · GitHub indisponível'
    : 'Online · Servidor local';

  const statusToneClass = isErrorState
    ? 'text-red-700 dark:text-red-300'
    : status === 'offline_cache'
    ? 'text-amber-700 dark:text-amber-300'
    : status === 'loaded'
    ? 'text-emerald-700 dark:text-emerald-300'
    : 'text-[#F28C28]';

  return (
    <section
      aria-label="Resumo e sincronização da Biblioteca Técnica"
      className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] overflow-hidden"
    >
      {/* Top 4 Numeric Inventory Counters (tabular-nums) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-[#202A36] border-b border-slate-200 dark:border-[#202A36]">
        <div className="p-3.5 sm:p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9FB0C7] block">
            Total de equipamentos
          </span>
          <span className="font-mono tabular-nums text-2xl font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-1 block">
            {counts.equipment}
          </span>
        </div>

        <div className="p-3.5 sm:p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9FB0C7] block">
            Total de componentes
          </span>
          <span className="font-mono tabular-nums text-2xl font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-1 block">
            {counts.components}
          </span>
        </div>

        <div className="p-3.5 sm:p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9FB0C7] block">
            Total de treinamentos
          </span>
          <span className="font-mono tabular-nums text-2xl font-bold text-[#101B2D] dark:text-[#E9EDF2] mt-1 block">
            {counts.trainings}
          </span>
        </div>

        <div className="p-3.5 sm:p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9FB0C7] block">
            Total de documentos
          </span>
          <span className="font-mono tabular-nums text-2xl font-bold text-[#F28C28] mt-1 block">
            {counts.documents}
          </span>
        </div>
      </div>

      {/* Operational Metadata Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-slate-50/70 dark:bg-[#101928] border-b border-slate-200 dark:border-[#202A36] text-xs">
        <div className="min-w-0">
          <span className="text-[11px] text-slate-500 dark:text-[#7C90AB] block">
            Status da conexão
          </span>
          <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 inline-flex items-center gap-1.5 max-w-full truncate">
            {isOnline ? (
              <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="truncate">{connectionLabel}</span>
          </span>
        </div>

        <div className="min-w-0">
          <span className="text-[11px] text-slate-500 dark:text-[#7C90AB] block">
            Status da sincronização
          </span>
          <span className={`font-semibold mt-0.5 inline-flex items-center gap-1.5 ${statusToneClass}`}>
            {isErrorState ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : status === 'loaded' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
            )}
            <span>
              {LIBRARY_STATUS_LABELS[status]}
              {pendingCount > 0 ? ` (${pendingCount} pendente${pendingCount === 1 ? '' : 's'})` : ''}
            </span>
          </span>
        </div>

        <div className="min-w-0">
          <span className="text-[11px] text-slate-500 dark:text-[#7C90AB] block">
            Última atualização
          </span>
          <span className="font-mono tabular-nums font-semibold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block truncate">
            {formattedLastUpdate}
          </span>
        </div>

        <div className="min-w-0">
          <span className="text-[11px] text-slate-500 dark:text-[#7C90AB] block">
            Origem dos dados
          </span>
          <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 inline-flex items-center gap-1.5 truncate">
            <GitBranch className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
            <span className="truncate">{origin}</span>
            {github?.commitSha && (
              <span className="font-mono text-[10px] text-slate-500 dark:text-[#9FB0C7]">
                #{github.commitSha.slice(0, 7)}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Explicit Error Banner (with Retry button) */}
      {(isErrorState || errorMessage) && (
        <div
          role="alert"
          className="px-4 py-3 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900/60 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800 dark:text-red-200"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold">{LIBRARY_STATUS_LABELS[status]}</p>
              <p className="opacity-90 break-words">
                {errorMessage ||
                  'Não foi possível concluir a comunicação com o repositório central. Exibindo dados em cache local.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            disabled={isBusy}
            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Tentar novamente
          </button>
        </div>
      )}

      {/* Action Toolbar */}
      <div className="p-3.5 sm:p-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onRefreshLibrary}
          disabled={!isOnline || isBusy}
          className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#F28C28] ${isRefreshing ? 'animate-spin' : ''}`} />
          Atualizar biblioteca
        </button>

        <button
          type="button"
          onClick={onSyncNow}
          disabled={!isOnline || isBusy}
          className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] disabled:opacity-50 text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Cloud className={`w-3.5 h-3.5 ${isSyncing ? 'animate-pulse' : ''}`} />
          Sincronizar agora
        </button>

        <button
          type="button"
          onClick={onConsultEquipment}
          className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] hover:border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Truck className="w-3.5 h-3.5 text-[#F28C28]" />
          Consultar equipamentos
        </button>

        <button
          type="button"
          onClick={onConsultDocuments}
          className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
            onlyDocumentsActive
              ? 'bg-[#101B2D] text-white border-[#F28C28]'
              : 'border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] hover:border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2]'
          }`}
        >
          <FileText className="w-3.5 h-3.5 text-[#F28C28]" />
          Consultar documentos
        </button>

        {isErrorState && (
          <button
            type="button"
            onClick={onRetry}
            disabled={isBusy}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-700 dark:text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ml-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Tentar novamente
          </button>
        )}
      </div>
    </section>
  );
};
