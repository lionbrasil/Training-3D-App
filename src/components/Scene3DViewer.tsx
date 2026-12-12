import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Cpu,
  Crosshair,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  ListTree,
  MapPin,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Scan,
  Search,
  Sun,
  Trash2,
  Upload,
  VideoOff,
  Wrench,
  X,
} from 'lucide-react';
import { ArCapabilityReport, detectArCapabilities } from '../services/arCapabilityService';
import { validateSafeUrl, validateUploadedFile } from '../utils/security';
import { Mobile3DHud, Mobile3DPartItem, Mobile3DTabId } from './Mobile3DHud';
import {
  CameraPresetId,
  classifyTapGesture,
  computeCameraPresetPose,
  emitMobile3DActive,
  QualityPreset,
  resolveQualityConfig,
  TapPoint,
} from '../utils/mobile3dUtils';

export interface Scene3DNodePart {
  id: string;
  name: string;
  rawName: string;
  nodeType: 'Mesh' | 'SkinnedMesh' | 'Group' | 'Object3D';
  depth: number;
  parentId: string | null;
  meshCount: number;
  triangleCount: number;
}

export type Scene3DNoteCategory = 'spec' | 'inspection' | 'maintenance' | 'alert';

export interface Scene3DNote {
  id: string;
  partId: string;
  partName: string;
  title: string;
  text: string;
  category: Scene3DNoteCategory;
  localAnchor: [number, number, number];
  localFloatOffset: [number, number, number];
  visible: boolean;
  createdAt: string;
}

export interface Scene3DModelInfo {
  name: string;
  source: 'procedural' | 'glb_file' | 'glb_url';
  meshCount: number;
  triangleCount: number;
  materialCount: number;
  animationCount: number;
  sizeBytes?: number;
  parts?: Scene3DNodePart[];
}

export interface Scene3DViewerProps {
  initialModelUrl?: string;
  initialModelName?: string;
  initialTextureUrl?: string;
  initialNotes?: Scene3DNote[];
  className?: string;
  deviceMode?: 'auto' | 'mobile' | 'desktop';
  onModelLoaded?: (info: Scene3DModelInfo) => void;
  onPartSelect?: (part: Scene3DNodePart | null) => void;
  onNotesChange?: (notes: Scene3DNote[]) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onClose?: () => void;
}

type DockTab = 'model' | 'parts' | 'notes' | 'textures' | 'lighting' | 'ar';
type PartClickBehavior = 'isolate' | 'hide' | 'select' | 'annotate';
type TextureChannel = 'map' | 'normalMap' | 'roughnessMap';
type StudioLightingPreset = 'studio' | 'open_pit' | 'inspection';
type ArPreviewMode = 'off' | 'camera_overlay' | 'webxr';

interface NoteComposerDraft {
  editingNoteId: string | null;
  partId: string;
  partName: string;
  localAnchor: [number, number, number];
  localFloatOffset: [number, number, number];
  title: string;
  text: string;
  category: Scene3DNoteCategory;
}

const NOTE_CATEGORY_META: Record<
  Scene3DNoteCategory,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    borderClass: string;
    dotColor: string;
    lineColor: string;
  }
> = {
  spec: {
    label: 'Especificação Técnica',
    shortLabel: 'Espec.',
    badgeClass: 'text-sky-300',
    borderClass: 'border-sky-400/80',
    dotColor: '#38BDF8',
    lineColor: 'rgba(56, 189, 248, 0.88)',
  },
  inspection: {
    label: 'Ponto de Inspeção',
    shortLabel: 'Inspeção',
    badgeClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/80',
    dotColor: '#34D399',
    lineColor: 'rgba(52, 211, 153, 0.88)',
  },
  maintenance: {
    label: 'Manutenção',
    shortLabel: 'Manut.',
    badgeClass: 'text-[#F28C28]',
    borderClass: 'border-[#F28C28]/85',
    dotColor: '#F28C28',
    lineColor: 'rgba(242, 140, 40, 0.92)',
  },
  alert: {
    label: 'Alerta de Segurança',
    shortLabel: 'Alerta',
    badgeClass: 'text-red-300',
    borderClass: 'border-red-400/85',
    dotColor: '#F87171',
    lineColor: 'rgba(248, 113, 113, 0.92)',
  },
};

function renderNoteCategoryIcon(category: Scene3DNoteCategory, className = 'w-3.5 h-3.5') {
  switch (category) {
    case 'inspection':
      return <ClipboardCheck className={className} />;
    case 'maintenance':
      return <Wrench className={className} />;
    case 'alert':
      return <AlertTriangle className={className} />;
    case 'spec':
    default:
      return <FileText className={className} />;
  }
}

const SCENE_NOTES_STORAGE_PREFIX = 'mining3d_scene_notes_v1::';

