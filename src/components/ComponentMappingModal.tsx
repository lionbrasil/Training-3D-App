import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Link2, X } from 'lucide-react';
import {
  Annotation3DItem,
  Component3DMetadata,
} from '../types/mining';

interface ComponentMappingModalProps {
  isOpen: boolean;
  unmatchedComponents: Component3DMetadata[];
  newPartNames: string[];
  unmatchedAnnotationCount: number;
  onApplyMapping: (mapping: Record<string, string>) => void;
  onKeepPreservedOnly: () => void;
  onClose: () => void;
}

function suggestClosestMeshName(comp: Component3DMetadata, candidates: string[]): string {
  const targetTokens = `${comp.name} ${comp.componentId}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  let best = '';
  let bestScore = 0;
  for (const cand of candidates) {
    const low = cand.toLowerCase();
    let score = 0;
    for (const tok of targetTokens) {
      if (low.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return bestScore > 0 ? best : '';
}

export function applyComponentIdRemapping(params: {
  components: Record<string, Component3DMetadata>;
  annotations: Annotation3DItem[];
  mapping: Record<string, string>;
}): {
  components: Record<string, Component3DMetadata>;
  annotations: Annotation3DItem[];
} {
  const { components, annotations, mapping } = params;
  const nextComponents: Record<string, Component3DMetadata> = {};

  for (const [key, comp] of Object.entries(components || {})) {
    if (!comp) continue;
    const mappedName = (mapping[comp.componentId] || mapping[key] || '').trim();
    if (!mappedName) {
      // Preserve untouched under existing ID so videos/PDFs/links/specs are never lost
      nextComponents[key] = comp;
      continue;
    }
    const newId = mappedName.startsWith('glb-')
      ? mappedName
      : `glb-${mappedName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    nextComponents[newId] = {
      ...comp,
      componentId: newId,
    };
  }

  const nextAnnotations = (annotations || []).map((ann) => {
    const mappedName = ann.componentId ? (mapping[ann.componentId] || '').trim() : '';
    if (!mappedName) return ann;
    const newId = mappedName.startsWith('glb-')
      ? mappedName
      : `glb-${mappedName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return {
      ...ann,
      componentId: newId,
    };
  });

  return {
    components: nextComponents,
    annotations: nextAnnotations,
  };
}

export const ComponentMappingModal: React.FC<ComponentMappingModalProps> = ({
  isOpen,
  unmatchedComponents,
  newPartNames,
  unmatchedAnnotationCount,
  onApplyMapping,
  onKeepPreservedOnly,
  onClose,
}) => {
  const initialSelections = useMemo(() => {
    const map: Record<string, string> = {};
    for (const comp of unmatchedComponents) {
      map[comp.componentId] = suggestClosestMeshName(comp, newPartNames);
    }
    return map;
  }, [unmatchedComponents, newPartNames]);

  const [mapping, setMapping] = useState<Record<string, string>>(initialSelections);

  React.useEffect(() => {
    if (isOpen) {
      setMapping(initialSelections);
    }
  }, [isOpen, initialSelections]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/80 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Mapeamento de Componentes do Novo Modelo 3D"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-white text-slate-900 shadow-2xl dark:bg-[#101B2D] dark:text-[#E9EDF2]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-[#2A394E] p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold">
                Mapeamento de Componentes do Modelo 3D Substituído
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-[#9FB0C7]">
                O novo arquivo GLB possui nomes de malhas/objetos diferentes dos componentes cadastrados anteriormente. Todos os vídeos, PDFs, links e descrições foram preservados — vincule-os às novas peças ou mantenha-os arquivados.
              </p>
              {unmatchedAnnotationCount > 0 && (
                <p className="mt-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {unmatchedAnnotationCount} marcador(es) interativo(s) será(ão) atualizado(s) com este mapeamento.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-[#2A394E] flex items-center justify-center cursor-pointer"
            aria-label="Fechar mapeamento"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {unmatchedComponents.map((comp) => (
            <div
              key={comp.componentId}
              className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#131E2E] p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold truncate">{comp.name}</p>
                  <p className="font-mono text-[11px] text-slate-500 truncate">
                    ID anterior: {comp.componentId} · {(comp.attachments || []).length} anexo(s) preservado(s)
                  </p>
                </div>
                <ArrowRight className="hidden sm:block w-4 h-4 text-[#F28C28] shrink-0" />
              </div>

              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#F28C28] shrink-0" />
                <select
                  value={mapping[comp.componentId] || ''}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      [comp.componentId]: e.target.value,
                    }))
                  }
                  className="flex-1 min-h-[42px] rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#0D1624] px-3 text-xs font-semibold"
                >
                  <option value="">Manter dados preservados sem vincular a nova malha</option>
                  {newPartNames.map((partName) => (
                    <option key={partName} value={partName}>
                      Vincular à malha: {partName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 dark:border-[#2A394E] p-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onKeepPreservedOnly}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-[#2A394E] text-xs font-bold cursor-pointer"
          >
            Manter metadados sem remapear
          </button>
          <button
            type="button"
            onClick={() => onApplyMapping(mapping)}
            className="min-h-[44px] px-5 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            Aplicar Mapeamento de Componentes
          </button>
        </div>
      </div>
    </div>
  );
};
