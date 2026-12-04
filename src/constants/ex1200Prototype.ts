import {
  Annotation3DItem,
  Component3DMetadata,
  Equipment3DTrainingProject,
  EquipmentModel,
  GuidedTrainingModule,
  TrainingContent,
} from '../types/mining';
import { DEFAULT_INTERACTION_SETTINGS } from '../services/handTrackingService';

const NOW_ISO = '2026-01-20T12:00:00.000Z';

export function buildHitachiEx1200PrototypeProject(
  linkedContents: TrainingContent[] = []
): Equipment3DTrainingProject {
  const hydraulicManual = linkedContents.find(
    (c) =>
      c.categoryId === 'cat-hidraulica' ||
      c.title.toLowerCase().includes('hidr') ||
      c.title.toLowerCase().includes('manual')
  );
  const trainingVideo = linkedContents.find((c) => Boolean(c.videoUrl));

  const mainPumpAttachments = [
    {
      id: 'att-ex1200-hyd-diag',
      title: 'Diagrama Hidráulico Principal — EX1200-7',
      kind: 'hydraulic_diagram' as const,
      url: hydraulicManual?.url || 'https://drive.google.com',
      linkedContentId: hydraulicManual?.id,
      description:
        'Esquema completo do circuito das bombas axiais principais, linhas piloto e blocos de controle.',
      addedAt: NOW_ISO,
    },
    {
      id: 'att-ex1200-pump-video',
      title: 'Assistir Vídeo: Funcionamento e Regeneração de Fluxo',
      kind: 'video_operation' as const,
      url: trainingVideo?.videoUrl || hydraulicManual?.videoUrl || 'https://www.youtube.com',
      linkedContentId: trainingVideo?.id,
      description: 'Demonstração operacional da bomba de pistões axiais em carga de mineração.',
      addedAt: NOW_ISO,
    },
    {
      id: 'att-ex1200-manual-pdf',
      title: 'Manual Técnico de Bombas e Pressões',
      kind: 'pdf' as const,
      url: hydraulicManual?.url || 'https://drive.google.com',
      linkedContentId: hydraulicManual?.id,
      description: 'Especificações de pressão máxima (31,9 MPa), vazão e tabela de diagnósticos.',
      addedAt: NOW_ISO,
    },
    {
      id: 'att-ex1200-insp-proc',
      title: 'Procedimento de Inspeção de Campo',
      kind: 'inspection' as const,
      description:
        '1. Realizar bloqueio LOTO e aliviar pressão residual no acumulador.\n2. Inspecionar mangueiras de alta pressão SAE 100R13 quanto a abrasão e suor de óleo.\n3. Verificar dreno de carcaça e torque dos flanges.\n4. Checar temperatura da carcaça com termômetro infravermelho (máx. 85 °C).',
      addedAt: NOW_ISO,
    },
  ];

  const components: Record<string, Component3DMetadata> = {
    'exc-turret': {
      componentId: 'exc-turret',
      name: 'Bomba Hidráulica Principal e Casa de Bombas',
      technicalCode: 'EX1200-HYD-PMP-01',
      functionDesc:
        'Conjunto de bombas axiais duplas de deslocamento variável que alimentam os implementos de escavação e o motor de giro.',
      locationDesc: 'Compartimento traseiro direito da superestrutura giratória (Casa de Bombas).',
      operationDesc:
        'Controlada eletronicamente via válvulas proporcionais EPC e sinal de pressão Load-Sensing até 31,9 MPa.',
      characteristics:
        'Pressão de alívio principal: 31,9 MPa · Pressão piloto: 3,9 MPa · Dupla bomba de pistões axiais.',
      possibleFailures:
        'Cavitação por filtro de sucção obstruído, queda de pressão piloto, vazamento no selo do eixo ou superaquecimento.',
      inspectionProcedures:
        'Verificar nível/contaminação do óleo hidráulico, checar tomadas de pressão P1/P2 e inspecionar mangueiras de descarga.',
      complementaryInfo:
        'Protótipo interativo Hitachi EX1200-7 — clique nas caixas espaciais ou use gestos de mão para abrir diagramas e procedimentos.',
      opacity: 1,
      hidden: false,
      xray: false,
      offset: [0, 0, 0],
      attachments: mainPumpAttachments,
      updatedAt: NOW_ISO,
    },
    'exc-cylinders': {
      componentId: 'exc-cylinders',
      name: 'Cilindros Hidráulicos da Lança',
      technicalCode: 'EX1200-CYL-BM-02',
      functionDesc: 'Atuadores lineares de dupla ação responsáveis pela elevação e sustentação da lança principal.',
      locationDesc: 'Parte frontal da plataforma giratória, interligando torre e lança.',
      operationDesc: 'Operam em paralelo com válvulas de retenção de carga e amortecimento de fim de curso.',
      characteristics: 'Hastes cromadas de alta resistência e vedações de poliuretano para 320 bar.',
      possibleFailures: 'Risco na haste cromada, passagem interna pelo êmbolo ou vazamento nos raspadores.',
      inspectionProcedures: 'Medir deriva da lança em 5 minutos e checar vedações das conexões flangeadas.',
      complementaryInfo: 'Alivie toda pressão hidráulica antes de desconectar linhas de força.',
      opacity: 1,
      hidden: false,
      xray: false,
      offset: [0, 0, 0],
      attachments: [
        {
          id: 'att-ex1200-cyl-insp',
          title: 'Checklist de Inspeção de Cilindros e Hastes',
          kind: 'checklist',
          description:
            'Verificar riscos axiais nas hastes, integridade dos pinos e graxeiras, e ausência de gotejamento no cabeçote.',
          addedAt: NOW_ISO,
        },
      ],
      updatedAt: NOW_ISO,
    },
  };

  const annotations: Annotation3DItem[] = [
    {
      id: 'ex1200-box-bomba',
      type: 'interactive_box',
      name: 'Caixa Interativa 01 — Bomba Hidráulica',
      code: 'OBJ-EX1200-BOX-01',
      category: 'Sistema Hidráulico',
      description: 'Caixa espacial clicável vinculada à Casa de Bombas da Hitachi EX1200-7.',
      text: 'BOMBA HIDRÁULICA PRINCIPAL',
      componentId: 'exc-turret',
      componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
      position: [-0.25, 2.35, 0.95],
      localOffset: [0, 1.2, 0.95],
      rotation: [0, 0, 0],
      scaleVec: [1, 1, 1],
      anchorMode: 'component_surface',
      color: '#F28C28',
      size: 1.05,
      thickness: 1,
      opacity: 0.95,
      iconKey: 'droplets',
      locked: false,
      highlightAnimation: true,
      visible: true,
      technicalInfo:
        'Bomba dupla de pistões axiais com controle eletrônico de potência (31,9 MPa). Use o gesto de pinça ou clique para abrir diagrama hidráulico, vídeo e procedimento.',
      attachments: mainPumpAttachments,
      createdBy: 'Protótipo EX1200-7',
      updatedAt: NOW_ISO,
    },
    {
      id: 'ex1200-arrow-fluxo',
      type: 'arrow',
      name: 'Seta 01 — Fluxo Alta Pressão',
      code: 'OBJ-EX1200-ARR-01',
      category: 'Sistema Hidráulico',
      description: 'Indica sentido do fluxo hidráulico da casa de bombas para os cilindros da lança.',
      text: 'Fluxo 31,9 MPa',
      componentId: 'exc-turret',
      componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
      position: [0.55, 1.85, 0.25],
      localOffset: [0.8, 0.7, 0.25],
      rotation: [0, 0, -0.35],
      scaleVec: [1, 1, 1],
      anchorMode: 'component_surface',
      color: '#38BDF8',
      size: 1.0,
      thickness: 1.1,
      opacity: 1,
      iconKey: 'arrow',
      locked: false,
      highlightAnimation: false,
      visible: true,
      technicalInfo: 'Linha principal de descarga da bomba P1/P2 alimentando o bloco de controle central.',
      attachments: [mainPumpAttachments[0]],
      createdBy: 'Protótipo EX1200-7',
      updatedAt: NOW_ISO,
    },
    {
      id: 'ex1200-marker-piloto',
      type: 'numbered_marker',
      labelNumber: 1,
      name: 'Marcador 01 — Tomada de Pressão Piloto',
      code: 'OBJ-EX1200-MK-01',
      category: 'Diagnóstico',
      description: 'Ponto de acoplamento de manômetro para aferição de pressão piloto (3,9 MPa).',
      text: 'Tomada Piloto 3,9 MPa',
      componentId: 'exc-turret',
      componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
      position: [-0.85, 1.88, -0.95],
      localOffset: [-0.6, 0.73, -0.95],
      rotation: [0, 0, 0],
      scaleVec: [1, 1, 1],
      anchorMode: 'component_surface',
      color: '#10B981',
      size: 1.0,
      thickness: 1,
      opacity: 1,
      iconKey: 'gauge',
      locked: false,
      highlightAnimation: true,
      visible: true,
      technicalInfo: 'Valor nominal em marcha lenta e alta rotação: 3,9 MPa ± 0,2 MPa.',
      attachments: [mainPumpAttachments[2]],
      createdBy: 'Protótipo EX1200-7',
      updatedAt: NOW_ISO,
    },
    {
      id: 'ex1200-insp-cilindro',
      type: 'inspection_point',
      name: 'Ponto de Inspeção — Cilindros da Lança',
      code: 'OBJ-EX1200-INSP-01',
      category: 'Inspeção Preventiva',
      description: 'Inspeção visual de vedações, raspadores e mangueiras dos cilindros duplos.',
      text: 'Inspeção Vedações & Mangueiras',
      componentId: 'exc-cylinders',
      componentName: 'Cilindros Hidráulicos da Lança',
      position: [1.55, 1.95, 0.65],
      localOffset: [0.3, 0.7, 0.65],
      rotation: [0, 0, 0],
      scaleVec: [1, 1, 1],
      anchorMode: 'component_surface',
      color: '#F59E0B',
      size: 1.0,
      thickness: 1,
      opacity: 1,
      iconKey: 'wrench',
      locked: false,
      highlightAnimation: true,
      visible: true,
      technicalInfo: 'Checar ausência de riscos na haste cromada e aperto dos suportes de mangueira.',
      attachments: [mainPumpAttachments[3]],
      createdBy: 'Protótipo EX1200-7',
      updatedAt: NOW_ISO,
    },
    {
      id: 'ex1200-safety-loto',
      type: 'safety_warning',
      name: 'Alerta de Segurança LOTO',
      code: 'OBJ-EX1200-SAF-01',
      category: 'Segurança',
      description: 'Alerta obrigatório antes de qualquer intervenção em circuito hidráulico pressurizado.',
      text: 'PERIGO: ALÍVIO DE PRESSÃO LOTO (319 BAR)',
      componentId: 'exc-turret',
      componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
      position: [-1.45, 2.25, 0.3],
      localOffset: [-1.2, 1.1, 0.3],
      rotation: [0, 0, 0],
      scaleVec: [1, 1, 1],
      anchorMode: 'component_surface',
      color: '#EF4444',
      size: 1.0,
      thickness: 1,
      opacity: 1,
      iconKey: 'alert',
      locked: false,
      highlightAnimation: true,
      visible: true,
      technicalInfo:
        'Apoie os implementos no solo, desligue o motor, alivie a pressão do reservatório e acione os joysticks antes de abrir conexões.',
      attachments: [mainPumpAttachments[3]],
      createdBy: 'Protótipo EX1200-7',
      updatedAt: NOW_ISO,
    },
  ];

  const guidedTrainings: GuidedTrainingModule[] = [
    {
      id: 'gt-ex1200-hidraulico',
      title: 'Inspeção do Sistema Hidráulico – EX1200-7',
      description:
        'Treinamento guiado interativo por gestos, câmera RA e inspeção 3D para localização, diagnóstico e procedimentos da Bomba Hidráulica Principal.',
      createdBy: 'Instrutor Técnico Lion',
      updatedAt: NOW_ISO,
      steps: [
        {
          id: 'step-ex1200-1',
          order: 1,
          title: 'Etapa 1 — Localizar a Bomba Hidráulica',
          componentId: 'exc-turret',
          componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
          instruction:
            'Aponte com o dedo indicador (ou toque/clique no 3D) para localizar a plataforma giratória / casa de bombas na parte traseira direita da Hitachi EX1200-7.',
          inspectionPoints: 'Observe a caixa interativa laranja posicionada sobre a casa de bombas e a seta azul de fluxo hidráulico.',
          expectedGesture: 'point',
          requiredObjectId: 'ex1200-box-bomba',
          narrationText:
            'Etapa 1: Localize a bomba hidráulica principal apontando para a casa de bombas na superestrutura.',
        },
        {
          id: 'step-ex1200-2',
          order: 2,
          title: 'Etapa 2 — Selecionar o Componente',
          componentId: 'exc-turret',
          componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
          instruction:
            'Faça o gesto de pinça (unir polegar e indicador) sobre a Bomba Hidráulica Principal ou clique na peça no modelo 3D para selecioná-la.',
          inspectionPoints: 'Confirme o destaque em laranja no conjunto e o código técnico EX1200-HYD-PMP-01.',
          expectedGesture: 'pinch_select',
          requiredObjectId: 'ex1200-box-bomba',
          narrationText: 'Etapa 2: Realize o gesto de pinça para selecionar o conjunto da bomba hidráulica.',
        },
        {
          id: 'step-ex1200-3',
          order: 3,
          title: 'Etapa 3 — Acessar Diagrama Hidráulico',
          componentId: 'exc-turret',
          componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
          instruction:
            'Abra a caixa interativa "BOMBA HIDRÁULICA PRINCIPAL" fazendo pinça sobre ela (ou clicando diretamente) para visualizar o Diagrama Hidráulico e o Vídeo.',
          inspectionPoints: 'Verifique a pressão nominal de 31,9 MPa e as linhas de alimentação P1 e P2.',
          expectedGesture: 'open_content',
          requiredObjectId: 'ex1200-box-bomba',
          narrationText: 'Etapa 3: Abra a caixa interativa da bomba principal e acesse o diagrama hidráulico.',
        },
        {
          id: 'step-ex1200-4',
          order: 4,
          title: 'Etapa 4 — Identificar Pontos de Inspeção',
          componentId: 'exc-cylinders',
          componentName: 'Cilindros Hidráulicos da Lança',
          instruction:
            'Navegue pelo modelo 3D utilizando gestos de duas mãos (zoom/rotação) ou arrasto para inspecionar o Marcador #1 (Tomada Piloto) e o Ponto de Inspeção dos Cilindros.',
          inspectionPoints: 'Conferir deriva da lança, estado das hastes cromadas e mangueiras SAE 100R13.',
          expectedGesture: 'two_hand_zoom',
          requiredObjectId: 'ex1200-insp-cilindro',
          narrationText: 'Etapa 4: Movimente o modelo 3D para identificar os pontos de inspeção dos cilindros e tomada piloto.',
        },
        {
          id: 'step-ex1200-5',
          order: 5,
          title: 'Etapa 5 — Acessar Procedimento Técnico e Segurança LOTO',
          componentId: 'exc-turret',
          componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
          instruction:
            'Selecione o alerta de segurança LOTO ou o ponto de inspeção para revisar o procedimento obrigatório de alívio de pressão antes da manutenção.',
          inspectionPoints: 'Implementos apoiados no solo, motor desligado, bloqueio e etiquetagem aplicados.',
          expectedGesture: 'pinch_select',
          requiredObjectId: 'ex1200-safety-loto',
          narrationText: 'Etapa 5: Selecione o alerta LOTO e revise os passos obrigatórios de alívio de pressão.',
        },
        {
          id: 'step-ex1200-6',
          order: 6,
          title: 'Etapa 6 — Concluir Atividade Prática',
          componentId: 'exc-turret',
          componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
          instruction:
            'Feche a janela aberta (palma aberta ou botão Fechar) e finalize o treinamento confirmando o diagnóstico abaixo.',
          inspectionPoints: 'Todos os pontos de inspeção hidráulica e segurança verificados com sucesso.',
          expectedGesture: 'any',
          checkQuestion: 'Qual procedimento é obrigatório antes de abrir qualquer conexão de alta pressão na EX1200-7?',
          checkOptions: [
            'Apenas reduzir a rotação do motor para marcha lenta',
            'Apoiar implementos no solo, bloquear (LOTO) e aliviar a pressão residual',
            'Desconectar o chicote alternador com a lança elevada',
          ],
          correctOptionIndex: 1,
          narrationText: 'Etapa 6: Responda à verificação final e conclua o treinamento da Hitachi EX1200-7.',
        },
      ],
    },
  ];

  return {
    components,
    annotations,
    scenarios: [],
    guidedTrainings,
    faultSimulations: [
      {
        id: 'flt-ex1200-piloto',
        title: 'Queda de Pressão Piloto na Casa de Bombas',
        componentId: 'exc-turret',
        componentName: 'Bomba Hidráulica Principal e Casa de Bombas',
        faultCategory: 'hydraulic_leak',
        severity: 'high',
        symptom: 'Comandos hidráulicos lentos ou sem resposta nos joysticks da cabine.',
        probableCause: 'Filtro piloto obstruído, vazamento no acumulador ou válvula reguladora piloto travada.',
        consequence: 'Perda de modulação proporcional e possível superaquecimento localizado.',
        identificationMethod: 'Acoplar manômetro calibrado no Marcador #1 (Tomada Piloto) e comparar com 3,9 MPa.',
        diagnosticProcedure: '1. Medir pressão em marcha lenta e alta rotação.\n2. Inspecionar filtro piloto.\n3. Verificar solenoide de corte piloto.',
        correctiveAction: 'Substituir elemento filtrante piloto, limpar válvula reguladora e testar novamente 3,9 MPa.',
        showVisualIndicator: true,
        createdBy: 'Protótipo EX1200-7',
        createdAt: NOW_ISO,
      },
    ],
    assessments: [
      {
        id: 'q-ex1200-1',
        question: 'Qual a pressão hidráulica máxima nominal de trabalho da Hitachi EX1200-7?',
        componentId: 'exc-turret',
        componentName: 'Bomba Hidráulica Principal',
        options: ['15,0 MPa', '31,9 MPa', '52,0 MPa'],
        correctIndex: 1,
        explanation: 'O sistema principal da EX1200-7 opera até 31,9 MPa (319 bar).',
      },
    ],
    studentProgress: {
      completedStepIds: [],
      completedTrainingIds: [],
      solvedFaultIds: [],
      answeredQuestionIds: [],
      correctAnswersCount: 0,
      lastActivityAt: NOW_ISO,
    },
    interactionSettings: { ...DEFAULT_INTERACTION_SETTINGS },
    updatedAt: NOW_ISO,
  };
}

export function ensureHitachiEx1200PrototypeProject(
  equipment: EquipmentModel,
  linkedContents: TrainingContent[] = []
): Equipment3DTrainingProject | null {
  const isEx1200 =
    equipment.id === 'eq-hitachi-ex1200-7' ||
    equipment.model.toUpperCase().includes('EX1200');
  if (!isEx1200) return equipment.trainingProject || null;

  const existing = equipment.trainingProject;
  if (
    existing &&
    (existing.annotations.length > 0 ||
      existing.guidedTrainings.length > 0 ||
      Object.keys(existing.components).length > 0)
  ) {
    return existing;
  }

  return buildHitachiEx1200PrototypeProject(linkedContents);
}
