import {
  AppAccessLogEntry,
  AppAccessMode,
  AppExternalLinkItem,
  AppModuleSectionId,
  EquipmentModel,
  EquipmentSpecFieldKey,
  IsolatedAppBundle,
  PublicVisitorAppSummary,
  ScopedAppPackage,
  ScopedAppType,
  ScopedEquipmentDataSelection,
  TechnicalCategory,
  TrainingContent,
  UserRole,
} from '../types/mining';
import { generateQrCodeDataUrl } from './qrService';
import { parseJsonResponseSafe } from '../utils/security';
import {
  buildAuthHeaders,
  setAppScopeToken,
} from './authService';

const STORAGE_KEY = 'lion_mining_scoped_apps';
const ACCESS_LOGS_KEY = 'lion_mining_app_access_logs';
const EX1200_DISMISSED_KEY = 'lion_mining_ex1200_dismissed';

export const ALL_APP_SECTIONS: AppModuleSectionId[] = [
  'model3d',
  'manuals',
  'diagrams',
  'trainings',
  'videos',
  'links',
  'assessments',
  'library',
];

const SPEC_CODE_MAP: Record<EquipmentSpecFieldKey, string> = {
  operatingWeight: 'w',
  enginePower: 'p',
  bucketOrPayload: 'b',
  hydraulicPressure: 'h',
};

const CODE_SPEC_MAP: Record<string, EquipmentSpecFieldKey> = {
  w: 'operatingWeight',
  p: 'enginePower',
  b: 'bucketOrPayload',
  h: 'hydraulicPressure',
};

export function slugifyAppName(raw: string): string {
  const normalized = (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized || `app-${Date.now()}`;
}

export function buildDefaultEquipmentDataSelection(
  eq?: EquipmentModel | null
): ScopedEquipmentDataSelection {
  const customAssets = (eq?.model3DAssets || [])
    .filter((a) => a.id !== 'default-procedural-3d')
    .map((a) => a.id);
  return {
    specFields: ['operatingWeight', 'enginePower', 'bucketOrPayload', 'hydraulicPressure'],
    includeDescription: true,
    includePhoto: true,
    include3DModel: true,
    selected3DAssetIds: customAssets,
  };
}

export function countSelectedEquipmentDataItems(
  sel?: ScopedEquipmentDataSelection | null
): number {
  if (!sel) return 0;
  return (
    sel.specFields.length +
    (sel.includeDescription ? 1 : 0) +
    (sel.includePhoto ? 1 : 0) +
    (sel.include3DModel ? 1 : 0) +
    sel.selected3DAssetIds.length
  );
}

export function encodeScopedEquipmentData(sel?: ScopedEquipmentDataSelection): string {
  if (!sel) return '';
  const specTokens = sel.specFields.map((f) => SPEC_CODE_MAP[f]).filter(Boolean).join(',');
  const flagTokens = [
    sel.includeDescription ? 'd' : '',
    sel.includePhoto ? 'i' : '',
    sel.include3DModel ? 'm' : '',
  ]
    .filter(Boolean)
    .join('');
  const assetTokens = sel.selected3DAssetIds
    .map((id) => id.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean)
    .join(',');
  return `s:${specTokens};f:${flagTokens};a:${assetTokens}`;
}

export function decodeScopedEquipmentData(
  raw?: string | null
): ScopedEquipmentDataSelection | undefined {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return undefined;
  const parts = raw.split(';');
  const map = new Map<string, string>();
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx > 0) {
      map.set(part.slice(0, idx), part.slice(idx + 1));
    }
  }
  const specRaw = map.get('s') ?? '';
  const flagRaw = map.get('f') ?? '';
  const assetRaw = map.get('a') ?? '';

  const specFields = specRaw
    .split(',')
    .map((code) => CODE_SPEC_MAP[code.trim()])
    .filter((v): v is EquipmentSpecFieldKey => Boolean(v));

  const selected3DAssetIds = assetRaw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  return {
    specFields,
    includeDescription: flagRaw.includes('d'),
    includePhoto: flagRaw.includes('i'),
    include3DModel: flagRaw.includes('m'),
    selected3DAssetIds,
  };
}

