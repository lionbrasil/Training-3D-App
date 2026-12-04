import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  Hand,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  VideoOff,
} from 'lucide-react';
import { GestureCommandType, Interaction3DSettings } from '../types/mining';
import { ArCapabilityReport, detectArCapabilities } from '../services/arCapabilityService';
import {
  analyzeHandLandmarks,
  DEFAULT_INTERACTION_SETTINGS,
  drawHandLandmarksOverlay,
  GESTURE_LABELS,
  getLastHandTrackingError,
  initializeHandLandmarker,
} from '../services/handTrackingService';

interface InteractionSettingsPanelProps {
  settings: Interaction3DSettings;
  onChange: (next: Interaction3DSettings) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const InteractionSettingsPanel: React.FC<InteractionSettingsPanelProps> = ({
  settings,
  onChange,
  onNotify,
}) => {
  const [capabilities, setCapabilities] = useState<ArCapabilityReport | null>(null);
  const [playgroundActive, setPlaygroundActive] = useState(false);
  const [playgroundLoading, setPlaygroundLoading] = useState(false);
  const [playgroundError, setPlaygroundError] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<{
    handCount: number;
    gesture: GestureCommandType;
    hudText: string;
    pinchDistance: number;
    palmScale: number;
    pointerX: number;
    pointerY: number;
  } | null>(null);
  const [testBoxSelected, setTestBoxSelected] = useState(false);
  const [testBoxPos, setTestBoxPos] = useState<{ x: number; y: number }>({ x: 50, y: 50 });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;

  useEffect(() => {
    let active = true;
    detectArCapabilities()
      .then((cap) => {
        if (active) setCapabilities(cap);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const stopPlayground = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setPlaygroundActive(false);
    setPlaygroundLoading(false);
  };

  useEffect(() => stopPlayground, []);

  const startPlayground = async () => {
    if (playgroundActive) {
      stopPlayground();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPlaygroundError(
        'Câmera não disponível neste navegador ou conexão sem HTTPS. Use controles por mouse, toque ou teclado.'
      );
      return;
    }

    setPlaygroundError(null);
    setPlaygroundLoading(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: settings.preferFrontCamera ? 'user' : 'environment' },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      const landmarker = await initializeHandLandmarker();
      setPlaygroundLoading(false);
      setPlaygroundActive(true);

      let lastVideoTime = -1;
      const tick = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || !streamRef.current) return;

        if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth || 640;
            canvas.height = video.videoHeight || 480;
          }
          try {
            const res = landmarker.detectForVideo(video, performance.now());
            const hands = res?.landmarks || [];
            const analysis = analyzeHandLandmarks(
              hands,
              latestSettingsRef.current,
              latestSettingsRef.current.preferFrontCamera
            );
            drawHandLandmarksOverlay(
              canvas,
              hands,
              latestSettingsRef.current.preferFrontCamera,
              Boolean(analysis?.isPinching)
            );
            if (analysis) {
              setLiveStatus({
                handCount: analysis.handCount,
                gesture: analysis.detectedGesture,
                hudText: analysis.hudMessage || 'MÃO DETECTADA',
                pinchDistance: analysis.pinchDistance,
                palmScale: analysis.palmScale,
                pointerX: analysis.pointerX,
                pointerY: analysis.pointerY,
              });
              if (analysis.isPinching) {
                setTestBoxSelected(true);
                setTestBoxPos({
                  x: Math.round(analysis.pointerX * 100),
                  y: Math.round(analysis.pointerY * 100),
                });
              } else if (analysis.isOpenPalm) {
                setTestBoxSelected(false);
              }
            } else {
              setLiveStatus(null);
            }
          } catch {
            // keep loop alive across transient frame errors
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopPlayground();
      const raw = err instanceof Error ? err.message : '';
      const serviceErr = getLastHandTrackingError();
      setPlaygroundError(
        serviceErr ||
          (raw.toLowerCase().includes('permission') || raw.toLowerCase().includes('denied')
            ? 'Permissão de câmera negada. Autorize a câmera para testar o reconhecimento local de mãos.'
            : raw || 'Não foi possível iniciar o reconhecimento de mãos neste dispositivo.')
      );
    }
  };

  const handleCalibrateNeutral = () => {
    if (liveStatus) {
      onChange({
        ...settings,
        calibratedNeutral: {
          palmScale: Number(liveStatus.palmScale.toFixed(3)),
          centerX: Number(liveStatus.pointerX.toFixed(3)),
          centerY: Number(liveStatus.pointerY.toFixed(3)),
        },
      });
      onNotify?.('Posição neutra da mão calibrada com sucesso!', 'success');
    } else {
      onChange({
        ...settings,
        calibratedNeutral: {
          palmScale: 0.18,
          centerX: 0.5,
          centerY: 0.5,
        },
      });
      onNotify?.(
        'Calibração neutra padrão aplicada. Ative a área de teste para calibrar com sua mão ao vivo.',
        'info'
      );
    }
  };

  const capabilityRows = capabilities
    ? [
        { label: 'Câmera', ok: capabilities.webArCameraSupported },
        { label: 'WebRTC', ok: capabilities.webRtcSupported },
        { label: 'WebGL 3D', ok: capabilities.webGlSupported },
        { label: 'WebXR (RA Nativa)', ok: capabilities.webXrSupported },
        { label: 'Hand Tracking (MediaPipe)', ok: capabilities.handTrackingSupported },
        { label: 'Rastreamento Espacial', ok: capabilities.spatialTrackingSupported },
      ]
    : [];

  return (
    <div className="space-y-4 text-xs">
      {/* Header + Capability Matrix */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-[#F28C28]" />
              CONFIGURAÇÕES DE INTERAÇÃO (GESTOS, CÂMERA E RA)
            </h3>
            <p className="text-slate-500 dark:text-[#9FB0C7] mt-0.5">
              Ajuste sensibilidade, permissões e calibre o controle 3D por gestos com processamento 100% local no navegador.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onChange({ ...DEFAULT_INTERACTION_SETTINGS });
              onNotify?.('Configurações de interação restauradas para o padrão.', 'info');
            }}
            className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-semibold cursor-pointer"
          >
            Restaurar Padrões
          </button>
        </div>

        {/* Compatibility Checks */}
        {capabilityRows.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {capabilityRows.map((row) => (
              <div
                key={row.label}
                className={`p-2 rounded-lg border flex items-center justify-between gap-1.5 ${
                  row.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                }`}
              >
                <span className="font-semibold truncate text-[11px]">{row.label}</span>
                {row.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Privacy Consent & Camera Permission Toggles */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] space-y-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#101B2D] dark:text-[#E9EDF2]">
              Privacidade e Consentimento Explícito de Câmera
            </p>
            <p className="text-slate-500 dark:text-[#9FB0C7] mt-0.5 leading-relaxed">
              O vídeo da câmera é processado exclusivamente no dispositivo via MediaPipe WebAssembly/WebGL. Nenhuma imagem ou vídeo é enviado para servidores externos. A câmera só é ativada mediante sua autorização explícita.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex items-center justify-between gap-2 cursor-pointer">
            <span className="font-semibold">Permitir Câmera para Gestos</span>
            <input
              type="checkbox"
              checked={settings.cameraEnabled}
              onChange={(e) =>
                onChange({
                  ...settings,
                  cameraEnabled: e.target.checked,
                  handTrackingEnabled: e.target.checked ? settings.handTrackingEnabled : false,
                })
              }
              className="accent-[#F28C28] w-4 h-4"
            />
          </label>
          <label className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex items-center justify-between gap-2 cursor-pointer">
            <span className="font-semibold">Ativar Reconhecimento de Mãos</span>
            <input
              type="checkbox"
              checked={settings.handTrackingEnabled}
              onChange={(e) =>
                onChange({
                  ...settings,
                  cameraEnabled: e.target.checked ? true : settings.cameraEnabled,
                  handTrackingEnabled: e.target.checked,
                })
              }
              className="accent-[#F28C28] w-4 h-4"
            />
          </label>
          <label className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex items-center justify-between gap-2 cursor-pointer">
            <span className="font-semibold">Preferir Câmera Frontal (Espelhada)</span>
            <input
              type="checkbox"
              checked={settings.preferFrontCamera}
              onChange={(e) =>
                onChange({
                  ...settings,
                  preferFrontCamera: e.target.checked,
                })
              }
              className="accent-[#F28C28] w-4 h-4"
            />
          </label>
        </div>
      </div>

      {/* Sliders: Sensitivity, Move Speed, Rotate Speed, Pinch Distance, Debounce */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 p-4 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] space-y-3">
          <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-[#F28C28]" />
            Calibração de Sensibilidade e Velocidades
          </h4>

          <label className="block space-y-1">
            <div className="flex justify-between font-semibold">
              <span>Sensibilidade do Ponteiro por Gesto</span>
              <span className="font-mono text-[#F28C28]">{settings.sensitivity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.1}
              value={settings.sensitivity}
              onChange={(e) =>
                onChange({ ...settings, sensitivity: parseFloat(e.target.value) })
              }
              className="w-full accent-[#F28C28] cursor-pointer"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between font-semibold">
              <span>Velocidade de Movimento de Objetos</span>
              <span className="font-mono text-[#F28C28]">{settings.moveSpeed.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.2}
              step={0.1}
              value={settings.moveSpeed}
              onChange={(e) =>
                onChange({ ...settings, moveSpeed: parseFloat(e.target.value) })
              }
              className="w-full accent-[#F28C28] cursor-pointer"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between font-semibold">
              <span>Velocidade de Rotação &amp; Zoom 3D</span>
              <span className="font-mono text-sky-500">{settings.rotateSpeed.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.4}
              step={0.1}
              value={settings.rotateSpeed}
              onChange={(e) =>
                onChange({ ...settings, rotateSpeed: parseFloat(e.target.value) })
              }
              className="w-full accent-sky-400 cursor-pointer"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between font-semibold">
              <span>Distância para Reconhecer Pinça (Seleção)</span>
              <span className="font-mono text-emerald-500">
                {settings.selectDistance.toFixed(3)}
              </span>
            </div>
            <input
              type="range"
              min={0.025}
              max={0.1}
              step={0.005}
              value={settings.selectDistance}
              onChange={(e) =>
                onChange({ ...settings, selectDistance: parseFloat(e.target.value) })
              }
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between font-semibold">
              <span>Tempo de Confirmação do Gesto (Debounce)</span>
              <span className="font-mono text-[#F28C28]">{settings.gestureConfirmMs} ms</span>
            </div>
            <input
              type="range"
              min={150}
              max={800}
              step={50}
              value={settings.gestureConfirmMs}
              onChange={(e) =>
                onChange({ ...settings, gestureConfirmMs: parseInt(e.target.value, 10) })
              }
              className="w-full accent-[#F28C28] cursor-pointer"
            />
          </label>

          <div className="pt-2 border-t border-slate-200 dark:border-[#2A394E] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7]">
              {settings.calibratedNeutral
                ? `Calibrado (escala ${settings.calibratedNeutral.palmScale})`
                : 'Calibração padrão ativa'}
            </span>
            <button
              type="button"
              onClick={handleCalibrateNeutral}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#101B2D] text-[#F28C28] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Calibrar Posição Neutra
            </button>
          </div>
        </div>

        {/* Interactive Gesture Test Area (Playground) */}
        <div className="lg:col-span-6 p-4 rounded-xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
              <Hand className="w-4 h-4 text-[#F28C28]" />
              Área de Teste Interativa de Gestos
            </h4>
            <button
              type="button"
              onClick={startPlayground}
              disabled={playgroundLoading}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                playgroundActive
                  ? 'bg-red-600 text-white'
                  : 'bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D]'
              }`}
            >
              {playgroundActive ? (
                <>
                  <VideoOff className="w-3.5 h-3.5" />
                  Parar Teste
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  {playgroundLoading ? 'Carregando MediaPipe...' : 'Testar Câmera & Gestos'}
                </>
              )}
            </button>
          </div>

          {playgroundError && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800/60 text-amber-900 dark:text-amber-200">
              <p className="font-bold">Câmera / MediaPipe indisponível no teste</p>
              <p className="mt-0.5">{playgroundError}</p>
            </div>
          )}

          {/* Camera + 21-Landmark Canvas + Interactive Pinched Target Card */}
          <div className="relative h-56 rounded-xl overflow-hidden bg-[#101B2D] border border-white/10">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`absolute inset-0 w-full h-full object-cover ${
                settings.preferFrontCamera ? '-scale-x-100' : ''
              }`}
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />

            {!playgroundActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-slate-300 gap-2">
                <RefreshCw className="w-6 h-6 text-[#F28C28]" />
                <p>
                  Clique em <strong>"Testar Câmera &amp; Gestos"</strong> para visualizar os 21 pontos da mão ao vivo ou clique na caixa abaixo para testar sem câmera.
                </p>
              </div>
            )}

            {/* Live non-pulsating status HUD */}
            {liveStatus && (
              <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-[#101B2D]/95 border border-emerald-400/60 text-[11px] font-mono text-emerald-300">
                {liveStatus.hudText} · {GESTURE_LABELS[liveStatus.gesture]}
              </div>
            )}

            {/* Interactive Test Card that moves/highlights on Pinch or Click */}
            <button
              type="button"
              onClick={() => setTestBoxSelected((s) => !s)}
              style={{
                left: `${testBoxPos.x}%`,
                top: `${testBoxPos.y}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className={`absolute px-3 py-2 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                testBoxSelected
                  ? 'bg-emerald-500 text-[#101B2D] border-white'
                  : 'bg-[#101B2D]/95 text-[#F28C28] border-[#F28C28]'
              }`}
            >
              {testBoxSelected ? 'PINÇA / CAIXA ATIVA!' : 'Caixa Teste (Pinça/Clique)'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] text-slate-600 dark:text-[#9FB0C7]">
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-[#1B2738]">
              <strong className="text-[#101B2D] dark:text-[#E9EDF2] block">Apontar</strong>
              Move cursor sobre peças e caixas 3D
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-[#1B2738]">
              <strong className="text-[#101B2D] dark:text-[#E9EDF2] block">Pinça</strong>
              Seleciona objeto, abre conteúdo ou gira
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-[#1B2738]">
              <strong className="text-[#101B2D] dark:text-[#E9EDF2] block">Duas Mãos</strong>
              Afastar/aproximar faz Zoom &amp; Giro
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-[#1B2738]">
              <strong className="text-[#101B2D] dark:text-[#E9EDF2] block">Palma Aberta</strong>
              Fecha janela aberta na tela 3D
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
