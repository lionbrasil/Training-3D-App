export type VoiceEngineState = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

export type VoiceCommandAction =
  | 'stop_speaking'
  | 'start_training'
  | 'next_step'
  | 'prev_step'
  | 'repeat_step'
  | 'explain_again'
  | 'try_again'
  | 'continue_training'
  | 'end_training'
  | 'show_component'
  | 'rotate_start'
  | 'rotate_stop'
  | 'help'
  | 'ask_ai'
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
  language: 'pt-BR' | 'en';
  equipmentQuery?: string;
  componentQuery?: string;
  questionText?: string;
  feedbackText: string;
}

export const VOICE_STATUS_MESSAGES = {
  LISTENING: 'Estou ouvindo...',
  IDENTIFIED: 'Comando identificado.',
  PROCESSING: 'Processando sua pergunta...',
  NOT_UNDERSTOOD: 'Não entendi. Pode repetir?',
  MIC_UNAVAILABLE: 'Microfone indisponível.',
  DISABLED: 'Comando de voz desativado.',
} as const;

export function normalizeVoiceText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s?-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectUtteranceLanguage(normalized: string, raw: string): 'pt-BR' | 'en' {
  const englishHits =
    /\b(start|next|back|previous|repeat|explain|stop|now|continue|resume|try|again|show|rotate|spin|zoom|help|end|finish|where|what|how|why|equipment|component|engine|pump|hydraulic|electrical|training)\b/.test(
      normalized
    );
  const portugueseHits =
    /\b(iniciar|proximo|proxima|voltar|repetir|explicar|novamente|pare|agora|continuar|retomar|mostrar|girar|parar|rotacao|aproximar|afastar|ajuda|encerrar|finalizar|onde|fica|qual|como|equipamento|componente|motor|bomba|hidraulica|hidraulico|eletrico|treinamento)\b/.test(
      normalized
    );
  if (englishHits && !portugueseHits) return 'en';
  if (/\b(stop now|try again|start training|end training|next step|zoom in|zoom out)\b/.test(normalized)) {
    return 'en';
  }
  if (/[ãõçáéíóúâêô]/i.test(raw)) return 'pt-BR';
  return 'pt-BR';
}

function stripQuestionSuffix(raw: string): string {
  return raw.replace(/\?/g, '').trim();
}