export function generatePublicationCode(label: string, sequence = 1): string {
  const token = (label || 'ITEM')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12) || 'ITEM';
  return `APP_${token}_${String(Math.max(1, sequence)).padStart(3, '0')}`;
}

export function normalizeScopedApp(pkg: Partial<ScopedAppPackage> & { id: string }): ScopedAppPackage {
  const shortName = (pkg.shortName || pkg.targetLabel || 'Lion App').slice(0, 12);
  const slug = pkg.slug || slugifyAppName(pkg.shortName || pkg.targetLabel || pkg.id);
  const shareUrl = buildAppExclusiveUrl(slug);
  const targetLabel = pkg.targetLabel || pkg.appName || 'Aplicativo Técnico';
  const publicationCode =
    pkg.publicationCode && /^APP_[A-Z0-9_-]{2,40}$/i.test(pkg.publicationCode)
      ? pkg.publicationCode.toUpperCase()
      : generatePublicationCode(shortName || targetLabel, 1);

  const normalizedAccessMode: AppAccessMode =
    (pkg.accessMode as string) === 'restricted'
      ? 'public'
      : pkg.accessMode || 'public';

  return {
    id: pkg.id,
    publicationCode,
    slug,
    scopeType: pkg.scopeType || 'equipment',
    targetId: pkg.targetId || '',
    targetLabel,
    ownerId: pkg.ownerId,
    ownerRole: pkg.ownerRole,
    appName: pkg.appName || targetLabel,
    shortName,
    subtitle: pkg.subtitle || 'Technical Training Application',
    description: pkg.description || '',
    accentColor: pkg.accentColor || '#F28C28',
    themeColor: pkg.themeColor || '#101B2D',
    iconUrl: pkg.iconUrl,
    bannerImageUrl: pkg.bannerImageUrl,
    selectedContentIds: pkg.selectedContentIds,
    selectedEquipmentData: pkg.selectedEquipmentData,
    allowedComponentIds: pkg.allowedComponentIds,
    allowedAttachmentIds: pkg.allowedAttachmentIds,
    allowedUserIds: pkg.allowedUserIds,
    enabledSections:
      pkg.enabledSections && pkg.enabledSections.length > 0
        ? pkg.enabledSections
        : ALL_APP_SECTIONS,
    externalLinks: Array.isArray(pkg.externalLinks) ? pkg.externalLinks : [],
    version: typeof pkg.version === 'number' && pkg.version > 0 ? pkg.version : 1,
    published: typeof pkg.published === 'boolean' ? pkg.published : true,
    accessMode: normalizedAccessMode,
    allowedRoles:
      Array.isArray(pkg.allowedRoles) && pkg.allowedRoles.length > 0
        ? pkg.allowedRoles
        : ['admin', 'instructor', 'user', 'student', 'visitor'],
    expiresAt: pkg.expiresAt,
    accessCount: typeof pkg.accessCount === 'number' ? pkg.accessCount : 0,
    lastAccessedAt: pkg.lastAccessedAt,
    librarySyncVersion: pkg.librarySyncVersion,
    shareUrl,
    qrCodeImage: pkg.qrCodeImage || '',
    createdBy: pkg.createdBy || 'Administrador',
    createdAt: pkg.createdAt || new Date().toISOString(),
    updatedAt: pkg.updatedAt || new Date().toISOString(),
  };
}

export function loadScopedAppsLocal(): ScopedAppPackage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.id === 'string')
      .map((x) => normalizeScopedApp(x as Partial<ScopedAppPackage> & { id: string }));
  } catch {
    return [];
  }
}

export function saveScopedAppsLocal(apps: ScopedAppPackage[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(apps));
  } catch {
    // ignore quota errors
  }
}

