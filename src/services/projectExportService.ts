import { jsPDF } from 'jspdf';
import {
  Equipment3DTrainingProject,
  EquipmentModel,
  TrainingContent,
} from '../types/mining';
import { generateQrCodeDataUrl } from './qrService';
import { DEFAULT_INTERACTION_SETTINGS } from './handTrackingService';
import { stripDangerousJsonKeys } from '../utils/security';

export interface ProjectBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  exportedBy: string;
  equipment: EquipmentModel;
  linkedContentIds: string[];
  trainingProject: Equipment3DTrainingProject;
}

export function createEmptyTrainingProject(): Equipment3DTrainingProject {
  return {
    components: {},
    annotations: [],
    scenarios: [],
    guidedTrainings: [],
    faultSimulations: [],
    assessments: [],
    studentProgress: {
      completedStepIds: [],
      completedTrainingIds: [],
      solvedFaultIds: [],
      answeredQuestionIds: [],
      correctAnswersCount: 0,
      lastActivityAt: new Date().toISOString(),
    },
    interactionSettings: { ...DEFAULT_INTERACTION_SETTINGS },
    updatedAt: new Date().toISOString(),
  };
}

export function exportTrainingProjectBackupJson(
  equipment: EquipmentModel,
  project: Equipment3DTrainingProject,
  linkedContentIds: string[],
  exportedBy: string
): string {
  const sanitizedEquipment: EquipmentModel = {
    ...equipment,
    // Strip multi-megabyte inline dataUrls only when server URL exists to keep JSON clean
    model3DAssets: (equipment.model3DAssets || []).map((asset) =>
      asset.fileServerUrl
        ? { ...asset, fileDataUrl: undefined }
        : asset
    ),
    trainingProject: project,
  };

  const payload: ProjectBackupPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    exportedBy,
    equipment: sanitizedEquipment,
    linkedContentIds,
    trainingProject: project,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeModel = equipment.model.replace(/[^a-z0-9_-]/gi, '_');
  const fileName = `lion-3d-projeto-${safeModel}-${new Date().toISOString().slice(0, 10)}.json`;
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return fileName;
}

export function parseProjectBackupJson(rawText: string): ProjectBackupPayload {
  const parsedRaw = JSON.parse(rawText) as Partial<ProjectBackupPayload>;
  const parsed = stripDangerousJsonKeys(parsedRaw);
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.trainingProject ||
    !parsed.equipment ||
    typeof parsed.equipment.id !== 'string' ||
    typeof parsed.equipment.model !== 'string'
  ) {
    throw new Error('Arquivo de backup inválido. Selecione um JSON exportado pelo estúdio 3D Lion Mining.');
  }
  const base = createEmptyTrainingProject();
  return {
    schemaVersion: 1,
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    exportedBy: parsed.exportedBy || 'Importado',
    equipment: parsed.equipment,
    linkedContentIds: Array.isArray(parsed.linkedContentIds)
      ? parsed.linkedContentIds.filter((id): id is string => typeof id === 'string')
      : [],
    trainingProject: {
      ...base,
      ...parsed.trainingProject,
      interactionSettings: {
        ...DEFAULT_INTERACTION_SETTINGS,
        ...(parsed.trainingProject.interactionSettings || {}),
      },
    },
  };
}

export function buildEquipmentShareUrl(equipmentId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const url = new URL('/', origin || 'https://lion-mining.local');
  url.searchParams.set('appScope', 'equipment');
  url.searchParams.set('equipmentId', equipmentId);
  return url.toString();
}

