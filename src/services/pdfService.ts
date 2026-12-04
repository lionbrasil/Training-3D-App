import { jsPDF } from 'jspdf';
import { TrainingContent } from '../types/mining';
import { buildAuthorizedQrPayload, generateQrCodeDataUrl } from './qrService';
import { getOfflineCachedAsset } from '../db/indexedDb';
import { validateSafeUrl } from '../utils/security';

export type PdfExportScope = 'single' | 'equipment' | 'category' | 'library';

export interface PdfExportOptions {
  scope: PdfExportScope;
  scopeTitle: string;
  items: TrainingContent[];
  exportedBy: string;
  action: 'download' | 'share' | 'print';
}

async function resolveImageAsJpegDataUrl(src: string): Promise<string | null> {
  if (!src) return null;
  let source = src;
  if (!source.startsWith('data:')) {
    const cached = await getOfflineCachedAsset(source);
    if (cached) source = cached;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxW = 900;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.max(1, Math.floor(img.width * scale));
        canvas.height = Math.max(1, Math.floor(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = source;
  });
}

function drawCoverBrandMark(doc: jsPDF, x: number, y: number, size: number) {
  doc.setFillColor(32, 42, 54);
  doc.setDrawColor(242, 140, 40);
  doc.setLineWidth(1.2);
  doc.roundedRect(x, y, size, size, 4, 4, 'FD');

  doc.setFillColor(242, 140, 40);
  doc.triangle(x + size * 0.5, y + size * 0.18, x + size * 0.82, y + size * 0.55, x + size * 0.18, y + size * 0.55, 'F');
  doc.triangle(x + size * 0.25, y + size * 0.55, x + size * 0.75, y + size * 0.55, x + size * 0.5, y + size * 0.84, 'F');

  doc.setFillColor(16, 27, 45);
  doc.circle(x + size * 0.5, y + size * 0.5, size * 0.16, 'F');
}

export async function generateTrainingPdfCatalog(options: PdfExportOptions): Promise<{ filename: string; pageCount: number }> {
  const { items, scopeTitle, exportedBy, action } = options;
  if (items.length === 0) {
    throw new Error('Nenhum conteúdo disponível para exportar neste filtro.');
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentW = pageW - margin * 2;
  const generatedAt = new Date().toLocaleString('pt-BR');

  // --- COVER PAGE ---
  doc.setFillColor(16, 27, 45);
  doc.rect(0, 0, pageW, pageH, 'F');

  // Accent stripe
  doc.setFillColor(242, 140, 40);
  doc.rect(0, 0, 8, pageH, 'F');

  drawCoverBrandMark(doc, margin + 4, 28, 22);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text('LION MINING TRAINING', margin + 32, 38);

  doc.setTextColor(242, 140, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('CONNECTING KNOWLEDGE, MACHINES AND PEOPLE', margin + 32, 45);

  doc.setDrawColor(45, 62, 85);
  doc.line(margin + 4, 62, pageW - margin, 62);

  doc.setTextColor(233, 237, 242);
  doc.setFontSize(12);
  doc.text('CATÁLOGO TÉCNICO DE TREINAMENTO E MANUTENÇÃO', margin + 4, 78);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  const titleLines = doc.splitTextToSize(scopeTitle, contentW - 8);
  doc.text(titleLines, margin + 4, 92);

  const summaryY = 128;
  doc.setFillColor(32, 42, 54);
  doc.roundedRect(margin + 4, summaryY, contentW - 8, 52, 3, 3, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(180, 192, 208);
  doc.text('Total de Módulos Técnicos:', margin + 12, summaryY + 14);
  doc.text('Equipamentos Cobertos:', margin + 12, summaryY + 26);
  doc.text('Responsável pela Emissão:', margin + 12, summaryY + 38);
  doc.text('Data de Geração:', margin + 12, summaryY + 46);

  const uniqueEquipment = Array.from(new Set(items.map((i) => `${i.manufacturer} ${i.equipmentModel}`)));
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.text(String(items.length), margin + 74, summaryY + 14);
  doc.text(
    doc.splitTextToSize(uniqueEquipment.slice(0, 4).join(', ') + (uniqueEquipment.length > 4 ? ` (+${uniqueEquipment.length - 4})` : ''), 90),
    margin + 74,
    summaryY + 26
  );
  doc.text(exportedBy, margin + 74, summaryY + 38);
  doc.text(generatedAt, margin + 74, summaryY + 46);

  doc.setTextColor(150, 165, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Documento gerado pela plataforma LION MINING TRAINING (Compatível Online e Offline).', margin + 4, pageH - 18);

  // --- TABLE OF CONTENTS (PAGE 2) ---
  doc.addPage();
  doc.setFillColor(16, 27, 45);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('ÍNDICE TÉCNICO DE CONTEÚDOS', margin, 15);

  let tocY = 36;
  doc.setFontSize(10);
  items.forEach((item, index) => {
    if (tocY > pageH - 20) {
      doc.addPage();
      tocY = 24;
    }
    const pageNum = index + 3; // 1 page per item starting at page 3 (if multi-page, adjusted simply below)
    doc.setTextColor(16, 27, 45);
    doc.setFont('helvetica', 'bold');
    doc.text(`${String(index + 1).padStart(2, '0')}. ${item.manufacturer} ${item.equipmentModel}`, margin, tocY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 75, 95);
    const label = doc.splitTextToSize(`${item.title} — ${item.categoryName}`, contentW - 24)[0];
    doc.text(label, margin + 8, tocY + 5);

    doc.setTextColor(242, 140, 40);
    doc.setFont('helvetica', 'bold');
    doc.text(`Seção ${index + 1}`, pageW - margin - 16, tocY + 2);
    doc.setDrawColor(225, 230, 236);
    doc.line(margin, tocY + 8, pageW - margin, tocY + 8);
    tocY += 13;
    void pageNum;
  });

  // --- CONTENT PAGES ---
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    doc.addPage();

    // Header bar
    doc.setFillColor(16, 27, 45);
    doc.rect(0, 0, pageW, 22, 'F');
    doc.setFillColor(242, 140, 40);
    doc.rect(0, 22, pageW, 1.5, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('LION MINING TRAINING', margin, 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(233, 237, 242);
    doc.text(`${item.manufacturer} · ${item.equipmentModel} · ${item.categoryName}`, margin, 17);
    doc.text(`Seção ${i + 1} de ${items.length}`, pageW - margin - 26, 13);

    let y = 34;

    // Title
    doc.setTextColor(16, 27, 45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    const wrappedTitle = doc.splitTextToSize(item.title, contentW);
    doc.text(wrappedTitle, margin, y);
    y += wrappedTitle.length * 7 + 3;

    // Subcategory & metadata
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(90, 104, 122);
    doc.text(
      `Subcategoria: ${item.subcategory || 'Geral'}  |  Acesso: ${item.accessLevel === 'restricted' ? 'Restrito' : 'Autorizado'}  |  Atualizado: ${new Date(item.updatedAt).toLocaleDateString('pt-BR')}`,
      margin,
      y
    );
    y += 8;

    // Images row (Cover Image + QR Code)
    const imgSrc = item.coverImage || item.relatedImage;
    const jpegCover = imgSrc ? await resolveImageAsJpegDataUrl(imgSrc) : null;
    const qrPayload = item.qrCodePayload || buildAuthorizedQrPayload(item);
    const qrDataUrl = item.qrCodeImage || (await generateQrCodeDataUrl(qrPayload));

    const mediaBlockHeight = 56;
    if (jpegCover) {
      doc.addImage(jpegCover, 'JPEG', margin, y, 96, mediaBlockHeight, undefined, 'FAST');
      doc.setDrawColor(210, 218, 228);
      doc.rect(margin, y, 96, mediaBlockHeight);
    } else {
      doc.setFillColor(233, 237, 242);
      doc.rect(margin, y, 96, mediaBlockHeight, 'F');
      doc.setTextColor(80, 95, 115);
      doc.setFontSize(9);
      doc.text(`${item.manufacturer} ${item.equipmentModel}`, margin + 16, y + 29);
    }

    // QR Code card on right
    const qrBoxX = margin + 104;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(215, 222, 230);
    doc.roundedRect(qrBoxX, y, contentW - 104, mediaBlockHeight, 2, 2, 'FD');

    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', qrBoxX + 4, y + 4, 42, 42, undefined, 'FAST');
    }
    doc.setTextColor(16, 27, 45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('QR CODE DE ACESSO', qrBoxX + 48, y + 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(90, 104, 122);
    doc.text(doc.splitTextToSize(`Equipamento: ${item.equipmentModel}`, 28), qrBoxX + 48, y + 21);
    doc.text(doc.splitTextToSize('Escaneie no app Lion Mining para consulta rápida.', 28), qrBoxX + 48, y + 32);

    y += mediaBlockHeight + 10;

    // Technical Description
    doc.setTextColor(16, 27, 45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('DESCRIÇÃO TÉCNICA', margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(40, 52, 68);
    const descLines = doc.splitTextToSize(item.description || 'Sem descrição técnica cadastrada.', contentW);
    doc.text(descLines, margin, y);
    y += descLines.length * 5.2 + 8;

    // Keywords
    if (item.keywords.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(16, 27, 45);
      doc.text('PALAVRAS-CHAVE:', margin, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(70, 84, 102);
      const kwText = doc.splitTextToSize(item.keywords.join(' · '), contentW - 36);
      doc.text(kwText, margin + 35, y);
      y += kwText.length * 5 + 6;
    }

    // URL link (validated strictly against safe HTTP/HTTPS protocols)
    if (item.url) {
      const urlCheck = validateSafeUrl(item.url);
      if (urlCheck.valid && urlCheck.normalized) {
        doc.setFillColor(244, 247, 250);
        doc.setDrawColor(215, 222, 230);
        doc.roundedRect(margin, y, contentW, 16, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(16, 27, 45);
        doc.text('LINK TÉCNICO VINCULADO:', margin + 4, y + 6);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(210, 105, 18);
        const displayUrl =
          urlCheck.normalized.length > 82
            ? `${urlCheck.normalized.slice(0, 80)}...`
            : urlCheck.normalized;
        doc.textWithLink(displayUrl, margin + 4, y + 12, { url: urlCheck.normalized });
        y += 22;
      }
    }

    // Attachments summary
    if (item.attachments.length > 0 && y < pageH - 35) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(16, 27, 45);
      doc.text(`ANEXOS VINCULADOS (${item.attachments.length}):`, margin, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(70, 84, 102);
      item.attachments.slice(0, 5).forEach((att) => {
        doc.text(`• ${att.name} (${att.kind.toUpperCase()})`, margin + 3, y);
        y += 4.5;
      });
    }

    // Footer
    doc.setDrawColor(220, 226, 234);
    doc.line(margin, pageH - 16, pageW - margin, pageH - 16);
    doc.setFontSize(8);
    doc.setTextColor(120, 132, 148);
    doc.text(`LION MINING TRAINING — Gerado em ${generatedAt}`, margin, pageH - 10);
    doc.text(`Página ${i + 3}`, pageW - margin - 14, pageH - 10);
  }

  const safeName = scopeTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const filename = `lion-mining-${safeName || 'catalogo'}.pdf`;

  if (action === 'download') {
    doc.save(filename);
  } else if (action === 'share') {
    const blob = doc.output('blob');
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({
        title: `LION MINING TRAINING — ${scopeTitle}`,
        text: 'Catálogo técnico de treinamento gerado pela plataforma LION MINING TRAINING.',
        files: [file],
      });
    } else {
      doc.save(filename);
    }
  } else if (action === 'print') {
    const blobUrl = doc.output('bloburl');
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = String(blobUrl);
    document.body.appendChild(iframe);
    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 60000);
    };
  }

  return { filename, pageCount: doc.getNumberOfPages() };
}
