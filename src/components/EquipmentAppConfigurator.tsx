import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  CheckSquare,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Link2,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Save,
  Smartphone,
  Square,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  ALL_EQUIPMENT_PUBLICATION_FIELDS,
  AppExternalLinkItem,
  AppModel3DLibraryConfig,
  EquipmentModel,
  EquipmentPublicationFieldKey,
  EquipmentPublicationSections,
  EquipmentSpecFieldKey,
  Model3DLibraryConnectionStatus,
  Model3DLibrarySourceType,
  RemoteModel3DItem,
  ScopedAppPackage,
  ScopedEquipmentDataSelection,
  TrainingContent,
} from '../types/mining';
import {
  EQUIPMENT_PUBLICATION_FIELD_META,
  buildAppExclusiveUrl,
  buildEmptyPublicationSections,
  createScopedAppPackage,
  deriveAppModuleSectionsFromPublication,
  downloadEquipmentAndroidProject,
  generatePublicationCode,
  normalizePublicationSectionsClient,
  normalizeSectionOrderClient,
  saveAppModel3DLibraryConfig,
  slugifyAppName,
  testApp3DLibraryUrl,
} from '../services/scopedAppService';
import { listRemoteModelsForApp } from '../services/remote3DLibraryService';
import { validateSafeUrl } from '../utils/security';

interface EquipmentAppConfiguratorProps {
  equipmentList: EquipmentModel[];
  contents: TrainingContent[];
  existingApp?: ScopedAppPackage | null;
  initialEquipmentId?: string;
  savedAppsCount: number;
  userName: string;
  accentColor: string;
  onSaveDraft: (pkg: ScopedAppPackage) => Promise<ScopedAppPackage | void>;
  onPublishApp: (pkg: ScopedAppPackage) => Promise<ScopedAppPackage | void>;
  onUnpublishApp?: (appId: string) => Promise<void>;
  onPreviewClient: (pkg: ScopedAppPackage) => void;
  onEditEquipment?: (eq: EquipmentModel) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onCancel?: () => void;
}

const isRealValue = (val?: string | null): boolean => {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return (
    lower !== 'não informado' &&
    lower !== 'nao informado' &&
    lower !== 'não cadastrado' &&
    lower !== 'nao cadastrado'
  );
};

const SPEC_LABELS: Array<{ key: EquipmentSpecFieldKey; label: string }> = [
  { key: 'operatingWeight', label: 'Peso Operacional' },
  { key: 'enginePower', label: 'Potência do Motor' },
  { key: 'bucketOrPayload', label: 'Caçamba / Carga Útil' },
  { key: 'hydraulicPressure', label: 'Pressão Hidráulica' },
];

