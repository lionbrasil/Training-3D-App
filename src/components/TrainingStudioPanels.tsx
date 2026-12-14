import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  ArrowRight,
  Award,
  Box,
  CheckCircle2,
  ClipboardList,
  Compass,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileJson,
  FileText,
  Hand,
  Layers,
  MapPin,
  MousePointerClick,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wrench,
} from 'lucide-react';
import {
  Annotation3DItem,
  Annotation3DType,
  AssessmentQuestion,
  Component3DMetadata,
  Equipment3DTrainingProject,
  EquipmentModel,
  FaultCategory,
  FaultSimulationCase,
  GestureCommandType,
  GuidedStepItem,
  GuidedTrainingModule,
  Scenario3DConfig,
  ScenarioPresetId,
  ScenarioPropItem,
  ScenarioPropKind,
  ScopedAppPackage,
  TrainingContent,
  TrainingWorkspaceMode,
} from '../types/mining';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { AnnotationTransformMode, SCENARIO_PRESET_INFO } from './Scene3DOverlays';
import { AnnotationObjectInspector } from './AnnotationObjectInspector';
import { InteractionSettingsPanel } from './InteractionSettingsPanel';
import { DEFAULT_INTERACTION_SETTINGS, GESTURE_LABELS } from '../services/handTrackingService';
import { generateQrCodeDataUrl } from '../services/qrService';
import { buildEquipmentShareUrl } from '../services/projectExportService';
import { speakInstructorText } from '../services/voiceCommandService';

export type StudioPanelTab =
  | 'components'
  | 'annotations'
  | 'scenarios'
  | 'guided'
  | 'faults'
  | 'assessments'
  | 'interaction';

interface TrainingStudioPanelsProps {
  activeTab: StudioPanelTab;
  onChangeTab: (tab: StudioPanelTab) => void;
  workspaceMode: TrainingWorkspaceMode;
  equipment: EquipmentModel;
  project: Equipment3DTrainingProject;
  detectedComponents: DetectedComponentInfo[];
  selectedComponentId: string | null;
  xrayMode: boolean;
  explodeValue: number;
  placementAnnotationDraft: {
    active: boolean;
    type: Annotation3DType;
    text: string;
    color: string;
  };
  linkedContents: TrainingContent[];
  availableApps?: ScopedAppPackage[];
  selectedAnnotationId?: string | null;
  onSelectAnnotationId?: (id: string | null) => void;
  transformMode?: AnnotationTransformMode;
  onChangeTransformMode?: (mode: AnnotationTransformMode) => void;
  onFocusAnnotation?: (ann: Annotation3DItem) => void;
  onOpenInteractiveModal?: (ann: Annotation3DItem) => void;
  lastDetectedGesture?: { gesture: GestureCommandType; targetId?: string; at: number } | null;
  actorName: string;
  onUpdateProject: (next: Equipment3DTrainingProject, auditAction?: string) => void;
  onSelectComponent: (componentId: string, openInspection?: boolean) => void;
  onFocusComponent: (componentId: string) => void;
  onToggleXray: () => void;
  onChangeExplode: (val: number) => void;
  onResetAll3D: () => void;
  onChangePlacementDraft: (next: {
    active: boolean;
    type: Annotation3DType;
    text: string;
    color: string;
  }) => void;
  onExportGlb: () => void;
  onExportJsonBackup: () => void;
  onImportJsonBackup: (file: File) => void;
  onExportPdfReport: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  controlledModuleId?: string;
  controlledStepIdx?: number;
  onChangeGuidedPosition?: (moduleId: string, stepIdx: number) => void;
  onSpeakText?: (text: string) => void;
}

const ANNOTATION_TYPES: Array<{ id: Annotation3DType; label: string }> = [
  { id: 'interactive_box', label: 'Caixa Interativa Clicável' },
  { id: 'arrow', label: 'Seta Direcional' },
  { id: 'curved_arrow', label: 'Seta Curva' },
  { id: 'leader_line', label: 'Linha de Indicação' },
  { id: 'numbered_marker', label: 'Marcador Numerado' },
  { id: 'icon_marker', label: 'Marcador com Ícone' },
  { id: 'text_box', label: 'Caixa de Texto' },
  { id: 'info_balloon', label: 'Balão Informativo' },
  { id: 'circle', label: 'Círculo de Destaque' },
  { id: 'color_zone', label: 'Área de Identificação' },
  { id: 'inspection_point', label: 'Ponto de Inspeção' },
  { id: 'safety_warning', label: 'Alerta de Segurança' },
  { id: 'component_label', label: 'Identificação de Peça' },
  { id: 'pin', label: 'Pino Simples' },
];

const PROP_KINDS: Array<{ id: ScenarioPropKind; label: string }> = [
  { id: 'workbench', label: 'Bancada de Trabalho' },
  { id: 'tool_cabinet', label: 'Armário de Ferramentas' },
  { id: 'safety_barrier', label: 'Barreira / Cones' },
  { id: 'light_tower', label: 'Torre de Iluminação' },
  { id: 'rock_pile', label: 'Pilha de Minério / Rocha' },
  { id: 'fuel_tank', label: 'Tanque de Abastecimento' },
  { id: 'hydraulic_bench', label: 'Bancada Hidráulica' },
  { id: 'wall_panel', label: 'Quadro de Treinamento' },
];

const FAULT_CATEGORIES: Array<{ id: FaultCategory; label: string }> = [
  { id: 'hydraulic_leak', label: 'Vazamento Hidráulico' },
  { id: 'damaged_hose', label: 'Mangueira Danificada' },
  { id: 'electrical_fault', label: 'Falha Elétrica' },
  { id: 'disconnected_connector', label: 'Conector Desconectado' },
  { id: 'defective_sensor', label: 'Sensor com Defeito' },
  { id: 'clogged_filter', label: 'Filtro Obstruído' },
  { id: 'high_temperature', label: 'Temperatura Elevada' },
  { id: 'component_wear', label: 'Desgaste de Componentes' },
  { id: 'other', label: 'Outra Ocorrência Técnica' },
];

