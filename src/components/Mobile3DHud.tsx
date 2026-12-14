import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileSearch,
  Info,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  SlidersHorizontal,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
  Camera,
  FileText,
  FolderOpen,
  Hand,
  HelpCircle,
  Link2,
  Mic,
  MicOff,
  Sparkles,
  SwitchCamera,
  Trash2,
  Upload,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Component3DMetadata, UnifiedMediaViewerItem } from '../types/mining';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { VoiceEngineState } from '../services/voiceCommandService';
import {
  buildComponentTechnicalSummary,
  CameraPresetId,
  OfflineAssetAvailability,
  QualityPreset,
  resolveQualityConfig,
} from '../utils/mobile3dUtils';

export type Mobile3DTabId =
  | 'library'
  | 'files'
  | 'components'
  | 'view'
  | 'info'
  | 'animation'
  | 'settings';

export interface Mobile3DPartItem {
  id: string;
  name: string;
  subtitle?: string;
  isHidden?: boolean;
  isIsolated?: boolean;
}

interface Mobile3DHudProps {
  modelTitle: string;
  parts: Mobile3DPartItem[];
  selectedPartId: string | null;
  selectedPartMetadata?: Component3DMetadata | null;
  selectedDetectedInfo?: DetectedComponentInfo | null;
  isolatedPartId?: string | null;
  hiddenPartIds?: string[];
  isLandscape: boolean;
  isFullscreen: boolean;
  controlsHidden: boolean;
  activeTab: Mobile3DTabId | null;
  onChangeTab: (tab: Mobile3DTabId | null) => void;
  onToggleControlsHidden: (hidden: boolean) => void;
  onToggleFullscreen: () => void;
  onTakePhoto: () => void;
  // Camera & View Actions
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onApplyPreset: (preset: CameraPresetId) => void;
  onCenterCamera: () => void;
  onResetAll: () => void;
  // Optional View Enhancers
  explodeValue?: number;
  onChangeExplode?: (v: number) => void;
  xrayMode?: boolean;
  onToggleXray?: () => void;
  // Components Actions
  onSelectPart: (partId: string, focus?: boolean) => void;
  onToggleIsolatePart: (partId: string) => void;
  onToggleHidePart: (partId: string) => void;
  onShowAllParts: () => void;
  onOpenFullInspection?: () => void;
  // Animation Actions
  hasAnimations: boolean;
  animationReasonIfDisabled?: string;
  isAnimationPlaying: boolean;
  onToggleAnimation: () => void;
  autoOrbit?: boolean;
  onToggleAutoOrbit?: () => void;
  // Settings / Quality / Offline
  qualityPreset: QualityPreset;
  isSoftwareGl: boolean;
  onChangeQualityPreset: (preset: QualityPreset) => void;
  offlineStatus: OfflineAssetAvailability;
  offlineLabel: string;
  canDownloadOffline?: boolean;
  downloadingOffline?: boolean;
  onDownloadOffline?: () => void;
  extraSettingsActions?: React.ReactNode;
  // Library, Files, Voice & Gestures Integration
  emptyScene?: boolean;
  isSingleMesh?: boolean;
  onOpenLibrary?: () => void;
  onImport3DFile?: (file: File) => void;
  onRemoveCurrentModel?: () => void;
  voiceActive?: boolean;
  voiceEngineState?: VoiceEngineState;
  voiceStatus?: string | null;
  instructorSpeaking?: boolean;
  instructorSubtitle?: string | null;
  onToggleVoice?: () => void;
  onStopSpeaking?: () => void;
  onHelpVoice?: () => void;
  onManualVoiceTranscript?: (text: string) => void;
  gesturesActive?: boolean;
  gesturesPaused?: boolean;
  onToggleGestures?: () => void;
  onResumeGestures?: () => void;
  onSwitchGestureCamera?: () => void;
  preferFrontCamera?: boolean;
  linkedFiles?: UnifiedMediaViewerItem[];
  onOpenMediaItem?: (item: UnifiedMediaViewerItem) => void;
}

