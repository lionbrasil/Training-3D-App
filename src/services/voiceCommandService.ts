export type VoiceCommandAction =
  | 'open_3d'
  | 'select_equipment'
  | 'rotate_left'
  | 'rotate_right'
  | 'view_front'
  | 'view_side'
  | 'view_rear'
  | 'view_top'
  | 'zoom_in'
  | 'zoom_out'
  | 'center'
  | 'reset'
  | 'show_components'
  | 'hide_components'
  | 'highlight_engine'
  | 'highlight_hydraulic_pump'
  | 'show_hydraulic_system'
  | 'show_electrical_system'
  | 'explode'
  | 'reassemble'
  | 'show_inspection_points'
  | 'open_manual'
  | 'open_document'
  | 'open_video'
  | 'open_link'
  | 'back_to_3d';

export interface VoiceCommandMatch {
  matched: boolean;
  action: VoiceCommandAction | 'unknown';
  transcript: string;
  normalized: string;
  equipmentQuery?: string;
  feedbackText: string;
}

export function normalizeVoiceText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseVoiceCommand(transcript: string): VoiceCommandMatch {
  const normalized = normalizeVoiceText(transcript);
  if (!normalized) {
    return {
      matched: false,
      action: 'unknown',
      transcript,
      normalized,
      feedbackText: 'Nenhum comando de voz reconhecido.',
    };
  }

  // Ordered from most specific to general to avoid false collisions
  if (
    /\bvoltar\b.*\b(modelo\s*3d|visualizador\s*3d|3d)\b/.test(normalized) ||
    normalized === 'voltar ao modelo' ||
    normalized === 'voltar ao 3d'
  ) {
    return {
      matched: true,
      action: 'back_to_3d',
      transcript,
      normalized,
      feedbackText: 'Voltando ao visualizador 3D.',
    };
  }

  if (/\babrir\b.*\bmodelo\s*3d\b/.test(normalized) || normalized === 'abrir 3d') {
    return {
      matched: true,
      action: 'open_3d',
      transcript,
      normalized,
      feedbackText: 'Abrindo modelo 3D.',
    };
  }

  const eqMatch = normalized.match(
    /(?:selecionar|abrir|carregar)\s+(?:o\s+)?equipamento\s+(.+)$/
  );
  if (eqMatch && eqMatch[1]?.trim()) {
    const query = eqMatch[1].trim();
    return {
      matched: true,
      action: 'select_equipment',
      transcript,
      normalized,
      equipmentQuery: query,
      feedbackText: `Selecionando equipamento ${query}.`,
    };
  }

  if (
    /\b(girar|virar|rotacionar)\b.*\besquerda\b/.test(normalized) ||
    normalized === 'esquerda'
  ) {
    return {
      matched: true,
      action: 'rotate_left',
      transcript,
      normalized,
      feedbackText: 'Girando para a esquerda.',
    };
  }

  if (
    /\b(girar|virar|rotacionar)\b.*\bdireita\b/.test(normalized) ||
    normalized === 'direita'
  ) {
    return {
      matched: true,
      action: 'rotate_right',
      transcript,
      normalized,
      feedbackText: 'Girando para a direita.',
    };
  }

  if (/\b(vista|visao)\s+frontal\b/.test(normalized) || normalized === 'frente') {
    return {
      matched: true,
      action: 'view_front',
      transcript,
      normalized,
      feedbackText: 'Aplicando vista frontal.',
    };
  }

  if (/\b(vista|visao)\s+lateral\b/.test(normalized) || normalized === 'lateral') {
    return {
      matched: true,
      action: 'view_side',
      transcript,
      normalized,
      feedbackText: 'Aplicando vista lateral.',
    };
  }

  if (/\b(vista|visao)\s+traseira\b/.test(normalized) || normalized === 'traseira') {
    return {
      matched: true,
      action: 'view_rear',
      transcript,
      normalized,
      feedbackText: 'Aplicando vista traseira.',
    };
  }

  if (/\b(vista|visao)\s+superior\b/.test(normalized) || normalized === 'vista topo') {
    return {
      matched: true,
      action: 'view_top',
      transcript,
      normalized,
      feedbackText: 'Aplicando vista superior.',
    };
  }

  if (/\b(aproximar|zoom mais|dar zoom|mais perto)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'zoom_in',
      transcript,
      normalized,
      feedbackText: 'Aproximando zoom.',
    };
  }

  if (/\b(afastar|zoom menos|tirar zoom|mais longe)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'zoom_out',
      transcript,
      normalized,
      feedbackText: 'Afastando zoom.',
    };
  }

  if (/\b(centralizar|focar modelo|enquadrar)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'center',
      transcript,
      normalized,
      feedbackText: 'Centralizando modelo.',
    };
  }

  if (/\b(resetar|reiniciar vista|restaurar vista)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'reset',
      transcript,
      normalized,
      feedbackText: 'Resetando visualização 3D.',
    };
  }

  if (/\b(mostrar|exibir|abrir)\s+(os\s+)?(componentes|pecas)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'show_components',
      transcript,
      normalized,
      feedbackText: 'Mostrando lista de componentes.',
    };
  }

  if (/\b(ocultar|esconder|fechar)\s+(os\s+)?(componentes|pecas)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'hide_components',
      transcript,
      normalized,
      feedbackText: 'Ocultando lista de componentes.',
    };
  }

  if (/\b(destacar|focar|mostrar)\s+(o\s+)?bomba\s+hidraulica\b/.test(normalized) || normalized === 'bomba hidraulica') {
    return {
      matched: true,
      action: 'highlight_hydraulic_pump',
      transcript,
      normalized,
      feedbackText: 'Destacando bomba hidráulica.',
    };
  }

  if (/\b(destacar|focar|mostrar)\s+(o\s+)?motor\b/.test(normalized)) {
    return {
      matched: true,
      action: 'highlight_engine',
      transcript,
      normalized,
      feedbackText: 'Destacando motor.',
    };
  }

  if (/\b(mostrar|exibir|destacar)\s+(o\s+)?sistema\s+hidraulico\b/.test(normalized)) {
    return {
      matched: true,
      action: 'show_hydraulic_system',
      transcript,
      normalized,
      feedbackText: 'Mostrando sistema hidráulico.',
    };
  }

  if (/\b(mostrar|exibir|destacar)\s+(o\s+)?sistema\s+eletrico\b/.test(normalized)) {
    return {
      matched: true,
      action: 'show_electrical_system',
      transcript,
      normalized,
      feedbackText: 'Mostrando sistema elétrico.',
    };
  }

  if (/\b(explodir|vista explodida)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'explode',
      transcript,
      normalized,
      feedbackText: 'Explodindo modelo 3D.',
    };
  }

  if (/\b(remontar|montar modelo|fechar explosao)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'reassemble',
      transcript,
      normalized,
      feedbackText: 'Remontando modelo 3D.',
    };
  }

  if (/\b(mostrar|exibir|ver)\s+(os\s+)?pontos\s+de\s+inspecao\b/.test(normalized) || normalized === 'pontos de inspecao') {
    return {
      matched: true,
      action: 'show_inspection_points',
      transcript,
      normalized,
      feedbackText: 'Mostrando pontos de inspeção.',
    };
  }

  if (/\babrir\s+(o\s+)?manual\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_manual',
      transcript,
      normalized,
      feedbackText: 'Abrindo manual técnico.',
    };
  }

  if (/\babrir\s+(o\s+)?(documento|pdf)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_document',
      transcript,
      normalized,
      feedbackText: 'Abrindo documento técnico.',
    };
  }

  if (/\babrir\s+(o\s+)?video\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_video',
      transcript,
      normalized,
      feedbackText: 'Abrindo vídeo.',
    };
  }

  if (/\babrir\s+(o\s+)?link\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_link',
      transcript,
      normalized,
      feedbackText: 'Abrindo link no visualizador interno.',
    };
  }

  return {
    matched: false,
    action: 'unknown',
    transcript,
    normalized,
    feedbackText: `Comando não reconhecido: "${transcript}"`,
  };
}

