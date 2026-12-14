import {
  CanonicalUserRole,
  ContentAccessLevel,
  InstructorPermissions,
  UserRole,
} from '../types/mining';

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:']);

export function normalizeUserRole(role?: string | null): CanonicalUserRole {
  if (role === 'admin') return 'admin';
  if (role === 'instructor') return 'instructor';
  return 'user';
}

export function canAccessCentralPlatform(role?: string | null): boolean {
  const norm = normalizeUserRole(role);
  return norm === 'admin';
}

export function canInstructorAccessEquipment(
  role: UserRole | string,
  equipmentId: string,
  instructorPermissions?: InstructorPermissions | null
): boolean {
  const norm = normalizeUserRole(role);
  if (norm === 'admin') return true;
  if (norm !== 'instructor') return false;
  if (!instructorPermissions) return true;
  if (instructorPermissions.allEquipmentAccess) return true;
  return instructorPermissions.allowedEquipmentIds.includes(equipmentId);
}

export function validateSafeUrl(rawUrl: string): { valid: boolean; normalized: string; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  if (/^(javascript|vbscript|data:text\/html)/i.test(trimmed)) {
    return { valid: false, normalized: '', reason: 'Protocolo bloqueado por política de segurança.' };
  }
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
      return { valid: false, normalized: '', reason: 'Apenas URLs HTTP ou HTTPS são permitidas.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, normalized: '', reason: 'URL inválida. Verifique o endereço informado.' };
  }
}

export function sanitizeTextInput(value: string, maxLength = 2000): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, maxLength).trim();
}

export interface RolePermissions {
  canAccessCentral: boolean;
  canCreateContent: boolean;
  canEditContent: boolean;
  canDeleteContent: boolean;
  canHideContent: boolean;
  canManageEquipment: boolean;
  canHideEquipment: boolean;
  canDeleteEquipment: boolean;
  canManageCategories: boolean;
  canHideCategory: boolean;
  canGenerateScopedApp: boolean;
  canManageAppBranding: boolean;
  canManageAllContent: boolean;
  canManageUsers: boolean;
  canControlSync: boolean;
  canExportPdf: boolean;
  canViewRestricted: boolean;
}

export function getRolePermissions(
  role: UserRole,
  instructorPermissions?: InstructorPermissions | null
): RolePermissions {
  const norm = normalizeUserRole(role);
  switch (norm) {
    case 'admin':
      return {
        canAccessCentral: true,
        canCreateContent: true,
        canEditContent: true,
        canDeleteContent: true,
        canHideContent: true,
        canManageEquipment: true,
        canHideEquipment: true,
        canDeleteEquipment: true,
        canManageCategories: true,
        canHideCategory: true,
        canGenerateScopedApp: true,
        canManageAppBranding: true,
        canManageAllContent: true,
        canManageUsers: true,
        canControlSync: true,
        canExportPdf: true,
        canViewRestricted: true,
      };
    case 'instructor': {
      return {
        canAccessCentral: false,
        canCreateContent: false,
        canEditContent: false,
        canDeleteContent: false,
        canHideContent: false,
        canManageEquipment: false,
        canHideEquipment: false,
        canDeleteEquipment: false,
        canManageCategories: false,
        canHideCategory: false,
        canGenerateScopedApp: false,
        canManageAppBranding: false,
        canManageAllContent: false,
        canManageUsers: false,
        canControlSync: false,
        canExportPdf: true,
        canViewRestricted: true,
      };
    }
    case 'user':
    default:
      return {
        canAccessCentral: false,
        canCreateContent: false,
        canEditContent: false,
        canDeleteContent: false,
        canHideContent: false,
        canManageEquipment: false,
        canHideEquipment: false,
        canDeleteEquipment: false,
        canManageCategories: false,
        canHideCategory: false,
        canGenerateScopedApp: false,
        canManageAppBranding: false,
        canManageAllContent: false,
        canManageUsers: false,
        canControlSync: false,
        canExportPdf: true,
        canViewRestricted: false,
      };
  }
}

