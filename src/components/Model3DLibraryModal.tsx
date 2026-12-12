import React, { useMemo, useState } from 'react';
import {
  Box,
  Check,
  Download,
  Edit3,
  EyeOff,
  HardDrive,
  Plus,
  Search,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  EquipmentModel,
  LibraryModel3DRecord,
  Model3DCategoryKey,
} from '../types/mining';
import {
  deleteLibraryModel3D,
  downloadModel3DForOffline,
  formatBytesCompact,
  inferModel3DCategory,
  MODEL_3D_CATEGORIES,
  updateLibraryModel3D,
  uploadAndRegisterLibraryModel3D,
} from '../services/model3dLibraryService';

interface Model3DLibraryModalProps {
  isOpen: boolean;
  models: LibraryModel3DRecord[];
  equipments: EquipmentModel[];
  currentEquipmentId?: string;
  activeModelId?: string;
  canEditLibrary: boolean;
  onClose: () => void;
  onSelectModel: (model: LibraryModel3DRecord) => void;
  onClearViewerModel?: () => void;
  onModelsChanged: (nextModels: LibraryModel3DRecord[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const Model3DLibraryModal: React.FC<Model3DLibraryModalProps> = ({
  isOpen,
  models,
  equipments,
  currentEquipmentId,
  activeModelId,
  canEditLibrary,
  onClose,
  onSelectModel,
  onClearViewerModel,
  onModelsChanged,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | Model3DCategoryKey>('all');
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [uploadCategory, setUploadCategory] = useState<Model3DCategoryKey>('excavators');
  const [uploadEquipmentId, setUploadEquipmentId] = useState(currentEquipmentId || '');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<Model3DCategoryKey>('excavators');
  const [editEquipmentId, setEditEquipmentId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (selectedCategory !== 'all' && m.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.equipmentModel || '').toLowerCase().includes(q) ||
        m.fileName.toLowerCase().includes(q) ||
        m.format.toLowerCase().includes(q)
      );
    });
  }, [models, search, selectedCategory]);