export const EquipmentAppConfigurator: React.FC<EquipmentAppConfiguratorProps> = ({
  equipmentList,
  contents,
  existingApp,
  initialEquipmentId,
  savedAppsCount,
  userName,
  accentColor,
  onSaveDraft,
  onPublishApp,
  onUnpublishApp,
  onPreviewClient,
  onEditEquipment,
  onNotify,
  onCancel,
}) => {
  const [selectedEqId, setSelectedEqId] = useState<string>(
    existingApp?.targetId || initialEquipmentId || equipmentList[0]?.id || ''
  );

  const equipment = useMemo(
    () => equipmentList.find((e) => e.id === selectedEqId) || equipmentList[0] || null,
    [equipmentList, selectedEqId]
  );

  const nonHiddenContents = useMemo(() => contents.filter((c) => !c.hidden), [contents]);

  const equipmentContents = useMemo(() => {
    if (!equipment) return [];
    const m = equipment.model.trim().toLowerCase();
    const mfg = equipment.manufacturer.trim().toLowerCase();
    return nonHiddenContents.filter(
      (c) =>
        c.equipmentModel.trim().toLowerCase() === m &&
        (!c.manufacturer.trim() || c.manufacturer.trim().toLowerCase() === mfg)
    );
  }, [equipment, nonHiddenContents]);

  const [appName, setAppName] = useState(
    existingApp?.appName || (equipment ? `${equipment.manufacturer} ${equipment.model}` : '')
  );
  const [shortName, setShortName] = useState(
    existingApp?.shortName || (equipment ? equipment.model.slice(0, 12) : '')
  );
  const [slug, setSlug] = useState(
    existingApp?.slug || (equipment ? slugifyAppName(equipment.model) : '')
  );
  const [subtitle, setSubtitle] = useState(
    existingApp?.subtitle || 'Aplicativo Técnico Individual'
  );
  const [description, setDescription] = useState(existingApp?.description || '');
  const [customAccent, setCustomAccent] = useState(
    existingApp?.accentColor || accentColor || '#F28C28'
  );
  const [customTheme, setCustomTheme] = useState(existingApp?.themeColor || '#101B2D');
  const [expiresAt, setExpiresAt] = useState(existingApp?.expiresAt || '');
  const [downloadingApk, setDownloadingApk] = useState(false);

  const [pubSections, setPubSections] = useState<EquipmentPublicationSections>(() =>
    existingApp
      ? normalizePublicationSectionsClient(existingApp.publicationSections, {
          selectedEquipmentData: existingApp.selectedEquipmentData,
          enabledSections: existingApp.enabledSections,
          allowedComponentIds: existingApp.allowedComponentIds,
        })
      : buildEmptyPublicationSections()
  );

  const [sectionOrder, setSectionOrder] = useState<EquipmentPublicationFieldKey[]>(() =>
    normalizeSectionOrderClient(existingApp?.sectionOrder)
  );

  const [selectedSpecFields, setSelectedSpecFields] = useState<EquipmentSpecFieldKey[]>(() =>
    existingApp?.selectedEquipmentData?.specFields || [
      'operatingWeight',
      'enginePower',
      'bucketOrPayload',
      'hydraulicPressure',
    ]
  );
  const [selected3DAssetIds, setSelected3DAssetIds] = useState<string[]>(() =>
    existingApp?.selectedEquipmentData?.selected3DAssetIds || []
  );
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>(
    () => existingApp?.selectedContentIds || []
  );
  const [allowedComponentIds, setAllowedComponentIds] = useState<string[]>(
    () => existingApp?.allowedComponentIds || []
  );
  const [allowedAttachmentIds, setAllowedAttachmentIds] = useState<string[]>(
    () => existingApp?.allowedAttachmentIds || []
  );
  const [selectedGalleryIds, setSelectedGalleryIds] = useState<string[]>(
    () => existingApp?.selectedGalleryIds || []
  );
  const [externalLinks, setExternalLinks] = useState<AppExternalLinkItem[]>(
    () => existingApp?.externalLinks || []
  );
  const [newExtTitle, setNewExtTitle] = useState('');
  const [newExtUrl, setNewExtUrl] = useState('');
  const [busyAction, setBusyAction] = useState<'draft' | 'publish' | 'unpublish' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Per-app 3D Model Library URL Config
  const [libName, setLibName] = useState<string>(
    existingApp?.model3DLibraryConfig?.libraryName ||
      (equipment ? `Biblioteca 3D · ${equipment.model}` : 'Biblioteca 3D do Equipamento')
  );
  const [libSourceUrl, setLibSourceUrl] = useState<string>(
    existingApp?.model3DLibraryConfig?.sourceUrl || ''
  );
  const [libSourceType, setLibSourceType] = useState<Model3DLibrarySourceType>(
    existingApp?.model3DLibraryConfig?.sourceType || 'auto'
  );
  const [libDescription, setLibDescription] = useState<string>(
    existingApp?.model3DLibraryConfig?.description || ''
  );
  const [libConnectionStatus, setLibConnectionStatus] = useState<Model3DLibraryConnectionStatus>(
    existingApp?.model3DLibraryConfig?.connectionStatus || 'untested'
  );
  const [libLastSyncAt, setLibLastSyncAt] = useState<string | undefined>(
    existingApp?.model3DLibraryConfig?.lastSyncAt
  );
  const [libLastSyncCount, setLibLastSyncCount] = useState<number | undefined>(
    existingApp?.model3DLibraryConfig?.lastSyncCount
  );
  const [libLastError, setLibLastError] = useState<string | undefined>(
    existingApp?.model3DLibraryConfig?.lastError
  );
  const [libRemoteFiles, setLibRemoteFiles] = useState<RemoteModel3DItem[]>([]);
  const [libShowFiles, setLibShowFiles] = useState(false);
  const [libBusy, setLibBusy] = useState<'test' | 'save' | 'sync' | 'preview' | null>(null);

  // Sync defaults cleanly when switching equipment while creating a new app
  useEffect(() => {
    if (existingApp || !equipment) return;
    setAppName(`${equipment.manufacturer} ${equipment.model}`);
    setShortName(equipment.model.slice(0, 12));
    setSlug(slugifyAppName(equipment.model));
    setPubSections(buildEmptyPublicationSections());
    setSelectedContentIds([]);
    setSelected3DAssetIds(
      (equipment.model3DAssets || [])
        .filter((a) => a.id !== 'default-procedural-3d')
        .map((a) => a.id)
    );
    setAllowedComponentIds([]);
    setAllowedAttachmentIds([]);
    setSelectedGalleryIds([]);
    setLibName(`Biblioteca 3D · ${equipment.model}`);
    setLibSourceUrl('');
    setLibSourceType('auto');
    setLibDescription('');
    setLibConnectionStatus('untested');
    setLibLastSyncAt(undefined);
    setLibLastSyncCount(undefined);
    setLibLastError(undefined);
    setLibRemoteFiles([]);
    setLibShowFiles(false);
  }, [equipment?.id, existingApp]);

  const custom3DAssets = useMemo(
    () =>
      (equipment?.model3DAssets || []).filter((a) => a.id !== 'default-procedural-3d'),
    [equipment]
  );

  const equipmentComponents = useMemo(() => {
    const map = equipment?.trainingProject?.components || {};
    return Object.entries(map).map(([key, comp]) => ({
      id: comp.componentId || key,
      key,
      name: comp.name || comp.technicalCode || key,
      attachments: comp.attachments || [],
    }));
  }, [equipment]);

  const categorizedContents = useMemo(() => {
    const diagrams: TrainingContent[] = [];
    const manuals: TrainingContent[] = [];
    const videos: TrainingContent[] = [];
    const inspections: TrainingContent[] = [];
    const trainings: TrainingContent[] = [];

    for (const c of equipmentContents) {
      const catId = (c.categoryId || '').toLowerCase();
      const catName = (c.categoryName || '').toLowerCase();
      const title = (c.title || '').toLowerCase();

      if (
        catId === 'cat-diagramas' ||
        /diagrama|esquema|blueprint|schematic/.test(catName) ||
        /diagrama|esquema|schematic/.test(title)
      ) {
        diagrams.push(c);
      } else if (catId === 'cat-manuais' || /manual|cat[aá]logo|catalogo/.test(catName)) {
        manuals.push(c);
      } else if (catId === 'cat-inspecao' || /inspe[cç][aã]o|checklist|preventiva/.test(catName)) {
        inspections.push(c);
      } else if (
        catId === 'cat-videos' ||
        (Boolean(c.videoUrl?.trim()) && !c.url?.trim() && c.attachments.length === 0)
      ) {
        videos.push(c);
      } else {
        trainings.push(c);
      }
    }
    return { diagrams, manuals, videos, inspections, trainings };
  }, [equipmentContents]);

  const fieldRegistrationInfo = useMemo(() => {
    const info: Record<EquipmentPublicationFieldKey, { hasData: boolean; summary: string }> = {
      mainImage: {
        hasData: Boolean(equipment?.image?.trim()),
        summary: equipment?.image?.trim() ? 'Foto principal cadastrada' : 'Não cadastrado',
      },
      model3d: {
        hasData: custom3DAssets.length > 0,
        summary:
          custom3DAssets.length > 0
            ? `${custom3DAssets.length} arquivo(s) 3D`
            : 'Nenhum modelo 3D importado',
      },
      generalInfo: {
        hasData:
          isRealValue(equipment?.description) || isRealValue(equipment?.subsystems?.generalInfo),
        summary:
          isRealValue(equipment?.description) || isRealValue(equipment?.subsystems?.generalInfo)
            ? 'Texto cadastrado'
            : 'Não cadastrado',
      },
      technicalSpecs: {
        hasData: Boolean(
          equipment &&
            (isRealValue(equipment.operatingWeight) ||
              isRealValue(equipment.enginePower) ||
              isRealValue(equipment.bucketOrPayload) ||
              isRealValue(equipment.hydraulicPressure))
        ),
        summary: equipment
          ? `${
              [
                equipment.operatingWeight,
                equipment.enginePower,
                equipment.bucketOrPayload,
                equipment.hydraulicPressure,
              ].filter((v) => isRealValue(v)).length
            }/4 especificações reais`
          : 'Não cadastrado',
      },
      engine: {
        hasData: isRealValue(equipment?.subsystems?.engine),
        summary: isRealValue(equipment?.subsystems?.engine) ? 'Cadastrado' : 'Não cadastrado',
      },
      hydraulicSystem: {
        hasData: isRealValue(equipment?.subsystems?.hydraulicSystem),
        summary: isRealValue(equipment?.subsystems?.hydraulicSystem)
          ? 'Cadastrado'
          : 'Não cadastrado',
      },
      electricalSystem: {
        hasData: isRealValue(equipment?.subsystems?.electricalSystem),
        summary: isRealValue(equipment?.subsystems?.electricalSystem)
          ? 'Cadastrado'
          : 'Não cadastrado',
      },
      coolingSystem: {
        hasData: isRealValue(equipment?.subsystems?.coolingSystem),
        summary: isRealValue(equipment?.subsystems?.coolingSystem)
          ? 'Cadastrado'
          : 'Não cadastrado',
      },
      undercarriage: {
        hasData: isRealValue(equipment?.subsystems?.undercarriage),
        summary: isRealValue(equipment?.subsystems?.undercarriage)
          ? 'Cadastrado'
          : 'Não cadastrado',
      },
      components: {
        hasData: equipmentComponents.length > 0,
        summary:
          equipmentComponents.length > 0
            ? `${equipmentComponents.length} componente(s) 3D`
            : 'Não cadastrado',
      },
      diagrams: {
        hasData: categorizedContents.diagrams.length > 0,
        summary: `${categorizedContents.diagrams.length} diagrama(s)`,
      },
      manuals: {
        hasData: categorizedContents.manuals.length > 0,
        summary: `${categorizedContents.manuals.length} manual(is)`,
      },
      videos: {
        hasData:
          categorizedContents.videos.length > 0 ||
          equipmentContents.some((c) => Boolean(c.videoUrl?.trim())),
        summary: `${
          equipmentContents.filter((c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl?.trim()))
            .length
        } vídeo(s)`,
      },
      inspectionProcedures: {
        hasData:
          isRealValue(equipment?.subsystems?.inspectionProcedures) ||
          categorizedContents.inspections.length > 0,
        summary:
          categorizedContents.inspections.length > 0
            ? `${categorizedContents.inspections.length} procedimento(s)`
            : isRealValue(equipment?.subsystems?.inspectionProcedures)
            ? 'Texto de inspeção cadastrado'
            : 'Não cadastrado',
      },
      trainingContents: {
        hasData:
          categorizedContents.trainings.length > 0 ||
          Boolean(equipment?.trainingProject?.guidedTrainings?.length) ||
          Boolean(equipment?.trainingProject?.faultSimulations?.length) ||
          Boolean(equipment?.trainingProject?.assessments?.length),
        summary: `${categorizedContents.trainings.length} treinamento(s)`,
      },
      externalLinks: {
        hasData: externalLinks.length > 0,
        summary: `${externalLinks.length} link(s) configurados`,
      },
      imageGallery: {
        hasData: Boolean(equipment?.galleryImages?.length),
        summary: `${equipment?.galleryImages?.length || 0} foto(s) na galeria`,
      },
    };
    return info;
  }, [equipment, custom3DAssets, equipmentComponents, categorizedContents, equipmentContents, externalLinks]);

  const toggleSection = (key: EquipmentPublicationFieldKey) => {
    setPubSections((prev) => {
      const nextVal = !prev[key];
      // Helpful auto-select of child items when turning a section ON if nothing was checked yet
      if (nextVal) {
        if (key === 'model3d' && selected3DAssetIds.length === 0 && custom3DAssets.length > 0) {
          setSelected3DAssetIds(custom3DAssets.map((a) => a.id));
        }
        if (key === 'components' && allowedComponentIds.length === 0 && equipmentComponents.length > 0) {
          setAllowedComponentIds(equipmentComponents.map((c) => c.id));
          const attIds = equipmentComponents.flatMap((c) => c.attachments.map((a) => a.id));
          setAllowedAttachmentIds((prevAtts) => Array.from(new Set([...prevAtts, ...attIds])));
        }
        if (key === 'imageGallery' && selectedGalleryIds.length === 0 && equipment?.galleryImages?.length) {
          setSelectedGalleryIds(equipment.galleryImages.map((g) => g.id));
        }
        if (key === 'diagrams' && categorizedContents.diagrams.length > 0) {
          const ids = categorizedContents.diagrams.map((c) => c.id);
          setSelectedContentIds((prevC) => Array.from(new Set([...prevC, ...ids])));
        }
        if (key === 'manuals' && categorizedContents.manuals.length > 0) {
          const ids = categorizedContents.manuals.map((c) => c.id);
          setSelectedContentIds((prevC) => Array.from(new Set([...prevC, ...ids])));
        }
        if (key === 'videos') {
          const ids = equipmentContents
            .filter((c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl?.trim()))
            .map((c) => c.id);
          if (ids.length > 0) {
            setSelectedContentIds((prevC) => Array.from(new Set([...prevC, ...ids])));
          }
        }
        if (key === 'inspectionProcedures' && categorizedContents.inspections.length > 0) {
          const ids = categorizedContents.inspections.map((c) => c.id);
          setSelectedContentIds((prevC) => Array.from(new Set([...prevC, ...ids])));
        }
        if (key === 'trainingContents' && categorizedContents.trainings.length > 0) {
          const ids = categorizedContents.trainings.map((c) => c.id);
          setSelectedContentIds((prevC) => Array.from(new Set([...prevC, ...ids])));
        }
      }
      return { ...prev, [key]: nextVal };
    });
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    setSectionOrder((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, item);
      return copy;
    });
  };

  const toggleIdInList = (
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    id: string
  ) => {
    setList((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAddExternalLink = () => {
    if (!newExtTitle.trim() || !newExtUrl.trim()) {
      onNotify('Informe título e URL válida.', 'error');
      return;
    }
    const check = validateSafeUrl(newExtUrl.trim());
    if (!check.valid || !check.normalized) {
      onNotify(check.reason || 'URL inválida.', 'error');
      return;
    }
    setExternalLinks((prev) => [
      ...prev,
      {
        id: `ext-${Date.now()}`,
        title: newExtTitle.trim(),
        url: check.normalized!,
        category: 'Link Externo',
      },
    ]);
    setNewExtTitle('');
    setNewExtUrl('');
    setPubSections((prev) => ({ ...prev, externalLinks: true }));
  };

  const buildPackage = async (forPublish: boolean): Promise<ScopedAppPackage | null> => {
    if (!equipment) {
      onNotify('Cadastre ao menos um equipamento antes de configurar um aplicativo.', 'error');
      return null;
    }
    if (!appName.trim()) {
      onNotify('Informe o nome do aplicativo individual.', 'error');
      return null;
    }

    const eqData: ScopedEquipmentDataSelection = {
      specFields: pubSections.technicalSpecs ? selectedSpecFields : [],
      includeDescription: pubSections.generalInfo,
      includePhoto: pubSections.mainImage,
      include3DModel: pubSections.model3d,
      selected3DAssetIds: pubSections.model3d ? selected3DAssetIds : [],
    };

    const currentLibConfig: AppModel3DLibraryConfig | undefined =
      libSourceUrl.trim() || existingApp?.model3DLibraryConfig
        ? {
            libraryName: libName.trim() || `Biblioteca 3D · ${equipment.model}`,
            equipmentId: equipment.id,
            sourceUrl: libSourceUrl.trim(),
            sourceType: libSourceType,
            description: libDescription.trim() || undefined,
            connectionStatus: libConnectionStatus,
            lastSyncAt: libLastSyncAt,
            lastSyncCount: libLastSyncCount,
            lastError: libLastError,
          }
        : undefined;

    const pkg = await createScopedAppPackage({
      existingId: existingApp?.id,
      publicationCode:
        existingApp?.publicationCode ||
        generatePublicationCode(equipment.model, savedAppsCount + 1),
      slug: slugifyAppName(slug || shortName || equipment.model),
      scopeType: 'equipment',
      targetId: equipment.id,
      targetLabel: `${equipment.manufacturer} ${equipment.model}`,
      appName: appName.trim(),
      shortName: shortName.trim().slice(0, 12) || equipment.model.slice(0, 12),
      subtitle: subtitle.trim() || 'Aplicativo Técnico Individual',
      description: description.trim(),
      accentColor: customAccent,
      themeColor: customTheme,
      iconUrl: pubSections.mainImage ? equipment.image : undefined,
      bannerImageUrl: pubSections.mainImage ? equipment.image : '',
      selectedContentIds,
      selectedEquipmentData: eqData,
      publicationSections: pubSections,
      sectionOrder,
      allowedComponentIds: pubSections.components ? allowedComponentIds : [],
      allowedAttachmentIds,
      selectedGalleryIds: pubSections.imageGallery ? selectedGalleryIds : [],
      enabledSections: deriveAppModuleSectionsFromPublication(pubSections),
      externalLinks: pubSections.externalLinks ? externalLinks : [],
      model3DLibraryConfig: currentLibConfig,
      version: existingApp ? existingApp.version + 1 : 1,
      published: forPublish ? true : Boolean(existingApp?.published),
      publicationStatus: forPublish
        ? 'published'
        : existingApp?.publicationStatus || 'draft',
      accessMode: 'public',
      allowedRoles: ['admin', 'instructor', 'user', 'student', 'visitor'],
      expiresAt: expiresAt.trim() || undefined,
      accessCount: existingApp?.accessCount || 0,
      lastAccessedAt: existingApp?.lastAccessedAt,
      createdBy: existingApp?.createdBy || userName,
    });

    return pkg;
  };

  const handleTestLibraryConnection = async (mode: 'test' | 'sync' | 'preview') => {
    if (!equipment) return;
    if (!libSourceUrl.trim()) {
      onNotify('Informe a URL de origem dos modelos 3D antes de testar.', 'error');
      return;
    }
    setLibBusy(mode);
    try {
      const res =
        mode === 'sync'
          ? await listRemoteModelsForApp({
              appSlugOrId: existingApp?.id,
              config: {
                libraryName: libName.trim() || `Biblioteca 3D · ${equipment.model}`,
                equipmentId: equipment.id,
                sourceUrl: libSourceUrl.trim(),
                sourceType: libSourceType,
                connectionStatus: libConnectionStatus,
              },
              equipmentId: equipment.id,
            })
          : await testApp3DLibraryUrl({
              sourceUrl: libSourceUrl.trim(),
              sourceType: libSourceType,
              equipmentId: equipment.id,
            });

      setLibConnectionStatus(res.connectionStatus);
      setLibLastSyncAt(res.checkedAt);
      setLibLastSyncCount(res.models.length);
      setLibLastError(res.ok ? undefined : res.error);
      setLibRemoteFiles(res.models);
      if (mode === 'preview' || (res.ok && res.models.length > 0)) {
        setLibShowFiles(true);
      }
      if (res.ok) {
        onNotify(
          `Conexão validada! ${res.models.length} arquivo(s) .GLB/.GLTF encontrado(s) para ${equipment.model}.`,
          'success'
        );
      } else {
        onNotify(res.error || 'Falha ao conectar com a URL da biblioteca 3D.', 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao testar URL 3D.';
      setLibConnectionStatus('error');
      setLibLastError(msg);
      onNotify(msg, 'error');
    } finally {
      setLibBusy(null);
    }
  };

  const handleSaveLibraryUrl = async () => {
    if (!equipment) return;
    setLibBusy('save');
    try {
      const cfg: AppModel3DLibraryConfig = {
        libraryName: libName.trim() || `Biblioteca 3D · ${equipment.model}`,
        equipmentId: equipment.id,
        sourceUrl: libSourceUrl.trim(),
        sourceType: libSourceType,
        description: libDescription.trim() || undefined,
        connectionStatus: libConnectionStatus,
        lastSyncAt: libLastSyncAt,
        lastSyncCount: libLastSyncCount,
        lastError: libLastError,
      };
      if (existingApp) {
        const updated = await saveAppModel3DLibraryConfig(existingApp.id, cfg);
        setLibConnectionStatus(updated.model3DLibraryConfig?.connectionStatus || cfg.connectionStatus);
        onNotify(`URL 3D salva e vinculada exclusivamente a ${updated.appName}!`, 'success');
      } else {
        const draftPkg = await buildPackage(false);
        if (draftPkg) {
          await onSaveDraft(draftPkg);
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar URL da biblioteca 3D.', 'error');
    } finally {
      setLibBusy(null);
    }
  };

  const handleAction = async (mode: 'draft' | 'publish' | 'preview') => {
    if (mode === 'preview') {
      const pkg = await buildPackage(false);
      if (pkg) onPreviewClient(pkg);
      return;
    }
    setBusyAction(mode);
    try {
      const pkg = await buildPackage(mode === 'publish');
      if (!pkg) return;
      if (mode === 'draft') {
        await onSaveDraft(pkg);
      } else {
        await onPublishApp(pkg);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar configuração.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const liveShareUrl = buildAppExclusiveUrl(slug || shortName || equipment?.model || 'equipamento');
  const selectedCount = ALL_EQUIPMENT_PUBLICATION_FIELDS.filter((k) => pubSections[k]).length;

  const isAlreadyPublished = Boolean(
    existingApp?.published && existingApp?.publicationStatus !== 'unpublished' && existingApp?.publicationStatus !== 'revoked'
  );

  const renderNestedItemsForField = (fieldKey: EquipmentPublicationFieldKey) => {
    if (!pubSections[fieldKey]) return null;

    if (fieldKey === 'technicalSpecs' && equipment) {
      return (
        <div className="mt-2.5 pl-7 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SPEC_LABELS.map((sp) => {
            const val = equipment[sp.key];
            const active = selectedSpecFields.includes(sp.key);
            return (
              <label
                key={sp.key}
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-xs cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() =>
                      setSelectedSpecFields((prev) =>
                        prev.includes(sp.key) ? prev.filter((x) => x !== sp.key) : [...prev, sp.key]
                      )
                    }
                    className="accent-[#F28C28]"
                  />
                  <span className="font-medium truncate">{sp.label}</span>
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-[#9FB0C7] truncate max-w-[110px]">
                  {isRealValue(val) ? val : 'Não cadastrado'}
                </span>
              </label>
            );
          })}
        </div>
      );
    }

    if (fieldKey === 'model3d') {
      if (custom3DAssets.length === 0) {
        return (
          <p className="mt-2 pl-7 text-[11px] text-amber-600 dark:text-amber-400">
            Nenhum arquivo .GLB/.GLTF/.STL/.OBJ cadastrado neste equipamento. O visualizador 3D não será exibido ao cliente até que um modelo real seja enviado.
          </p>
        );
      }
      return (
        <div className="mt-2.5 pl-7 space-y-1.5">
          {custom3DAssets.map((asset) => (
            <label
              key={asset.id}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-xs cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <input
                  type="checkbox"
                  checked={selected3DAssetIds.includes(asset.id)}
                  onChange={() => toggleIdInList(selected3DAssetIds, setSelected3DAssetIds, asset.id)}
                  className="accent-[#F28C28]"
                />
                <span className="font-medium truncate">{asset.fileName || asset.name}</span>
              </span>
              <span className="font-mono text-[11px] text-slate-500 uppercase">
                {asset.sourceKind}
              </span>
            </label>
          ))}
        </div>
      );
    }

    if (fieldKey === 'components') {
      if (equipmentComponents.length === 0) {
        return (
          <p className="mt-2 pl-7 text-[11px] text-slate-500 dark:text-[#9FB0C7]">
            Nenhum componente 3D cadastrado para este equipamento.
          </p>
        );
      }
      return (
        <div className="mt-2.5 pl-7 space-y-2 max-h-56 overflow-y-auto pr-1">
          {equipmentComponents.map((comp) => {
            const compChecked = allowedComponentIds.includes(comp.id);
            return (
              <div
                key={comp.id}
                className="rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] p-2.5 space-y-1.5"
              >
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={compChecked}
                    onChange={() => toggleIdInList(allowedComponentIds, setAllowedComponentIds, comp.id)}
                    className="accent-[#F28C28]"
                  />
                  <span className="truncate">{comp.name}</span>
                </label>
                {compChecked && comp.attachments.length > 0 && (
                  <div className="pl-5 space-y-1 border-t border-slate-100 dark:border-[#202A36] pt-1.5">
                    {comp.attachments.map((att) => (
                      <label
                        key={att.id}
                        className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-[#9FB0C7] cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={allowedAttachmentIds.includes(att.id)}
                            onChange={() =>
                              toggleIdInList(allowedAttachmentIds, setAllowedAttachmentIds, att.id)
                            }
                            className="accent-[#F28C28]"
                          />
                          <span className="truncate">{att.title}</span>
                        </span>
                        <span className="font-mono text-[10px] uppercase">{att.kind}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    const contentBucket =
      fieldKey === 'diagrams'
        ? categorizedContents.diagrams
        : fieldKey === 'manuals'
        ? categorizedContents.manuals
        : fieldKey === 'videos'
        ? equipmentContents.filter(
            (c) => c.categoryId === 'cat-videos' || Boolean(c.videoUrl?.trim())
          )
        : fieldKey === 'inspectionProcedures'
        ? categorizedContents.inspections
        : fieldKey === 'trainingContents'
        ? categorizedContents.trainings
        : null;

    if (contentBucket) {
      if (contentBucket.length === 0) {
        return (
          <p className="mt-2 pl-7 text-[11px] text-slate-500 dark:text-[#9FB0C7]">
            Nenhum item cadastrado nesta categoria para {equipment?.model}.
          </p>
        );
      }
      return (
        <div className="mt-2.5 pl-7 space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {contentBucket.map((item) => {
            const checked = selectedContentIds.includes(item.id);
            return (
              <div
                key={item.id}
                className="rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] p-2 space-y-1"
              >
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleIdInList(selectedContentIds, setSelectedContentIds, item.id)}
                      className="accent-[#F28C28]"
                    />
                    <span className="font-medium truncate">{item.title}</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {item.attachments.length} anexo(s)
                  </span>
                </label>
                {checked && item.attachments.length > 0 && (
                  <div className="pl-6 space-y-1">
                    {item.attachments.map((att) => (
                      <label
                        key={att.id}
                        className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#9FB0C7] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={
                            allowedAttachmentIds.length === 0 ||
                            allowedAttachmentIds.includes(att.id)
                          }
                          onChange={() => {
                            if (allowedAttachmentIds.length === 0) {
                              // Initialize explicit list with all current except unchecked
                              const allAtts = equipmentContents.flatMap((c) =>
                                c.attachments.map((a) => a.id)
                              );
                              setAllowedAttachmentIds(allAtts.filter((id) => id !== att.id));
                            } else {
                              toggleIdInList(
                                allowedAttachmentIds,
                                setAllowedAttachmentIds,
                                att.id
                              );
                            }
                          }}
                          className="accent-[#F28C28]"
                        />
                        <span className="truncate">{att.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (fieldKey === 'imageGallery') {
      const photos = equipment?.galleryImages || [];
      if (photos.length === 0) {
        return (
          <p className="mt-2 pl-7 text-[11px] text-slate-500 dark:text-[#9FB0C7]">
            Nenhuma foto adicionada à galeria do equipamento.
          </p>
        );
      }
      return (
        <div className="mt-2.5 pl-7 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {photos.map((g) => (
            <label
              key={g.id}
              className="rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] overflow-hidden cursor-pointer"
            >
              <img src={g.url} alt={g.title} className="w-full h-16 object-cover bg-[#101B2D]" />
              <div className="p-1.5 flex items-center gap-1.5 text-[11px]">
                <input
                  type="checkbox"
                  checked={selectedGalleryIds.includes(g.id)}
                  onChange={() => toggleIdInList(selectedGalleryIds, setSelectedGalleryIds, g.id)}
                  className="accent-[#F28C28]"
                />
                <span className="truncate">{g.title}</span>
              </div>
            </label>
          ))}
        </div>
      );
    }

    if (fieldKey === 'externalLinks') {
      return (
        <div className="mt-2.5 pl-7 space-y-2">
          <div className="flex flex-wrap gap-2">
            <input
              value={newExtTitle}
              onChange={(e) => setNewExtTitle(e.target.value)}
              placeholder="Título do link"
              className="flex-1 min-w-[140px] min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs"
            />
            <input
              value={newExtUrl}
              onChange={(e) => setNewExtUrl(e.target.value)}
              placeholder="https://..."
              className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs"
            />
            <button
              type="button"
              onClick={handleAddExternalLink}
              className="min-h-[40px] px-3 rounded-lg bg-[#101B2D] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#F28C28]" />
              Adicionar
            </button>
          </div>
          {externalLinks.map((lnk) => (
            <div
              key={lnk.id}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold truncate">{lnk.title}</p>
                <p className="font-mono text-[11px] text-slate-500 truncate">{lnk.url}</p>
              </div>
              <button
                type="button"
                onClick={() => setExternalLinks((prev) => prev.filter((x) => x.id !== lnk.id))}
                className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded cursor-pointer"
                aria-label="Remover link"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
            CONFIGURAR APLICATIVO DO EQUIPAMENTO
          </span>
          <h2 className="font-display text-lg font-bold text-[#101B2D] dark:text-[#E9EDF2]">
            {existingApp
              ? `Editando Publicação: ${existingApp.appName}`
              : 'Novo Aplicativo Individual por Equipamento'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#9FB0C7] mt-0.5">
            Somente os itens marcados e cadastrados abaixo aparecerão no link público do cliente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {equipment && onEditEquipment && (
            <button
              type="button"
              onClick={() => onEditEquipment(equipment)}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold hover:border-[#F28C28] cursor-pointer"
            >
              Editar Cadastro do Equipamento
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] text-xs font-semibold cursor-pointer"
            >
              Voltar
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Equipment Selection + 17 Granular Checkboxes */}
        <div className="lg:col-span-8 space-y-5">
          {/* Equipment & Identity */}
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1">
                  Equipamento Base
                </label>
                <select
                  value={selectedEqId}
                  disabled={Boolean(existingApp)}
                  onChange={(e) => setSelectedEqId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm disabled:opacity-70"
                >
                  {equipmentList.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.manufacturer} {eq.model} · {eq.category}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">Nome do Aplicativo</label>
                <input
                  type="text"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">
                  Link Individual (/equipment/{slugifyAppName(slug || shortName)})
                </label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="ex1200-7"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] font-mono text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">Nome Curto (até 12 caracteres)</label>
                <input
                  type="text"
                  maxLength={12}
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">Subtítulo do Aplicativo</label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                />
              </div>
            </div>
          </div>

          {/* Dedicated Per-App 3D Database URL Config */}
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28] inline-flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" />
                  URL DO BANCO DE DADOS DE MODELOS 3D (GLB)
                </span>
                <h3 className="font-display font-bold text-base text-[#101B2D] dark:text-[#E9EDF2] mt-0.5">
                  Origem Remota Exclusiva de Modelos 3D
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Cada aplicativo possui sua própria URL isolada para importar e atualizar modelos .GLB/.GLTF no dispositivo.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wide ${
                  libConnectionStatus === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                    : libConnectionStatus === 'auth_required'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                    : libConnectionStatus === 'error'
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                    : 'bg-slate-100 dark:bg-[#1B2738] text-slate-600 dark:text-[#9FB0C7] border border-slate-200 dark:border-[#2A394E]'
                }`}
              >
                {libConnectionStatus === 'connected'
                  ? 'Conectado'
                  : libConnectionStatus === 'auth_required'
                  ? 'Requer Acesso / Drive'
                  : libConnectionStatus === 'error'
                  ? 'Erro de Conexão'
                  : 'Não testado'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-bold block mb-1">Nome da biblioteca 3D</label>
                <input
                  type="text"
                  value={libName}
                  onChange={(e) => setLibName(e.target.value)}
                  placeholder="Ex: Banco 3D EX1200-7"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">Equipamento associado (isolamento estrito)</label>
                <input
                  type="text"
                  readOnly
                  value={equipment ? `${equipment.manufacturer} ${equipment.model}` : 'Nenhum selecionado'}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-100 dark:bg-[#0F1926] text-xs font-semibold text-slate-600 dark:text-[#9FB0C7]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1">URL de origem dos arquivos (.GLB / Pasta Drive / JSON / GitHub)</label>
                <input
                  type="url"
                  value={libSourceUrl}
                  onChange={(e) => {
                    setLibSourceUrl(e.target.value);
                    setLibConnectionStatus('untested');
                  }}
                  placeholder="https://drive.google.com/drive/folders/... ou https://.../models.json ou https://.../modelo.glb"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] font-mono text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">Tipo de origem</label>
                <select
                  value={libSourceType}
                  onChange={(e) => setLibSourceType(e.target.value as Model3DLibrarySourceType)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs font-semibold"
                >
                  <option value="auto">Detecção Automática</option>
                  <option value="google_drive">Pasta do Google Drive</option>
                  <option value="json_manifest">Catálogo JSON / API</option>
                  <option value="github">Diretório GitHub</option>
                  <option value="direct_glb">Arquivo .GLB / .GLTF Direto</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold block mb-1">Data da última sincronização</label>
                <input
                  type="text"
                  readOnly
                  value={
                    libLastSyncAt
                      ? `${new Date(libLastSyncAt).toLocaleString('pt-BR')} (${libLastSyncCount ?? 0} arquivo(s))`
                      : 'Ainda não sincronizado'
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-100 dark:bg-[#0F1926] text-xs font-mono text-slate-600 dark:text-[#9FB0C7]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold block mb-1">Descrição da biblioteca</label>
                <input
                  type="text"
                  value={libDescription}
                  onChange={(e) => setLibDescription(e.target.value)}
                  placeholder="Ex: Modelos 3D oficiais de alta resolução e subconjuntos para instalação offline."
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
                />
              </div>
            </div>

            {libLastError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                {libLastError}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={libBusy !== null}
                onClick={() => handleTestLibraryConnection('test')}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {libBusy === 'test' ? <Loader2 className="w-4 h-4 animate-spin text-[#F28C28]" /> : <Wifi className="w-4 h-4 text-[#F28C28]" />}
                TESTAR CONEXÃO
              </button>

              <button
                type="button"
                disabled={libBusy !== null}
                onClick={handleSaveLibraryUrl}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#101B2D] hover:bg-[#1E2E48] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {libBusy === 'save' ? <Loader2 className="w-4 h-4 animate-spin text-[#F28C28]" /> : <Save className="w-4 h-4 text-[#F28C28]" />}
                SALVAR URL
              </button>

              <button
                type="button"
                disabled={libBusy !== null}
                onClick={() => handleTestLibraryConnection('sync')}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {libBusy === 'sync' ? <Loader2 className="w-4 h-4 animate-spin text-[#F28C28]" /> : <RefreshCw className="w-4 h-4 text-[#F28C28]" />}
                ATUALIZAR BIBLIOTECA
              </button>

              <button
                type="button"
                disabled={libBusy !== null}
                onClick={() => {
                  if (libRemoteFiles.length > 0) {
                    setLibShowFiles((v) => !v);
                  } else {
                    handleTestLibraryConnection('preview');
                  }
                }}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#2A394E] hover:border-[#F28C28] bg-slate-50 dark:bg-[#1B2738] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Eye className="w-4 h-4 text-[#F28C28]" />
                VISUALIZAR ARQUIVOS
              </button>
            </div>

            {libShowFiles && (
              <div className="rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#0F1926] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="inline-flex items-center gap-1.5">
                    <Box className="w-3.5 h-3.5 text-[#F28C28]" />
                    Arquivos encontrados na URL ({libRemoteFiles.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setLibShowFiles(false)}
                    className="text-[11px] text-slate-500 hover:text-[#F28C28] cursor-pointer"
                  >
                    Ocultar
                  </button>
                </div>
                {libRemoteFiles.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                    Nenhum arquivo .GLB/.GLTF listado para esta URL até o momento.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {libRemoteFiles.map((rf) => (
                      <div
                        key={rf.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#131E2E] border border-slate-200 dark:border-[#2A394E] text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{rf.name}</p>
                          <p className="font-mono text-[10px] text-slate-500 truncate">{rf.fileName}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                          <span className="uppercase">{rf.format}</span>
                          {typeof rf.sizeBytes === 'number' && rf.sizeBytes > 0 && (
                            <span>{(rf.sizeBytes / (1024 * 1024)).toFixed(2)} MB</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 17 Granular Checkboxes + Display Ordering */}
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-base">
                  Selecionar Conteúdos Publicados ({selectedCount}/17 marcados)
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
                  Marque os blocos autorizados e reordene a exibição para o cliente.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = buildEmptyPublicationSections();
                    for (const k of ALL_EQUIPMENT_PUBLICATION_FIELDS) {
                      if (fieldRegistrationInfo[k].hasData) next[k] = true;
                    }
                    setPubSections(next);
                    setSelectedContentIds(equipmentContents.map((c) => c.id));
                    setSelected3DAssetIds(custom3DAssets.map((a) => a.id));
                    setAllowedComponentIds(equipmentComponents.map((c) => c.id));
                    setAllowedAttachmentIds(
                      equipmentComponents.flatMap((c) => c.attachments.map((a) => a.id))
                    );
                    setSelectedGalleryIds((equipment?.galleryImages || []).map((g) => g.id));
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-[#2A394E] text-xs font-semibold hover:border-[#F28C28] inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-[#F28C28]" />
                  Marcar Cadastrados
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPubSections(buildEmptyPublicationSections());
                    setSelectedContentIds([]);
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Desmarcar Tudo
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {sectionOrder.map((key, idx) => {
                const meta = EQUIPMENT_PUBLICATION_FIELD_META.find((m) => m.key === key)!;
                const status = fieldRegistrationInfo[key];
                const checked = pubSections[key];

                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      checked
                        ? 'border-[#F28C28] bg-[#F28C28]/5 dark:bg-[#F28C28]/10'
                        : 'border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSection(key)}
                          className="mt-0.5 w-4 h-4 accent-[#F28C28] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            <span className="font-semibold text-sm text-[#101B2D] dark:text-[#E9EDF2]">
                              {meta.label}
                            </span>
                            <span
                              className={`text-[11px] font-mono tabular-nums ${
                                status.hasData
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {status.summary}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-[#9FB0C7] mt-0.5">
                            {meta.hint}
                          </p>
                        </div>
                      </label>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveSection(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Mover ${meta.label} para cima`}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-[#2A394E] flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(idx, 1)}
                          disabled={idx === sectionOrder.length - 1}
                          aria-label={`Mover ${meta.label} para baixo`}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-[#2A394E] flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {renderNestedItemsForField(key)}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Link Policy, Draft/Publish Workflow & Preview */}
        <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Publicação & Link
              </span>
              <span
                className={`text-xs font-bold ${
                  existingApp?.publicationStatus === 'published' && existingApp?.published
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : existingApp?.publicationStatus === 'revoked'
                    ? 'text-red-500'
                    : existingApp?.publicationStatus === 'unpublished'
                    ? 'text-amber-500'
                    : 'text-slate-500'
                }`}
              >
                {existingApp?.publicationStatus === 'published' && existingApp?.published
                  ? `Publicado · v${existingApp.publishedVersion || existingApp.version}`
                  : existingApp?.publicationStatus === 'revoked'
                  ? 'Revogado'
                  : existingApp?.publicationStatus === 'unpublished'
                  ? 'Despublicado'
                  : 'Rascunho'}
              </span>
            </div>

            {/* Public URL Preview */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2738] border border-slate-200 dark:border-[#2A394E] space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#101B2D] dark:text-[#E9EDF2]">
                <Link2 className="w-3.5 h-3.5 text-[#F28C28]" />
                Link Individual do Equipamento
              </div>
              <p className="font-mono text-[11px] text-slate-600 dark:text-[#9FB0C7] break-all">
                {liveShareUrl}
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(liveShareUrl);
                    setCopiedLink(true);
                    onNotify('Link copiado!', 'success');
                    setTimeout(() => setCopiedLink(false), 1800);
                  } catch {
                    onNotify(liveShareUrl, 'info');
                  }
                }}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-[#2A394E] bg-white dark:bg-[#131E2E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                Copiar Link
              </button>
            </div>

            {/* Access Policy */}
            <div className="space-y-2">
              <span className="text-xs font-bold block">Acesso do Link</span>
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                Acesso Livre Direto (Sem login, e-mail ou senha)
              </div>

              <label className="text-[11px] font-semibold block text-slate-500 pt-1">
                Expiração Opcional
              </label>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#2A394E] bg-slate-50 dark:bg-[#1B2738] text-xs"
              />
            </div>

            {/* Colors */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold block mb-1">Cor Destaque</label>
                <input
                  type="color"
                  value={customAccent}
                  onChange={(e) => setCustomAccent(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">Cor Cabeçalho</label>
                <input
                  type="color"
                  value={customTheme}
                  onChange={(e) => setCustomTheme(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-200 dark:border-[#2A394E] cursor-pointer"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#2A394E]">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleAction('publish')}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Globe className="w-4 h-4" />
                {busyAction === 'publish'
                  ? 'Publicando...'
                  : isAlreadyPublished
                  ? 'Atualizar Publicação'
                  : 'Publicar Aplicativo'}
              </button>

              <button
                type="button"
                onClick={() => handleAction('preview')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Eye className="w-4 h-4 text-[#F28C28]" />
                Visualizar como Cliente
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleAction('draft')}
                className="w-full min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-[#2A394E] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:border-[#F28C28] cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4 text-slate-500" />
                {busyAction === 'draft' ? 'Salvando Rascunho...' : 'Salvar Rascunho (Não altera o link ativo)'}
              </button>

              {existingApp && isAlreadyPublished && onUnpublishApp && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    setBusyAction('unpublish');
                    try {
                      await onUnpublishApp(existingApp.id);
                    } catch (err) {
                      onNotify(
                        err instanceof Error ? err.message : 'Erro ao despublicar aplicativo.',
                        'error'
                      );
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-400 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Power className="w-4 h-4" />
                  Despublicar Aplicativo
                </button>
              )}
            </div>
          </div>

          {/* Summary Card */}
          <div className="bg-white dark:bg-[#131E2E] rounded-2xl border border-slate-200 dark:border-[#2A394E] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold">
              <Smartphone className="w-4 h-4 text-[#F28C28]" />
              Resumo da Entrega ao Cliente
            </div>
            <p className="text-xs text-slate-500 dark:text-[#9FB0C7]">
              Seções marcadas: <strong className="tabular-nums text-[#101B2D] dark:text-[#E9EDF2]">{selectedCount}</strong> · Conteúdos selecionados: <strong className="tabular-nums text-[#101B2D] dark:text-[#E9EDF2]">{selectedContentIds.length}</strong> · Modelos 3D: <strong className="tabular-nums text-[#101B2D] dark:text-[#E9EDF2]">{pubSections.model3d ? selected3DAssetIds.length : 0}</strong>
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {existingApp && isAlreadyPublished && (
                <a
                  href={existingApp.shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-[#1B2738] text-xs font-semibold inline-flex items-center gap-1.5 text-[#101B2D] dark:text-[#E9EDF2]"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#F28C28]" />
                  Abrir Link Publicado
                </a>
              )}
              {existingApp && equipment && (
                <button
                  type="button"
                  disabled={downloadingApk}
                  onClick={async () => {
                    setDownloadingApk(true);
                    try {
                      const res = await downloadEquipmentAndroidProject(existingApp.id, equipment.model, true);
                      if (res.ok) {
                        onNotify(`Projeto APK (${res.apkTarget}) baixado!`, 'success');
                      } else {
                        onNotify(res.error || 'Erro ao gerar pacote APK Android.', 'error');
                      }
                    } finally {
                      setDownloadingApk(false);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#101B2D] hover:bg-[#202A36] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#F28C28]" />
                  {downloadingApk ? 'Gerando APK...' : `Projeto APK (${equipment.model})`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
