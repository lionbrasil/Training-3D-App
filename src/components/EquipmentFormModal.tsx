import React, { useState } from 'react';
import { Box, EyeOff, Image as ImageIcon, Sparkles, Trash2, Truck, Upload, X } from 'lucide-react';
import { EquipmentModel, Model3DAsset } from '../types/mining';
import { IMG_CAT_793, IMG_HITACHI_EX1200, IMG_HYDRAULIC_CUTAWAY } from '../constants/defaults';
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
  const [operatingWeight, setOperatingWeight] = useState(initialEquipment?.operatingWeight || '');
  const [enginePower, setEnginePower] = useState(initialEquipment?.enginePower || '');
  const [bucketOrPayload, setBucketOrPayload] = useState(initialEquipment?.bucketOrPayload || '');
  const [hydraulicPressure, setHydraulicPressure] = useState(initialEquipment?.hydraulicPressure || '');
  const [description, setDescription] = useState(initialEquipment?.description || '');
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

    const fallbackImg =
      model3DType === 'haul_truck'
        ? IMG_CAT_793
        : model3DType === 'hydraulic_unit'
        ? IMG_HYDRAULIC_CUTAWAY
        : IMG_HITACHI_EX1200;

    onSave({
      id: initialEquipment?.id || `eq-${cleanMfg.toLowerCase()}-${cleanModel.toLowerCase()}-${Date.now()}`,
      manufacturer: cleanMfg,
      model: cleanModel,
      category: sanitizeTextInput(category, 80) || 'Equipamento Pesado',
      model3DType,
      image: image || fallbackImg,
      operatingWeight: sanitizeTextInput(operatingWeight, 60) || 'Não informado',
      enginePower: sanitizeTextInput(enginePower, 60) || 'Não informado',
      bucketOrPayload: sanitizeTextInput(bucketOrPayload, 60) || 'Não informado',
      hydraulicPressure: sanitizeTextInput(hydraulicPressure, 60) || 'Não informado',
      description: sanitizeTextInput(description, 1500),
      updatedAt: new Date().toISOString(),
      hidden,
      model3DAssets,
      active3DAssetId,
      scene3DImages: initialEquipment?.scene3DImages,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] flex flex-col">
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
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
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
                placeholder="Ex: 117.000 kg"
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
              Descrição Técnica Geral
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-base sm:text-sm text-[#101B2D] dark:text-[#E9EDF2]"
            />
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
                  Fotografia do Equipamento
                </span>
                <span className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                  {image ? 'Foto personalizada vinculada' : 'Foto padrão da classe será aplicada'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] hover:border-[#F28C28] inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <ImageIcon className="w-4 h-4 text-[#F28C28]" />
                Enviar Foto / Galeria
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
              <label className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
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
