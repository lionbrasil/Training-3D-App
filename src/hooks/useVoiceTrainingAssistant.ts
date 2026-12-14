import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Component3DMetadata,
  EquipmentModel,
  GuidedStepItem,
  GuidedTrainingModule,
} from '../types/mining';
import { DetectedComponentInfo } from '../components/ComponentInspectionDrawer';
import { Equipment3DViewerHandle } from '../components/Equipment3DViewer';
import {
  createVoiceRecognitionController,
  isInstructorCurrentlySpeaking,
  pickBestVoiceAlternative,
  speakInstructorText,
  stopInstructorSpeech,
  subscribeInstructorSpeech,
  VOICE_STATUS_MESSAGES,
  VoiceCommandMatch,
  VoiceEngineState,
  VoiceRecognitionController,
} from '../services/voiceCommandService';
import { askAiInstructor } from '../services/aiInstructorService';

export interface UseVoiceTrainingAssistantOptions {
  equipment?: EquipmentModel | null;
  viewerRef: React.RefObject<Equipment3DViewerHandle | null>;
  detectedComponents: DetectedComponentInfo[];
  componentsMeta?: Record<string, Component3DMetadata>;
  selectedComponentId: string | null;
  guidedModules: GuidedTrainingModule[];
  initialModuleId?: string;
  hasModel3D?: boolean;
  canAccessComponents?: boolean;
  appScopeToken?: string | null;
  onSelectComponent?: (componentId: string, openInspection?: boolean) => void;
  onOpen3D?: () => void;
  onBackTo3D?: () => void;
  onShowComponents?: () => void;
  onHideComponents?: () => void;
  onShowInspectionPoints?: () => void;
  onChangeExplode?: (val: number) => void;
  onResetAll3D?: () => void;
  onOpenManual?: () => void;
  onOpenDocument?: () => void;
  onOpenVideo?: () => void;
  onOpenLink?: () => void;
  onOpenComponentMedia?: (componentId: string, attachmentId?: string) => void;
  onSelectEquipmentQuery?: (query: string) => void;
  onOpenTrainingStep?: (moduleId: string, stepIdx: number, step: GuidedStepItem) => void;
  onCompleteStep?: (moduleId: string, stepId: string, finishModule: boolean) => void;
  onEndTraining?: (moduleId?: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export interface VoiceHelpCommandItem {
  pt: string;
  en: string;
  desc: string;
}

export const VOICE_HELP_COMMANDS: VoiceHelpCommandItem[] = [
  { pt: 'Iniciar treinamento', en: 'Start training', desc: 'Inicia o roteiro guiado no 3D' },
  { pt: 'Próximo / Voltar', en: 'Next / Back', desc: 'Avança ou retorna etapas' },
  { pt: 'Repetir / Explicar novamente', en: 'Repeat / Explain again', desc: 'Repete a explicação da etapa' },
  { pt: 'Pare agora', en: 'Stop now', desc: 'Interrompe a fala imediatamente' },
  { pt: 'Continuar / Tentar novamente', en: 'Continue / Try again', desc: 'Retoma ou repete a última instrução' },
  { pt: 'Mostrar componente', en: 'Show component', desc: 'Destaca e detalha a peça selecionada' },
  { pt: 'Girar equipamento / Parar rotação', en: 'Rotate / Stop rotation', desc: 'Ativa ou para rotação contínua' },
  { pt: 'Aproximar / Afastar', en: 'Zoom in / Zoom out', desc: 'Controla o zoom no modelo 3D' },
  { pt: 'Ajuda / Encerrar treinamento', en: 'Help / End training', desc: 'Lista comandos ou encerra sessão' },
  { pt: 'Pergunta livre', en: 'Ask anything', desc: 'Ex: "Onde fica a bomba hidráulica?"' },
];

export function useVoiceTrainingAssistant(options: UseVoiceTrainingAssistantOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceEngineState, setVoiceEngineState] = useState<VoiceEngineState>('idle');
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [instructorSpeaking, setInstructorSpeaking] = useState(false);
  const [instructorSubtitle, setInstructorSubtitle] = useState<string | null>(null);
  const [voiceHelpOpen, setVoiceHelpOpen] = useState(false);
  const [guidedModuleId, setGuidedModuleId] = useState<string>(
    options.initialModuleId || options.guidedModules[0]?.id || ''
  );
  const [guidedStepIdx, setGuidedStepIdx] = useState(0);
  const [trainingActive, setTrainingActive] = useState(false);
  const [lastCommandMatch, setLastCommandMatch] = useState<VoiceCommandMatch | null>(null);

  const voiceControllerRef = useRef<VoiceRecognitionController | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);
  const lastSpokenInstructionRef = useRef<string>('');
  const lastQuestionRef = useRef<{ text: string; language: 'pt-BR' | 'en' } | null>(null);
  const voiceActiveRef = useRef(false);
  voiceActiveRef.current = voiceActive;

