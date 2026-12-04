import React, { useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  QrCode,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AttachmentFile,
  ContentAccessLevel,
  EquipmentModel,
  LinkOpenMode,
  TechnicalCategory,
  TrainingContent,
  UserRole,
} from '../types/mining';
import { sanitizeTextInput, validateSafeUrl, validateUploadedFile } from '../utils/security';
import { buildAuthorizedQrPayload, decodeQrFromDataUrlOrFile, generateQrCodeDataUrl } from '../services/qrService';

interface ContentFormModalProps {
  initialContent?: TrainingContent | null;
  categories: TechnicalCategory[];
  equipmentList: EquipmentModel[];
  userName: string;
  userRole: UserRole;
  canHide?: boolean;
  onSave: (content: TrainingContent, isEdit: boolean) => void;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onOpenAiImageStudio: (initialImage?: string, onSelectGenerated?: (dataUrl: string) => void) => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const ContentFormModal: React.FC<ContentFormModalProps> = ({
  initialContent,
  categories,
  equipmentList,
  userName,
  userRole,
  canHide = false,
  onSave,
  onClose,
  onNotify,
  onOpenAiImageStudio,
}) => {
  const isEdit = Boolean(initialContent?.id);
  const isDuplicate = Boolean(!initialContent?.id && initialContent?.title);
  const manufacturers = Array.from(new Set(equipmentList.map((e) => e.manufacturer)));

  const MANUAL_TITLE_PRESETS = [
    'Manual do Operador',
    'Manual de Princípios Operacionais',
    'Manual de Falhas',
    'Manual de Montagem',
    'Plano de Manutenção',
    'Sales Manual',
  ];

  const defaultMfg = initialContent?.manufacturer || manufacturers[0] || 'HITACHI';
  const defaultEqModel =
    initialContent?.equipmentModel ||
    equipmentList.find((e) => e.manufacturer === defaultMfg)?.model ||
    equipmentList[0]?.model ||
    '';

  const [title, setTitle] = useState(initialContent?.title || '');
  const [description, setDescription] = useState(initialContent?.description || '');
  const [manufacturer, setManufacturer] = useState(defaultMfg);
  const [equipmentModel, setEquipmentModel] = useState(defaultEqModel);
  const [categoryId, setCategoryId] = useState(initialContent?.categoryId || categories[0]?.id || 'cat-manuais');
  const [subcategory, setSubcategory] = useState(initialContent?.subcategory || '');
  const [url, setUrl] = useState(initialContent?.url || '');
  const [linkOpenMode, setLinkOpenMode] = useState<LinkOpenMode>(initialContent?.linkOpenMode || 'external');
  const [videoUrl, setVideoUrl] = useState(initialContent?.videoUrl || '');
  const [coverImage, setCoverImage] = useState(initialContent?.coverImage || '');
  const [relatedImage, setRelatedImage] = useState(initialContent?.relatedImage || '');
  const [qrCodeImage, setQrCodeImage] = useState(initialContent?.qrCodeImage || '');
  const [qrCodePayload, setQrCodePayload] = useState(initialContent?.qrCodePayload || '');
  const [customQrUploaded, setCustomQrUploaded] = useState(false);
  const [keywordsText, setKeywordsText] = useState(initialContent?.keywords.join(', ') || '');
  const [attachments, setAttachments] = useState<AttachmentFile[]>(initialContent?.attachments || []);
  const [accessLevel, setAccessLevel] = useState<ContentAccessLevel>(initialContent?.accessLevel || 'public');
  const [isOfflineAvailable, setIsOfflineAvailable] = useState(initialContent?.isOfflineAvailable ?? true);
  const [hidden, setHidden] = useState<boolean>(Boolean(initialContent?.hidden));

  const filteredModels = equipmentList.filter((e) => e.manufacturer === manufacturer);

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'cover' | 'related' | 'qr'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify(check.error || 'Arquivo inválido.', 'error');
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (target === 'cover') setCoverImage(dataUrl);
    else if (target === 'related') setRelatedImage(dataUrl);
    else {
      setQrCodeImage(dataUrl);
      setCustomQrUploaded(true);
      const decoded = await decodeQrFromDataUrlOrFile(dataUrl);
      if (decoded) {
        setQrCodePayload(decoded);
        if (!url && /^https?:\/\//i.test(decoded)) {
          setUrl(decoded);
        }
        onNotify(`QR Code lido com sucesso: ${decoded}`, 'success');
      } else {
        onNotify('Imagem de QR Code anexada.', 'info');
      }
    }
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    for (const file of Array.from(files)) {
      const check = validateUploadedFile(file, 'any');
      if (!check.ok) {
        onNotify(check.error || 'Arquivo não permitido.', 'error');
        continue;
      }
      const dataUrl = await readFileAsDataUrl(file);
      const kind: AttachmentFile['kind'] =
        file.type === 'application/pdf'
          ? 'pdf'
          : file.type.startsWith('image/')
          ? 'image'
          : 'document';
      const attachment: AttachmentFile = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: file.type,
        size: file.size,
        kind,
        dataUrl,
        addedAt: new Date().toISOString(),
      };
      setAttachments((prev) => [...prev, attachment]);
      onNotify(`Arquivo anexado: ${file.name}`, 'success');
    }
    e.target.value = '';
  };

  const handleGenerateQr = async () => {
    const urlCheck = validateSafeUrl(url);
    if (!urlCheck.valid) {
      onNotify(urlCheck.reason || 'URL Vinculada inválida para gerar QR Code.', 'error');
      return;
    }
    const id = initialContent?.id || `cnt-${Date.now()}`;
    const payload = buildAuthorizedQrPayload({
      id,
      manufacturer,
      equipmentModel,
      title: title || 'Treinamento Técnico',
      url: urlCheck.normalized,
    });
    const qrImg = await generateQrCodeDataUrl(payload);
    setQrCodePayload(payload);
    setQrCodeImage(qrImg);
    setCustomQrUploaded(false);
    onNotify(
      urlCheck.normalized
        ? `QR Code gerado com a URL Vinculada: ${urlCheck.normalized}`
        : 'QR Code exclusivo gerado para este treinamento.',
      'success'
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = sanitizeTextInput(title, 180);
    if (!cleanTitle) {
      onNotify('Informe o nome do conteúdo.', 'error');
      return;
    }

    const urlCheck = validateSafeUrl(url);
    if (!urlCheck.valid) {
      onNotify(urlCheck.reason || 'URL inválida.', 'error');
      return;
    }
    const videoCheck = validateSafeUrl(videoUrl);
    if (!videoCheck.valid) {
      onNotify(`URL de vídeo inválida: ${videoCheck.reason}`, 'error');
      return;
    }

    const cat = categories.find((c) => c.id === categoryId);
    const id = initialContent?.id || `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    const prevAutoPayload = initialContent ? buildAuthorizedQrPayload(initialContent) : '';
    const autoPayload = buildAuthorizedQrPayload({
      id,
      manufacturer,
      equipmentModel,
      title: cleanTitle,
      url: urlCheck.normalized,
    });
    const urlChanged = urlCheck.normalized !== (initialContent?.url || '');
    const shouldRefreshQrForLinkedUrl =
      Boolean(urlCheck.normalized) &&
      (!qrCodePayload || qrCodePayload === prevAutoPayload || (urlChanged && !customQrUploaded));

    const finalPayload = shouldRefreshQrForLinkedUrl ? autoPayload : qrCodePayload || autoPayload;
    const finalQrImage =
      shouldRefreshQrForLinkedUrl || !qrCodeImage
        ? await generateQrCodeDataUrl(finalPayload)
        : qrCodeImage;

    const record: TrainingContent = {
      id,
      title: cleanTitle,
      description: sanitizeTextInput(description, 4000),
      manufacturer: sanitizeTextInput(manufacturer, 80).toUpperCase(),
      equipmentModel: sanitizeTextInput(equipmentModel, 80).toUpperCase(),
      categoryId,
      categoryName: cat?.name || 'Geral',
      subcategory: sanitizeTextInput(subcategory, 120),
      url: urlCheck.normalized,
      linkOpenMode,
      coverImage,
      relatedImage,
      qrCodeImage: finalQrImage,
      qrCodePayload: finalPayload,
      videoUrl: videoCheck.normalized,
      keywords: keywordsText
        .split(',')
        .map((k) => sanitizeTextInput(k, 40))
        .filter(Boolean)
        .slice(0, 15),
      attachments,
      isFavorite: initialContent?.isFavorite ?? false,
      isOfflineAvailable,
      accessLevel,
      createdBy: initialContent?.createdBy || userName,
      createdByRole: initialContent?.createdByRole || userRole,
      createdAt: initialContent?.createdAt || now,
      updatedAt: now,
      syncStatus: 'pending',
      isTemplate: false,
      hidden: canHide ? hidden : initialContent?.hidden,
    };

    onSave(record, isEdit);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-y-auto">
      <div className="bg-white dark:bg-[#131E2E] w-full max-w-3xl rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#2A394E] shadow-2xl overflow-hidden my-0 sm:my-auto max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#101B2D] dark:bg-[#0E1726] text-white px-5 sm:px-6 py-4 flex items-center justify-between shrink-0 border-b border-transparent dark:border-[#2A394E]">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold">
              {isEdit
                ? 'Editar Conteúdo Técnico'
                : isDuplicate
                ? 'Duplicar Manual / Conteúdo Técnico'
                : 'Adicionar Conteúdo Técnico'}
            </h2>
            <p className="text-xs text-slate-300 dark:text-[#9FB0C7] mt-0.5">
              Vincule equipamento, imagens, links do Google Drive, PDFs e QR Code para acesso online e offline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Fabricante *
              </label>
              <input
                list="lion-manufacturers-list"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value.toUpperCase())}
                required
                placeholder="Ex: HITACHI"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
              <datalist id="lion-manufacturers-list">
                {manufacturers.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Modelo do Equipamento *
              </label>
              <input
                list="lion-models-list"
                value={equipmentModel}
                onChange={(e) => setEquipmentModel(e.target.value.toUpperCase())}
                required
                placeholder="Ex: EX1200-7"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
              <datalist id="lion-models-list">
                {(filteredModels.length > 0 ? filteredModels : equipmentList).map((eq) => (
                  <option key={eq.id} value={eq.model} />
                ))}
              </datalist>
              {filteredModels.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {filteredModels.map((eq) => (
                    <button
                      key={eq.id}
                      type="button"
                      onClick={() => setEquipmentModel(eq.model)}
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold cursor-pointer ${
                        equipmentModel.toUpperCase() === eq.model.toUpperCase()
                          ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                          : 'bg-slate-50 dark:bg-[#1B2738] text-slate-600 dark:text-[#9FB0C7] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                      }`}
                    >
                      {eq.model}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Categoria Técnica *
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Subcategoria
              </label>
              <input
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                placeholder="Ex: Bombas Axiais e Válvulas"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
              Nome do Conteúdo / Manual *
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="Ex: Manual do Operador"
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
            />
            {categoryId === 'cat-manuais' && (
              <div className="mt-2 space-y-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-[#9FB0C7] block">
                  Sugestões rápidas de manual (toque para preencher):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {MANUAL_TITLE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTitle(preset)}
                      className={`px-2.5 py-1 min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                        title.trim().toLowerCase() === preset.toLowerCase()
                          ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                          : 'bg-slate-50 dark:bg-[#1B2738] text-slate-700 dark:text-[#E9EDF2] border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
              Descrição Técnica
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descreva funcionamento, componentes, circuitos, procedimentos ou diagnóstico..."
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
            />
          </div>

          {/* URLs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                URL Vinculada / Link do Google Drive
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://drive.google.com/file/d/.../view"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
              {(url.includes('drive.google.com') || url.includes('docs.google.com')) && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 font-medium">
                  Link do Google Drive detectado — será aberto diretamente no App do celular e no QR Code.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Modo de Abertura
              </label>
              <select
                value={linkOpenMode}
                onChange={(e) => setLinkOpenMode(e.target.value as LinkOpenMode)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              >
                <option value="external">Navegador Externo</option>
                <option value="internal">Visualizador Interno</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Link de Vídeo de Treinamento
              </label>
              <input
                type="text"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://... (opcional)"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Palavras-chave (separadas por vírgula)
              </label>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="EX1200-7, hidráulica, pressão piloto"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] bg-white dark:bg-[#1B2738] text-sm text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              />
            </div>
          </div>

          {/* Media & QR Uploads */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            {/* Cover Image */}
            <div className="border border-slate-200 dark:border-[#2A394E] rounded-xl p-3 bg-slate-50/70 dark:bg-[#1B2738] flex flex-col gap-2">
              <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-[#F28C28]" />
                Imagem de Capa
              </span>
              {coverImage && (
                <div className="relative">
                  <img
                    src={coverImage}
                    alt="Capa"
                    className="w-full h-24 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E]"
                  />
                  <button
                    type="button"
                    onClick={() => setCoverImage('')}
                    aria-label="Remover capa"
                    className="absolute top-1.5 right-1.5 p-1 rounded bg-black/70 text-white hover:bg-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
              <label className="px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] text-center cursor-pointer hover:border-[#F28C28]">
                Selecionar JPG/PNG
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, 'cover')}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  onOpenAiImageStudio(coverImage || undefined, (generated) => setCoverImage(generated))
                }
                className="px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#202A36] dark:hover:bg-[#2A394E] border border-transparent dark:border-[#2A394E] cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F28C28]" />
                {coverImage ? 'Editar com IA' : 'Gerar Capa com IA'}
              </button>
            </div>

            {/* Related Image */}
            <div className="border border-slate-200 dark:border-[#2A394E] rounded-xl p-3 bg-slate-50/70 dark:bg-[#1B2738] flex flex-col gap-2">
              <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-[#F28C28]" />
                Imagem do Componente
              </span>
              {relatedImage && (
                <div className="relative">
                  <img
                    src={relatedImage}
                    alt="Componente"
                    className="w-full h-24 object-cover rounded-lg border border-slate-200 dark:border-[#2A394E]"
                  />
                  <button
                    type="button"
                    onClick={() => setRelatedImage('')}
                    aria-label="Remover imagem do componente"
                    className="absolute top-1.5 right-1.5 p-1 rounded bg-black/70 text-white hover:bg-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
              <label className="px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] text-center cursor-pointer hover:border-[#F28C28]">
                Selecionar JPG/PNG
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, 'related')}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  onOpenAiImageStudio(relatedImage || undefined, (generated) => setRelatedImage(generated))
                }
                className="px-3 py-1.5 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-[11px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#202A36] dark:hover:bg-[#2A394E] border border-transparent dark:border-[#2A394E] cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F28C28]" />
                {relatedImage ? 'Editar com IA' : 'Gerar Diagrama IA'}
              </button>
            </div>

            {/* QR Code */}
            <div className="border border-slate-200 dark:border-[#2A394E] rounded-xl p-3 bg-slate-50/70 dark:bg-[#1B2738] flex flex-col gap-2">
              <span className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-[#F28C28]" />
                QR Code Vinculado
              </span>
              {qrCodeImage && (
                <div className="relative mx-auto">
                  <img
                    src={qrCodeImage}
                    alt="QR Code"
                    className="w-24 h-24 object-contain rounded-lg border border-slate-200 bg-white p-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setQrCodeImage('');
                      setQrCodePayload('');
                      setCustomQrUploaded(false);
                    }}
                    aria-label="Remover QR Code"
                    className="absolute -top-1.5 -right-1.5 p-1 rounded bg-black/75 text-white hover:bg-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
              <label className="px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-300 dark:border-[#2A394E] text-xs font-medium text-[#101B2D] dark:text-[#E9EDF2] text-center cursor-pointer hover:border-[#F28C28]">
                Anexar / Ler QR
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, 'qr')}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={handleGenerateQr}
                className="px-3 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] text-[11px] font-semibold hover:bg-[#e07d1d] cursor-pointer"
              >
                {url.trim() ? 'Gerar QR da URL Vinculada' : 'Gerar QR Próprio'}
              </button>
              {qrCodePayload && (
                <p className="text-[10px] font-mono text-slate-500 dark:text-[#9FB0C7] truncate" title={qrCodePayload}>
                  {qrCodePayload}
                </p>
              )}
            </div>
          </div>

          {/* PDFs & Documents */}
          <div className="border border-slate-200 dark:border-[#2A394E] rounded-xl p-4 bg-slate-50/50 dark:bg-[#1B2738]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  Arquivos PDF, Imagens e Documentos Técnicos (Offline)
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                  Armazenados localmente no IndexedDB para consulta sem internet em mina.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#101B2D] dark:bg-[#202A36] text-white text-xs font-semibold hover:bg-[#202A36] dark:hover:bg-[#2A394E] border border-transparent dark:border-[#2A394E] cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#F28C28]" />
                Anexar PDF / Arquivo
                <input
                  type="file"
                  multiple
                  accept=".pdf,image/*,.doc,.docx,.xlsx,.txt"
                  onChange={handleAttachmentUpload}
                  className="hidden"
                />
              </label>
            </div>

            {attachments.length > 0 ? (
              <ul className="space-y-1.5">
                {attachments.map((att) => (
                  <li
                    key={att.id}
                    className="flex items-center justify-between bg-white dark:bg-[#131E2E] px-3 py-2 rounded-lg border border-slate-200 dark:border-[#2A394E] text-xs"
                  >
                    <span className="flex items-center gap-2 truncate text-[#101B2D] dark:text-[#E9EDF2]">
                      <FileText className="w-4 h-4 text-[#F28C28] shrink-0" />
                      <span className="font-medium truncate">{att.name}</span>
                      <span className="text-slate-400 dark:text-[#7C90AB] font-mono shrink-0">
                        ({Math.max(1, Math.round(att.size / 1024))} KB)
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      aria-label="Remover anexo"
                      className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-400 dark:text-[#7C90AB]">Nenhum documento anexado ainda.</p>
            )}
          </div>

          {/* Security & Offline Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2] mb-1">
                Nível de Acesso
              </label>
              <select
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value as ContentAccessLevel)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-sm bg-white dark:bg-[#1B2738] text-[#101B2D] dark:text-[#E9EDF2] focus:border-[#F28C28] focus:outline-none"
              >
                <option value="public">Público Autorizado (Todos os Perfis)</option>
                <option value="restricted">Restrito (Somente Admin / Instrutor)</option>
              </select>
            </div>

            <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] cursor-pointer">
              <input
                type="checkbox"
                checked={isOfflineAvailable}
                onChange={(e) => setIsOfflineAvailable(e.target.checked)}
                className="w-4 h-4 accent-[#F28C28]"
              />
              <div>
                <span className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                  Disponibilizar para Offline
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                  Mantém imagens, QR e anexos salvos no dispositivo.
                </span>
              </div>
            </label>

            {canHide && (
              <label className="sm:col-span-2 flex items-center gap-3 p-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hidden}
                  onChange={(e) => setHidden(e.target.checked)}
                  className="w-4 h-4 accent-[#F28C28]"
                />
                <div>
                  <span className="block text-xs font-semibold text-[#101B2D] dark:text-[#E9EDF2]">
                    Ocultar conteúdo da biblioteca (Somente Admin)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-[#9FB0C7]">
                    Mantém o treinamento salvo apenas no painel ADMIN sem exibir para instrutores e alunos.
                  </span>
                </div>
              </label>
            )}
          </div>

          {/* Submit Footer */}
          <div className="pt-4 pb-[env(safe-area-inset-bottom)] border-t border-slate-200 dark:border-[#2A394E] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-lg border border-slate-300 dark:border-[#2A394E] text-sm font-medium text-slate-700 dark:text-[#9FB0C7] hover:bg-slate-50 dark:hover:bg-[#1B2738] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-6 py-2.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-sm font-bold transition-colors cursor-pointer"
            >
              {isEdit ? 'Salvar Alterações' : 'Salvar Conteúdo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
