import { Component3DMetadata } from '../types/mining';
import { DetectedComponentInfo } from '../components/ComponentInspectionDrawer';

export type QualityPreset = 'auto' | 'high' | 'medium' | 'low';

export interface ResolvedQualityConfig {
  preset: QualityPreset;
  dpr: number | [number, number];
  pixelRatioCap: number;
  shadows: boolean;
  antialias: boolean;
  label: string;
  description: string;
}

export function resolveQualityConfig(
  preset: QualityPreset,
  isSoftwareGl: boolean,
  devicePixelRatio = 1,
  isLowEndMobile = false
): ResolvedQualityConfig {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;

  if (preset === 'low' || (preset === 'auto' && isSoftwareGl)) {
    return {
      preset,
      dpr: 0.85,
      pixelRatioCap: 0.85,
      shadows: false,
      antialias: false,
      label: preset === 'auto' ? 'Automático (Baixo)' : 'Baixa',
      description: 'Economia máxima de bateria e GPU (sem sombras, resolução reduzida).',
    };
  }

  if (preset === 'medium' || (preset === 'auto' && isLowEndMobile)) {
    return {
      preset,
      dpr: 1,
      pixelRatioCap: 1,
      shadows: false,
      antialias: true,
      label: preset === 'auto' ? 'Automático (Médio)' : 'Média',
      description: 'Equilíbrio entre nitidez e fluidez em celulares intermediários.',
    };
  }

  if (preset === 'high') {
    const cap = Math.min(safeDpr, 2);
    return {
      preset,
      dpr: [1, 2],
      pixelRatioCap: cap,
      shadows: true,
      antialias: true,
      label: 'Alta',
      description: 'Máxima definição visual e sombras dinâmicas (arquivo original preservado).',
    };
  }

  // Auto on capable hardware
  const cap = Math.min(safeDpr, 1.5);
  return {
    preset: 'auto',
    dpr: [1, 1.5],
    pixelRatioCap: cap,
    shadows: true,
    antialias: true,
    label: 'Automático',
    description: 'Ajusta resolução e sombras ao hardware sem alterar o modelo 3D original.',
  };
}

export type CameraPresetId = 'iso' | 'front' | 'back' | 'left' | 'right' | 'top';

export interface CameraPresetPose {
  position: [number, number, number];
  target: [number, number, number];
}

export function computeCameraPresetPose(
  preset: CameraPresetId,
  center: [number, number, number] = [0.4, 1.0, 0],
  radius = 7.2
): CameraPresetPose {
  const [cx, cy, cz] = center;
  const d = Math.max(2.4, radius);

  switch (preset) {
    case 'front':
      return {
        position: [cx + d * 0.94, cy + d * 0.14, cz + 0.08],
        target: [cx, cy, cz],
      };
    case 'back':
      return {
        position: [cx - d * 0.94, cy + d * 0.16, cz - 0.08],
        target: [cx, cy, cz],
      };
    case 'left':
      return {
        position: [cx, cy + d * 0.16, cz - d * 0.96],
        target: [cx, cy, cz],
      };
    case 'right':
      return {
        position: [cx, cy + d * 0.16, cz + d * 0.96],
        target: [cx, cy, cz],
      };
    case 'top':
      return {
        position: [cx, cy + d * 1.06, cz + d * 0.18],
        target: [cx, cy * 0.85, cz],
      };
    case 'iso':
    default:
      return {
        position: [cx + d * 0.72, cy + d * 0.36, cz + d * 0.83],
        target: [cx, cy, cz],
      };
  }
}

export interface TapPoint {
  x: number;
  y: number;
}

export type TapClassification = 'ignore' | 'tap' | 'double_tap';

export function classifyTapGesture(params: {
  startPos: TapPoint | null;
  endPos: TapPoint;
  elapsedMs: number;
  isMultiTouch: boolean;
  lastTapTime: number;
  lastTapPos: TapPoint | null;
  nowMs: number;
  maxMovePx?: number;
  maxTapDurationMs?: number;
  doubleTapWindowMs?: number;
  doubleTapDistancePx?: number;
}): {
  kind: TapClassification;
  nextLastTapTime: number;
  nextLastTapPos: TapPoint | null;
} {
  const {
    startPos,
    endPos,
    elapsedMs,
    isMultiTouch,
    lastTapTime,
    lastTapPos,
    nowMs,
    maxMovePx = 8,
    maxTapDurationMs = 360,
    doubleTapWindowMs = 320,
    doubleTapDistancePx = 24,
  } = params;

  if (!startPos || isMultiTouch) {
    return { kind: 'ignore', nextLastTapTime: lastTapTime, nextLastTapPos: lastTapPos };
  }

  const moveDist = Math.hypot(endPos.x - startPos.x, endPos.y - startPos.y);
  if (moveDist > maxMovePx || elapsedMs > maxTapDurationMs) {
    return { kind: 'ignore', nextLastTapTime: lastTapTime, nextLastTapPos: lastTapPos };
  }

  const isDouble =
    lastTapPos !== null &&
    nowMs - lastTapTime <= doubleTapWindowMs &&
    Math.hypot(endPos.x - lastTapPos.x, endPos.y - lastTapPos.y) <= doubleTapDistancePx;

  if (isDouble) {
    return { kind: 'double_tap', nextLastTapTime: 0, nextLastTapPos: null };
  }

  return { kind: 'tap', nextLastTapTime: nowMs, nextLastTapPos: endPos };
}