  if (!isOpen) return null;

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setUploadFile(file);
    if (!uploadName.trim()) {
      setUploadName(file.name.replace(/\.[^/.]+$/, ''));
    }
    const targetEq = equipments.find((e) => e.id === (uploadEquipmentId || currentEquipmentId));
    setUploadCategory(inferModel3DCategory(`${file.name} ${targetEq?.category || ''} ${targetEq?.model || ''}`));
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      onNotify('Selecione um arquivo 3D (.GLB, .GLTF, .OBJ ou .STL).', 'error');
      return;
    }
    setUploading(true);
    try {
      const targetEq = equipments.find((eq) => eq.id === uploadEquipmentId);
      const created = await uploadAndRegisterLibraryModel3D({
        file: uploadFile,
        name: uploadName.trim() || uploadFile.name.replace(/\.[^/.]+$/, ''),
        category: uploadCategory,
        equipmentId: targetEq?.id || undefined,
        equipmentModel: targetEq ? `${targetEq.manufacturer} ${targetEq.model}` : undefined,
        existingModels: models,
      });
      onModelsChanged([created, ...models]);
      setUploadFile(null);
      setUploadName('');
      setShowUploadForm(false);
      onNotify(`Modelo "${created.name}" salvo na Biblioteca 3D.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao enviar modelo 3D.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const startEdit = (m: LibraryModel3DRecord) => {
    setEditingId(m.id);
    setEditName(m.name);
    setEditCategory(m.category);
    setEditEquipmentId(m.equipmentId || '');
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const targetEq = equipments.find((eq) => eq.id === editEquipmentId);
      const updated = await updateLibraryModel3D(
        editingId,
        {
          name: editName.trim(),
          category: editCategory,
          equipmentId: targetEq?.id || undefined,
          equipmentModel: targetEq ? `${targetEq.manufacturer} ${targetEq.model}` : undefined,
        },
        models.find((m) => m.id === editingId)
      );
      onModelsChanged(models.map((m) => (m.id === editingId ? updated : m)));
      setEditingId(null);
      onNotify('Metadados do modelo 3D atualizados.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar modelo.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    try {
      await deleteLibraryModel3D(id);
      onModelsChanged(models.filter((m) => m.id !== id));
      setConfirmDeleteId(null);
      onNotify('Arquivo 3D excluído permanentemente da Biblioteca 3D.', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao excluir arquivo 3D.', 'error');
    }
  };

  const handleDownloadOffline = async (m: LibraryModel3DRecord) => {
    setDownloadingId(m.id);
    try {
      const updated = await downloadModel3DForOffline(m);
      onModelsChanged(models.map((item) => (item.id === m.id ? updated : item)));
      onNotify(`"${m.name}" salvo no cache offline local (IndexedDB).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao baixar para cache offline.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Biblioteca 3D Independente"
    >
      <div className="w-full max-w-4xl max-h-[92vh] bg-white dark:bg-[#131E2E] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-[#101B2D] text-white px-5 py-4 flex items-center justify-between gap-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#F28C28]/15 border border-[#F28C28]/40 flex items-center justify-center shrink-0">
              <Box className="w-5 h-5 text-[#F28C28]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">
                Biblioteca 3D Independente
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                Armazenamento permanente de modelos GLB, GLTF, OBJ e STL separado da visualização ativa.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onClearViewerModel && (
              <button
                type="button"
                onClick={() => {
                  onClearViewerModel();
                  onClose();
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                title="Remove o modelo da tela sem excluir arquivos da biblioteca"
              >
                <EyeOff className="w-3.5 h-3.5 text-[#F28C28]" />
                <span className="hidden sm:inline">Limpar Tela 3D</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar Biblioteca 3D"
              className="min-h-[40px] min-w-[40px] p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#172334] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar modelo 3D, equipamento ou formato..."
                className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>

            {canEditLibrary && (
              <button
                type="button"
                onClick={() => setShowUploadForm((prev) => !prev)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{showUploadForm ? 'Cancelar Envio' : 'Adicionar Modelo 3D'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#101B2D] text-white dark:bg-[#F28C28] dark:text-[#101B2D]'
                  : 'bg-white dark:bg-[#131E2E] text-slate-600 dark:text-[#9FB0C7] border border-slate-200 dark:border-[#2A394E]'
              }`}
            >
              Todos ({models.length})
            </button>
            {MODEL_3D_CATEGORIES.map((cat) => {
              const count = models.filter((m) => m.category === cat.key).length;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategory(cat.key)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    selectedCategory === cat.key
                      ? 'bg-[#101B2D] text-white dark:bg-[#F28C28] dark:text-[#101B2D]'
                      : 'bg-white dark:bg-[#131E2E] text-slate-600 dark:text-[#9FB0C7] border border-slate-200 dark:border-[#2A394E]'
                  }`}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Upload Panel */}
          {showUploadForm && canEditLibrary && (
            <form
              onSubmit={handleUploadSubmit}
              className="p-4 rounded-2xl border border-[#F28C28]/40 bg-amber-50/50 dark:bg-[#1B2738] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-2">
                  <Upload className="w-4 h-4 text-[#F28C28]" />
                  Cadastrar Novo Arquivo 3D (GLB, GLTF, OBJ, STL — até 25 MB)
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                    Nome do Modelo 3D *
                  </label>
                  <input
                    type="text"
                    required
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    placeholder="Ex: Bomba Hidráulica Principal EX5600"
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                    Categoria Técnica
                  </label>
                  <select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value as Model3DCategoryKey)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                  >
                    {MODEL_3D_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                    Equipamento Associado (Opcional)
                  </label>
                  <select
                    value={uploadEquipmentId}
                    onChange={(e) => setUploadEquipmentId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                  >
                    <option value="">Sem vínculo exclusivo (Biblioteca Geral)</option>
                    {equipments.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.manufacturer} {eq.model}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#9FB0C7] mb-1">
                    Arquivo 3D *
                  </label>
                  <label className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-dashed border-slate-400 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs text-slate-700 dark:text-[#E9EDF2] flex items-center justify-between cursor-pointer hover:border-[#F28C28]">
                    <span className="truncate">
                      {uploadFile ? `${uploadFile.name} (${formatBytesCompact(uploadFile.size)})` : 'Selecionar .glb, .gltf, .obj ou .stl'}
                    </span>
                    <Upload className="w-4 h-4 text-[#F28C28] shrink-0" />
                    <input
                      type="file"
                      accept=".glb,.gltf,.obj,.stl"
                      onChange={(e) => handleFilePick(e.target.files?.[0])}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowUploadForm(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-600 dark:text-[#9FB0C7] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={uploading || !uploadFile}
                  className="min-h-[40px] px-5 py-2 rounded-lg bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {uploading ? 'Salvando na Biblioteca...' : 'Salvar Modelo 3D'}
                </button>
              </div>
            </form>
          )}

          {/* Models Grid */}
          {filteredModels.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-300 dark:border-[#2A394E] bg-slate-50 dark:bg-[#101B2D]/60 space-y-2">
              <Box className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                Nenhum modelo 3D encontrado nesta categoria
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#9FB0C7] max-w-md mx-auto">
                Adicione arquivos GLB, GLTF, OBJ ou STL para manter seus modelos 3D salvos permanentemente e alternar a exibição sem perder arquivos.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredModels.map((model) => {
                const isActive = activeModelId === model.id;
                const isEditing = editingId === model.id;
                const isConfirmDelete = confirmDeleteId === model.id;
                const catLabel =
                  MODEL_3D_CATEGORIES.find((c) => c.key === model.category)?.label || model.category;

                return (
                  <div
                    key={model.id}
                    className={`rounded-2xl border p-3.5 transition-all flex flex-col justify-between gap-3 ${
                      isActive
                        ? 'border-[#F28C28] bg-amber-50/50 dark:bg-[#1B2738]'
                        : 'border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#172334]'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value as Model3DCategoryKey)}
                            className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                          >
                            {MODEL_3D_CATEGORIES.map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={editEquipmentId}
                            onChange={(e) => setEditEquipmentId(e.target.value)}
                            className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#101B2D] text-xs text-[#101B2D] dark:text-[#E9EDF2]"
                          >
                            <option value="">Sem vínculo</option>
                            {equipments.map((eq) => (
                              <option key={eq.id} value={eq.id}>
                                {eq.manufacturer} {eq.model}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-xs font-semibold text-slate-600 dark:text-[#9FB0C7] cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={handleSaveEdit}
                            className="px-3 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Salvar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start gap-3">
                          {model.thumbnailDataUrl ? (
                            <img
                              src={model.thumbnailDataUrl}
                              alt={model.name}
                              className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-[#2A394E] shrink-0 bg-[#101B2D]"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-[#101B2D] border border-[#2A394E] flex flex-col items-center justify-center shrink-0">
                              <Box className="w-6 h-6 text-[#F28C28]" />
                              <span className="text-[9px] font-bold uppercase text-slate-300 mt-0.5">
                                {model.format}
                              </span>
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-sm font-bold text-[#101B2D] dark:text-[#E9EDF2] truncate">
                                {model.name}
                              </h4>
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#101B2D] border border-slate-200 dark:border-[#2A394E] text-[10px] font-bold uppercase text-slate-700 dark:text-[#9FB0C7] shrink-0">
                                {model.format} • {formatBytesCompact(model.sizeBytes)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-[#9FB0C7] truncate">
                              {catLabel}
                              {model.equipmentModel ? ` • ${model.equipmentModel}` : ''}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-[#7C90AB]">
                              <span>v{model.version || 1}</span>
                              <span>•</span>
                              <span>{new Date(model.updatedAt || model.createdAt).toLocaleDateString('pt-BR')}</span>
                              {model.offlineCached ? (
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                                  <HardDrive className="w-3 h-3" />
                                  Offline OK
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-slate-400">
                                  <WifiOff className="w-3 h-3" />
                                  Somente rede
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {isConfirmDelete ? (
                          <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-red-700 dark:text-red-200">
                              Excluir permanentemente este arquivo 3D?
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#101B2D] border border-slate-300 dark:border-[#2A394E] text-xs font-semibold cursor-pointer"
                              >
                                Não
                              </button>
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(model.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Sim, Excluir
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-[#2A394E]">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectModel(model);
                                onClose();
                              }}
                              className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                                isActive
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#101B2D] dark:bg-[#F28C28] text-white dark:text-[#101B2D] hover:opacity-90'
                              }`}
                            >
                              <Box className="w-3.5 h-3.5" />
                              {isActive ? 'Em Exibição' : 'Abrir no Visualizador 3D'}
                            </button>

                            {!model.offlineCached && (
                              <button
                                type="button"
                                disabled={downloadingId === model.id}
                                onClick={() => handleDownloadOffline(model)}
                                title="Baixar para uso offline (IndexedDB)"
                                className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2A394E] text-xs font-semibold text-slate-700 dark:text-[#9FB0C7] hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                                {downloadingId === model.id ? '...' : 'Offline'}
                              </button>
                            )}

                            {canEditLibrary && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEdit(model)}
                                  aria-label={`Editar ${model.name}`}
                                  className="min-h-[40px] min-w-[40px] p-2 rounded-lg border border-slate-200 dark:border-[#2A394E] text-slate-600 dark:text-[#9FB0C7] hover:border-[#F28C28] inline-flex items-center justify-center cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(model.id)}
                                  aria-label={`Excluir ${model.name}`}
                                  className="min-h-[40px] min-w-[40px] p-2 rounded-lg border border-slate-200 dark:border-[#2A394E] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
