import { parseJsonResponseSafe } from '../utils/security';
import { buildAuthHeaders } from './authService';

export interface Ai3DBlueprintResult {
  blueprint: {
    detectedKind: 'excavator' | 'haul_truck' | 'hydraulic_unit';
    summary: string;
    parts: string[];
    cadRenderPrompt: string;
  };
  ai3DImageUrl: string | null;
  imageError?: string | null;
}

export async function generateAi3DFromAttachment(params: {
  fileName?: string;
  mimeType?: string;
  dataUrl?: string;
  snapshotDataUrl?: string;
  equipmentContext?: {
    manufacturer?: string;
    model?: string;
    category?: string;
  };
  customPrompt?: string;
}): Promise<Ai3DBlueprintResult> {
  const res = await fetch('/api/3d/generate-from-attachment', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });

  const data = await parseJsonResponseSafe<Ai3DBlueprintResult & { error?: string }>(
    res,
    'Falha ao gerar imagem e análise 3D com IA.'
  );
  if (!res.ok) {
    throw new Error(data.error || 'Falha ao gerar imagem e análise 3D com IA.');
  }
  return data;
}
