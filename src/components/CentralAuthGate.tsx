import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  GraduationCap,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { LionLogo } from './LionLogo';
import {
  AuthBootstrapStatus,
  authenticateWithFirebaseIdToken,
} from '../services/authService';
import { signInWithGoogleForPlatform, signOutFirebaseClient } from '../services/firebaseClient';
import { fetchPublicVisitorApps } from '../services/scopedAppService';
import { PublicVisitorAppSummary, UserSession } from '../types/mining';
import { canAccessCentralPlatform } from '../utils/security';
import { HERO_MINING_IMAGE } from '../constants/defaults';

interface CentralAuthGateProps {
  authStatus: AuthBootstrapStatus | null;
  session: UserSession;
  appName: string;
  logoUrl?: string;
  accentColor?: string;
  onAuthenticated: (nextSession: UserSession) => void;
  onLogout: () => Promise<void>;
  onOpenVisitorApp: (slug: string) => void;
}

export const CentralAuthGate: React.FC<CentralAuthGateProps> = ({
  authStatus: _authStatus,
  session,
  appName,
  logoUrl,
  accentColor = '#F28C28',
  onAuthenticated,
  onLogout,
  onOpenVisitorApp,
}) => {
  const [gateSection, setGateSection] = useState<'visitor' | 'admin'>('visitor');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [visitorApps, setVisitorApps] = useState<PublicVisitorAppSummary[]>([]);
  const [visitorLoading, setVisitorLoading] = useState(false);
  const [visitorError, setVisitorError] = useState<string | null>(null);
  const [visitorSearch, setVisitorSearch] = useState('');

  const loadVisitorApps = useCallback(async () => {
    setVisitorLoading(true);
    setVisitorError(null);
    const res = await fetchPublicVisitorApps();
    if (res.ok) {
      setVisitorApps(res.apps);
    } else {
      setVisitorError(res.error || 'Não foi possível carregar os aplicativos publicados.');
    }
    setVisitorLoading(false);
  }, []);

  useEffect(() => {
    void loadVisitorApps();
  }, [loadVisitorApps, session.authenticated, session.id]);

  const filteredVisitorApps = useMemo(() => {
    const q = visitorSearch.trim().toLowerCase();
    if (!q) return visitorApps;
    return visitorApps.filter((a) =>
      `${a.appName} ${a.shortName} ${a.targetLabel} ${a.publicationCode || ''} ${a.description || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [visitorApps, visitorSearch]);

  const handlePasswordlessGoogleSignIn = async (intent: 'admin' | 'student') => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const { idToken } = await signInWithGoogleForPlatform();
      const { session: next } = await authenticateWithFirebaseIdToken(idToken);
      if (intent === 'admin' && !canAccessCentralPlatform(next.role)) {
        setErrorMsg(
          `A conta ${next.email || next.name} possui perfil Visitante/Aluno e não tem acesso à plataforma central. Abaixo estão disponíveis apenas os aplicativos individuais liberados pelo Administrador.`
        );
      }
      onAuthenticated(next);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a autenticação sem senha com Google.';
      if (!msg.includes('Redirecionando')) {
        await signOutFirebaseClient();
      }
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const renderVisitorAppList = () => (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28] inline-flex items-center gap-1">
            <Globe className="w-3.5 h-3.5" />
            VISITANTE / ALUNO · SOMENTE APPS POR EQUIPAMENTO
          </span>
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Aplicativos Publicados pelo Administrador
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Acesse diretamente o aplicativo correspondente ao equipamento desejado. A plataforma central é exclusiva do Administrador.
          </p>
        </div>
        <button
          type="button"
          onClick={loadVisitorApps}
          disabled={visitorLoading}
          aria-label="Atualizar lista de aplicativos"
          className="min-h-[38px] min-w-[38px] rounded-lg bg-[#1B2738] hover:bg-[#233247] border border-[#2A394E] text-slate-200 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${visitorLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {visitorApps.length > 3 && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={visitorSearch}
            onChange={(e) => setVisitorSearch(e.target.value)}
            placeholder="Buscar aplicativo ou equipamento..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[#1B2738] border border-[#2A394E] text-xs text-white focus:border-[#F28C28] focus:outline-none"
          />
        </div>
      )}

      {visitorLoading ? (
        <div className="rounded-xl bg-[#0E1726] border border-[#202A36] p-6 text-center text-xs text-slate-400">
          Carregando aplicativos publicados pelo Administrador...
        </div>
      ) : visitorError ? (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 text-xs text-red-300 space-y-2">
          <p>{visitorError}</p>
          <button
            type="button"
            onClick={loadVisitorApps}
            className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-white font-semibold cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      ) : filteredVisitorApps.length === 0 ? (
        <div className="rounded-xl bg-[#0E1726] border border-[#202A36] p-6 text-center space-y-2">
          <Smartphone className="w-8 h-8 text-[#F28C28] mx-auto opacity-80" />
          <p className="text-xs font-semibold text-white">
            {visitorApps.length === 0
              ? 'Nenhum aplicativo individual foi publicado pelo Administrador ainda.'
              : 'Nenhum aplicativo encontrado para esta busca.'}
          </p>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {visitorApps.length === 0
              ? 'Quando o Administrador publicar os aplicativos por equipamento, os links e acessos aparecerão automaticamente aqui.'
              : 'Tente outro termo de busca.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
          {filteredVisitorApps.map((app) => {
            const accessLabel =
              app.accessMode === 'authenticated'
                ? 'Requer Login Aluno'
                : app.accessMode === 'private'
                ? 'Privado Autorizado'
                : 'Acesso Livre';

            return (
              <div
                key={app.id}
                className="rounded-xl bg-[#0E1726] border border-[#243247] hover:border-[#F28C28]/70 p-3.5 flex items-center gap-3 transition-colors"
              >
                <img
                  src={app.bannerImageUrl || app.iconUrl || HERO_MINING_IMAGE}
                  alt={app.appName}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    if (img.src !== HERO_MINING_IMAGE) img.src = HERO_MINING_IMAGE;
                  }}
                  className="w-12 h-12 rounded-xl object-cover bg-[#1B2738] border border-white/10 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2 text-[10px] font-mono text-[#F28C28]">
                    <span className="truncate">{app.publicationCode || app.shortName}</span>
                    <span>·</span>
                    <span className="text-slate-400">{accessLabel}</span>
                  </div>
                  <h3 className="font-display text-sm font-bold text-white truncate">
                    {app.appName}
                  </h3>
                  <p className="text-[11px] text-slate-400 truncate">{app.targetLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenVisitorApp(app.slug)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <span>Abrir</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {!session.authenticated && (
        <div className="pt-3 border-t border-[#202A36] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <p className="text-[11px] text-slate-400 leading-snug">
            Aluno com aplicativo privado autorizado? Entre sem senha com sua conta Google:
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => handlePasswordlessGoogleSignIn('student')}
            className="min-h-[38px] px-3 rounded-lg bg-[#1B2738] hover:bg-[#233247] border border-[#2A394E] text-[11px] font-semibold text-white inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
          >
            <GraduationCap className="w-3.5 h-3.5 text-[#F28C28]" />
            Entrar como Aluno (Google)
          </button>
        </div>
      )}
    </div>
  );

  // Logged-in non-Admin user attempting to view `/` -> Strictly confined to Admin-created Apps Portal
  if (session.authenticated && !canAccessCentralPlatform(session.role)) {
    return (
      <div className="min-h-screen bg-[#0B1320] text-[#E9EDF2] flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl bg-[#131E2E] border border-[#2A394E] shadow-2xl overflow-hidden">
          <div className="bg-[#101B2D] border-b border-[#202A36] px-6 py-4 flex items-center justify-between gap-3">
            <LionLogo compact appName={appName} customLogoUrl={logoUrl} accentColor={accentColor} />
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[38px] px-3 rounded-lg bg-[#1B2738] hover:bg-[#233247] border border-[#2A394E] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-[#F28C28]" />
              Sair
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-[#F28C28] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1 text-left">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
                  ACESSO VISITANTE / ALUNO · APENAS APPS PUBLICADOS
                </span>
                <h1 className="font-display text-sm font-bold text-white">
                  Plataforma Central Exclusiva do Administrador
                </h1>
                <p className="text-xs text-slate-300 leading-relaxed">
                  A conta <strong>{session.email || session.name}</strong> está conectada como{' '}
                  <strong>Aluno / Visitante</strong> e pode acessar somente os aplicativos individuais criados pelo Administrador abaixo.
                </p>
              </div>
            </div>

            {renderVisitorAppList()}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B1320] text-[#E9EDF2] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#131E2E] border border-[#2A394E] shadow-2xl overflow-hidden">
        <div className="bg-[#101B2D] border-b border-[#202A36] px-6 py-4 flex items-center justify-between gap-3">
          <LionLogo compact appName={appName} customLogoUrl={logoUrl} accentColor={accentColor} />
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            {gateSection === 'visitor' ? 'Visitante / Aluno' : 'Admin · Sem Senha'}
          </span>
        </div>

        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0E1726] border border-[#202A36]">
            <button
              type="button"
              onClick={() => {
                setGateSection('visitor');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                gateSection === 'visitor'
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              Visitante / Aluno (Apps)
            </button>
            <button
              type="button"
              onClick={() => {
                setGateSection('admin');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                gateSection === 'admin'
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Administrador (Sem Senha)
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {gateSection === 'visitor' ? (
            renderVisitorAppList()
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                  ACESSO EXCLUSIVO DO ADMINISTRADOR · SEM SENHA
                </span>
                <h1 className="font-display text-lg font-bold text-white">
                  Entrar na Plataforma Central
                </h1>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Acesso direto sem senha mediante confirmação da conta Google do{' '}
                  <strong>Administrador</strong> no servidor. Visitantes e Alunos acessam somente os links dos aplicativos publicados por equipamento.
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={() => handlePasswordlessGoogleSignIn('admin')}
                className="w-full min-h-[48px] rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-lg"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading
                  ? 'Validando conta Google do Administrador...'
                  : 'Entrar como Administrador com Google (Sem Senha)'}
              </button>

              <p className="text-[11px] text-slate-400 text-center leading-relaxed">
                A sessão do Administrador permanece ativa após recarregar a página até você clicar em Sair.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