export const TrainingStudioPanels: React.FC<TrainingStudioPanelsProps> = ({
  activeTab,
  onChangeTab,
  workspaceMode,
  equipment,
  project,
  detectedComponents,
  selectedComponentId,
  xrayMode,
  explodeValue,
  placementAnnotationDraft,
  linkedContents,
  availableApps = [],
  selectedAnnotationId: externalSelectedAnnId,
  onSelectAnnotationId,
  transformMode = 'translate',
  onChangeTransformMode,
  onFocusAnnotation,
  onOpenInteractiveModal,
  lastDetectedGesture,
  actorName,
  onUpdateProject,
  onSelectComponent,
  onFocusComponent,
  onToggleXray,
  onChangeExplode,
  onResetAll3D,
  onChangePlacementDraft,
  onExportGlb,
  onExportJsonBackup,
  onImportJsonBackup,
  onExportPdfReport,
  onNotify,
  controlledModuleId,
  controlledStepIdx,
  onChangeGuidedPosition,
  onSpeakText,
}) => {
  const isInstructor = workspaceMode === 'instructor';
  const [compSearch, setCompSearch] = useState('');
  const [internalAnnId, setInternalAnnId] = useState<string | null>(null);
  const selectedAnnId = externalSelectedAnnId !== undefined ? externalSelectedAnnId : internalAnnId;
  const setSelectedAnnId = (id: string | null) => {
    setInternalAnnId(id);
    onSelectAnnotationId?.(id);
  };
  const [treeSearch, setTreeSearch] = useState('');

  // Scenario editor states
  const [scenarioName, setScenarioName] = useState('');
  const [scenarioPreset, setScenarioPreset] = useState<ScenarioPresetId>('workshop');
  const [newPropKind, setNewPropKind] = useState<ScenarioPropKind>('workbench');

  // Guided training states
  const [internalModuleId, setInternalModuleId] = useState<string>(
    project.guidedTrainings[0]?.id || ''
  );
  const [internalStepIdx, setInternalStepIdx] = useState(0);
  const activeModuleId = controlledModuleId !== undefined ? controlledModuleId : internalModuleId;
  const activeStepIdx = controlledStepIdx !== undefined ? controlledStepIdx : internalStepIdx;
  const setActiveModuleId = (id: string) => {
    setInternalModuleId(id);
    onChangeGuidedPosition?.(id, 0);
  };
  const setActiveStepIdx = (idx: number) => {
    setInternalStepIdx(idx);
    onChangeGuidedPosition?.(activeModuleId || project.guidedTrainings[0]?.id || '', idx);
  };
  useEffect(() => {
    if (controlledModuleId !== undefined) setInternalModuleId(controlledModuleId);
  }, [controlledModuleId]);
  useEffect(() => {
    if (controlledStepIdx !== undefined) setInternalStepIdx(controlledStepIdx);
  }, [controlledStepIdx]);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [newModuleDesc, setNewModuleDesc] = useState('');
  const [showStepForm, setShowStepForm] = useState(false);
  const [stepDraft, setStepDraft] = useState({
    title: '',
    componentId: '',
    instruction: '',
    inspectionPoints: '',
    narrationText: '',
    mediaVideoUrl: '',
    linkedContentId: '',
    expectedGesture: 'none' as GestureCommandType,
    requiredObjectId: '',
    checkQuestion: '',
    optionA: '',
    optionB: '',
    optionC: '',
    correctOptionIndex: 0,
  });
  const [selectedStepChoice, setSelectedStepChoice] = useState<number | null>(null);

  // Fault simulation states
  const [showFaultForm, setShowFaultForm] = useState(false);
  const [faultDraft, setFaultDraft] = useState({
    title: '',
    componentId: '',
    faultCategory: 'hydraulic_leak' as FaultCategory,
    severity: 'high' as 'low' | 'medium' | 'high' | 'critical',
    symptom: '',
    probableCause: '',
    consequence: '',
    identificationMethod: '',
    diagnosticProcedure: '',
    correctiveAction: '',
    showVisualIndicator: true,
  });
  const [activeFaultId, setActiveFaultId] = useState<string | null>(
    project.faultSimulations[0]?.id || null
  );
  const [studentFaultGuessCompId, setStudentFaultGuessCompId] = useState('');

  // Assessment & share states
  const [newQuestion, setNewQuestion] = useState({
    question: '',
    componentId: '',
    opt0: '',
    opt1: '',
    opt2: '',
    opt3: '',
    correctIndex: 0,
    explanation: '',
  });
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [shareQrDataUrl, setShareQrDataUrl] = useState<string | null>(null);

  const filteredComponents = useMemo(() => {
    const q = compSearch.trim().toLowerCase();
    return detectedComponents.filter((c) => {
      const meta = project.components[c.componentId];
      const displayName = (meta?.name || c.name).toLowerCase();
      return !q || displayName.includes(q) || (meta?.technicalCode || '').toLowerCase().includes(q);
    });
  }, [detectedComponents, compSearch, project.components]);

  const selectedDetectedComp = useMemo(
    () => detectedComponents.find((c) => c.componentId === selectedComponentId) || null,
    [detectedComponents, selectedComponentId]
  );

  const selectedCompMeta: Component3DMetadata | null = useMemo(() => {
    if (!selectedDetectedComp) return null;
    const existing = project.components[selectedDetectedComp.componentId];
    if (existing) return existing;
    return {
      componentId: selectedDetectedComp.componentId,
      name: selectedDetectedComp.name,
      technicalCode: '',
      functionDesc: '',
      locationDesc: '',
      operationDesc: '',
      characteristics: '',
      possibleFailures: '',
      inspectionProcedures: '',
      complementaryInfo: selectedDetectedComp.defaultSpec,
      opacity: 1,
      hidden: false,
      xray: false,
      offset: [0, 0, 0],
      attachments: [],
      updatedAt: new Date().toISOString(),
    };
  }, [selectedDetectedComp, project.components]);

  const updateComponentMeta = (meta: Component3DMetadata, auditMsg?: string) => {
    onUpdateProject(
      {
        ...project,
        components: {
          ...project.components,
          [meta.componentId]: { ...meta, updatedAt: new Date().toISOString() },
        },
        updatedAt: new Date().toISOString(),
      },
      auditMsg
    );
  };

  // Annotations helpers
  const activeAnnotation = useMemo(
    () =>
      project.annotations.find((a) => a.id === selectedAnnId) ||
      project.annotations[0] ||
      null,
    [project.annotations, selectedAnnId]
  );

  const handleAddAnnotationNow = () => {
    if (!isInstructor) return;
    const targetComp = selectedDetectedComp || detectedComponents[0] || null;
    const basePos: [number, number, number] = targetComp
      ? [
          targetComp.worldCenter[0],
          targetComp.worldCenter[1] + 0.35,
          targetComp.worldCenter[2],
        ]
      : [0, 1.8, 0];
    const nextNum =
      project.annotations.filter((a) => a.type === 'numbered_marker').length + 1;
    const newAnn: Annotation3DItem = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: placementAnnotationDraft.type,
      name:
        placementAnnotationDraft.text.trim() ||
        (targetComp ? `Objeto — ${targetComp.name}` : 'Objeto Técnico 3D'),
      code: `OBJ-${String(project.annotations.length + 1).padStart(2, '0')}`,
      category:
        placementAnnotationDraft.type === 'safety_warning'
          ? 'Segurança'
          : placementAnnotationDraft.type === 'inspection_point'
          ? 'Inspeção'
          : 'Geral',
      labelNumber:
        placementAnnotationDraft.type === 'numbered_marker' ? nextNum : undefined,
      text:
        placementAnnotationDraft.text.trim() ||
        (targetComp ? targetComp.name : 'Ponto Técnico'),
      componentId: targetComp?.componentId,
      componentName: targetComp?.name,
      anchorMode: targetComp ? 'component_surface' : 'model_point',
      position: basePos,
      rotation: [0, 0, 0],
      scaleVec: [1, 1, 1],
      opacity: 1,
      color: placementAnnotationDraft.color,
      size: 1,
      thickness: 1,
      visible: true,
      attachments: [],
      createdBy: actorName,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProject(
      {
        ...project,
        annotations: [...project.annotations, newAnn],
        updatedAt: new Date().toISOString(),
      },
      `Objeto 3D adicionado: ${newAnn.text}`
    );
    setSelectedAnnId(newAnn.id);
    onNotify?.(`Objeto "${newAnn.text}" adicionado ao modelo 3D.`, 'success');
  };

  const updateAnnotation = (id: string, patch: Partial<Annotation3DItem>, auditMsg?: string) => {
    if (!isInstructor) return;
    onUpdateProject(
      {
        ...project,
        annotations: project.annotations.map((a) =>
          a.id === id ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a
        ),
        updatedAt: new Date().toISOString(),
      },
      auditMsg
    );
  };

  const duplicateAnnotation = (ann: Annotation3DItem) => {
    if (!isInstructor) return;
    const copyAnn: Annotation3DItem = {
      ...ann,
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `${ann.name || ann.text} (Cópia)`,
      text: `${ann.text} (Cópia)`,
      code: ann.code ? `${ann.code}-CP` : undefined,
      locked: false,
      position: [
        Number((ann.position[0] + 0.35).toFixed(2)),
        Number((ann.position[1] + 0.15).toFixed(2)),
        ann.position[2],
      ],
      localOffset: ann.localOffset
        ? [
            Number((ann.localOffset[0] + 0.35).toFixed(2)),
            Number((ann.localOffset[1] + 0.15).toFixed(2)),
            ann.localOffset[2],
          ]
        : undefined,
      attachments: (ann.attachments || []).map((at) => ({ ...at })),
      createdBy: actorName,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProject(
      {
        ...project,
        annotations: [...project.annotations, copyAnn],
        updatedAt: new Date().toISOString(),
      },
      `Objeto 3D duplicado: ${copyAnn.text}`
    );
    setSelectedAnnId(copyAnn.id);
    onNotify?.(`Cópia de "${ann.name || ann.text}" criada no 3D!`, 'success');
  };

  const deleteAnnotation = (id: string) => {
    if (!isInstructor) return;
    onUpdateProject(
      {
        ...project,
        annotations: project.annotations.filter((a) => a.id !== id),
        updatedAt: new Date().toISOString(),
      },
      'Objeto 3D removido'
    );
    if (selectedAnnId === id) setSelectedAnnId(null);
  };

  // Scenarios helpers
  const activeScenario = useMemo(
    () =>
      project.scenarios.find((s) => s.id === project.activeScenarioId) ||
      project.scenarios[0] ||
      null,
    [project.scenarios, project.activeScenarioId]
  );

  const handleApplyOrCreatePresetScenario = (preset: ScenarioPresetId) => {
    const info = SCENARIO_PRESET_INFO[preset];
    const newId = `scn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const props: ScenarioPropItem[] = info.defaultProps.map((p, idx) => ({
      id: `prop-${Date.now()}-${idx}`,
      kind: p.kind,
      label: p.label,
      position: p.position,
      rotationY: p.rotationY ?? 0,
      scale: p.scale ?? 1,
    }));
    const newScenario: Scenario3DConfig = {
      id: newId,
      name: scenarioName.trim() || info.label,
      preset,
      machinePos: [0, 0, 0],
      machineRotY: 0,
      floorColor: info.floorColor,
      wallEnabled: preset === 'workshop' || preset === 'inspection_bay' || preset === 'training_room' || preset === 'disassembly_bay',
      lightIntensity: info.defaultLight,
      showFloorGrid: true,
      props,
      savedAt: new Date().toISOString(),
    };
    onUpdateProject(
      {
        ...project,
        scenarios: [...project.scenarios, newScenario],
        activeScenarioId: newId,
        updatedAt: new Date().toISOString(),
      },
      `Cenário 3D salvo: ${newScenario.name}`
    );
    setScenarioName('');
    onNotify?.(`Cenário "${newScenario.name}" aplicado e salvo!`, 'success');
  };

  const updateActiveScenario = (patch: Partial<Scenario3DConfig>) => {
    if (!activeScenario || !isInstructor) return;
    onUpdateProject({
      ...project,
      scenarios: project.scenarios.map((s) =>
        s.id === activeScenario.id ? { ...s, ...patch, savedAt: new Date().toISOString() } : s
      ),
      updatedAt: new Date().toISOString(),
    });
  };

  // Guided Training helpers
  const activeModule = useMemo(
    () =>
      project.guidedTrainings.find((m) => m.id === activeModuleId) ||
      project.guidedTrainings[0] ||
      null,
    [project.guidedTrainings, activeModuleId]
  );

  const activeStep = activeModule?.steps[activeStepIdx] || null;

  const speakNarration = (text: string) => {
    if (!text.trim()) return;
    if (onSpeakText) {
      onSpeakText(text);
      return;
    }
    const ok = speakInstructorText(text, { lang: 'pt-BR', interrupt: true, force: true });
    if (!ok) {
      onNotify?.('Síntese de voz não disponível neste navegador.', 'info');
    }
  };

  const handleActivateStep = (step: GuidedStepItem, idx: number) => {
    setActiveStepIdx(idx);
    setSelectedStepChoice(null);
    if (step.componentId) {
      onSelectComponent(step.componentId, false);
      onFocusComponent(step.componentId);
    }
  };

  const handleMarkStepComplete = (stepId: string, finishModule?: boolean) => {
    const prevProg = project.studentProgress || {
      completedStepIds: [],
      completedTrainingIds: [],
      solvedFaultIds: [],
      answeredQuestionIds: [],
      correctAnswersCount: 0,
      lastActivityAt: new Date().toISOString(),
    };
    const completedStepIds = Array.from(new Set([...prevProg.completedStepIds, stepId]));
    const completedTrainingIds =
      finishModule && activeModule
        ? Array.from(new Set([...prevProg.completedTrainingIds, activeModule.id]))
        : prevProg.completedTrainingIds;
    onUpdateProject({
      ...project,
      studentProgress: {
        ...prevProg,
        completedStepIds,
        completedTrainingIds,
        lastActivityAt: new Date().toISOString(),
      },
    });
  };

  const handleCreateGuidedModule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor || !newModuleTitle.trim()) return;
    const mod: GuidedTrainingModule = {
      id: `gmod-${Date.now()}`,
      title: newModuleTitle.trim(),
      description: newModuleDesc.trim(),
      steps: [],
      createdBy: actorName,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProject(
      {
        ...project,
        guidedTrainings: [...project.guidedTrainings, mod],
        updatedAt: new Date().toISOString(),
      },
      `Treinamento guiado criado: ${mod.title}`
    );
    setActiveModuleId(mod.id);
    setActiveStepIdx(0);
    setNewModuleTitle('');
    setNewModuleDesc('');
    setShowStepForm(true);
    onNotify?.(`Treinamento "${mod.title}" criado! Agora adicione as etapas.`, 'success');
  };

  const handleAddGuidedStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor || !activeModule || !stepDraft.title.trim()) return;
    const comp = detectedComponents.find((c) => c.componentId === stepDraft.componentId);
    const opts = [stepDraft.optionA, stepDraft.optionB, stepDraft.optionC]
      .map((s) => s.trim())
      .filter(Boolean);
    const linkedContent = linkedContents.find((c) => c.id === stepDraft.linkedContentId);

    const step: GuidedStepItem = {
      id: `gstep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      order: activeModule.steps.length + 1,
      title: stepDraft.title.trim(),
      componentId: comp?.componentId || undefined,
      componentName: comp?.name || undefined,
      instruction: stepDraft.instruction.trim(),
      inspectionPoints: stepDraft.inspectionPoints.trim(),
      narrationText: stepDraft.narrationText.trim() || undefined,
      mediaVideoUrl: stepDraft.mediaVideoUrl.trim() || linkedContent?.videoUrl || undefined,
      linkedContentId: linkedContent?.id,
      linkedAttachmentUrl: linkedContent?.url || undefined,
      expectedGesture:
        stepDraft.expectedGesture !== 'none' ? stepDraft.expectedGesture : undefined,
      requiredObjectId: stepDraft.requiredObjectId || undefined,
      checkQuestion: stepDraft.checkQuestion.trim() || undefined,
      checkOptions: opts.length >= 2 ? opts : undefined,
      correctOptionIndex: opts.length >= 2 ? stepDraft.correctOptionIndex : undefined,
    };

    onUpdateProject(
      {
        ...project,
        guidedTrainings: project.guidedTrainings.map((m) =>
          m.id === activeModule.id
            ? { ...m, steps: [...m.steps, step], updatedAt: new Date().toISOString() }
            : m
        ),
        updatedAt: new Date().toISOString(),
      },
      `Etapa adicionada ao treinamento guiado: ${step.title}`
    );
    setStepDraft({
      title: '',
      componentId: '',
      instruction: '',
      inspectionPoints: '',
      narrationText: '',
      mediaVideoUrl: '',
      linkedContentId: '',
      expectedGesture: 'none',
      requiredObjectId: '',
      checkQuestion: '',
      optionA: '',
      optionB: '',
      optionC: '',
      correctOptionIndex: 0,
    });
    setShowStepForm(false);
    setActiveStepIdx(activeModule.steps.length);
    onNotify?.(`Etapa "${step.title}" adicionada!`, 'success');
  };

  // Fault Simulation helpers
  const handleCreateFaultCase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor || !faultDraft.title.trim() || !faultDraft.componentId) {
      onNotify?.('Informe o título da falha e selecione o componente 3D.', 'error');
      return;
    }
    const comp = detectedComponents.find((c) => c.componentId === faultDraft.componentId);
    const compName =
      project.components[faultDraft.componentId]?.name || comp?.name || faultDraft.componentId;
    const newFault: FaultSimulationCase = {
      id: `flt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: faultDraft.title.trim(),
      componentId: faultDraft.componentId,
      componentName: compName,
      faultCategory: faultDraft.faultCategory,
      severity: faultDraft.severity,
      symptom: faultDraft.symptom.trim(),
      probableCause: faultDraft.probableCause.trim(),
      consequence: faultDraft.consequence.trim(),
      identificationMethod: faultDraft.identificationMethod.trim(),
      diagnosticProcedure: faultDraft.diagnosticProcedure.trim(),
      correctiveAction: faultDraft.correctiveAction.trim(),
      showVisualIndicator: faultDraft.showVisualIndicator,
      createdBy: actorName,
      createdAt: new Date().toISOString(),
    };
    onUpdateProject(
      {
        ...project,
        faultSimulations: [newFault, ...project.faultSimulations],
        updatedAt: new Date().toISOString(),
      },
      `Simulação de falha cadastrada: ${newFault.title}`
    );
    setActiveFaultId(newFault.id);
    setShowFaultForm(false);
    setFaultDraft({
      title: '',
      componentId: '',
      faultCategory: 'hydraulic_leak',
      severity: 'high',
      symptom: '',
      probableCause: '',
      consequence: '',
      identificationMethod: '',
      diagnosticProcedure: '',
      correctiveAction: '',
      showVisualIndicator: true,
    });
    onNotify?.(`Falha simulada "${newFault.title}" cadastrada!`, 'success');
  };

  const activeFault = useMemo(
    () =>
      project.faultSimulations.find((f) => f.id === activeFaultId) ||
      project.faultSimulations[0] ||
      null,
    [project.faultSimulations, activeFaultId]
  );

  // Assessment helpers
  const handleAddQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInstructor || !newQuestion.question.trim()) return;
    const opts = [newQuestion.opt0, newQuestion.opt1, newQuestion.opt2, newQuestion.opt3]
      .map((s) => s.trim())
      .filter(Boolean);
    if (opts.length < 2) {
      onNotify?.('Adicione pelo menos 2 alternativas de resposta.', 'error');
      return;
    }
    const comp = detectedComponents.find((c) => c.componentId === newQuestion.componentId);
    const q: AssessmentQuestion = {
      id: `qst-${Date.now()}`,
      question: newQuestion.question.trim(),
      componentId: comp?.componentId,
      componentName: comp?.name,
      options: opts,
      correctIndex: Math.min(newQuestion.correctIndex, opts.length - 1),
      explanation: newQuestion.explanation.trim() || undefined,
    };
    onUpdateProject(
      {
        ...project,
        assessments: [...project.assessments, q],
        updatedAt: new Date().toISOString(),
      },
      'Questão de avaliação adicionada'
    );
    setNewQuestion({
      question: '',
      componentId: '',
      opt0: '',
      opt1: '',
      opt2: '',
      opt3: '',
      correctIndex: 0,
      explanation: '',
    });
    onNotify?.('Questão de avaliação adicionada!', 'success');
  };

  const handleAnswerAssessment = (q: AssessmentQuestion, chosenIdx: number) => {
    setQuizAnswers((prev) => ({ ...prev, [q.id]: chosenIdx }));
    const prevProg = project.studentProgress || {
      completedStepIds: [],
      completedTrainingIds: [],
      solvedFaultIds: [],
      answeredQuestionIds: [],
      correctAnswersCount: 0,
      lastActivityAt: new Date().toISOString(),
    };
    const alreadyAnswered = prevProg.answeredQuestionIds.includes(q.id);
    const isCorrect = chosenIdx === q.correctIndex;
    onUpdateProject({
      ...project,
      studentProgress: {
        ...prevProg,
        answeredQuestionIds: Array.from(new Set([...prevProg.answeredQuestionIds, q.id])),
        correctAnswersCount:
          !alreadyAnswered && isCorrect
            ? prevProg.correctAnswersCount + 1
            : prevProg.correctAnswersCount,
        lastActivityAt: new Date().toISOString(),
      },
    });
  };

  const progress = project.studentProgress || {
    completedStepIds: [],
    completedTrainingIds: [],
    solvedFaultIds: [],
    answeredQuestionIds: [],
    correctAnswersCount: 0,
    lastActivityAt: new Date().toISOString(),
  };

  return (
    <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] overflow-hidden">
      {/* Studio Tabs Bar */}
      <div className="bg-[#101B2D] text-white px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'components', label: `Componentes (${detectedComponents.length})`, icon: Box },
              { id: 'annotations', label: `Objetos & Setas (${project.annotations.length})`, icon: MapPin },
              { id: 'scenarios', label: `Cenários 3D (${project.scenarios.length})`, icon: Compass },
              { id: 'guided', label: `Treinamento Guiado (${project.guidedTrainings.length})`, icon: ClipboardList },
              { id: 'faults', label: `Simulação Falhas (${project.faultSimulations.length})`, icon: AlertOctagon },
              { id: 'interaction', label: `Gestos & RA`, icon: Hand },
              { id: 'assessments', label: `Avaliação & Exportar`, icon: Award },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#F28C28] text-[#101B2D]'
                    : 'bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onResetAll3D}
          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[#F28C28] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restaurar Posição Original
        </button>
      </div>

      {/* Panel Content */}
      <div className="p-4 sm:p-5 space-y-4">
        {activeTab === 'components' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Component Tree */}
            <div className="lg:col-span-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[#F28C28]" />
                  Árvore de Componentes do Equipamento 3D
                </h3>
                <button
                  type="button"
                  onClick={onToggleXray}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
                    xrayMode
                      ? 'bg-sky-500 text-[#101B2D] border-sky-500'
                      : 'bg-slate-50 dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] border-slate-300 dark:border-[#2A394E]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  {xrayMode ? 'Visão Interna / Raio-X Ativa' : 'Visão Interna (Raio-X)'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={compSearch}
                    onChange={(e) => setCompSearch(e.target.value)}
                    placeholder="Filtrar componente ou código..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                  />
                </div>
                <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs">
                  <span className="font-semibold text-[#101B2D] dark:text-[#E9EDF2] whitespace-nowrap">
                    Vista Explodida
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={explodeValue}
                    onChange={(e) => onChangeExplode(parseFloat(e.target.value))}
                    className="w-full accent-[#F28C28] cursor-pointer"
                  />
                  <span className="font-mono text-[#F28C28] w-9 text-right">
                    {Math.round(explodeValue * 100)}%
                  </span>
                </label>
              </div>

              <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                {filteredComponents.map((comp) => {
                  const meta = project.components[comp.componentId];
                  const isSelected = comp.componentId === selectedComponentId;
                  const isHidden = Boolean(meta?.hidden);
                  const attachCount = meta?.attachments?.length || 0;

                  return (
                    <div
                      key={comp.componentId}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'border-[#F28C28] bg-[#F28C28]/10'
                          : 'border-slate-200 dark:border-[#2A394E] bg-slate-50/70 dark:bg-[#1B2738]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectComponent(comp.componentId, false);
                          onFocusComponent(comp.componentId);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                          {meta?.name || comp.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] font-mono">
                          {meta?.technicalCode ? `${meta.technicalCode} · ` : ''}
                          Opac. {Math.round((meta?.opacity ?? 1) * 100)}%
                          {attachCount > 0 ? ` · ${attachCount} anexo(s)` : ''}
                        </p>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateComponentMeta({
                              ...(meta || {
                                componentId: comp.componentId,
                                name: comp.name,
                                technicalCode: '',
                                functionDesc: '',
                                locationDesc: '',
                                operationDesc: '',
                                characteristics: '',
                                possibleFailures: '',
                                inspectionProcedures: '',
                                complementaryInfo: comp.defaultSpec,
                                attachments: [],
                                updatedAt: new Date().toISOString(),
                              }),
                              hidden: !isHidden,
                            })
                          }
                          title={isHidden ? 'Exibir componente' : 'Ocultar componente'}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] cursor-pointer"
                        >
                          {isHidden ? (
                            <EyeOff className="w-3.5 h-3.5 text-amber-500" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-emerald-500" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectComponent(comp.componentId, true)}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-bold hover:bg-[#F28C28] hover:text-[#101B2D] cursor-pointer"
                        >
                          Inspeção / Anexar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Selected Component 3D Properties (Transparency, Reposition, Open Inspection) */}
            <div className="lg:col-span-6">
              {selectedCompMeta ? (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono uppercase text-[#F28C28] block">
                        Propriedades Visuais do Componente Selecionado
                      </span>
                      <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                        {selectedCompMeta.name}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectComponent(selectedCompMeta.componentId, true)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Abrir Modo Inspeção &amp; Anexos
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="p-2.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Transparência da Peça</span>
                        <span className="font-mono text-[#F28C28]">
                          {Math.round((selectedCompMeta.opacity ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={selectedCompMeta.opacity ?? 1}
                        onChange={(e) =>
                          updateComponentMeta({
                            ...selectedCompMeta,
                            opacity: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-[#F28C28] cursor-pointer"
                      />
                    </label>

                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] flex items-center justify-between gap-2">
                      <span className="font-semibold">Visibilidade da Peça</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateComponentMeta({
                            ...selectedCompMeta,
                            hidden: !selectedCompMeta.hidden,
                          })
                        }
                        className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                          selectedCompMeta.hidden
                            ? 'bg-amber-500 text-[#101B2D]'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {selectedCompMeta.hidden ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" /> Oculta
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" /> Visível
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isInstructor && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5 text-[#F28C28]" />
                          Reposicionar Componente no Conjunto (Instrutor)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateComponentMeta({
                              ...selectedCompMeta,
                              offset: [0, 0, 0],
                              opacity: 1,
                              hidden: false,
                            })
                          }
                          className="text-[11px] font-semibold text-[#F28C28] hover:underline cursor-pointer"
                        >
                          Zerar posição
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        {(['X', 'Y', 'Z'] as const).map((axis, axisIdx) => {
                          const cur = selectedCompMeta.offset?.[axisIdx] ?? 0;
                          return (
                            <label key={axis} className="space-y-1 bg-white dark:bg-[#131E2E] p-2 rounded-lg border border-slate-200 dark:border-[#2A394E]">
                              <div className="flex justify-between font-mono">
                                <span>Eixo {axis}</span>
                                <span className="text-[#F28C28]">{cur.toFixed(2)}m</span>
                              </div>
                              <input
                                type="range"
                                min={-2.5}
                                max={2.5}
                                step={0.05}
                                value={cur}
                                onChange={(e) => {
                                  const nextOffset: [number, number, number] = [
                                    ...(selectedCompMeta.offset || [0, 0, 0]),
                                  ] as [number, number, number];
                                  nextOffset[axisIdx] = parseFloat(e.target.value);
                                  updateComponentMeta({
                                    ...selectedCompMeta,
                                    offset: nextOffset,
                                  });
                                }}
                                className="w-full accent-[#F28C28] cursor-pointer"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="h-full min-h-[200px] rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-[#9FB0C7] gap-2">
                  <MousePointerClick className="w-6 h-6 text-[#F28C28]" />
                  <span>
                    Clique em qualquer peça diretamente no modelo 3D ou na lista ao lado para inspecionar, ajustar transparência, ocultar ou anexar documentos.
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'annotations' && (
          <div className="space-y-4">
            {isInstructor ? (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Barra de Setas, Marcadores e Indicações 3D
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      onChangePlacementDraft({
                        ...placementAnnotationDraft,
                        active: !placementAnnotationDraft.active,
                      })
                    }
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      placementAnnotationDraft.active
                        ? 'bg-emerald-500 text-[#101B2D]'
                        : 'bg-[#101B2D] text-white'
                    }`}
                  >
                    <MousePointerClick className="w-3.5 h-3.5" />
                    {placementAnnotationDraft.active
                      ? 'Clique no 3D para Posicionar (Ativo)'
                      : 'Ativar Inserção por Clique no 3D'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <select
                    value={placementAnnotationDraft.type}
                    onChange={(e) =>
                      onChangePlacementDraft({
                        ...placementAnnotationDraft,
                        type: e.target.value as Annotation3DType,
                      })
                    }
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                  >
                    {ANNOTATION_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={placementAnnotationDraft.text}
                    onChange={(e) =>
                      onChangePlacementDraft({
                        ...placementAnnotationDraft,
                        text: e.target.value,
                      })
                    }
                    placeholder="Texto / Aviso / Identificação..."
                    className="sm:col-span-2 min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-[#101B2D] dark:text-[#E9EDF2]"
                  />

                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={placementAnnotationDraft.color}
                      onChange={(e) =>
                        onChangePlacementDraft({
                          ...placementAnnotationDraft,
                          color: e.target.value,
                        })
                      }
                      aria-label="Cor da marcação"
                      className="h-10 w-12 rounded cursor-pointer border border-slate-300 dark:border-[#2A394E]"
                    />
                    <button
                      type="button"
                      onClick={handleAddAnnotationNow}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Inserir Agora
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-[#9FB0C7]">
                Visualizando marcações, setas e avisos de segurança configurados pelo instrutor no modelo 3D.
              </p>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Árvore Hierárquica de Objetos 3D (Equipamento -> Sistema/Componente -> Objetos) */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#F28C28]" />
                    Árvore de Objetos: {equipment.model}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7]">
                    {project.annotations.length} obj.
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={treeSearch}
                    onChange={(e) => setTreeSearch(e.target.value)}
                    placeholder="Buscar objeto, código ou componente..."
                    className="w-full min-h-[36px] pl-8 pr-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                  />
                </div>

                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {project.annotations.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#9FB0C7] p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] text-center">
                      Nenhum objeto 3D, seta ou caixa interativa adicionada ainda.
                    </p>
                  ) : (
                    (() => {
                      const q = treeSearch.trim().toLowerCase();
                      const filteredAnns = project.annotations.filter((a) => {
                        if (!q) return true;
                        return (
                          (a.name || a.text || '').toLowerCase().includes(q) ||
                          (a.code || '').toLowerCase().includes(q) ||
                          (a.componentName || '').toLowerCase().includes(q) ||
                          (a.category || '').toLowerCase().includes(q)
                        );
                      });

                      const groups = new Map<string, { label: string; items: Annotation3DItem[] }>();
                      for (const ann of filteredAnns) {
                        const gid = ann.componentId || '__global__';
                        const glabel =
                          ann.componentId
                            ? project.components[ann.componentId]?.name ||
                              ann.componentName ||
                              ann.componentId
                            : 'Espaço Global / Cena Geral';
                        const existing = groups.get(gid);
                        if (existing) {
                          existing.items.push(ann);
                        } else {
                          groups.set(gid, { label: glabel, items: [ann] });
                        }
                      }

                      return Array.from(groups.entries()).map(([gid, group]) => (
                        <div
                          key={gid}
                          className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50/70 dark:bg-[#1B2738] overflow-hidden"
                        >
                          <div className="px-3 py-1.5 bg-[#101B2D]/5 dark:bg-[#131E2E] border-b border-slate-200 dark:border-[#2A394E] flex items-center justify-between text-[11px] font-bold">
                            <span className="truncate text-[#101B2D] dark:text-[#E9EDF2]">
                              {group.label}
                            </span>
                            <span className="font-mono text-[#F28C28]">{group.items.length}</span>
                          </div>
                          <div className="p-1.5 space-y-1">
                            {group.items.map((ann) => {
                              const isSel = ann.id === activeAnnotation?.id;
                              return (
                                <div
                                  key={ann.id}
                                  className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                                    isSel
                                      ? 'border-[#F28C28] bg-[#F28C28]/15'
                                      : 'border-transparent hover:border-slate-300 dark:hover:border-[#2A394E] bg-white dark:bg-[#131E2E]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedAnnId(ann.id);
                                      onFocusAnnotation?.(ann);
                                    }}
                                    className="min-w-0 flex-1 text-left cursor-pointer"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: ann.color }}
                                      />
                                      <span className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                                        {ann.labelNumber ? `#${ann.labelNumber} ` : ''}
                                        {ann.name || ann.text || ann.type}
                                      </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-slate-500 dark:text-[#9FB0C7] block mt-0.5 truncate">
                                      {ann.code ? `${ann.code} · ` : ''}
                                      {ANNOTATION_TYPES.find((t) => t.id === ann.type)?.label || ann.type}
                                      {(ann.attachments?.length || 0) > 0
                                        ? ` · ${ann.attachments?.length} anexo(s)`
                                        : ''}
                                    </span>
                                  </button>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {(ann.attachments?.length || 0) > 0 && onOpenInteractiveModal && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenInteractiveModal(ann)}
                                        title="Abrir conteúdo interativo vinculado"
                                        className="min-h-[28px] px-2 rounded bg-[#101B2D] text-[#F28C28] text-[10px] font-bold cursor-pointer"
                                      >
                                        Abrir
                                      </button>
                                    )}
                                    {isInstructor && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateAnnotation(ann.id, { visible: !ann.visible })
                                        }
                                        className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                                      >
                                        {ann.visible ? (
                                          <Eye className="w-3 h-3 text-emerald-500" />
                                        ) : (
                                          <EyeOff className="w-3 h-3 text-amber-500" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ));
                    })()
                  )}
                </div>
              </div>

              {/* Right Column: Full Object Metadata, 3D TransformControls, Anchoring & Attachments Inspector */}
              <div className="lg:col-span-7">
                {activeAnnotation ? (
                  <AnnotationObjectInspector
                    annotation={activeAnnotation}
                    allAnnotations={project.annotations}
                    detectedComponents={detectedComponents}
                    componentNamesMap={Object.fromEntries(
                      Object.entries(project.components).map(([cid, meta]) => [cid, meta.name])
                    )}
                    linkedContents={linkedContents}
                    availableApps={availableApps}
                    isInstructor={isInstructor}
                    transformMode={transformMode}
                    onChangeTransformMode={(m) => onChangeTransformMode?.(m)}
                    onUpdateAnnotation={updateAnnotation}
                    onDuplicateAnnotation={duplicateAnnotation}
                    onDeleteAnnotation={deleteAnnotation}
                    onFocusAnnotation={(ann) => onFocusAnnotation?.(ann)}
                    onOpenInteractiveModal={(ann) => onOpenInteractiveModal?.(ann)}
                    onNotify={onNotify}
                  />
                ) : (
                  <div className="h-full min-h-[200px] rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Selecione um objeto na árvore ao lado ou clique no modelo 3D para transformar, ancorar ou anexar manuais, diagramas e links URL.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'scenarios' && (
          <div className="space-y-4">
            {isInstructor && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-3">
                <h3 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                  Criar &amp; Salvar Cenários de Treinamento 3D
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <select
                    value={scenarioPreset}
                    onChange={(e) => setScenarioPreset(e.target.value as ScenarioPresetId)}
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  >
                    {(Object.keys(SCENARIO_PRESET_INFO) as ScenarioPresetId[]).map((id) => (
                      <option key={id} value={id}>
                        {SCENARIO_PRESET_INFO[id].label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={scenarioName}
                    onChange={(e) => setScenarioName(e.target.value)}
                    placeholder="Nome personalizado do cenário (opcional)..."
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />

                  <button
                    type="button"
                    onClick={() => handleApplyOrCreatePresetScenario(scenarioPreset)}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Criar &amp; Ativar Cenário 3D
                  </button>
                </div>
              </div>
            )}

            {/* Saved Scenarios List */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateProject({ ...project, activeScenarioId: undefined })
                }
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                  !project.activeScenarioId
                    ? 'bg-[#101B2D] text-[#F28C28] border-[#F28C28]'
                    : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2]'
                }`}
              >
                Estúdio Padrão
              </button>
              {project.scenarios.map((sc) => {
                const isAct = sc.id === project.activeScenarioId;
                return (
                  <div key={sc.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject({ ...project, activeScenarioId: sc.id })
                      }
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                        isAct
                          ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                          : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2]'
                      }`}
                    >
                      {sc.name}
                    </button>
                    {isInstructor && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateProject({
                            ...project,
                            scenarios: project.scenarios.filter((x) => x.id !== sc.id),
                            activeScenarioId:
                              project.activeScenarioId === sc.id
                                ? undefined
                                : project.activeScenarioId,
                          })
                        }
                        title="Excluir cenário"
                        className="min-h-[36px] px-2 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Active Scenario Controls */}
            {activeScenario && isInstructor && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Equipamento X</span>
                      <span className="font-mono text-[#F28C28]">
                        {activeScenario.machinePos[0].toFixed(1)}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      step={0.1}
                      value={activeScenario.machinePos[0]}
                      onChange={(e) =>
                        updateActiveScenario({
                          machinePos: [
                            parseFloat(e.target.value),
                            activeScenario.machinePos[1],
                            activeScenario.machinePos[2],
                          ],
                        })
                      }
                      className="w-full accent-[#F28C28]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Equipamento Z</span>
                      <span className="font-mono text-[#F28C28]">
                        {activeScenario.machinePos[2].toFixed(1)}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      step={0.1}
                      value={activeScenario.machinePos[2]}
                      onChange={(e) =>
                        updateActiveScenario({
                          machinePos: [
                            activeScenario.machinePos[0],
                            activeScenario.machinePos[1],
                            parseFloat(e.target.value),
                          ],
                        })
                      }
                      className="w-full accent-[#F28C28]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Rotação Máquina</span>
                      <span className="font-mono text-sky-400">
                        {Math.round((activeScenario.machineRotY * 180) / Math.PI)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-Math.PI}
                      max={Math.PI}
                      step={0.05}
                      value={activeScenario.machineRotY}
                      onChange={(e) =>
                        updateActiveScenario({ machineRotY: parseFloat(e.target.value) })
                      }
                      className="w-full accent-sky-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between">
                      <span>Iluminação</span>
                      <span className="font-mono text-amber-400">
                        {activeScenario.lightIntensity.toFixed(1)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.4}
                      step={0.1}
                      value={activeScenario.lightIntensity}
                      onChange={(e) =>
                        updateActiveScenario({ lightIntensity: parseFloat(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeScenario.wallEnabled}
                        onChange={(e) => updateActiveScenario({ wallEnabled: e.target.checked })}
                        className="accent-[#F28C28]"
                      />
                      Paredes do Galpão / Mina
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold">
                      <span>Cor do Piso:</span>
                      <input
                        type="color"
                        value={activeScenario.floorColor}
                        onChange={(e) => updateActiveScenario({ floorColor: e.target.value })}
                        className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={newPropKind}
                      onChange={(e) => setNewPropKind(e.target.value as ScenarioPropKind)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                    >
                      {PROP_KINDS.map((pk) => (
                        <option key={pk.id} value={pk.id}>
                          {pk.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const label =
                          PROP_KINDS.find((k) => k.id === newPropKind)?.label || newPropKind;
                        const prop: ScenarioPropItem = {
                          id: `prop-${Date.now()}`,
                          kind: newPropKind,
                          label,
                          position: [
                            ((activeScenario.props.length % 4) - 1.5) * 2.8,
                            0,
                            -3.2,
                          ],
                          rotationY: 0,
                          scale: 1,
                        };
                        updateActiveScenario({ props: [...activeScenario.props, prop] });
                      }}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-[#101B2D] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#F28C28]" />
                      Adicionar Estrutura
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'guided' && (
          <div className="space-y-4">
            {isInstructor && (
              <form
                onSubmit={handleCreateGuidedModule}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
              >
                <input
                  type="text"
                  value={newModuleTitle}
                  onChange={(e) => setNewModuleTitle(e.target.value)}
                  placeholder={`Ex: Inspeção ${equipment.model} Passo a Passo`}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                />
                <input
                  type="text"
                  value={newModuleDesc}
                  onChange={(e) => setNewModuleDesc(e.target.value)}
                  placeholder="Objetivo técnico da sequência..."
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Criar Sequência Guiada
                </button>
              </form>
            )}

            {/* Guided Modules selector */}
            {project.guidedTrainings.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {project.guidedTrainings.map((mod) => (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      setActiveModuleId(mod.id);
                      setActiveStepIdx(0);
                      if (mod.steps[0]?.componentId) {
                        onSelectComponent(mod.steps[0].componentId, false);
                        onFocusComponent(mod.steps[0].componentId);
                      }
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      activeModule?.id === mod.id
                        ? 'bg-[#101B2D] text-[#F28C28] border-[#F28C28]'
                        : 'bg-slate-50 dark:bg-[#1B2738] border-slate-200 dark:border-[#2A394E] text-[#101B2D] dark:text-[#E9EDF2]'
                    }`}
                  >
                    {mod.title} ({mod.steps.length} etapas)
                  </button>
                ))}
              </div>
            )}

            {activeModule && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                      {activeModule.title}
                    </h4>
                    {activeModule.description && (
                      <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                        {activeModule.description}
                      </p>
                    )}
                  </div>
                  {isInstructor && (
                    <button
                      type="button"
                      onClick={() => setShowStepForm((v) => !v)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {showStepForm ? 'Fechar Formulário' : 'Adicionar Etapa'}
                    </button>
                  )}
                </div>

                {showStepForm && isInstructor && (
                  <form
                    onSubmit={handleAddGuidedStep}
                    className="p-3.5 rounded-xl bg-white dark:bg-[#131E2E] border border-[#F28C28]/50 space-y-2.5 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        required
                        value={stepDraft.title}
                        onChange={(e) => setStepDraft((d) => ({ ...d, title: e.target.value }))}
                        placeholder="Etapa X — Ex: Identificar bomba hidráulica principal"
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      />
                      <select
                        value={stepDraft.componentId}
                        onChange={(e) =>
                          setStepDraft((d) => ({ ...d, componentId: e.target.value }))
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      >
                        <option value="">Destacar componente 3D automaticamente...</option>
                        {detectedComponents.map((c) => (
                          <option key={c.componentId} value={c.componentId}>
                            {project.components[c.componentId]?.name || c.name}
                          </option>
                        ))}
                      </select>
                      <textarea
                        rows={2}
                        value={stepDraft.instruction}
                        onChange={(e) =>
                          setStepDraft((d) => ({ ...d, instruction: e.target.value }))
                        }
                        placeholder="Texto explicativo da etapa..."
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      />
                      <textarea
                        rows={2}
                        value={stepDraft.inspectionPoints}
                        onChange={(e) =>
                          setStepDraft((d) => ({ ...d, inspectionPoints: e.target.value }))
                        }
                        placeholder="Pontos de inspeção / possíveis falhas a observar..."
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      />
                      <input
                        type="text"
                        value={stepDraft.narrationText}
                        onChange={(e) =>
                          setStepDraft((d) => ({ ...d, narrationText: e.target.value }))
                        }
                        placeholder="Texto de narração em áudio (opcional)..."
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      />
                      <select
                        value={stepDraft.linkedContentId}
                        onChange={(e) =>
                          setStepDraft((d) => ({ ...d, linkedContentId: e.target.value }))
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      >
                        <option value="">Vincular manual/vídeo da biblioteca (opcional)...</option>
                        {linkedContents.map((lc) => (
                          <option key={lc.id} value={lc.id}>
                            {lc.title}
                          </option>
                        ))}
                      </select>
                      <select
                        value={stepDraft.expectedGesture}
                        onChange={(e) =>
                          setStepDraft((d) => ({
                            ...d,
                            expectedGesture: e.target.value as GestureCommandType,
                          }))
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      >
                        {(Object.keys(GESTURE_LABELS) as GestureCommandType[]).map((g) => (
                          <option key={g} value={g}>
                            Gesto esperado: {GESTURE_LABELS[g]}
                          </option>
                        ))}
                      </select>
                      <select
                        value={stepDraft.requiredObjectId}
                        onChange={(e) =>
                          setStepDraft((d) => ({ ...d, requiredObjectId: e.target.value }))
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                      >
                        <option value="">Objeto interativo 3D vinculado (opcional)...</option>
                        {project.annotations.map((ann) => (
                          <option key={ann.id} value={ann.id}>
                            {ann.name || ann.text}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Salvar Etapa
                      </button>
                    </div>
                  </form>
                )}

                {activeStep ? (
                  <div className="p-4 rounded-xl bg-white dark:bg-[#131E2E] border border-[#F28C28]/60 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono font-bold text-[#F28C28]">
                          ETAPA {activeStepIdx + 1} DE {activeModule.steps.length}
                          {activeStep.componentName ? ` · FOCO 3D: ${activeStep.componentName}` : ''}
                        </span>
                        <h5 className="font-display text-base font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                          {activeStep.title}
                        </h5>
                      </div>

                      {activeStep.narrationText && (
                        <button
                          type="button"
                          onClick={() => speakNarration(activeStep.narrationText!)}
                          className="min-h-[36px] px-3 py-1 rounded-lg bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-[#F28C28]" />
                          Ouvir Narração
                        </button>
                      )}
                    </div>

                    {activeStep.instruction && (
                      <p className="text-xs text-[#101B2D] dark:text-[#E9EDF2] leading-relaxed">
                        {activeStep.instruction}
                      </p>
                    )}

                    {activeStep.expectedGesture && activeStep.expectedGesture !== 'none' && (
                      <div className="p-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-sky-900 dark:text-sky-200 inline-flex items-center gap-1.5">
                          <Hand className="w-4 h-4 text-[#F28C28]" />
                          Ação por Gesto Recomendada: {GESTURE_LABELS[activeStep.expectedGesture]}
                        </span>
                        {lastDetectedGesture &&
                          lastDetectedGesture.gesture === activeStep.expectedGesture && (
                            <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                              Gesto Confirmado!
                            </span>
                          )}
                      </div>
                    )}

                    {activeStep.inspectionPoints && (
                      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
                        <strong>Pontos de Inspeção:</strong> {activeStep.inspectionPoints}
                      </div>
                    )}

                    {activeStep.checkQuestion && activeStep.checkOptions && (
                      <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
                        <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                          Verificação da Etapa: {activeStep.checkQuestion}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {activeStep.checkOptions.map((opt, oIdx) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setSelectedStepChoice(oIdx)}
                              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                                selectedStepChoice === oIdx
                                  ? oIdx === activeStep.correctOptionIndex
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-red-600 text-white border-red-600'
                                  : 'bg-slate-50 dark:bg-[#1B2738] border-slate-300 dark:border-[#2A394E]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Guided Navigation Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={activeStepIdx === 0}
                          onClick={() => {
                            const prevIdx = Math.max(0, activeStepIdx - 1);
                            handleActivateStep(activeModule.steps[prevIdx], prevIdx);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] disabled:opacity-45 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Anterior
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleActivateStep(activeStep, activeStepIdx);
                            if (activeStep.narrationText) speakNarration(activeStep.narrationText);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-[#F28C28]" />
                          Repetir Etapa
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeStepIdx < activeModule.steps.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleMarkStepComplete(activeStep.id, false);
                              const nextIdx = activeStepIdx + 1;
                              handleActivateStep(activeModule.steps[nextIdx], nextIdx);
                            }}
                            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            Próximo
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              handleMarkStepComplete(activeStep.id, true);
                              onNotify?.(
                                `Treinamento "${activeModule.title}" concluído com sucesso!`,
                                'success'
                              );
                            }}
                            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Finalizar Treinamento
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Adicione etapas ao treinamento guiado para destacar automaticamente os componentes no 3D.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'faults' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                  <AlertOctagon className="w-4 h-4 text-red-500" />
                  Simulação de Falhas e Diagnóstico Técnico
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Dados cadastrados exclusivamente pelo instrutor técnico — sem parâmetros inventados.
                </p>
              </div>
              {isInstructor && (
                <button
                  type="button"
                  onClick={() => setShowFaultForm((v) => !v)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showFaultForm ? 'Fechar Cadastro' : 'Cadastrar Falha Simulada'}
                </button>
              )}
            </div>

            {showFaultForm && isInstructor && (
              <form
                onSubmit={handleCreateFaultCase}
                className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-red-400/50 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    value={faultDraft.title}
                    onChange={(e) => setFaultDraft((d) => ({ ...d, title: e.target.value }))}
                    placeholder="Título da falha (Ex: Queda de pressão piloto)..."
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <select
                    required
                    value={faultDraft.componentId}
                    onChange={(e) => setFaultDraft((d) => ({ ...d, componentId: e.target.value }))}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  >
                    <option value="">Componente afetado no 3D...</option>
                    {detectedComponents.map((c) => (
                      <option key={c.componentId} value={c.componentId}>
                        {project.components[c.componentId]?.name || c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={faultDraft.faultCategory}
                    onChange={(e) =>
                      setFaultDraft((d) => ({
                        ...d,
                        faultCategory: e.target.value as FaultCategory,
                      }))
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  >
                    {FAULT_CATEGORIES.map((fc) => (
                      <option key={fc.id} value={fc.id}>
                        {fc.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <textarea
                    rows={2}
                    value={faultDraft.symptom}
                    onChange={(e) => setFaultDraft((d) => ({ ...d, symptom: e.target.value }))}
                    placeholder="Sintoma observado pelo operador/técnico..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <textarea
                    rows={2}
                    value={faultDraft.probableCause}
                    onChange={(e) =>
                      setFaultDraft((d) => ({ ...d, probableCause: e.target.value }))
                    }
                    placeholder="Causa provável..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <textarea
                    rows={2}
                    value={faultDraft.consequence}
                    onChange={(e) => setFaultDraft((d) => ({ ...d, consequence: e.target.value }))}
                    placeholder="Consequência operacional / risco..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <textarea
                    rows={2}
                    value={faultDraft.identificationMethod}
                    onChange={(e) =>
                      setFaultDraft((d) => ({ ...d, identificationMethod: e.target.value }))
                    }
                    placeholder="Método de identificação em campo..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <textarea
                    rows={2}
                    value={faultDraft.diagnosticProcedure}
                    onChange={(e) =>
                      setFaultDraft((d) => ({ ...d, diagnosticProcedure: e.target.value }))
                    }
                    placeholder="Procedimento de diagnóstico passo a passo..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <textarea
                    rows={2}
                    value={faultDraft.correctiveAction}
                    onChange={(e) =>
                      setFaultDraft((d) => ({ ...d, correctiveAction: e.target.value }))
                    }
                    placeholder="Ação corretiva recomendada..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <select
                      value={faultDraft.severity}
                      onChange={(e) =>
                        setFaultDraft((d) => ({
                          ...d,
                          severity: e.target.value as 'low' | 'medium' | 'high' | 'critical',
                        }))
                      }
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                    >
                      <option value="low">Severidade: Baixa</option>
                      <option value="medium">Severidade: Média</option>
                      <option value="high">Severidade: Alta</option>
                      <option value="critical">Severidade: Crítica</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={faultDraft.showVisualIndicator}
                        onChange={(e) =>
                          setFaultDraft((d) => ({ ...d, showVisualIndicator: e.target.checked }))
                        }
                        className="accent-red-500"
                      />
                      Exibir alerta visual no modelo 3D
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-red-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Salvar Falha Simulada
                  </button>
                </div>
              </form>
            )}

            {project.faultSimulations.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#2A394E] text-center">
                Nenhuma falha simulada cadastrada para este equipamento ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-4 space-y-1.5">
                  {project.faultSimulations.map((flt) => (
                    <div
                      key={flt.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                        activeFault?.id === flt.id
                          ? 'border-red-500 bg-red-500/10'
                          : 'border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFaultId(flt.id);
                          onFocusComponent(flt.componentId);
                        }}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                          {flt.title}
                        </p>
                        <p className="text-[11px] font-mono text-red-500 truncate">
                          {flt.componentName} · {flt.severity.toUpperCase()}
                        </p>
                      </button>
                      {isInstructor && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject({
                              ...project,
                              faultSimulations: project.faultSimulations.filter(
                                (x) => x.id !== flt.id
                              ),
                            })
                          }
                          className="min-h-[30px] min-w-[30px] flex items-center justify-center text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {activeFault && (
                  <div className="lg:col-span-8 p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-red-500 font-bold">
                          {FAULT_CATEGORIES.find((c) => c.id === activeFault.faultCategory)?.label}
                        </span>
                        <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                          {activeFault.title} — {activeFault.componentName}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectComponent(activeFault.componentId, true);
                          onFocusComponent(activeFault.componentId);
                        }}
                        className="min-h-[34px] px-3 py-1 rounded-lg bg-[#101B2D] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Focar Peça no 3D
                      </button>
                    </div>

                    {!isInstructor && (
                      <div className="p-3 rounded-lg bg-white dark:bg-[#131E2E] border border-amber-400/50 space-y-2">
                        <p className="font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                          Atividade do Aluno: Identifique no 3D o componente com falha e valide seu diagnóstico
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={studentFaultGuessCompId}
                            onChange={(e) => setStudentFaultGuessCompId(e.target.value)}
                            className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]"
                          >
                            <option value="">Selecione o componente diagnosticado...</option>
                            {detectedComponents.map((c) => (
                              <option key={c.componentId} value={c.componentId}>
                                {project.components[c.componentId]?.name || c.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              if (!studentFaultGuessCompId) return;
                              if (studentFaultGuessCompId === activeFault.componentId) {
                                const solved = Array.from(
                                  new Set([...progress.solvedFaultIds, activeFault.id])
                                );
                                onUpdateProject({
                                  ...project,
                                  studentProgress: {
                                    ...progress,
                                    solvedFaultIds: solved,
                                    lastActivityAt: new Date().toISOString(),
                                  },
                                });
                                onNotify?.('Diagnóstico correto! Falha identificada no 3D.', 'success');
                              } else {
                                onNotify?.(
                                  'Componente incorreto. Inspecione os sintomas e o modelo 3D novamente.',
                                  'error'
                                );
                              }
                            }}
                            className="min-h-[36px] px-3.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                          >
                            Validar Diagnóstico
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {[
                        { label: 'Sintoma', value: activeFault.symptom },
                        { label: 'Causa Provável', value: activeFault.probableCause },
                        { label: 'Consequência', value: activeFault.consequence },
                        { label: 'Método de Identificação', value: activeFault.identificationMethod },
                        { label: 'Procedimento de Diagnóstico', value: activeFault.diagnosticProcedure },
                        { label: 'Ação Corretiva', value: activeFault.correctiveAction },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className="p-2.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E]"
                        >
                          <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-[#9FB0C7] block">
                            {item.label}
                          </span>
                          <p className="mt-1 text-[#101B2D] dark:text-[#E9EDF2] whitespace-pre-wrap">
                            {item.value || 'Não informado'}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'assessments' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Assessments & Progress */}
            <div className="lg:col-span-7 space-y-4">
              <div className="p-3.5 rounded-xl bg-[#101B2D] text-white grid grid-cols-3 gap-3 text-center">
                <div>
                  <span className="text-[10px] font-mono text-slate-300 block">ETAPAS CONCLUÍDAS</span>
                  <span className="font-mono text-lg font-bold text-[#F28C28]">
                    {progress.completedStepIds.length}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-mono text-slate-300 block">FALHAS DIAGNOSTICADAS</span>
                  <span className="font-mono text-lg font-bold text-emerald-400">
                    {progress.solvedFaultIds.length} / {project.faultSimulations.length}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-mono text-slate-300 block">ACERTOS AVALIAÇÃO</span>
                  <span className="font-mono text-lg font-bold text-sky-400">
                    {progress.correctAnswersCount} / {project.assessments.length}
                  </span>
                </div>
              </div>

              {isInstructor && (
                <form
                  onSubmit={handleAddQuestion}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-2.5 text-xs"
                >
                  <h4 className="font-display font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                    Adicionar Pergunta de Avaliação
                  </h4>
                  <input
                    type="text"
                    required
                    value={newQuestion.question}
                    onChange={(e) => setNewQuestion((q) => ({ ...q, question: e.target.value }))}
                    placeholder="Pergunta técnica..."
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={newQuestion.opt0}
                      onChange={(e) => setNewQuestion((q) => ({ ...q, opt0: e.target.value }))}
                      placeholder="Alternativa A *"
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                    />
                    <input
                      type="text"
                      required
                      value={newQuestion.opt1}
                      onChange={(e) => setNewQuestion((q) => ({ ...q, opt1: e.target.value }))}
                      placeholder="Alternativa B *"
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                    />
                    <input
                      type="text"
                      value={newQuestion.opt2}
                      onChange={(e) => setNewQuestion((q) => ({ ...q, opt2: e.target.value }))}
                      placeholder="Alternativa C"
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                    />
                    <select
                      value={newQuestion.correctIndex}
                      onChange={(e) =>
                        setNewQuestion((q) => ({ ...q, correctIndex: parseInt(e.target.value, 10) }))
                      }
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E]"
                    >
                      <option value={0}>Resposta Correta: A</option>
                      <option value={1}>Resposta Correta: B</option>
                      <option value={2}>Resposta Correta: C</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="min-h-[36px] px-4 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold cursor-pointer"
                  >
                    + Adicionar Questão
                  </button>
                </form>
              )}

              <div className="space-y-2.5">
                {project.assessments.map((q, idx) => {
                  const chosen = quizAnswers[q.id];
                  return (
                    <div
                      key={q.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                          {idx + 1}. {q.question}
                        </p>
                        {isInstructor && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateProject({
                                ...project,
                                assessments: project.assessments.filter((x) => x.id !== q.id),
                              })
                            }
                            className="text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {q.options.map((opt, oIdx) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => handleAnswerAssessment(q, oIdx)}
                            className={`min-h-[34px] px-3 py-1 rounded-lg font-semibold border cursor-pointer ${
                              chosen === oIdx
                                ? oIdx === q.correctIndex
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-red-600 text-white border-red-600'
                                : 'bg-white dark:bg-[#131E2E] border-slate-300 dark:border-[#2A394E]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Save, Export, Share, QR & Backup */}
            <div className="lg:col-span-5 p-4 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] space-y-3 text-xs">
              <h4 className="font-display text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#F28C28]" />
                Salvar, Exportar, Backup e Compartilhar Projeto 3D
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onExportPdfReport}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-[#101B2D] text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#F28C28]" />
                  Relatório Técnico PDF
                </button>

                <button
                  type="button"
                  onClick={onExportGlb}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-[#202A36] text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-sky-400" />
                  Exportar Modelo .GLB
                </button>

                <button
                  type="button"
                  onClick={onExportJsonBackup}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileJson className="w-4 h-4" />
                  Fazer Backup JSON
                </button>

                <label className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                  <Upload className="w-4 h-4 text-emerald-500" />
                  Restaurar Backup JSON
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) onImportJsonBackup(f);
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    const url = buildEquipmentShareUrl(equipment.id);
                    navigator.clipboard?.writeText(url).catch(() => undefined);
                    onNotify?.('Link do treinamento 3D copiado!', 'success');
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-[#F28C28]" />
                  Copiar Link
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const url = buildEquipmentShareUrl(equipment.id);
                    const qr = await generateQrCodeDataUrl(url);
                    setShareQrDataUrl(qr);
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <QrCode className="w-4 h-4 text-[#F28C28]" />
                  QR Code do Treinamento
                </button>
              </div>

              {shareQrDataUrl && (
                <div className="p-3 rounded-xl bg-white text-[#101B2D] flex flex-col items-center gap-2 border border-slate-200">
                  <img src={shareQrDataUrl} alt="QR Code do Treinamento 3D" className="w-40 h-40" />
                  <span className="text-[11px] font-mono text-center">
                    Escaneie para abrir o treinamento 3D de {equipment.manufacturer} {equipment.model}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'interaction' && (
          <InteractionSettingsPanel
            settings={project.interactionSettings || DEFAULT_INTERACTION_SETTINGS}
            onChange={(nextSettings) =>
              onUpdateProject(
                {
                  ...project,
                  interactionSettings: nextSettings,
                  updatedAt: new Date().toISOString(),
                },
                'Configurações de interação por gestos e RA atualizadas'
              )
            }
            onNotify={onNotify}
          />
        )}
      </div>
    </div>
  );
};