export function parseVoiceCommand(
  transcript: string,
  options: { isInstructorSpeaking?: boolean } = {}
): VoiceCommandMatch {
  const rawTrimmed = String(transcript || '').trim();
  const normalizedWithQ = normalizeVoiceText(rawTrimmed);
  const normalized = stripQuestionSuffix(normalizedWithQ);
  const language = detectUtteranceLanguage(normalized, rawTrimmed);

  if (!normalized) {
    return {
      matched: false,
      action: 'unknown',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: VOICE_STATUS_MESSAGES.NOT_UNDERSTOOD,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. PRIORITY #1: INTERRUPT / STOP SPEAKING ("Pare agora" / "Stop Now")
  // ---------------------------------------------------------------------------
  if (
    /\b(pare|para)\s+agora\b/.test(normalized) ||
    /\b(pare|para|interromper|parar|cancelar)\s+(de\s+falar|a\s+fala|fala|audio|narracao)\b/.test(normalized) ||
    /\b(stop\s+now|istop\s+nau|estop\s+now|stopp\s+now|stop\s+talking|stop\s+speaking|be\s+quiet|shut\s+up)\b/.test(
      normalized
    ) ||
    normalized === 'silencio' ||
    normalized === 'quiet' ||
    normalized === 'pare' ||
    normalized === 'para' ||
    normalized === 'stop' ||
    (options.isInstructorSpeaking && /\b(pare|stop|silencio|quiet)\b/.test(normalized))
  ) {
    return {
      matched: true,
      action: 'stop_speaking',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: language === 'en' ? 'Audio stopped.' : 'Fala interrompida.',
    };
  }

  // ---------------------------------------------------------------------------
  // 2. SPECIFIC NAVIGATION / BACK TO 3D (must precede generic "voltar"/"back")
  // ---------------------------------------------------------------------------
  if (
    /\b(voltar|retornar)\b.*\b(modelo\s*3d|visualizador\s*3d|3d)\b/.test(normalized) ||
    /\bback\s+to\s+(the\s+)?(3d|model|viewer)\b/.test(normalized) ||
    normalized === 'voltar ao modelo' ||
    normalized === 'voltar ao 3d'
  ) {
    return {
      matched: true,
      action: 'back_to_3d',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Voltando ao visualizador 3D.',
    };
  }

  // ---------------------------------------------------------------------------
  // 3. GUIDED TRAINING WORKFLOW COMMANDS (PT-BR & EN)
  // ---------------------------------------------------------------------------

  // "Try again" MUST NEVER be confused with "Start training"
  if (
    /\b(try\s+again|try\s+it\s+again|trai\s+aguem|trai\s+again)\b/.test(normalized) ||
    /\b(tentar|tente|tenta)\s+(novamente|de\s+novo|outra\s+vez)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'try_again',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en'
          ? 'Repeating the last instruction.'
          : 'Repetindo a última instrução.',
    };
  }

  if (
    /\b(iniciar|comecar|abrir)\s+(o\s+)?(treinamento|treinamento\s+guiado|sessao|aula)\b/.test(normalized) ||
    /\b(start|begin|launch)\s+(the\s+)?(training|guided\s+training|session)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'start_training',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Starting guided training.' : 'Iniciando treinamento guiado.',
    };
  }

  if (
    /\b(encerrar|finalizar|terminar|concluir|parar|sair\s+do)\s+(o\s+)?(treinamento|sessao|aula)\b/.test(
      normalized
    ) ||
    /\b(end|finish|stop|complete|exit)\s+(the\s+)?(training|session)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'end_training',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Ending training session.' : 'Encerrando treinamento.',
    };
  }

  if (
    /\b(explicar|explica|explique)\s+(novamente|de\s+novo|outra\s+vez)\b/.test(normalized) ||
    /\b(explain\s+again|explain\s+it\s+again|re\s*explain)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'explain_again',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Explaining current step again.' : 'Reapresentando a explicação.',
    };
  }

  if (
    /\b(repetir|repete|repita)\b/.test(normalized) ||
    /\b(repeat|repeat\s+step|repeat\s+instruction|say\s+again)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'repeat_step',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Repeating explanation.' : 'Repetindo a explicação.',
    };
  }

  if (
    /\b(continuar|retomar|prosseguir)\b(\s+(o\s+)?treinamento)?/.test(normalized) ||
    /\b(continue|resume|keep\s+going)\b(\s+(the\s+)?training)?/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'continue_training',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Resuming training.' : 'Retomando o treinamento.',
    };
  }

  if (
    /\b(proximo|proxima|avancar|seguinte)\b/.test(normalized) ||
    /\b(next|next\s+step|next\s+stage|go\s+forward|forward)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'next_step',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: language === 'en' ? 'Advancing to next step.' : 'Avançando para a próxima etapa.',
    };
  }

  if (
    /^(voltar|anterior|retroceder)$/.test(normalized) ||
    /\b(voltar|retornar)\s+(uma\s+)?(etapa|passo)\b/.test(normalized) ||
    /\b(etapa|passo)\s+anterior\b/.test(normalized) ||
    /^(back|go\s+back|previous|prev)$/.test(normalized) ||
    /\b(previous\s+step|previous\s+stage|step\s+back|go\s+back)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'prev_step',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: language === 'en' ? 'Returning to previous step.' : 'Retornando à etapa anterior.',
    };
  }

  if (
    /\b(ajuda|comandos\s+de\s+voz|quais\s+(os\s+)?comandos|o\s+que\s+posso\s+dizer)\b/.test(normalized) ||
    normalized === 'comandos' ||
    /\b(help|voice\s+help|list\s+commands|what\s+can\s+i\s+say)\b/.test(normalized) ||
    normalized === 'commands'
  ) {
    return {
      matched: true,
      action: 'help',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en'
          ? 'Showing available voice commands.'
          : 'Apresentando os comandos de voz disponíveis.',
    };
  }

  // ---------------------------------------------------------------------------
  // 4. 3D VIEWER & COMPONENT COMMANDS (PT-BR & EN)
  // ---------------------------------------------------------------------------
  if (
    /\babrir\b.*\bmodelo\s*3d\b/.test(normalized) ||
    /\bopen\b.*\b3d\b/.test(normalized) ||
    normalized === 'abrir 3d' ||
    normalized === 'open 3d'
  ) {
    return {
      matched: true,
      action: 'open_3d',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Abrindo modelo 3D.',
    };
  }

  const eqMatch = normalized.match(
    /(?:selecionar|abrir|carregar|select|open|load)\s+(?:o\s+|the\s+)?(?:equipamento|equipment|machine)\s+(.+)$/
  );
  if (eqMatch && eqMatch[1]?.trim()) {
    const query = eqMatch[1].trim();
    return {
      matched: true,
      action: 'select_equipment',
      transcript: rawTrimmed,
      normalized,
      language,
      equipmentQuery: query,
      feedbackText: `Selecionando equipamento ${query}.`,
    };
  }

  // Continuous rotation start / stop ("Girar equipamento" / "Parar rotação")
  if (
    /\b(parar|para|interromper|desativar|pausar)\s+(a\s+|o\s+)?(rotacao|giro)\b/.test(normalized) ||
    /\bparar\s+de\s+girar\b/.test(normalized) ||
    /\b(stop|halt|pause|disable)\s+(the\s+)?(rotation|rotating|spinning|auto\s*rotate)\b/.test(
      normalized
    )
  ) {
    return {
      matched: true,
      action: 'rotate_stop',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: language === 'en' ? 'Rotation stopped.' : 'Rotação do modelo interrompida.',
    };
  }

  if (
    /\b(girar|virar|rotacionar)\b.*\besquerda\b/.test(normalized) ||
    /\b(rotate|turn)\b.*\bleft\b/.test(normalized) ||
    normalized === 'esquerda' ||
    normalized === 'left'
  ) {
    return {
      matched: true,
      action: 'rotate_left',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Girando para a esquerda.',
    };
  }

  if (
    /\b(girar|virar|rotacionar)\b.*\bdireita\b/.test(normalized) ||
    /\b(rotate|turn)\b.*\bright\b/.test(normalized) ||
    normalized === 'direita' ||
    normalized === 'right'
  ) {
    return {
      matched: true,
      action: 'rotate_right',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Girando para a direita.',
    };
  }

  if (
    /\b(girar|rotacionar|rodar)\s+(o\s+|a\s+)?(equipamento|maquina|modelo|3d)\b/.test(normalized) ||
    /\b(ativar|iniciar)\s+(a\s+)?rotacao\b/.test(normalized) ||
    /\b(rotate|spin)\s+(the\s+)?(equipment|machine|model|3d)\b/.test(normalized) ||
    /\b(start\s+rotation|auto\s*rotate)\b/.test(normalized) ||
    normalized === 'girar'
  ) {
    return {
      matched: true,
      action: 'rotate_start',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Rotating 3D equipment.' : 'Ativando rotação do equipamento 3D.',
    };
  }

  if (
    /\b(vista|visao)\s+frontal\b/.test(normalized) ||
    /\bfront\s+view\b/.test(normalized) ||
    normalized === 'frente' ||
    normalized === 'front'
  ) {
    return {
      matched: true,
      action: 'view_front',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Aplicando vista frontal.',
    };
  }

  if (
    /\b(vista|visao)\s+lateral\b/.test(normalized) ||
    /\bside\s+view\b/.test(normalized) ||
    normalized === 'lateral'
  ) {
    return {
      matched: true,
      action: 'view_side',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Aplicando vista lateral.',
    };
  }

  if (
    /\b(vista|visao)\s+traseira\b/.test(normalized) ||
    /\b(rear|back)\s+view\b/.test(normalized) ||
    normalized === 'traseira'
  ) {
    return {
      matched: true,
      action: 'view_rear',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Aplicando vista traseira.',
    };
  }

  if (
    /\b(vista|visao)\s+superior\b/.test(normalized) ||
    /\btop\s+view\b/.test(normalized) ||
    normalized === 'vista topo'
  ) {
    return {
      matched: true,
      action: 'view_top',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Aplicando vista superior.',
    };
  }

  if (
    /\b(aproximar|zoom\s+mais|dar\s+zoom|mais\s+perto|aumentar\s+zoom)\b/.test(normalized) ||
    /\b(zoom\s+in|closer|magnify)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'zoom_in',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: language === 'en' ? 'Zooming in.' : 'Aproximando zoom.',
    };
  }

  if (
    /\b(afastar|zoom\s+menos|tirar\s+zoom|mais\s+longe|diminuir\s+zoom)\b/.test(normalized) ||
    /\b(zoom\s+out|further)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'zoom_out',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: language === 'en' ? 'Zooming out.' : 'Afastando zoom.',
    };
  }

  if (/\b(centralizar|focar\s+modelo|enquadrar|center\s+model|center\s+camera)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'center',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Centralizando modelo.',
    };
  }

  if (/\b(resetar|reiniciar\s+vista|restaurar\s+vista|reset\s+view|reset\s+camera)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'reset',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Resetando visualização 3D.',
    };
  }

  // Plural components drawer ("Mostrar componentes" / "Ocultar componentes")
  if (
    /\b(mostrar|exibir|abrir)\s+(os\s+)?(componentes|pecas)\b/.test(normalized) ||
    /\b(show|open|list)\s+(all\s+)?(components|parts)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'show_components',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Mostrando lista de componentes.',
    };
  }

  if (
    /\b(ocultar|esconder|fechar)\s+(os\s+)?(componentes|pecas)\b/.test(normalized) ||
    /\b(hide|close)\s+(the\s+)?(components|parts)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'hide_components',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Ocultando lista de componentes.',
    };
  }

  // Singular component highlight ("Mostrar componente" / "Show component")
  if (
    /\b(mostrar|destacar|focar|exibir)\s+(o\s+)?(componente|peca)(\s+selecionado|\s+atual)?\b/.test(
      normalized
    ) ||
    /\b(show|highlight|focus)\s+(the\s+|selected\s+)?(component|part)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'show_component',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText:
        language === 'en' ? 'Highlighting selected component.' : 'Destacando componente selecionado.',
    };
  }

  if (
    /\b(destacar|focar|mostrar|highlight|show|focus)\s+(a\s+|o\s+|the\s+)?(bomba\s+hidraulica|hydraulic\s+pump)\b/.test(
      normalized
    ) ||
    normalized === 'bomba hidraulica' ||
    normalized === 'hydraulic pump'
  ) {
    return {
      matched: true,
      action: 'highlight_hydraulic_pump',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Destacando bomba hidráulica.',
    };
  }

  if (
    /\b(destacar|focar|mostrar|highlight|show|focus)\s+(o\s+|the\s+)?(motor|engine)\b/.test(normalized)
  ) {
    return {
      matched: true,
      action: 'highlight_engine',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Destacando motor.',
    };
  }

  if (
    /\b(mostrar|exibir|destacar|show|highlight)\s+(o\s+|the\s+)?(sistema\s+hidraulico|hydraulic\s+system)\b/.test(
      normalized
    )
  ) {
    return {
      matched: true,
      action: 'show_hydraulic_system',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Mostrando sistema hidráulico.',
    };
  }

  if (
    /\b(mostrar|exibir|destacar|show|highlight)\s+(o\s+|the\s+)?(sistema\s+eletrico|electrical\s+system)\b/.test(
      normalized
    )
  ) {
    return {
      matched: true,
      action: 'show_electrical_system',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Mostrando sistema elétrico.',
    };
  }

  if (/\b(explodir|vista\s+explodida|explode\s+model|exploded\s+view)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'explode',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Explodindo modelo 3D.',
    };
  }

  if (/\b(remontar|montar\s+modelo|fechar\s+explosao|reassemble|collapse\s+model)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'reassemble',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Remontando modelo 3D.',
    };
  }

  if (
    /\b(mostrar|exibir|ver|show)\s+(os\s+|the\s+)?(pontos\s+de\s+inspecao|inspection\s+points)\b/.test(
      normalized
    ) ||
    normalized === 'pontos de inspecao'
  ) {
    return {
      matched: true,
      action: 'show_inspection_points',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Mostrando pontos de inspeção.',
    };
  }

  if (/\b(abrir|open)\s+(o\s+|the\s+)?manual\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_manual',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Abrindo manual técnico.',
    };
  }

  if (/\b(abrir|open)\s+(o\s+|the\s+)?(documento|pdf|document)\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_document',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Abrindo documento técnico.',
    };
  }

  if (/\b(abrir|open)\s+(o\s+|the\s+)?video\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_video',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Abrindo vídeo.',
    };
  }

  if (/\b(abrir|open)\s+(o\s+|the\s+)?link\b/.test(normalized)) {
    return {
      matched: true,
      action: 'open_link',
      transcript: rawTrimmed,
      normalized,
      language,
      feedbackText: 'Abrindo link no visualizador interno.',
    };
  }

  // ---------------------------------------------------------------------------
  // 5. NATURAL LANGUAGE QUESTIONS TO AI INSTRUCTOR (e.g. "Onde fica a bomba hidráulica?")
  // ---------------------------------------------------------------------------
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  const hasQuestionCue =
    rawTrimmed.includes('?') ||
    /\b(onde|qual|quais|quem|como|por\s+que|porque|para\s+que|o\s+que|me\s+fale|explique|explica|fale\s+sobre|descreva|funcao|funciona|serve|localizacao|inspecao|falha|problema|where|what|which|how|why|explain|describe|tell\s+me|function|purpose|location)\b/.test(
      normalized
    );

  if (hasQuestionCue || wordCount >= 4) {
    const locMatch = normalized.match(
      /(?:onde\s+(?:fica|esta)|where\s+is|sobre|about|funcao\s+(?:da|do|de)|function\s+of|explique\s+(?:a|o)?)\s+(?:a\s+|o\s+|the\s+)?(.+)$/
    );
    const componentQuery = locMatch?.[1]?.trim();
    return {
      matched: true,
      action: 'ask_ai',
      transcript: rawTrimmed,
      normalized,
      language,
      componentQuery,
      questionText: rawTrimmed,
      feedbackText: VOICE_STATUS_MESSAGES.PROCESSING,
    };
  }

  return {
    matched: false,
    action: 'unknown',
    transcript: rawTrimmed,
    normalized,
    language,
    feedbackText: VOICE_STATUS_MESSAGES.NOT_UNDERSTOOD,
  };
}

