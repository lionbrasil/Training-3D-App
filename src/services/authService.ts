import { ManagedUserRecord, UserSession } from '../types/mining';
import { parseJsonResponseSafe } from '../utils/security';

// Strictly held in JS memory (never stored in localStorage/sessionStorage)
let sessionBearerToken: string | null = null;
const appScopeTokens = new Map<string, string>();

export function setAuthBearerToken(token: string | null): void {
  sessionBearerToken = token && token.trim() ? token.trim() : null;
}

export function getAuthBearerToken(): string | null {
  return sessionBearerToken;
}

export function setAppScopeToken(appId: string, token: string | null): void {
  if (!appId) return;
  if (token && token.trim()) {
    appScopeTokens.set(appId, token.trim());
  } else {
    appScopeTokens.delete(appId);
  }
}

export function getAppScopeToken(appId: string): string | null {
  return appScopeTokens.get(appId) || null;
}

export function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (sessionBearerToken) {
    headers.Authorization = `Bearer ${sessionBearerToken}`;
  }
  return headers;
}

export function buildAppAssetUrl(rawUrl: string, appId?: string): string {
  if (!rawUrl || !rawUrl.startsWith('/api/assets3d/')) return rawUrl;
  let scopeToken = appId ? appScopeTokens.get(appId) : undefined;
  if (!scopeToken && appScopeTokens.size === 1) {
    scopeToken = Array.from(appScopeTokens.values())[0];
  }
  const urlObj = new URL(rawUrl, 'http://local.invalid');
  if (scopeToken) {
    urlObj.searchParams.set('appToken', scopeToken);
  } else if (sessionBearerToken) {
    urlObj.searchParams.set('sessionToken', sessionBearerToken);
  }
  return `${urlObj.pathname}${urlObj.search}`;
}

export interface AuthBootstrapStatus {
  hasAdmin: boolean;
  passwordlessOnly: boolean;
  firebaseConfigured: boolean;
}

export async function fetchAuthStatus(): Promise<AuthBootstrapStatus> {
  const res = await fetch('/api/auth/status', { credentials: 'include' });
  return parseJsonResponseSafe<AuthBootstrapStatus>(res, 'Falha ao verificar status de autenticação.');
}

export async function restoreCurrentSession(): Promise<UserSession | null> {
  try {
    const res = await fetch('/api/auth/session', {
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = await parseJsonResponseSafe<{
      authenticated?: boolean;
      user?: ManagedUserRecord | null;
    }>(res);
    if (!data.authenticated || !data.user) {
      return null;
    }
    return managedUserToSession(data.user, data.user.authProvider === 'google');
  } catch {
    return null;
  }
}

export async function authenticateWithFirebaseIdToken(
  idToken: string
): Promise<{ session: UserSession; token: string }> {
  const res = await fetch('/api/auth/firebase', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const data = await parseJsonResponseSafe<{
    user?: ManagedUserRecord;
    token?: string;
    error?: string;
  }>(res, 'Falha ao autenticar conta Google no servidor.');
  if (!res.ok || !data.user || !data.token) {
    throw new Error(data.error || 'Falha ao validar sessão Google.');
  }
  setAuthBearerToken(data.token);
  return {
    token: data.token,
    session: managedUserToSession(data.user, true),
  };
}

export async function fetchManagedUsers(): Promise<ManagedUserRecord[]> {
  const res = await fetch('/api/users', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonResponseSafe<{ users?: ManagedUserRecord[]; error?: string }>(
    res,
    'Falha ao listar usuários.'
  );
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.users || [];
}

export async function createManagedUser(payload: {
  name: string;
  email: string;
  role: 'admin' | 'instructor' | 'user';
  instructorPermissions?: ManagedUserRecord['instructorPermissions'];
  allowedAppIds?: string[];
}): Promise<ManagedUserRecord> {
  const res = await fetch('/api/users', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponseSafe<{ user?: ManagedUserRecord; error?: string }>(
    res,
    'Falha ao criar usuário.'
  );
  if (!res.ok || !data.user) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.user;
}

export async function updateManagedUser(
  userId: string,
  patch: Partial<{
    name: string;
    role: 'admin' | 'instructor' | 'user';
    active: boolean;
    instructorPermissions: ManagedUserRecord['instructorPermissions'];
    allowedAppIds: string[];
  }>
): Promise<ManagedUserRecord> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  const data = await parseJsonResponseSafe<{ user?: ManagedUserRecord; error?: string }>(
    res,
    'Falha ao atualizar usuário.'
  );
  if (!res.ok || !data.user) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.user;
}

export async function deleteManagedUser(userId: string): Promise<void> {
  const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonResponseSafe<{ error?: string }>(res, 'Falha ao excluir usuário.');
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
}

export function managedUserToSession(
  u: ManagedUserRecord,
  isGoogleConnected = false
): UserSession {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    isGoogleConnected,
    instructorPermissions: u.instructorPermissions,
    allowedAppIds: u.allowedAppIds,
    authenticated: true,
  };
}

export function logoutClientSession(): void {
  sessionBearerToken = null;
  appScopeTokens.clear();
}

export async function logoutServerSession(): Promise<void> {
  logoutClientSession();
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // ignore offline logout network error
  }
}