export async function generateTrainingProjectPdfReport(params: {
  equipment: EquipmentModel;
  project: Equipment3DTrainingProject;
  linkedContents: TrainingContent[];
  exportedBy: string;
  snapshotDataUrl?: string | null;
}): Promise<{ filename: string; pageCount: number }> {
  const { equipment, project, linkedContents, exportedBy, snapshotDataUrl } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentW = pageW - margin * 2;
  const nowStr = new Date().toLocaleString('pt-BR');

  const shareUrl = buildEquipmentShareUrl(equipment.id);
  const qrImg = await generateQrCodeDataUrl(shareUrl);

  // Header Cover
  doc.setFillColor(16, 27, 45);
  doc.rect(0, 0, pageW, 38, 'F');
  doc.setFillColor(242, 140, 40);
  doc.rect(0, 38, pageW, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('RELATÓRIO TÉCNICO 3D — MINING 3D TRAINING', margin, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(242, 140, 40);
  doc.text(`${equipment.manufacturer} ${equipment.model} · ${equipment.category}`, margin, 25);
  doc.setTextColor(200, 212, 226);
  doc.setFontSize(8.5);
  doc.text(`Emitido por: ${exportedBy} · ${nowStr}`, margin, 32);

  let y = 48;

  if (snapshotDataUrl) {
    try {
      doc.addImage(snapshotDataUrl, 'PNG', margin, y, 110, 62, undefined, 'FAST');
      doc.setDrawColor(210, 218, 228);
      doc.rect(margin, y, 110, 62);
    } catch {
      // Skip snapshot if image failed
    }
  }

  // QR Box right side
  const qrX = margin + 116;
  doc.setFillColor(245, 247, 250);
  doc.setDrawColor(215, 222, 230);
  doc.roundedRect(qrX, y, contentW - 116, 62, 2, 2, 'FD');
  if (qrImg) {
    doc.addImage(qrImg, 'PNG', qrX + 10, y + 4, 42, 42, undefined, 'FAST');
  }
  doc.setTextColor(16, 27, 45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('ACESSO RÁPIDO QR CODE', qrX + 12, y + 51);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(90, 105, 125);
  doc.text('Escaneie para abrir modelo 3D', qrX + 12, y + 56);

  y += 70;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 18) {
      doc.addPage();
      y = 20;
    }
  };

  const addSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(32, 42, 54);
    doc.roundedRect(margin, y, contentW, 8, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(title, margin + 3, y + 5.5);
    y += 12;
  };

  // Summary metrics
  const compList = Object.values(project.components);
  addSectionTitle('1. RESUMO DO PROJETO DE TREINAMENTO 3D');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(35, 48, 65);
  doc.text(
    `Componentes mapeados: ${compList.length}  |  Marcações 3D: ${project.annotations.length}  |  Cenários salvos: ${project.scenarios.length}`,
    margin,
    y
  );
  y += 5.5;
  doc.text(
    `Treinamentos guiados: ${project.guidedTrainings.length}  |  Simulações de falha: ${project.faultSimulations.length}  |  Avaliações: ${project.assessments.length}  |  Manuais/Links: ${linkedContents.length}`,
    margin,
    y
  );
  y += 10;

  // Components
  if (compList.length > 0) {
    addSectionTitle(`2. FICHA DE INSPEÇÃO DOS COMPONENTES (${compList.length})`);
    for (const comp of compList) {
      ensureSpace(28);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(16, 27, 45);
      doc.text(`${comp.name}${comp.technicalCode ? ` [${comp.technicalCode}]` : ''}`, margin, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(60, 72, 88);
      const lines = [
        comp.functionDesc ? `Função: ${comp.functionDesc}` : '',
        comp.locationDesc ? `Localização: ${comp.locationDesc}` : '',
        comp.inspectionProcedures ? `Inspeção: ${comp.inspectionProcedures}` : '',
        comp.possibleFailures ? `Falhas possíveis: ${comp.possibleFailures}` : '',
        comp.attachments.length > 0
          ? `Anexos vinculados (${comp.attachments.length}): ${comp.attachments.map((a) => a.title).join(', ')}`
          : '',
      ].filter(Boolean);
      for (const l of lines) {
        const wrapped = doc.splitTextToSize(l, contentW - 4);
        ensureSpace(wrapped.length * 4.2 + 2);
        doc.text(wrapped, margin + 2, y);
        y += wrapped.length * 4.2;
      }
      y += 4;
    }
  }

  // Annotations
  if (project.annotations.length > 0) {
    addSectionTitle(`3. MARCAÇÕES, SETAS E INDICAÇÕES 3D (${project.annotations.length})`);
    for (const ann of project.annotations) {
      ensureSpace(10);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(16, 27, 45);
      const prefix = ann.labelNumber ? `#${ann.labelNumber} ` : '';
      doc.text(`${prefix}[${ann.type}] ${ann.text || 'Marcação 3D'}`, margin, y);
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(80, 92, 108);
      doc.text(
        `Componente: ${ann.componentName || 'Cenário Geral'} · Posição: (${ann.position.map((n) => n.toFixed(2)).join(', ')})`,
        margin + 2,
        y
      );
      y += 5;
    }
  }

  // Guided trainings
  if (project.guidedTrainings.length > 0) {
    addSectionTitle(`4. SEQUÊNCIAS DE TREINAMENTO GUIADO (${project.guidedTrainings.length})`);
    for (const mod of project.guidedTrainings) {
      ensureSpace(14);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(16, 27, 45);
      doc.text(`${mod.title} (${mod.steps.length} etapas)`, margin, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(60, 72, 88);
      for (const st of mod.steps) {
        const stepLines = doc.splitTextToSize(
          `Etapa ${st.order}: ${st.title}${st.componentName ? ` — [${st.componentName}]` : ''} — ${st.instruction}`,
          contentW - 4
        );
        ensureSpace(stepLines.length * 4.2 + 2);
        doc.text(stepLines, margin + 2, y);
        y += stepLines.length * 4.2;
      }
      y += 4;
    }
  }

  // Fault simulations
  if (project.faultSimulations.length > 0) {
    addSectionTitle(`5. SIMULAÇÕES DE FALHAS E DIAGNÓSTICO (${project.faultSimulations.length})`);
    for (const flt of project.faultSimulations) {
      ensureSpace(22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(180, 35, 35);
      doc.text(`${flt.title} — ${flt.componentName} (${flt.severity.toUpperCase()})`, margin, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(50, 62, 78);
      const fltLines = [
        flt.symptom ? `Sintoma: ${flt.symptom}` : '',
        flt.probableCause ? `Causa provável: ${flt.probableCause}` : '',
        flt.diagnosticProcedure ? `Diagnóstico: ${flt.diagnosticProcedure}` : '',
        flt.correctiveAction ? `Ação corretiva: ${flt.correctiveAction}` : '',
      ].filter(Boolean);
      for (const l of fltLines) {
        const w = doc.splitTextToSize(l, contentW - 4);
        ensureSpace(w.length * 4.2 + 2);
        doc.text(w, margin + 2, y);
        y += w.length * 4.2;
      }
      y += 4;
    }
  }

  const safeModel = equipment.model.replace(/[^a-z0-9_-]/gi, '_');
  const filename = `lion-relatorio-3d-${safeModel}.pdf`;
  doc.save(filename);
  return { filename, pageCount: doc.getNumberOfPages() };
}