export function pickBestVoiceAlternative(
  alternatives: string[],
  options: { isInstructorSpeaking?: boolean } = {}
): VoiceCommandMatch {
  const cleaned = alternatives.map((a) => String(a || '').trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return parseVoiceCommand('', options);
  }
  const parsedList = cleaned.map((alt) => parseVoiceCommand(alt, options));
  // Priority 1: stop_speaking wins across all alternatives
  const stopMatch = parsedList.find((m) => m.action === 'stop_speaking');
  if (stopMatch) return stopMatch;
  // Priority 2: any explicit deterministic command (not ask_ai or unknown)
  const explicitCommand = parsedList.find((m) => m.matched && m.action !== 'ask_ai');
  if (explicitCommand) return explicitCommand;
  // Priority 3: AI question or fallback first alternative
  const aiMatch = parsedList.find((m) => m.action === 'ask_ai');
  return aiMatch || parsedList[0];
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
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    window.setTimeout(() => ctx.close().catch(() => undefined), 200);
  } catch {
    // ignore Web Audio restrictions
  }
}

// ============================================================================
// COORDINATED SPEECH SYNTHESIS MANAGER (Prevents Mic Echo & Chrome 15s Cutoff)
// ============================================================================

type SpeechListener = (speaking: boolean, spokenText: string | null) => void;

