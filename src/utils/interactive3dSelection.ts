export const PINCH_CONFIRM_DURATION_MS = 3000;

export type SelectionInputSource = 'mouse' | 'touch' | 'gesture_pinch' | 'ui' | 'voice';

export interface PinchDwellState {
  activeTargetKey: string | null;
  activeTargetLabel: string | null;
  holdStartedAt: number;
  progress: number; // 0..1
  remainingMs: number;
  requireRelease: boolean;
  lastConfirmedTargetKey: string | null;
  lastConfirmedAt: number;
  status: 'idle' | 'holding' | 'confirmed' | 'canceled' | 'awaiting_release';
}

export interface PinchDwellStepInput {
  nowMs: number;
  handDetected: boolean;
  paused: boolean;
  isPinching: boolean;
  targetKey: string | null;
  targetLabel?: string | null;
  durationMs?: number;
}

export interface PinchDwellStepResult {
  nextState: PinchDwellState;
  confirmedTargetKey: string | null;
  justConfirmed: boolean;
  justCanceled: boolean;
}

export function createInitialPinchDwellState(
  durationMs = PINCH_CONFIRM_DURATION_MS
): PinchDwellState {
  return {
    activeTargetKey: null,
    activeTargetLabel: null,
    holdStartedAt: 0,
    progress: 0,
    remainingMs: durationMs,
    requireRelease: false,
    lastConfirmedTargetKey: null,
    lastConfirmedAt: 0,
    status: 'idle',
  };
}

/**
 * State machine estrita para seleção por gesto de pinça:
 * - Exige manter a pinça contínua por 3 segundos (3000 ms) sobre o MESMO objeto.
 * - Cancela imediatamente se desfizer a pinça antes dos 3s, se o cursor sair do objeto
 *   ou mudar de alvo, ou se perder o rastreamento da mão.
 * - Exige afastar os dedos (soltar a pinça) antes de iniciar uma nova seleção,
 *   impedindo disparos duplicados.
 */
export function stepPinchDwellState(
  state: PinchDwellState,
  input: PinchDwellStepInput
): PinchDwellStepResult {
  const durationMs = Math.max(500, input.durationMs ?? PINCH_CONFIRM_DURATION_MS);
  const { nowMs, handDetected, paused, isPinching, targetKey, targetLabel = null } = input;

  // Hand lost or gesture tracking paused -> cancel immediately and clear release lock
  if (!handDetected || paused) {
    const wasHolding = Boolean(state.activeTargetKey && state.holdStartedAt > 0);
    return {
      nextState: {
        ...state,
        activeTargetKey: null,
        activeTargetLabel: null,
        holdStartedAt: 0,
        progress: 0,
        remainingMs: durationMs,
        requireRelease: false,
        status: wasHolding ? 'canceled' : 'idle',
      },
      confirmedTargetKey: null,
      justConfirmed: false,
      justCanceled: wasHolding,
    };
  }

  // After a selection confirms, student must open/separate thumb & index before next selection
  if (state.requireRelease) {
    if (!isPinching) {
      return {
        nextState: {
          ...state,
          activeTargetKey: null,
          activeTargetLabel: null,
          holdStartedAt: 0,
          progress: 0,
          remainingMs: durationMs,
          requireRelease: false,
          status: 'idle',
        },
        confirmedTargetKey: null,
        justConfirmed: false,
        justCanceled: false,
      };
    }

    return {
      nextState: {
        ...state,
        activeTargetKey: null,
        activeTargetLabel: null,
        holdStartedAt: 0,
        progress: 0,
        remainingMs: durationMs,
        requireRelease: true,
        status: 'awaiting_release',
      },
      confirmedTargetKey: null,
      justConfirmed: false,
      justCanceled: false,
    };
  }

  // Pinch released before completing 3s -> cancel
  if (!isPinching) {
    const wasHolding = Boolean(state.activeTargetKey && state.holdStartedAt > 0);
    return {
      nextState: {
        ...state,
        activeTargetKey: null,
        activeTargetLabel: null,
        holdStartedAt: 0,
        progress: 0,
        remainingMs: durationMs,
        status: wasHolding ? 'canceled' : 'idle',
      },
      confirmedTargetKey: null,
      justConfirmed: false,
      justCanceled: wasHolding,
    };
  }

  // Cursor moved off any selectable object -> cancel countdown
  if (!targetKey) {
    const wasHolding = Boolean(state.activeTargetKey && state.holdStartedAt > 0);
    return {
      nextState: {
        ...state,
        activeTargetKey: null,
        activeTargetLabel: null,
        holdStartedAt: 0,
        progress: 0,
        remainingMs: durationMs,
        status: wasHolding ? 'canceled' : 'idle',
      },
      confirmedTargetKey: null,
      justConfirmed: false,
      justCanceled: wasHolding,
    };
  }

  // Cursor entered a new object or changed target while pinching -> restart 3s count on new target
  if (state.activeTargetKey !== targetKey || state.holdStartedAt <= 0) {
    const wasHoldingDifferent = Boolean(
      state.activeTargetKey && state.activeTargetKey !== targetKey && state.holdStartedAt > 0
    );
    return {
      nextState: {
        ...state,
        activeTargetKey: targetKey,
        activeTargetLabel: targetLabel,
        holdStartedAt: nowMs,
        progress: 0,
        remainingMs: durationMs,
        status: 'holding',
      },
      confirmedTargetKey: null,
      justConfirmed: false,
      justCanceled: wasHoldingDifferent,
    };
  }

  // Continuing consecutive pinch on the exact same target
  const elapsedMs = Math.max(0, nowMs - state.holdStartedAt);
  const progress = Math.min(1, elapsedMs / durationMs);
  const remainingMs = Math.max(0, durationMs - elapsedMs);

  if (elapsedMs >= durationMs) {
    return {
      nextState: {
        activeTargetKey: null,
        activeTargetLabel: targetLabel,
        holdStartedAt: 0,
        progress: 1,
        remainingMs: 0,
        requireRelease: true,
        lastConfirmedTargetKey: targetKey,
        lastConfirmedAt: nowMs,
        status: 'confirmed',
      },
      confirmedTargetKey: targetKey,
      justConfirmed: true,
      justCanceled: false,
    };
  }

  return {
    nextState: {
      ...state,
      activeTargetLabel: targetLabel ?? state.activeTargetLabel,
      progress,
      remainingMs,
      status: 'holding',
    },
    confirmedTargetKey: null,
    justConfirmed: false,
    justCanceled: false,
  };
}

