export interface ArCapabilityReport {
  webXrSupported: boolean;
  webArCameraSupported: boolean;
  webRtcSupported: boolean;
  webGlSupported: boolean;
  handTrackingSupported: boolean;
  spatialTrackingSupported: boolean;
  isMobileDevice: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isSecureContext: boolean;
  recommendedMode: 'webxr_or_webar' | 'webar_camera' | 'photo_bg_fallback' | '3d_only';
  statusSummary: string;
  requirementsNotice: string;
}

function probeWebGl(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const ok = Boolean(ctx);
    ctx?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

export async function detectArCapabilities(): Promise<ArCapabilityReport> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobileDevice = isIOS || isAndroid || /Mobi|Tablet/i.test(ua);
  const isSecureContext = typeof window !== 'undefined' ? window.isSecureContext : false;

  let webXrSupported = false;
  let spatialTrackingSupported = false;
  try {
    const xr = (navigator as unknown as { xr?: { isSessionSupported?: (mode: string) => Promise<boolean> } }).xr;
    if (xr && typeof xr.isSessionSupported === 'function') {
      webXrSupported = await xr.isSessionSupported('immersive-ar').catch(() => false);
      spatialTrackingSupported = webXrSupported;
    }
  } catch {
    webXrSupported = false;
    spatialTrackingSupported = false;
  }

  const webArCameraSupported = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      isSecureContext
  );

  const webRtcSupported = Boolean(
    typeof window !== 'undefined' &&
      ('RTCPeerConnection' in window || 'webkitRTCPeerConnection' in window)
  );

  const webGlSupported = probeWebGl();
  const handTrackingSupported = Boolean(
    webArCameraSupported &&
      typeof WebAssembly !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined'
  );

  let recommendedMode: ArCapabilityReport['recommendedMode'] = '3d_only';
  let statusSummary = '';
  let requirementsNotice = '';

  if (webXrSupported && webArCameraSupported) {
    recommendedMode = 'webxr_or_webar';
    statusSummary = 'Dispositivo compatível com WebXR (immersive-ar / ARCore) e Câmera RA ao vivo.';
    requirementsNotice =
      'Você pode projetar o equipamento 3D diretamente sobre a câmera física em escala real e interagir com peças, setas, caixas e gestos.';
  } else if (webArCameraSupported) {
    recommendedMode = 'webar_camera';
    statusSummary = isIOS
      ? 'Câmera RA (WebAR) e Hand Tracking disponíveis. WebXR espacial não exposto pelo iOS Safari.'
      : 'Câmera RA (WebAR) e Hand Tracking disponíveis com sobreposição 3D em tempo real.';
    requirementsNotice = isIOS
      ? 'Para ARKit espacial completo no iPhone/iPad utilize Safari/Chrome em HTTPS; a câmera RA e o controle por gestos já estão prontos.'
      : isAndroid
      ? 'Câmera RA e Hand Tracking prontos. Para WebXR espacial completo, mantenha Google Play Services for AR (ARCore) instalado.'
      : 'Câmera RA e Hand Tracking disponíveis via webcam. Controles por mouse/teclado/toque permanecem ativos como alternativa.';
  } else {
    recommendedMode = 'photo_bg_fallback';
    statusSummary = 'Câmera ao vivo / Hand Tracking indisponíveis neste navegador ou sem HTTPS.';
    requirementsNotice = !isSecureContext
      ? 'Câmera e rastreamento de mãos exigem HTTPS e permissão do usuário. Modo 3D por mouse/toque/teclado e "Fundo Foto Celular" habilitados.'
      : 'Dispositivo sem suporte de câmera ou WebAssembly. Controles convencionais por mouse, teclado e toque estão totalmente operacionais.';
  }

  return {
    webXrSupported,
    webArCameraSupported,
    webRtcSupported,
    webGlSupported,
    handTrackingSupported,
    spatialTrackingSupported,
    isMobileDevice,
    isIOS,
    isAndroid,
    isSecureContext,
    recommendedMode,
    statusSummary,
    requirementsNotice,
  };
}