const speechListeners = new Set<SpeechListener>();
const activeVoiceControllers = new Set<{
  pauseForSpeech: () => void;
  resumeAfterSpeech: () => void;
  isInstructorSpeaking: () => boolean;
}>();

let currentSpeechEpoch = 0;
let isSpeakingNow = false;
let speechWatchdogTimer: number | null = null;
let speechResumeTimer: number | null = null;
let lastSpokenKey = '';
let lastSpokenAt = 0;

function clearSpeechTimers() {
  if (typeof window === 'undefined') return;
  if (speechWatchdogTimer !== null) {
    window.clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }
  if (speechResumeTimer !== null) {
    window.clearTimeout(speechResumeTimer);
    speechResumeTimer = null;
  }
}

function notifySpeechState(speaking: boolean, text: string | null) {
  isSpeakingNow = speaking;
  for (const listener of speechListeners) {
    try {
      listener(speaking, text);
    } catch {
      // ignore subscriber failure
    }
  }
}

export function subscribeInstructorSpeech(listener: SpeechListener): () => void {
  speechListeners.add(listener);
  return () => {
    speechListeners.delete(listener);
  };
}

export function isInstructorCurrentlySpeaking(): boolean {
  return isSpeakingNow;
}

export function stopInstructorSpeech(): void {
  currentSpeechEpoch += 1;
  clearSpeechTimers();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  const wasSpeaking = isSpeakingNow;
  notifySpeechState(false, null);
  if (wasSpeaking && typeof window !== 'undefined') {
    speechResumeTimer = window.setTimeout(() => {
      for (const ctrl of activeVoiceControllers) {
        ctrl.resumeAfterSpeech();
      }
    }, 240);
  } else {
    for (const ctrl of activeVoiceControllers) {
      ctrl.resumeAfterSpeech();
    }
  }
}