export function loadAppAccessLogsLocal(): AppAccessLogEntry[] {
  try {
    const raw = localStorage.getItem(ACCESS_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppAccessLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveAppAccessLogsLocal(logs: AppAccessLogEntry[]): void {
  try {
    localStorage.setItem(ACCESS_LOGS_KEY, JSON.stringify(logs.slice(0, 300)));
  } catch {
    // ignore quota errors
  }
}

export function buildAppExclusiveUrl(slug: string): string {
  const cleanSlug = slugifyAppName(slug);
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://lionmining.training';
  return `${origin}/apps/${encodeURIComponent(cleanSlug)}`;
}

export function buildScopedAppShareUrl(params: {
  slug?: string;
  scopeType: ScopedAppType;
  targetId: string;
  appName: string;
  shortName: string;
  accentColor?: string;
  selectedContentIds?: string[];
  selectedEquipmentData?: ScopedEquipmentDataSelection;
}): string {
  if (params.slug) {
    return buildAppExclusiveUrl(params.slug);
  }
  const slug = slugifyAppName(params.shortName || params.appName || params.targetId);
  return buildAppExclusiveUrl(slug);
}

export function buildScopedManifestUrl(params: {
  slug?: string;
  scopeType: ScopedAppType;
  targetId: string;
  appName: string;
  shortName: string;
  description?: string;
  themeColor?: string;
  selectedContentIds?: string[];
  selectedEquipmentData?: ScopedEquipmentDataSelection;
}): string {
  const query = new URLSearchParams();
  if (params.slug) {
    query.set('slug', params.slug);
  }
  query.set('scopeType', params.scopeType);
  query.set('targetId', params.targetId);
  query.set('name', params.appName);
  query.set('shortName', params.shortName.slice(0, 12));
  if (params.description) {
    query.set('description', params.description);
  }
  if (params.themeColor) {
    query.set('themeColor', params.themeColor);
  }
  if (params.selectedContentIds && params.selectedContentIds.length > 0) {
    query.set('contentIds', params.selectedContentIds.join(','));
  }
  if (params.scopeType === 'equipment' && params.selectedEquipmentData) {
    const encoded = encodeScopedEquipmentData(params.selectedEquipmentData);
    if (encoded) query.set('eqData', encoded);
  }
  return `/api/pwa-manifest?${query.toString()}`;
}

export function applyScopedManifestToDocument(params: {
  slug?: string;
  scopeType: ScopedAppType;
  targetId: string;
  appName: string;
  shortName: string;
  description?: string;
  themeColor?: string;
  selectedContentIds?: string[];
  selectedEquipmentData?: ScopedEquipmentDataSelection;
}): void {
  if (typeof document === 'undefined') return;
  const manifestUrl = buildScopedManifestUrl(params);

  let link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'manifest';
    document.head.appendChild(link);
  }
  link.href = manifestUrl;

  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) {
    appleTitle.setAttribute('content', params.shortName.slice(0, 12));
  }
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && params.themeColor) {
    themeMeta.setAttribute('content', params.themeColor);
  }
  document.title = params.appName;
}

