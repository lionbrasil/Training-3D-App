import React, { useMemo, useState } from 'react';
import { Download, FileText, Printer, Share2, X } from 'lucide-react';
import { EquipmentModel, TechnicalCategory, TrainingContent } from '../types/mining';
import { generateTrainingPdfCatalog, PdfExportScope } from '../services/pdfService';

interface PdfExportModalProps {
  contents: TrainingContent[];
  equipmentList: EquipmentModel[];
  categories: TechnicalCategory[];
  userName: string;
  initialScope?: PdfExportScope;
  initialContentId?: string;
  initialEquipmentModel?: string;
  initialCategoryId?: string;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  contents,
  equipmentList,
  categories,
  userName,
  initialScope = 'library',
  initialContentId,
  initialEquipmentModel,
  initialCategoryId,
  onClose,
  onNotify,
}) => {
  const [scope, setScope] = useState<PdfExportScope>(initialScope);
  const [selectedContentId, setSelectedContentId] = useState(
    initialContentId || contents[0]?.id || ''
  );
  const [selectedEquipmentModel, setSelectedEquipmentModel] = useState(
    initialEquipmentModel || equipmentList[0]?.model || ''
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState(
    initialCategoryId || categories[0]?.id || ''
  );
  const [generating, setGenerating] = useState(false);

  const { filteredItems, scopeTitle } = useMemo(() => {
    if (scope === 'single') {
      const found = contents.find((c) => c.id === selectedContentId);
      return {
        filteredItems: found ? [found] : [],
        scopeTitle: found ? `${found.manufacturer} ${found.equipmentModel} — ${found.title}` : 'Treinamento Individual',
      };
    }
    if (scope === 'equipment') {
      const items = contents.filter(
        (c) => c.equipmentModel.toLowerCase() === selectedEquipmentModel.toLowerCase()
      );
      return {
        filteredItems: items,
        scopeTitle: `Catálogo do Equipamento ${selectedEquipmentModel}`,
      };
    }
    if (scope === 'category') {
      const cat = categories.find((c) => c.id === selectedCategoryId);
      const items = contents.filter((c) => c.categoryId === selectedCategoryId);
      return {
        filteredItems: items,
        scopeTitle: `Categoria Técnica — ${cat?.name || 'Geral'}`,
      };
    }
    return {
      filteredItems: contents,
      scopeTitle: 'Biblioteca Completa de Treinamentos',
    };
  }, [scope, contents, selectedContentId, selectedEquipmentModel, selectedCategoryId, categories]);

  const handleExport = async (action: 'download' | 'share' | 'print') => {
    if (filteredItems.length === 0) {
      onNotify('Não há conteúdos nesta seleção para gerar o PDF.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const result = await generateTrainingPdfCatalog({
        scope,
        scopeTitle,
        items: filteredItems,
        exportedBy: userName,
        action,
      });
      onNotify(`PDF gerado (${result.pageCount} páginas): ${result.filename}`, 'success');
      if (action === 'download') onClose();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Erro ao gerar documento PDF.',
        'error'
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-contain">
      <div
        className="bg-white dark:bg-[#131E2E] w-full max-w-xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[92dvh] overflow-y-auto"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-5 py-3.5 flex items-center justify-between border-b border-transparent dark:border-[#2A394E]">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-[#F28C28] shrink-0" />
            <div>
              <h2 className="font-display text-base font-bold">Gerar Catálogo Técnico em PDF</h2>
              <p className="text-[11px] text-slate-300 dark:text-[#9FB0C7]">
                Inclui capa, índice, fotos, descrições, links clicáveis e QR Codes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#9FB0C7] mb-2">
              Escopo da Exportação
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'single', label: 'Treinamento Individual' },
                { id: 'equipment', label: 'Por Equipamento' },
                { id: 'category', label: 'Categoria Completa' },
                { id: 'library', label: 'Biblioteca Completa' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id as PdfExportScope)}
                  className={`min-h-[48px] px-3 py-2.5 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
                    scope === opt.id
                      ? 'bg-[#101B2D] dark:bg-[#1B2738] text-white border-[#101B2D] dark:border-[#F28C28]'
                      : 'bg-slate-50 dark:bg-[#182436] text-[#101B2D] dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {scope === 'single' && (
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Selecione o Treinamento
              </label>
              <select
                value={selectedContentId}
                onChange={(e) => setSelectedContentId(e.target.value)}
                className="w-full min-h-[48px] px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-base sm:text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              >
                {contents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.manufacturer} {c.equipmentModel} — {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {scope === 'equipment' && (
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Selecione o Equipamento
              </label>
              <select
                value={selectedEquipmentModel}
                onChange={(e) => setSelectedEquipmentModel(e.target.value)}
                className="w-full min-h-[48px] px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-base sm:text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              >
                {equipmentList.map((eq) => (
                  <option key={eq.id} value={eq.model}>
                    {eq.manufacturer} — {eq.model}
                  </option>
                ))}
              </select>
            </div>
          )}

          {scope === 'category' && (
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Selecione a Categoria
              </label>
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="w-full min-h-[48px] px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-base sm:text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] flex items-center justify-between text-xs">
            <div>
              <span className="text-slate-500 dark:text-[#9FB0C7] block">Módulos incluídos no PDF</span>
              <span className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2] font-mono">
                {filteredItems.length}
              </span>
            </div>
            <div className="text-right text-slate-600 dark:text-[#9FB0C7]">
              <span className="block font-semibold text-[#101B2D] dark:text-[#E9EDF2]">Funciona Offline</span>
              <span>Capa + Índice + Fotos + QR</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
            <button
              type="button"
              disabled={generating || filteredItems.length === 0}
              onClick={() => handleExport('download')}
              className="min-h-[48px] py-2.5 px-4 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] disabled:opacity-50 text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {generating ? 'Gerando...' : 'Salvar PDF'}
            </button>

            <button
              type="button"
              disabled={generating || filteredItems.length === 0}
              onClick={() => handleExport('share')}
              className="min-h-[48px] py-2.5 px-4 rounded-lg bg-[#101B2D] dark:bg-[#202A36] hover:bg-[#202A36] dark:hover:bg-[#2A394E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-transparent dark:border-[#2A394E] cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-[#F28C28]" />
              Compartilhar
            </button>

            <button
              type="button"
              disabled={generating || filteredItems.length === 0}
              onClick={() => handleExport('print')}
              className="min-h-[48px] py-2.5 px-4 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] hover:border-[#F28C28] disabled:opacity-50 text-[#101B2D] dark:text-[#E9EDF2] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Imprimir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