function loadStoredSceneNotes(modelName: string): Scene3DNote[] {
  if (typeof window === 'undefined' || !modelName) return [];
  try {
    const raw = window.localStorage.getItem(`${SCENE_NOTES_STORAGE_PREFIX}${modelName}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Scene3DNote[]) : [];
  } catch {
    return [];
  }
}

function saveStoredSceneNotes(modelName: string, notes: Scene3DNote[]): void {
  if (typeof window === 'undefined' || !modelName) return;
  try {
    window.localStorage.setItem(`${SCENE_NOTES_STORAGE_PREFIX}${modelName}`, JSON.stringify(notes));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

interface MaterialSnapshot {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  roughness: number;
  metalness: number;
  colorHex: number;
}

// Module-scoped reusable math helpers (zero per-frame GC allocation)
const _box3 = new THREE.Box3();
const _vec3Size = new THREE.Vector3();
const _vec3Center = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetControlsPos = new THREE.Vector3();
const _xrHitMatrix = new THREE.Matrix4();
const _rayMouse = new THREE.Vector2();
const _noteAnchorWorld = new THREE.Vector3();
const _noteFloatWorld = new THREE.Vector3();
const _noteProjAnchor = new THREE.Vector3();
const _noteProjFloat = new THREE.Vector3();
const _noteHitNormal = new THREE.Vector3();
const _noteFloatDir = new THREE.Vector3();
const _noteNormalMatrix = new THREE.Matrix3();

/**
 * Extracts individual Three.js scene-graph nodes from a loaded .glb or procedural model.
 */
function extractModelNodeParts(root: THREE.Object3D): {
  parts: Scene3DNodePart[];
  nodeMap: Map<string, THREE.Object3D>;
} {
  const parts: Scene3DNodePart[] = [];
  const nodeMap = new Map<string, THREE.Object3D>();
  let unnamedMeshIdx = 1;
  let unnamedGroupIdx = 1;

  const countSubtreeStats = (node: THREE.Object3D): { meshes: number; triangles: number } => {
    let meshes = 0;
    let triangles = 0;
    node.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh) {
        meshes += 1;
        if (m.geometry) {
          const idx = m.geometry.index;
          const pos = m.geometry.attributes.position;
          triangles += idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;
        }
      }
    });
    return { meshes, triangles };
  };

  const visit = (node: THREE.Object3D, depth: number, trackedParentId: string | null) => {
    const isRoot = depth === 0;
    const isMesh = Boolean((node as THREE.Mesh).isMesh);
    const isSkinned = Boolean((node as THREE.SkinnedMesh).isSkinnedMesh);
    const rawName = (node.name || '').trim();
    const stats = isRoot ? { meshes: 0, triangles: 0 } : countSubtreeStats(node);

    // Track every Mesh, plus any named non-mesh Group/Object3D that holds meshes
    const shouldTrack =
      !isRoot && (isMesh || (rawName.length > 0 && stats.meshes > 0));

    let nextParentId = trackedParentId;
    if (shouldTrack) {
      const displayName =
        rawName ||
        (isMesh ? `Peça_${String(unnamedMeshIdx++).padStart(2, '0')}` : `Grupo_${unnamedGroupIdx++}`);
      const nodeType: Scene3DNodePart['nodeType'] = isSkinned
        ? 'SkinnedMesh'
        : isMesh
        ? 'Mesh'
        : node.type === 'Group'
        ? 'Group'
        : 'Object3D';

      node.userData.__scenePartId = node.uuid;
      nodeMap.set(node.uuid, node);
      parts.push({
        id: node.uuid,
        name: displayName,
        rawName,
        nodeType,
        depth: Math.max(0, depth - 1),
        parentId: trackedParentId,
        meshCount: stats.meshes,
        triangleCount: stats.triangles,
      });
      nextParentId = node.uuid;
    }

    node.children.forEach((child) => visit(child, depth + 1, nextParentId));
  };

  visit(root, 0, null);
  return { parts, nodeMap };
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(3.6, 2.35, 3.9);
const DEFAULT_CONTROLS_TARGET = new THREE.Vector3(0, 0.9, 0);

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(5, 10, 20, 0.72)');
    grad.addColorStop(0.55, 'rgba(5, 10, 20, 0.28)');
    grad.addColorStop(1, 'rgba(5, 10, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createProceduralFinishTexture(
  kind: 'brushed_steel' | 'mining_amber' | 'carbon_weave',
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (kind === 'brushed_steel') {
      ctx.fillStyle = '#9aa3ad';
      ctx.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 2) {
        const lum = 135 + ((y * 17) % 36);
        ctx.fillStyle = `rgb(${lum}, ${lum + 4}, ${lum + 8})`;
        ctx.fillRect(0, y, 512, 1);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 64; i++) {
        const y = (i * 8) % 512;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(512, y);
        ctx.stroke();
      }
    } else if (kind === 'mining_amber') {
      ctx.fillStyle = '#E07C1B';
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = 'rgba(16, 27, 45, 0.14)';
      for (let y = 0; y < 512; y += 64) {
        ctx.fillRect(0, y, 512, 2);
      }
      for (let x = 0; x < 512; x += 64) {
        ctx.fillRect(x, 0, 2, 512);
      }
      ctx.fillStyle = 'rgba(255, 224, 178, 0.12)';
      ctx.fillRect(16, 16, 480, 12);
    } else {
      ctx.fillStyle = '#1E2836';
      ctx.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 16) {
        for (let x = 0; x < 512; x += 16) {
          ctx.fillStyle = (x + y) % 32 === 0 ? '#2A3648' : '#151D29';
          ctx.fillRect(x, y, 14, 14);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Composite 6-part procedural mining machinery starter assembly (used before a .glb is imported).
 * Grounded bottom-center at y = 0, varied roughness >= 0.25 and metalness between adjacent parts.
 */
function createProceduralStarterAssembly(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Conjunto Hidráulico Padrão';

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.78,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf28c28,
    roughness: 0.68,
    metalness: 0.18,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.14,
    metalness: 0.94,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    roughness: 0.12,
    metalness: 0.1,
    clearcoat: 1.0,
    opacity: 0.85,
    transparent: true,
  });

  // 1. Primary undercarriage crawler chassis
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.28, 1.45), steelMat);
  chassis.position.set(0, 0.24, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  chassis.name = 'Chassi Inferior';
  group.add(chassis);

  // 2. Left & right crawler track assemblies
  [-0.86, 0.86].forEach((zPos, idx) => {
    const track = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.34, 0.36), steelMat);
    track.position.set(0, 0.17, zPos);
    track.castShadow = true;
    track.receiveShadow = true;
    track.name = idx === 0 ? 'Esteira Direita' : 'Esteira Esquerda';
    group.add(track);
  });

  // 3. Slewing turret housing
  const turret = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.62, 1.38), amberMat);
  turret.position.set(-0.15, 0.72, 0);
  turret.castShadow = true;
  turret.receiveShadow = true;
  turret.name = 'Casa de Máquinas';
  group.add(turret);

  // 4. Operator cabin + glass
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.76, 0.56), steelMat);
  cab.position.set(0.32, 0.82, 0.44);
  cab.castShadow = true;
  cab.name = 'Cabine de Operação';
  group.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.46), glassMat);
  windshield.position.set(0.67, 0.86, 0.44);
  windshield.name = 'Vidro Frontal';
  group.add(windshield);

  // 5. Extruded bevelled boom arm
  const boomShape = new THREE.Shape();
  boomShape.moveTo(0, 0);
  boomShape.lineTo(1.35, 0.92);
  boomShape.lineTo(1.52, 0.74);
  boomShape.lineTo(0.24, -0.14);
  boomShape.closePath();
  const boomGeo = new THREE.ExtrudeGeometry(boomShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  boomGeo.translate(0, 0, -0.12);
  const boom = new THREE.Mesh(boomGeo, amberMat);
  boom.position.set(0.18, 0.78, -0.1);
  boom.castShadow = true;
  boom.name = 'Lança Principal';
  group.add(boom);

  // 6. Chrome hydraulic cylinder rod
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.05, 16), chromeMat);
  cyl.position.set(0.78, 0.96, -0.1);
  cyl.rotation.z = -0.78;
  cyl.castShadow = true;
  cyl.name = 'Cilindro Hidráulico';
  group.add(cyl);

  return group;
}

function disposeObject3D(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
      ? [mesh.material]
      : [];
    mats.forEach((mat) => {
      if (!seenMats.has(mat)) {
        seenMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        const mapKeys = [
          'map',
          'normalMap',
          'roughnessMap',
          'metalnessMap',
          'aoMap',
          'emissiveMap',
          'alphaMap',
          'bumpMap',
        ] as const;
        mapKeys.forEach((key) => {
          const tex = std[key];
          if (tex && !seenTex.has(tex)) {
            seenTex.add(tex);
            tex.dispose();
          }
        });
        mat.dispose();
      }
    });
  });
}

export const Scene3DViewer: React.FC<Scene3DViewerProps> = ({
  initialModelUrl,
  initialModelName,
  initialTextureUrl,
  initialNotes,
  className = '',
  deviceMode = 'auto',
  onModelLoaded,
  onPartSelect,
  onNotesChange,
  onNotify,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const arVideoRef = useRef<HTMLVideoElement | null>(null);
  const modelFileInputRef = useRef<HTMLInputElement | null>(null);
  const textureFileInputRef = useRef<HTMLInputElement | null>(null);

  // Three.js mutable refs (isolated from React render cycles)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const arAnchorGroupRef = useRef<THREE.Group | null>(null);
  const currentModelGroupRef = useRef<THREE.Group | null>(null);
  const partNodesMapRef = useRef<Map<string, THREE.Object3D>>(new Map());
  const selectionBoxHelperRef = useRef<THREE.Box3Helper | null>(null);
  const reticleRef = useRef<THREE.Group | null>(null);
  const gridHelperRef = useRef<THREE.GridHelper | null>(null);
  const shadowPlaneRef = useRef<THREE.Mesh | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const studioFogRef = useRef<THREE.FogExp2 | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const originalMaterialsRef = useRef<Map<THREE.Material, MaterialSnapshot>>(new Map());
  const activeCustomTexturesRef = useRef<THREE.Texture[]>([]);
  const activeObjectUrlsRef = useRef<string[]>([]);
  const isSoftwareGlRef = useRef<boolean>(false);
  const requestRenderRef = useRef<() => void>(() => {});
  const updateFloatingNotePositionsRef = useRef<() => void>(() => {});
  const smoothResetActiveRef = useRef<boolean>(false);
  const xrSessionRef = useRef<XRSession | null>(null);
  const xrHitTestSourceRef = useRef<XRHitTestSource | null>(null);
  const arStreamRef = useRef<MediaStream | null>(null);
  const lastLoadSourceRef = useRef<{
    sourceUrl: string;
    displayName: string;
    sourceType: 'glb_file' | 'glb_url';
    sizeBytes?: number;
  } | null>(null);

  // DOM refs for 60fps compositor-only floating 3D technical notes (zero per-frame React re-renders)
  const noteCardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const noteLineElsRef = useRef<Map<string, SVGLineElement>>(new Map());
  const noteDotElsRef = useRef<Map<string, SVGCircleElement>>(new Map());

  const onModelLoadedRef = useRef(onModelLoaded);
  onModelLoadedRef.current = onModelLoaded;
  const onPartSelectRef = useRef(onPartSelect);
  onPartSelectRef.current = onPartSelect;
  const onNotesChangeRef = useRef(onNotesChange);
  onNotesChangeRef.current = onNotesChange;
  const initialNotesRef = useRef(initialNotes);
  initialNotesRef.current = initialNotes;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  // UI state
  const [dockTab, setDockTab] = useState<DockTab>('model');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Mobile UX & Quality State
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1280, h: 800 }
  );
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>('auto');
  const [mobileActiveTab, setMobileActiveTab] = useState<Mobile3DTabId | null>(null);
  const [mobileControlsHidden, setMobileControlsHidden] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const isNarrowViewport = viewportSize.w < 1024;
  const isLandscape = viewportSize.w > viewportSize.h;
  const isMobile3D =
    deviceMode === 'mobile' || (deviceMode !== 'desktop' && isNarrowViewport);

  useEffect(() => {
    emitMobile3DActive('scene-3d-viewer', isMobile3D);
    return () => {
      emitMobile3DActive('scene-3d-viewer', false);
    };
  }, [isMobile3D]);

  const [modelUrlInput, setModelUrlInput] = useState(initialModelUrl || '');
  const [textureUrlInput, setTextureUrlInput] = useState(initialTextureUrl || '');
  const [loadingProgress, setLoadingProgress] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  const [modelInfo, setModelInfo] = useState<Scene3DModelInfo>({
    name: initialModelName || 'Conjunto Hidráulico Padrão',
    source: 'procedural',
    meshCount: 6,
    triangleCount: 284,
    materialCount: 4,
    animationCount: 0,
  });

  const [animPlaying, setAnimPlaying] = useState(false);
  const animPlayingRef = useRef(false);
  animPlayingRef.current = animPlaying;

  // Texture / Material controls
  const [textureChannel, setTextureChannel] = useState<TextureChannel>('map');
  const [textureRepeat, setTextureRepeat] = useState(1);
  const [materialRoughness, setMaterialRoughness] = useState(0.5);
  const [materialMetalness, setMaterialMetalness] = useState(0.35);
  const [materialOverrideActive, setMaterialOverrideActive] = useState(false);
  const [activeTextureLabel, setActiveTextureLabel] = useState<string | null>(null);

  // Lighting & Studio controls
  const [lightingPreset, setLightingPreset] = useState<StudioLightingPreset>('studio');
  const [exposure, setExposure] = useState(1.1);
  const [showGrid, setShowGrid] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);

  // Individual 3D Parts (Three.js node tree) state
  const [modelParts, setModelParts] = useState<Scene3DNodePart[]>([]);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [isolatedPartId, setIsolatedPartId] = useState<string | null>(null);
  const [hiddenPartIds, setHiddenPartIds] = useState<string[]>([]);
  const [partSearch, setPartSearch] = useState('');
  const [clickBehavior, setClickBehavior] = useState<PartClickBehavior>('isolate');
  const clickBehaviorRef = useRef<PartClickBehavior>('isolate');
  clickBehaviorRef.current = clickBehavior;

  // Floating 3D Technical Notes / Text Markers state
  const [notes, setNotes] = useState<Scene3DNote[]>([]);
  const notesRef = useRef<Scene3DNote[]>([]);
  notesRef.current = notes;
  const [showFloatingNotes, setShowFloatingNotes] = useState(true);
  const showFloatingNotesRef = useRef(true);
  showFloatingNotesRef.current = showFloatingNotes;
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
  const [noteSearch, setNoteSearch] = useState('');
  const [noteDraft, setNoteDraft] = useState<NoteComposerDraft | null>(null);
  const noteDraftRef = useRef<NoteComposerDraft | null>(null);
  noteDraftRef.current = noteDraft;

  // AR Preparation states
  const [arCapabilities, setArCapabilities] = useState<ArCapabilityReport | null>(null);
  const [arMode, setArMode] = useState<ArPreviewMode>('off');
  const [arScale, setArScale] = useState(1.0);
  const [arRotationDeg, setArRotationDeg] = useState(0);
  const [arShowReticle, setArShowReticle] = useState(true);
  const [arStatusMessage, setArStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    detectArCapabilities()
      .then((report) => {
        if (mounted) setArCapabilities(report);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  // Capture screenshot helper
  const handleTakeScreenshot = useCallback(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(modelInfo.name || 'modelo-3d').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
    onNotifyRef.current?.('Captura PNG da cena 3D salva.', 'success');
  }, [modelInfo.name]);

  // Helper to snapshot original materials of any loaded model
  const snapshotModelMaterials = useCallback((root: THREE.Object3D) => {
    const snapshots = new Map<THREE.Material, MaterialSnapshot>();
    const uniqueMats = new Set<THREE.Material>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
        ? [mesh.material]
        : [];
      mats.forEach((m) => uniqueMats.add(m));
    });

    uniqueMats.forEach((mat) => {
      const std = mat as THREE.MeshStandardMaterial;
      snapshots.set(mat, {
        map: std.map || null,
        normalMap: std.normalMap || null,
        roughnessMap: std.roughnessMap || null,
        roughness: typeof std.roughness === 'number' ? std.roughness : 0.5,
        metalness: typeof std.metalness === 'number' ? std.metalness : 0.35,
        colorHex: std.color ? std.color.getHex() : 0xffffff,
      });
    });

    originalMaterialsRef.current = snapshots;
    return uniqueMats.size;
  }, []);

  // Center, ground to y=0, and normalize scale inside arAnchorGroup
  const mountModelIntoAnchor = useCallback(
    (
      object: THREE.Group,
      name: string,
      source: Scene3DModelInfo['source'],
      animations: THREE.AnimationClip[] = [],
      sizeBytes?: number
    ) => {
      const anchor = arAnchorGroupRef.current;
      if (!anchor) return;

      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
        mixerRef.current = null;
      }
      setAnimPlaying(false);

      if (currentModelGroupRef.current) {
        anchor.remove(currentModelGroupRef.current);
        disposeObject3D(currentModelGroupRef.current);
        currentModelGroupRef.current = null;
      }

      // Compute bounding box and normalize to ~2.4m longest side, bottom flush with y = 0
      _box3.setFromObject(object);
      _box3.getSize(_vec3Size);
      const maxDim = Math.max(_vec3Size.x, _vec3Size.y, _vec3Size.z, 0.001);
      const targetScale = 2.4 / maxDim;
      object.scale.multiplyScalar(targetScale);
      object.updateMatrixWorld(true);

      _box3.setFromObject(object);
      _box3.getCenter(_vec3Center);
      object.position.x -= _vec3Center.x;
      object.position.z -= _vec3Center.z;
      object.position.y -= _box3.min.y;

      let meshCount = 0;
      let triangleCount = 0;
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          meshCount += 1;
          mesh.castShadow = !isSoftwareGlRef.current;
          mesh.receiveShadow = !isSoftwareGlRef.current;
          if (mesh.geometry) {
            const idx = mesh.geometry.index;
            const pos = mesh.geometry.attributes.position;
            triangleCount += idx
              ? Math.floor(idx.count / 3)
              : pos
              ? Math.floor(pos.count / 3)
              : 0;
          }
        }
      });

      const materialCount = snapshotModelMaterials(object);
      setMaterialOverrideActive(false);
      setActiveTextureLabel(null);

      if (animations.length > 0) {
        const mixer = new THREE.AnimationMixer(object);
        animations.forEach((clip) => mixer.clipAction(clip).play());
        mixerRef.current = mixer;
        setAnimPlaying(true);
      }

      anchor.add(object);
      currentModelGroupRef.current = object;

      // Extract Three.js node tree for individual part inspection, isolation & visibility
      const { parts: extractedParts, nodeMap } = extractModelNodeParts(object);
      partNodesMapRef.current = nodeMap;
      setModelParts(extractedParts);
      setSelectedPartId(null);
      setIsolatedPartId(null);
      setHiddenPartIds([]);
      setPartSearch('');
      setNoteDraft(null);
      setExpandedNoteId(null);

      // Re-bind persisted notes (or prop initialNotes) whose host part name matches nodes in this model
      const candidateNotes =
        initialNotesRef.current && initialNotesRef.current.length > 0
          ? initialNotesRef.current
          : loadStoredSceneNotes(name);
      const reboundNotes: Scene3DNote[] = [];
      candidateNotes.forEach((saved) => {
        const matched = extractedParts.find(
          (p) =>
            p.name === saved.partName ||
            (saved.partName && p.rawName && p.rawName === saved.partName)
        );
        if (matched) {
          reboundNotes.push({ ...saved, partId: matched.id, partName: matched.name });
        }
      });
      setNotes(reboundNotes);

      // Frame camera smoothly
      _box3.setFromObject(object);
      _box3.getCenter(_vec3Center);
      _targetControlsPos.copy(_vec3Center);
      _targetCamPos.set(_vec3Center.x + 3.2, _vec3Center.y + 1.65, _vec3Center.z + 3.4);
      smoothResetActiveRef.current = true;

      const info: Scene3DModelInfo = {
        name,
        source,
        meshCount,
        triangleCount,
        materialCount,
        animationCount: animations.length,
        sizeBytes,
        parts: extractedParts,
      };
      setModelInfo(info);
      onModelLoadedRef.current?.(info);
      requestRenderRef.current();
    },
    [snapshotModelMaterials]
  );

  // Initialize Three.js WebGLRenderer, Scene, RoomEnvironment, Lighting, OrbitControls & Reticle once
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const isSoftwareGl = detectSoftwareWebGL();
    isSoftwareGlRef.current = isSoftwareGl;

    const scene = new THREE.Scene();
    const bgColor = new THREE.Color(0x0f1726);
    scene.background = bgColor;
    const fog = new THREE.FogExp2(0x0f1726, 0.032);
    scene.fog = fog;
    studioFogRef.current = fog;
    sceneRef.current = scene;

    const width = Math.max(320, mountEl.clientWidth || 640);
    const height = Math.max(260, mountEl.clientHeight || 480);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 160);
    camera.position.copy(DEFAULT_CAMERA_POS);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.xr.enabled = true;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.overscrollBehavior = 'contain';
    mountEl.style.touchAction = 'none';
    mountEl.style.overscrollBehavior = 'contain';
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Studio PBR environment reflections (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemi);
    hemiLightRef.current = hemi;

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.1);
    keyLight.position.set(5.5, 8.0, 5.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 25;
    const d = 4.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    keyLightRef.current = keyLight;

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.95);
    rimLight.position.set(-5.0, 4.2, -4.8);
    scene.add(rimLight);
    rimLightRef.current = rimLight;

    // Studio Grid & Ground Contact Shadow Plane
    const grid = new THREE.GridHelper(14, 28, 0x334155, 0x1e293b);
    grid.position.y = 0;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMats.forEach((m) => {
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    });
    scene.add(grid);
    gridHelperRef.current = grid;

    const shadowTex = createRadialShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 4.8),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.004;
    scene.add(shadowPlane);
    shadowPlaneRef.current = shadowPlane;

    // AR Anchor Group (holds the active 3D model + future WebXR hit-test positioning)
    const arAnchorGroup = new THREE.Group();
    arAnchorGroup.name = 'AR_Anchor_Root';
    scene.add(arAnchorGroup);
    arAnchorGroupRef.current = arAnchorGroup;

    // Ground Reticle Ring for AR Alignment Readiness
    const reticleGroup = new THREE.Group();
    reticleGroup.visible = false;
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.05, 48),
      new THREE.MeshBasicMaterial({
        color: 0xf28c28,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.015;
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.34, 32),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.016;
    reticleGroup.add(outerRing, innerRing);
    arAnchorGroup.add(reticleGroup);
    reticleRef.current = reticleGroup;

    // OrbitControls (mobile touch-calibrated: 1 finger rotate, 2 fingers pinch zoom + pan)
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 1.0;
    controls.maxDistance = 18;
    controls.target.copy(DEFAULT_CONTROLS_TARGET);
    controlsRef.current = controls;

    // Pre-warm shaders once on hardware WebGL
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Coalesced On-Demand Rendering + Software-WebGL Pacing + Background Visibility Pause
    const clock = new THREE.Clock();
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let isDocHidden =
      typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false;

    function afterDraw(cb: () => void) {
      if (disposed || isDocHidden) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || isDocHidden) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const requestRender = () => {
      if (disposed || renderer.xr.isPresenting || isDocHidden) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const delta = Math.min(clock.getDelta(), 0.08);

        if (mixerRef.current && animPlayingRef.current) {
          mixerRef.current.update(delta);
        }

        if (smoothResetActiveRef.current) {
          const factor = 1 - Math.exp(-7 * Math.max(delta, 0.016));
          camera.position.lerp(_targetCamPos, factor);
          controls.target.lerp(_targetControlsPos, factor);
          if (
            camera.position.distanceTo(_targetCamPos) < 0.015 &&
            controls.target.distanceTo(_targetControlsPos) < 0.015
          ) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetControlsPos);
            smoothResetActiveRef.current = false;
          }
        }

        const changed = controls.update();
        renderer.render(scene, camera);
        updateFloatingNotePositionsRef.current();

        const continueActive =
          Boolean(changed) ||
          smoothResetActiveRef.current ||
          controls.autoRotate ||
          (Boolean(mixerRef.current) && animPlayingRef.current);

        const done = () => {
          renderBusy = false;
          if (renderDirty || continueActive) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };

    requestRenderRef.current = requestRender;

    const handleControlsStart = () => {
      smoothResetActiveRef.current = false;
      requestRender();
    };
    const handleControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('change', handleControlsChange);

    // Raycasting for direct click on 3D pieces & surface note placement (ignoring camera orbit drags)
    const raycaster = new THREE.Raycaster();
    const activeTouches = new Set<number>();
    let pointerDownPos: TapPoint | null = null;
    let pointerDownAt = 0;
    let pointerMultiTouch = false;
    let pointerDownId: number | null = null;
    let lastTapTime = 0;
    let lastTapPos: TapPoint | null = null;
    let lastHoverCheck = 0;

    const resolveHitDetails = (
      clientX: number,
      clientY: number
    ): {
      partId: string;
      pointWorld: THREE.Vector3;
      normalWorld: THREE.Vector3;
    } | null => {
      const modelRoot = currentModelGroupRef.current;
      if (!modelRoot) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _rayMouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects([modelRoot], true);
      for (const hit of hits) {
        let cur: THREE.Object3D | null = hit.object;
        let isChainVisible = true;
        while (cur && cur !== modelRoot) {
          if (!cur.visible) {
            isChainVisible = false;
            break;
          }
          cur = cur.parent;
        }
        if (!isChainVisible) continue;
        let tracked: THREE.Object3D | null = hit.object;
        while (tracked && tracked !== modelRoot) {
          if (typeof tracked.userData?.__scenePartId === 'string') {
            if (hit.face) {
              _noteNormalMatrix.getNormalMatrix(hit.object.matrixWorld);
              _noteHitNormal.copy(hit.face.normal).applyMatrix3(_noteNormalMatrix).normalize();
            } else {
              _noteHitNormal.copy(camera.position).sub(hit.point).normalize();
            }
            return {
              partId: tracked.userData.__scenePartId as string,
              pointWorld: hit.point.clone(),
              normalWorld: _noteHitNormal.clone(),
            };
          }
          tracked = tracked.parent;
        }
      }
      return null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      activeTouches.add(ev.pointerId);
      if (activeTouches.size > 1) {
        pointerMultiTouch = true;
        pointerDownPos = null;
        return;
      }
      pointerDownId = ev.pointerId;
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
      pointerDownAt = performance.now();
      pointerMultiTouch = false;
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerType === 'touch') return;
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const hit = resolveHitDetails(ev.clientX, ev.clientY);
      if (hit) {
        renderer.domElement.style.cursor =
          clickBehaviorRef.current === 'annotate' ? 'crosshair' : 'pointer';
      } else {
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      activeTouches.delete(ev.pointerId);
      if (!pointerDownPos || pointerDownId !== ev.pointerId) {
        if (activeTouches.size === 0) {
          pointerDownPos = null;
          pointerMultiTouch = false;
        }
        return;
      }

      const endPoint: TapPoint = { x: ev.clientX, y: ev.clientY };
      const now = performance.now();
      const tapResult = classifyTapGesture({
        startPos: pointerDownPos,
        endPos: endPoint,
        elapsedMs: now - pointerDownAt,
        isMultiTouch: pointerMultiTouch,
        lastTapTime,
        lastTapPos,
        nowMs: now,
      });

      pointerDownPos = null;
      pointerDownId = null;
      pointerMultiTouch = false;
      if (tapResult.kind === 'ignore') return;

      const hit = resolveHitDetails(ev.clientX, ev.clientY);
      if (!hit) return;

      lastTapTime = tapResult.nextLastTapTime;
      lastTapPos = tapResult.nextLastTapPos;

      handlePartInteractionRef.current(
        hit.partId,
        clickBehaviorRef.current,
        hit.pointWorld,
        hit.normalWorld
      );

      if (tapResult.kind === 'double_tap') {
        const node = partNodesMapRef.current.get(hit.partId);
        if (node) {
          node.updateMatrixWorld(true);
          _box3.setFromObject(node);
          if (!_box3.isEmpty()) {
            _box3.getCenter(_vec3Center);
            _box3.getSize(_vec3Size);
            const radius = Math.max(_vec3Size.x, _vec3Size.y, _vec3Size.z, 0.35);
            _targetControlsPos.copy(_vec3Center);
            _targetCamPos.set(
              _vec3Center.x + radius * 1.45,
              _vec3Center.y + radius * 0.85,
              _vec3Center.z + radius * 1.55
            );
            smoothResetActiveRef.current = true;
            requestRender();
          }
        }
      }
    };

    const onPointerCancel = (ev: PointerEvent) => {
      activeTouches.delete(ev.pointerId);
      pointerDownPos = null;
      pointerDownId = null;
      pointerMultiTouch = false;
    };

    const onVisibilityChange = () => {
      isDocHidden = document.visibilityState === 'hidden';
      if (!isDocHidden) {
        requestRender();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);

    // WebGL context loss safety
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // ResizeObserver for crisp responsive viewport
    const handleResize = () => {
      const w = Math.max(320, mountEl.clientWidth || 640);
      const h = Math.max(260, mountEl.clientHeight || 480);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      requestRender();
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(mountEl);

    // Mount initial starter assembly
    const starter = createProceduralStarterAssembly();
    mountModelIntoAnchor(starter, initialModelName || 'Conjunto Hidráulico Padrão', 'procedural');

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('change', handleControlsChange);
      controls.dispose();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      if (xrSessionRef.current) {
        xrSessionRef.current.end().catch(() => undefined);
        xrSessionRef.current = null;
      }
      if (arStreamRef.current) {
        arStreamRef.current.getTracks().forEach((t) => t.stop());
        arStreamRef.current = null;
      }

      if (selectionBoxHelperRef.current) {
        scene.remove(selectionBoxHelperRef.current);
        selectionBoxHelperRef.current.dispose();
        selectionBoxHelperRef.current = null;
      }

      activeCustomTexturesRef.current.forEach((t) => t.dispose());
      activeCustomTexturesRef.current = [];
      activeObjectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      activeObjectUrlsRef.current = [];

      if (currentModelGroupRef.current) {
        disposeObject3D(currentModelGroupRef.current);
      }
      disposeObject3D(reticleGroup);
      shadowPlane.geometry.dispose();
      (shadowPlane.material as THREE.Material).dispose();
      shadowTex.dispose();
      grid.geometry.dispose();
      gridMats.forEach((m) => m.dispose());
      envTarget.dispose();
      renderer.dispose();
      mountEl.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load GLB/GLTF from URL or Object URL
  const loadGlbFromSource = useCallback(
    (sourceUrl: string, displayName: string, sourceType: 'glb_file' | 'glb_url', sizeBytes?: number) => {
      lastLoadSourceRef.current = { sourceUrl, displayName, sourceType, sizeBytes };
      setLoadError(null);
      setLoadingProgress(5);

      const dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath('/draco/');

      const gltfLoader = new GLTFLoader();
      gltfLoader.setDRACOLoader(dracoLoader);
      gltfLoader.setMeshoptDecoder(MeshoptDecoder);

      gltfLoader.load(
        sourceUrl,
        (gltf) => {
          dracoLoader.dispose();
          setLoadingProgress(null);
          mountModelIntoAnchor(
            gltf.scene,
            displayName,
            sourceType,
            gltf.animations || [],
            sizeBytes
          );
          onNotifyRef.current?.(`Modelo "${displayName}" renderizado no Scene3DViewer.`, 'success');
        },
        (progress) => {
          if (progress.total > 0) {
            const pct = Math.min(99, Math.round((progress.loaded / progress.total) * 100));
            setLoadingProgress(pct);
          } else {
            setLoadingProgress(55);
          }
        },
        (err) => {
          dracoLoader.dispose();
          setLoadingProgress(null);
          const msg =
            err instanceof Error
              ? err.message
              : 'Falha ao carregar o arquivo .GLB/.GLTF. Verifique se o modelo é válido e possui geometrias compatíveis.';
          setLoadError(msg);
          onNotifyRef.current?.(msg, 'error');
        }
      );
    },
    [mountModelIntoAnchor]
  );

  // Auto-load initialModelUrl if passed via props
  useEffect(() => {
    if (!initialModelUrl) return;
    const isBlobOrData =
      initialModelUrl.startsWith('blob:') ||
      initialModelUrl.startsWith('data:') ||
      initialModelUrl.startsWith('/');
    if (!isBlobOrData) {
      const check = validateSafeUrl(initialModelUrl);
      if (!check.valid) return;
    }
    loadGlbFromSource(initialModelUrl, initialModelName || 'Modelo GLB', 'glb_url');
  }, [initialModelUrl, initialModelName, loadGlbFromSource]);

  const handleImportGlbFile = (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) {
      const msg = 'Selecione um arquivo 3D no formato .GLB ou .GLTF (até 25 MB).';
      setLoadError(msg);
      onNotify?.(msg, 'error');
      return;
    }
    const check = validateUploadedFile(file, '3d');
    if (!check.ok) {
      setLoadError(check.error || 'Arquivo inválido.');
      onNotify?.(check.error || 'Arquivo inválido.', 'error');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    activeObjectUrlsRef.current.push(objUrl);
    const cleanName = file.name.replace(/\.(glb|gltf)$/i, '');
    loadGlbFromSource(objUrl, cleanName, 'glb_file', file.size);
  };

  const handleLoadGlbUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = modelUrlInput.trim();
    if (!trimmed) return;
    const check = validateSafeUrl(trimmed);
    if (!check.valid || !check.normalized) {
      setLoadError(check.reason || 'URL do modelo inválida.');
      onNotify?.(check.reason || 'URL do modelo inválida.', 'error');
      return;
    }
    const guessedName = trimmed.split('/').pop()?.split('?')[0] || 'Modelo GLB Remoto';
    loadGlbFromSource(check.normalized, guessedName, 'glb_url');
  };

  // Apply texture to active model materials
  const applyTextureToCurrentModel = useCallback(
    (tex: THREE.Texture, channel: TextureChannel, label: string) => {
      const model = currentModelGroupRef.current;
      const renderer = rendererRef.current;
      if (!model || !renderer) return;

      tex.colorSpace = channel === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(textureRepeat, textureRepeat);
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.needsUpdate = true;
      activeCustomTexturesRef.current.push(tex);

      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : mesh.material
          ? [mesh.material]
          : [];
        mats.forEach((mat) => {
          const std = mat as THREE.MeshStandardMaterial;
          if (!('isMeshStandardMaterial' in std) && !('isMeshPhysicalMaterial' in std)) return;
          if (channel === 'map') std.map = tex;
          if (channel === 'normalMap') std.normalMap = tex;
          if (channel === 'roughnessMap') std.roughnessMap = tex;
          std.needsUpdate = true;
        });
      });

      setMaterialOverrideActive(true);
      setActiveTextureLabel(label);
      requestRenderRef.current();
    },
    [textureRepeat]
  );

  const loadTextureFromUrl = useCallback(
    (rawUrl: string, label: string) => {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(
        rawUrl,
        (tex) => {
          applyTextureToCurrentModel(tex, textureChannel, label);
          onNotifyRef.current?.(`Textura "${label}" aplicada ao canal ${textureChannel}.`, 'success');
        },
        undefined,
        () => {
          onNotifyRef.current?.(
            'Não foi possível carregar a textura (verifique formato PNG/JPG ou permissões CORS).',
            'error'
          );
        }
      );
    },
    [applyTextureToCurrentModel, textureChannel]
  );

  useEffect(() => {
    if (!initialTextureUrl) return;
    const isLocal = initialTextureUrl.startsWith('data:') || initialTextureUrl.startsWith('blob:');
    if (!isLocal && !validateSafeUrl(initialTextureUrl).valid) return;
    loadTextureFromUrl(initialTextureUrl, 'Textura Inicial');
  }, [initialTextureUrl, loadTextureFromUrl]);

  const handleImportTextureFile = (file: File) => {
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify?.(check.error || 'Imagem de textura inválida.', 'error');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    activeObjectUrlsRef.current.push(objUrl);
    loadTextureFromUrl(objUrl, file.name);
  };

  const handleApplyTextureUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textureUrlInput.trim();
    if (!trimmed) return;
    const check = validateSafeUrl(trimmed);
    if (!check.valid || !check.normalized) {
      onNotify?.(check.reason || 'URL da textura inválida.', 'error');
      return;
    }
    loadTextureFromUrl(check.normalized, trimmed.split('/').pop() || 'Textura URL');
  };

  const handleApplyProceduralPreset = (
    kind: 'brushed_steel' | 'mining_amber' | 'carbon_weave',
    label: string
  ) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const tex = createProceduralFinishTexture(kind, renderer.capabilities.getMaxAnisotropy());
    applyTextureToCurrentModel(tex, 'map', label);
    onNotify?.(`Acabamento PBR "${label}" aplicado ao modelo.`, 'success');
  };

  const handleRestoreOriginalMaterials = () => {
    originalMaterialsRef.current.forEach((snap, mat) => {
      const std = mat as THREE.MeshStandardMaterial;
      std.map = snap.map;
      std.normalMap = snap.normalMap;
      std.roughnessMap = snap.roughnessMap;
      std.roughness = snap.roughness;
      std.metalness = snap.metalness;
      if (std.color) std.color.setHex(snap.colorHex);
      std.needsUpdate = true;
    });
    setMaterialOverrideActive(false);
    setActiveTextureLabel(null);
    requestRenderRef.current();
    onNotify?.('Materiais originais do arquivo restaurados.', 'info');
  };

  // Sync roughness, metalness & UV repeat dynamically
  useEffect(() => {
    const model = currentModelGroupRef.current;
    if (!model || !materialOverrideActive) return;
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
        ? [mesh.material]
        : [];
      mats.forEach((mat) => {
        const std = mat as THREE.MeshStandardMaterial;
        if (typeof std.roughness === 'number') std.roughness = materialRoughness;
        if (typeof std.metalness === 'number') std.metalness = materialMetalness;
        if (std.map) {
          std.map.repeat.set(textureRepeat, textureRepeat);
          std.map.needsUpdate = true;
        }
        if (std.normalMap) {
          std.normalMap.repeat.set(textureRepeat, textureRepeat);
          std.normalMap.needsUpdate = true;
        }
        if (std.roughnessMap) {
          std.roughnessMap.repeat.set(textureRepeat, textureRepeat);
          std.roughnessMap.needsUpdate = true;
        }
        std.needsUpdate = true;
      });
    });
    requestRenderRef.current();
  }, [materialOverrideActive, materialRoughness, materialMetalness, textureRepeat]);

  // Sync studio lighting, exposure, grid & autoRotate
  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const controls = controlsRef.current;
    const grid = gridHelperRef.current;
    const shadow = shadowPlaneRef.current;
    const key = keyLightRef.current;
    const hemi = hemiLightRef.current;
    const rim = rimLightRef.current;
    if (!scene || !renderer || !controls) return;

    renderer.toneMappingExposure = exposure;
    controls.autoRotate = isSoftwareGlRef.current ? false : autoRotate;
    controls.autoRotateSpeed = 1.6;

    const isArActive = arMode !== 'off';
    if (grid) grid.visible = showGrid && !isArActive;
    if (shadow) shadow.visible = !isArActive;

    if (isArActive) {
      scene.background = null;
      scene.fog = null;
      renderer.setClearColor(0x000000, 0);
    } else {
      const bgHex =
        lightingPreset === 'open_pit'
          ? 0x1a2636
          : lightingPreset === 'inspection'
          ? 0x18202c
          : 0x0f1726;
      scene.background = new THREE.Color(bgHex);
      if (studioFogRef.current) {
        studioFogRef.current.color.setHex(bgHex);
        scene.fog = studioFogRef.current;
      }
      renderer.setClearColor(bgHex, 1);
    }

    if (key && hemi && rim) {
      if (lightingPreset === 'open_pit') {
        key.color.setHex(0xffe4b5);
        key.intensity = 2.6;
        hemi.intensity = 1.0;
        rim.intensity = 0.7;
      } else if (lightingPreset === 'inspection') {
        key.color.setHex(0xffffff);
        key.intensity = 2.2;
        hemi.intensity = 1.15;
        rim.intensity = 1.3;
      } else {
        key.color.setHex(0xfff1dc);
        key.intensity = 2.1;
        hemi.intensity = 0.85;
        rim.intensity = 0.95;
      }
    }

    requestRenderRef.current();
  }, [lightingPreset, exposure, showGrid, autoRotate, arMode]);

  // Sync dynamic Mobile/Desktop WebGL Quality Preset (DPR, shadows, damping)
  useEffect(() => {
    const renderer = rendererRef.current;
    const controls = controlsRef.current;
    const key = keyLightRef.current;
    if (!renderer) return;
    const q = resolveQualityConfig(
      qualityPreset,
      isSoftwareGlRef.current,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      isMobile3D
    );
    renderer.setPixelRatio(q.pixelRatioCap);
    renderer.shadowMap.enabled = q.shadows;
    if (key) key.castShadow = q.shadows;
    if (controls) {
      controls.enableDamping = q.preset !== 'low' && !isSoftwareGlRef.current;
    }
    requestRenderRef.current();
  }, [qualityPreset, isMobile3D]);

  // Sync AR anchor transform & ground reticle
  useEffect(() => {
    const anchor = arAnchorGroupRef.current;
    const reticle = reticleRef.current;
    if (anchor) {
      anchor.scale.setScalar(arScale);
      anchor.rotation.y = THREE.MathUtils.degToRad(arRotationDeg);
    }
    if (reticle) {
      reticle.visible = arMode !== 'off' && arShowReticle;
    }
    requestRenderRef.current();
  }, [arScale, arRotationDeg, arMode, arShowReticle]);

  // Toggle GLTF Animation Playback
  useEffect(() => {
    if (animPlaying && mixerRef.current) {
      requestRenderRef.current();
    }
  }, [animPlaying]);

  // Individual Part Visibility (Isolate / Hide / Selection Bounding Highlight)
  useEffect(() => {
    const modelRoot = currentModelGroupRef.current;
    const scene = sceneRef.current;
    const nodeMap = partNodesMapRef.current;
    if (!modelRoot || !scene) return;

    const hiddenSet = new Set(hiddenPartIds);

    if (isolatedPartId && nodeMap.has(isolatedPartId)) {
      const targetNode = nodeMap.get(isolatedPartId)!;
      const keepVisible = new Set<THREE.Object3D>();

      // Include ancestors up to modelRoot so parent groups do not mask isolated node
      let anc: THREE.Object3D | null = targetNode;
      while (anc && anc !== modelRoot) {
        keepVisible.add(anc);
        anc = anc.parent;
      }
      // Include descendants of isolated node unless explicitly hidden
      targetNode.traverse((desc) => {
        if (desc === targetNode || !hiddenSet.has(desc.uuid)) {
          keepVisible.add(desc);
        }
      });

      nodeMap.forEach((obj) => {
        obj.visible = keepVisible.has(obj);
      });
    } else {
      nodeMap.forEach((obj, id) => {
        obj.visible = !hiddenSet.has(id);
      });
    }

    // Update non-destructive Box3Helper outline on selected part
    if (selectionBoxHelperRef.current) {
      scene.remove(selectionBoxHelperRef.current);
      selectionBoxHelperRef.current.dispose();
      selectionBoxHelperRef.current = null;
    }

    if (selectedPartId && nodeMap.has(selectedPartId)) {
      const selNode = nodeMap.get(selectedPartId)!;
      if (selNode.visible) {
        selNode.updateMatrixWorld(true);
        _box3.setFromObject(selNode);
        if (!_box3.isEmpty()) {
          const helper = new THREE.Box3Helper(_box3.clone(), 0xf28c28);
          scene.add(helper);
          selectionBoxHelperRef.current = helper;
        }
      }
    }

    requestRenderRef.current();
  }, [modelParts, isolatedPartId, hiddenPartIds, selectedPartId]);

  // Project 3D anchored technical notes into 2D viewport pixel coordinates (zero GC, compositor-only transform)
  const updateFloatingNotePositions = useCallback(() => {
    const mountEl = canvasMountRef.current;
    const camera = cameraRef.current;
    const modelRoot = currentModelGroupRef.current;
    if (!mountEl || !camera || !modelRoot) return;
    const width = mountEl.clientWidth;
    const height = mountEl.clientHeight;
    if (width <= 0 || height <= 0) return;

    camera.updateMatrixWorld();

    const items: Array<{
      id: string;
      partId: string;
      localAnchor: [number, number, number];
      localFloatOffset: [number, number, number];
      visible: boolean;
    }> = [];

    if (showFloatingNotesRef.current) {
      notesRef.current.forEach((n) => items.push(n));
    }
    const draft = noteDraftRef.current;
    if (draft && !draft.editingNoteId) {
      items.push({
        id: '__draft__',
        partId: draft.partId,
        localAnchor: draft.localAnchor,
        localFloatOffset: draft.localFloatOffset,
        visible: true,
      });
    }

    items.forEach((item) => {
      const cardEl = noteCardElsRef.current.get(item.id);
      const lineEl = noteLineElsRef.current.get(item.id);
      const dotEl = noteDotElsRef.current.get(item.id);
      const hideAll = () => {
        if (cardEl) cardEl.style.display = 'none';
        if (lineEl) lineEl.style.display = 'none';
        if (dotEl) dotEl.style.display = 'none';
      };

      if (!item.visible) {
        hideAll();
        return;
      }

      const node = partNodesMapRef.current.get(item.partId);
      if (!node) {
        hideAll();
        return;
      }

      let cur: THREE.Object3D | null = node;
      let chainVisible = true;
      while (cur && cur !== modelRoot) {
        if (!cur.visible) {
          chainVisible = false;
          break;
        }
        cur = cur.parent;
      }
      if (!chainVisible) {
        hideAll();
        return;
      }

      node.updateMatrixWorld(true);
      _noteAnchorWorld.set(item.localAnchor[0], item.localAnchor[1], item.localAnchor[2]);
      node.localToWorld(_noteAnchorWorld);

      _noteFloatWorld.set(
        item.localAnchor[0] + item.localFloatOffset[0],
        item.localAnchor[1] + item.localFloatOffset[1],
        item.localAnchor[2] + item.localFloatOffset[2]
      );
      node.localToWorld(_noteFloatWorld);

      _noteProjAnchor.copy(_noteAnchorWorld).project(camera);
      _noteProjFloat.copy(_noteFloatWorld).project(camera);

      if (
        _noteProjAnchor.z < -1 ||
        _noteProjAnchor.z > 1 ||
        _noteProjFloat.z < -1 ||
        _noteProjFloat.z > 1
      ) {
        hideAll();
        return;
      }

      const ax = (_noteProjAnchor.x + 1) * 0.5 * width;
      const ay = (-_noteProjAnchor.y + 1) * 0.5 * height;
      const fx = (_noteProjFloat.x + 1) * 0.5 * width;
      const fy = (-_noteProjFloat.y + 1) * 0.5 * height;

      if (
        !Number.isFinite(ax) ||
        !Number.isFinite(ay) ||
        !Number.isFinite(fx) ||
        !Number.isFinite(fy)
      ) {
        hideAll();
        return;
      }

      if (cardEl) {
        cardEl.style.display = 'block';
        cardEl.style.transform = `translate3d(${fx.toFixed(1)}px, ${fy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      }
      if (lineEl) {
        lineEl.style.display = 'block';
        lineEl.setAttribute('x1', ax.toFixed(1));
        lineEl.setAttribute('y1', ay.toFixed(1));
        lineEl.setAttribute('x2', fx.toFixed(1));
        lineEl.setAttribute('y2', fy.toFixed(1));
      }
      if (dotEl) {
        dotEl.style.display = 'block';
        dotEl.setAttribute('cx', ax.toFixed(1));
        dotEl.setAttribute('cy', ay.toFixed(1));
      }
    });
  }, []);

  updateFloatingNotePositionsRef.current = updateFloatingNotePositions;

  // Keep floating note overlays synchronized when notes, visibility, or AR transforms change
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      updateFloatingNotePositions();
    });
    return () => cancelAnimationFrame(id);
  }, [
    notes,
    showFloatingNotes,
    noteDraft,
    isolatedPartId,
    hiddenPartIds,
    expandedNoteId,
    arScale,
    arRotationDeg,
    isFullscreen,
    updateFloatingNotePositions,
  ]);

  // Notify parent listeners when notes change
  useEffect(() => {
    onNotesChangeRef.current?.(notes);
  }, [notes]);

  const commitNotes = useCallback(
    (updater: (prev: Scene3DNote[]) => Scene3DNote[]) => {
      setNotes((prev) => {
        const next = updater(prev);
        if (modelInfo.name) {
          saveStoredSceneNotes(modelInfo.name, next);
        }
        return next;
      });
    },
    [modelInfo.name]
  );

  const computeLocalNoteCoords = useCallback(
    (
      node: THREE.Object3D,
      worldPoint: THREE.Vector3,
      worldNormal: THREE.Vector3
    ): {
      localAnchor: [number, number, number];
      localFloatOffset: [number, number, number];
    } => {
      node.updateMatrixWorld(true);
      _noteFloatDir.copy(worldNormal);
      _noteFloatDir.y += 0.55;
      if (_noteFloatDir.lengthSq() < 1e-4) {
        _noteFloatDir.set(0, 1, 0);
      } else {
        _noteFloatDir.normalize();
      }
      _noteFloatWorld.copy(worldPoint).addScaledVector(_noteFloatDir, 0.28);

      const localAnchorVec = node.worldToLocal(worldPoint.clone());
      const localFloatVec = node.worldToLocal(_noteFloatWorld.clone());
      return {
        localAnchor: [localAnchorVec.x, localAnchorVec.y, localAnchorVec.z],
        localFloatOffset: [
          localFloatVec.x - localAnchorVec.x,
          localFloatVec.y - localAnchorVec.y,
          localFloatVec.z - localAnchorVec.z,
        ],
      };
    },
    []
  );

  const openNoteComposerAtHit = useCallback(
    (partId: string, worldPoint: THREE.Vector3, worldNormal: THREE.Vector3) => {
      const node = partNodesMapRef.current.get(partId);
      if (!node) return;
      const part = modelParts.find((p) => p.id === partId) || null;
      const { localAnchor, localFloatOffset } = computeLocalNoteCoords(
        node,
        worldPoint,
        worldNormal
      );
      setSelectedPartId(partId);
      onPartSelectRef.current?.(part);
      setNoteDraft({
        editingNoteId: null,
        partId,
        partName: part?.name || node.name || 'Peça 3D',
        localAnchor,
        localFloatOffset,
        title: '',
        text: '',
        category: 'spec',
      });
    },
    [modelParts, computeLocalNoteCoords]
  );

  const openNoteComposerForPart = useCallback(
    (partId: string) => {
      const node = partNodesMapRef.current.get(partId);
      if (!node) return;
      node.updateMatrixWorld(true);
      _box3.setFromObject(node);
      if (_box3.isEmpty()) return;
      _box3.getCenter(_vec3Center);
      const topPoint = new THREE.Vector3(_vec3Center.x, _box3.max.y, _vec3Center.z);
      openNoteComposerAtHit(partId, topPoint, new THREE.Vector3(0, 1, 0));
    },
    [openNoteComposerAtHit]
  );

  const openEditNoteComposer = useCallback((note: Scene3DNote) => {
    setSelectedPartId(note.partId);
    setNoteDraft({
      editingNoteId: note.id,
      partId: note.partId,
      partName: note.partName,
      localAnchor: note.localAnchor,
      localFloatOffset: note.localFloatOffset,
      title: note.title,
      text: note.text,
      category: note.category,
    });
  }, []);

  const handleSaveNoteDraft = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!noteDraft) return;
    const rawText = noteDraft.text.trim();
    const rawTitle = noteDraft.title.trim();
    if (!rawTitle && !rawText) {
      onNotifyRef.current?.('Informe um título ou descrição para a nota técnica.', 'error');
      return;
    }
    const finalTitle =
      rawTitle || rawText.split(/\s+/).slice(0, 5).join(' ') + (rawText.length > 40 ? '...' : '');

    if (noteDraft.editingNoteId) {
      commitNotes((prev) =>
        prev.map((n) =>
          n.id === noteDraft.editingNoteId
            ? {
                ...n,
                title: finalTitle,
                text: rawText,
                category: noteDraft.category,
              }
            : n
        )
      );
      setExpandedNoteId(noteDraft.editingNoteId);
      setNoteDraft(null);
      onNotifyRef.current?.(`Nota "${finalTitle}" atualizada.`, 'success');
      return;
    }

    const created: Scene3DNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      partId: noteDraft.partId,
      partName: noteDraft.partName,
      title: finalTitle,
      text: rawText,
      category: noteDraft.category,
      localAnchor: noteDraft.localAnchor,
      localFloatOffset: noteDraft.localFloatOffset,
      visible: true,
      createdAt: new Date().toISOString(),
    };
    commitNotes((prev) => [...prev, created]);
    setShowFloatingNotes(true);
    setExpandedNoteId(created.id);
    setNoteDraft(null);
    onNotifyRef.current?.(`Nota técnica fixada em "${created.partName}".`, 'success');
  };

  const focusNoteById = useCallback((note: Scene3DNote) => {
    const node = partNodesMapRef.current.get(note.partId);
    if (!node) return;
    setSelectedPartId(note.partId);
    setExpandedNoteId(note.id);
    node.updateMatrixWorld(true);
    _noteAnchorWorld.set(note.localAnchor[0], note.localAnchor[1], note.localAnchor[2]);
    node.localToWorld(_noteAnchorWorld);
    _box3.setFromObject(node);
    _box3.getSize(_vec3Size);
    const radius = Math.max(_vec3Size.x, _vec3Size.y, _vec3Size.z, 0.45);
    _targetControlsPos.copy(_noteAnchorWorld);
    _targetCamPos.set(
      _noteAnchorWorld.x + radius * 1.35,
      _noteAnchorWorld.y + radius * 0.8,
      _noteAnchorWorld.z + radius * 1.45
    );
    smoothResetActiveRef.current = true;
    requestRenderRef.current();
  }, []);

  const toggleNoteVisibility = useCallback(
    (noteId: string) => {
      commitNotes((prev) =>
        prev.map((n) => (n.id === noteId ? { ...n, visible: !n.visible } : n))
      );
    },
    [commitNotes]
  );

  const deleteNoteById = useCallback(
    (noteId: string) => {
      commitNotes((prev) => prev.filter((n) => n.id !== noteId));
      setExpandedNoteId((prev) => (prev === noteId ? null : prev));
      setNoteDraft((prev) => (prev?.editingNoteId === noteId ? null : prev));
    },
    [commitNotes]
  );

  const focusPartById = useCallback((partId: string) => {
    const node = partNodesMapRef.current.get(partId);
    if (!node) return;
    node.updateMatrixWorld(true);
    _box3.setFromObject(node);
    if (_box3.isEmpty()) return;
    _box3.getCenter(_vec3Center);
    _box3.getSize(_vec3Size);
    const radius = Math.max(_vec3Size.x, _vec3Size.y, _vec3Size.z, 0.35);
    _targetControlsPos.copy(_vec3Center);
    _targetCamPos.set(
      _vec3Center.x + radius * 1.45,
      _vec3Center.y + radius * 0.85,
      _vec3Center.z + radius * 1.55
    );
    smoothResetActiveRef.current = true;
    requestRenderRef.current();
  }, []);

  const toggleIsolatePart = useCallback(
    (partId: string) => {
      const part = modelParts.find((p) => p.id === partId) || null;
      setSelectedPartId(partId);
      onPartSelectRef.current?.(part);
      setIsolatedPartId((prev) => {
        const next = prev === partId ? null : partId;
        if (next && part) {
          onNotifyRef.current?.(`Peça isolada: ${part.name}`, 'info');
        }
        return next;
      });
    },
    [modelParts]
  );

  const toggleHidePart = useCallback(
    (partId: string) => {
      const part = modelParts.find((p) => p.id === partId) || null;
      setSelectedPartId(partId);
      onPartSelectRef.current?.(part);
      setIsolatedPartId((prev) => (prev === partId ? null : prev));
      setHiddenPartIds((prev) =>
        prev.includes(partId) ? prev.filter((id) => id !== partId) : [...prev, partId]
      );
    },
    [modelParts]
  );

  const showAllParts = useCallback(() => {
    setIsolatedPartId(null);
    setHiddenPartIds([]);
    requestRenderRef.current();
    onNotifyRef.current?.('Todas as peças do modelo estão visíveis.', 'info');
  }, []);

  const handlePartInteraction = useCallback(
    (
      partId: string,
      mode: PartClickBehavior,
      worldPoint?: THREE.Vector3,
      worldNormal?: THREE.Vector3
    ) => {
      const part = modelParts.find((p) => p.id === partId) || null;
      setSelectedPartId(partId);
      onPartSelectRef.current?.(part);
      if (mode === 'annotate') {
        if (worldPoint && worldNormal) {
          openNoteComposerAtHit(partId, worldPoint, worldNormal);
        } else {
          openNoteComposerForPart(partId);
        }
        return;
      }
      if (mode === 'isolate') {
        setIsolatedPartId((prev) => (prev === partId ? null : partId));
      } else if (mode === 'hide') {
        setIsolatedPartId((prev) => (prev === partId ? null : prev));
        setHiddenPartIds((prev) =>
          prev.includes(partId) ? prev.filter((id) => id !== partId) : [...prev, partId]
        );
      }
    },
    [modelParts, openNoteComposerAtHit, openNoteComposerForPart]
  );

  const handlePartInteractionRef = useRef(handlePartInteraction);
  handlePartInteractionRef.current = handlePartInteraction;

  const filteredModelParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    if (!q) return modelParts;
    return modelParts.filter((p) => p.name.toLowerCase().includes(q));
  }, [modelParts, partSearch]);

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.text.toLowerCase().includes(q) ||
        n.partName.toLowerCase().includes(q)
    );
  }, [notes, noteSearch]);

  const activeIsolatedPart = useMemo(
    () => modelParts.find((p) => p.id === isolatedPartId) || null,
    [modelParts, isolatedPartId]
  );

  // Stop any active AR mode cleanly
  const stopArModes = useCallback(async () => {
    if (xrSessionRef.current) {
      try {
        await xrSessionRef.current.end();
      } catch {
        // ignore if already ended
      }
      xrSessionRef.current = null;
    }
    if (xrHitTestSourceRef.current) {
      xrHitTestSourceRef.current.cancel?.();
      xrHitTestSourceRef.current = null;
    }
    if (rendererRef.current) {
      rendererRef.current.setAnimationLoop(null);
    }
    if (arStreamRef.current) {
      arStreamRef.current.getTracks().forEach((t) => t.stop());
      arStreamRef.current = null;
    }
    if (arVideoRef.current) {
      arVideoRef.current.srcObject = null;
    }
    if (arAnchorGroupRef.current) {
      arAnchorGroupRef.current.position.set(0, 0, 0);
    }
    setArMode('off');
    setArStatusMessage(null);
    requestRenderRef.current();
  }, []);

  // Start Camera Overlay AR Preview (works on mobile & desktop without WebXR requirement)
  const toggleCameraOverlayAr = async () => {
    if (arMode === 'camera_overlay') {
      await stopArModes();
      return;
    }
    await stopArModes();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg =
        'Câmera não disponível neste navegador ou conexão sem HTTPS. O ambiente 3D padrão permanece ativo.';
      setArStatusMessage(msg);
      onNotify?.(msg, 'error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      arStreamRef.current = stream;
      setArMode('camera_overlay');
      setArStatusMessage(
        'Prévia RA ativa com câmera traseira e retículo de ancoragem no piso.'
      );
      requestAnimationFrame(() => {
        if (arVideoRef.current) {
          arVideoRef.current.srcObject = stream;
          arVideoRef.current.play().catch(() => undefined);
        }
      });
      onNotify?.('Ambiente RA por câmera ativado!', 'success');
    } catch (err) {
      await stopArModes();
      const raw = err instanceof Error ? err.message : '';
      const msg =
        raw.toLowerCase().includes('permission') || raw.toLowerCase().includes('denied')
          ? 'Permissão de câmera negada. Autorize a câmera nas configurações para ativar a prévia RA.'
          : 'Não foi possível acessar a câmera neste dispositivo.';
      setArStatusMessage(msg);
      onNotify?.(msg, 'error');
    }
  };

  // Start native WebXR immersive-ar session with hit-test preparation
  const startWebXrSession = async () => {
    if (arMode === 'webxr') {
      await stopArModes();
      return;
    }
    const xr = (navigator as unknown as { xr?: XRSystem }).xr;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!xr || !renderer || !scene || !camera) {
      onNotify?.('WebXR não suportado neste navegador. Use a Prévia RA com Câmera.', 'info');
      return;
    }

    const supported = await xr.isSessionSupported('immersive-ar').catch(() => false);
    if (!supported) {
      setArStatusMessage(
        'WebXR nativo (immersive-ar) não está disponível neste dispositivo. Utilize a Prévia RA com Câmera.'
      );
      onNotify?.('WebXR nativo indisponível; use Prévia RA com Câmera.', 'info');
      return;
    }

    await stopArModes();

    try {
      const sessionInit: XRSessionInit = {
        requiredFeatures: ['local-floor'],
        optionalFeatures: ['hit-test', 'dom-overlay'],
      };
      if (containerRef.current) {
        (sessionInit as unknown as { domOverlay?: { root: HTMLElement } }).domOverlay = {
          root: containerRef.current,
        };
      }
      const session = await xr.requestSession('immersive-ar', sessionInit);
      xrSessionRef.current = session;
      renderer.xr.setReferenceSpaceType('local-floor');
      await renderer.xr.setSession(session);
      setArMode('webxr');
      setArStatusMessage('Sessão WebXR (immersive-ar) ativa · Aponte para uma superfície.');

      const refSpace = await session.requestReferenceSpace('local-floor');
      const viewerSpace = await session.requestReferenceSpace('viewer').catch(() => null);
      if (viewerSpace && typeof session.requestHitTestSource === 'function') {
        const hitPromise = session.requestHitTestSource({ space: viewerSpace });
        xrHitTestSourceRef.current = hitPromise ? await hitPromise.catch(() => null) : null;
      }

      session.addEventListener('end', () => {
        xrSessionRef.current = null;
        xrHitTestSourceRef.current = null;
        renderer.setAnimationLoop(null);
        setArMode('off');
        setArStatusMessage(null);
        requestRenderRef.current();
      });

      const xrClock = new THREE.Clock();
      renderer.setAnimationLoop((_time: number, frame?: XRFrame) => {
        if (mixerRef.current && animPlayingRef.current) {
          mixerRef.current.update(Math.min(xrClock.getDelta(), 0.08));
        }
        if (frame && xrHitTestSourceRef.current && arAnchorGroupRef.current) {
          const hits = frame.getHitTestResults(xrHitTestSourceRef.current);
          if (hits.length > 0) {
            const pose = hits[0].getPose(refSpace);
            if (pose) {
              _xrHitMatrix.fromArray(pose.transform.matrix);
              arAnchorGroupRef.current.position.setFromMatrixPosition(_xrHitMatrix);
            }
          }
        }
        renderer.render(scene, camera);
        updateFloatingNotePositionsRef.current();
      });
    } catch (err) {
      await stopArModes();
      const msg =
        err instanceof Error ? err.message : 'Falha ao iniciar sessão WebXR immersive-ar.';
      setArStatusMessage(msg);
      onNotify?.(msg, 'error');
    }
  };

  const handleResetView = () => {
    _targetCamPos.copy(DEFAULT_CAMERA_POS);
    _targetControlsPos.copy(DEFAULT_CONTROLS_TARGET);
    smoothResetActiveRef.current = true;
    setArScale(1.0);
    setArRotationDeg(0);
    requestRenderRef.current();
  };

  const applyCameraPreset = (preset: CameraPresetId) => {
    const targetVec = controlsRef.current?.target || DEFAULT_CONTROLS_TARGET;
    const pose = computeCameraPresetPose(preset, [targetVec.x, targetVec.y, targetVec.z], 5.2);
    _targetControlsPos.set(pose.target[0], pose.target[1], pose.target[2]);
    _targetCamPos.set(pose.position[0], pose.position[1], pose.position[2]);
    smoothResetActiveRef.current = true;
    requestRenderRef.current();
  };

  const orbitByDelta = (azimuthDelta: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    smoothResetActiveRef.current = false;
    const offset = camera.position.clone().sub(controls.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta += azimuthDelta;
    offset.setFromSpherical(sph);
    camera.position.copy(controls.target).add(offset);
    camera.lookAt(controls.target);
    controls.update();
    requestRenderRef.current();
  };

  const zoomByDelta = (scaleFactor: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    smoothResetActiveRef.current = false;
    const offset = camera.position.clone().sub(controls.target);
    const nextDist = THREE.MathUtils.clamp(
      offset.length() * scaleFactor,
      controls.minDistance,
      controls.maxDistance
    );
    offset.setLength(nextDist);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    requestRenderRef.current();
  };

  const toggleFullscreenSafe = () => {
    setIsFullscreen((prev) => {
      const next = !prev;
      const el = containerRef.current;
      if (next && el && el.requestFullscreen && !document.fullscreenElement) {
        el.requestFullscreen().catch(() => undefined);
      } else if (!next && document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      }
      return next;
    });
  };

  const handleRestoreStarterModel = () => {
    const starter = createProceduralStarterAssembly();
    mountModelIntoAnchor(starter, 'Conjunto Hidráulico Padrão', 'procedural');
    onNotify?.('Modelo padrão restaurado na cena.', 'info');
  };

  const viewportContainerClass = useMemo(() => {
    if (isFullscreen) {
      return `fixed inset-0 z-50 w-screen h-[100dvh] bg-[#0F1726] select-none overflow-hidden flex ${
        isMobile3D && isLandscape ? 'flex-row' : 'flex-col'
      }`;
    }
    if (isMobile3D) {
      return isLandscape
        ? `relative w-full h-[80dvh] min-h-[360px] rounded-2xl overflow-hidden bg-[#0F1726] border border-[#243247] select-none flex flex-row ${className}`
        : `relative w-full h-[82dvh] min-h-[460px] rounded-2xl overflow-hidden bg-[#0F1726] border border-[#243247] select-none flex flex-col ${className}`;
    }
    return `relative w-full h-[520px] sm:h-[600px] rounded-2xl overflow-hidden bg-[#0F1726] border border-[#243247] select-none ${className}`;
  }, [isFullscreen, isMobile3D, isLandscape, className]);

  const mobilePartsList: Mobile3DPartItem[] = useMemo(
    () =>
      modelParts.map((part) => ({
        id: part.id,
        name: part.name,
        subtitle: `${part.nodeType} · ${part.triangleCount.toLocaleString('pt-BR')} tri`,
        isHidden: hiddenPartIds.includes(part.id),
        isIsolated: isolatedPartId === part.id,
      })),
    [modelParts, hiddenPartIds, isolatedPartId]
  );

  const selectedNodePart = useMemo(
    () => modelParts.find((p) => p.id === selectedPartId) || null,
    [modelParts, selectedPartId]
  );

  const selectedNotesForPart = useMemo(
    () => (selectedPartId ? notes.filter((n) => n.partId === selectedPartId) : []),
    [notes, selectedPartId]
  );

  return (
    <div
      ref={containerRef}
      className={viewportContainerClass}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
          handleImportGlbFile(file);
        } else if (file.type.startsWith('image/')) {
          handleImportTextureFile(file);
        } else {
          onNotify?.('Solte um arquivo .GLB/.GLTF ou imagem de textura (.PNG/.JPG).', 'error');
        }
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={modelFileInputRef}
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleImportGlbFile(f);
        }}
      />
      <input
        ref={textureFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleImportTextureFile(f);
        }}
      />

      {/* Camera Background Feed when AR Preview Mode is Active */}
      {arMode === 'camera_overlay' && (
        <video
          ref={arVideoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover z-0 pointer-events-none"
        />
      )}

      {/* Isolated Three.js WebGL Mount Container */}
      <div
        ref={canvasMountRef}
        style={{ touchAction: 'none', overscrollBehavior: 'contain' }}
        className="relative z-[1] flex-1 min-w-0 min-h-0 w-full h-full cursor-grab active:cursor-grabbing touch-none overscroll-contain"
      />

      {/* SVG Leader Stems & Surface Anchor Dots for Floating 3D Notes */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] w-full h-full overflow-visible"
      >
        {showFloatingNotes &&
          notes.map((note) => {
            const meta = NOTE_CATEGORY_META[note.category];
            return (
              <g key={note.id}>
                <line
                  ref={(el) => {
                    if (el) noteLineElsRef.current.set(note.id, el);
                    else noteLineElsRef.current.delete(note.id);
                  }}
                  stroke={meta.lineColor}
                  strokeWidth={expandedNoteId === note.id ? 2 : 1.5}
                  strokeDasharray="3 2"
                  style={{ display: 'none' }}
                />
                <circle
                  ref={(el) => {
                    if (el) noteDotElsRef.current.set(note.id, el);
                    else noteDotElsRef.current.delete(note.id);
                  }}
                  r={expandedNoteId === note.id ? 5 : 4}
                  fill={meta.dotColor}
                  stroke="#0F1726"
                  strokeWidth={1.5}
                  style={{ display: 'none' }}
                />
              </g>
            );
          })}

        {noteDraft && !noteDraft.editingNoteId && (
          <g>
            <line
              ref={(el) => {
                if (el) noteLineElsRef.current.set('__draft__', el);
                else noteLineElsRef.current.delete('__draft__');
              }}
              stroke="rgba(242, 140, 40, 0.95)"
              strokeWidth={2}
              strokeDasharray="4 2"
              style={{ display: 'none' }}
            />
            <circle
              ref={(el) => {
                if (el) noteDotElsRef.current.set('__draft__', el);
                else noteDotElsRef.current.delete('__draft__');
              }}
              r={5.5}
              fill="#F28C28"
              stroke="#FFFFFF"
              strokeWidth={1.5}
              style={{ display: 'none' }}
            />
          </g>
        )}
      </svg>

      {/* Semantic HTML Floating Technical Notes & Text Markers */}
      <div className="pointer-events-none absolute inset-0 z-[6] overflow-hidden">
        {showFloatingNotes &&
          notes.map((note) => {
            const meta = NOTE_CATEGORY_META[note.category];
            const isExpanded = expandedNoteId === note.id;
            return (
              <div
                key={note.id}
                ref={(el) => {
                  if (el) noteCardElsRef.current.set(note.id, el);
                  else noteCardElsRef.current.delete(note.id);
                }}
                style={{ display: 'none', left: 0, top: 0 }}
                className="pointer-events-auto absolute will-change-transform"
              >
                <div
                  className={`rounded-xl bg-[#101B2D]/95 border ${meta.borderClass} px-2.5 py-1.5 text-white shadow-lg max-w-[230px]`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedNoteId((prev) => (prev === note.id ? null : note.id));
                      setSelectedPartId(note.partId);
                    }}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${meta.badgeClass}`}
                      >
                        {renderNoteCategoryIcon(note.category, 'w-3 h-3')}
                        {meta.shortLabel}
                      </span>
                      <span className="text-[#9FB0C7] truncate max-w-[110px]" title={note.partName}>
                        {note.partName}
                      </span>
                    </div>
                    <div className="text-xs font-bold leading-snug mt-0.5 truncate" title={note.title}>
                      {note.title}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="mt-1.5 pt-1.5 border-t border-[#243247] space-y-1.5">
                      {note.text && (
                        <p className="text-[11px] text-[#E9EDF2] leading-relaxed whitespace-pre-wrap break-words">
                          {note.text}
                        </p>
                      )}
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => focusNoteById(note)}
                          title="Focar na nota"
                          className="min-h-[26px] px-2 py-0.5 rounded bg-[#1B2738] hover:bg-[#243247] text-[10px] font-semibold text-[#E9EDF2] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Crosshair className="w-3 h-3 text-[#F28C28]" />
                          Focar
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditNoteComposer(note)}
                          title="Editar nota"
                          className="min-h-[26px] px-2 py-0.5 rounded bg-[#1B2738] hover:bg-[#243247] text-[10px] font-semibold text-[#E9EDF2] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3 text-sky-300" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleNoteVisibility(note.id)}
                          title="Ocultar marcador"
                          className="min-h-[26px] px-1.5 py-0.5 rounded bg-[#1B2738] hover:bg-[#243247] text-[#C5D1E0] cursor-pointer"
                        >
                          <EyeOff className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteNoteById(note.id)}
                          title="Excluir nota"
                          className="min-h-[26px] px-1.5 py-0.5 rounded bg-[#1B2738] hover:bg-red-950/80 text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

        {noteDraft && !noteDraft.editingNoteId && (
          <div
            ref={(el) => {
              if (el) noteCardElsRef.current.set('__draft__', el);
              else noteCardElsRef.current.delete('__draft__');
            }}
            style={{ display: 'none', left: 0, top: 0 }}
            className="pointer-events-none absolute will-change-transform"
          >
            <div className="rounded-lg bg-[#101B2D]/95 border border-[#F28C28] px-2.5 py-1 text-[11px] font-semibold text-[#F28C28] shadow-md whitespace-nowrap">
              Marcando: {noteDraft.partName}
            </div>
          </div>
        )}
      </div>

      {/* Top Overlay Header (Desktop only — Mobile uses Mobile3DHud) */}
      {!isMobile3D && (
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto rounded-xl bg-[#101B2D]/90 border border-[#243247] px-3.5 py-2 text-white max-w-md">
          <div className="flex items-center gap-2">
            <span className="font-display text-xs sm:text-sm font-bold truncate max-w-[230px] sm:max-w-[300px]">
              {modelInfo.name}
            </span>
            {arMode !== 'off' && (
              <span className="text-[11px] font-semibold text-[#F28C28] whitespace-nowrap">
                · {arMode === 'webxr' ? 'WebXR RA' : 'Prévia RA'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9FB0C7] font-mono tabular-nums mt-0.5">
            <span>{modelInfo.meshCount} malhas</span>
            <span aria-hidden="true">·</span>
            <span>{modelParts.length} nós</span>
            <span aria-hidden="true">·</span>
            <span>{notes.length} notas</span>
            <span aria-hidden="true">·</span>
            <span>{modelInfo.triangleCount.toLocaleString('pt-BR')} triângulos</span>
            {activeTextureLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#F28C28] font-sans truncate max-w-[140px]">
                  {activeTextureLabel}
                </span>
              </>
            )}
          </div>
          {clickBehavior === 'annotate' && !noteDraft && (
            <div className="mt-1.5 pt-1.5 border-t border-[#243247] flex items-center justify-between gap-2 text-[11px] text-[#F28C28]">
              <span className="font-medium">
                Clique em qualquer peça do modelo 3D para fixar uma nota técnica
              </span>
              <button
                type="button"
                onClick={() => setClickBehavior('isolate')}
                className="px-2 py-0.5 rounded bg-[#1B2738] hover:bg-[#243247] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sair
              </button>
            </div>
          )}
          {(activeIsolatedPart || hiddenPartIds.length > 0) && (
            <div className="mt-1.5 pt-1.5 border-t border-[#243247] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[#F28C28] font-medium truncate max-w-[230px]">
                {activeIsolatedPart
                  ? `Isolada: ${activeIsolatedPart.name}`
                  : `${hiddenPartIds.length} peça(s) oculta(s)`}
              </span>
              <button
                type="button"
                onClick={showAllParts}
                className="px-2 py-0.5 rounded bg-[#1B2738] hover:bg-[#243247] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Mostrar Todas
              </button>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => modelFileInputRef.current?.click()}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F28C28] hover:bg-[#d97719] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Importar .GLB
          </button>

          <button
            type="button"
            onClick={() => {
              setDockTab('parts');
              setDockCollapsed(false);
            }}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#101B2D]/90 hover:bg-[#1B2738] text-white border border-[#243247] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ListTree className="w-3.5 h-3.5 text-[#F28C28]" />
            Peças ({modelParts.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setClickBehavior((prev) => (prev === 'annotate' ? 'isolate' : 'annotate'));
              setShowFloatingNotes(true);
            }}
            title="Clique em uma peça do 3D para adicionar nota técnica flutuante"
            className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              clickBehavior === 'annotate'
                ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28] font-bold'
                : 'bg-[#101B2D]/90 hover:bg-[#1B2738] text-white border-[#243247]'
            }`}
          >
            <MapPin
              className={`w-3.5 h-3.5 ${
                clickBehavior === 'annotate' ? 'text-[#101B2D]' : 'text-[#F28C28]'
              }`}
            />
            {clickBehavior === 'annotate' ? 'Marcando 3D...' : `Nota 3D (${notes.length})`}
          </button>

          <button
            type="button"
            onClick={() => textureFileInputRef.current?.click()}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#101B2D]/90 hover:bg-[#1B2738] text-white border border-[#243247] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#F28C28]" />
            Textura
          </button>

          {modelInfo.animationCount > 0 && (
            <button
              type="button"
              onClick={() => setAnimPlaying((v) => !v)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#101B2D]/90 hover:bg-[#1B2738] text-white border border-[#243247] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {animPlaying ? (
                <Pause className="w-3.5 h-3.5 text-[#F28C28]" />
              ) : (
                <Play className="w-3.5 h-3.5 text-[#F28C28]" />
              )}
              {animPlaying ? 'Pausar' : 'Animar'}
            </button>
          )}

          <button
            type="button"
            onClick={handleTakeScreenshot}
            title="Capturar imagem PNG"
            className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#101B2D]/90 hover:bg-[#1B2738] text-white border border-[#243247] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-[#F28C28]" />
            <span className="hidden sm:inline">Foto</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreenSafe}
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#101B2D]/90 hover:bg-[#1B2738] text-white border border-[#243247] text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Fechar visualizador"
              className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#101B2D]/90 hover:bg-red-950/90 text-white border border-[#243247] text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
      )}

      {/* Mobile Top Close Button when rendered as modal */}
      {isMobile3D && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar visualizador 3D"
          className="absolute top-3 left-3 z-20 min-h-[48px] min-w-[48px] px-3 rounded-xl bg-[#101B2D]/95 border border-[#243247] text-white inline-flex items-center justify-center gap-1.5 text-xs font-bold shadow-lg cursor-pointer"
          style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <X className="w-4 h-4 text-[#F28C28]" />
          <span>Fechar</span>
        </button>
      )}

      {/* Drag & Drop Target Overlay */}
      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-[#101B2D]/85 border-2 border-dashed border-[#F28C28] flex flex-col items-center justify-center text-white p-6">
          <Upload className="w-10 h-10 text-[#F28C28] mb-2" />
          <p className="font-display text-sm font-bold">
            Solte o arquivo .GLB/.GLTF ou imagem de textura aqui
          </p>
          <p className="text-xs text-[#9FB0C7] mt-1">
            Carregamento local imediato com preservação de escala e materiais PBR
          </p>
        </div>
      )}

      {/* Loading Progress Overlay */}
      {loadingProgress !== null && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-[#0F1726]/85 flex flex-col items-center justify-center p-6 text-white">
          <div className="w-full max-w-xs space-y-2 text-center">
            <p className="text-xs font-semibold">Carregando modelo 3D ({loadingProgress}%)</p>
            <div className="w-full h-2 rounded-full bg-[#1B2738] overflow-hidden">
              <div
                className="h-full bg-[#F28C28] transition-all"
                style={{ width: `${loadingProgress}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Error / WebGL Context Fallback Banner with Retry CTA */}
      {(loadError || webglLost || arStatusMessage) && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 max-w-lg w-[92%] rounded-xl bg-[#101B2D]/95 border border-[#F28C28]/60 px-3.5 py-2.5 text-xs text-white flex flex-wrap items-center justify-between gap-2 shadow-xl">
          <span className="leading-snug flex-1 min-w-[200px]">
            {webglLost
              ? 'Contexto WebGL suspenso temporariamente pelo navegador. Reduza a qualidade para Média/Baixa se necessário.'
              : loadError || arStatusMessage}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {loadError && lastLoadSourceRef.current && (
              <button
                type="button"
                onClick={() => {
                  const last = lastLoadSourceRef.current;
                  if (last) {
                    loadGlbFromSource(last.sourceUrl, last.displayName, last.sourceType, last.sizeBytes);
                  }
                }}
                className="min-h-[48px] px-3 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Tentar novamente
              </button>
            )}
            {(loadError || arStatusMessage) && (
              <button
                type="button"
                onClick={() => {
                  setLoadError(null);
                  setArStatusMessage(null);
                }}
                aria-label="Fechar aviso"
                className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center text-[#9FB0C7] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock & Note Composer (Zero Center Viewport Occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(920px,95%)] flex flex-col items-center pointer-events-none">
        {noteDraft && (
          <form
            onSubmit={handleSaveNoteDraft}
            className="pointer-events-auto w-full max-w-lg mb-2 rounded-2xl bg-[#101B2D]/98 border border-[#F28C28] p-3.5 text-white shadow-xl space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#F28C28] inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  {noteDraft.editingNoteId ? 'Editar Nota Técnica' : 'Nova Nota Técnica no 3D'}
                </div>
                <div className="text-[11px] text-[#9FB0C7] truncate">
                  Peça vinculada: <span className="text-white font-semibold">{noteDraft.partName}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNoteDraft(null)}
                className="min-h-[30px] min-w-[30px] rounded-lg bg-[#1B2738] hover:bg-[#243247] text-[#C5D1E0] inline-flex items-center justify-center cursor-pointer"
                aria-label="Cancelar nota"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.keys(NOTE_CATEGORY_META) as Scene3DNoteCategory[]).map((cat) => {
                const meta = NOTE_CATEGORY_META[cat];
                const active = noteDraft.category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setNoteDraft((prev) => (prev ? { ...prev, category: cat } : prev))}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                      active
                        ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                        : 'bg-[#1B2738] text-[#C5D1E0] border-[#2A394E] hover:text-white'
                    }`}
                  >
                    {renderNoteCategoryIcon(cat, 'w-3.5 h-3.5')}
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              autoFocus
              value={noteDraft.title}
              onChange={(e) =>
                setNoteDraft((prev) => (prev ? { ...prev, title: e.target.value } : prev))
              }
              placeholder="Título da nota ou marcador (ex: Pressão Nominal 320 bar)"
              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white placeholder-[#7F92AC] focus:border-[#F28C28] focus:outline-none"
            />

            <textarea
              rows={2}
              value={noteDraft.text}
              onChange={(e) =>
                setNoteDraft((prev) => (prev ? { ...prev, text: e.target.value } : prev))
              }
              placeholder="Detalhes técnicos, procedimento de inspeção, torque ou alerta..."
              className="w-full px-3 py-1.5 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white placeholder-[#7F92AC] focus:border-[#F28C28] focus:outline-none resize-none"
            />

            <div className="flex items-center justify-between gap-2">
              {noteDraft.editingNoteId ? (
                <button
                  type="button"
                  onClick={() => deleteNoteById(noteDraft.editingNoteId!)}
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-red-950/70 border border-red-500/40 text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Excluir
                </button>
              ) : (
                <span className="text-[11px] text-[#9FB0C7]">
                  O marcador acompanha a peça ao girar e dar zoom.
                </span>
              )}

              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={() => setNoteDraft(null)}
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs font-semibold text-[#C5D1E0] hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[36px] px-3.5 py-1 rounded-lg bg-[#F28C28] hover:bg-[#d97719] text-[#101B2D] text-xs font-bold cursor-pointer"
                >
                  {noteDraft.editingNoteId ? 'Atualizar Nota' : 'Fixar Nota no 3D'}
                </button>
              </div>
            </div>
          </form>
        )}

        {!isMobile3D && (
        <>
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="pointer-events-auto min-h-[32px] px-3 py-1 rounded-t-xl bg-[#101B2D]/95 border border-b-0 border-[#243247] text-[11px] font-semibold text-[#E9EDF2] inline-flex items-center gap-1.5 cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-[#F28C28]" />
              Mostrar Controles
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-[#F28C28]" />
              Ocultar Controles
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full rounded-2xl bg-[#101B2D]/95 border border-[#243247] p-3 text-white space-y-2.5">
            {/* Dock Navigation Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243247] pb-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'model', label: 'Modelo GLB', icon: Layers },
                    { id: 'parts', label: `Peças (${modelParts.length})`, icon: ListTree },
                    { id: 'notes', label: `Notas (${notes.length})`, icon: MapPin },
                    { id: 'textures', label: 'Texturas PBR', icon: ImageIcon },
                    { id: 'lighting', label: 'Luz & Câmera', icon: Sun },
                    { id: 'ar', label: 'Ambiente RA', icon: Scan },
                  ] as Array<{
                    id: DockTab;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = dockTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDockTab(tab.id)}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#F28C28] text-[#101B2D]'
                          : 'bg-[#1B2738] text-[#C5D1E0] hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleResetView}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#1B2738] hover:bg-[#243247] text-xs font-semibold text-[#E9EDF2] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#F28C28]" />
                Resetar Câmera
              </button>
            </div>

            {/* Tab 1: GLB Import */}
            {dockTab === 'model' && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => modelFileInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Selecionar .GLB / .GLTF
                </button>

                <form onSubmit={handleLoadGlbUrl} className="flex-1 flex items-center gap-1.5">
                  <input
                    type="url"
                    value={modelUrlInput}
                    onChange={(e) => setModelUrlInput(e.target.value)}
                    placeholder="https://.../equipamento.glb"
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white placeholder-[#7F92AC] focus:border-[#F28C28] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B2738] hover:bg-[#243247] border border-[#2A394E] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Carregar URL
                  </button>
                </form>

                {modelInfo.source !== 'procedural' && (
                  <button
                    type="button"
                    onClick={handleRestoreStarterModel}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B2738] hover:bg-[#243247] border border-[#2A394E] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Modelo Padrão
                  </button>
                )}
              </div>
            )}

            {/* Tab 2: Individual Parts (Three.js Nodes) */}
            {dockTab === 'parts' && (
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-[#7F92AC] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={partSearch}
                      onChange={(e) => setPartSearch(e.target.value)}
                      placeholder="Filtrar peça pelo nome do nó Three.js..."
                      className="w-full min-h-[36px] pl-8 pr-3 py-1 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white placeholder-[#7F92AC] focus:border-[#F28C28] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1 bg-[#1B2738] p-1 rounded-lg">
                    <span className="text-[11px] text-[#9FB0C7] px-1.5 whitespace-nowrap">
                      Ao clicar:
                    </span>
                    {(
                      [
                        { id: 'isolate', label: 'Isolar' },
                        { id: 'hide', label: 'Ocultar' },
                        { id: 'select', label: 'Selecionar' },
                        { id: 'annotate', label: '+ Nota' },
                      ] as Array<{ id: PartClickBehavior; label: string }>
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setClickBehavior(mode.id)}
                        className={`min-h-[28px] px-2.5 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                          clickBehavior === mode.id
                            ? 'bg-[#F28C28] text-[#101B2D]'
                            : 'text-[#C5D1E0] hover:text-white'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  {(isolatedPartId || hiddenPartIds.length > 0) && (
                    <button
                      type="button"
                      onClick={showAllParts}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-sky-900/60 border border-sky-500/40 text-sky-200 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Mostrar Todas
                    </button>
                  )}
                </div>

                {filteredModelParts.length === 0 ? (
                  <p className="py-4 text-center text-[#9FB0C7]">
                    Nenhuma peça encontrada com esse nome de nó.
                  </p>
                ) : (
                  <div className="max-h-40 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredModelParts.map((part) => {
                      const isIsolated = isolatedPartId === part.id;
                      const isHidden = hiddenPartIds.includes(part.id);
                      const isSelected = selectedPartId === part.id;
                      return (
                        <div
                          key={part.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                            isIsolated
                              ? 'bg-[#F28C28]/15 border-[#F28C28] text-white'
                              : isSelected
                              ? 'bg-[#1B2738] border-sky-400/70 text-white'
                              : isHidden
                              ? 'bg-[#131D2C] border-[#223045] text-[#7F92AC]'
                              : 'bg-[#1B2738] border-[#2A394E] text-[#E9EDF2] hover:border-[#F28C28]/60'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handlePartInteraction(part.id, clickBehavior)}
                            className="flex-1 min-w-0 text-left cursor-pointer py-0.5"
                            style={{ paddingLeft: `${Math.min(part.depth, 3) * 10}px` }}
                          >
                            <div
                              className={`text-xs font-semibold truncate ${
                                isHidden ? 'line-through text-[#7F92AC]' : ''
                              }`}
                              title={part.name}
                            >
                              {part.name}
                            </div>
                            <div className="text-[10px] text-[#9FB0C7] font-mono tabular-nums truncate">
                              {part.nodeType} · {part.meshCount} malha(s) ·{' '}
                              {part.triangleCount.toLocaleString('pt-BR')} tri
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleIsolatePart(part.id)}
                              title={isIsolated ? 'Remover isolamento' : 'Isolar esta peça'}
                              className={`min-h-[30px] px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                                isIsolated
                                  ? 'bg-[#F28C28] text-[#101B2D]'
                                  : 'bg-[#101B2D] text-[#C5D1E0] hover:text-white border border-[#2A394E]'
                              }`}
                            >
                              {isIsolated ? 'Isolada' : 'Isolar'}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleHidePart(part.id)}
                              title={isHidden ? 'Exibir peça' : 'Ocultar peça'}
                              aria-label={isHidden ? `Exibir ${part.name}` : `Ocultar ${part.name}`}
                              className={`min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md inline-flex items-center justify-center cursor-pointer border ${
                                isHidden
                                  ? 'bg-red-950/70 border-red-500/50 text-red-200'
                                  : 'bg-[#101B2D] border-[#2A394E] text-[#C5D1E0] hover:text-white'
                              }`}
                            >
                              {isHidden ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => openNoteComposerForPart(part.id)}
                              title="Adicionar nota técnica nesta peça"
                              aria-label={`Adicionar nota em ${part.name}`}
                              className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md bg-[#101B2D] border border-[#2A394E] text-[#C5D1E0] hover:text-[#F28C28] inline-flex items-center justify-center cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPartId(part.id);
                                onPartSelectRef.current?.(part);
                                focusPartById(part.id);
                              }}
                              title="Enquadrar câmera nesta peça"
                              aria-label={`Focar câmera em ${part.name}`}
                              className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md bg-[#101B2D] border border-[#2A394E] text-[#C5D1E0] hover:text-[#F28C28] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Floating 3D Technical Notes */}
            {dockTab === 'notes' && (
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-[#7F92AC] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={noteSearch}
                      onChange={(e) => setNoteSearch(e.target.value)}
                      placeholder="Buscar nota técnica ou peça..."
                      className="w-full min-h-[36px] pl-8 pr-3 py-1 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white placeholder-[#7F92AC] focus:border-[#F28C28] focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setClickBehavior((prev) => (prev === 'annotate' ? 'isolate' : 'annotate'));
                      setShowFloatingNotes(true);
                    }}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      clickBehavior === 'annotate'
                        ? 'bg-[#F28C28] text-[#101B2D]'
                        : 'bg-[#1B2738] border border-[#2A394E] text-[#E9EDF2] hover:border-[#F28C28]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {clickBehavior === 'annotate' ? 'Clique em uma peça no 3D' : 'Marcar Nota no 3D'}
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[#C5D1E0] cursor-pointer px-1">
                    <input
                      type="checkbox"
                      checked={showFloatingNotes}
                      onChange={(e) => setShowFloatingNotes(e.target.checked)}
                      className="accent-[#F28C28]"
                    />
                    Exibir Flutuantes
                  </label>
                </div>

                {filteredNotes.length === 0 ? (
                  <p className="py-4 text-center text-[#9FB0C7]">
                    {notes.length === 0
                      ? 'Nenhuma nota técnica cadastrada. Clique em "Nota 3D" e toque em qualquer peça do modelo.'
                      : 'Nenhuma nota encontrada para este filtro.'}
                  </p>
                ) : (
                  <div className="max-h-40 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredNotes.map((note) => {
                      const meta = NOTE_CATEGORY_META[note.category];
                      return (
                        <div
                          key={note.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border ${
                            expandedNoteId === note.id
                              ? 'bg-[#F28C28]/15 border-[#F28C28] text-white'
                              : 'bg-[#1B2738] border-[#2A394E] text-[#E9EDF2]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => focusNoteById(note)}
                            className="flex-1 min-w-0 text-left cursor-pointer py-0.5"
                          >
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className={`inline-flex items-center gap-1 font-semibold ${meta.badgeClass}`}>
                                {renderNoteCategoryIcon(note.category, 'w-3 h-3')}
                                {meta.shortLabel}
                              </span>
                              <span className="text-[#9FB0C7] truncate">· {note.partName}</span>
                            </div>
                            <div
                              className={`text-xs font-semibold truncate ${
                                !note.visible ? 'line-through text-[#7F92AC]' : ''
                              }`}
                            >
                              {note.title}
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => focusNoteById(note)}
                              title="Focar na nota"
                              className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md bg-[#101B2D] border border-[#2A394E] text-[#C5D1E0] hover:text-[#F28C28] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditNoteComposer(note)}
                              title="Editar nota"
                              className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md bg-[#101B2D] border border-[#2A394E] text-[#C5D1E0] hover:text-sky-300 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleNoteVisibility(note.id)}
                              title={note.visible ? 'Ocultar nota' : 'Exibir nota'}
                              className={`min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md border inline-flex items-center justify-center cursor-pointer ${
                                !note.visible
                                  ? 'bg-red-950/70 border-red-500/50 text-red-200'
                                  : 'bg-[#101B2D] border-[#2A394E] text-[#C5D1E0] hover:text-white'
                              }`}
                            >
                              {note.visible ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteNoteById(note.id)}
                              title="Excluir nota"
                              className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-md bg-[#101B2D] border border-[#2A394E] text-red-300 hover:bg-red-950/70 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Textures & PBR Materials */}
            {dockTab === 'textures' && (
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={textureChannel}
                    onChange={(e) => setTextureChannel(e.target.value as TextureChannel)}
                    className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white focus:border-[#F28C28] focus:outline-none"
                  >
                    <option value="map">Canal: Cor / Albedo (sRGB)</option>
                    <option value="normalMap">Canal: Normal Map</option>
                    <option value="roughnessMap">Canal: Roughness Map</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => textureFileInputRef.current?.click()}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F28C28] text-[#101B2D] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importar PNG/JPG
                  </button>

                  <form onSubmit={handleApplyTextureUrl} className="flex-1 min-w-[200px] flex gap-1.5">
                    <input
                      type="url"
                      value={textureUrlInput}
                      onChange={(e) => setTextureUrlInput(e.target.value)}
                      placeholder="URL da textura (PNG/JPG)"
                      className="flex-1 min-h-[38px] px-2.5 py-1 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs text-white placeholder-[#7F92AC] focus:border-[#F28C28] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] px-3 py-1 rounded-lg bg-[#1B2738] border border-[#2A394E] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Aplicar
                    </button>
                  </form>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleApplyProceduralPreset('brushed_steel', 'Aço Escovado')}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1B2738] hover:border-[#F28C28] border border-[#2A394E] text-[11px] font-semibold cursor-pointer"
                    >
                      Aço Escovado
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyProceduralPreset('mining_amber', 'Pintura Mineração')}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1B2738] hover:border-[#F28C28] border border-[#2A394E] text-[11px] font-semibold cursor-pointer"
                    >
                      Pintura Âmbar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyProceduralPreset('carbon_weave', 'Fibra / Ferro Escuro')}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1B2738] hover:border-[#F28C28] border border-[#2A394E] text-[11px] font-semibold cursor-pointer"
                    >
                      Ferro Industrial
                    </button>
                    {materialOverrideActive && (
                      <button
                        type="button"
                        onClick={handleRestoreOriginalMaterials}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-sky-900/60 border border-sky-500/40 text-[11px] font-semibold text-sky-200 cursor-pointer"
                      >
                        Restaurar Originais
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px] text-[#C5D1E0]">
                    <label className="inline-flex items-center gap-1.5">
                      UV {textureRepeat}x
                      <input
                        type="range"
                        min={1}
                        max={6}
                        step={1}
                        value={textureRepeat}
                        onChange={(e) => setTextureRepeat(Number(e.target.value))}
                        className="w-16 accent-[#F28C28]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      Rug. {materialRoughness.toFixed(2)}
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={materialRoughness}
                        onChange={(e) => {
                          setMaterialOverrideActive(true);
                          setMaterialRoughness(Number(e.target.value));
                        }}
                        className="w-16 accent-[#F28C28]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      Met. {materialMetalness.toFixed(2)}
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={materialMetalness}
                        onChange={(e) => {
                          setMaterialOverrideActive(true);
                          setMaterialMetalness(Number(e.target.value));
                        }}
                        className="w-16 accent-[#F28C28]"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Studio Lighting & Camera */}
            {dockTab === 'lighting' && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'studio', label: 'Estúdio Industrial' },
                      { id: 'open_pit', label: 'Luz Solar Lavra' },
                      { id: 'inspection', label: 'Inspeção Técnica' },
                    ] as Array<{ id: StudioLightingPreset; label: string }>
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setLightingPreset(preset.id)}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        lightingPreset === preset.id
                          ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                          : 'bg-[#1B2738] text-[#C5D1E0] border-[#2A394E]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-[#C5D1E0]">
                    Exposição {exposure.toFixed(2)}
                    <input
                      type="range"
                      min={0.6}
                      max={1.8}
                      step={0.05}
                      value={exposure}
                      onChange={(e) => setExposure(Number(e.target.value))}
                      className="w-20 accent-[#F28C28]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showGrid}
                      onChange={(e) => setShowGrid(e.target.checked)}
                      className="accent-[#F28C28]"
                    />
                    Grade Piso
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoRotate}
                      onChange={(e) => setAutoRotate(e.target.checked)}
                      className="accent-[#F28C28]"
                    />
                    Auto-Rotação
                  </label>
                </div>
              </div>
            )}

            {/* Tab 4: AR Environment Preparation */}
            {dockTab === 'ar' && (
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleCameraOverlayAr}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        arMode === 'camera_overlay'
                          ? 'bg-emerald-500 text-[#101B2D]'
                          : 'bg-[#F28C28] text-[#101B2D]'
                      }`}
                    >
                      {arMode === 'camera_overlay' ? (
                        <VideoOff className="w-3.5 h-3.5" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                      {arMode === 'camera_overlay' ? 'Encerrar Câmera RA' : 'Prévia RA com Câmera'}
                    </button>

                    <button
                      type="button"
                      onClick={startWebXrSession}
                      disabled={arCapabilities ? !arCapabilities.webXrSupported : false}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                        arCapabilities && !arCapabilities.webXrSupported
                          ? 'bg-[#1B2738]/50 border-[#2A394E] text-[#7F92AC] cursor-not-allowed'
                          : arMode === 'webxr'
                          ? 'bg-sky-500 text-[#101B2D] border-sky-400 cursor-pointer'
                          : 'bg-[#1B2738] text-white border-[#2A394E] hover:border-[#F28C28] cursor-pointer'
                      }`}
                    >
                      <Scan className="w-3.5 h-3.5 text-[#F28C28]" />
                      {arMode === 'webxr' ? 'Sair WebXR' : 'WebXR (immersive-ar)'}
                    </button>

                    {arMode !== 'off' && (
                      <button
                        type="button"
                        onClick={stopArModes}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#1B2738] border border-[#2A394E] text-xs font-semibold cursor-pointer"
                      >
                        Voltar ao Estúdio 3D
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9FB0C7]">
                    <span className="inline-flex items-center gap-1">
                      <Cpu className="w-3.5 h-3.5 text-[#F28C28]" />
                      {arCapabilities?.webXrSupported
                        ? 'WebXR + Hit-Test Pronto'
                        : arCapabilities?.webArCameraSupported
                        ? 'Câmera RA Pronta (WebXR indisponível neste navegador)'
                        : 'Modo 3D Estúdio (HTTPS necessário para câmera)'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 font-mono tabular-nums text-[11px] text-[#C5D1E0]">
                  <label className="inline-flex items-center gap-1.5">
                    Escala RA {arScale.toFixed(2)}x
                    <input
                      type="range"
                      min={0.2}
                      max={2.0}
                      step={0.05}
                      value={arScale}
                      onChange={(e) => setArScale(Number(e.target.value))}
                      className="w-24 accent-[#F28C28]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5">
                    Ângulo {arRotationDeg}°
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={arRotationDeg}
                      onChange={(e) => setArRotationDeg(Number(e.target.value))}
                      className="w-24 accent-[#F28C28]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 font-sans text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={arShowReticle}
                      onChange={(e) => setArShowReticle(e.target.checked)}
                      className="accent-[#F28C28]"
                    />
                    Retículo de Superfície
                  </label>
                </div>
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>

      {isMobile3D && (
        <Mobile3DHud
          modelTitle={modelInfo.name}
          parts={mobilePartsList}
          selectedPartId={selectedPartId}
          selectedPartMetadata={
            selectedNodePart && selectedNotesForPart.length > 0
              ? {
                  componentId: selectedNodePart.id,
                  name: selectedNodePart.name,
                  technicalCode: '',
                  functionDesc: '',
                  locationDesc: '',
                  operationDesc: '',
                  characteristics: '',
                  possibleFailures: '',
                  inspectionProcedures: '',
                  complementaryInfo: selectedNotesForPart
                    .map((n) => `${n.title}${n.text ? `: ${n.text}` : ''}`)
                    .join(' · '),
                  attachments: [],
                  updatedAt: '',
                }
              : null
          }
          selectedDetectedInfo={
            selectedNodePart
              ? {
                  componentId: selectedNodePart.id,
                  name: selectedNodePart.name,
                  defaultSpec: '',
                  worldCenter: [0, 1, 0],
                }
              : null
          }
          isolatedPartId={isolatedPartId}
          hiddenPartIds={hiddenPartIds}
          isLandscape={isLandscape}
          isFullscreen={isFullscreen}
          controlsHidden={mobileControlsHidden}
          activeTab={mobileActiveTab}
          onChangeTab={(tab) => setMobileActiveTab(tab)}
          onToggleControlsHidden={(hidden) => setMobileControlsHidden(hidden)}
          onToggleFullscreen={toggleFullscreenSafe}
          onTakePhoto={handleTakeScreenshot}
          onRotateLeft={() => orbitByDelta(0.35)}
          onRotateRight={() => orbitByDelta(-0.35)}
          onZoomIn={() => zoomByDelta(0.84)}
          onZoomOut={() => zoomByDelta(1.18)}
          onApplyPreset={(preset) => applyCameraPreset(preset)}
          onCenterCamera={() => {
            if (selectedPartId) {
              focusPartById(selectedPartId);
            } else {
              handleResetView();
            }
          }}
          onResetAll={handleResetView}
          onSelectPart={(partId, focus = false) => {
            const found = modelParts.find((p) => p.id === partId) || null;
            setSelectedPartId(partId);
            onPartSelectRef.current?.(found);
            if (focus) focusPartById(partId);
          }}
          onToggleIsolatePart={toggleIsolatePart}
          onToggleHidePart={toggleHidePart}
          onShowAllParts={showAllParts}
          hasAnimations={modelInfo.animationCount > 0}
          animationReasonIfDisabled={
            modelInfo.animationCount === 0
              ? 'Este modelo não contém trilhas de animação no arquivo .GLB/.GLTF. Use os gestos para girar, aproximar ou inspecionar peças.'
              : undefined
          }
          isAnimationPlaying={animPlaying}
          onToggleAnimation={() => setAnimPlaying((v) => !v)}
          autoOrbit={autoRotate}
          onToggleAutoOrbit={() => setAutoRotate((v) => !v)}
          qualityPreset={qualityPreset}
          isSoftwareGl={isSoftwareGlRef.current}
          isSingleMesh={modelInfo.meshCount <= 1}
          onImport3DFile={(file) => handleImportGlbFile(file)}
          onChangeQualityPreset={(preset) => setQualityPreset(preset)}
          offlineStatus={modelInfo.source === 'glb_url' ? 'online_only' : 'local_device'}
          offlineLabel={modelInfo.source === 'glb_url' ? 'Somente online' : 'Local no aparelho'}
          extraSettingsActions={
            <div className="pt-1 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => modelFileInputRef.current?.click()}
                className="min-h-[48px] flex-1 px-3 rounded-xl bg-[#1B2738] border border-[#2A394E] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#F28C28]" />
                Importar .GLB
              </button>
              <button
                type="button"
                onClick={() => {
                  setClickBehavior('annotate');
                  setShowFloatingNotes(true);
                  if (selectedPartId) {
                    openNoteComposerForPart(selectedPartId);
                  } else {
                    onNotify?.('Toque diretamente em qualquer peça do modelo para fixar uma nota.', 'info');
                  }
                }}
                className="min-h-[48px] flex-1 px-3 rounded-xl bg-[#1B2738] border border-[#2A394E] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-[#F28C28]" />
                {clickBehavior === 'annotate' ? 'Marcando no 3D' : 'Nota na Peça'}
              </button>
            </div>
          }
        />
      )}
    </div>
  );
};

