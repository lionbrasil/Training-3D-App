import React, { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  EquipmentGalleryImage,
  EquipmentModel,
  EquipmentSubsystemSpecs,
  Model3DAsset,
} from '../types/mining';
import { sanitizeTextInput, validateUploadedFile } from '../utils/security';
import { saveBinary3DAssetLocal } from '../db/indexedDb';
import { getAuthBearerToken } from '../services/authService';

interface EquipmentFormModalProps {
  initialEquipment?: EquipmentModel | null;
  onSave: (eq: EquipmentModel) => void;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onOpenAiImageStudio?: (initialImage?: string, onSelectGenerated?: (dataUrl: string) => void) => void;
}

const cleanInitSpec = (val?: string): string => {
  if (!val) return '';
  const lower = val.trim().toLowerCase();
  if (lower === 'não informado' || lower === 'nao informado' || lower === 'não cadastrado') {
    return '';
  }
  return val;
};

export const EquipmentFormModal: React.FC<EquipmentFormModalProps> = ({
  initialEquipment,
  onSave,
  onClose,
  onNotify,
  onOpenAiImageStudio,
}) => {
  const [manufacturer, setManufacturer] = useState(initialEquipment?.manufacturer || '');
  const [model, setModel] = useState(initialEquipment?.model || '');
  const [category, setCategory] = useState(initialEquipment?.category || 'Escavadeira Hidráulica');
  const [model3DType, setModel3DType] = useState<EquipmentModel['model3DType']>(
    initialEquipment?.model3DType || 'excavator'
  );
  const [image, setImage] = useState(initialEquipment?.image || '');
  const [operatingWeight, setOperatingWeight] = useState(cleanInitSpec(initialEquipment?.operatingWeight));
  const [enginePower, setEnginePower] = useState(cleanInitSpec(initialEquipment?.enginePower));
  const [bucketOrPayload, setBucketOrPayload] = useState(cleanInitSpec(initialEquipment?.bucketOrPayload));
  const [hydraulicPressure, setHydraulicPressure] = useState(cleanInitSpec(initialEquipment?.hydraulicPressure));
  const [description, setDescription] = useState(cleanInitSpec(initialEquipment?.description));
  const [subsystems, setSubsystems] = useState<EquipmentSubsystemSpecs>({
    generalInfo: cleanInitSpec(initialEquipment?.subsystems?.generalInfo),
    engine: cleanInitSpec(initialEquipment?.subsystems?.engine),
    hydraulicSystem: cleanInitSpec(initialEquipment?.subsystems?.hydraulicSystem),
    electricalSystem: cleanInitSpec(initialEquipment?.subsystems?.electricalSystem),
    coolingSystem: cleanInitSpec(initialEquipment?.subsystems?.coolingSystem),
    undercarriage: cleanInitSpec(initialEquipment?.subsystems?.undercarriage),
    inspectionProcedures: cleanInitSpec(initialEquipment?.subsystems?.inspectionProcedures),
  });
  const [galleryImages, setGalleryImages] = useState<EquipmentGalleryImage[]>(
    initialEquipment?.galleryImages || []
  );
  const [showAdvancedSections, setShowAdvancedSections] = useState<boolean>(() =>
    Boolean(
      initialEquipment?.subsystems &&
        Object.values(initialEquipment.subsystems).some((v) => Boolean(v && v.trim()))
    ) || Boolean(initialEquipment?.galleryImages?.length)
  );
  const [hidden, setHidden] = useState<boolean>(Boolean(initialEquipment?.hidden));
  const [model3DAssets, setModel3DAssets] = useState<Model3DAsset[]>(
    initialEquipment?.model3DAssets || []
  );
  const [active3DAssetId, setActive3DAssetId] = useState<string | undefined>(
    initialEquipment?.active3DAssetId
  );

  const [uploading3dPct, setUploading3dPct] = useState<number | null>(null);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify(check.error || 'Imagem inválida.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImage(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleGalleryUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    files.slice(0, 12).forEach((file, idx) => {
      const check = validateUploadedFile(file, 'image');
      if (!check.ok) {
        onNotify(check.error || `Imagem "${file.name}" inválida.`, 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || '');
        if (!url) return;
        setGalleryImages((prev) => [
          ...prev,
          {
            id: `gal-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            title: file.name.replace(/\.[^.]+$/, ''),
            url,
            addedAt: new Date().toISOString(),
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handle3DFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateUploadedFile(file, '3d');
    if (!check.ok) {
      onNotify(check.error || 'Arquivo 3D inválido.', 'error');
      return;
    }
    const lower = file.name.toLowerCase();
    const sourceKind: Model3DAsset['sourceKind'] = lower.endsWith('.glb')
      ? 'glb'
      : lower.endsWith('.gltf')
      ? 'gltf'
      : lower.endsWith('.stl')
      ? 'stl'
      : 'obj';
    const assetId = `m3d-${Date.now()}`;
    setUploading3dPct(1);

    try {
      await saveBinary3DAssetLocal({
        id: assetId,
        blob: file,
        fileName: file.name,
        mimeType: file.type || 'model/gltf-binary',
        size: file.size,
        savedAt: new Date().toISOString(),
      });

      const fileServerUrl = await new Promise<string | undefined>((resolve) => {
        try {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `/api/assets3d/upload?filename=${encodeURIComponent(file.name)}`, true);
          const token = getAuthBearerToken();
          if (token) {
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          }
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.setRequestHeader('x-asset-id', assetId);
          xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              setUploading3dPct(Math.round((ev.loaded / ev.total) * 100));
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                const data = JSON.parse(xhr.responseText) as { fileServerUrl?: string; url?: string };
                resolve(data.fileServerUrl || data.url);
              } catch {
                resolve(undefined);
              }
            } else {
              resolve(undefined);
            }
          };
          xhr.onerror = () => resolve(undefined);
          xhr.send(file);
        } catch {
          resolve(undefined);
        }
      });

      let inlineDataUrl: string | undefined;
      if (file.size <= 1.5 * 1024 * 1024) {
        inlineDataUrl = await new Promise<string | undefined>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => resolve(undefined);
          reader.readAsDataURL(file);
        });
      }

      const newAsset: Model3DAsset = {
        id: assetId,
        name: file.name.replace(/\.[^.]+$/, ''),
        sourceKind,
        fileName: file.name,
        fileSize: file.size,
        fileServerUrl,
        fileDataUrl: inlineDataUrl,
        attachedImages: [],
        createdAt: new Date().toISOString(),
      };
      setModel3DAssets((prev) => [...prev, newAsset]);
      setActive3DAssetId(newAsset.id);
      onNotify(
        `Arquivo 3D "${file.name}" inserido (${(file.size / (1024 * 1024)).toFixed(2)} MB)!`,
        'success'
      );
    } catch {
      onNotify('Erro ao processar o arquivo 3D selecionado.', 'error');
    } finally {
      setUploading3dPct(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMfg = sanitizeTextInput(manufacturer, 60).toUpperCase();
    const cleanModel = sanitizeTextInput(model, 60).toUpperCase();
    if (!cleanMfg || !cleanModel) {
      onNotify('Informe o fabricante e o modelo do equipamento.', 'error');
      return;
    }

    const sanitizedSubsystems: EquipmentSubsystemSpecs = {
      generalInfo: sanitizeTextInput(subsystems.generalInfo || '', 2500),
      engine: sanitizeTextInput(subsystems.engine || '', 2500),
      hydraulicSystem: sanitizeTextInput(subsystems.hydraulicSystem || '', 2500),
      electricalSystem: sanitizeTextInput(subsystems.electricalSystem || '', 2500),
      coolingSystem: sanitizeTextInput(subsystems.coolingSystem || '', 2500),
      undercarriage: sanitizeTextInput(subsystems.undercarriage || '', 2500),
      inspectionProcedures: sanitizeTextInput(subsystems.inspectionProcedures || '', 2500),
    };

    onSave({
      id: initialEquipment?.id || `eq-${cleanMfg.toLowerCase()}-${cleanModel.toLowerCase()}-${Date.now()}`,
      manufacturer: cleanMfg,
      model: cleanModel,
      category: sanitizeTextInput(category, 80) || 'Equipamento Pesado',
      model3DType,
      image: image.trim(),
      operatingWeight: sanitizeTextInput(operatingWeight, 80),
      enginePower: sanitizeTextInput(enginePower, 80),
      bucketOrPayload: sanitizeTextInput(bucketOrPayload, 80),
      hydraulicPressure: sanitizeTextInput(hydraulicPressure, 80),
      description: sanitizeTextInput(description, 2000),
      subsystems: sanitizedSubsystems,
      galleryImages,
      updatedAt: new Date().toISOString(),
      hidden,
      model3DAssets,
      active3DAssetId,
      hideDefaultProceduralModel: initialEquipment?.hideDefaultProceduralModel,
      scene3DImages: initialEquipment?.scene3DImages,
      trainingProject: initialEquipment?.trainingProject,
    });
  };

  const updateSubsystem = (key: keyof EquipmentSubsystemSpecs, value: string) => {
    setSubsystems((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] flex flex-col">
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-5 sm:px-6 py-4 flex items-center justify-between border-b border-transparent dark:border-[#2A394E] shrink-0">
          <div className="flex items-center gap-2.5">
            <Truck className="w-5 h-5 text-[#F28C28]" />
            <h2 className="font-display text-base font-bold">
              {initialEquipment ? 'Editar Equipamento' : 'Cadastrar Equipamento'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Fabricante *
              </label>
              <input
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value.toUpperCase())}
                required
                placeholder="Ex: HITACHI, LIEBHERR, TONLY"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Modelo *
              </label>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value.toUpperCase())}
                required
                placeholder="Ex: EX1200-7, R9800"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Classe / Tipo
              </label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Ex: Escavadeira Hidráulica"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Modelo 3D Associado
              </label>
              <select
                value={model3DType}
                onChange={(e) => setModel3DType(e.target.value as EquipmentModel['model3DType'])}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-base sm:text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2]"
              >
                <option value="excavator">Escavadeira Hidráulica 3D</option>
                <option value="haul_truck">Caminhão Fora-de-Estrada 3D</option>
                <option value="hydraulic_unit">Unidade Hidráulica 3D</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Peso Operacional / PBV
              </label>
              <input
                value={operatingWeight}
                onChange={(e) => setOperatingWeight(e.target.value)}
                placeholder="Ex: 117.000 kg (deixe vazio se não cadastrado)"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Potência do Motor
              </label>
              <input
                value={enginePower}
                onChange={(e) => setEnginePower(e.target.value)}
                placeholder="Ex: 567 kW (760 HP)"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Caçamba / Carga Útil
              </label>
              <input
                value={bucketOrPayload}
                onChange={(e) => setBucketOrPayload(e.target.value)}
                placeholder="Ex: 6,7 m³ ou 220 t"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Pressão Hidráulica
              </label>
              <input
                value={hydraulicPressure}
                onChange={(e) => setHydraulicPressure(e.target.value)}
                placeholder="Ex: 31,4 MPa"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
              Descrição Técnica / Informações Gerais
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Informações gerais reais do equipamento (campos em branco não serão exibidos ao cliente)."
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2]"
            />
          </div>

          {/* Expandable Subsystems & Gallery */}
          <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedSections((v) => !v)}
              className="w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between text-left text-xs font-bold text-[#101B2D] dark:text-[#E9EDF2] hover:bg-slate-100 dark:hover:bg-[#202A36] cursor-pointer"
            >
              <span>Sistemas Técnicos, Inspeção e Galeria ({galleryImages.length} fotos)</span>
              {showAdvancedSections ? (
                <ChevronUp className="w-4 h-4 text-[#F28C28]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#F28C28]" />
              )}
            </button>

            {showAdvancedSections && (
              <div className="p-4 pt-2 border-t border-slate-200 dark:border-[#2A394E] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                      Motor
                    </label>
                    <textarea
                      rows={2}
                      value={subsystems.engine || ''}
                      onChange={(e) => updateSubsystem('engine', e.target.value)}
                      placeholder="Ex: Cummins QSK23, 12 cilindros, rotação nominal..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                      Sistema Hidráulico
                    </label>
                    <textarea
                      rows={2}
                      value={subsystems.hydraulicSystem || ''}
                      onChange={(e) => updateSubsystem('hydraulicSystem', e.target.value)}
                      placeholder="Bombas principais, vazão, pressões de alívio, tanques..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                      Sistema Elétrico
                    </label>
                    <textarea
                      rows={2}
                      value={subsystems.electricalSystem || ''}
                      onChange={(e) => updateSubsystem('electricalSystem', e.target.value)}
                      placeholder="Tensão 24V, alternador, baterias, módulos ECM/MC..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                      Sistema de Arrefecimento
                    </label>
                    <textarea
                      rows={2}
                      value={subsystems.coolingSystem || ''}
                      onChange={(e) => updateSubsystem('coolingSystem', e.target.value)}
                      placeholder="Radiador, intercooler, capacidade de líquido, ventilador..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                      Material Rodante / Chassi
                    </label>
                    <textarea
                      rows={2}
                      value={subsystems.undercarriage || ''}
                      onChange={(e) => updateSubsystem('undercarriage', e.target.value)}
                      placeholder="Esteiras, sapatas, roletes, redutores de deslocamento..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                      Procedimentos de Inspeção
                    </label>
                    <textarea
                      rows={2}
                      value={subsystems.inspectionProcedures || ''}
                      onChange={(e) => updateSubsystem('inspectionProcedures', e.target.value)}
                      placeholder="Checklist pré-operação, pontos de lubrificação e segurança..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                    Notas Gerais Adicionais (Informações Gerais)
                  </label>
                  <textarea
                    rows={2}
                    value={subsystems.generalInfo || ''}
                    onChange={(e) => updateSubsystem('generalInfo', e.target.value)}
                    placeholder="Aplicação em mina, dimensões gerais, observações operacionais..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                  />
                </div>

                {/* Gallery Images */}
                <div className="pt-2 border-t border-slate-200 dark:border-[#2A394E] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                      Galeria de Imagens do Equipamento ({galleryImages.length})
                    </span>
                    <label className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Plus className="w-3.5 h-3.5 text-[#F28C28]" />
                      Adicionar Fotos à Galeria
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleGalleryUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {galleryImages.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {galleryImages.map((g) => (
                        <div
                          key={g.id}
                          className="rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] overflow-hidden"
                        >
                          <img
                            src={g.url}
                            alt={g.title}
                            className="w-full h-20 object-cover bg-[#101B2D]"
                          />
                          <div className="p-1.5 flex items-center justify-between gap-1">
                            <input
                              value={g.title}
                              onChange={(e) =>
                                setGalleryImages((prev) =>
                                  prev.map((item) =>
                                    item.id === g.id ? { ...item, title: e.target.value } : item
                                  )
                                )
                              }
                              className="min-w-0 flex-1 text-[11px] bg-transparent text-[#101B2D] dark:text-[#E9EDF2] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setGalleryImages((prev) => prev.filter((item) => item.id !== g.id))
                              }
                              className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer"
                              aria-label="Remover imagem da galeria"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Image Preview & Upload / AI */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-3">
            <div className="flex items-center gap-3">
              {image ? (
                <img
                  src={image}
                  alt="Preview do equipamento"
                  className="w-20 h-14 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E] shrink-0 bg-[#101B2D]"
                />
              ) : (
                <div className="w-20 h-14 rounded-lg bg-[#101B2D] border border-slate-200 dark:border-[#2A394E] flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5 text-[#F28C28]" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] block">
                  Imagem Principal do Equipamento
                </span>
                <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                  {image ? 'Foto cadastrada pelo administrador' : 'Nenhuma imagem cadastrada (não será exibida ao cliente)'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <ImageIcon className="w-4 h-4 text-[#F28C28]" />
                Enviar Foto Principal
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
              </label>

              {onOpenAiImageStudio && (
                <button
                  type="button"
                  onClick={() => onOpenAiImageStudio(image || undefined, (gen) => setImage(gen))}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-transparent dark:border-[#2A394E] hover:border-[#F28C28] cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#F28C28]" />
                  {image ? 'Editar com IA' : 'Gerar com IA'}
                </button>
              )}

              {image && (
                <button
                  type="button"
                  onClick={() => setImage('')}
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover
                </button>
              )}
            </div>
          </div>

          {/* 3D Files Attachment inside Form */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Box className="w-4 h-4 text-[#F28C28]" />
                <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  Arquivos 3D Personalizados ({model3DAssets.filter((a) => a.id !== 'default-procedural-3d').length})
                </span>
              </div>
              <label className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#F28C28]" />
                {uploading3dPct !== null
                  ? `Enviando (${uploading3dPct}%)...`
                  : 'Inserir .GLB / .GLTF / .STL / .OBJ'}
                <input
                  type="file"
                  accept=".glb,.gltf,.stl,.obj"
                  onChange={handle3DFileUpload}
                  disabled={uploading3dPct !== null}
                  className="hidden"
                />
              </label>
            </div>
            {model3DAssets.filter((a) => a.id !== 'default-procedural-3d').length > 0 && (
              <div className="space-y-1.5">
                {model3DAssets
                  .filter((a) => a.id !== 'default-procedural-3d')
                  .map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-xs"
                    >
                      <span className="truncate font-medium text-[#101B2D] dark:text-[#E9EDF2]">
                        {a.fileName || a.name}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setModel3DAssets((prev) => prev.filter((item) => item.id !== a.id))
                        }
                        className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                        title="Remover arquivo 3D"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] cursor-pointer">
            <input
              type="checkbox"
              checked={hidden}
              onChange={(e) => setHidden(e.target.checked)}
              className="w-4 h-4 accent-[#F28C28]"
            />
            <div className="flex items-center gap-2">
              <EyeOff className="w-4 h-4 text-slate-500 dark:text-[#9FB0C7]" />
              <div>
                <span className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  Ocultar equipamento da frota pública
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                  Mantém os dados salvos no sistema, mas oculta da aba Frota.
                </span>
              </div>
            </div>
          </label>

          <div className="flex justify-end gap-2 pt-2 pb-[env(safe-area-inset-bottom)]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-700 dark:text-[#9FB0C7] hover:bg-slate-50 dark:hover:bg-[#1B2738] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold cursor-pointer"
            >
              Salvar Equipamento
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