  const guidedPosRef = useRef({ moduleId: guidedModuleId, stepIdx: guidedStepIdx });
  guidedPosRef.current = { moduleId: guidedModuleId, stepIdx: guidedStepIdx };

  // Keep active module aligned when equipment changes
  useEffect(() => {
    const firstId = options.initialModuleId || options.guidedModules[0]?.id || '';
    setGuidedModuleId((prev) => {
      if (prev && options.guidedModules.some((m) => m.id === prev)) return prev;
      return firstId;
    });
    setGuidedStepIdx(0);
  }, [options.equipment?.id, options.initialModuleId, options.guidedModules]);

  // Subscribe to global TTS state so UI, subtitles, and voice state stay synchronized
  useEffect(() => {
    const unsub = subscribeInstructorSpeech((speaking, currentText) => {
      setInstructorSpeaking(speaking);
      if (speaking && currentText) {
        setInstructorSubtitle(currentText);
        setVoiceEngineState('speaking');
      } else if (!speaking) {
        setVoiceEngineState((prev) => {
          if (prev !== 'speaking') return prev;
          return voiceActiveRef.current ? 'listening' : 'idle';
        });
      }
    });
    return unsub;
  }, []);

  // Clean unmount: stop recognition & abort pending AI requests
  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
      voiceControllerRef.current?.stop();
      stopInstructorSpeech();
    };
  }, []);

  const speakText = useCallback(
    (
      text: string,
      opts: { language?: 'pt-BR' | 'en'; interrupt?: boolean; force?: boolean; rememberAsInstruction?: boolean } = {}
    ) => {
      const clean = String(text || '').trim();
      if (!clean) return;
      if (opts.rememberAsInstruction) {
        lastSpokenInstructionRef.current = clean;
      }
      setInstructorSubtitle(clean);
      speakInstructorText(clean, {
        lang: opts.language === 'en' ? 'en-US' : 'pt-BR',
        interrupt: opts.interrupt ?? true,
        force: opts.force ?? false,
      });
    },
    []
  );

  const stopSpeakingNow = useCallback(
    (language: 'pt-BR' | 'en' = 'pt-BR') => {
      askAbortRef.current?.abort();
      askAbortRef.current = null;
      stopInstructorSpeech();
      setInstructorSpeaking(false);
      setVoiceEngineState(voiceActiveRef.current ? 'listening' : 'idle');
      const msg = language === 'en' ? 'Audio stopped.' : 'Fala interrompida.';
      setVoiceStatus(msg);
      setInstructorSubtitle(null);
    },
    []
  );

  const setGuidedPosition = useCallback((moduleId: string, stepIdx: number) => {
    setGuidedModuleId(moduleId);
    setGuidedStepIdx(Math.max(0, stepIdx));
  }, []);

  const buildStepSpeech = useCallback(
    (step: GuidedStepItem, idx: number, total: number, language: 'pt-BR' | 'en', detailed: boolean) => {
      const prefix =
        language === 'en'
          ? `Step ${idx + 1} of ${total}: ${step.title}.`
          : `Etapa ${idx + 1} de ${total}: ${step.title}.`;
      const core = step.narrationText?.trim() || step.instruction?.trim() || '';
      const extra =
        detailed && step.inspectionPoints?.trim()
          ? language === 'en'
            ? ` Inspection points: ${step.inspectionPoints.trim()}.`
            : ` Pontos de inspeção: ${step.inspectionPoints.trim()}.`
          : '';
      return `${prefix} ${core}${extra}`.trim();
    },
    []
  );

  const activateGuidedStep = useCallback(
    (module: GuidedTrainingModule, idx: number, language: 'pt-BR' | 'en', detailed = false) => {
      const clampedIdx = Math.max(0, Math.min(idx, Math.max(0, module.steps.length - 1)));
      const step = module.steps[clampedIdx];
      if (!step) {
        const msg =
          language === 'en'
            ? 'This guided training module has no registered steps yet.'
            : 'Este módulo de treinamento guiado ainda não possui etapas cadastradas.';
        setVoiceStatus(msg);
        speakText(msg, { language, rememberAsInstruction: true });
        return;
      }
      setTrainingActive(true);
      setGuidedModuleId(module.id);
      setGuidedStepIdx(clampedIdx);
      optionsRef.current.onOpen3D?.();
      optionsRef.current.onOpenTrainingStep?.(module.id, clampedIdx, step);
      if (step.componentId) {
        optionsRef.current.onSelectComponent?.(step.componentId, false);
        optionsRef.current.viewerRef.current?.focusComponentById(step.componentId);
      }
      const speech = buildStepSpeech(step, clampedIdx, module.steps.length, language, detailed);
      setVoiceStatus(`${VOICE_STATUS_MESSAGES.IDENTIFIED} ${step.title}`);
      speakText(speech, { language, rememberAsInstruction: true, force: true });
    },
    [buildStepSpeech, speakText]
  );

  const runAiInstructorQuestion = useCallback(
    async (question: string, language: 'pt-BR' | 'en') => {
      const opts = optionsRef.current;
      if (!opts.equipment) {
        const msg =
          language === 'en'
            ? 'No active equipment selected for this question.'
            : 'Nenhum equipamento ativo selecionado para responder.';
        setVoiceStatus(msg);
        speakText(msg, { language });
        return;
      }

      askAbortRef.current?.abort();
      const abortCtrl = new AbortController();
      askAbortRef.current = abortCtrl;
      lastQuestionRef.current = { text: question, language };

      setVoiceEngineState('processing');
      setVoiceStatus(VOICE_STATUS_MESSAGES.PROCESSING);

      const currentMod =
        opts.guidedModules.find((m) => m.id === guidedPosRef.current.moduleId) ||
        opts.guidedModules[0] ||
        null;
      const activeStep = currentMod?.steps[guidedPosRef.current.stepIdx] || null;

      try {
        const result = await askAiInstructor(
          {
            question,
            language,
            equipment: opts.equipment,
            componentsMeta: opts.componentsMeta,
            detectedComponents: opts.detectedComponents,
            selectedComponentId:
              opts.selectedComponentId ||
              opts.viewerRef.current?.getSelectedComponentId() ||
              null,
            activeStep,
            appScopeToken: opts.appScopeToken,
          },
          abortCtrl.signal
        );

        if (abortCtrl.signal.aborted) return;

        if (result.matchedComponentId && opts.canAccessComponents !== false) {
          opts.onOpen3D?.();
          opts.onSelectComponent?.(result.matchedComponentId, false);
          opts.viewerRef.current?.focusComponentById(result.matchedComponentId);
        }

        if (result.suggestedAction === 'rotate_start') {
          opts.viewerRef.current?.startAutoRotate();
        } else if (result.suggestedAction === 'rotate_stop') {
          opts.viewerRef.current?.stopAutoRotate();
        } else if (result.suggestedAction === 'zoom_in') {
          opts.viewerRef.current?.zoomIn();
        } else if (result.suggestedAction === 'zoom_out') {
          opts.viewerRef.current?.zoomOut();
        } else if (result.suggestedAction === 'show_inspection') {
          opts.onShowInspectionPoints?.();
          opts.viewerRef.current?.showInspectionPoints();
        } else if (result.suggestedAction === 'open_content') {
          const cid =
            result.matchedComponentId ||
            opts.selectedComponentId ||
            opts.viewerRef.current?.getSelectedComponentId() ||
            null;
          if (cid && opts.onOpenComponentMedia) {
            opts.onOpen3D?.();
            opts.onOpenComponentMedia(cid, result.recommendedAttachmentId);
          }
        }

        setVoiceStatus(
          result.matchedComponentName
            ? `Componente destacado: ${result.matchedComponentName}`
            : VOICE_STATUS_MESSAGES.IDENTIFIED
        );
        speakText(result.answerText, {
          language,
          interrupt: true,
          force: true,
          rememberAsInstruction: true,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setVoiceEngineState('error');
        setVoiceStatus(VOICE_STATUS_MESSAGES.NOT_UNDERSTOOD);
      }
    },
    [speakText]
  );

  const handleVoiceMatch = useCallback(
    (match: VoiceCommandMatch) => {
      const opts = optionsRef.current;
      setLastCommandMatch(match);

      if (!match.matched) {
        setVoiceEngineState('error');
        setVoiceStatus(VOICE_STATUS_MESSAGES.NOT_UNDERSTOOD);
        opts.onNotify?.(VOICE_STATUS_MESSAGES.NOT_UNDERSTOOD, 'info');
        return;
      }

      const activeModule =
        opts.guidedModules.find((m) => m.id === guidedPosRef.current.moduleId) ||
        opts.guidedModules[0] ||
        null;

      switch (match.action) {
        case 'stop_speaking': {
          stopSpeakingNow(match.language);
          return;
        }

        case 'ask_ai': {
          void runAiInstructorQuestion(match.questionText || match.transcript, match.language);
          return;
        }

        case 'start_training': {
          if (opts.hasModel3D === false) {
            const msg = 'Modelo 3D não foi publicado neste aplicativo.';
            setVoiceStatus(msg);
            opts.onNotify?.(msg, 'info');
            return;
          }
          opts.onOpen3D?.();
          if (activeModule && activeModule.steps.length > 0) {
            activateGuidedStep(activeModule, 0, match.language, false);
          } else if (opts.detectedComponents.length > 0) {
            setTrainingActive(true);
            const firstComp = opts.detectedComponents[0];
            opts.onSelectComponent?.(firstComp.componentId, false);
            opts.viewerRef.current?.focusComponentById(firstComp.componentId);
            const meta = opts.componentsMeta?.[firstComp.componentId];
            const msg =
              match.language === 'en'
                ? `Starting 3D inspection walkthrough. First component: ${meta?.name || firstComp.name}. ${meta?.functionDesc || firstComp.defaultSpec || ''}`
                : `Iniciando exploração 3D do equipamento. Primeiro componente: ${meta?.name || firstComp.name}. ${meta?.functionDesc || firstComp.defaultSpec || ''}`;
            setVoiceStatus(VOICE_STATUS_MESSAGES.IDENTIFIED);
            speakText(msg, { language: match.language, rememberAsInstruction: true, force: true });
          } else {
            const msg =
              match.language === 'en'
                ? 'No guided training steps are registered for this equipment yet.'
                : 'Nenhum roteiro de treinamento guiado cadastrado para este equipamento.';
            setVoiceStatus(msg);
            speakText(msg, { language: match.language });
          }
          return;
        }

        case 'continue_training': {
          opts.onOpen3D?.();
          if (activeModule && activeModule.steps.length > 0) {
            activateGuidedStep(activeModule, guidedPosRef.current.stepIdx, match.language, false);
          } else if (lastSpokenInstructionRef.current) {
            setVoiceStatus(VOICE_STATUS_MESSAGES.IDENTIFIED);
            speakText(lastSpokenInstructionRef.current, {
              language: match.language,
              force: true,
            });
          } else {
            const msg =
              match.language === 'en'
                ? 'Training ready. Say start training or ask a question.'
                : 'Treinamento pronto. Diga iniciar treinamento ou faça uma pergunta.';
            setVoiceStatus(msg);
            speakText(msg, { language: match.language });
          }
          return;
        }

        case 'next_step': {
          if (activeModule && activeModule.steps.length > 0) {
            const curIdx = guidedPosRef.current.stepIdx;
            const curStep = activeModule.steps[curIdx];
            if (curStep) {
              opts.onCompleteStep?.(
                activeModule.id,
                curStep.id,
                curIdx >= activeModule.steps.length - 1
              );
            }
            if (curIdx < activeModule.steps.length - 1) {
              activateGuidedStep(activeModule, curIdx + 1, match.language, false);
            } else {
              const msg =
                match.language === 'en'
                  ? `You reached the final step of ${activeModule.title}. Say end training to finish.`
                  : `Você chegou à etapa final de ${activeModule.title}. Diga encerrar treinamento para finalizar.`;
              setVoiceStatus(msg);
              speakText(msg, { language: match.language, rememberAsInstruction: true, force: true });
            }
          } else if (opts.detectedComponents.length > 0) {
            const curId = opts.selectedComponentId;
            const curCompIdx = opts.detectedComponents.findIndex((c) => c.componentId === curId);
            const nextIdx = (curCompIdx + 1) % opts.detectedComponents.length;
            const nextComp = opts.detectedComponents[nextIdx];
            opts.onSelectComponent?.(nextComp.componentId, false);
            opts.viewerRef.current?.focusComponentById(nextComp.componentId);
            const meta = opts.componentsMeta?.[nextComp.componentId];
            const msg = `${meta?.name || nextComp.name}. ${meta?.functionDesc || nextComp.defaultSpec || ''}`.trim();
            setVoiceStatus(`${VOICE_STATUS_MESSAGES.IDENTIFIED} ${meta?.name || nextComp.name}`);
            speakText(msg, { language: match.language, rememberAsInstruction: true, force: true });
          }
          return;
        }

        case 'prev_step': {
          if (activeModule && activeModule.steps.length > 0) {
            const prevIdx = Math.max(0, guidedPosRef.current.stepIdx - 1);
            activateGuidedStep(activeModule, prevIdx, match.language, false);
          } else if (opts.detectedComponents.length > 0) {
            const curId = opts.selectedComponentId;
            const curCompIdx = opts.detectedComponents.findIndex((c) => c.componentId === curId);
            const prevIdx =
              curCompIdx <= 0 ? opts.detectedComponents.length - 1 : curCompIdx - 1;
            const prevComp = opts.detectedComponents[prevIdx];
            opts.onSelectComponent?.(prevComp.componentId, false);
            opts.viewerRef.current?.focusComponentById(prevComp.componentId);
            const meta = opts.componentsMeta?.[prevComp.componentId];
            const msg = `${meta?.name || prevComp.name}. ${meta?.functionDesc || prevComp.defaultSpec || ''}`.trim();
            setVoiceStatus(`${VOICE_STATUS_MESSAGES.IDENTIFIED} ${meta?.name || prevComp.name}`);
            speakText(msg, { language: match.language, rememberAsInstruction: true, force: true });
          }
          return;
        }

        case 'repeat_step':
        case 'explain_again': {
          const detailed = match.action === 'explain_again';
          if (activeModule && activeModule.steps.length > 0 && trainingActive) {
            activateGuidedStep(activeModule, guidedPosRef.current.stepIdx, match.language, detailed);
          } else if (opts.selectedComponentId) {
            const comp = opts.detectedComponents.find(
              (c) => c.componentId === opts.selectedComponentId
            );
            const meta = opts.componentsMeta?.[opts.selectedComponentId];
            const name = meta?.name || comp?.name || opts.selectedComponentId;
            const fn = meta?.functionDesc || comp?.defaultSpec || '';
            const op = detailed && meta?.operationDesc ? ` ${meta.operationDesc}` : '';
            const loc = detailed && meta?.locationDesc ? ` ${meta.locationDesc}` : '';
            const msg = `${name}. ${fn}${loc}${op}`.trim();
            setVoiceStatus(VOICE_STATUS_MESSAGES.IDENTIFIED);
            speakText(msg, { language: match.language, rememberAsInstruction: true, force: true });
          } else if (lastSpokenInstructionRef.current) {
            setVoiceStatus(VOICE_STATUS_MESSAGES.IDENTIFIED);
            speakText(lastSpokenInstructionRef.current, {
              language: match.language,
              force: true,
            });
          } else {
            const msg =
              match.language === 'en'
                ? 'There is no active instruction to repeat yet. Say start training or ask a question.'
                : 'Nenhuma instrução ativa para repetir ainda. Diga iniciar treinamento ou faça uma pergunta.';
            setVoiceStatus(msg);
            speakText(msg, { language: match.language });
          }
          return;
        }

        case 'try_again': {
          if (lastQuestionRef.current) {
            void runAiInstructorQuestion(
              lastQuestionRef.current.text,
              match.language || lastQuestionRef.current.language
            );
            return;
          }
          if (lastSpokenInstructionRef.current) {
            setVoiceStatus(VOICE_STATUS_MESSAGES.IDENTIFIED);
            speakText(lastSpokenInstructionRef.current, {
              language: match.language,
              force: true,
            });
            return;
          }
          if (activeModule && activeModule.steps.length > 0 && trainingActive) {
            activateGuidedStep(activeModule, guidedPosRef.current.stepIdx, match.language, true);
            return;
          }
          const retryMsg =
            match.language === 'en'
              ? 'Ready to try again. Please repeat your command or question.'
              : 'Pronto para tentar novamente. Diga seu comando ou pergunta.';
          setVoiceStatus(retryMsg);
          speakText(retryMsg, { language: match.language, force: true });
          return;
        }

        case 'end_training': {
          if (activeModule && activeModule.steps[guidedPosRef.current.stepIdx]) {
            opts.onCompleteStep?.(
              activeModule.id,
              activeModule.steps[guidedPosRef.current.stepIdx].id,
              true
            );
          }
          setTrainingActive(false);
          opts.onEndTraining?.(activeModule?.id);
          const msg =
            match.language === 'en'
              ? 'Guided training ended. You can continue exploring the 3D model.'
              : 'Treinamento encerrado. Você pode continuar explorando o modelo 3D.';
          setVoiceStatus(msg);
          speakText(msg, { language: match.language, force: true });
          return;
        }

        case 'show_component': {
          if (opts.canAccessComponents === false) return;
          opts.onOpen3D?.();
          if (match.componentQuery) {
            const keywords = match.componentQuery.split(/\s+/).filter(Boolean);
            const found = opts.viewerRef.current?.highlightPartByKeywords(keywords);
            if (found) {
              setVoiceStatus(`${VOICE_STATUS_MESSAGES.IDENTIFIED} ${match.componentQuery}`);
              speakText(
                match.language === 'en'
                  ? `Highlighting ${match.componentQuery} on the 3D model.`
                  : `Destacando ${match.componentQuery} no modelo 3D.`,
                { language: match.language }
              );
              return;
            }
          }
          const targetId =
            opts.selectedComponentId ||
            opts.viewerRef.current?.getSelectedComponentId() ||
            opts.detectedComponents[0]?.componentId ||
            null;
          if (targetId) {
            opts.onSelectComponent?.(targetId, true);
            opts.viewerRef.current?.focusComponentById(targetId);
            const det = opts.detectedComponents.find((c) => c.componentId === targetId);
            const meta = opts.componentsMeta?.[targetId];
            const name = meta?.name || det?.name || targetId;
            const fn = meta?.functionDesc || det?.defaultSpec || '';
            setVoiceStatus(`Componente destacado: ${name}`);
            speakText(
              fn ? `${name}. ${fn}` : `Componente destacado: ${name}.`,
              { language: match.language, rememberAsInstruction: true }
            );
          } else {
            opts.onShowComponents?.();
            opts.viewerRef.current?.setComponentsDrawerOpen(true);
            setVoiceStatus(match.feedbackText);
          }
          return;
        }

        case 'rotate_start':
          if (opts.hasModel3D === false) return;
          opts.onOpen3D?.();
          opts.viewerRef.current?.startAutoRotate();
          setVoiceStatus(match.feedbackText);
          return;

        case 'rotate_stop':
          opts.viewerRef.current?.stopAutoRotate();
          setVoiceStatus(match.feedbackText);
          return;

        case 'help': {
          setVoiceHelpOpen(true);
          setVoiceStatus('Comandos de voz disponíveis exibidos na tela.');
          const summary =
            match.language === 'en'
              ? 'Available voice commands: Start training, Next, Back, Repeat, Stop now, Rotate equipment, Stop rotation, Zoom in, Zoom out, Show component, End training, or ask any question about a component.'
              : 'Comandos disponíveis: Iniciar treinamento, Próximo, Voltar, Repetir, Pare agora, Girar equipamento, Parar rotação, Aproximar, Afastar, Mostrar componente, Encerrar treinamento, ou faça uma pergunta sobre qualquer componente.';
          speakText(summary, { language: match.language, force: true });
          return;
        }

        case 'open_3d':
          if (opts.hasModel3D === false) {
            opts.onNotify?.('Modelo 3D não foi publicado neste aplicativo.', 'info');
            return;
          }
          opts.onOpen3D?.();
          setVoiceStatus(match.feedbackText);
          return;

        case 'select_equipment':
          if (opts.onSelectEquipmentQuery && match.equipmentQuery) {
            opts.onSelectEquipmentQuery(match.equipmentQuery);
          } else {
            opts.onNotify?.('Este aplicativo é exclusivo do equipamento selecionado.', 'info');
          }
          setVoiceStatus(match.feedbackText);
          return;

        case 'rotate_left':
          if (opts.hasModel3D === false) return;
          opts.onOpen3D?.();
          opts.viewerRef.current?.rotateLeft();
          setVoiceStatus(match.feedbackText);
          return;

        case 'rotate_right':
          if (opts.hasModel3D === false) return;
          opts.onOpen3D?.();
          opts.viewerRef.current?.rotateRight();
          setVoiceStatus(match.feedbackText);
          return;

        case 'view_front':
          opts.onOpen3D?.();
          opts.viewerRef.current?.applyPreset('front');
          setVoiceStatus(match.feedbackText);
          return;

        case 'view_side':
          opts.onOpen3D?.();
          opts.viewerRef.current?.applyPreset('right');
          setVoiceStatus(match.feedbackText);
          return;

        case 'view_rear':
          opts.onOpen3D?.();
          opts.viewerRef.current?.applyPreset('back');
          setVoiceStatus(match.feedbackText);
          return;

        case 'view_top':
          opts.onOpen3D?.();
          opts.viewerRef.current?.applyPreset('top');
          setVoiceStatus(match.feedbackText);
          return;

        case 'zoom_in':
          opts.onOpen3D?.();
          opts.viewerRef.current?.zoomIn();
          setVoiceStatus(match.feedbackText);
          return;

        case 'zoom_out':
          opts.onOpen3D?.();
          opts.viewerRef.current?.zoomOut();
          setVoiceStatus(match.feedbackText);
          return;

        case 'center':
          opts.onOpen3D?.();
          opts.viewerRef.current?.centerCamera();
          setVoiceStatus(match.feedbackText);
          return;

        case 'reset':
          opts.onResetAll3D?.();
          opts.viewerRef.current?.stopAutoRotate();
          opts.viewerRef.current?.resetAll();
          setVoiceStatus(match.feedbackText);
          return;

        case 'show_components':
          if (opts.canAccessComponents === false) return;
          opts.onShowComponents?.();
          opts.viewerRef.current?.setComponentsDrawerOpen(true);
          setVoiceStatus(match.feedbackText);
          return;

        case 'hide_components':
          opts.onHideComponents?.();
          opts.viewerRef.current?.setComponentsDrawerOpen(false);
          setVoiceStatus(match.feedbackText);
          return;

        case 'highlight_engine': {
          opts.onOpen3D?.();
          const ok = opts.viewerRef.current?.highlightPartByKeywords([
            'motor',
            'engine',
            'power',
            'diesel',
          ]);
          if (ok) {
            setVoiceStatus(match.feedbackText);
            speakText(match.feedbackText, { language: match.language });
          } else {
            void runAiInstructorQuestion(match.transcript, match.language);
          }
          return;
        }

        case 'highlight_hydraulic_pump': {
          opts.onOpen3D?.();
          const ok = opts.viewerRef.current?.highlightPartByKeywords([
            'bomba',
            'pump',
            'hidraul',
            'hydraul',
          ]);
          if (ok) {
            setVoiceStatus(match.feedbackText);
            speakText(match.feedbackText, { language: match.language });
          } else {
            void runAiInstructorQuestion(match.transcript, match.language);
          }
          return;
        }

        case 'show_hydraulic_system': {
          opts.onOpen3D?.();
          const ok = opts.viewerRef.current?.highlightPartByKeywords([
            'hidraul',
            'hydraul',
            'cilindro',
            'cylinder',
            'bomba',
          ]);
          if (ok) {
            setVoiceStatus(match.feedbackText);
            speakText(match.feedbackText, { language: match.language });
          } else {
            void runAiInstructorQuestion(match.transcript, match.language);
          }
          return;
        }

        case 'show_electrical_system': {
          opts.onOpen3D?.();
          const ok = opts.viewerRef.current?.highlightPartByKeywords([
            'eletr',
            'electr',
            'painel',
            'bateria',
            'sensor',
            'cabin',
          ]);
          if (ok) {
            setVoiceStatus(match.feedbackText);
            speakText(match.feedbackText, { language: match.language });
          } else {
            void runAiInstructorQuestion(match.transcript, match.language);
          }
          return;
        }

        case 'explode':
          opts.onChangeExplode?.(0.75);
          opts.viewerRef.current?.setExplode(0.75);
          setVoiceStatus(match.feedbackText);
          return;

        case 'reassemble':
          opts.onChangeExplode?.(0);
          opts.viewerRef.current?.setExplode(0);
          setVoiceStatus(match.feedbackText);
          return;

        case 'show_inspection_points':
          opts.onShowInspectionPoints?.();
          opts.viewerRef.current?.showInspectionPoints();
          setVoiceStatus(match.feedbackText);
          return;

        case 'open_manual':
          opts.onOpenManual?.();
          setVoiceStatus(match.feedbackText);
          return;

        case 'open_document':
          opts.onOpenDocument?.();
          setVoiceStatus(match.feedbackText);
          return;

        case 'open_video': {
          const cid =
            opts.selectedComponentId || opts.viewerRef.current?.getSelectedComponentId() || null;
          const compAtts = cid ? opts.componentsMeta?.[cid]?.attachments || [] : [];
          const hasCompVideo = compAtts.some(
            (a) =>
              a.kind === 'video_operation' ||
              a.kind === 'video_maintenance' ||
              Boolean(a.url && /youtube\.com|youtu\.be|vimeo\.com|\.(mp4|webm|ogg|mov)/i.test(a.url))
          );
          if (cid && hasCompVideo && opts.onOpenComponentMedia) {
            opts.onOpen3D?.();
            opts.onOpenComponentMedia(cid);
          } else {
            opts.onOpenVideo?.();
          }
          setVoiceStatus(match.feedbackText);
          return;
        }

        case 'open_link':
          opts.onOpenLink?.();
          setVoiceStatus(match.feedbackText);
          return;

        case 'back_to_3d':
          opts.onBackTo3D?.();
          setVoiceStatus(match.feedbackText);
          return;
      }
    },
    [activateGuidedStep, runAiInstructorQuestion, speakText, stopSpeakingNow, trainingActive]
  );

  const toggleVoice = useCallback(() => {
    if (voiceActive) {
      askAbortRef.current?.abort();
      voiceControllerRef.current?.stop();
      setVoiceActive(false);
      setVoiceEngineState(isInstructorCurrentlySpeaking() ? 'speaking' : 'idle');
      setVoiceStatus(VOICE_STATUS_MESSAGES.DISABLED);
      return;
    }

    const ctrl = createVoiceRecognitionController({
      initialLang: 'pt-BR',
      speakFeedback: false,
      onCommand: (m) => handleVoiceMatch(m),
      onInterim: (txt) => {
        setVoiceStatus(`Ouvindo: "${txt}"`);
      },
      onStateChange: (active, status, engineState) => {
        setVoiceActive(active);
        setVoiceStatus(status);
        if (engineState) {
          setVoiceEngineState(engineState);
        } else {
          setVoiceEngineState(active ? 'listening' : 'idle');
        }
      },
      onError: (msg) => {
        setVoiceEngineState('error');
        setVoiceStatus(msg);
        optionsRef.current.onNotify?.(msg, 'error');
      },
    });
    voiceControllerRef.current = ctrl;
    void ctrl.start();
  }, [handleVoiceMatch, voiceActive]);

  const stopVoice = useCallback(() => {
    askAbortRef.current?.abort();
    voiceControllerRef.current?.stop();
    setVoiceActive(false);
    setVoiceEngineState('idle');
    setVoiceStatus(VOICE_STATUS_MESSAGES.DISABLED);
  }, []);

  const submitVoiceText = useCallback(
    (rawText: string, alternatives?: string[]) => {
      if (voiceControllerRef.current) {
        voiceControllerRef.current.processTranscript(
          alternatives && alternatives.length > 0 ? alternatives : [rawText]
        );
        return;
      }
      const match = pickBestVoiceAlternative(
        alternatives && alternatives.length > 0 ? alternatives : [rawText],
        { isInstructorSpeaking: isInstructorCurrentlySpeaking() }
      );
      handleVoiceMatch(match);
    },
    [handleVoiceMatch]
  );

  return {
    voiceActive,
    voiceEngineState,
    voiceStatus,
    instructorSpeaking,
    instructorSubtitle,
    voiceHelpOpen,
    setVoiceHelpOpen,
    lastCommandMatch,
    guidedModuleId,
    guidedStepIdx,
    setGuidedPosition,
    trainingActive,
    toggleVoice,
    stopVoice,
    stopSpeakingNow,
    speakText,
    submitVoiceText,
    handleVoiceMatch,
  };
}
