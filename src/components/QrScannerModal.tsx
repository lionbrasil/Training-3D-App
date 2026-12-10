import React, { useEffect, useRef, useState } from 'react';
import { Camera, Download, ExternalLink, QrCode, RefreshCw, Upload, X } from 'lucide-react';
import { TrainingContent } from '../types/mining';
import {
  buildAuthorizedQrPayload,
  decodeQrFromDataUrlOrFile,
  decodeQrFromImageData,
  generateQrCodeDataUrl,
  matchQrPayloadToContent,
} from '../services/qrService';
import { validateSafeUrl } from '../utils/security';

interface QrScannerModalProps {
  initialContent?: TrainingContent | null;
  contents: TrainingContent[];
  onClose: () => void;
  onOpenContent: (content: TrainingContent) => void;
  onSaveQrToContent?: (content: TrainingContent, qrDataUrl: string, payload: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  initialContent,
  contents,
  onClose,
  onOpenContent,
  onSaveQrToContent,
  onNotify,
}) => {
  const [tab, setTab] = useState<'view' | 'camera' | 'image'>(initialContent ? 'view' : 'camera');
  const [generatedQr, setGeneratedQr] = useState<string>(initialContent?.qrCodeImage || '');
  const [qrPayload, setQrPayload] = useState<string>(
    initialContent?.qrCodePayload || (initialContent ? buildAuthorizedQrPayload(initialContent) : '')
  );
  const [decodedResult, setDecodedResult] = useState<string | null>(null);
  const [matchedContent, setMatchedContent] = useState<TrainingContent | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraAttempt, setCameraAttempt] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!initialContent) return;
    const payload = initialContent.qrCodePayload || buildAuthorizedQrPayload(initialContent);
    setQrPayload(payload);
    if (initialContent.qrCodeImage) {
      setGeneratedQr(initialContent.qrCodeImage);
    } else {
      generateQrCodeDataUrl(payload).then(setGeneratedQr).catch(() => {});
    }
  }, [initialContent]);

  const stopCamera = () => {
    cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (tab !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError(null);

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Câmera não disponível neste navegador. Utilize a opção "Ler Imagem / Galeria".');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        const scanLoop = () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState === video.HAVE_ENOUGH_DATA && ctx) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = decodeQrFromImageData(imgData);
            if (code) {
              setDecodedResult(code);
              const match = matchQrPayloadToContent(code, contents);
              setMatchedContent(match);
              onNotify('QR Code identificado pela câmera!', 'success');
              stopCamera();
              return;
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };
        rafRef.current = requestAnimationFrame(scanLoop);
      } catch {
        setCameraError(
          'Permissão de câmera negada ou câmera indisponível. Você pode fotografar ou enviar uma imagem da galeria.'
        );
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [tab, cameraAttempt, contents, onNotify]);

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const decoded = await decodeQrFromDataUrlOrFile(file);
    if (decoded) {
      setDecodedResult(decoded);
      const match = matchQrPayloadToContent(decoded, contents);
      setMatchedContent(match);
      onNotify('QR Code decodificado da imagem!', 'success');
    } else {
      setDecodedResult(null);
      setMatchedContent(null);
      onNotify('Não foi possível identificar um QR Code nítido nesta imagem.', 'error');
    }
  };

  const handleRegenerateForContent = async () => {
    if (!initialContent) return;
    const payload = buildAuthorizedQrPayload(initialContent);
    const qrDataUrl = await generateQrCodeDataUrl(payload);
    setQrPayload(payload);
    setGeneratedQr(qrDataUrl);
    onSaveQrToContent?.(initialContent, qrDataUrl, payload);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-contain">
      <div
        className="bg-white dark:bg-[#131E2E] w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[92dvh] flex flex-col overflow-y-auto"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-5 py-3.5 flex items-center justify-between border-b border-transparent dark:border-[#2A394E]">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#F28C28]" />
            <h2 className="font-display text-base font-bold">Sistema de QR Code</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Fechar"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs (min 48px touch height) */}
        <div className="grid grid-flow-col auto-cols-fr border-b border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] px-3 pt-2 gap-1.5">
          {initialContent && (
            <button
              type="button"
              onClick={() => setTab('view')}
              className={`min-h-[48px] px-2.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                tab === 'view'
                  ? 'border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2] bg-white dark:bg-[#131E2E]'
                  : 'border-transparent text-slate-500 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-[#E9EDF2]'
              }`}
            >
              QR do Treino
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`min-h-[48px] px-2.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${
              tab === 'camera'
                ? 'border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2] bg-white dark:bg-[#131E2E]'
                : 'border-transparent text-slate-500 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-[#E9EDF2]'
            }`}
          >
            Ler com Câmera
          </button>
          <button
            type="button"
            onClick={() => setTab('image')}
            className={`min-h-[48px] px-2.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${
              tab === 'image'
                ? 'border-[#F28C28] text-[#101B2D] dark:text-[#E9EDF2] bg-white dark:bg-[#131E2E]'
                : 'border-transparent text-slate-500 dark:text-[#9FB0C7] hover:text-[#101B2D] dark:hover:text-[#E9EDF2]'
            }`}
          >
            Ler da Galeria
          </button>
        </div>

        <div className="p-5 space-y-4">
          {tab === 'view' && initialContent && (
            <div className="text-center space-y-4">
              <div>
                <p className="text-xs font-mono text-[#F28C28] font-semibold">
                  {initialContent.manufacturer} · {initialContent.equipmentModel}
                </p>
                <h3 className="font-display font-bold text-sm text-[#101B2D] dark:text-[#E9EDF2] mt-0.5">
                  {initialContent.title}
                </h3>
              </div>

              {generatedQr && (
                <div className="inline-block p-3 bg-white rounded-xl border border-slate-200 shadow-sm">
                  <img src={generatedQr} alt="QR Code gerado" className="w-48 h-48 mx-auto" />
                </div>
              )}

              <p className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] break-all bg-slate-50 dark:bg-[#1B2738] p-2.5 rounded-lg border border-slate-200 dark:border-[#2A394E]">
                {qrPayload}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2">
                {generatedQr && (
                  <a
                    href={generatedQr}
                    download={`qr-${initialContent.equipmentModel.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}.png`}
                    className="min-h-[48px] px-4 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#202A36] dark:hover:bg-[#2A394E] border border-transparent dark:border-[#2A394E]"
                  >
                    <Download className="w-4 h-4 text-[#F28C28]" />
                    Baixar QR PNG
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleRegenerateForContent}
                  className="min-h-[48px] px-4 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Gerar Novo QR
                </button>
              </div>
            </div>
          )}

          {tab === 'camera' && (
            <div className="space-y-3">
              <div className="relative rounded-xl overflow-hidden bg-[#101B2D] aspect-video flex items-center justify-center">
                {cameraError ? (
                  <div className="p-5 text-center space-y-3">
                    <p className="text-xs text-slate-200">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setCameraAttempt((n) => n + 1)}
                      className="min-h-[48px] px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Reiniciar Câmera
                    </button>
                  </div>
                ) : (
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7] flex items-center gap-1.5 flex-1">
                  <Camera className="w-4 h-4 text-[#F28C28] shrink-0" />
                  Aponte a câmera para o QR Code impresso no equipamento.
                </p>
                {!cameraError && decodedResult && (
                  <button
                    type="button"
                    onClick={() => {
                      setDecodedResult(null);
                      setMatchedContent(null);
                      setCameraAttempt((n) => n + 1);
                    }}
                    className="min-h-[48px] px-3 rounded-xl bg-[#101B2D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#F28C28]" />
                    Ler Novamente
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'image' && (
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center gap-2 p-8 rounded-xl border-2 border-dashed border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] hover:border-[#F28C28] cursor-pointer text-center">
                <Upload className="w-7 h-7 text-[#F28C28]" />
                <span className="text-sm font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  Fotografar ou Selecionar QR Code da Galeria
                </span>
                <span className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Suporta JPG, PNG ou WebP com leitura offline imediata
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageFile}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {/* Decoded Result */}
          {decodedResult && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 space-y-2.5">
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                Endereço / Identificador Lido:
              </p>
              <p className="text-xs font-mono text-emerald-950 dark:text-emerald-100 break-all">
                {decodedResult}
              </p>

              {matchedContent ? (
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onOpenContent(matchedContent);
                  }}
                  className="w-full min-h-[48px] py-2.5 px-4 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-bold hover:bg-[#202A36] dark:hover:bg-[#2A394E] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4 text-[#F28C28]" />
                  Abrir Treinamento: {matchedContent.equipmentModel} — {matchedContent.title}
                </button>
              ) : (() => {
                const urlCheck = /^https?:\/\//i.test(decodedResult)
                  ? validateSafeUrl(decodedResult)
                  : { valid: false, normalized: '' };
                if (urlCheck.valid && urlCheck.normalized) {
                  return (
                    <a
                      href={urlCheck.normalized}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[48px] py-2.5 px-4 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Abrir Endereço Externo Lido
                    </a>
                  );
                }
                return (
                  <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                    Nenhum treinamento local correspondente encontrado para este código.
                  </p>
                );
              })()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
