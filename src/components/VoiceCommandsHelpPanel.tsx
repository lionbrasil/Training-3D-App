import React, { useState } from 'react';
import { HelpCircle, Mic, Send, Volume2, VolumeX, X } from 'lucide-react';
import { VOICE_HELP_COMMANDS } from '../hooks/useVoiceTrainingAssistant';
import { VoiceEngineState } from '../services/voiceCommandService';

interface VoiceCommandsHelpPanelProps {
  open: boolean;
  onClose: () => void;
  voiceActive: boolean;
  voiceEngineState: VoiceEngineState;
  voiceStatus: string | null;
  instructorSpeaking: boolean;
  instructorSubtitle: string | null;
  onToggleVoice: () => void;
  onStopSpeaking: () => void;
  onSubmitCommandText: (text: string) => void;
}

export const VoiceCommandsHelpPanel: React.FC<VoiceCommandsHelpPanelProps> = ({
  open,
  onClose,
  voiceActive,
  voiceEngineState,
  voiceStatus,
  instructorSpeaking,
  instructorSubtitle,
  onToggleVoice,
  onStopSpeaking,
  onSubmitCommandText,
}) => {
  const [textInput, setTextInput] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = textInput.trim();
    if (!val) return;
    onSubmitCommandText(val);
    setTextInput('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Comandos de Voz do Treinamento 3D"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] shadow-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-[#F28C28]" />
              Comandos de Voz e Instrutor IA (PT-BR / EN)
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-0.5">
              Fale comandos diretos ou faça perguntas naturais sobre o equipamento e seus componentes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ajuda de voz"
            className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-[#2A394E] flex items-center justify-center text-slate-500 hover:text-[#101B2D] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E]">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                voiceEngineState === 'error'
                  ? 'bg-red-500'
                  : instructorSpeaking || voiceEngineState === 'speaking'
                  ? 'bg-amber-400'
                  : voiceEngineState === 'processing'
                  ? 'bg-sky-400'
                  : voiceActive || voiceEngineState === 'listening'
                  ? 'bg-emerald-500'
                  : 'bg-slate-400'
              }`}
            />
            <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] truncate">
              {instructorSpeaking
                ? 'Instrutor falando...'
                : voiceStatus || (voiceActive ? 'Estou ouvindo...' : 'Microfone desligado')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {instructorSpeaking && (
              <button
                type="button"
                onClick={onStopSpeaking}
                className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <VolumeX className="w-3.5 h-3.5" />
                Pare agora
              </button>
            )}
            <button
              type="button"
              onClick={onToggleVoice}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                voiceActive
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#101B2D] text-white border border-[#F28C28]/50'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {voiceActive ? 'Desativar Mic' : 'Ativar Mic'}
            </button>
          </div>
        </div>

        {instructorSubtitle && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-[#101B2D] dark:text-amber-100 flex items-start gap-2">
            <Volume2 className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" />
            <p className="leading-relaxed">{instructorSubtitle}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder='Digite um comando ou pergunta (ex: "Onde fica a bomba hidráulica?")'
            className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Enviar
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {VOICE_HELP_COMMANDS.map((cmd) => (
            <button
              key={cmd.pt}
              type="button"
              onClick={() => onSubmitCommandText(cmd.pt)}
              className="text-left p-2.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                  {cmd.pt}
                </span>
                <span className="text-[10px] font-mono text-[#F28C28] shrink-0">
                  {cmd.en}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] mt-0.5">
                {cmd.desc}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
