import { FilesetResolver, HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { GestureCommandType, Interaction3DSettings } from '../types/mining';

export const DEFAULT_INTERACTION_SETTINGS: Interaction3DSettings = {
  cameraEnabled: false,
  handTrackingEnabled: false,
  preferFrontCamera: true,
  showGestureCursor: true,
  sensitivity: 1.0,
  moveSpeed: 1.0,
  rotateSpeed: 1.0,
  selectDistance: 0.052,
  gestureConfirmMs: 320,
  calibratedNeutral: null,
};

export interface HandLandmarkFrameResult {
  handCount: number;
  hands: NormalizedLandmark[][];
  pointerX: number; // Normalized 0..1 screen space (mirrored when front camera)
  pointerY: number; // Normalized 0..1 screen space
  isPinching: boolean;
  pinchStrength: number; // 0..1
  pinchDistance: number;
  isOpenPalm: boolean;
  twoHandSpan: number | null;
  twoHandAngle: number | null;
  palmScale: number;
  detectedGesture: GestureCommandType;
  hudMessage: string | null;
}

const MEDIAPIPE_WASM_BASE = '/mediapipe/wasm';
const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

let sharedLandmarkerPromise: Promise<HandLandmarker> | null = null;
let lastInitError: string | null = null;

export function getLastHandTrackingError(): string | null {
  return lastInitError;
}

export async function initializeHandLandmarker(): Promise<HandLandmarker> {
  if (sharedLandmarkerPromise) {
    return sharedLandmarkerPromise;
  }
  lastInitError = null;
  sharedLandmarkerPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE);
      const landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      return landmarker;
    } catch (gpuErr) {
      try {
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE);
        const landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_LANDMARKER_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
        return landmarker;
      } catch (cpuErr) {
        sharedLandmarkerPromise = null;
        const rawMsg = cpuErr instanceof Error ? cpuErr.message : String(gpuErr);
        lastInitError =
          'Não foi possível carregar o modelo MediaPipe Hand Tracking neste dispositivo/rede. Controles por mouse, toque e teclado continuam disponíveis.';
        throw new Error(`${lastInitError} (${rawMsg})`);
      }
    }
  })();

  return sharedLandmarkerPromise;
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isFingerExtended(
  hand: NormalizedLandmark[],
  tipIdx: number,
  pipIdx: number,
  mcpIdx: number
): boolean {
  const wrist = hand[0];
  const tipDist = dist2D(wrist, hand[tipIdx]);
  const pipDist = dist2D(wrist, hand[pipIdx]);
  const mcpDist = dist2D(wrist, hand[mcpIdx]);
  return tipDist > pipDist * 1.06 && pipDist > mcpDist * 0.98;
}

