import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Laptop,
  Lock,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Truck,
  Unlock,
  Upload,
  Users,
} from 'lucide-react';
import {
  AppCustomization,
  AuditLogEntry,
  DeviceDisplayMode,
  EquipmentModel,
  InstructorPermissions,
  ManagedUserRecord,
  ScopedAppPackage,
  ScopedAppType,
  SyncQueueItem,
  TechnicalCategory,
  ThemePreference,
  TrainingContent,
  UserRole,
  UserSession,
} from '../types/mining';
import { getRolePermissions, sanitizeTextInput, validateUploadedFile } from '../utils/security';
import {
  createManagedUser,
  deleteManagedUser,
  fetchManagedUsers,
  updateManagedUser,
} from '../services/authService';
import { GitHubPersistencePanel } from './GitHubPersistencePanel';
import { RestoredStoreData } from '../services/githubService';

type AdminSubTab = 'geral' | 'usuarios' | 'personalizar' | 'equipamentos' | 'conteudos' | 'auditoria';

interface SystemAdminPanelProps {
  session: UserSession;
  onLogout: () => Promise<void>;
  themePreference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  onChangeTheme: (theme: ThemePreference) => void;
  deviceMode: DeviceDisplayMode;
  onChangeDeviceMode: (mode: DeviceDisplayMode) => void;
  appConfig: AppCustomization;
  onSaveAppConfig: (next: AppCustomization) => void;
  onResetAppConfig: () => void;
  isOnline: boolean;
  syncQueue: SyncQueueItem[];
  lastSyncedAt: string | null;
  isSyncing: boolean;
  onTriggerSync: () => void;
  auditLogs: AuditLogEntry[];
  equipmentList: EquipmentModel[];
  onAddEquipment: () => void;
  onEditEquipment: (eq: EquipmentModel) => void;
  onQuickUpdateEquipmentImage: (eq: EquipmentModel, dataUrl: string) => void;
  onToggleHideEquipment: (eq: EquipmentModel) => void;
  onDeleteEquipment: (eq: EquipmentModel) => void;
  contents: TrainingContent[];
  onAddContent: () => void;
  onEditContent: (content: TrainingContent) => void;
  onQuickUpdateContentImages: (
    content: TrainingContent,
    updates: { coverImage?: string; relatedImage?: string }
  ) => void;
  onToggleContentAccess: (content: TrainingContent) => void;
  onToggleHideContent: (content: TrainingContent) => void;
  onDeleteContent: (content: TrainingContent) => void;
  categories: TechnicalCategory[];
  onAddCategory: (cat: TechnicalCategory) => void;
  onUpdateCategory: (cat: TechnicalCategory) => void;
  onDeleteCategory: (cat: TechnicalCategory) => void;
  scopedApps: ScopedAppPackage[];
  onOpenAppGenerator: (scopeType?: ScopedAppType, targetId?: string) => void;
  onDeleteScopedApp: (appId: string) => void;
  onOpenAiImageStudio: (initialImage?: string, onSelectGenerated?: (dataUrl: string) => void) => void;
  onOpenDriveModal: () => void;
  onApplyRestoredStore: (store: RestoredStoreData) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const ACCENT_PRESETS = [
  { hex: '#F28C28', label: 'Laranja Industrial' },
  { hex: '#EAB308', label: 'Âmbar Mineração' },
  { hex: '#10B981', label: 'Verde Operação' },
  { hex: '#0EA5E9', label: 'Azul Técnico' },
  { hex: '#EF4444', label: 'Vermelho Segurança' },
];

export const SystemAdminPanel: React.FC<SystemAdminPanelProps> = ({
  session,
  onLogout,
  themePreference,
  resolvedTheme,
  onChangeTheme,
  deviceMode,
  onChangeDeviceMode,
  appConfig,
  onSaveAppConfig,
  onResetAppConfig,
  isOnline,
  syncQueue,
  lastSyncedAt,
  isSyncing,
  onTriggerSync,
  auditLogs,
  equipmentList,
  onAddEquipment,
  onEditEquipment,
  onQuickUpdateEquipmentImage,
  onToggleHideEquipment,
  onDeleteEquipment,
  contents,
  onAddContent,
  onEditContent,
  onQuickUpdateContentImages,
  onToggleContentAccess,
  onToggleHideContent,
  onDeleteContent,
  categories,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  scopedApps,
  onOpenAppGenerator,
  onDeleteScopedApp,
  onOpenAiImageStudio,
  onOpenDriveModal,
  onApplyRestoredStore,
  onNotify,
}) => {
  const perms = getRolePermissions(session.role, session.instructorPermissions);
  const [subTab, setSubTab] = useState<AdminSubTab>('geral');

  // Admin-only Users & Permissions State
  const [managedUsers, setManagedUsers] = useState<ManagedUserRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'instructor' | 'user'>('user');
  const [creatingUser, setCreatingUser] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const loadUsersList = async () => {
    if (!perms.canManageUsers) return;
    setLoadingUsers(true);
    try {
      const list = await fetchManagedUsers();
      setManagedUsers(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao carregar usuários.', 'error');
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (subTab === 'usuarios' && perms.canManageUsers) {
      loadUsersList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, perms.canManageUsers]);

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canManageUsers) return;
    setCreatingUser(true);
    try {
      const created = await createManagedUser({
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        role: newUserRole,
      });
      setManagedUsers((prev) => [created, ...prev]);
      setNewUserName('');
      setNewUserEmail('');
      onNotify(`Usuário "${created.name}" (${created.role.toUpperCase()}) pré-autorizado!`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao cadastrar usuário.', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  const handlePatchUser = async (
    userId: string,
    patch: Parameters<typeof updateManagedUser>[1],
    successMsg?: string
  ) => {
    try {
      const updated = await updateManagedUser(userId, patch);
      setManagedUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      if (successMsg) onNotify(successMsg, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar permissões.', 'error');
    }
  };

  const handleDeleteUserRecord = async (user: ManagedUserRecord) => {
    try {
      await deleteManagedUser(user.id);
      setManagedUsers((prev) => prev.filter((u) => u.id !== user.id));
      onNotify(`Usuário "${user.name}" removido.`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao excluir usuário.', 'error');
    }
  };

  // App Customization draft
  const [draftConfig, setDraftConfig] = useState<AppCustomization>(appConfig);
  useEffect(() => {
    setDraftConfig(appConfig);
  }, [appConfig]);

  // Search & Confirm states
  const [eqSearch, setEqSearch] = useState('');
  const [confirmDeleteEqId, setConfirmDeleteEqId] = useState<string | null>(null);

  const [contentSearch, setContentSearch] = useState('');
  const [confirmDeleteContentId, setConfirmDeleteContentId] = useState<string | null>(null);
  const [hideContentSection, setHideContentSection] = useState(false);

  // Category management
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [editingCatDesc, setEditingCatDesc] = useState('');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  const filteredEquipment = useMemo(() => {
    const q = eqSearch.trim().toLowerCase();
    if (!q) return equipmentList;
    return equipmentList.filter((eq) =>
      `${eq.manufacturer} ${eq.model} ${eq.category}`.toLowerCase().includes(q)
    );
  }, [equipmentList, eqSearch]);

  const filteredContents = useMemo(() => {
    const q = contentSearch.trim().toLowerCase();
    if (!q) return contents;
    return contents.filter((c) =>
      `${c.title} ${c.manufacturer} ${c.equipmentModel} ${c.categoryName}`.toLowerCase().includes(q)
    );
  }, [contents, contentSearch]);

  const hiddenEqCount = useMemo(() => equipmentList.filter((e) => e.hidden).length, [equipmentList]);
  const hiddenContentCount = useMemo(() => contents.filter((c) => c.hidden).length, [contents]);

  const readValidatedImage = (file: File, onLoaded: (dataUrl: string) => void) => {
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify(check.error || 'Formato de imagem inválido.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onLoaded(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeTextInput(newCatName, 60);
    if (!cleanName) return;
    onAddCategory({
      id: `cat-${Date.now()}`,
      name: cleanName,
      description: sanitizeTextInput(newCatDesc, 160) || 'Categoria técnica personalizada',
      iconKey: 'wrench',
      order: categories.length + 1,
    });
    setNewCatName('');
    setNewCatDesc('');
  };

  const handleSaveCustomConfig = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveAppConfig({
      ...draftConfig,
      appName: sanitizeTextInput(draftConfig.appName, 60) || 'LION MINING TRAINING',
      tagline: sanitizeTextInput(draftConfig.tagline, 100) || 'CONNECTING KNOWLEDGE, MACHINES AND PEOPLE',
      heroTitle:
        sanitizeTextInput(draftConfig.heroTitle, 140) ||
        'Treinamento Técnico para Equipamentos Pesados de Mineração',
      heroSubtitle: sanitizeTextInput(draftConfig.heroSubtitle, 320),
    });
  };

  const themeOptions: Array<{
    id: ThemePreference;
    title: string;
    desc: string;
    icon: typeof Sun;
    swatches: string[];
  }> = [
    {
      id: 'light',
      title: 'Modo Claro (Diurno)',
      desc: 'Alto contraste sob luz solar direta em pátios e frentes de lavra.',
      icon: Sun,
      swatches: ['#E9EDF2', '#FFFFFF', '#101B2D', '#F28C28'],
    },
    {
      id: 'dark',
      title: 'Modo Escuro (Noturno)',
      desc: 'Grafite e azul-marinho profundos sem ofuscamento em cabines e túneis.',
      icon: Moon,
      swatches: ['#0B1320', '#131E2E', '#202A36', '#F28C28'],
    },
    {
      id: 'system',
      title: 'Automático (Sistema)',
      desc: 'Acompanha automaticamente o tema configurado no aparelho.',
      icon: Laptop,
      swatches: ['#E9EDF2', '#131E2E', '#202A36', '#F28C28'],
    },
  ];

  const deviceOptions: Array<{
    id: DeviceDisplayMode;
    title: string;
    desc: string;
    icon: typeof Smartphone;
  }> = [
    {
      id: 'mobile',
      title: 'Celular (Toque / Uma Mão)',
      desc: 'Menu inferior fixo, cartões em coluna única e botões ampliados para uso em campo.',
      icon: Smartphone,
    },
    {
      id: 'desktop',
      title: 'Computador (Tela Ampla)',
      desc: 'Navegação superior completa, grade multi-colunas e tabelas administrativas amplas.',
      icon: Laptop,
    },
    {
      id: 'auto',
      title: 'Automático (Celular + PC)',
      desc: 'Adapta automaticamente entre celular, tablet e computador conforme a tela.',
      icon: RefreshCw,
    },
  ];

  const renderAdminLockBanner = (featureLabel: string) => (
    <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-6 text-center space-y-3">
      <Lock className="w-8 h-8 text-[#F28C28] mx-auto" />
      <h3 className="font-display text-base font-bold text-[#101B2D] dark:text-[#E9EDF2]">
        Acesso Exclusivo do Administrador
      </h3>
      <p className="text-xs text-slate-600 dark:text-[#9FB0C7] max-w-md mx-auto">
        {featureLabel} exige login autenticado com perfil <strong>Administrador</strong> no servidor. Instrutores não podem elevar o próprio nível de acesso.
      </p>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Touch-friendly Sub-Navigation */}
      <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: 'geral', label: 'Geral e Tela', icon: Smartphone },
            ...(perms.canManageUsers
              ? [{ id: 'usuarios', label: 'Usuários e Permissões', icon: Users }]
              : []),
            { id: 'personalizar', label: 'Personalizar App', icon: Palette },
            { id: 'equipamentos', label: `Equipamentos (${equipmentList.length})`, icon: Truck },
            { id: 'conteudos', label: `Conteúdos e Imagens (${contents.length})`, icon: Layers },
            { id: 'auditoria', label: 'Auditoria e GitHub', icon: Shield },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as AdminSubTab)}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D]'
                    : 'text-slate-600 dark:text-[#9FB0C7] hover:bg-slate-100 dark:hover:bg-[#1B2738]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#F28C28] dark:text-[#101B2D]' : 'text-[#F28C28]'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: GERAL (Dispositivo, Tema, RBAC, Sync) */}
      {subTab === 'geral' && (
        <div className="space-y-6">
          {/* Device Mode Selector: Celular vs Computador */}
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-[#F28C28]" />
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Modo de Uso: Celular e Computador
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Habilite o layout otimizado para celular em campo ou tela ampla para computador.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-slate-600 dark:text-[#9FB0C7]">
                Modo:{' '}
                <strong className="text-[#101B2D] dark:text-[#E9EDF2]">
                  {deviceMode === 'mobile' ? 'Celular' : deviceMode === 'desktop' ? 'Computador' : 'Automático'}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3" role="radiogroup" aria-label="Modo de exibição">
              {deviceOptions.map((opt) => {
                const Icon = opt.icon;
                const active = deviceMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeDeviceMode(opt.id)}
                    className={`min-h-[44px] p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                      active
                        ? 'bg-[#101B2D] dark:bg-[#1B2738] text-white border-[#F28C28]'
                        : 'bg-slate-50 dark:bg-[#182436] text-[#101B2D] dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-display font-bold text-sm">
                        <Icon className={`w-4 h-4 ${active ? 'text-[#F28C28]' : 'text-slate-500 dark:text-[#9FB0C7]'}`} />
                        {opt.title}
                      </span>
                      {active && <CheckCircle2 className="w-4 h-4 text-[#F28C28] shrink-0" />}
                    </div>
                    <p className={`text-xs leading-relaxed ${active ? 'text-slate-300' : 'text-slate-600 dark:text-[#9FB0C7]'}`}>
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Theme & Low-Light Comfort Selector */}
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {resolvedTheme === 'dark' ? (
                  <Moon className="w-5 h-5 text-[#F28C28]" />
                ) : (
                  <Sun className="w-5 h-5 text-[#F28C28]" />
                )}
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Aparência e Conforto Visual (Tema Industrial)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Adapte a interface para campo claro ou ambientes de mineração com baixa luminosidade.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-slate-600 dark:text-[#9FB0C7]">
                Ativo: <strong className="text-[#101B2D] dark:text-[#E9EDF2]">{resolvedTheme === 'dark' ? 'Escuro' : 'Claro'}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3" role="radiogroup" aria-label="Seletor de tema">
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = themePreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeTheme(opt.id)}
                    className={`min-h-[44px] p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                      active
                        ? 'bg-[#101B2D] dark:bg-[#1B2738] text-white border-[#F28C28]'
                        : 'bg-slate-50 dark:bg-[#182436] text-[#101B2D] dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 font-display font-bold text-sm">
                          <Icon className={`w-4 h-4 ${active ? 'text-[#F28C28]' : 'text-slate-500 dark:text-[#9FB0C7]'}`} />
                          {opt.title}
                        </span>
                        {active && <CheckCircle2 className="w-4 h-4 text-[#F28C28] shrink-0" />}
                      </div>
                      <p className={`text-xs mt-1.5 leading-relaxed ${active ? 'text-slate-300' : 'text-slate-600 dark:text-[#9FB0C7]'}`}>
                        {opt.desc}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
                      {opt.swatches.map((hex, idx) => (
                        <span
                          key={`${opt.id}-${idx}`}
                          className="w-5 h-2.5 rounded-sm border border-black/15 dark:border-white/15"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Authenticated Session & Integrations */}
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-[#F28C28]" />
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Sessão Autenticada e Controle de Acesso (RBAC)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Os perfis são validados exclusivamente no servidor. Apenas Administradores alteram permissões.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenDriveModal}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-semibold inline-flex items-center gap-2 border border-transparent dark:border-[#2A394E] cursor-pointer"
                >
                  <Cloud className="w-4 h-4 text-[#F28C28]" />
                  Conectar Google Drive
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-bold cursor-pointer"
                >
                  Encerrar Sessão
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Operador Conectado</span>
                <span className="font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2] block mt-0.5 truncate">
                  {session.name}
                </span>
                <span className="font-mono text-[11px] text-slate-500 truncate block">
                  {session.email || 'Sessão autenticada'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Perfil Ativo (Servidor)</span>
                <span className="font-mono font-bold text-sm text-[#F28C28] block mt-0.5 uppercase">
                  {session.role === 'admin'
                    ? 'ADMINISTRADOR'
                    : session.role === 'instructor'
                    ? 'INSTRUTOR'
                    : 'USUÁRIO'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Escopo de Equipamentos</span>
                <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] block mt-0.5">
                  {session.role === 'admin' || session.instructorPermissions?.allEquipmentAccess
                    ? 'Acesso a toda a frota autorizada'
                    : `${session.instructorPermissions?.allowedEquipmentIds?.length || 0} equipamento(s) específico(s)`}
                </span>
              </div>
            </div>

            {perms.canManageUsers && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setSubTab('usuarios')}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  Gerenciar Usuários, Instrutores e Permissões
                </button>
              </div>
            )}
          </section>

          {/* Sync Queue & Offline Engine */}
          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Database className="w-5 h-5 text-[#F28C28]" />
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Sincronização Online / Offline
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Banco local IndexedDB com sincronização automática ao reconectar.
                  </p>
                </div>
              </div>

              {perms.canControlSync && (
                <button
                  type="button"
                  disabled={!isOnline || isSyncing}
                  onClick={onTriggerSync}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] disabled:opacity-50 text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? 'Sincronizando...' : 'Sincronizar Agora'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Status da Rede</span>
                <span className={`font-bold mt-0.5 block ${isOnline ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {isOnline ? 'Online — Conectado' : 'Offline — Operação Local'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Alterações na Fila</span>
                <span className="font-mono font-bold text-base text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block">
                  {syncQueue.length} pendente{syncQueue.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
                <span className="text-slate-500 dark:text-[#9FB0C7] block">Última Sincronização</span>
                <span className="font-mono font-semibold text-[#101B2D] dark:text-[#E9EDF2] mt-0.5 block">
                  {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('pt-BR') : 'Aguardando 1ª sincronização'}
                </span>
              </div>
            </div>
          </section>

          {/* Admin-only Scoped Mobile App Generator */}
          {perms.canGenerateScopedApp && (
            <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-5 h-5 text-[#F28C28]" />
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                      Gerador de Apps Mobile com Instalador (ADMIN)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                      Crie e compartilhe aplicativos instaláveis no celular por Equipamento ou por Categoria Técnica.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAppGenerator('equipment')}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Truck className="w-4 h-4" />
                    Gerar App por Equipamento
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAppGenerator('category')}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-bold inline-flex items-center gap-1.5 border border-transparent dark:border-[#2A394E] cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-[#F28C28]" />
                    Gerar App por Categoria
                  </button>
                </div>
              </div>

              {scopedApps.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {scopedApps.map((pkg) => (
                    <div
                      key={pkg.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
                          {pkg.scopeType === 'equipment' ? 'Equipamento' : 'Categoria Técnica'} · {pkg.shortName}
                        </span>
                        <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                          {pkg.appName}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenAppGenerator(pkg.scopeType, pkg.targetId)}
                          className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5 text-[#F28C28]" />
                          Compartilhar
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteScopedApp(pkg.id)}
                          aria-label="Excluir app"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB: GESTÃO DE USUÁRIOS E PERMISSÕES (ADMIN ONLY) */}
      {subTab === 'usuarios' &&
        (perms.canManageUsers ? (
          <div className="space-y-6">
            <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Gestão de Alunos, Permissões e Administradores (Sem Senha)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Cadastre e-mails Google de Alunos (acesso apenas aos Apps liberados por equipamento) ou Administradores. Não requer senha inicial.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadUsersList}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
                  Atualizar Lista
                </button>
              </div>

              <form onSubmit={handleCreateUserSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="Nome completo"
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                />
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="E-mail Google"
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                />
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'instructor' | 'user')}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs font-semibold"
                >
                  <option value="user">Aluno / Visitante (Somente Apps)</option>
                  <option value="admin">Administrador (Plataforma Central)</option>
                </select>
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="min-h-[42px] px-4 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {creatingUser ? 'Salvando...' : 'Adicionar Acesso'}
                </button>
              </form>

              <div className="space-y-3 pt-2">
                {managedUsers.map((u) => {
                  const isEditing = editingUserId === u.id;
                  const iPerms: InstructorPermissions = u.instructorPermissions || {
                    canViewCentralLibrary: true,
                    canManageEquipment: true,
                    canManageTrainings: true,
                    canGenerateApps: true,
                    allEquipmentAccess: true,
                    allowedEquipmentIds: [],
                  };
                  return (
                    <div
                      key={u.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                            {u.name}{' '}
                            <span className="font-mono text-[11px] text-[#F28C28] uppercase">
                              · {u.role}
                            </span>
                            {!u.active && (
                              <span className="ml-2 text-[11px] text-red-500 font-semibold">
                                (Inativo)
                              </span>
                            )}
                          </p>
                          <p className="text-xs font-mono text-slate-500 dark:text-[#9FB0C7] truncate">
                            {u.email}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={u.role}
                            disabled={u.id === session.id}
                            onChange={(e) =>
                              handlePatchUser(
                                u.id,
                                { role: e.target.value as 'admin' | 'instructor' | 'user' },
                                `Perfil de ${u.name} atualizado!`
                              )
                            }
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold"
                          >
                            <option value="admin">Administrador (Plataforma Central)</option>
                            {u.role === 'instructor' && (
                              <option value="instructor">Instrutor Legado (Somente Apps)</option>
                            )}
                            <option value="user">Aluno / Visitante (Somente Apps)</option>
                          </select>

                          <button
                            type="button"
                            disabled={u.id === session.id}
                            onClick={() =>
                              handlePatchUser(
                                u.id,
                                { active: !u.active },
                                u.active ? 'Usuário desativado.' : 'Usuário reativado.'
                              )
                            }
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold cursor-pointer disabled:opacity-40"
                          >
                            {u.active ? 'Desativar' : 'Ativar'}
                          </button>

                          <button
                            type="button"
                            onClick={() => setEditingUserId(isEditing ? null : u.id)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#101B2D] text-white text-xs font-semibold cursor-pointer"
                          >
                            {isEditing ? 'Fechar Permissões' : 'Permissões'}
                          </button>

                          {u.id !== session.id && (
                            <button
                              type="button"
                              onClick={() => handleDeleteUserRecord(u)}
                              className="min-h-[36px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-300 text-xs font-semibold cursor-pointer"
                            >
                              Excluir
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && u.role === 'instructor' && (
                        <div className="pt-3 border-t border-slate-200 dark:border-[#2A394E] space-y-3 text-xs">
                          <span className="font-bold block text-[#101B2D] dark:text-[#E9EDF2]">
                            Permissões Específicas do Instrutor:
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {(
                              [
                                ['canViewCentralLibrary', 'Visualizar Biblioteca Central'],
                                ['canManageEquipment', 'Editar Equipamentos Autorizados'],
                                ['canManageTrainings', 'Cadastrar / Editar Treinamentos'],
                                ['canGenerateApps', 'Gerar Aplicativos Individuais'],
                                ['allEquipmentAccess', 'Acesso a Todos Equipamentos'],
                              ] as Array<[keyof InstructorPermissions, string]>
                            ).map(([permKey, label]) => (
                              <label key={permKey} className="inline-flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(iPerms[permKey])}
                                  onChange={(e) =>
                                    handlePatchUser(u.id, {
                                      instructorPermissions: {
                                        ...iPerms,
                                        [permKey]: e.target.checked,
                                      },
                                    })
                                  }
                                  className="accent-[#F28C28]"
                                />
                                <span>{label}</span>
                              </label>
                            ))}
                          </div>

                          {!iPerms.allEquipmentAccess && (
                            <div className="space-y-1.5 pt-1">
                              <span className="font-semibold text-slate-600 dark:text-[#9FB0C7] block">
                                Equipamentos liberados para este instrutor:
                              </span>
                              <div className="flex flex-wrap gap-2">
                                {equipmentList.map((eq) => {
                                  const checked = iPerms.allowedEquipmentIds.includes(eq.id);
                                  return (
                                    <label
                                      key={eq.id}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          const nextIds = e.target.checked
                                            ? [...iPerms.allowedEquipmentIds, eq.id]
                                            : iPerms.allowedEquipmentIds.filter((id) => id !== eq.id);
                                          handlePatchUser(u.id, {
                                            instructorPermissions: {
                                              ...iPerms,
                                              allowedEquipmentIds: nextIds,
                                            },
                                          });
                                        }}
                                        className="accent-[#F28C28]"
                                      />
                                      <span>
                                        {eq.manufacturer} {eq.model}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {isEditing && u.role === 'user' && (
                        <div className="pt-3 border-t border-slate-200 dark:border-[#2A394E] space-y-2 text-xs">
                          <span className="font-bold block text-[#101B2D] dark:text-[#E9EDF2]">
                            Aplicativos Individuais Autorizados (deixe vazio para qualquer app autenticado compatível):
                          </span>
                          <div className="flex flex-wrap gap-2">
                            {scopedApps.map((app) => {
                              const current = u.allowedAppIds || [];
                              const checked = current.includes(app.id);
                              return (
                                <label
                                  key={app.id}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const nextIds = e.target.checked
                                        ? [...current, app.id]
                                        : current.filter((id) => id !== app.id);
                                      handlePatchUser(u.id, { allowedAppIds: nextIds });
                                    }}
                                    className="accent-[#F28C28]"
                                  />
                                  <span>
                                    {app.publicationCode || app.shortName} — {app.appName}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          renderAdminLockBanner('Gerenciar usuários, instrutores e permissões da plataforma')
        ))}

      {/* TAB 2: PERSONALIZAR APP (ADMIN) */}
      {subTab === 'personalizar' && (
        perms.canManageAppBranding ? (
          <form
            onSubmit={handleSaveCustomConfig}
            className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Palette className="w-5 h-5 text-[#F28C28]" />
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Personalização Visual e Textos do Aplicativo (ADMIN)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Altere logotipo, imagem de capa principal, nome, textos do painel e cor de destaque.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onResetAppConfig}
                className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-700 dark:text-[#9FB0C7] hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar Padrão
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                  Nome do Aplicativo
                </label>
                <input
                  value={draftConfig.appName}
                  onChange={(e) => setDraftConfig((p) => ({ ...p, appName: e.target.value }))}
                  placeholder="LION MINING TRAINING"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                  Slogan Superior do Banner
                </label>
                <input
                  value={draftConfig.tagline}
                  onChange={(e) => setDraftConfig((p) => ({ ...p, tagline: e.target.value }))}
                  placeholder="CONNECTING KNOWLEDGE, MACHINES AND PEOPLE"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Título Principal do Painel Inicial
              </label>
              <input
                value={draftConfig.heroTitle}
                onChange={(e) => setDraftConfig((p) => ({ ...p, heroTitle: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Descrição do Painel Inicial
              </label>
              <textarea
                rows={2}
                value={draftConfig.heroSubtitle}
                onChange={(e) => setDraftConfig((p) => ({ ...p, heroSubtitle: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>

            {/* Accent Color */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                Cor de Destaque Principal
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const active = draftConfig.accentColor.toUpperCase() === preset.hex.toUpperCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setDraftConfig((p) => ({ ...p, accentColor: preset.hex }))}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                        active
                          ? 'border-[#F28C28] bg-[#101B2D] text-white'
                          : 'border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: preset.hex }} />
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Logo & Hero Image Editors */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Custom Logo */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3">
                <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Logotipo do Aplicativo
                </span>
                <div className="flex items-center gap-3">
                  {draftConfig.logoImage ? (
                    <img
                      src={draftConfig.logoImage}
                      alt="Logo personalizado"
                      className="w-14 h-14 rounded-xl object-cover border border-slate-300 dark:border-[#2A394E] bg-[#101B2D]"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-[#101B2D] flex items-center justify-center text-[#F28C28] text-xs font-bold border border-[#202A36]">
                      LION
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600 dark:text-[#9FB0C7]">
                    {draftConfig.logoImage
                      ? 'Logotipo personalizado ativo no cabeçalho.'
                      : 'Escudo padrão Lion Mining Training ativo.'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center gap-1.5 hover:border-[#F28C28] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#F28C28]" />
                    Trocar Logo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) readValidatedImage(file, (url) => setDraftConfig((p) => ({ ...p, logoImage: url })));
                      }}
                      className="hidden"
                    />
                  </label>
                  {draftConfig.logoImage && (
                    <button
                      type="button"
                      onClick={() => setDraftConfig((p) => ({ ...p, logoImage: '' }))}
                      className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-600 dark:text-[#9FB0C7] cursor-pointer"
                    >
                      Usar Escudo
                    </button>
                  )}
                </div>
              </div>

              {/* Hero Cover Image */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3">
                <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Imagem Principal do Painel Inicial
                </span>
                <img
                  src={draftConfig.heroImage}
                  alt="Banner principal"
                  className="w-full h-24 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E] bg-[#101B2D]"
                />
                <div className="flex flex-wrap gap-2">
                  <label className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center gap-1.5 hover:border-[#F28C28] cursor-pointer">
                    <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
                    Trocar Imagem
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) readValidatedImage(file, (url) => setDraftConfig((p) => ({ ...p, heroImage: url })));
                      }}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiImageStudio(draftConfig.heroImage, (url) =>
                        setDraftConfig((p) => ({ ...p, heroImage: url }))
                      )
                    }
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1.5 border border-transparent dark:border-[#2A394E] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#F28C28]" />
                    Estúdio IA
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                className="min-h-[44px] w-full sm:w-auto px-6 py-2.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold cursor-pointer"
              >
                Salvar Personalização do App
              </button>
            </div>
          </form>
        ) : (
          renderAdminLockBanner('Personalizar textos, logotipo e imagens principais do aplicativo')
        )
      )}

      {/* TAB 3: GESTÃO DE EQUIPAMENTOS (Cadastrar, Editar, Trocar Foto, Ocultar, Excluir) */}
      {subTab === 'equipamentos' && (
        <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Gestão Completa de Equipamentos
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                Cadastre, edite fichas técnicas, altere fotos, oculte da frota pública ou exclua equipamentos ({hiddenEqCount} oculto{hiddenEqCount === 1 ? '' : 's'}).
              </p>
            </div>

            {perms.canManageEquipment && (
              <button
                type="button"
                onClick={onAddEquipment}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Cadastrar Equipamento
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#7C90AB] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={eqSearch}
              onChange={(e) => setEqSearch(e.target.value)}
              placeholder="Filtrar equipamentos por fabricante, modelo ou classe..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredEquipment.map((eq) => (
              <div
                key={eq.id}
                className={`p-3.5 rounded-xl border transition-all flex flex-col gap-3 ${
                  eq.hidden
                    ? 'bg-slate-100/80 dark:bg-[#0E1726] border-dashed border-slate-300 dark:border-[#2A394E] opacity-85'
                    : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E]'
                }`}
              >
                <div className="flex items-start gap-3">
                  {eq.image ? (
                    <img
                      src={eq.image}
                      alt={`${eq.manufacturer} ${eq.model}`}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                      className="w-20 h-16 rounded-lg object-cover bg-[#101B2D] border border-slate-200 dark:border-[#2A394E] shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-16 rounded-lg bg-[#101B2D] border border-slate-200 dark:border-[#2A394E] flex items-center justify-center shrink-0">
                      <Truck className="w-5 h-5 text-[#F28C28]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#F28C28] truncate">
                        {eq.manufacturer} · {eq.model}
                      </span>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          eq.hidden ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {eq.hidden ? 'Oculto' : 'Visível'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate mt-0.5">
                      {eq.category}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] line-clamp-1 mt-0.5">
                      {eq.enginePower} · {eq.bucketOrPayload}
                    </p>
                  </div>
                </div>

                {perms.canManageEquipment && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80 dark:border-[#2A394E]">
                    <label className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer">
                      <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
                      Foto
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) readValidatedImage(file, (url) => onQuickUpdateEquipmentImage(eq, url));
                        }}
                        className="hidden"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => onEditEquipment(eq)}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#F28C28]" />
                      Editar
                    </button>

                    {perms.canHideEquipment && (
                      <button
                        type="button"
                        onClick={() => onToggleHideEquipment(eq)}
                        className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          eq.hidden
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-[#131E2E] border-slate-300 dark:border-[#2A394E] text-slate-700 dark:text-[#9FB0C7] hover:border-[#F28C28]'
                        }`}
                      >
                        {eq.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {eq.hidden ? 'Exibir' : 'Ocultar'}
                      </button>
                    )}

                    {perms.canGenerateScopedApp && (
                      <button
                        type="button"
                        onClick={() => onOpenAppGenerator('equipment', eq.id)}
                        className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-[#F28C28]" />
                        Gerar App
                      </button>
                    )}

                    {perms.canDeleteEquipment &&
                      (confirmDeleteEqId === eq.id ? (
                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteEquipment(eq);
                              setConfirmDeleteEqId(null);
                            }}
                            className="min-h-[40px] px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteEqId(null)}
                            className="min-h-[40px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEqId(eq.id)}
                          className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] font-semibold inline-flex items-center gap-1 ml-auto cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Excluir
                        </button>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 4: ADMIN CONTEÚDOS, IMAGENS E CATEGORIAS */}
      {subTab === 'conteudos' &&
        (perms.canManageAllContent ? (
          <div className="space-y-6">
            {/* Full Content & Images Manager */}
            <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Central ADMIN — Conteúdos e Imagens do App
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Altere imagens de capa, diagramas, textos, links, oculte ou gerencie permissões de qualquer conteúdo ({hiddenContentCount} oculto{hiddenContentCount === 1 ? '' : 's'}).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHideContentSection((v) => !v)}
                    className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {hideContentSection ? (
                      <Eye className="w-4 h-4 text-[#F28C28]" />
                    ) : (
                      <EyeOff className="w-4 h-4 text-slate-500 dark:text-[#9FB0C7]" />
                    )}
                    {hideContentSection ? 'Exibir Lista' : 'Ocultar Lista'}
                  </button>

                  <button
                    type="button"
                    onClick={onAddContent}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Novo Conteúdo
                  </button>
                </div>
              </div>

              {!hideContentSection && (
                <>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 dark:text-[#7C90AB] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={contentSearch}
                      onChange={(e) => setContentSearch(e.target.value)}
                      placeholder="Buscar conteúdo por título, equipamento ou categoria..."
                      className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-3">
                    {filteredContents.map((item) => (
                      <div
                        key={item.id}
                        className={`p-4 rounded-xl border transition-all flex flex-col gap-3 ${
                          item.hidden
                            ? 'bg-slate-100/80 dark:bg-[#0E1726] border-dashed border-slate-300 dark:border-[#2A394E] opacity-85'
                            : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E]'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                          <div className="flex items-center gap-2 shrink-0">
                            {item.coverImage || item.relatedImage ? (
                              <img
                                src={item.coverImage || item.relatedImage}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                                className="w-20 h-14 rounded-lg object-cover bg-[#101B2D] border border-slate-200 dark:border-[#2A394E]"
                              />
                            ) : (
                              <div className="w-20 h-14 rounded-lg bg-[#101B2D] border border-slate-200 dark:border-[#2A394E] flex items-center justify-center">
                                <ImageIcon className="w-5 h-5 text-[#F28C28]" />
                              </div>
                            )}
                            {item.relatedImage && (
                              <img
                                src={item.relatedImage}
                                alt="Componente"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                                className="w-14 h-14 rounded-lg object-cover bg-[#101B2D] border border-slate-200 dark:border-[#2A394E]"
                              />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-mono text-[#F28C28] font-semibold truncate">
                                {item.manufacturer} · {item.equipmentModel} · {item.categoryName}
                              </p>
                              <span
                                className={`text-[11px] font-semibold shrink-0 ${
                                  item.hidden
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {item.hidden ? 'Oculto' : 'Visível'}
                              </span>
                            </div>
                            <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2] truncate">
                              {item.title}
                            </h3>
                            <p className="text-xs text-slate-600 dark:text-[#9FB0C7] line-clamp-1">
                              {item.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80 dark:border-[#2A394E]">
                          <label className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer">
                            <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
                            Trocar Capa
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) {
                                  readValidatedImage(file, (url) =>
                                    onQuickUpdateContentImages(item, { coverImage: url })
                                  );
                                }
                              }}
                              className="hidden"
                            />
                          </label>

                          <label className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer">
                            <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
                            Trocar Img. 2
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) {
                                  readValidatedImage(file, (url) =>
                                    onQuickUpdateContentImages(item, { relatedImage: url })
                                  );
                                }
                              }}
                              className="hidden"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() =>
                              onOpenAiImageStudio(item.coverImage || undefined, (url) =>
                                onQuickUpdateContentImages(item, { coverImage: url })
                              )
                            }
                            className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[#F28C28]" />
                            Capa IA
                          </button>

                          <button
                            type="button"
                            onClick={() => onEditContent(item)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Editar Tudo
                          </button>

                          {perms.canHideContent && (
                            <button
                              type="button"
                              onClick={() => onToggleHideContent(item)}
                              className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                item.hidden
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-white dark:bg-[#131E2E] border-slate-300 dark:border-[#2A394E] text-slate-700 dark:text-[#9FB0C7] hover:border-[#F28C28]'
                              }`}
                            >
                              {item.hidden ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                              {item.hidden ? 'Exibir' : 'Ocultar'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onToggleContentAccess(item)}
                            className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] font-semibold text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center gap-1 cursor-pointer"
                          >
                            {item.accessLevel === 'restricted' ? (
                              <>
                                <Lock className="w-3.5 h-3.5 text-amber-500" />
                                Restrito
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                                Público
                              </>
                            )}
                          </button>

                          {confirmDeleteContentId === item.id ? (
                            <div className="flex items-center gap-1 ml-auto">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteContent(item);
                                  setConfirmDeleteContentId(null);
                                }}
                                className="min-h-[40px] px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteContentId(null)}
                                className="min-h-[40px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[11px] text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteContentId(item.id)}
                              className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] font-semibold inline-flex items-center gap-1 ml-auto cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Excluir
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* Technical Categories Manager */}
            <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <FolderPlus className="w-5 h-5 text-[#F28C28]" />
                <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                  Gerenciar Categorias Técnicas
                </h2>
              </div>

              <form onSubmit={handleCreateCategory} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Nome da categoria (ex: Pneumática)"
                  required
                  className="px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                />
                <input
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  placeholder="Descrição breve"
                  className="px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] text-white text-xs font-bold border border-transparent dark:border-[#2A394E] cursor-pointer"
                >
                  Adicionar Categoria
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2">
                {categories.map((cat) => {
                  const isEditing = editingCatId === cat.id;
                  return (
                    <div
                      key={cat.id}
                      className={`p-3 rounded-xl border text-xs space-y-2 ${
                        cat.hidden
                          ? 'bg-slate-100/70 dark:bg-[#0E1726] border-dashed border-slate-300 dark:border-[#2A394E] opacity-80'
                          : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E]'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            value={editingCatName}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-sm text-[#101B2D] dark:text-[#E9EDF2]"
                          />
                          <input
                            value={editingCatDesc}
                            onChange={(e) => setEditingCatDesc(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateCategory({
                                  ...cat,
                                  name: sanitizeTextInput(editingCatName, 60) || cat.name,
                                  description: sanitizeTextInput(editingCatDesc, 160),
                                });
                                setEditingCatId(null);
                              }}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold cursor-pointer"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCatId(null)}
                              className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#101B2D] dark:text-[#E9EDF2]">{cat.name}</span>
                            <span className={cat.hidden ? 'text-amber-500 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                              {cat.hidden ? 'Oculta' : 'Ativa'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-[#9FB0C7] line-clamp-1">{cat.description}</p>
                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(cat.id);
                                setEditingCatName(cat.name);
                                setEditingCatDesc(cat.description);
                              }}
                              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] font-semibold cursor-pointer"
                            >
                              Editar
                            </button>
                            {perms.canHideCategory && (
                              <button
                                type="button"
                                onClick={() => onUpdateCategory({ ...cat, hidden: !cat.hidden })}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                {cat.hidden ? (
                                  <Eye className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <EyeOff className="w-3.5 h-3.5 text-[#F28C28]" />
                                )}
                                {cat.hidden ? 'Exibir' : 'Ocultar'}
                              </button>
                            )}
                            {perms.canGenerateScopedApp && (
                              <button
                                type="button"
                                onClick={() => onOpenAppGenerator('category', cat.id)}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Smartphone className="w-3.5 h-3.5 text-[#F28C28]" />
                                Gerar App
                              </button>
                            )}
                            {confirmDeleteCatId === cat.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteCategory(cat);
                                  setConfirmDeleteCatId(null);
                                }}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold ml-auto cursor-pointer"
                              >
                                Confirmar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCatId(cat.id)}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-300 font-semibold ml-auto cursor-pointer"
                              >
                                Excluir
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          renderAdminLockBanner('Editar todo o conteúdo, trocar imagens e gerenciar categorias do aplicativo')
        ))}

      {/* TAB 5: AUDITORIA, GITHUB E ARQUITETURA */}
      {subTab === 'auditoria' && (
        <div className="space-y-6">
          {perms.canControlSync && (
            <GitHubPersistencePanel
              actorName={session.name}
              isOnline={isOnline}
              onApplyRestoredStore={onApplyRestoredStore}
              onNotify={onNotify}
            />
          )}

          <section className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-[#F28C28]" />
              <h2 className="font-display text-base sm:text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Registro de Alterações e Auditoria
              </h2>
            </div>

            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">Nenhuma alteração registrada ainda nesta sessão.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#2A394E] text-slate-500 dark:text-[#9FB0C7]">
                      <th className="py-2 pr-4 font-semibold">Ação</th>
                      <th className="py-2 pr-4 font-semibold">Conteúdo / Registro</th>
                      <th className="py-2 pr-4 font-semibold">Responsável</th>
                      <th className="py-2 font-semibold text-right">Data / Hora</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#202A36]">
                    {auditLogs.slice(0, 15).map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#1B2738]">
                        <td className="py-2.5 pr-4 font-semibold text-[#101B2D] dark:text-[#E9EDF2]">{log.action}</td>
                        <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300">{log.targetTitle}</td>
                        <td className="py-2.5 pr-4 text-slate-600 dark:text-[#9FB0C7]">{log.actorName}</td>
                        <td className="py-2.5 font-mono text-slate-500 dark:text-[#9FB0C7] text-right">
                          {new Date(log.timestamp).toLocaleString('pt-BR')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-[#101B2D] dark:bg-[#131E2E] text-white dark:text-[#E9EDF2] rounded-2xl border border-[#202A36] dark:border-[#2A394E] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-5 h-5 text-[#F28C28]" />
              <h2 className="font-display text-base sm:text-lg font-bold">
                Arquitetura Técnica e Empacotamento Android / iOS (Capacitor)
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-300 dark:text-[#9FB0C7] leading-relaxed">
              <div className="p-4 rounded-xl bg-[#202A36] dark:bg-[#1B2738] space-y-1.5 border border-transparent dark:border-[#2A394E]">
                <h3 className="font-semibold text-white dark:text-[#E9EDF2]">Banco Offline e Camada de Serviços</h3>
                <p>
                  • <strong>IndexedDB (lion_mining_db)</strong>: Stores <code>contents</code>, <code>equipment</code>, <code>categories</code>, <code>syncQueue</code>, <code>auditLogs</code> e <code>offlineCache</code>.<br />
                  • <strong>Service Worker (PWA)</strong>: Pre-cache automático e funcionamento offline no celular Android, iOS e computador.<br />
                  • <strong>Motor 3D & PDF</strong>: Three.js WebGL procedural e jsPDF executam 100% no dispositivo.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#202A36] dark:bg-[#1B2738] space-y-1.5 border border-transparent dark:border-[#2A394E]">
                <h3 className="font-semibold text-white dark:text-[#E9EDF2]">Publicação Google Play & Apple App Store</h3>
                <p>
                  1. Execute <code>npm run build</code> para gerar a pasta <code>dist/</code>.<br />
                  2. Inicialize Capacitor: <code>npx cap init "LION MINING TRAINING" com.lionmining.training --web-dir=dist</code>.<br />
                  3. Adicione plataformas: <code>npx cap add android</code> e <code>npx cap add ios</code>.<br />
                  4. Sincronize com <code>npx cap sync</code> e gere o AAB ou IPA.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
