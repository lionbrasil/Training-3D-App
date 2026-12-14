import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Columns, FileVideo } from 'lucide-react';
import {
  Component3DMetadata,
  EquipmentModel,
  TrainingContent,
  UnifiedMediaViewerItem,
} from '../types/mining';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { Interactive3DSidePanel } from './Interactive3DSidePanel';

export interface WorkspaceHandCursorState {
  clientX: number;
  clientY: number;
  pinching: boolean;
  hoveredLabel?: string;
  pinchProgress?: number;
  awaitingRelease?: boolean;
}

type WidthStep = 30 | 35 | 40 | 45 | 50 | 55 | 62;

const WIDTH_STEPS: WidthStep[] = [30, 35, 40, 45, 50, 55, 62];

const WIDTH_CLASS_MAP: Record<WidthStep, string> = {
  30: 'lg:w-[30%]',
  35: 'lg:w-[35%]',
  40: 'lg:w-[40%]',
  45: 'lg:w-[45%]',
  50: 'lg:w-[50%]',
  55: 'lg:w-[55%]',
  62: 'lg:w-[62%]',
};

function snapWidthStep(pct: number): WidthStep {
  let closest: WidthStep = 40;
  let bestDiff = Infinity;
  for (const step of WIDTH_STEPS) {
    const diff = Math.abs(step - pct);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = step;
    }
  }
  return closest;
}

