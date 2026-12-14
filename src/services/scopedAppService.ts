import {
  ALL_EQUIPMENT_PUBLICATION_FIELDS,
  AppAccessLogEntry,
  AppAccessMode,
  AppExternalLinkItem,
  AppModel3DLibraryConfig,
  AppModuleSectionId,
  EquipmentModel,
  EquipmentPublicationFieldKey,
  EquipmentPublicationSections,
  EquipmentSpecFieldKey,
  IsolatedAppBundle,
  Model3DLibraryConnectionStatus,
  Model3DLibrarySourceType,
  PublicationStatus,
  PublicVisitorAppSummary,
  RemoteModel3DItem,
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
import {
  getIsolatedAppBundleLocal,
  saveIsolatedAppBundleLocal,
} from '../db/indexedDb';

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

export const EQUIPMENT_PUBLICATION_FIELD_META: Array<{
  key: EquipmentPublicationFieldKey;
  label: string;
  hint: string;
}> = [
  { key: 'mainImage', label: 'Imagem principal', hint: 'Foto principal cadastrada do equipamento' },
  { key: 'model3d', label: 'Modelo 3D', hint: 'Arquivos GLB / GLTF / STL / OBJ selecionados' },
  { key: 'generalInfo', label: 'Informações gerais', hint: 'Descrição técnica e notas operacionais' },
  { key: 'technicalSpecs', label: 'Especificações técnicas', hint: 'Peso, potência, caçamba/carga e pressão' },
  { key: 'engine', label: 'Motor', hint: 'Dados reais cadastrados do conjunto motriz' },
  { key: 'hydraulicSystem', label: 'Sistema hidráulico', hint: 'Bombas, vazão, pressões e circuitos' },
  { key: 'electricalSystem', label: 'Sistema elétrico', hint: 'Tensão, alternador, chicotes e módulos' },
  { key: 'coolingSystem', label: 'Sistema de arrefecimento', hint: 'Radiadores, ventilação e fluidos' },
  { key: 'undercarriage', label: 'Material rodante', hint: 'Esteiras, sapatas, roletes ou chassi' },
  { key: 'components', label: 'Componentes', hint: 'Peças selecionadas, dados técnicos e anexos' },
  { key: 'diagrams', label: 'Diagramas', hint: 'Diagramas hidráulicos e elétricos liberados' },
  { key: 'manuals', label: 'Manuais técnicos', hint: 'Manuais PDF e catálogos selecionados' },
  { key: 'videos', label: 'Vídeos', hint: 'Vídeos técnicos vinculados ao equipamento' },
  { key: 'inspectionProcedures', label: 'Procedimentos de inspeção', hint: 'Checklists e rotinas de inspeção' },
  { key: 'trainingContents', label: 'Conteúdos de treinamento', hint: 'Módulos, falhas, roteiros e conteúdos gerais' },
  { key: 'externalLinks', label: 'Links externos', hint: 'Links adicionais explicitamente publicados' },
  { key: 'imageGallery', label: 'Galeria de imagens', hint: 'Fotos de referência e ângulos adicionais' },
];

export function buildEmptyPublicationSections(): EquipmentPublicationSections {
  return {
    mainImage: false,
    model3d: false,
    generalInfo: false,
    technicalSpecs: false,
    engine: false,
    hydraulicSystem: false,
    electricalSystem: false,
    coolingSystem: false,
    undercarriage: false,
    components: false,
    diagrams: false,
    manuals: false,
    videos: false,
    inspectionProcedures: false,
    trainingContents: false,
    externalLinks: false,
    imageGallery: false,
  };
}

export function normalizePublicationSectionsClient(
  raw?: Partial<EquipmentPublicationSections> | null,
  legacy?: {
    selectedEquipmentData?: ScopedEquipmentDataSelection;
    enabledSections?: AppModuleSectionId[];
    allowedComponentIds?: string[];
  }
): EquipmentPublicationSections {
  if (raw && typeof raw === 'object') {
    const out = buildEmptyPublicationSections();
    for (const k of ALL_EQUIPMENT_PUBLICATION_FIELDS) {
      out[k] = Boolean(raw[k]);
    }
    return out;
  }
  const enabled = new Set(legacy?.enabledSections || ALL_APP_SECTIONS);
  const eqData = legacy?.selectedEquipmentData;
  return {
    mainImage: eqData ? eqData.includePhoto : true,
    model3d: (eqData ? eqData.include3DModel : true) && enabled.has('model3d'),
    generalInfo: eqData ? eqData.includeDescription : true,
    technicalSpecs: eqData ? eqData.specFields.length > 0 : true,
    engine: false,
    hydraulicSystem: false,
    electricalSystem: false,
    coolingSystem: false,
    undercarriage: false,
    components: !legacy?.allowedComponentIds || legacy.allowedComponentIds.length > 0,
    diagrams: enabled.has('diagrams'),
    manuals: enabled.has('manuals'),
    videos: enabled.has('videos'),
    inspectionProcedures: enabled.has('assessments') || enabled.has('trainings'),
    trainingContents: enabled.has('trainings') || enabled.has('library'),
    externalLinks: enabled.has('links'),
    imageGallery: false,
  };
}

export function normalizeSectionOrderClient(
  rawOrder?: EquipmentPublicationFieldKey[] | null
): EquipmentPublicationFieldKey[] {
  const valid = new Set<string>(ALL_EQUIPMENT_PUBLICATION_FIELDS);
  const out: EquipmentPublicationFieldKey[] = [];
  if (Array.isArray(rawOrder)) {
    for (const item of rawOrder) {
      if (valid.has(item) && !out.includes(item)) {
        out.push(item);
      }
    }
  }
  for (const k of ALL_EQUIPMENT_PUBLICATION_FIELDS) {
    if (!out.includes(k)) out.push(k);
  }
  return out;
}

export function deriveAppModuleSectionsFromPublication(
  pub: EquipmentPublicationSections
): AppModuleSectionId[] {
  const out: AppModuleSectionId[] = [];
  if (pub.model3d) out.push('model3d');
  if (pub.manuals) out.push('manuals');
  if (pub.diagrams) out.push('diagrams');
  if (pub.trainingContents || pub.inspectionProcedures) out.push('trainings');
  if (pub.videos) out.push('videos');
  if (pub.externalLinks) out.push('links');
  if (pub.inspectionProcedures) out.push('assessments');
  if (pub.manuals || pub.diagrams || pub.trainingContents || pub.videos || pub.inspectionProcedures) {
    out.push('library');
  }
  return out;
}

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

  const normalizedAccessMode: AppAccessMode = 'public';

  const normalizedSections = normalizePublicationSectionsClient(pkg.publicationSections, {
    selectedEquipmentData: pkg.selectedEquipmentData,
    enabledSections: pkg.enabledSections,
    allowedComponentIds: pkg.allowedComponentIds,
  });

  const resolvedPublished = typeof pkg.published === 'boolean' ? pkg.published : true;
  const publicationStatus: PublicationStatus =
    pkg.publicationStatus || (resolvedPublished ? 'published' : 'draft');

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
    subtitle: pkg.subtitle || 'Aplicativo Técnico Individual',
    description: pkg.description || '',
    accentColor: pkg.accentColor || '#F28C28',
    themeColor: pkg.themeColor || '#101B2D',
    iconUrl: pkg.iconUrl,
    bannerImageUrl: pkg.bannerImageUrl,
    selectedContentIds: pkg.selectedContentIds,
    selectedEquipmentData: pkg.selectedEquipmentData,
    publicationSections: normalizedSections,
    sectionOrder: normalizeSectionOrderClient(pkg.sectionOrder),
    allowedComponentIds: pkg.allowedComponentIds,
    allowedAttachmentIds: pkg.allowedAttachmentIds,
    selectedGalleryIds: pkg.selectedGalleryIds,
    allowedUserIds: pkg.allowedUserIds,
    enabledSections:
      pkg.enabledSections && pkg.enabledSections.length > 0
        ? pkg.enabledSections
        : deriveAppModuleSectionsFromPublication(normalizedSections),
    externalLinks: Array.isArray(pkg.externalLinks) ? pkg.externalLinks : [],
    model3DLibraryConfig: pkg.model3DLibraryConfig
      ? {
          libraryName: pkg.model3DLibraryConfig.libraryName || `Biblioteca 3D · ${targetLabel}`,
          equipmentId: pkg.model3DLibraryConfig.equipmentId || pkg.targetId || '',
          sourceUrl: pkg.model3DLibraryConfig.sourceUrl || '',
          sourceType: pkg.model3DLibraryConfig.sourceType || 'auto',
          description: pkg.model3DLibraryConfig.description,
          connectionStatus: pkg.model3DLibraryConfig.connectionStatus || 'untested',
          lastSyncAt: pkg.model3DLibraryConfig.lastSyncAt,
          lastSyncCount: pkg.model3DLibraryConfig.lastSyncCount,
          lastError: pkg.model3DLibraryConfig.lastError,
        }
      : undefined,
    version: typeof pkg.version === 'number' && pkg.version > 0 ? pkg.version : 1,
    publishedVersion: typeof pkg.publishedVersion === 'number' ? pkg.publishedVersion : undefined,
    publishedAt: pkg.publishedAt,
    lastEditedAt: pkg.lastEditedAt,
    publicationStatus,
    hasUnpublishedChanges: Boolean(pkg.hasUnpublishedChanges),
    publishedSnapshot: pkg.publishedSnapshot,
    published: resolvedPublished,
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
  return `${origin}/equipment/${encodeURIComponent(cleanSlug)}`;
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

function isMeaningfulClientValue(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !/^(n[aã]o\s*(informad[oa]|cadastrad[oa])|n\/a|-|none)$/i.test(trimmed);
}

function contentMatchesPublicationSectionsClient(
  content: TrainingContent,
  pubSections: EquipmentPublicationSections
): boolean {
  const catId = String(content.categoryId || '').toLowerCase();
  const catName = String(content.categoryName || '').toLowerCase();
  const title = String(content.title || '').toLowerCase();

  const isDiagram =
    catId === 'cat-diagramas' ||
    /diagrama|esquema|blueprint|schematic/.test(catName) ||
    /diagrama|esquema|schematic/.test(title);
  if (isDiagram) return pubSections.diagrams;

  const isManual =
    catId === 'cat-manuais' || /manual|cat[aá]logo|catalogo/.test(catName);
  if (isManual) return pubSections.manuals;

  const isInspection =
    catId === 'cat-inspecao' || /inspe[cç][aã]o|checklist|preventiva/.test(catName);
  if (isInspection) return pubSections.inspectionProcedures;

  const isVideoOnly =
    catId === 'cat-videos' ||
    (Boolean(content.videoUrl) &&
      !String(content.url || '').trim() &&
      (!Array.isArray(content.attachments) || content.attachments.length === 0));
  if (isVideoOnly) return pubSections.videos;

  if (catId === 'cat-hidraulica' || /hidr[aá]ulic/.test(catName)) {
    return pubSections.hydraulicSystem || pubSections.trainingContents || pubSections.diagrams;
  }
  if (catId === 'cat-eletrica' || /el[eé]tric/.test(catName)) {
    return pubSections.electricalSystem || pubSections.trainingContents || pubSections.diagrams;
  }
  if (catId === 'cat-operacao' || catId === 'cat-manutencao' || catId === 'cat-treinamentos') {
    return pubSections.trainingContents || pubSections.manuals || pubSections.inspectionProcedures;
  }

  return (
    pubSections.trainingContents ||
    pubSections.manuals ||
    pubSections.diagrams ||
    pubSections.videos ||
    pubSections.inspectionProcedures
  );
}

export function filterEquipmentByPublicationConfig(
  rawEq: EquipmentModel | null,
  pkg: ScopedAppPackage
): EquipmentModel | null {
  if (!rawEq) return null;
  const pubSections = normalizePublicationSectionsClient(pkg.publicationSections, {
    selectedEquipmentData: pkg.selectedEquipmentData,
    enabledSections: pkg.enabledSections,
    allowedComponentIds: pkg.allowedComponentIds,
  });
  const eqData = pkg.selectedEquipmentData;
  const allowedSpecFields = new Set<EquipmentSpecFieldKey>(
    pubSections.technicalSpecs
      ? Array.isArray(eqData?.specFields)
        ? eqData.specFields
        : ['operatingWeight', 'enginePower', 'bucketOrPayload', 'hydraulicPressure']
      : []
  );

  const rawSubs = rawEq.subsystems || {};
  const nextSubs = {
    generalInfo:
      pubSections.generalInfo && isMeaningfulClientValue(rawSubs.generalInfo)
        ? rawSubs.generalInfo!.trim()
        : '',
    engine:
      pubSections.engine && isMeaningfulClientValue(rawSubs.engine)
        ? rawSubs.engine!.trim()
        : '',
    hydraulicSystem:
      pubSections.hydraulicSystem && isMeaningfulClientValue(rawSubs.hydraulicSystem)
        ? rawSubs.hydraulicSystem!.trim()
        : '',
    electricalSystem:
      pubSections.electricalSystem && isMeaningfulClientValue(rawSubs.electricalSystem)
        ? rawSubs.electricalSystem!.trim()
        : '',
    coolingSystem:
      pubSections.coolingSystem && isMeaningfulClientValue(rawSubs.coolingSystem)
        ? rawSubs.coolingSystem!.trim()
        : '',
    undercarriage:
      pubSections.undercarriage && isMeaningfulClientValue(rawSubs.undercarriage)
        ? rawSubs.undercarriage!.trim()
        : '',
    inspectionProcedures:
      pubSections.inspectionProcedures && isMeaningfulClientValue(rawSubs.inspectionProcedures)
        ? rawSubs.inspectionProcedures!.trim()
        : '',
  };

  const selectedGallerySet = Array.isArray(pkg.selectedGalleryIds)
    ? new Set(pkg.selectedGalleryIds)
    : null;
  const nextGallery = pubSections.imageGallery
    ? (rawEq.galleryImages || []).filter(
        (img) => !selectedGallerySet || selectedGallerySet.has(img.id)
      )
    : [];

  let nextAssets = Array.isArray(rawEq.model3DAssets) ? [...rawEq.model3DAssets] : [];
  if (!pubSections.model3d || eqData?.include3DModel === false) {
    nextAssets = [];
  } else if (Array.isArray(eqData?.selected3DAssetIds)) {
    const allowedAssetSet = new Set(eqData.selected3DAssetIds);
    nextAssets = nextAssets.filter((a) => allowedAssetSet.has(a.id));
  } else {
    nextAssets = nextAssets.filter((a) => a.id !== 'default-procedural-3d');
  }

  const allowedComponentIds = Array.isArray(pkg.allowedComponentIds)
    ? new Set(pkg.allowedComponentIds)
    : null;
  const allowedAttachmentIds = Array.isArray(pkg.allowedAttachmentIds)
    ? new Set(pkg.allowedAttachmentIds)
    : null;

  let nextTrainingProject = rawEq.trainingProject
    ? { ...rawEq.trainingProject }
    : undefined;
  if (nextTrainingProject) {
    if (!pubSections.components) {
      nextTrainingProject.components = {};
      nextTrainingProject.annotations = [];
    } else {
      const nextComps: typeof nextTrainingProject.components = {};
      for (const [k, comp] of Object.entries(nextTrainingProject.components || {})) {
        if (!comp) continue;
        if (
          allowedComponentIds &&
          !allowedComponentIds.has(k) &&
          !allowedComponentIds.has(comp.componentId)
        ) {
          continue;
        }
        nextComps[k] = {
          ...comp,
          inspectionProcedures: pubSections.inspectionProcedures ? comp.inspectionProcedures : '',
          attachments: allowedAttachmentIds
            ? (comp.attachments || []).filter((att) => allowedAttachmentIds.has(att.id))
            : comp.attachments || [],
        };
      }
      nextTrainingProject.components = nextComps;
      if (allowedAttachmentIds && Array.isArray(nextTrainingProject.annotations)) {
        nextTrainingProject.annotations = nextTrainingProject.annotations.map((ann) => ({
          ...ann,
          attachments: (ann.attachments || []).filter((att) =>
            allowedAttachmentIds.has(att.id)
          ),
        }));
      }
    }

    if (!pubSections.trainingContents) {
      nextTrainingProject.guidedTrainings = [];
      nextTrainingProject.faultSimulations = [];
      nextTrainingProject.assessments = [];
    }
  }

  return {
    ...rawEq,
    image:
      pubSections.mainImage && eqData?.includePhoto !== false && isMeaningfulClientValue(rawEq.image)
        ? rawEq.image
        : '',
    description:
      pubSections.generalInfo &&
      eqData?.includeDescription !== false &&
      isMeaningfulClientValue(rawEq.description)
        ? rawEq.description
        : '',
    operatingWeight:
      allowedSpecFields.has('operatingWeight') && isMeaningfulClientValue(rawEq.operatingWeight)
        ? rawEq.operatingWeight.trim()
        : '',
    enginePower:
      allowedSpecFields.has('enginePower') && isMeaningfulClientValue(rawEq.enginePower)
        ? rawEq.enginePower.trim()
        : '',
    bucketOrPayload:
      allowedSpecFields.has('bucketOrPayload') && isMeaningfulClientValue(rawEq.bucketOrPayload)
        ? rawEq.bucketOrPayload.trim()
        : '',
    hydraulicPressure:
      allowedSpecFields.has('hydraulicPressure') &&
      isMeaningfulClientValue(rawEq.hydraulicPressure)
        ? rawEq.hydraulicPressure.trim()
        : '',
    subsystems: nextSubs,
    galleryImages: nextGallery,
    model3DAssets: nextAssets,
    active3DAssetId: nextAssets.some((a) => a.id === rawEq.active3DAssetId)
      ? rawEq.active3DAssetId
      : nextAssets[0]?.id,
    hideDefaultProceduralModel: nextAssets.length === 0 || !pubSections.model3d,
    scene3DImages: pubSections.model3d ? rawEq.scene3DImages || [] : [],
    trainingProject: nextTrainingProject,
  };
}

export function autoDiscoverAppResources(params: {
  pkg: ScopedAppPackage;
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  contents: TrainingContent[];
}) {
  const { pkg, equipmentList, contents } = params;
  const nonHidden = contents.filter((c) => !c.hidden);
  const pubSections = normalizePublicationSectionsClient(pkg.publicationSections, {
    selectedEquipmentData: pkg.selectedEquipmentData,
    enabledSections: pkg.enabledSections,
    allowedComponentIds: pkg.allowedComponentIds,
  });

  let rawLinkedEquipment: EquipmentModel | null = null;
  let allTargetContents: TrainingContent[] = [];

  if (pkg.scopeType === 'equipment') {
    rawLinkedEquipment =
      equipmentList.find((e) => e.id === pkg.targetId && !e.hidden) ||
      equipmentList.find(
        (e) =>
          `${e.manufacturer} ${e.model}`.toLowerCase() === pkg.targetLabel.toLowerCase()
      ) ||
      null;

    if (rawLinkedEquipment) {
      const m = rawLinkedEquipment.model.trim().toLowerCase();
      const mfg = rawLinkedEquipment.manufacturer.trim().toLowerCase();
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
      rawLinkedEquipment =
        equipmentList.find(
          (e) =>
            e.model.trim().toLowerCase() === first.equipmentModel.trim().toLowerCase() &&
            (!first.manufacturer.trim() ||
              e.manufacturer.trim().toLowerCase() === first.manufacturer.trim().toLowerCase())
        ) || null;
    }
  }

  const linkedEquipment = filterEquipmentByPublicationConfig(rawLinkedEquipment, pkg);

  const selectedSet = Array.isArray(pkg.selectedContentIds)
    ? new Set(pkg.selectedContentIds)
    : pkg.publicationSections
    ? new Set<string>()
    : null;
  const allowedAttachmentSet = Array.isArray(pkg.allowedAttachmentIds)
    ? new Set(pkg.allowedAttachmentIds)
    : null;

  const scopedContents = (
    selectedSet ? allTargetContents.filter((c) => selectedSet.has(c.id)) : allTargetContents
  )
    .filter((c) => contentMatchesPublicationSectionsClient(c, pubSections))
    .map((c) => ({
      ...c,
      videoUrl: pubSections.videos ? c.videoUrl : '',
      url: pubSections.externalLinks ? c.url : '',
      attachments: allowedAttachmentSet
        ? (c.attachments || []).filter((att) => allowedAttachmentSet.has(att.id))
        : c.attachments || [],
    }));

  const manuals = pubSections.manuals
    ? scopedContents.filter(
        (c) =>
          c.categoryId === 'cat-manuais' ||
          c.attachments.some((a) => a.kind === 'pdf') ||
          c.title.toLowerCase().includes('manual') ||
          /manual|cat[aá]logo/.test(c.categoryName.toLowerCase())
      )
    : [];

  const diagrams = pubSections.diagrams
    ? scopedContents.filter(
        (c) =>
          c.categoryId === 'cat-hidraulica' ||
          c.categoryId === 'cat-eletrica' ||
          c.categoryId === 'cat-diagramas' ||
          c.title.toLowerCase().includes('diagrama') ||
          c.title.toLowerCase().includes('esquema') ||
          c.title.toLowerCase().includes('circuito') ||
          /diagrama|esquema/.test(c.categoryName.toLowerCase())
      )
    : [];

  const videos = pubSections.videos
    ? scopedContents.filter(
        (c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl?.trim())
      )
    : [];

  const inspections = pubSections.inspectionProcedures
    ? scopedContents.filter(
        (c) =>
          c.categoryId === 'cat-inspecao' ||
          /inspe[cç][aã]o|checklist|preventiva/.test(c.categoryName.toLowerCase()) ||
          c.title.toLowerCase().includes('inspeção') ||
          c.title.toLowerCase().includes('checklist')
      )
    : [];

  const trainings = pubSections.trainingContents
    ? scopedContents.filter(
        (c) =>
          c.categoryId === 'cat-diagnostico' ||
          c.categoryId === 'cat-seguranca' ||
          c.categoryId === 'cat-motores' ||
          c.categoryId === 'cat-operacao' ||
          c.categoryId === 'cat-manutencao' ||
          c.categoryId === 'cat-treinamentos' ||
          c.title.toLowerCase().includes('treinamento') ||
          c.title.toLowerCase().includes('manutenção') ||
          c.title.toLowerCase().includes('operação') ||
          (!manuals.some((m) => m.id === c.id) &&
            !diagrams.some((d) => d.id === c.id) &&
            !videos.some((v) => v.id === c.id) &&
            !inspections.some((i) => i.id === c.id))
      )
    : [];

  const linksFromContents = pubSections.externalLinks
    ? scopedContents.filter((c) => Boolean(c.url?.trim()))
    : [];

  return {
    pubSections,
    linkedEquipment,
    allTargetContents,
    scopedContents,
    manuals,
    diagrams,
    videos,
    inspections,
    trainings,
    linksFromContents,
    guidedTrainings: pubSections.trainingContents
      ? linkedEquipment?.trainingProject?.guidedTrainings || []
      : [],
    faultSimulations: pubSections.trainingContents
      ? linkedEquipment?.trainingProject?.faultSimulations || []
      : [],
    assessments: pubSections.trainingContents
      ? linkedEquipment?.trainingProject?.assessments || []
      : [],
    model3DAssets: linkedEquipment?.model3DAssets || [],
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
  publicationSections?: EquipmentPublicationSections;
  sectionOrder?: EquipmentPublicationFieldKey[];
  allowedComponentIds?: string[];
  allowedAttachmentIds?: string[];
  selectedGalleryIds?: string[];
  allowedUserIds?: string[];
  enabledSections?: AppModuleSectionId[];
  externalLinks?: AppExternalLinkItem[];
  model3DLibraryConfig?: AppModel3DLibraryConfig;
  version?: number;
  published?: boolean;
  publicationStatus?: PublicationStatus;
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
  const normalizedPubSections = normalizePublicationSectionsClient(input.publicationSections, {
    selectedEquipmentData: cleanEqData,
    enabledSections: input.enabledSections,
    allowedComponentIds: input.allowedComponentIds,
  });
  const isPub = typeof input.published === 'boolean' ? input.published : true;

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
    subtitle: input.subtitle?.trim() || 'Aplicativo Técnico Individual',
    description: input.description.trim(),
    accentColor: input.accentColor || '#F28C28',
    themeColor: input.themeColor || '#101B2D',
    iconUrl: input.iconUrl,
    bannerImageUrl: normalizedPubSections.mainImage
      ? (input.bannerImageUrl || input.iconUrl)
      : '',
    selectedContentIds: cleanIds,
    selectedEquipmentData: cleanEqData,
    publicationSections: normalizedPubSections,
    sectionOrder: normalizeSectionOrderClient(input.sectionOrder),
    allowedComponentIds: input.allowedComponentIds,
    allowedAttachmentIds: input.allowedAttachmentIds,
    selectedGalleryIds: input.selectedGalleryIds,
    allowedUserIds: input.allowedUserIds,
    enabledSections:
      input.enabledSections && input.enabledSections.length > 0
        ? input.enabledSections
        : deriveAppModuleSectionsFromPublication(normalizedPubSections),
    externalLinks: input.externalLinks || [],
    model3DLibraryConfig: input.model3DLibraryConfig
      ? {
          ...input.model3DLibraryConfig,
          equipmentId: input.model3DLibraryConfig.equipmentId || input.targetId,
        }
      : undefined,
    version: typeof input.version === 'number' && input.version > 0 ? input.version : 1,
    published: isPub,
    publicationStatus: input.publicationStatus || (isPub ? 'published' : 'draft'),
    accessMode: 'public',
    allowedRoles: ['admin', 'instructor', 'user', 'student', 'visitor'],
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

export async function persistAppToServer(
  pkg: ScopedAppPackage,
  saveMode: 'draft' | 'publish' = pkg.published ? 'publish' : 'draft'
): Promise<ScopedAppPackage> {
  const res = await fetch('/api/apps', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ...pkg, saveMode }),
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

export async function mutateAppPublicationStatus(
  appId: string,
  action: 'publish' | 'unpublish' | 'reactivate' | 'revoke'
): Promise<ScopedAppPackage> {
  const sendMutation = async () =>
    fetch(`/api/apps/${encodeURIComponent(appId)}/${action}`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    });

  let res = await sendMutation();

  // If the server restarted or app only existed in localStorage, sync it once and retry
  if (res.status === 404) {
    const localMatch = loadScopedAppsLocal().find(
      (a) => a.id === appId || a.slug === appId
    );
    if (localMatch) {
      try {
        await persistAppToServer(
          localMatch,
          action === 'publish' || action === 'reactivate' ? 'publish' : 'draft'
        );
        res = await sendMutation();
      } catch {
        // Proceed to parse original/latest response cleanly
      }
    }
  }

  const data = await parseJsonResponseSafe<{ ok?: boolean; app?: ScopedAppPackage; error?: string }>(
    res,
    'Erro ao alterar estado de publicação do aplicativo.'
  );
  if (!res.ok || !data.app) {
    throw new Error(data.error || `Falha na ação de publicação (HTTP ${res.status}).`);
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
  fromOfflineCache?: boolean;
  code?:
    | 'APP_NOT_FOUND'
    | 'APP_DRAFT'
    | 'APP_REVOKED'
    | 'APP_EXPIRED'
    | 'SCOPE_VIOLATION'
    | 'AUTH_REQUIRED'
    | 'ACCESS_DENIED'
    | 'ROLE_DENIED'
    | 'TARGET_NOT_FOUND';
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
      `/api/public/equipment/${encodeURIComponent(slugOrId)}${qs ? `?${qs}` : ''}`,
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

    const bundle: IsolatedAppBundle = {
      app: normalizedApp,
      equipment: data.equipment ?? null,
      categories: Array.isArray(data.categories) ? data.categories : [],
      contents: Array.isArray(data.contents) ? data.contents : [],
      appScopeToken: data.appScopeToken || '',
      serverTime: data.serverTime || new Date().toISOString(),
    };

    // Non-destructive local cache for offline field operation (preserves assets3dBlob and offlineCache)
    if (!options.preview && !options.tamperParams) {
      saveIsolatedAppBundleLocal(normalizedApp.slug, normalizedApp.id, bundle).catch(() => {});
    }

    return {
      ok: true,
      bundle,
      fromOfflineCache: false,
    };
  } catch (err) {
    if (!options.preview && !options.tamperParams) {
      try {
        const cached = await getIsolatedAppBundleLocal<IsolatedAppBundle>(slugOrId);
        if (cached && cached.app) {
          const normalizedApp = normalizeScopedApp(cached.app);
          if (cached.appScopeToken) {
            setAppScopeToken(normalizedApp.id, cached.appScopeToken);
          }
          return {
            ok: true,
            bundle: {
              ...cached,
              app: normalizedApp,
            },
            fromOfflineCache: true,
          };
        }
      } catch {
        // ignore IndexedDB fallback read failure
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Sem conexão com o servidor para carregar o aplicativo.',
    };
  }
}

export async function ensureAllEquipmentAppsOnServer(): Promise<{
  ok: boolean;
  createdCount: number;
  apps: ScopedAppPackage[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/apps/ensure-equipment-apps', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    });
    const data = await parseJsonResponseSafe<{
      ok?: boolean;
      createdCount?: number;
      apps?: ScopedAppPackage[];
      error?: string;
    }>(res, 'Erro ao gerar aplicativos individuais.');
    if (!res.ok) {
      return {
        ok: false,
        createdCount: 0,
        apps: loadScopedAppsLocal(),
        error: data.error || `Erro HTTP ${res.status}`,
      };
    }
    const normalized = Array.isArray(data.apps) ? data.apps.map(normalizeScopedApp) : loadScopedAppsLocal();
    saveScopedAppsLocal(normalized);
    return {
      ok: true,
      createdCount: typeof data.createdCount === 'number' ? data.createdCount : 0,
      apps: normalized,
    };
  } catch (err) {
    return {
      ok: false,
      createdCount: 0,
      apps: loadScopedAppsLocal(),
      error: err instanceof Error ? err.message : 'Falha de rede ao gerar aplicativos.',
    };
  }
}

export async function downloadEquipmentAndroidProject(
  slugOrId: string,
  modelLabel: string,
  useAdminEndpoint = false
): Promise<{ ok: boolean; fileName?: string; apkTarget?: string; error?: string }> {
  try {
    const url = useAdminEndpoint
      ? `/api/apps/${encodeURIComponent(slugOrId)}/android-project`
      : `/api/public/equipment/${encodeURIComponent(slugOrId)}/android-project`;
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: useAdminEndpoint ? buildAuthHeaders() : undefined,
    });
    if (!res.ok) {
      const errData = await parseJsonResponseSafe<{ error?: string }>(
        res,
        `Falha ao gerar pacote Android (${res.status}).`
      );
      return {
        ok: false,
        error: errData.error || `Erro HTTP ${res.status} ao gerar pacote Android APK.`,
      };
    }
    const blob = await res.blob();
    const apkTarget = res.headers.get('X-Lion-APK-Target') || `Lion_${modelLabel || 'Equipamento'}.apk`;
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="?([^"]+)"?/i);
    const fallbackName = `Lion_${(modelLabel || slugOrId).replace(/[^a-zA-Z0-9._-]+/g, '_')}_Android_APK_Project.zip`;
    const fileName = match?.[1] || fallbackName;

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

    return { ok: true, fileName, apkTarget };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao baixar pacote Android APK.',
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

export async function testApp3DLibraryUrl(params: {
  sourceUrl: string;
  sourceType?: Model3DLibrarySourceType;
  equipmentId?: string;
}): Promise<{
  ok: boolean;
  sourceType: Exclude<Model3DLibrarySourceType, 'auto'>;
  connectionStatus: Model3DLibraryConnectionStatus;
  models: RemoteModel3DItem[];
  checkedAt: string;
  errorCode?: string;
  error?: string;
}> {
  const res = await fetch('/api/models3d/remote-test', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonResponseSafe<{
    ok?: boolean;
    sourceType?: Exclude<Model3DLibrarySourceType, 'auto'>;
    connectionStatus?: Model3DLibraryConnectionStatus;
    models?: RemoteModel3DItem[];
    checkedAt?: string;
    errorCode?: string;
    error?: string;
  }>(res, 'Falha ao testar URL da biblioteca 3D.');
  return {
    ok: Boolean(res.ok && data.ok),
    sourceType: data.sourceType || 'json_manifest',
    connectionStatus: data.connectionStatus || (res.ok ? 'connected' : 'error'),
    models: Array.isArray(data.models) ? data.models : [],
    checkedAt: data.checkedAt || new Date().toISOString(),
    errorCode: data.errorCode,
    error: data.error || (!res.ok ? `Erro HTTP ${res.status} ao testar biblioteca 3D.` : undefined),
  };
}

export async function saveAppModel3DLibraryConfig(
  appId: string,
  config: AppModel3DLibraryConfig
): Promise<ScopedAppPackage> {
  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/model-library`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model3DLibraryConfig: config }),
  });
  const data = await parseJsonResponseSafe<{
    ok?: boolean;
    app?: ScopedAppPackage;
    error?: string;
  }>(res, 'Erro ao salvar URL da biblioteca 3D no servidor.');
  if (!res.ok || !data.app) {
    throw new Error(data.error || `Falha ao salvar URL 3D (HTTP ${res.status}).`);
  }
  const normalized = normalizeScopedApp(data.app);
  const localApps = loadScopedAppsLocal();
  const nextLocal = localApps.some((a) => a.id === normalized.id)
    ? localApps.map((a) => (a.id === normalized.id ? normalized : a))
    : [normalized, ...localApps];
  saveScopedAppsLocal(nextLocal);
  return normalized;
}