export function canAccessContent(role: UserRole, accessLevel: ContentAccessLevel): boolean {
  if (accessLevel === 'public') return true;
  const norm = normalizeUserRole(role);
  return norm === 'admin' || norm === 'instructor';
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);
const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'video/mp4',
  'video/webm',
]);

const ALLOWED_3D_EXTENSIONS = ['.glb', '.gltf', '.stl', '.obj'];
const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.svg'];
const ALLOWED_ANY_EXTENSIONS = ['.pdf', '.txt', '.docx', '.xlsx', '.pptx', '.ppt', '.mp4', '.webm'];

export function openExternalLinkSafely(rawUrl: string): void {
  const check = validateSafeUrl(rawUrl);
  if (!check.valid || !check.normalized || typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = check.normalized;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function validateUploadedFile(
  file: File,
  expectedKind: 'image' | 'pdf' | '3d' | 'any'
): { ok: boolean; error?: string } {
  const maxBytes = 25 * 1024 * 1024;
  if (file.size <= 0) {
    return {
      ok: false,
      error: 'O arquivo selecionado está vazio (0 bytes).',
    };
  }
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `Arquivo (${sizeMb} MB) excede o limite de 25 MB por arquivo.`,
    };
  }
  const lower = file.name.toLowerCase();
  const isImageByTypeOrExt =
    ALLOWED_IMAGE_MIME.has(file.type) ||
    ALLOWED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));

  if (expectedKind === 'image' && !isImageByTypeOrExt) {
    return { ok: false, error: 'Formato de imagem não permitido. Utilize JPG, PNG, SVG ou WebP.' };
  }
  if (expectedKind === 'pdf' && file.type !== 'application/pdf' && !lower.endsWith('.pdf')) {
    return { ok: false, error: 'Selecione um arquivo PDF válido.' };
  }
  if (expectedKind === '3d') {
    const validExt = ALLOWED_3D_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!validExt) {
      return { ok: false, error: 'Formato 3D inválido. Utilize arquivos .GLB, .GLTF, .STL ou .OBJ (até 25 MB).' };
    }
    return { ok: true };
  }
  if (
    expectedKind === 'any' &&
    !isImageByTypeOrExt &&
    !ALLOWED_DOC_MIME.has(file.type) &&
    !ALLOWED_ANY_EXTENSIONS.some((ext) => lower.endsWith(ext))
  ) {
    return {
      ok: false,
      error: 'Tipo de arquivo não suportado. Use PDF, imagem, vídeo MP4/WebM ou apresentação PPTX.',
    };
  }
  return { ok: true };
}

export function validateLocal3DFile(
  file: { name: string; size: number },
  maxBytes = 100 * 1024 * 1024
): { ok: boolean; error?: string; format?: 'glb' | 'gltf' | 'stl' | 'obj' } {
  if (!file || !file.name) {
    return { ok: false, error: 'Nenhum arquivo selecionado.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'O arquivo selecionado está vazio (0 bytes).' };
  }
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `Arquivo (${sizeMb} MB) excede o limite local de ${maxMb} MB.`,
    };
  }
  const lower = file.name.trim().toLowerCase();
  if (lower.endsWith('.glb')) return { ok: true, format: 'glb' };
  if (lower.endsWith('.gltf')) return { ok: true, format: 'gltf' };
  if (lower.endsWith('.stl')) return { ok: true, format: 'stl' };
  if (lower.endsWith('.obj')) return { ok: true, format: 'obj' };
  return {
    ok: false,
    error: 'Formato 3D inválido. Utilize arquivos .GLB ou .GLTF (ou .STL / .OBJ).',
  };
}

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripDangerousJsonKeys<T>(input: T, depth = 0): T {
  if (depth > 16 || input === null || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousJsonKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
    clean[k] = stripDangerousJsonKeys(v, depth + 1);
  }
  return clean as T;
}

export async function parseJsonResponseSafe<T>(
  res: Response,
  fallbackError = 'Resposta inválida do servidor.'
): Promise<T> {
  const rawText = await res.text();
  if (!rawText.trim()) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status})`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error(
      res.ok
        ? fallbackError
        : `${fallbackError} (HTTP ${res.status})`
    );
  }
}