function splitSpeechIntoChunks(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawSentences = cleaned.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buffer = '';
  for (const s of rawSentences) {
    if (!buffer) {
      buffer = s;
    } else if (buffer.length + s.length + 1 <= 170) {
      buffer = `${buffer} ${s}`;
    } else {
      chunks.push(buffer);
      buffer = s;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

export function speakInstructorText(
  text: string,
  options: {
    lang?: 'pt-BR' | 'en-US';
    rate?: number;
    interrupt?: boolean;
    force?: boolean;
    onDone?: () => void;
  } = {}
): boolean {
  const cleanText = String(text || '').trim();
  if (!cleanText) return false;

  const dedupKey = normalizeVoiceText(cleanText);
  const now = Date.now();
  if (!options.force && dedupKey && dedupKey === lastSpokenKey && now - lastSpokenAt < 1400) {
    return false;
  }
  lastSpokenKey = dedupKey;
  lastSpokenAt = now;

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options.onDone?.();
    return false;
  }

  currentSpeechEpoch += 1;
  const epoch = currentSpeechEpoch;
  clearSpeechTimers();

  // Pause all active microphones BEFORE speaking to prevent self-triggering loops
  for (const ctrl of activeVoiceControllers) {
    ctrl.pauseForSpeech();
  }

  if (options.interrupt !== false) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  const chunks = splitSpeechIntoChunks(cleanText);
  if (chunks.length === 0) {
    notifySpeechState(false, null);
    for (const ctrl of activeVoiceControllers) ctrl.resumeAfterSpeech();
    options.onDone?.();
    return false;
  }

  notifySpeechState(true, cleanText);

  const finishSpeech = () => {
    if (epoch !== currentSpeechEpoch) return;
    clearSpeechTimers();
    notifySpeechState(false, null);
    speechResumeTimer = window.setTimeout(() => {
      if (epoch !== currentSpeechEpoch) return;
      for (const ctrl of activeVoiceControllers) {
        ctrl.resumeAfterSpeech();
      }
      options.onDone?.();
    }, 280);
  };

  // Watchdog ensures microphone always resumes even if a mobile browser drops onend
  const estimatedMs = Math.min(45_000, Math.max(5_000, cleanText.length * 85 + 3_500));
  speechWatchdogTimer = window.setTimeout(() => {
    if (epoch === currentSpeechEpoch) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      finishSpeech();
    }
  }, estimatedMs);

  const speakChunkAt = (idx: number) => {
    if (epoch !== currentSpeechEpoch) return;
    if (idx >= chunks.length) {
      finishSpeech();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(chunks[idx]);
      utter.lang = options.lang || 'pt-BR';
      utter.rate = options.rate ?? 1.02;
      utter.volume = 0.92;
      utter.onend = () => {
        if (epoch !== currentSpeechEpoch) return;
        speakChunkAt(idx + 1);
      };
      utter.onerror = () => {
        if (epoch !== currentSpeechEpoch) return;
        finishSpeech();
      };
      window.speechSynthesis.speak(utter);
    } catch {
      finishSpeech();
    }
  };

  speakChunkAt(0);
  return true;
}

export function speakVoiceFeedback(text: string): void {
  speakInstructorText(text, { rate: 1.06 });
}

// ============================================================================
// SINGLE-INSTANCE AUTO-RECOVERING SPEECH RECOGNITION CONTROLLER
// ============================================================================

export interface VoiceRecognitionController {
  start: () => Promise<boolean>;
  stop: () => void;
  pauseForSpeech: () => void;
  resumeAfterSpeech: () => void;
  setLanguage: (lang: 'pt-BR' | 'en-US') => void;
  isSupported: () => boolean;
  getState: () => VoiceEngineState;
  processTranscript: (alternatives: string[]) => VoiceCommandMatch;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: {
    resultIndex: number;
    results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
  }) => void) | null;
  onerror: ((ev: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export function createVoiceRecognitionController(callbacks: {
  onCommand: (match: VoiceCommandMatch) => void;
  onInterim?: (text: string) => void;
  onStateChange?: (active: boolean, statusText: string, engineState: VoiceEngineState) => void;
  onError?: (message: string) => void;
  speakFeedback?: boolean;
  initialLang?: 'pt-BR' | 'en-US';
}): VoiceRecognitionController {
  let recognition: SpeechRecognitionInstance | null = null;
  let desiredActive = false;
  let pausedForSpeech = false;
  let currentLang: 'pt-BR' | 'en-US' = callbacks.initialLang || 'pt-BR';
  let engineState: VoiceEngineState = 'idle';
  let sessionSeq = 0;
  let restartTimer: number | null = null;
  let consecutiveErrors = 0;
  let lastFinalNormalized = '';
  let lastFinalAt = 0;

  const clearRestartTimer = () => {
    if (typeof window !== 'undefined' && restartTimer !== null) {
      window.clearTimeout(restartTimer);
      restartTimer = null;
    }
  };

  const emitState = (active: boolean, statusText: string, nextEngineState: VoiceEngineState) => {
    engineState = nextEngineState;
    callbacks.onStateChange?.(active, statusText, nextEngineState);
  };

  const teardownInstance = (inst: SpeechRecognitionInstance | null) => {
    if (!inst) return;
    inst.onstart = null;
    inst.onresult = null;
    inst.onerror = null;
    inst.onend = null;
    try {
      if (typeof inst.abort === 'function') {
        inst.abort();
      } else {
        inst.stop();
      }
    } catch {
      // ignore teardown errors
    }
  };

  const processTranscript = (alternatives: string[]): VoiceCommandMatch => {
    const match = pickBestVoiceAlternative(alternatives, {
      isInstructorSpeaking: isSpeakingNow,
    });

    if (match.action === 'stop_speaking') {
      stopInstructorSpeech();
      playVoiceFeedbackTone('recognized');
      callbacks.onCommand(match);
      return match;
    }

    if (match.matched) {
      playVoiceFeedbackTone('recognized');
      if (callbacks.speakFeedback && match.action !== 'ask_ai') {
        speakVoiceFeedback(match.feedbackText);
      }
    } else {
      playVoiceFeedbackTone('error');
    }

    callbacks.onCommand(match);
    return match;
  };

  const spawnRecognition = () => {
    if (typeof window === 'undefined' || !desiredActive || pausedForSpeech) return;

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      desiredActive = false;
      emitState(false, VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE, 'error');
      callbacks.onError?.(
        'Reconhecimento de voz não é suportado neste navegador (use Google Chrome, Edge ou Safari recente).'
      );
      return;
    }

    // Strictly guarantee single active instance
    sessionSeq += 1;
    const mySeq = sessionSeq;
    teardownInstance(recognition);
    recognition = null;

    const rec = new Ctor();
    rec.lang = currentLang;
    // Continuous mode on desktop; mobile browsers may end after 1 utterance and we cleanly respawn
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      if (mySeq !== sessionSeq || !desiredActive || pausedForSpeech) return;
      consecutiveErrors = 0;
      playVoiceFeedbackTone('start');
      emitState(true, VOICE_STATUS_MESSAGES.LISTENING, 'listening');
    };

    rec.onresult = (ev) => {
      if (mySeq !== sessionSeq) return;
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        if (!res) continue;
        const alternatives: string[] = [];
        for (let k = 0; k < res.length; k += 1) {
          const t = res[k]?.transcript;
          if (t && t.trim()) alternatives.push(t.trim());
        }
        if (alternatives.length === 0) continue;

        if (!res.isFinal) {
          // Allow immediate interrupt even on interim speech if "Pare agora" / "Stop now" is detected
          const interimQuick = pickBestVoiceAlternative(alternatives, {
            isInstructorSpeaking: isSpeakingNow,
          });
          if (interimQuick.action === 'stop_speaking' && isSpeakingNow) {
            lastFinalNormalized = interimQuick.normalized;
            lastFinalAt = Date.now();
            processTranscript(alternatives);
            return;
          }
          callbacks.onInterim?.(alternatives[0]);
          continue;
        }

        const primaryNorm = normalizeVoiceText(alternatives[0]);
        const now = Date.now();
        if (primaryNorm && primaryNorm === lastFinalNormalized && now - lastFinalAt < 900) {
          continue;
        }
        lastFinalNormalized = primaryNorm;
        lastFinalAt = now;

        emitState(true, VOICE_STATUS_MESSAGES.IDENTIFIED, 'processing');
        processTranscript(alternatives);
      }
    };

    rec.onerror = (ev) => {
      if (mySeq !== sessionSeq) return;
      const code = ev?.error || 'unknown';

      if (code === 'no-speech') {
        // Normal silence timeout — keep listening & allow onend to respawn cleanly
        if (desiredActive && !pausedForSpeech) {
          emitState(true, VOICE_STATUS_MESSAGES.LISTENING, 'listening');
        }
        return;
      }

      if (code === 'aborted') {
        return;
      }

      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
        if (code === 'audio-capture' && consecutiveErrors < 2 && desiredActive) {
          consecutiveErrors += 1;
          return;
        }
        desiredActive = false;
        pausedForSpeech = false;
        clearRestartTimer();
        emitState(false, VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE, 'error');
        callbacks.onError?.(
          code === 'audio-capture'
            ? 'Nenhum microfone disponível ou acessível neste dispositivo.'
            : 'Permissão do microfone negada. Libere o acesso nas configurações do navegador.'
        );
        return;
      }

      // Transient network or service glitch: backoff and let onend reconnect
      consecutiveErrors += 1;
      if (consecutiveErrors >= 4) {
        desiredActive = false;
        pausedForSpeech = false;
        clearRestartTimer();
        emitState(false, VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE, 'error');
        callbacks.onError?.(`Falha contínua no reconhecimento de voz (${code}).`);
      } else {
        callbacks.onError?.(`Instabilidade temporária no microfone (${code}). Reconectando...`);
      }
    };

    rec.onend = () => {
      if (mySeq !== sessionSeq) return;
      recognition = null;
      if (!desiredActive) {
        if (engineState !== 'error') {
          emitState(false, VOICE_STATUS_MESSAGES.DISABLED, 'idle');
        }
        return;
      }
      if (pausedForSpeech) {
        // Stay paused while AI instructor speaks; resumeAfterSpeech will respawn
        return;
      }
      clearRestartTimer();
      const delayMs = Math.min(1500, 300 + consecutiveErrors * 300);
      restartTimer = window.setTimeout(() => {
        if (desiredActive && !pausedForSpeech && mySeq === sessionSeq) {
          spawnRecognition();
        }
      }, delayMs);
    };

    recognition = rec;
    try {
      rec.start();
    } catch {
      recognition = null;
      consecutiveErrors += 1;
      if (consecutiveErrors <= 3 && desiredActive && !pausedForSpeech) {
        clearRestartTimer();
        restartTimer = window.setTimeout(() => {
          if (desiredActive && !pausedForSpeech) spawnRecognition();
        }, 450);
      } else {
        desiredActive = false;
        emitState(false, VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE, 'error');
        callbacks.onError?.(VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE);
      }
    }
  };

  const stop = () => {
    desiredActive = false;
    pausedForSpeech = false;
    sessionSeq += 1;
    clearRestartTimer();
    teardownInstance(recognition);
    recognition = null;
    activeVoiceControllers.delete(controllerBridge);
    emitState(false, VOICE_STATUS_MESSAGES.DISABLED, 'idle');
  };

  const pauseForSpeech = () => {
    if (!desiredActive) return;
    pausedForSpeech = true;
    sessionSeq += 1;
    clearRestartTimer();
    teardownInstance(recognition);
    recognition = null;
  };

  const resumeAfterSpeech = () => {
    if (!desiredActive || !pausedForSpeech) return;
    pausedForSpeech = false;
    spawnRecognition();
  };

  const controllerBridge = {
    pauseForSpeech,
    resumeAfterSpeech,
    isInstructorSpeaking: () => isSpeakingNow,
  };

  const start = async (): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    if (!isVoiceRecognitionSupported()) {
      emitState(false, VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE, 'error');
      callbacks.onError?.(
        'Reconhecimento de voz não suportado neste navegador (use Chrome, Edge ou Safari recente).'
      );
      return false;
    }

    // Pre-verify & unlock microphone permission safely across desktop/mobile browsers
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        desiredActive = false;
        emitState(false, VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE, 'error');
        callbacks.onError?.(
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'Permissão de microfone bloqueada. Habilite o microfone no cadeado da barra de endereço.'
            : VOICE_STATUS_MESSAGES.MIC_UNAVAILABLE
        );
        return false;
      }
    }

    clearRestartTimer();
    consecutiveErrors = 0;
    desiredActive = true;
    pausedForSpeech = isSpeakingNow;
    activeVoiceControllers.add(controllerBridge);

    if (pausedForSpeech) {
      emitState(true, 'Aguardando fim da fala do instrutor...', 'speaking');
      return true;
    }

    spawnRecognition();
    return true;
  };

  const setLanguage = (lang: 'pt-BR' | 'en-US') => {
    if (currentLang === lang) return;
    currentLang = lang;
    if (desiredActive && !pausedForSpeech) {
      spawnRecognition();
    }
  };

  return {
    start,
    stop,
    pauseForSpeech,
    resumeAfterSpeech,
    setLanguage,
    isSupported: isVoiceRecognitionSupported,
    getState: () => engineState,
    processTranscript,
  };
}