export function autoDiscoverAppResources(params: {
  pkg: ScopedAppPackage;
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  contents: TrainingContent[];
}) {
  const { pkg, equipmentList, contents } = params;
  const nonHidden = contents.filter((c) => !c.hidden);

  let linkedEquipment: EquipmentModel | null = null;
  let allTargetContents: TrainingContent[] = [];

  if (pkg.scopeType === 'equipment') {
    linkedEquipment =
      equipmentList.find((e) => e.id === pkg.targetId && !e.hidden) ||
      equipmentList.find(
        (e) =>
          `${e.manufacturer} ${e.model}`.toLowerCase() === pkg.targetLabel.toLowerCase()
      ) ||
      null;

    if (linkedEquipment) {
      const m = linkedEquipment.model.trim().toLowerCase();
      const mfg = linkedEquipment.manufacturer.trim().toLowerCase();
      allTargetContents = nonHidden.filter(
        (c) =>
          c.equipmentModel.trim().toLowerCase() === m &&
          (c.manufacturer.trim().toLowerCase() === mfg || !c.manufacturer.trim())
      );
    }
  } else if (pkg.scopeType === 'category') {
    allTargetContents = nonHidden.filter((c) => c.categoryId === pkg.targetId);
  } else if (pkg.scopeType === 'content') {
    allTargetContents = nonHidden.filter((c) => c.id === pkg.targetId);
    const first = allTargetContents[0];
    if (first) {
      linkedEquipment =
        equipmentList.find(
          (e) =>
            e.model.trim().toLowerCase() === first.equipmentModel.trim().toLowerCase() &&
            (!first.manufacturer.trim() ||
              e.manufacturer.trim().toLowerCase() === first.manufacturer.trim().toLowerCase())
        ) || null;
    }
  }

  const selectedSet = Array.isArray(pkg.selectedContentIds)
    ? new Set(pkg.selectedContentIds)
    : null;

  const scopedContents = selectedSet
    ? allTargetContents.filter((c) => selectedSet.has(c.id))
    : allTargetContents;

  const manuals = scopedContents.filter(
    (c) =>
      c.categoryId === 'cat-manuais' ||
      c.attachments.some((a) => a.kind === 'pdf') ||
      c.title.toLowerCase().includes('manual')
  );

  const diagrams = scopedContents.filter(
    (c) =>
      c.categoryId === 'cat-hidraulica' ||
      c.categoryId === 'cat-eletrica' ||
      c.title.toLowerCase().includes('diagrama') ||
      c.title.toLowerCase().includes('esquema') ||
      c.title.toLowerCase().includes('circuito')
  );

  const videos = scopedContents.filter(
    (c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl?.trim())
  );

  const trainings = scopedContents.filter(
    (c) =>
      c.categoryId === 'cat-diagnostico' ||
      c.categoryId === 'cat-inspecao' ||
      c.categoryId === 'cat-seguranca' ||
      c.categoryId === 'cat-motores' ||
      c.title.toLowerCase().includes('treinamento') ||
      c.title.toLowerCase().includes('manutenção') ||
      c.title.toLowerCase().includes('operação') ||
      c.title.toLowerCase().includes('inspeção')
  );

  const linksFromContents = scopedContents.filter((c) => Boolean(c.url?.trim()));

  return {
    linkedEquipment,
    allTargetContents,
    scopedContents,
    manuals,
    diagrams,
    videos,
    trainings,
    linksFromContents,
    guidedTrainings: linkedEquipment?.trainingProject?.guidedTrainings || [],
    faultSimulations: linkedEquipment?.trainingProject?.faultSimulations || [],
    assessments: linkedEquipment?.trainingProject?.assessments || [],
    model3DAssets: (linkedEquipment?.model3DAssets || []).filter(
      (a) =>
        !pkg.selectedEquipmentData?.selected3DAssetIds.length ||
        a.id === 'default-procedural-3d' ||
        pkg.selectedEquipmentData.selected3DAssetIds.includes(a.id)
    ),
  };
}

