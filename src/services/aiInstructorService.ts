import { Component3DMetadata, EquipmentModel, GuidedStepItem } from '../types/mining';
import { DetectedComponentInfo } from '../components/ComponentInspectionDrawer';
import { buildAuthHeaders } from './authService';
import { normalizeVoiceText } from './voiceCommandService';
import { isVideoLikeUrl } from '../utils/mediaEmbedUtils';

export interface AskInstructorInput {
  question: string;
  language: 'pt-BR' | 'en';
  equipment: EquipmentModel;
  componentsMeta?: Record<string, Component3DMetadata>;
  detectedComponents: DetectedComponentInfo[];
  selectedComponentId?: string | null;
  activeStep?: GuidedStepItem | null;
  appScopeToken?: string | null;
}

export interface AskInstructorResult {
  answerText: string;
  matchedComponentId?: string;
  matchedComponentName?: string;
  recommendedAttachmentId?: string;
  recommendedAttachmentTitle?: string;
  suggestedAction:
    | 'none'
    | 'highlight_component'
    | 'show_inspection'
    | 'open_content'
    | 'rotate_start'
    | 'rotate_stop'
    | 'zoom_in'
    | 'zoom_out';
  usedOfflineFallback?: boolean;
}

interface CompactComponentAttachment {
  id: string;
  title: string;
  kind: string;
  url?: string;
  description?: string;
}

interface CompactComponentContext {
  componentId: string;
  name: string;
  technicalCode: string;
  functionDesc: string;
  locationDesc: string;
  operationDesc: string;
  characteristics: string;
  possibleFailures: string;
  inspectionProcedures: string;
  attachments: CompactComponentAttachment[];
}

function mapAttachmentsForContext(
  meta?: Component3DMetadata
): CompactComponentAttachment[] {
  if (!meta?.attachments?.length) return [];
  return meta.attachments.slice(0, 12).map((att) => ({
    id: att.id,
    title: att.title,
    kind: att.kind,
    url: att.url,
    description: att.description,
  }));
}

function buildCompactComponentsContext(
  detectedComponents: DetectedComponentInfo[],
  componentsMeta?: Record<string, Component3DMetadata>
): CompactComponentContext[] {
  const byId = new Map<string, CompactComponentContext>();

  for (const det of detectedComponents) {
    const meta = componentsMeta?.[det.componentId];
    byId.set(det.componentId, {
      componentId: det.componentId,
      name: meta?.name || det.name,
      technicalCode: meta?.technicalCode || '',
      functionDesc: meta?.functionDesc || det.defaultSpec || '',
      locationDesc: meta?.locationDesc || '',
      operationDesc: meta?.operationDesc || '',
      characteristics: meta?.characteristics || '',
      possibleFailures: meta?.possibleFailures || '',
      inspectionProcedures: meta?.inspectionProcedures || '',
      attachments: mapAttachmentsForContext(meta),
    });
  }

  if (componentsMeta) {
    for (const [cid, meta] of Object.entries(componentsMeta)) {
      if (!byId.has(cid)) {
        byId.set(cid, {
          componentId: cid,
          name: meta.name || cid,
          technicalCode: meta.technicalCode || '',
          functionDesc: meta.functionDesc || '',
          locationDesc: meta.locationDesc || '',
          operationDesc: meta.operationDesc || '',
          characteristics: meta.characteristics || '',
          possibleFailures: meta.possibleFailures || '',
          inspectionProcedures: meta.inspectionProcedures || '',
          attachments: mapAttachmentsForContext(meta),
        });
      }
    }
  }

  return Array.from(byId.values());
}