export const VOICE_COMMANDS_HELP: Array<{ category: string; phrases: string[] }> = [
  {
    category: 'Treinamento Guiado (PT / EN)',
    phrases: [
      'Iniciar treinamento / Start training',
      'Próximo / Next',
      'Voltar / Back',
      'Repetir / Repeat',
      'Explicar novamente / Explain again',
      'Continuar / Continue',
      'Try again / Tentar novamente',
      'Pare agora / Stop Now',
      'Ajuda / Help',
      'Encerrar treinamento / End training',
    ],
  },
  {
    category: 'Visualização & Peças 3D',
    phrases: [
      'Mostrar componente / Show component',
      'Girar equipamento / Rotate equipment',
      'Parar rotação / Stop rotation',
      'Aproximar / Zoom in',
      'Afastar / Zoom out',
      'Vista frontal, lateral, traseira, superior',
      'Mostrar componentes / Ocultar componentes',
      'Explodir modelo / Remontar modelo',
      'Resetar / Centralizar',
    ],
  },
  {
    category: 'Perguntas ao Instrutor IA',
    phrases: [
      'Onde fica a bomba hidráulica?',
      'Qual é a função desse componente?',
      'Como inspecionar este sistema?',
      'Abrir manual / Abrir documento / Abrir vídeo',
    ],
  },
];