interface Interactive3DWorkspaceProps {
  equipment: EquipmentModel;
  selectedComponent: DetectedComponentInfo | null;
  allComponents: DetectedComponentInfo[];
  componentsMeta: Record<string, Component3DMetadata>;
  panelOpen: boolean;
  activeMediaItem: UnifiedMediaViewerItem | null;
  onSelectMediaItem: (item: UnifiedMediaViewerItem | null) => void;
  onSelectComponent: (componentId: string) => void;
  onSaveComponentMeta?: (nextMeta: Component3DMetadata) => void;
  onClosePanel: () => void;
  libraryContents?: TrainingContent[];
  canEdit: boolean;
  appId?: string;
  appScopeToken?: string | null;
  onHighlightComponent?: (componentId: string) => void;
  onSpeakText?: (text: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  workspaceRef?: React.RefObject<HTMLDivElement | null>;
  area2Cursor?: WorkspaceHandCursorState | null;
  children: (ctx: { splitOpen: boolean }) => React.ReactNode;
}

export const Interactive3DWorkspace: React.FC<Interactive3DWorkspaceProps> = ({
  equipment,
  selectedComponent,
  allComponents,
  componentsMeta,
  panelOpen,
  activeMediaItem,
  onSelectMediaItem,
  onSelectComponent,
  onSaveComponentMeta,
  onClosePanel,
  libraryContents = [],
  canEdit,
  appId,
  appScopeToken,
  onHighlightComponent,
  onSpeakText,
  onNotify,
  workspaceRef: externalWorkspaceRef,
  area2Cursor,
  children,
}) => {
  const internalWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = externalWorkspaceRef || internalWorkspaceRef;
  const area2CursorRef = useRef<HTMLDivElement | null>(null);

  const [panelWidthStep, setPanelWidthStep] = useState<WidthStep>(40);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [mobilePane, setMobilePane] = useState<'split' | '3d' | 'content'>('split');
  const draggingSplitRef = useRef(false);
  const prevSelectedCompIdRef = useRef<string | null>(selectedComponent?.componentId || null);

  const showSidePanel = Boolean(panelOpen && selectedComponent);
  const activeDesktopSplit = showSidePanel && !isMinimized;

  useEffect(() => {
    const currentId = selectedComponent?.componentId || null;
    if (panelOpen && currentId && currentId !== prevSelectedCompIdRef.current) {
      setIsMinimized(false);
    }
    prevSelectedCompIdRef.current = currentId;
  }, [panelOpen, selectedComponent?.componentId]);

  useEffect(() => {
    if (activeMediaItem && isMinimized) {
      setIsMinimized(false);
    }
  }, [activeMediaItem?.id, isMinimized]);

  useEffect(() => {
    if (!area2Cursor || !area2CursorRef.current) return;
    area2CursorRef.current.style.transform = `translate3d(${Math.round(
      area2Cursor.clientX
    )}px, ${Math.round(area2Cursor.clientY)}px, 0) translate(-50%, -50%)`;
  }, [area2Cursor]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingSplitRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rightPct = ((rect.right - e.clientX) / rect.width) * 100;
      const snapped = snapWidthStep(rightPct);
      setPanelWidthStep(snapped);
      setIsExpanded(snapped >= 55);
    };
    const onPointerUp = () => {
      draggingSplitRef.current = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [workspaceRef]);

  const handleToggleExpand = useCallback(() => {
    setIsExpanded((prev) => {
      const next = !prev;
      setPanelWidthStep(next ? 62 : 40);
      return next;
    });
  }, []);

  const attachmentsCount = selectedComponent
    ? componentsMeta[selectedComponent.componentId]?.attachments?.length || 0
    : 0;

  return (
    <div ref={workspaceRef} className="relative w-full space-y-2">
      {/* Mobile / Tablet Adaptive Switcher when a 3D Object is open */}
      {showSidePanel && (
        <div className="flex lg:hidden items-center justify-between gap-1.5 rounded-xl bg-[#101B2D] text-white p-1.5 border border-white/10">
          <button
            type="button"
            onClick={() => setMobilePane('split')}
            className={`flex-1 min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
              mobilePane === 'split' ? 'bg-[#F28C28] text-[#101B2D]' : 'text-slate-200'
            }`}
          >
            <Columns className="w-3.5 h-3.5" />
            Dividir
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('3d')}
            className={`flex-1 min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
              mobilePane === '3d' ? 'bg-[#F28C28] text-[#101B2D]' : 'text-slate-200'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            Modelo 3D
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('content')}
            className={`flex-1 min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
              mobilePane === 'content' ? 'bg-[#F28C28] text-[#101B2D]' : 'text-slate-200'
            }`}
          >
            <FileVideo className="w-3.5 h-3.5" />
            Conteúdo ({attachmentsCount})
          </button>
        </div>
      )}

      {/* Split Workspace Container: ÁREA 1 (3D) + ÁREA 2 (Interactive Content Panel) */}
      <div
        className={`w-full flex flex-col lg:flex-row gap-3 lg:gap-0 items-stretch ${
          activeDesktopSplit ? 'lg:h-[640px]' : ''
        }`}
      >
        {/* ÁREA 1 — MODELO 3D INTERATIVO */}
        <div
          className={`min-w-0 flex-1 transition-all ${
            showSidePanel && mobilePane === 'content' ? 'hidden lg:block' : 'block'
          } ${activeDesktopSplit ? 'lg:h-full' : ''}`}
        >
          {children({ splitOpen: activeDesktopSplit })}
        </div>

        {/* Desktop Resizable Splitter */}
        {activeDesktopSplit && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Redimensionar área 3D e painel de conteúdo"
            onPointerDown={(e) => {
              e.preventDefault();
              draggingSplitRef.current = true;
            }}
            className="hidden lg:flex w-3 shrink-0 cursor-col-resize items-center justify-center group select-none"
          >
            <div className="w-1 h-16 rounded-full bg-slate-300 dark:bg-[#2A394E] group-hover:bg-[#F28C28] transition-colors" />
          </div>
        )}

        {/* ÁREA 2 — CONTEÚDO INTERATIVO DO OBJETO */}
        {showSidePanel && selectedComponent && !isMinimized && (
          <div
            className={`min-w-0 shrink-0 ${
              mobilePane === '3d' ? 'hidden lg:block' : 'block'
            } ${
              mobilePane === 'content'
                ? 'h-[580px] lg:h-full'
                : 'max-h-[600px] lg:max-h-none lg:h-full'
            } ${WIDTH_CLASS_MAP[panelWidthStep]}`}
          >
            <Interactive3DSidePanel
              equipment={equipment}
              selectedComponent={selectedComponent}
              allComponents={allComponents}
              componentsMeta={componentsMeta}
              activeMediaItem={activeMediaItem}
              onSelectMediaItem={onSelectMediaItem}
              onSelectComponent={onSelectComponent}
              onSaveComponentMeta={onSaveComponentMeta}
              libraryContents={libraryContents}
              canEdit={canEdit}
              appId={appId}
              appScopeToken={appScopeToken}
              isExpanded={isExpanded}
              isMinimized={isMinimized}
              onToggleExpand={handleToggleExpand}
              onToggleMinimize={() => setIsMinimized(true)}
              onClose={onClosePanel}
              onHighlightComponent={onHighlightComponent}
              onSpeakText={onSpeakText}
              onNotify={onNotify}
            />
          </div>
        )}
      </div>

      {/* Minimized Floating/Docked Bar (preserves selection and media) */}
      {showSidePanel && selectedComponent && isMinimized && (
        <Interactive3DSidePanel
          equipment={equipment}
          selectedComponent={selectedComponent}
          allComponents={allComponents}
          componentsMeta={componentsMeta}
          activeMediaItem={activeMediaItem}
          onSelectMediaItem={onSelectMediaItem}
          onSelectComponent={onSelectComponent}
          onSaveComponentMeta={onSaveComponentMeta}
          libraryContents={libraryContents}
          canEdit={canEdit}
          appId={appId}
          appScopeToken={appScopeToken}
          isExpanded={isExpanded}
          isMinimized={isMinimized}
          onToggleExpand={handleToggleExpand}
          onToggleMinimize={() => setIsMinimized(false)}
          onClose={onClosePanel}
          onHighlightComponent={onHighlightComponent}
          onSpeakText={onSpeakText}
          onNotify={onNotify}
        />
      )}

      {/* Virtual Hand Cursor over ÁREA 2 (when hand pointer moves over side panel) */}
      {area2Cursor && (
        <div
          ref={area2CursorRef}
          className="pointer-events-none fixed left-0 top-0 z-[75] flex flex-col items-center"
        >
          <div className="relative flex items-center justify-center w-11 h-11">
            {(area2Cursor.pinchProgress || 0) > 0 && (
              <svg className="w-11 h-11 -rotate-90" viewBox="0 0 40 40">
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="3"
                />
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={100.53}
                  strokeDashoffset={
                    100.53 * (1 - Math.max(0, Math.min(1, area2Cursor.pinchProgress || 0)))
                  }
                />
              </svg>
            )}
            <span
              className={`absolute w-5 h-5 rounded-full border-2 shadow-lg transition-transform ${
                area2Cursor.pinching
                  ? 'scale-75 bg-emerald-400 border-white'
                  : 'bg-[#F28C28]/55 border-[#F28C28]'
              }`}
            />
          </div>
          {(area2Cursor.hoveredLabel || (area2Cursor.pinchProgress || 0) > 0 || area2Cursor.awaitingRelease) && (
            <span className="mt-1 px-2 py-0.5 rounded bg-[#101B2D]/95 text-[10px] font-bold text-[#F28C28] whitespace-nowrap border border-[#F28C28]/50">
              {area2Cursor.awaitingRelease
                ? 'Selecionado · Afaste os dedos'
                : (area2Cursor.pinchProgress || 0) > 0
                ? `${area2Cursor.hoveredLabel || 'Abrir'} · ${Math.min(
                    3.0,
                    (area2Cursor.pinchProgress || 0) * 3
                  ).toFixed(1)}s / 3.0s`
                : area2Cursor.hoveredLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