export function matchComponentByVoiceQuestion(
  question: string,
  detectedComponents: DetectedComponentInfo[],
  componentsMeta?: Record<string, Component3DMetadata>
): { componentId: string; name: string } | null {
  const normQ = normalizeVoiceText(question);
  if (!normQ) return null;

  const list = buildCompactComponentsContext(detectedComponents, componentsMeta);
  const tokens = normQ
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .filter(
      (w) =>
        ![
          'onde',
          'fica',
          'esta',
          'qual',
          'funcao',
          'desse',
          'deste',
          'componente',
          'peca',
          'equipamento',
          'como',
          'funciona',
          'para',
          'serve',
          'where',
          'what',
          'does',
          'this',
          'that',
          'part',
          'component',
          'sobre',
          'about',
          'mostrar',
          'show',
          'video',
          'assistir',
          'quero',
          'abrir',
          'manual',
        ].includes(w)
    );

  if (tokens.length === 0) return null;

  let bestScore = 0;
  let bestMatch: { componentId: string; name: string } | null = null;

  for (const item of list) {
    const normName = normalizeVoiceText(item.name);
    const normCode = normalizeVoiceText(item.technicalCode);
    const normDesc = normalizeVoiceText(`${item.functionDesc} ${item.locationDesc}`);

    let score = 0;
    if (normName && normQ.includes(normName)) {
      score += 10;
    }
    if (normCode && normCode.length >= 2 && normQ.includes(normCode)) {
      score += 8;
    }
    for (const tok of tokens) {
      if (normName.includes(tok)) score += 3;
      else if (normDesc.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = { componentId: item.componentId, name: item.name };
    }
  }

  return bestScore >= 3 ? bestMatch : null;
}

function findBestVideoAttachment(attachments: CompactComponentAttachment[]) {
  return (
    attachments.find(
      (a) =>
        a.kind === 'video_operation' ||
        a.kind === 'video_maintenance' ||
        (a.url ? isVideoLikeUrl(a.url) : false)
    ) || null
  );
}

function buildLocalRegisteredAnswer(
  input: AskInstructorInput,
  matched: { componentId: string; name: string } | null
): AskInstructorResult {
  const isEn = input.language === 'en';
  const normQ = normalizeVoiceText(input.question);
  const wantsVideo =
    /\b(video|assistir|watch|play|filme|youtube)\b/.test(normQ);
  const wantsManual =
    /\b(manual|pdf|diagrama|esquema|documento|checklist|inspecao|inspection)\b/.test(normQ);

  const allComponents = buildCompactComponentsContext(
    input.detectedComponents,
    input.componentsMeta
  );
  const target =
    (matched && allComponents.find((c) => c.componentId === matched.componentId)) ||
    (input.selectedComponentId
      ? allComponents.find((c) => c.componentId === input.selectedComponentId)
      : undefined);

  if (target) {
    const videoAtt = findBestVideoAttachment(target.attachments);
    const manualAtt = target.attachments.find(
      (a) =>
        a.kind === 'pdf' ||
        a.kind === 'hydraulic_diagram' ||
        a.kind === 'electrical_diagram' ||
        a.kind === 'inspection' ||
        a.kind === 'checklist'
    );

    if (wantsVideo) {
      if (videoAtt) {
        return {
          answerText: isEn
            ? `Opening the registered video "${videoAtt.title}" for ${target.name} next to the 3D model.`
            : `Abrindo o vídeo cadastrado "${videoAtt.title}" do componente ${target.name} ao lado do modelo 3D.`,
          matchedComponentId: target.componentId,
          matchedComponentName: target.name,
          recommendedAttachmentId: videoAtt.id,
          recommendedAttachmentTitle: videoAtt.title,
          suggestedAction: 'open_content',
          usedOfflineFallback: true,
        };
      }
      return {
        answerText: isEn
          ? `No video has been registered for ${target.name} yet.`
          : `Ainda não há vídeo cadastrado pelo instrutor para o componente ${target.name}.`,
        matchedComponentId: target.componentId,
        matchedComponentName: target.name,
        suggestedAction: 'highlight_component',
        usedOfflineFallback: true,
      };
    }

    if (wantsManual && manualAtt) {
      return {
        answerText: isEn
          ? `Opening the registered document "${manualAtt.title}" for ${target.name}.`
          : `Abrindo o documento cadastrado "${manualAtt.title}" para o componente ${target.name}.`,
        matchedComponentId: target.componentId,
        matchedComponentName: target.name,
        recommendedAttachmentId: manualAtt.id,
        recommendedAttachmentTitle: manualAtt.title,
        suggestedAction: 'open_content',
        usedOfflineFallback: true,
      };
    }

    const parts: string[] = [];
    if (target.functionDesc) {
      parts.push(`${target.name}: ${target.functionDesc}.`);
    } else {
      parts.push(isEn ? `Selected component: ${target.name}.` : `Componente identificado: ${target.name}.`);
    }
    if (target.locationDesc) {
      parts.push(isEn ? `Location: ${target.locationDesc}.` : `Localização: ${target.locationDesc}.`);
    }
    if (target.operationDesc) {
      parts.push(isEn ? `Operation: ${target.operationDesc}.` : `Funcionamento: ${target.operationDesc}.`);
    }
    if (!target.functionDesc && !target.locationDesc && !target.operationDesc) {
      parts.push(
        isEn
          ? 'Additional technical details are not registered for this part yet.'
          : 'Os detalhes técnicos completos desta peça ainda não foram cadastrados pelo instrutor.'
      );
    }

    const recommended = videoAtt || target.attachments[0];
    if (recommended) {
      parts.push(
        isEn
          ? `Registered content available: "${recommended.title}".`
          : `Conteúdo vinculado disponível: "${recommended.title}".`
      );
    }

    return {
      answerText: parts.join(' '),
      matchedComponentId: target.componentId,
      matchedComponentName: target.name,
      recommendedAttachmentId: recommended?.id,
      recommendedAttachmentTitle: recommended?.title,
      suggestedAction: 'highlight_component',
      usedOfflineFallback: true,
    };
  }

  if (input.equipment.description?.trim()) {
    return {
      answerText: `${input.equipment.manufacturer} ${input.equipment.model}: ${input.equipment.description.trim()}`,
      suggestedAction: 'none',
      usedOfflineFallback: true,
    };
  }

  return {
    answerText: isEn
      ? 'I highlighted the available equipment view, and you can select a specific component or ask another question when online.'
      : 'Não encontrei dados cadastrados para essa pergunta no modo offline. Selecione um componente ou tente perguntar novamente conectado.',
    suggestedAction: 'none',
    usedOfflineFallback: true,
  };
}

export async function askAiInstructor(
  input: AskInstructorInput,
  signal?: AbortSignal
): Promise<AskInstructorResult> {
  const localMatch = matchComponentByVoiceQuestion(
    input.question,
    input.detectedComponents,
    input.componentsMeta
  );
  const allComponents = buildCompactComponentsContext(
    input.detectedComponents,
    input.componentsMeta
  );
  const selectedComp = input.selectedComponentId
    ? allComponents.find((c) => c.componentId === input.selectedComponentId) || null
    : null;

  try {
    const endpoint = input.appScopeToken
      ? `/api/ai/instructor-ask?appToken=${encodeURIComponent(input.appScopeToken)}`
      : '/api/ai/instructor-ask';

    const headers = buildAuthHeaders({
      'Content-Type': 'application/json',
      ...(input.appScopeToken ? { 'x-app-scope-token': input.appScopeToken } : {}),
    });

    const response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      headers,
      signal,
      body: JSON.stringify({
        question: input.question,
        language: input.language,
        equipment: {
          manufacturer: input.equipment.manufacturer,
          model: input.equipment.model,
          category: input.equipment.category,
          description: input.equipment.description,
          operatingWeight: input.equipment.operatingWeight,
          enginePower: input.equipment.enginePower,
          hydraulicPressure: input.equipment.hydraulicPressure,
          subsystems: input.equipment.subsystems,
        },
        selectedComponent: selectedComp,
        components: allComponents.slice(0, 40),
        activeTrainingStep: input.activeStep
          ? {
              title: input.activeStep.title,
              instruction: input.activeStep.instruction,
              inspectionPoints: input.activeStep.inspectionPoints,
              componentName: input.activeStep.componentName,
            }
          : null,
      }),
    });

    if (!response.ok) {
      return buildLocalRegisteredAnswer(input, localMatch);
    }

    const data = (await response.json()) as {
      answer?: string;
      targetComponentId?: string;
      targetAttachmentId?: string;
      suggestedAction?: AskInstructorResult['suggestedAction'];
    };

    const resolvedComponentId =
      data.targetComponentId || localMatch?.componentId || input.selectedComponentId || undefined;
    const resolvedComp = resolvedComponentId
      ? allComponents.find((c) => c.componentId === resolvedComponentId)
      : undefined;

    const matchedAttachment = data.targetAttachmentId
      ? resolvedComp?.attachments.find((a) => a.id === data.targetAttachmentId)
      : undefined;

    const normQ = normalizeVoiceText(input.question);
    const fallbackVideo =
      !matchedAttachment &&
      /\b(video|assistir|watch|youtube)\b/.test(normQ) &&
      resolvedComp
        ? findBestVideoAttachment(resolvedComp.attachments)
        : null;

    const finalAttachment = matchedAttachment || fallbackVideo || undefined;

    return {
      answerText:
        data.answer?.trim() || buildLocalRegisteredAnswer(input, localMatch).answerText,
      matchedComponentId: resolvedComponentId,
      matchedComponentName: resolvedComp?.name || localMatch?.name,
      recommendedAttachmentId: finalAttachment?.id,
      recommendedAttachmentTitle: finalAttachment?.title,
      suggestedAction:
        data.suggestedAction === 'open_content' || (fallbackVideo && !data.targetAttachmentId)
          ? 'open_content'
          : data.suggestedAction && data.suggestedAction !== 'none'
          ? data.suggestedAction
          : resolvedComponentId
          ? 'highlight_component'
          : 'none',
    };
  } catch {
    return buildLocalRegisteredAnswer(input, localMatch);
  }
}