export function isVoiceRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function playVoiceFeedbackTone(kind: 'recognized' | 'start' | 'error' = 'recognized'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = kind === 'error' ? 280 : kind === 'start' ? 520 : 760;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    window.setTimeout(() => ctx.close().catch(() => undefined), 220);
  } catch {
    // ignore Web Audio restrictions
  }
}

export function speakVoiceFeedback(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'pt-BR';
    utter.rate = 1.08;
    utter.volume = 0.7;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore TTS failures
  }
}

export interface VoiceRecognitionController {
  start: () => boolean;
  stop: () => void;
  isSupported: () => boolean;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function createVoiceRecognitionController(callbacks: {
  onCommand: (match: VoiceCommandMatch) => void;
  onInterim?: (text: string) => void;
  onStateChange?: (active: boolean, statusText: string) => void;
  onError?: (message: string) => void;
  speakFeedback?: boolean;
}): VoiceRecognitionController {
  let recognition: SpeechRecognitionInstance | null = null;
  let desiredActive = false;

  const stop = () => {
    desiredActive = false;
    try {
      recognition?.stop();
    } catch {
      // ignore
    }
    recognition = null;
    callbacks.onStateChange?.(false, 'Comando de voz desativado.');
  };

  const start = (): boolean => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      const msg =
        'Reconhecimento de voz não é suportado neste navegador (use Chrome/Edge/Android ou Safari recente).';
      callbacks.onError?.(msg);
      return false;
    }