export interface RaycastObjectLike {
  visible?: boolean;
  userData?: Record<string, unknown>;
  parent?: RaycastObjectLike | null;
}

export interface RaycastHitLike {
  object: RaycastObjectLike;
  point: { x: number; y: number; z: number };
  distance?: number;
}

export interface Nearest3DRaycastResult {
  annotationId?: string;
  componentId?: string;
  partTitle?: string;
  partSpec?: string;
  implementKey?: string;
  worldPoint?: [number, number, number];
  blockedByOccluder?: boolean;
}

export function isObjectHierarchyVisible(obj: RaycastObjectLike | null | undefined): boolean {
  let cur: RaycastObjectLike | null | undefined = obj;
  while (cur) {
    if (cur.visible === false) return false;
    cur = cur.parent;
  }
  return true;
}

export function hasUserDataFlag(
  obj: RaycastObjectLike | null | undefined,
  flagName: string
): boolean {
  let cur: RaycastObjectLike | null | undefined = obj;
  while (cur) {
    if (cur.userData?.[flagName] === true) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Resolve apenas o objeto 3D visível mais próximo do raycast.
 * Nunca atravessa um componente ou malha sólida para selecionar objetos atrás dele.
 */
export function resolveNearestVisible3DHit(hits: RaycastHitLike[]): Nearest3DRaycastResult {
  for (const hit of hits) {
    if (!isObjectHierarchyVisible(hit.object)) continue;
    if (hasUserDataFlag(hit.object, 'nonInteractiveStage')) continue;

    let annotationId: string | undefined;
    let componentId: string | undefined;
    let partTitle: string | undefined;
    let partSpec: string | undefined;
    let implementKey: string | undefined;

    let cur: RaycastObjectLike | null | undefined = hit.object;
    while (cur) {
      const ud = cur.userData;
      if (ud) {
        if (!annotationId && typeof ud.annotationId === 'string' && ud.annotationId) {
          annotationId = ud.annotationId;
        }
        if (!componentId && typeof ud.componentId === 'string' && ud.componentId) {
          componentId = ud.componentId;
        }
        if (!partTitle && typeof ud.partTitle === 'string' && ud.partTitle) {
          partTitle = ud.partTitle;
        }
        if (!partSpec && typeof ud.partSpec === 'string' && ud.partSpec) {
          partSpec = ud.partSpec;
        }
        if (!implementKey && typeof ud.implementKey === 'string' && ud.implementKey) {
          implementKey = ud.implementKey;
        }
      }
      cur = cur.parent;
    }

    const worldPoint: [number, number, number] = [
      Number(hit.point.x.toFixed(3)),
      Number(hit.point.y.toFixed(3)),
      Number(hit.point.z.toFixed(3)),
    ];

    if (annotationId || componentId || partTitle) {
      return {
        annotationId,
        componentId,
        partTitle,
        partSpec,
        implementKey,
        worldPoint,
        blockedByOccluder: false,
      };
    }

    // Nearest visible solid mesh in front does not carry interactive metadata -> stop here
    // so objects occluded behind it cannot be selected through it.
    return {
      worldPoint,
      blockedByOccluder: true,
    };
  }

  return {};
}

export interface SelectionDedupRecord {
  targetKey: string;
  source: SelectionInputSource;
  at: number;
}

/**
 * Evita disparos duplicados consecutivos para o mesmo alvo em janela curta
 * (ex.: double-click/pointer+synthetic click), preservando cliques intencionais subsequentes.
 */
export function shouldDispatchUnifiedSelection(
  lastRecord: SelectionDedupRecord | null,
  nextTargetKey: string,
  nextSource: SelectionInputSource,
  nowMs: number,
  dedupWindowMs = 260
): boolean {
  if (!nextTargetKey) return false;
  if (!lastRecord) return true;
  if (lastRecord.targetKey !== nextTargetKey) return true;
  if (nowMs - lastRecord.at > dedupWindowMs) return true;
  // Same target within tight window -> suppress duplicate dispatch
  return false;
}