export const NOT_REGISTERED_LABEL = 'Não cadastrado';

export function formatTechnicalValue(value?: string | null): string {
  if (typeof value !== 'string') return NOT_REGISTERED_LABEL;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : NOT_REGISTERED_LABEL;
}

export interface ComponentTechnicalField {
  label: string;
  value: string;
}

export interface ComponentTechnicalSummary {
  name: string;
  functionText: string;
  fields: ComponentTechnicalField[];
  hasRegisteredData: boolean;
}

export function buildComponentTechnicalSummary(
  metadata?: Component3DMetadata | null,
  detected?: DetectedComponentInfo | null
): ComponentTechnicalSummary {
  const name = metadata?.name?.trim() || detected?.name?.trim() || NOT_REGISTERED_LABEL;
  const functionText = formatTechnicalValue(metadata?.functionDesc);

  const fields: ComponentTechnicalField[] = [
    { label: 'Código Técnico', value: formatTechnicalValue(metadata?.technicalCode) },
    { label: 'Localização', value: formatTechnicalValue(metadata?.locationDesc) },
    { label: 'Funcionamento', value: formatTechnicalValue(metadata?.operationDesc) },
    { label: 'Características', value: formatTechnicalValue(metadata?.characteristics) },
    { label: 'Possíveis Falhas', value: formatTechnicalValue(metadata?.possibleFailures) },
    {
      label: 'Inspeção / Verificação',
      value: formatTechnicalValue(metadata?.inspectionProcedures),
    },
    {
      label: 'Observação Complementar',
      value: formatTechnicalValue(metadata?.complementaryInfo),
    },
  ];

  const hasRegisteredData =
    functionText !== NOT_REGISTERED_LABEL ||
    fields.some((f) => f.value !== NOT_REGISTERED_LABEL);

  return {
    name,
    functionText,
    fields,
    hasRegisteredData,
  };
}

export type OfflineAssetAvailability = 'embedded' | 'local_device' | 'offline_ready' | 'online_only';

export interface OfflineAssetInput {
  id?: string;
  sourceKind?: string;
  fileDataUrl?: string;
  fileServerUrl?: string;
  hasLocalBlob?: boolean;
}

export interface OfflineAssetResolution {
  availability: OfflineAssetAvailability;
  status: OfflineAssetAvailability;
  label: string;
}

export function resolveAssetOfflineAvailability(
  paramsOrAsset:
    | {
        isCustomModel: boolean;
        hasLocalBlob?: boolean;
        hasInlineDataUrl?: boolean;
        cachedIdSet?: Set<string>;
        assetId?: string;
      }
    | OfflineAssetInput
    | null
    | undefined,
  cachedIdSetArg?: Set<string>
): OfflineAssetResolution {
  if (paramsOrAsset && 'isCustomModel' in paramsOrAsset) {
    const { isCustomModel, hasLocalBlob, hasInlineDataUrl, cachedIdSet, assetId } = paramsOrAsset;
    if (!isCustomModel) {
      return { availability: 'embedded', status: 'embedded', label: 'Disponível offline' };
    }
    const isCached =
      Boolean(hasLocalBlob) ||
      Boolean(hasInlineDataUrl) ||
      (assetId ? Boolean(cachedIdSet?.has(assetId)) : false);
    const availability: OfflineAssetAvailability = isCached ? 'offline_ready' : 'online_only';
    return {
      availability,
      status: availability,
      label: isCached ? 'Disponível offline' : 'Somente online',
    };
  }

  const asset = paramsOrAsset;
  if (!asset || asset.sourceKind === 'procedural') {
    return { availability: 'embedded', status: 'embedded', label: 'Disponível offline' };
  }
  if (asset.id && cachedIdSetArg?.has(asset.id)) {
    return { availability: 'offline_ready', status: 'offline_ready', label: 'Disponível offline' };
  }
  if (asset.sourceKind === 'ai_image_3d' || Boolean(asset.fileDataUrl) || Boolean(asset.hasLocalBlob)) {
    return { availability: 'local_device', status: 'local_device', label: 'Local no aparelho' };
  }
  return { availability: 'online_only', status: 'online_only', label: 'Somente online' };
}

export function emitMobile3DActive(sourceId: string, active: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('lion:mobile-3d-active', {
      detail: { sourceId, active },
    })
  );
}