    if (recognition) {
      stop();
    }

    desiredActive = true;
    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      playVoiceFeedbackTone('start');
      callbacks.onStateChange?.(true, 'Ouvindo comandos em Português...');
    };

    rec.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const transcript = res?.[0]?.transcript || '';
        if (!transcript) continue;
        if (!res.isFinal) {
          callbacks.onInterim?.(transcript);
          continue;
        }
        const match = parseVoiceCommand(transcript);
        if (match.matched) {
          playVoiceFeedbackTone('recognized');
          if (callbacks.speakFeedback) {
            speakVoiceFeedback(match.feedbackText);
          }
        } else {
          playVoiceFeedbackTone('error');
        }
        callbacks.onCommand(match);
      }
    };

    rec.onerror = (ev) => {
      const code = ev?.error || 'unknown';
      if (code === 'no-speech' && desiredActive) {
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        desiredActive = false;
        const msg =
          'Permissão do microfone negada. Libere o acesso nas configurações do navegador para usar comandos de voz.';
        callbacks.onError?.(msg);
        callbacks.onStateChange?.(false, msg);
        return;
      }
      if (code !== 'aborted') {
        callbacks.onError?.(`Falha no reconhecimento de voz (${code}).`);
      }
    };

    rec.onend = () => {
      if (desiredActive) {
        window.setTimeout(() => {
          if (!desiredActive) return;
          try {
            rec.start();
          } catch {
            desiredActive = false;
            callbacks.onStateChange?.(false, 'Reconhecimento de voz encerrado.');
          }
        }, 250);
      } else {
        callbacks.onStateChange?.(false, 'Comando de voz desativado.');
      }
    };

    recognition = rec;
    try {
      rec.start();
      return true;
    } catch {
      desiredActive = false;
      callbacks.onError?.('Não foi possível iniciar o microfone neste dispositivo.');
      return false;
    }
  };

  return {
    start,
    stop,
    isSupported: isVoiceRecognitionSupported,
  };
}

export const VOICE_COMMANDS_HELP: Array<{ category: string; phrases: string[] }> = [
  {
    category: 'Navegação 3D',
    phrases: [
      'abrir modelo 3D',
      'selecionar equipamento [nome]',
      'girar para esquerda',
      'girar para direita',
      'vista frontal',
      'vista lateral',
      'vista traseira',
      'vista superior',
      'aproximar',
      'afastar',
      'centralizar',
      'resetar',
    ],
  },
  {
    category: 'Análise Técnica',
    phrases: [
      'mostrar componentes',
      'ocultar componentes',
      'destacar motor',
      'destacar bomba hidráulica',
      'mostrar sistema hidráulico',
      'mostrar sistema elétrico',
      'explodir modelo',
      'remontar modelo',
      'mostrar pontos de inspeção',
    ],
  },
  {
    category: 'Arquivos & Voltar',
    phrases: [
      'abrir manual',
      'abrir documento',
      'abrir vídeo',
      'abrir link',
      'voltar ao modelo 3D',
    ],
  },
];