export async function createScopedAppPackage(input: {
  existingId?: string;
  publicationCode?: string;
  slug?: string;
  scopeType: ScopedAppType;
  targetId: string;
  targetLabel: string;
  ownerId?: string;
  appName: string;
  shortName: string;
  subtitle?: string;
  description: string;
  accentColor: string;
  themeColor?: string;
  iconUrl?: string;
  bannerImageUrl?: string;
  selectedContentIds?: string[];
  selectedEquipmentData?: ScopedEquipmentDataSelection;
  allowedComponentIds?: string[];
  allowedAttachmentIds?: string[];
  allowedUserIds?: string[];
  enabledSections?: AppModuleSectionId[];
  externalLinks?: AppExternalLinkItem[];
  version?: number;
  published?: boolean;
  accessMode?: AppAccessMode;
  allowedRoles?: Array<UserRole | 'visitor'>;
  expiresAt?: string;
  accessCount?: number;
  lastAccessedAt?: string;
  createdBy: string;
}): Promise<ScopedAppPackage> {
  const cleanShortName = input.shortName.trim().slice(0, 12) || 'Lion App';
  const cleanAppName = input.appName.trim().slice(0, 80) || input.targetLabel;
  const cleanSlug = slugifyAppName(
    input.slug || cleanShortName || input.targetLabel || cleanAppName
  );
  const cleanIds = input.selectedContentIds?.filter(Boolean);
  const cleanEqData =
    input.scopeType === 'equipment' ? input.selectedEquipmentData : undefined;
  const shareUrl = buildAppExclusiveUrl(cleanSlug);
  const publicationCode =
    input.publicationCode && /^APP_[A-Z0-9_-]{2,40}$/i.test(input.publicationCode)
      ? input.publicationCode.toUpperCase()
      : generatePublicationCode(cleanShortName || input.targetLabel, 1);

  const qrCodeImage = await generateQrCodeDataUrl(shareUrl);
  const now = new Date().toISOString();

  return {
    id: input.existingId || `app-${input.scopeType}-${Date.now()}`,
    publicationCode,
    slug: cleanSlug,
    scopeType: input.scopeType,
    targetId: input.targetId,
    targetLabel: input.targetLabel,
    ownerId: input.ownerId,
    appName: cleanAppName,
    shortName: cleanShortName,
    subtitle: input.subtitle?.trim() || 'Technical Training Application',
    description: input.description.trim(),
    accentColor: input.accentColor || '#F28C28',
    themeColor: input.themeColor || '#101B2D',
    iconUrl: input.iconUrl,
    bannerImageUrl: input.bannerImageUrl || input.iconUrl,
    selectedContentIds: cleanIds,
    selectedEquipmentData: cleanEqData,
    allowedComponentIds: input.allowedComponentIds,
    allowedAttachmentIds: input.allowedAttachmentIds,
    allowedUserIds: input.allowedUserIds,
    enabledSections:
      input.enabledSections && input.enabledSections.length > 0
        ? input.enabledSections
        : ALL_APP_SECTIONS,
    externalLinks: input.externalLinks || [],
    version: typeof input.version === 'number' && input.version > 0 ? input.version : 1,
    published: typeof input.published === 'boolean' ? input.published : true,
    accessMode: input.accessMode || 'public',
    allowedRoles:
      input.allowedRoles && input.allowedRoles.length > 0
        ? input.allowedRoles
        : ['admin', 'instructor', 'user', 'student', 'visitor'],
    expiresAt: input.expiresAt || undefined,
    accessCount: typeof input.accessCount === 'number' ? input.accessCount : 0,
    lastAccessedAt: input.lastAccessedAt,
    librarySyncVersion: now,
    shareUrl,
    qrCodeImage,
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

export async function ensureDefaultEx1200PrototypeApp(params: {
  existingApps: ScopedAppPackage[];
  equipmentList: EquipmentModel[];
  contents: TrainingContent[];
}): Promise<ScopedAppPackage[]> {
  try {
    if (localStorage.getItem(EX1200_DISMISSED_KEY) === '1') {
      return params.existingApps;
    }
  } catch {
    // ignore storage access issues
  }

  const hasEx1200 = params.existingApps.some(
    (a) =>
      a.id === 'app-prototype-ex1200-7' ||
      a.slug === 'ex1200-7' ||
      a.targetId === 'eq-hitachi-ex1200-7'
  );
  if (hasEx1200) return params.existingApps;

  const ex1200 =
    params.equipmentList.find(
      (e) =>
        e.id === 'eq-hitachi-ex1200-7' ||
        e.model.toLowerCase().includes('ex1200-7')
    ) || params.equipmentList[0];

  if (!ex1200) return params.existingApps;

  const matchingContents = params.contents
    .filter(
      (c) =>
        !c.hidden &&
        c.equipmentModel.trim().toLowerCase() === ex1200.model.trim().toLowerCase()
    )
    .map((c) => c.id);

  const proto = await createScopedAppPackage({
    existingId: 'app-prototype-ex1200-7',
    slug: 'ex1200-7',
    scopeType: 'equipment',
    targetId: ex1200.id,
    targetLabel: `${ex1200.manufacturer} ${ex1200.model}`,
    appName: `${ex1200.manufacturer} ${ex1200.model}`,
    shortName: 'EX1200-7',
    subtitle: 'Technical Training Application',
    description:
      'Aplicativo técnico individual da escavadeira Hitachi EX1200-7 com modelo 3D, manuais, diagramas hidráulicos e elétricos, vídeos, realidade aumentada e avaliações.',
    accentColor: '#F28C28',
    themeColor: '#101B2D',
    iconUrl: ex1200.image,
    bannerImageUrl: ex1200.image,
    selectedContentIds: matchingContents,
    selectedEquipmentData: buildDefaultEquipmentDataSelection(ex1200),
    enabledSections: ALL_APP_SECTIONS,
    version: 1,
    published: true,
    accessMode: 'public',
    allowedRoles: ['admin', 'instructor', 'student', 'visitor'],
    createdBy: 'Sistema (Protótipo Padrão)',
  });

  const merged = [proto, ...params.existingApps];
  saveScopedAppsLocal(merged);
  return merged;
}

export function markEx1200PrototypeDismissed(appId: string, slug?: string): void {
  if (appId === 'app-prototype-ex1200-7' || slug === 'ex1200-7') {
    try {
      localStorage.setItem(EX1200_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  }
}

export async function persistAppToServer(pkg: ScopedAppPackage): Promise<ScopedAppPackage> {
  const res = await fetch('/api/apps', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(pkg),
  });
  const data = await parseJsonResponseSafe<{ ok?: boolean; app?: ScopedAppPackage; error?: string }>(
    res,
    'Erro ao salvar aplicativo no servidor.'
  );
  if (!res.ok || !data.app) {
    throw new Error(data.error || `Falha ao salvar aplicativo no servidor (HTTP ${res.status}).`);
  }
  return normalizeScopedApp(data.app);
}

export async function deleteAppFromServer(appId: string): Promise<void> {
  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    const data = await parseJsonResponseSafe<{ error?: string }>(
      res,
      'Erro ao excluir aplicativo no servidor.'
    );
    throw new Error(data.error || `Falha ao excluir aplicativo (HTTP ${res.status}).`);
  }
}

export async function fetchPublicVisitorApps(): Promise<{
  ok: boolean;
  apps: PublicVisitorAppSummary[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/public/apps', {
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    const data = await parseJsonResponseSafe<{
      ok?: boolean;
      apps?: PublicVisitorAppSummary[];
      error?: string;
    }>(res, 'Falha ao carregar aplicativos publicados.');
    if (!res.ok) {
      return {
        ok: false,
        apps: [],
        error: data.error || `Erro HTTP ${res.status} ao carregar aplicativos publicados.`,
      };
    }
    return {
      ok: true,
      apps: Array.isArray(data.apps) ? data.apps : [],
    };
  } catch (err) {
    return {
      ok: false,
      apps: [],
      error: err instanceof Error ? err.message : 'Sem conexão para listar aplicativos publicados.',
    };
  }
}

export async function fetchAppsFromServer(): Promise<{
  apps: ScopedAppPackage[];
  accessLogs: AppAccessLogEntry[];
  deletedIds: string[];
} | null> {
  try {
    const res = await fetch('/api/apps', {
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = await parseJsonResponseSafe<{
      apps?: ScopedAppPackage[];
      accessLogs?: AppAccessLogEntry[];
      deletedIds?: string[];
    }>(res);
    return {
      apps: Array.isArray(data.apps) ? data.apps.map((a) => normalizeScopedApp(a)) : [],
      accessLogs: Array.isArray(data.accessLogs) ? data.accessLogs : [],
      deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    };
  } catch {
    return null;
  }
}

export interface IsolatedAppBundleResponse {
  ok: boolean;
  bundle?: IsolatedAppBundle;
  code?: 'APP_NOT_FOUND' | 'APP_REVOKED' | 'APP_EXPIRED' | 'SCOPE_VIOLATION' | 'AUTH_REQUIRED' | 'ACCESS_DENIED' | 'ROLE_DENIED' | 'TARGET_NOT_FOUND';
  appName?: string;
  publicationCode?: string;
  error?: string;
}

export async function fetchIsolatedAppBundle(
  slugOrId: string,
  options: {
    preview?: boolean;
    tamperParams?: {
      equipmentId?: string;
      equipment?: string;
      targetId?: string;
      categoryId?: string;
      contentId?: string;
    };
  } = {}
): Promise<IsolatedAppBundleResponse> {
  try {
    const query = new URLSearchParams();
    if (options.preview) query.set('preview', '1');
    if (options.tamperParams) {
      for (const [k, v] of Object.entries(options.tamperParams)) {
        if (v && v.trim()) query.set(k, v.trim());
      }
    }
    const headers = buildAuthHeaders();
    const qs = query.toString();
    const res = await fetch(
      `/api/public/apps/${encodeURIComponent(slugOrId)}/bundle${qs ? `?${qs}` : ''}`,
      { credentials: 'include', headers }
    );
    const data = await parseJsonResponseSafe<
      Partial<IsolatedAppBundle> & {
        code?: IsolatedAppBundleResponse['code'];
        appName?: string;
        publicationCode?: string;
        error?: string;
      }
    >(res, 'Falha ao carregar pacote isolado do aplicativo.');

    if (!res.ok || !data.app) {
      return {
        ok: false,
        code: data.code || (res.status === 401 ? 'AUTH_REQUIRED' : res.status === 404 ? 'APP_NOT_FOUND' : 'ACCESS_DENIED'),
        appName: data.appName,
        publicationCode: data.publicationCode,
        error: data.error || `Acesso não autorizado (HTTP ${res.status}).`,
      };
    }

    const normalizedApp = normalizeScopedApp(data.app);
    if (data.appScopeToken) {
      setAppScopeToken(normalizedApp.id, data.appScopeToken);
    }

    return {
      ok: true,
      bundle: {
        app: normalizedApp,
        equipment: data.equipment ?? null,
        categories: Array.isArray(data.categories) ? data.categories : [],
        contents: Array.isArray(data.contents) ? data.contents : [],
        appScopeToken: data.appScopeToken || '',
        serverTime: data.serverTime || new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Sem conexão com o servidor para validar o aplicativo.',
    };
  }
}

export function detectClientDeviceCategory(): 'Android' | 'iOS' | 'Desktop' {
  if (typeof navigator === 'undefined') return 'Desktop';
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/i.test(ua)) return 'iOS';
  if (/Android/i.test(ua)) return 'Android';
  return 'Desktop';
}

export async function recordAppAccessOnServer(params: {
  appId: string;
  appName: string;
  userRole: UserRole | 'visitor';
  actorName: string;
}): Promise<AppAccessLogEntry | null> {
  const deviceType = detectClientDeviceCategory();
  const entry: AppAccessLogEntry = {
    id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    appId: params.appId,
    appName: params.appName,
    deviceType,
    userRole: params.userRole,
    actorName: params.actorName,
    accessedAt: new Date().toISOString(),
  };

  const existing = loadAppAccessLogsLocal();
  saveAppAccessLogsLocal([entry, ...existing]);

  try {
    const res = await fetch(`/api/apps/${encodeURIComponent(params.appId)}/track`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(entry),
    });
    if (res.ok) {
      const data = await parseJsonResponseSafe<{ log?: AppAccessLogEntry }>(res);
      return data.log || entry;
    }
  } catch {
    // ignore offline error
  }
  return entry;
}
