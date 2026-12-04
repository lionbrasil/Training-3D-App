import React, { useEffect, useState } from 'react';
import { Cloud, Download, FileText, LogOut, RefreshCw, Search, Upload, X } from 'lucide-react';
import { User } from 'firebase/auth';
import {
  backupLibraryToDrive,
  downloadDriveFileAsDataUrl,
  DriveFileItem,
  hasDriveAccessToken,
  initGoogleDriveAuth,
  listDriveFiles,
  signInGoogleDrive,
  signOutGoogleDrive,
} from '../services/driveService';
import { EquipmentModel, TechnicalCategory, TrainingContent } from '../types/mining';

interface DriveIntegrationModalProps {
  contents: TrainingContent[];
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  onImportAttachmentAsContent: (file: DriveFileItem, dataUrl: string) => void;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const DriveIntegrationModal: React.FC<DriveIntegrationModalProps> = ({
  contents,
  equipmentList,
  categories,
  onImportAttachmentAsContent,
  onClose,
  onNotify,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [hasToken, setHasToken] = useState(hasDriveAccessToken());
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmBackupOpen, setConfirmBackupOpen] = useState(false);

  useEffect(() => {
    const unsub = initGoogleDriveAuth((u, tokenReady) => {
      setUser(u);
      setHasToken(tokenReady);
    });
    return () => unsub();
  }, []);

  const loadFiles = async (q = '') => {
    setLoading(true);
    try {
      const list = await listDriveFiles(q);
      setFiles(list);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Erro ao listar arquivos do Google Drive.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      const res = await signInGoogleDrive();
      setUser(res.user);
      setHasToken(true);
      onNotify(`Conectado ao Google Drive como ${res.user.email || res.user.displayName}`, 'success');
      await loadFiles();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Não foi possível autenticar com o Google.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleImportFile = async (file: DriveFileItem) => {
    setLoading(true);
    try {
      const dataUrl = await downloadDriveFileAsDataUrl(file);
      onImportAttachmentAsContent(file, dataUrl);
      onNotify(`Arquivo "${file.name}" importado do Google Drive para uso offline.`, 'success');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Erro ao importar arquivo do Google Drive.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmBackup = async () => {
    setConfirmBackupOpen(false);
    setLoading(true);
    try {
      const fileName = `lion-mining-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const created = await backupLibraryToDrive(fileName, {
        exportedAt: new Date().toISOString(),
        platform: 'LION MINING TRAINING',
        contents,
        equipment: equipmentList,
        categories,
      });
      onNotify(`Backup salvo no Google Drive: ${created.name}`, 'success');
      await loadFiles(searchQuery);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Erro ao salvar backup no Google Drive.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] flex flex-col">
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-6 py-4 flex items-center justify-between border-b border-transparent dark:border-[#2A394E]">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-5 h-5 text-[#F28C28]" />
            <div>
              <h2 className="font-display text-base font-bold">Integração Google Drive</h2>
              <p className="text-[11px] text-slate-300 dark:text-[#9FB0C7]">
                Importe manuais técnicos ou faça backup da biblioteca na sua nuvem Google.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {!hasToken ? (
            <div className="p-6 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-center space-y-4">
              <p className="text-sm text-[#101B2D] dark:text-[#E9EDF2] font-medium">
                Conecte sua conta Google para visualizar arquivos do Google Drive ou enviar backups da biblioteca técnica.
              </p>

              {/* Official Google Sign-In styling */}
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-3 px-5 py-2.5 rounded-lg bg-white border border-slate-300 shadow-sm hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer mx-auto"
              >
                <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : (
            <>
              {/* Account Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <div className="text-xs">
                  <span className="text-slate-500 dark:text-[#9FB0C7] block">Conta Conectada</span>
                  <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                    {user?.displayName || user?.email || 'Usuário Google'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmBackupOpen(true)}
                    disabled={loading}
                    className="px-3.5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Enviar Backup ao Drive
                  </button>
                  <button
                    type="button"
                    onClick={() => signOutGoogleDrive()}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-medium text-slate-700 dark:text-[#E9EDF2] hover:bg-slate-100 dark:hover:bg-[#233246] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sair
                  </button>
                </div>
              </div>

              {/* Explicit Confirmation Dialog for Drive Write */}
              {confirmBackupOpen && (
                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 space-y-3">
                  <p className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                    Confirmar envio de backup para o Google Drive?
                  </p>
                  <p className="text-xs text-amber-900 dark:text-amber-300">
                    Será criado um novo arquivo JSON contendo {contents.length} treinamentos, {equipmentList.length} equipamentos e {categories.length} categorias na sua conta Google Drive.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmBackup}
                      className="px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] text-xs font-bold cursor-pointer"
                    >
                      Confirmar Envio
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBackupOpen(false)}
                      className="px-4 py-2 rounded-lg bg-white dark:bg-[#1B2738] border border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] text-xs font-medium cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {/* Search Drive Files */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 dark:text-[#7C90AB] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar manuais ou arquivos no Google Drive..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadFiles(searchQuery)}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1.5 border border-transparent dark:border-[#2A394E] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Buscar
                </button>
              </div>

              {/* Files List */}
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {files.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7] text-center py-6">
                    {loading ? 'Carregando arquivos...' : 'Clique em Buscar para listar seus arquivos do Google Drive.'}
                  </p>
                ) : (
                  files.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] dark:bg-[#1B2738] hover:border-[#F28C28]/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-[#F28C28] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate">{file.name}</p>
                          <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] truncate">{file.mimeType}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleImportFile(file)}
                        className="px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#202A36] dark:hover:bg-[#2A394E] border border-transparent dark:border-[#2A394E] shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                        Importar
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