export function analyzeHandLandmarks(
  hands: NormalizedLandmark[][],
  settings: Interaction3DSettings,
  mirrorX = true
): HandLandmarkFrameResult | null {
  if (!hands || hands.length === 0) {
    return null;
  }

  const primary = hands[0];
  const wrist = primary[0];
  const thumbTip = primary[4];
  const indexTip = primary[8];
  const middleMcp = primary[9];

  const palmScale = Math.max(0.05, dist2D(wrist, middleMcp));
  const baselineScale = settings.calibratedNeutral?.palmScale || 0.18;
  const scaleFactor = Math.min(1.6, Math.max(0.65, baselineScale / palmScale));

  const rawPointerX = mirrorX ? 1 - indexTip.x : indexTip.x;
  const rawPointerY = indexTip.y;

  const sens = Math.min(2.2, Math.max(0.4, settings.sensitivity || 1.0));
  const centerOffsetX = settings.calibratedNeutral?.centerX ?? 0.5;
  const centerOffsetY = settings.calibratedNeutral?.centerY ?? 0.5;
  const pointerX = Math.min(0.98, Math.max(0.02, 0.5 + (rawPointerX - centerOffsetX) * sens));
  const pointerY = Math.min(0.98, Math.max(0.02, 0.5 + (rawPointerY - centerOffsetY) * sens));

  const rawPinchDist = dist2D(thumbTip, indexTip);
  const normalizedPinch = rawPinchDist * scaleFactor;
  const threshold = Math.max(0.02, Math.min(0.12, settings.selectDistance || 0.052));
  const isPinching = normalizedPinch <= threshold;
  const pinchStrength = Math.max(0, Math.min(1, 1 - normalizedPinch / (threshold * 1.8)));

  const indexExt = isFingerExtended(primary, 8, 6, 5);
  const middleExt = isFingerExtended(primary, 12, 10, 9);
  const ringExt = isFingerExtended(primary, 16, 14, 13);
  const pinkyExt = isFingerExtended(primary, 20, 18, 17);
  const isOpenPalm = !isPinching && indexExt && middleExt && ringExt && pinkyExt;

  let twoHandSpan: number | null = null;
  let twoHandAngle: number | null = null;
  if (hands.length >= 2) {
    const h1 = hands[0][8];
    const h2 = hands[1][8];
    const x1 = mirrorX ? 1 - h1.x : h1.x;
    const x2 = mirrorX ? 1 - h2.x : h2.x;
    twoHandSpan = Math.hypot(x2 - x1, h2.y - h1.y);
    twoHandAngle = Math.atan2(h2.y - h1.y, x2 - x1);
  }

  let detectedGesture: GestureCommandType = 'point';
  let hudMessage: string | null = 'MÃO DETECTADA';

  if (hands.length >= 2 && twoHandSpan !== null) {
    detectedGesture = 'two_hand_zoom';
    hudMessage = 'DUAS MÃOS · ZOOM / ROTAÇÃO';
  } else if (isPinching) {
    detectedGesture = 'pinch_select';
    hudMessage = 'PINÇA RECONHECIDA';
  } else if (isOpenPalm) {
    detectedGesture = 'open_palm_close';
    hudMessage = 'PALMA ABERTA';
  }

  return {
    handCount: hands.length,
    hands,
    pointerX,
    pointerY,
    isPinching,
    pinchStrength,
    pinchDistance: normalizedPinch,
    isOpenPalm,
    twoHandSpan,
    twoHandAngle,
    palmScale,
    detectedGesture,
    hudMessage,
  };
}

export function drawHandLandmarksOverlay(
  canvas: HTMLCanvasElement,
  hands: NormalizedLandmark[][],
  mirrorX = true,
  pinching = false
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!hands || hands.length === 0) return;

  const w = canvas.width;
  const h = canvas.height;

  hands.forEach((hand, handIdx) => {
    ctx.strokeStyle = handIdx === 0 ? (pinching ? '#10B981' : '#F28C28') : '#38BDF8';
    ctx.lineWidth = 2;

    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const p1 = hand[startIdx];
      const p2 = hand[endIdx];
      if (!p1 || !p2) continue;
      const x1 = (mirrorX ? 1 - p1.x : p1.x) * w;
      const y1 = p1.y * h;
      const x2 = (mirrorX ? 1 - p2.x : p2.x) * w;
      const y2 = p2.y * h;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    hand.forEach((pt, idx) => {
      const x = (mirrorX ? 1 - pt.x : pt.x) * w;
      const y = pt.y * h;
      ctx.beginPath();
      const isKeyTip = idx === 4 || idx === 8;
      ctx.arc(x, y, isKeyTip ? 5 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = isKeyTip ? (pinching ? '#34D399' : '#FFFFFF') : '#F28C28';
      ctx.fill();
    });
  });
}

export const GESTURE_LABELS: Record<GestureCommandType, string> = {
  none: 'Nenhum gesto obrigatório',
  any: 'Qualquer gesto ou toque',
  point: 'Apontar (Indicador)',
  pinch_select: 'Pinça (Selecionar / Confirmar)',
  pinch_move: 'Pinça + Arrastar (Mover)',
  open_content: 'Pinça em Caixa Interativa (Abrir Conteúdo)',
  two_hand_rotate: 'Duas Mãos / Pinça Girar 3D',
  two_hand_zoom: 'Duas Mãos Afastar/Aproximar (Zoom)',
  open_palm_close: 'Palma Aberta (Fechar Janela)',
};