export const Mobile3DHud: React.FC<Mobile3DHudProps> = ({
  modelTitle,
  parts,
  selectedPartId,
  selectedPartMetadata,
  selectedDetectedInfo,
  isolatedPartId,
  hiddenPartIds = [],
  isLandscape,
  isFullscreen,
  controlsHidden,
  activeTab,
  onChangeTab,
  onToggleControlsHidden,
  onToggleFullscreen,
  onTakePhoto,
  onRotateLeft,
  onRotateRight,
  onZoomIn,
  onZoomOut,
  onApplyPreset,
  onCenterCamera,
  onResetAll,
  explodeValue,
  onChangeExplode,
  xrayMode,
  onToggleXray,
  onSelectPart,
  onToggleIsolatePart,
  onToggleHidePart,
  onShowAllParts,
  onOpenFullInspection,
  hasAnimations,
  animationReasonIfDisabled,
  isAnimationPlaying,
  onToggleAnimation,
  autoOrbit,
  onToggleAutoOrbit,
  qualityPreset,
  isSoftwareGl,
  onChangeQualityPreset,
  offlineStatus,
  offlineLabel,
  canDownloadOffline,
  downloadingOffline,
  onDownloadOffline,
  extraSettingsActions,
  emptyScene = false,
  isSingleMesh = false,
  onOpenLibrary,
  onImport3DFile,
  onRemoveCurrentModel,
  voiceActive = false,
  voiceEngineState = 'idle',
  voiceStatus = null,
  instructorSpeaking = false,
  instructorSubtitle = null,
  onToggleVoice,
  onStopSpeaking,
  onHelpVoice,
  onManualVoiceTranscript: _onManualVoiceTranscript,
  gesturesActive = false,
  gesturesPaused = false,
  onToggleGestures,
  onResumeGestures,
  onSwitchGestureCamera,
  preferFrontCamera = true,
  linkedFiles = [],
  onOpenMediaItem,
}) => {
  const [partSearch, setPartSearch] = useState('');
  const [disabledAnimBanner, setDisabledAnimBanner] = useState(false);

  const selectedPartItem = useMemo(
    () => parts.find((p) => p.id === selectedPartId) || null,
    [parts, selectedPartId]
  );

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    if (!q) return parts;
    return parts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.subtitle && p.subtitle.toLowerCase().includes(q))
    );
  }, [parts, partSearch]);

  const technicalSummary = useMemo(
    () =>
      buildComponentTechnicalSummary(
        selectedPartMetadata,
        selectedDetectedInfo ||
          (selectedPartItem
            ? {
                componentId: selectedPartItem.id,
                name: selectedPartItem.name,
                defaultSpec: '',
                worldCenter: [0, 1, 0],
              }
            : null)
      ),
    [selectedPartMetadata, selectedDetectedInfo, selectedPartItem]
  );

  const resolvedQuality = useMemo(
    () =>
      resolveQualityConfig(
        qualityPreset,
        isSoftwareGl,
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        true
      ),
    [qualityPreset, isSoftwareGl]
  );

  const hasHiddenOrIsolated = Boolean(isolatedPartId) || hiddenPartIds.length > 0;
  const selectedIsHidden = Boolean(
    selectedPartId && (selectedPartItem?.isHidden || hiddenPartIds.includes(selectedPartId))
  );
  const selectedIsIsolated = Boolean(selectedPartId && isolatedPartId === selectedPartId);

  // When all controls are hidden, render ONLY the always-visible 48x48 restore button
  if (controlsHidden) {
    return (
      <div
        className="pointer-events-none absolute inset-0 z-30 flex items-start justify-end p-3"
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        }}
      >
        <button
          type="button"
          onClick={() => onToggleControlsHidden(false)}
          aria-label="Mostrar controles 3D"
          className="pointer-events-auto min-h-[48px] min-w-[48px] px-3.5 rounded-xl bg-[#101B2D]/95 border border-[#F28C28]/80 text-white shadow-xl inline-flex items-center justify-center gap-2 text-xs font-bold cursor-pointer active:scale-95 transition-transform"
        >
          <SlidersHorizontal className="w-5 h-5 text-[#F28C28]" />
          <span>Controles</span>
        </button>
      </div>
    );
  }

  const handleTabPress = (tabId: Mobile3DTabId) => {
    if (tabId === 'animation' && !hasAnimations) {
      setDisabledAnimBanner(true);
      onChangeTab(null);
      return;
    }
    setDisabledAnimBanner(false);
    onChangeTab(activeTab === tabId ? null : tabId);
  };

  const secondaryTabs: Array<{ id: Mobile3DTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'view', label: 'Visualizar', icon: Eye },
    { id: 'info', label: 'Info', icon: Info },
    { id: 'animation', label: hasAnimations ? 'Animação' : 'Animação', icon: hasAnimations ? Play : Lock },
    { id: 'settings', label: 'Config.', icon: Settings },
  ];

  const renderDrawerBody = () => {
    const quickBar = (
      <div className="grid grid-cols-4 gap-1.5 pb-2.5 mb-2.5 border-b border-white/10">
        {secondaryTabs.map((st) => {
          const Icon = st.icon;
          const active = activeTab === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => handleTabPress(st.id)}
              className={`min-h-[40px] px-2 py-1 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                active
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'bg-[#1B2738] text-slate-200 border border-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{st.label}</span>
            </button>
          );
        })}
      </div>
    );

    if (activeTab === 'library') {
      return (
        <div className="space-y-2.5">
          {quickBar}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {onOpenLibrary && (
              <button
                type="button"
                onClick={onOpenLibrary}
                className="min-h-[48px] px-3 py-2 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
                <span>Abrir Biblioteca 3D</span>
              </button>
            )}
            {onImport3DFile && (
              <label className="min-h-[48px] px-3 py-2 rounded-xl bg-[#1B2738] border border-white/15 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4 text-sky-400" />
                <span>Importar GLB/GLTF/OBJ</span>
                <input
                  type="file"
                  accept=".glb,.gltf,.obj,.stl"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) onImport3DFile(f);
                  }}
                />
              </label>
            )}
            {onRemoveCurrentModel && !emptyScene && (
              <button
                type="button"
                onClick={onRemoveCurrentModel}
                className="min-h-[48px] px-3 py-2 rounded-xl bg-[#1B2738] border border-amber-500/40 text-amber-200 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer sm:col-span-2"
              >
                <Trash2 className="w-4 h-4 text-amber-400" />
                <span>Remover Modelo da Tela (Preserva Arquivos)</span>
              </button>
            )}
          </div>
          {gesturesActive && (
            <div className="p-2.5 rounded-xl bg-[#1B2738] border border-emerald-500/40 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-emerald-300">
                {gesturesPaused ? 'Gestos pausados (palma aberta)' : 'Gestos 3D ativos na câmera'}
              </span>
              <div className="flex items-center gap-1.5">
                {gesturesPaused && onResumeGestures && (
                  <button
                    type="button"
                    onClick={onResumeGestures}
                    className="min-h-[40px] px-3 rounded-lg bg-emerald-500 text-[#101B2D] text-[11px] font-bold cursor-pointer"
                  >
                    Retomar Gestos
                  </button>
                )}
                {onSwitchGestureCamera && (
                  <button
                    type="button"
                    onClick={onSwitchGestureCamera}
                    className="min-h-[40px] px-3 rounded-lg bg-[#101B2D] border border-white/15 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    {preferFrontCamera ? 'Câm. Frontal' : 'Câm. Traseira'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      );
    }

    if (activeTab === 'files') {
      return (
        <div className="space-y-2.5">
          {quickBar}
          {linkedFiles.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              Nenhum arquivo técnico, vídeo ou link cadastrado para este item.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[24dvh] overflow-y-auto pr-0.5">
              {linkedFiles.map((file) => {
                const Icon =
                  file.kind === 'video' ? Video : file.kind === 'link' ? Link2 : FileText;
                return (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => onOpenMediaItem?.(file)}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-[#1B2738] hover:border-[#F28C28] border border-white/10 text-left flex items-center gap-2.5 cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-[#F28C28] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-bold text-white block truncate">
                        {file.title}
                      </span>
                      <span className="text-[10px] font-mono uppercase text-slate-400 block truncate">
                        {file.kind} {file.subtitle ? `· ${file.subtitle}` : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (activeTab === 'view') {
      const presets: Array<{ id: CameraPresetId; label: string }> = [
        { id: 'front', label: 'Frontal' },
        { id: 'back', label: 'Traseira' },
        { id: 'left', label: 'Lat. Esq.' },
        { id: 'right', label: 'Lat. Dir.' },
        { id: 'top', label: 'Superior' },
        { id: 'iso', label: 'Isométrica' },
      ];

      return (
        <div className="space-y-3">
          {quickBar}
          {/* Touch Orbit & Zoom (min 48x48px) */}
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={onRotateLeft}
              className="min-h-[48px] min-w-[48px] px-2 py-1.5 rounded-xl bg-[#1B2738] active:bg-[#2A394E] border border-white/10 text-white flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-sky-400" />
              <span className="text-[11px] font-semibold leading-none">Girar Esq.</span>
            </button>
            <button
              type="button"
              onClick={onRotateRight}
              className="min-h-[48px] min-w-[48px] px-2 py-1.5 rounded-xl bg-[#1B2738] active:bg-[#2A394E] border border-white/10 text-white flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCw className="w-4 h-4 text-sky-400" />
              <span className="text-[11px] font-semibold leading-none">Girar Dir.</span>
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              className="min-h-[48px] min-w-[48px] px-2 py-1.5 rounded-xl bg-[#1B2738] active:bg-[#2A394E] border border-white/10 text-white flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <ZoomIn className="w-4 h-4 text-[#F28C28]" />
              <span className="text-[11px] font-semibold leading-none">Zoom +</span>
            </button>
            <button
              type="button"
              onClick={onZoomOut}
              className="min-h-[48px] min-w-[48px] px-2 py-1.5 rounded-xl bg-[#1B2738] active:bg-[#2A394E] border border-white/10 text-white flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <ZoomOut className="w-4 h-4 text-[#F28C28]" />
              <span className="text-[11px] font-semibold leading-none">Zoom −</span>
            </button>
          </div>

          {/* Camera Views */}
          <div>
            <p className="text-[11px] font-semibold text-slate-400 mb-1.5">Vistas da Câmera</p>
            <div className="grid grid-cols-3 gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p.id)}
                  className="min-h-[48px] min-w-[48px] px-2 py-1.5 rounded-xl bg-[#1B2738] hover:border-[#F28C28] border border-white/10 text-xs font-semibold text-slate-100 flex items-center justify-center cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Scene Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={onCenterCamera}
              className="min-h-[48px] min-w-[48px] px-3 py-1.5 rounded-xl bg-[#1B2738] border border-white/10 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Crosshair className="w-4 h-4 text-[#F28C28]" />
              <span>Centralizar</span>
            </button>
            <button
              type="button"
              onClick={onResetAll}
              className="min-h-[48px] min-w-[48px] px-3 py-1.5 rounded-xl bg-[#1B2738] border border-white/10 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-amber-400" />
              <span>Resetar</span>
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="min-h-[48px] min-w-[48px] px-3 py-1.5 rounded-xl bg-[#1B2738] border border-sky-400/40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 text-sky-400" />
              ) : (
                <Maximize2 className="w-4 h-4 text-sky-400" />
              )}
              <span>{isFullscreen ? 'Sair Cheia' : 'Tela Cheia'}</span>
            </button>
            <button
              type="button"
              onClick={onTakePhoto}
              className="min-h-[48px] min-w-[48px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Foto 3D</span>
            </button>
          </div>

          {/* Exploded View & X-Ray when supported */}
          {(typeof explodeValue === 'number' && onChangeExplode) || onToggleXray ? (
            <div className="p-2.5 rounded-xl bg-[#1B2738]/80 border border-white/10 space-y-2">
              {typeof explodeValue === 'number' && onChangeExplode && (
                <label className="flex items-center gap-2.5 text-xs">
                  <span className="text-slate-300 font-semibold whitespace-nowrap">Explodida</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={explodeValue}
                    onChange={(e) => onChangeExplode(parseFloat(e.target.value))}
                    className="w-full accent-[#F28C28] cursor-pointer h-8"
                  />
                  <span className="font-mono text-[#F28C28] w-10 text-right">
                    {Math.round(explodeValue * 100)}%
                  </span>
                </label>
              )}
              {onToggleXray && (
                <button
                  type="button"
                  onClick={onToggleXray}
                  className={`w-full min-h-[48px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                    xrayMode
                      ? 'bg-cyan-400 text-[#101B2D]'
                      : 'bg-[#101B2D] text-slate-200 border border-white/10'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  <span>{xrayMode ? 'Raio-X Ativado' : 'Modo Interno (Raio-X)'}</span>
                </button>
              )}
            </div>
          ) : null}
        </div>
      );
    }

    if (activeTab === 'components') {
      return (
        <div className="space-y-2.5">
          {quickBar}
          {isSingleMesh && (
            <div className="p-2.5 rounded-xl bg-amber-950/60 border border-amber-500/50 text-[11px] text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Modelo de malha única detectado — seleção individual de subcomponentes indisponível.
              </span>
            </div>
          )}
          {/* Search Bar (16px font prevents iOS Safari zoom) */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={partSearch}
              onChange={(e) => setPartSearch(e.target.value)}
              placeholder="Buscar componente pelo nome..."
              className="w-full min-h-[48px] pl-9 pr-3 py-2 rounded-xl bg-[#1B2738] border border-white/15 text-base sm:text-sm text-white placeholder-slate-400 focus:border-[#F28C28] focus:outline-none"
            />
          </div>

          {/* Active Selection Quick Bar */}
          {(selectedPartId || hasHiddenOrIsolated) && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {selectedPartId && (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleIsolatePart(selectedPartId)}
                    className={`min-h-[48px] px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      selectedIsIsolated
                        ? 'bg-[#F28C28] text-[#101B2D]'
                        : 'bg-[#1B2738] text-white border border-white/15'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    <span>{selectedIsIsolated ? 'Sair Isolar' : 'Isolar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleHidePart(selectedPartId)}
                    className={`min-h-[48px] px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      selectedIsHidden
                        ? 'bg-red-500/80 text-white'
                        : 'bg-[#1B2738] text-white border border-white/15'
                    }`}
                  >
                    {selectedIsHidden ? (
                      <Eye className="w-4 h-4" />
                    ) : (
                      <EyeOff className="w-4 h-4" />
                    )}
                    <span>{selectedIsHidden ? 'Exibir' : 'Ocultar'}</span>
                  </button>
                </>
              )}
              {hasHiddenOrIsolated && (
                <button
                  type="button"
                  onClick={onShowAllParts}
                  className="min-h-[48px] px-2.5 py-1.5 rounded-xl bg-sky-500 text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer col-span-2 sm:col-span-1"
                >
                  <Box className="w-4 h-4" />
                  <span>Modelo completo</span>
                </button>
              )}
              {selectedPartId && onOpenFullInspection && (
                <button
                  type="button"
                  onClick={onOpenFullInspection}
                  className="min-h-[48px] px-2.5 py-1.5 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileSearch className="w-4 h-4" />
                  <span>Inspecionar</span>
                </button>
              )}
            </div>
          )}

          {/* Parts List */}
          {filteredParts.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              {parts.length === 0
                ? 'Este arquivo 3D não possui peças separadas identificadas.'
                : 'Nenhuma peça encontrada com este nome.'}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[22dvh] overflow-y-auto pr-0.5">
              {filteredParts.map((part) => {
                const isSel = part.id === selectedPartId;
                const isIso = part.id === isolatedPartId || part.isIsolated;
                const isHid = part.isHidden || hiddenPartIds.includes(part.id);
                return (
                  <div
                    key={part.id}
                    className={`rounded-xl border p-2 flex items-center justify-between gap-2 ${
                      isSel
                        ? 'bg-[#F28C28]/20 border-[#F28C28] text-white'
                        : 'bg-[#1B2738] border-white/10 text-slate-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPart(part.id, true)}
                      className="flex-1 min-h-[48px] px-2 text-left cursor-pointer min-w-0"
                    >
                      <span
                        className={`text-xs font-bold block truncate ${
                          isHid ? 'line-through text-slate-400' : ''
                        }`}
                      >
                        {part.name}
                      </span>
                      {part.subtitle && (
                        <span className="text-[11px] text-slate-400 block truncate">
                          {part.subtitle}
                        </span>
                      )}
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleIsolatePart(part.id)}
                        aria-label={`Isolar ${part.name}`}
                        className={`min-h-[48px] min-w-[48px] px-2.5 rounded-lg text-[11px] font-bold inline-flex flex-col items-center justify-center cursor-pointer ${
                          isIso
                            ? 'bg-[#F28C28] text-[#101B2D]'
                            : 'bg-[#101B2D] text-slate-200 border border-white/10'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>{isIso ? 'Isolada' : 'Isolar'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleHidePart(part.id)}
                        aria-label={isHid ? `Exibir ${part.name}` : `Ocultar ${part.name}`}
                        className={`min-h-[48px] min-w-[48px] px-2 rounded-lg text-[11px] font-bold inline-flex flex-col items-center justify-center cursor-pointer ${
                          isHid
                            ? 'bg-red-500/80 text-white'
                            : 'bg-[#101B2D] text-slate-200 border border-white/10'
                        }`}
                      >
                        {isHid ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{isHid ? 'Exibir' : 'Ocultar'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (activeTab === 'info') {
      if (!selectedPartId || !selectedPartItem) {
        return (
          <div className="space-y-2.5">
            {quickBar}
            <div className="p-3 rounded-xl bg-[#1B2738] border border-white/10 text-center space-y-2">
            <Info className="w-6 h-6 text-[#F28C28] mx-auto" />
            <p className="text-xs font-semibold text-white">
              Toque em uma peça no modelo 3D (ou selecione na aba Componentes) para ver seus dados técnicos.
            </p>
            <button
              type="button"
              onClick={() => onChangeTab('components')}
              className="min-h-[48px] px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>Ver Lista de Peças ({parts.length})</span>
            </button>
          </div>
          </div>
        );
      }

      return (
        <div className="space-y-3">
          {quickBar}
          <div className="p-3 rounded-xl bg-[#1B2738] border border-[#F28C28]/60 space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28] block">
              Peça Selecionada em Destaque
            </span>
            <h3 className="text-sm font-bold text-white leading-snug">{technicalSummary.name}</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              <strong className="text-slate-100">Função:</strong> {technicalSummary.functionText}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-1.5 max-h-[18dvh] overflow-y-auto pr-0.5">
            {technicalSummary.fields.map((field) => (
              <div
                key={field.label}
                className="px-3 py-2 rounded-xl bg-[#1B2738]/80 border border-white/10 text-xs"
              >
                <span className="text-[11px] font-semibold text-slate-400 block">
                  {field.label}
                </span>
                <span
                  className={`block mt-0.5 leading-snug ${
                    field.value === 'Não cadastrado'
                      ? 'text-slate-400 italic'
                      : 'text-slate-100'
                  }`}
                >
                  {field.value}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => onSelectPart(selectedPartId, true)}
              className="min-h-[48px] px-2.5 py-1.5 rounded-xl bg-[#1B2738] border border-white/10 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Crosshair className="w-4 h-4 text-[#F28C28]" />
              <span>Centralizar</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleIsolatePart(selectedPartId)}
              className={`min-h-[48px] px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                selectedIsIsolated
                  ? 'bg-[#F28C28] text-[#101B2D]'
                  : 'bg-[#1B2738] text-white border border-white/10'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>{selectedIsIsolated ? 'Sair Isolar' : 'Isolar'}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleHidePart(selectedPartId)}
              className={`min-h-[48px] px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                selectedIsHidden
                  ? 'bg-red-500 text-white'
                  : 'bg-[#1B2738] text-white border border-white/10'
              }`}
            >
              {selectedIsHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span>{selectedIsHidden ? 'Exibir' : 'Ocultar'}</span>
            </button>
            {onOpenFullInspection ? (
              <button
                type="button"
                onClick={onOpenFullInspection}
                className="min-h-[48px] px-2.5 py-1.5 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileSearch className="w-4 h-4" />
                <span>Ficha / Anexos</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onShowAllParts}
                className="min-h-[48px] px-2.5 py-1.5 rounded-xl bg-sky-500 text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Box className="w-4 h-4" />
                <span>Completo</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    if (activeTab === 'animation') {
      return (
        <div className="space-y-3">
          {quickBar}
          {!hasAnimations ? (
            <div className="p-3 rounded-xl bg-[#1B2738] border border-amber-500/40 text-xs text-slate-200 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-300">Animação Indisponível</p>
                <p className="mt-0.5 text-slate-300 leading-relaxed">
                  {animationReasonIfDisabled ||
                    'Este modelo 3D não possui trilhas de animação embutidas nem cinemática suportada.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleAnimation}
                className={`min-h-[48px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                  isAnimationPlaying
                    ? 'bg-emerald-500 text-[#101B2D]'
                    : 'bg-[#F28C28] text-[#101B2D]'
                }`}
              >
                {isAnimationPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                <span>{isAnimationPlaying ? 'Pausar Animação' : 'Iniciar Animação'}</span>
              </button>

              {onToggleAutoOrbit && (
                <button
                  type="button"
                  onClick={onToggleAutoOrbit}
                  className={`min-h-[48px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                    autoOrbit
                      ? 'bg-sky-500 text-[#101B2D]'
                      : 'bg-[#1B2738] text-white border border-white/15'
                  }`}
                >
                  <RotateCw className="w-4 h-4" />
                  <span>{autoOrbit ? 'Parar Órbita 360°' : 'Girar 360° Contínuo'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    if (activeTab === 'settings') {
      const qualityOptions: Array<{ id: QualityPreset; label: string }> = [
        { id: 'auto', label: 'Automático' },
        { id: 'high', label: 'Alta' },
        { id: 'medium', label: 'Média' },
        { id: 'low', label: 'Baixa' },
      ];

      return (
        <div className="space-y-3">
          {quickBar}
          {/* Quality Selector */}
          <div>
            <p className="text-[11px] font-semibold text-slate-300 mb-1.5">
              Qualidade Gráfica 3D (sem alterar arquivo original)
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {qualityOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeQualityPreset(opt.id)}
                  className={`min-h-[48px] px-2 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                    qualityPreset === opt.id
                      ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                      : 'bg-[#1B2738] text-slate-200 border-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">{resolvedQuality.description}</p>
          </div>

          {/* Offline Status */}
          <div className="p-3 rounded-xl bg-[#1B2738] border border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              {offlineStatus === 'online_only' ? (
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <div>
                <span className="font-bold text-white block">{offlineLabel}</span>
                <span className="text-[11px] text-slate-400 truncate max-w-[200px] block">
                  {modelTitle}
                </span>
              </div>
            </div>

            {canDownloadOffline && offlineStatus === 'online_only' && onDownloadOffline && (
              <button
                type="button"
                disabled={downloadingOffline}
                onClick={onDownloadOffline}
                className="min-h-[48px] px-3 py-1.5 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{downloadingOffline ? 'Salvando...' : 'Salvar Offline'}</span>
              </button>
            )}
          </div>

          {extraSettingsActions}

          <button
            type="button"
            onClick={() => onToggleControlsHidden(true)}
            className="w-full min-h-[48px] px-4 py-2 rounded-xl bg-[#1B2738] border border-white/15 text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <EyeOff className="w-4 h-4 text-[#F28C28]" />
            <span>Ocultar Todos os Controles (Só 3D)</span>
          </button>
        </div>
      );
    }

    return null;
  };

  const navItems: Array<{
    id: 'library' | 'files' | 'voice' | 'gestures' | 'components';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    isActive?: boolean;
    customTone?: string;
    onPress: () => void;
  }> = [
    {
      id: 'library',
      label: 'Biblioteca',
      icon: FolderOpen,
      isActive: activeTab === 'library',
      onPress: () => handleTabPress('library'),
    },
    {
      id: 'files',
      label: 'Arquivos',
      icon: FileText,
      isActive: activeTab === 'files',
      onPress: () => handleTabPress('files'),
    },
    {
      id: 'voice',
      label: instructorSpeaking || voiceEngineState === 'speaking'
        ? 'Falando'
        : voiceEngineState === 'processing'
        ? 'IA...'
        : voiceEngineState === 'error'
        ? 'Erro'
        : voiceActive
        ? 'Ouvindo'
        : 'Voz',
      icon:
        instructorSpeaking || voiceEngineState === 'speaking'
          ? Volume2
          : voiceEngineState === 'processing'
          ? Sparkles
          : voiceEngineState === 'error'
          ? AlertTriangle
          : voiceActive
          ? Mic
          : MicOff,
      isActive: voiceActive || instructorSpeaking || voiceEngineState === 'processing',
      customTone:
        voiceEngineState === 'error'
          ? 'bg-red-600 text-white'
          : instructorSpeaking || voiceEngineState === 'speaking'
          ? 'bg-amber-400 text-[#101B2D]'
          : voiceEngineState === 'processing'
          ? 'bg-sky-400 text-[#101B2D]'
          : voiceActive || voiceEngineState === 'listening'
          ? 'bg-emerald-500 text-[#101B2D]'
          : undefined,
      onPress: () => onToggleVoice?.(),
    },
    {
      id: 'gestures',
      label: 'Gestos',
      icon: Hand,
      isActive: gesturesActive,
      onPress: () => onToggleGestures?.(),
    },
    {
      id: 'components',
      label: 'Componentes',
      icon: Layers,
      isActive: activeTab === 'components',
      onPress: () => handleTabPress('components'),
    },
  ];

  const showVoiceHudStrip = Boolean(
    voiceActive || voiceStatus || instructorSpeaking || instructorSubtitle
  );

  const renderVoiceStatusBanner = () => {
    if (!showVoiceHudStrip) return null;
    const isSpeakingState = instructorSpeaking || voiceEngineState === 'speaking';
    const isErrorState = voiceEngineState === 'error';
    const isProcessingState = voiceEngineState === 'processing';
    const isListeningState = voiceActive || voiceEngineState === 'listening';

    return (
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-auto rounded-xl bg-[#101B2D]/95 border px-3 py-2 text-white shadow-xl space-y-1 ${
          isErrorState
            ? 'border-red-500/80'
            : isSpeakingState
            ? 'border-amber-400/80'
            : isProcessingState
            ? 'border-sky-400/80'
            : isListeningState
            ? 'border-emerald-400/80'
            : 'border-white/20'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {isSpeakingState ? (
              <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
            ) : isErrorState ? (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            ) : isProcessingState ? (
              <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            ) : isListeningState ? (
              <Mic className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <MicOff className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="text-[11px] font-bold truncate">
              {isSpeakingState
                ? 'Instrutor falando'
                : voiceStatus ||
                  (isListeningState
                    ? 'Estou ouvindo...'
                    : isProcessingState
                    ? 'Processando sua pergunta...'
                    : 'Comando de voz desativado.')}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {isSpeakingState && onStopSpeaking && (
              <button
                type="button"
                onClick={onStopSpeaking}
                className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <VolumeX className="w-3.5 h-3.5" />
                <span>Parar</span>
              </button>
            )}
            {onHelpVoice && (
              <button
                type="button"
                onClick={onHelpVoice}
                aria-label="Ajuda de comandos de voz"
                className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-[#1B2738] text-slate-200 text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#F28C28]" />
              </button>
            )}
          </div>
        </div>
        {instructorSubtitle && (
          <p className="text-[11px] text-slate-200 leading-snug line-clamp-2">
            {instructorSubtitle}
          </p>
        )}
      </div>
    );
  };

  const activeTabTitleMap: Record<Mobile3DTabId, string> = {
    library: 'Biblioteca 3D',
    files: 'Arquivos Vinculados',
    components: 'Componentes 3D',
    view: 'Visualizar & Câmera',
    info: 'Informações Técnicas',
    animation: 'Animações 3D',
    settings: 'Configurações & Offline',
  };

  // Landscape Side Panel Mode
  if (isLandscape) {
    return (
      <>
        {/* Top Compact Hide/Exit Strip in Landscape */}
        <div
          className="pointer-events-none absolute top-0 left-0 right-0 z-20 flex items-center justify-between p-2"
          style={{
            paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
            paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
            paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
          }}
        >
          <div className="pointer-events-auto rounded-xl bg-[#101B2D]/90 border border-white/15 px-3 py-1.5 text-white max-w-[45%]">
            <p className="text-[11px] font-bold truncate">{modelTitle}</p>
            {selectedPartItem && (
              <p className="text-[10px] text-[#F28C28] truncate">{selectedPartItem.name}</p>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTakePhoto}
              aria-label="Tirar foto 3D"
              className="min-h-[48px] min-w-[48px] px-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Foto</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleControlsHidden(true)}
              aria-label="Ocultar controles"
              className="min-h-[48px] min-w-[48px] px-2.5 rounded-xl bg-[#101B2D]/95 border border-white/15 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <EyeOff className="w-4 h-4 text-[#F28C28]" />
              <span>Ocultar</span>
            </button>
            {isFullscreen && (
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label="Sair da tela cheia"
                className="min-h-[48px] min-w-[48px] px-2.5 rounded-xl bg-[#101B2D]/95 border border-red-400/50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Minimize2 className="w-4 h-4 text-red-400" />
                <span>Sair</span>
              </button>
            )}
          </div>
        </div>

        {/* Disabled Animation Explanation Callout */}
        {disabledAnimBanner && (
          <div className="pointer-events-auto absolute top-16 left-3 z-30 max-w-xs rounded-xl bg-[#101B2D]/95 border border-amber-500/60 p-3 text-xs text-white shadow-xl flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold text-amber-300">Animação desabilitada</p>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {animationReasonIfDisabled ||
                  'Este modelo 3D não possui animações embutidas.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDisabledAnimBanner(false)}
              aria-label="Fechar aviso"
              className="min-h-[48px] min-w-[48px] flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Landscape Voice Status Banner (top-left below title) */}
        {showVoiceHudStrip && (
          <div className="pointer-events-none absolute top-14 left-3 z-20 max-w-xs">
            {renderVoiceStatusBanner()}
          </div>
        )}

        {/* Right Side Panel in Landscape (leaves full 3D vertical height!) */}
        <div
          className="pointer-events-none absolute top-14 bottom-2 right-2 z-20 flex items-end gap-2 max-w-[92vw]"
          style={{
            paddingRight: 'env(safe-area-inset-right)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          {activeTab && (
            <div className="pointer-events-auto w-[300px] sm:w-[340px] max-h-full overflow-y-auto rounded-2xl bg-[#101B2D]/95 border border-white/15 p-3 text-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2.5">
                <span className="text-xs font-bold text-[#F28C28]">
                  {activeTabTitleMap[activeTab]}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeTab(null)}
                  aria-label="Recolher painel"
                  className="min-h-[48px] min-w-[48px] -my-2 -mr-2 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderDrawerBody()}
            </div>
          )}

          {/* Compact Side Menu Column (5 items >= 48x48px) */}
          <nav
            aria-label="Controles 3D"
            className="pointer-events-auto flex flex-col gap-1 rounded-2xl bg-[#101B2D]/95 border border-white/15 p-1.5 shadow-2xl"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onPress}
                  className={`min-h-[48px] min-w-[56px] px-1.5 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                    item.customTone
                      ? item.customTone
                      : item.isActive
                      ? 'bg-[#F28C28] text-[#101B2D]'
                      : 'text-slate-200 hover:bg-[#1B2738]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="truncate max-w-[56px]">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </>
    );
  }

  // Portrait Mobile Mode: Top Compact Header + Collapsible Bottom Sheet + 5-Item Bottom Bar
  return (
    <>
      {/* Top Safe Compact Bar */}
      <div
        className="pointer-events-none absolute top-0 left-0 right-0 z-20 flex items-start justify-between gap-2 p-2.5"
        style={{
          paddingTop: 'max(0.625rem, env(safe-area-inset-top))',
          paddingLeft: 'max(0.625rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.625rem, env(safe-area-inset-right))',
        }}
      >
        <div className="pointer-events-auto rounded-xl bg-[#101B2D]/90 border border-white/15 px-3 py-1.5 text-white max-w-[55%] shadow-md">
          <p className="text-[11px] font-mono font-bold text-[#F28C28] truncate">{modelTitle}</p>
          <p className="text-xs font-semibold text-slate-100 truncate">
            {selectedPartItem ? selectedPartItem.name : 'Toque 1x para selecionar · 2x focar'}
          </p>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onTakePhoto}
            aria-label="Tirar Foto 3D"
            className="min-h-[48px] min-w-[48px] px-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer shadow-md"
          >
            <Camera className="w-4 h-4" />
            <span className="text-[10px] leading-none">Foto</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleControlsHidden(true)}
            aria-label="Ocultar controles"
            className="min-h-[48px] min-w-[48px] px-2 rounded-xl bg-[#101B2D]/90 border border-white/15 text-white inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer shadow-md"
          >
            <EyeOff className="w-4 h-4 text-[#F28C28]" />
            <span className="text-[10px] leading-none">Ocultar</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
            className={`min-h-[48px] min-w-[48px] px-2 rounded-xl border inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer shadow-md ${
              isFullscreen
                ? 'bg-[#101B2D]/95 border-red-400/60 text-white'
                : 'bg-[#101B2D]/90 border-white/15 text-white'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4 text-red-400" />
            ) : (
              <Maximize2 className="w-4 h-4 text-sky-400" />
            )}
            <span className="text-[10px] leading-none">
              {isFullscreen ? 'Sair' : 'Cheia'}
            </span>
          </button>
        </div>
      </div>

      {/* Disabled Animation Explanation Toast */}
      {disabledAnimBanner && (
        <div className="pointer-events-auto absolute bottom-[calc(4.75rem+env(safe-area-inset-bottom))] inset-x-3 z-30 rounded-2xl bg-[#101B2D]/95 border border-amber-500/60 p-3 text-xs text-white shadow-2xl flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold text-amber-300">Animação desabilitada</p>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
              {animationReasonIfDisabled ||
                'Este modelo 3D não possui trilhas de animação embutidas nem cinemática suportada.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDisabledAnimBanner(false)}
            aria-label="Fechar aviso"
            className="min-h-[48px] min-w-[48px] -m-1.5 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Portrait Voice Status & Live Subtitles Banner above Bottom Sheet */}
      {showVoiceHudStrip && (
        <div className="pointer-events-none px-2.5 pb-1.5 z-20 shrink-0">
          {renderVoiceStatusBanner()}
        </div>
      )}

      {/* Collapsible Bottom Drawer + Dedicated 5-Item 3D Menu */}
      <div
        className="pointer-events-none shrink-0 z-20 w-full bg-[#101B2D] border-t border-white/15"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        {activeTab && (
          <div className="pointer-events-auto border-b border-white/10 bg-[#101B2D] px-3 pt-2.5 pb-3 max-h-[34dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[#F28C28]">
                {activeTabTitleMap[activeTab]}
              </span>
              <button
                type="button"
                onClick={() => onChangeTab(null)}
                aria-label="Recolher painel"
                className="min-h-[48px] min-w-[48px] -my-2 -mr-2 px-2 rounded-lg text-slate-300 hover:text-white inline-flex items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer"
              >
                <ChevronDown className="w-4 h-4 text-[#F28C28]" />
                <span>Recolher</span>
              </button>
            </div>
            {renderDrawerBody()}
          </div>
        )}

        {/* 5-Item Bottom 3D Menu (min 48x48px per item) */}
        <nav aria-label="Menu 3D Mobile" className="pointer-events-auto grid grid-cols-5 gap-1 p-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onPress}
                className={`min-h-[48px] min-w-[48px] px-1 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                  item.customTone
                    ? item.customTone
                    : item.isActive
                    ? 'bg-[#F28C28] text-[#101B2D]'
                    : 'text-slate-200 hover:bg-[#1B2738]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full leading-tight">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
};
