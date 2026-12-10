import React, { useState } from 'react';
import { Download, Image as ImageIcon, Sparkles, Upload, X } from 'lucide-react';
import { parseJsonResponseSafe, validateUploadedFile } from '../utils/security';
import { buildAuthHeaders } from '../services/authService';

interface ImageStudioModalProps {
  initialImage?: string;
  onApplyImage?: (dataUrl: string) => void;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const ImageStudioModal: React.FC<ImageStudioModalProps> = ({
  initialImage,
  onApplyImage,
  onClose,
  onNotify,
}) => {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'4:3' | '16:9' | '1:1' | '3:4'>('4:3');
  const [imageSize, setImageSize] = useState<'1K' | '2K'>('1K');
  const [sourceImage, setSourceImage] = useState<string>(initialImage || '');
  const [resultImage, setResultImage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleUploadSource = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify(check.error || 'Imagem inválida.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setSourceImage(String(reader.result || ''));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      onNotify('Descreva a imagem técnica que deseja criar ou editar.', 'error');
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      const mimeMatch = sourceImage.match(/^data:([^;]+);base64,/);
      const res = await fetch('/api/images/generate', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          prompt: prompt.trim(),
          aspectRatio,
          imageSize,
          sourceImageBase64: sourceImage || undefined,
          sourceImageMimeType: mimeMatch?.[1] || 'image/png',
        }),
      });
      const data = await parseJsonResponseSafe<{ imageUrl?: string; error?: string }>(
        res,
        'Falha ao gerar imagem técnica.'
      );
      if (!res.ok || !data.imageUrl) {
        throw new Error(data.error || 'Falha ao gerar imagem técnica.');
      }
      setResultImage(data.imageUrl);
      onNotify('Imagem técnica gerada com sucesso!', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao gerar imagem.';
      setErrorMessage(msg);
      onNotify(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] overflow-y-auto">
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-6 py-4 flex items-center justify-between border-b border-transparent dark:border-[#2A394E]">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#F28C28]" />
            <div>
              <h2 className="font-display text-base font-bold">
                Estúdio de Ilustrações e Edição Técnica
              </h2>
              <p className="text-[11px] text-slate-300 dark:text-[#9FB0C7]">
                Crie ou edite diagramas de equipamentos com comandos de texto (gemini-nano-banana-2.1).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleGenerate} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="border border-slate-200 dark:border-[#2A394E] rounded-xl p-3 bg-slate-50 dark:bg-[#1B2738] space-y-2">
              <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                Imagem Base (Opcional — para Edição)
              </span>
              {sourceImage ? (
                <div className="relative">
                  <img
                    src={sourceImage}
                    alt="Base para edição"
                    className="w-full h-36 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E]"
                  />
                  <button
                    type="button"
                    onClick={() => setSourceImage('')}
                    className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/70 text-white hover:bg-black cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="h-36 rounded-lg border border-dashed border-slate-300 dark:border-[#2A394E] flex flex-col items-center justify-center text-xs text-slate-400 dark:text-[#7C90AB] gap-1">
                  <ImageIcon className="w-6 h-6" />
                  <span>Modo Criação (sem imagem base)</span>
                </div>
              )}
              <label className="w-full py-2 px-3 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] inline-flex items-center justify-center gap-1.5 hover:border-[#F28C28] cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#F28C28]" />
                Carregar Foto para Editar
                <input type="file" accept="image/*" onChange={handleUploadSource} className="hidden" />
              </label>
            </div>

            <div className="border border-slate-200 dark:border-[#2A394E] rounded-xl p-3 bg-slate-50 dark:bg-[#1B2738] space-y-2">
              <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">Resultado</span>
              {resultImage ? (
                <img
                  src={resultImage}
                  alt="Imagem gerada"
                  className="w-full h-36 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E]"
                />
              ) : (
                <div className="h-36 rounded-lg border border-dashed border-slate-300 dark:border-[#2A394E] flex flex-col items-center justify-center text-xs text-slate-400 dark:text-[#7C90AB] text-center px-4">
                  {loading ? 'Processando ilustração técnica...' : 'A imagem gerada aparecerá aqui.'}
                </div>
              )}
              {resultImage && (
                <div className="flex gap-2">
                  {onApplyImage && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyImage(resultImage);
                        onClose();
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold cursor-pointer"
                    >
                      Aplicar no Cadastro
                    </button>
                  )}
                  <a
                    href={resultImage}
                    download="lion-mining-diagrama.png"
                    className="py-2 px-3 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                    PNG
                  </a>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
              Comando de Texto (Criação ou Edição) *
            </label>
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                sourceImage
                  ? 'Ex: Destacar o bloco de válvulas hidráulicas em laranja industrial e adicionar setas técnicas de fluxo.'
                  : 'Ex: Vista em corte técnico de um cilindro hidráulico de escavadeira de mineração com fundo grafite.'
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Proporção
              </label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              >
                <option value="4:3">4:3 (Card Técnico)</option>
                <option value="16:9">16:9 (Widescreen)</option>
                <option value="1:1">1:1 (Quadrado)</option>
                <option value="3:4">3:4 (Vertical)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Resolução
              </label>
              <select
                value={imageSize}
                onChange={(e) => setImageSize(e.target.value as typeof imageSize)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              >
                <option value="1K">1K (Padrão)</option>
                <option value="2K">2K (Alta Definição)</option>
              </select>
            </div>
          </div>

          {errorMessage && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-200">
              {errorMessage}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-700 dark:text-[#9FB0C7] hover:bg-slate-50 dark:hover:bg-[#1B2738] cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#F28C28] hover:bg-[#202A36] dark:hover:bg-[#e07d1d] disabled:opacity-50 text-white dark:text-[#101B2D] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F28C28] dark:text-[#101B2D]" />
              {loading ? 'Gerando...' : sourceImage ? 'Editar Imagem' : 'Criar Imagem'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
