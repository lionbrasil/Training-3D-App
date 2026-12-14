import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  AlertTriangle,
  Aperture,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Gamepad2,
  Hand,
  HelpCircle,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  SwitchCamera,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Annotation3DItem,
  Annotation3DType,
  Component3DMetadata,
  FaultSimulationCase,
  GestureCommandType,
  Interaction3DSettings,
  Model3DAsset,
  Scenario3DConfig,
  Scene3DImageItem,
  Scene3DImagePlacement,
  TrainingWorkspaceMode,
  UnifiedMediaViewerItem,
} from '../types/mining';
import { validateUploadedFile } from '../utils/security';
import {
  get3DModelFromCacheStorage,
  getAllBinary3DAssetIdsLocal,
  getBinary3DAssetLocal,
  save3DModelToCacheStorage,
  saveBinary3DAssetLocal,
} from '../db/indexedDb';
import {
  inspectGlbBinaryHeader,
  inspectGltfJson,
} from '../services/model3dValidatorService';
import {
  Annotations3DLayer,
  AnnotationTransformMode,
  SCENARIO_PRESET_INFO,
  Scenario3DEnvironment,
} from './Scene3DOverlays';
import { ArCapabilityReport, detectArCapabilities } from '../services/arCapabilityService';
import {
  analyzeHandLandmarks,
  DEFAULT_INTERACTION_SETTINGS,
  drawHandLandmarksOverlay,
  getLastHandTrackingError,
  initializeHandLandmarker,
} from '../services/handTrackingService';
import { DetectedComponentInfo } from './ComponentInspectionDrawer';
import { Mobile3DHud, Mobile3DPartItem, Mobile3DTabId } from './Mobile3DHud';
import {
  CameraPresetId,
  classifyTapGesture,
  computeCameraPresetPose,
  emitMobile3DActive,
  QualityPreset,
  resolveAssetOfflineAvailability,
  resolveQualityConfig,
  TapPoint,
} from '../utils/mobile3dUtils';
import { buildAppAssetUrl } from '../services/authService';
import { normalizeVoiceText, VoiceEngineState } from '../services/voiceCommandService';
import {
  createInitialPinchDwellState,
  PINCH_CONFIRM_DURATION_MS,
  PinchDwellState,
  resolveNearestVisible3DHit,
  SelectionDedupRecord,
  SelectionInputSource,
  shouldDispatchUnifiedSelection,
  stepPinchDwellState,
} from '../utils/interactive3dSelection';

export type MiningModel3DType = 'excavator' | 'haul_truck' | 'hydraulic_unit';

export interface Equipment3DViewerHandle {
  captureSnapshot: () => string | null;
  enterFullscreenOnly3D: () => void;
  exitFullscreen3D: () => void;
  takePhotoSnapshot: () => string | null;
  focusComponentById: (componentId: string) => void;
  resetAll: () => void;
  exportAsGlb: () => Promise<void>;
  setExplode: (v: number) => void;
  rotateLeft: () => void;
  rotateRight: () => void;
  startAutoRotate: () => void;
  stopAutoRotate: () => void;
  applyPreset: (preset: CameraPresetId | 'side') => void;
  zoomIn: () => void;
  zoomOut: () => void;
  centerCamera: () => void;
  highlightPartByKeywords: (keywords: string[]) => boolean;
  setComponentsDrawerOpen: (open: boolean) => void;
  showInspectionPoints: () => void;
  getSelectedComponentId: () => string | null;
  getDetectedComponents: () => DetectedComponentInfo[];
}

const INITIAL_ORBIT_TARGET: [number, number, number] = [0.4, 1.0, 0];

function getPlacementDefaults(
  placement: Scene3DImagePlacement,
  indexOffset = 0
): { position: [number, number, number]; rotationY: number; scale: number } {
  const staggerX = ((indexOffset % 5) - 2) * 1.15;
  switch (placement) {
    case 'backdrop':
      return {
        position: [staggerX * 0.6, 2.3, -4.8],
        rotationY: 0,
        scale: 1.5,
      };
    case 'floor':
      return {
        position: [staggerX, 0.04, 2.6],
        rotationY: 0,
        scale: 1.15,
      };
    case 'floating':
      return {
        position: [2.8 + (indexOffset % 3) * 0.5, 2.2, -1.2],
        rotationY: -0.45,
        scale: 0.95,
      };
    case 'stand':
    default:
      return {
        position: [-2.4 + (indexOffset % 4) * 1.6, 1.45, -3.2],
        rotationY: 0.15,
        scale: 1.0,
      };
  }
}

interface Equipment3DViewerProps {
  modelType: MiningModel3DType;
  modelName: string;
  manufacturer: string;
  activeAsset?: Model3DAsset | null;
  activeTextureImageUrl?: string | null;
  scene3DImages?: Scene3DImageItem[];
  availableGalleryImages?: Array<{ id: string; label: string; url: string }>;
  viewerRef?: React.Ref<Equipment3DViewerHandle>;
  componentsMeta?: Record<string, Component3DMetadata>;
  annotations?: Annotation3DItem[];
  faultMarkers?: FaultSimulationCase[];
  activeScenario?: Scenario3DConfig | null;
  selectedComponentId?: string | null;
  selectedAnnotationId?: string | null;
  xrayMode?: boolean;
  optimizeTextures?: boolean;
  workspaceMode?: TrainingWorkspaceMode;
  interactionSettings?: Interaction3DSettings;
  transformMode?: AnnotationTransformMode;
  placementAnnotationDraft?: {
    active: boolean;
    type: Annotation3DType;
    text: string;
    color: string;
  };
  onPartSelected?: (partName: string, partDescription: string) => void;
  onComponentsDetected?: (list: DetectedComponentInfo[]) => void;
  onSelectComponent?: (componentId: string, meta?: DetectedComponentInfo) => void;
  onPlaceAnnotationAtPoint?: (
    point: [number, number, number],
    componentId?: string,
    componentName?: string
  ) => void;
  onSelectAnnotation?: (ann: Annotation3DItem) => void;
  onUpdateAnnotationTransform?: (
    annId: string,
    pos: [number, number, number],
    rot: [number, number, number],
    scaleVec: [number, number, number],
    localOffset?: [number, number, number]
  ) => void;
  onChangeInteractionSettings?: (next: Interaction3DSettings) => void;
  onGestureDetected?: (gesture: GestureCommandType, targetObjectId?: string) => void;
  onOpenInteractionSettings?: () => void;
  onRequestCloseContentWindow?: () => void;
  onOpenInspectionForSelected?: () => void;
  onToggleXrayExternal?: () => void;
  onExplodeChangeExternal?: (val: number) => void;
  onSceneImagesChange?: (nextImages: Scene3DImageItem[], auditAction?: string) => void;
  onPhotoCaptured?: (dataUrl: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  deviceMode?: 'auto' | 'mobile' | 'desktop';
  activeAppId?: string;
  offlineCachedIds?: Set<string>;
  onAssetCachedOffline?: (assetId: string) => void;
  emptyScene?: boolean;
  onOpenLibrary?: () => void;
  onOpenModelManager?: () => void;
  onImport3DFile?: (file: File) => void;
  onRemoveCurrentModel?: () => void;
  onToggleVoice?: () => void;
  voiceActive?: boolean;
  voiceEngineState?: VoiceEngineState;
  voiceStatus?: string | null;
  instructorSpeaking?: boolean;
  instructorSubtitle?: string | null;
  onStopSpeaking?: () => void;
  onHelpVoice?: () => void;
  onManualVoiceTranscript?: (text: string) => void;
  linkedEquipmentFiles?: UnifiedMediaViewerItem[];
  onOpenMediaItem?: (item: UnifiedMediaViewerItem) => void;
  onRequestComponentFiles?: (componentId: string) => void;
  onSingleMeshChange?: (isSingleMesh: boolean) => void;
  fillParent?: boolean;
  gestureWorkspaceRef?: React.RefObject<HTMLDivElement | null>;
  onWorkspaceArea2Cursor?: (
    cursor: {
      clientX: number;
      clientY: number;
      pinching: boolean;
      hoveredLabel?: string;
      pinchProgress?: number;
      awaitingRelease?: boolean;
    } | null
  ) => void;
}

export type ImplementDragKey =
  | 'boom'
  | 'stick'
  | 'bucket'
  | 'blade'
  | 'swing'
  | 'dump'
  | 'steer'
  | 'rod'
  | 'custom';

interface ExplodablePart {
  componentId: string;
  mesh: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  partTitle: string;
  partSpec: string;
  worldCenter: [number, number, number];
}

interface RigHandles {
  // Excavator
  excavatorRoot?: THREE.Group;
  swingGroup?: THREE.Group;
  boomPivot?: THREE.Group;
  stickPivot?: THREE.Group;
  bucketPivot?: THREE.Group;
  bladePivot?: THREE.Group;
  bladeCylRods?: THREE.Mesh[];
  excavatorBoomRods?: THREE.Mesh[];
  // Haul Truck
  truckRoot?: THREE.Group;
  dumpBodyPivot?: THREE.Group;
  frontLeftSteer?: THREE.Group;
  frontRightSteer?: THREE.Group;
  wheelMeshes?: THREE.Object3D[];
  hoistRods?: THREE.Mesh[];
  // Hydraulic Unit
  pumpShaft?: THREE.Mesh;
  actuatorRod?: THREE.Mesh;
  solenoidAMat?: THREE.MeshStandardMaterial;
  solenoidBMat?: THREE.MeshStandardMaterial;
  hoseMat?: THREE.MeshStandardMaterial;
  // Custom uploaded 3D model
  customRoot?: THREE.Group;
  customBasePos?: THREE.Vector3;
  mixer?: THREE.AnimationMixer;
  hasAnimations?: boolean;
  modelCenter?: [number, number, number];
  modelRadius?: number;
}

interface KinematicsTarget {
  // Excavator
  swingAngle: number;
  boomAngle: number;
  stickAngle: number;
  bucketAngle: number;
  bladeAngle: number;
  trackOffset: number;
  // Haul Truck
  dumpAngle: number;
  steerAngle: number;
  driveOffset: number;
  // Hydraulic Unit
  rodExtend: number;
  valveState: 'neutral' | 'valveA' | 'valveB';
  pumpRunning: boolean;
  // Custom model + selected custom sub-part
  customYaw: number;
  customPitch: number;
  customLift: number;
  selectedCustomPartRotZ: number;
  selectedCustomPartLiftY: number;
  // Shared
  autoCycle: boolean;
  autoOrbit: boolean;
}

const INITIAL_KINEMATICS: KinematicsTarget = {
  swingAngle: 0,
  boomAngle: 0,
  stickAngle: 0,
  bucketAngle: 0,
  bladeAngle: 0,
  trackOffset: 0,
  dumpAngle: 0,
  steerAngle: 0,
  driveOffset: 0,
  rodExtend: 0,
  valveState: 'neutral',
  pumpRunning: false,
  customYaw: 0,
  customPitch: 0,
  customLift: 0,
  selectedCustomPartRotZ: 0,
  selectedCustomPartLiftY: 0,
  autoCycle: false,
  autoOrbit: false,
};

const _vec3 = new THREE.Vector3();
const _zoomVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _rayNdc = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(10, 15, 25, 0.58)');
    grad.addColorStop(0.55, 'rgba(10, 15, 25, 0.22)');
    grad.addColorStop(1, 'rgba(10, 15, 25, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorGridTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#182232';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(233, 237, 242, 0.09)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = anisotropy;
  return tex;
}

function buildCompositeMiningAssembly(
  modelType: MiningModel3DType,
  isSoftwareGl: boolean
): {
  group: THREE.Group;
  parts: ExplodablePart[];
  handles: RigHandles;
  disposables: Array<{ dispose: () => void }>;
} {
  const group = new THREE.Group();
  const parts: ExplodablePart[] = [];
  const handles: RigHandles = {};
  const disposables: Array<{ dispose: () => void }> = [];

  const paintMat = new THREE.MeshStandardMaterial({
    color: modelType === 'haul_truck' ? 0xeab308 : 0xf28c28,
    roughness: 0.36,
    metalness: 0.25,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x202a36,
    roughness: 0.58,
    metalness: 0.65,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.14,
    metalness: 0.94,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x151921,
    roughness: 0.88,
    metalness: 0.06,
  });
  const cabGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.08,
    metalness: 0.1,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.45 : 0.92,
    ior: 1.5,
  });
  const copperAccentMat = new THREE.MeshStandardMaterial({
    color: 0xc2410c,
    roughness: 0.32,
    metalness: 0.78,
  });

  disposables.push(paintMat, darkSteelMat, chromeMat, rubberMat, cabGlassMat, copperAccentMat);

  const cloneAndTagMaterial = (
    m: THREE.Material,
    disposableList: Array<{ dispose: () => void }>
  ): THREE.Material => {
    const cloned = m.clone();
    const std = cloned as THREE.MeshStandardMaterial;
    cloned.userData.__baseTransparent = Boolean(cloned.transparent);
    cloned.userData.__baseOpacity = typeof cloned.opacity === 'number' ? cloned.opacity : 1;
    cloned.userData.__baseDepthWrite = cloned.depthWrite !== false;
    cloned.userData.__baseEmissive = std.emissive ? std.emissive.getHex() : 0x000000;
    cloned.userData.__baseEmissiveIntensity =
      typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 0;
    if (m === handles.solenoidAMat) handles.solenoidAMat = cloned as THREE.MeshStandardMaterial;
    if (m === handles.solenoidBMat) handles.solenoidBMat = cloned as THREE.MeshStandardMaterial;
    if (m === handles.hoseMat) handles.hoseMat = cloned as THREE.MeshStandardMaterial;
    disposableList.push(cloned);
    return cloned;
  };

  const registerPart = (
    componentId: string,
    mesh: THREE.Object3D,
    explodeOffset: THREE.Vector3,
    partTitle: string,
    partSpec: string,
    parent: THREE.Object3D = group,
    implementKey?: ImplementDragKey
  ) => {
    mesh.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh && !child.userData.partTitle) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.userData.componentId = componentId;
        child.userData.partTitle = partTitle;
        child.userData.partSpec = partSpec;
        if (implementKey) {
          child.userData.implementKey = implementKey;
        }
        if (Array.isArray(m.material)) {
          m.material = m.material.map((sub) => cloneAndTagMaterial(sub, disposables));
        } else if (m.material) {
          m.material = cloneAndTagMaterial(m.material, disposables);
        }
      }
    });
    parent.add(mesh);
    mesh.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(mesh);
    const c = b.isEmpty() ? new THREE.Vector3(0, 1, 0) : b.getCenter(new THREE.Vector3());
    parts.push({
      componentId,
      mesh,
      basePos: mesh.position.clone(),
      explodeOffset,
      partTitle,
      partSpec,
      worldCenter: [c.x, c.y, c.z],
    });
  };

  if (modelType === 'excavator') {
    const excavatorRoot = new THREE.Group();
    handles.excavatorRoot = excavatorRoot;
    group.add(excavatorRoot);

    // 1. Undercarriage & Tracks
    const tracksGroup = new THREE.Group();
    const trackGeo = new THREE.BoxGeometry(3.4, 0.52, 0.68);
    const carbodyGeo = new THREE.BoxGeometry(2.1, 0.36, 1.8);
    disposables.push(trackGeo, carbodyGeo);
    const leftTrack = new THREE.Mesh(trackGeo, rubberMat);
    leftTrack.position.set(0, 0.26, -0.95);
    const rightTrack = new THREE.Mesh(trackGeo, rubberMat);
    rightTrack.position.set(0, 0.26, 0.95);
    const carbody = new THREE.Mesh(carbodyGeo, darkSteelMat);
    carbody.position.set(0, 0.42, 0);
    tracksGroup.add(leftTrack, rightTrack, carbody);
    registerPart(
      'exc-tracks',
      tracksGroup,
      new THREE.Vector3(0, -0.5, 0),
      'Material Rodante e Esteiras',
      'Comandos finais planetários, roletes lubrificados e sapatas reforçadas para lavra pesada.',
      excavatorRoot
    );

    // 1b. Articulated Front Hydraulic Dozer Blade (Lâmina Frontal)
    const bladePivot = new THREE.Group();
    bladePivot.position.set(1.35, 0.32, 0);
    handles.bladePivot = bladePivot;
    excavatorRoot.add(bladePivot);

    const bladeGroup = new THREE.Group();
    const armBeamGeo = new THREE.BoxGeometry(1.05, 0.14, 0.16);
    const bladeBoardGeo = new THREE.BoxGeometry(0.18, 0.56, 2.58);
    const bladeEdgeGeo = new THREE.BoxGeometry(0.22, 0.1, 2.6);
    const bladeCylGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.58, 12);
    disposables.push(armBeamGeo, bladeBoardGeo, bladeEdgeGeo, bladeCylGeo);

    const leftBeam = new THREE.Mesh(armBeamGeo, darkSteelMat);
    leftBeam.position.set(0.45, 0, -0.75);
    const rightBeam = new THREE.Mesh(armBeamGeo, darkSteelMat);
    rightBeam.position.set(0.45, 0, 0.75);
    const bladeBoard = new THREE.Mesh(bladeBoardGeo, paintMat);
    bladeBoard.position.set(0.95, 0.08, 0);
    bladeBoard.rotation.z = 0.15;
    const bladeEdge = new THREE.Mesh(bladeEdgeGeo, copperAccentMat);
    bladeEdge.position.set(0.99, -0.2, 0);
    const bladeRodL = new THREE.Mesh(bladeCylGeo, chromeMat);
    bladeRodL.rotation.z = -0.6;
    bladeRodL.position.set(0.55, 0.25, -0.75);
    const bladeRodR = new THREE.Mesh(bladeCylGeo, chromeMat);
    bladeRodR.rotation.z = -0.6;
    bladeRodR.position.set(0.55, 0.25, 0.75);
    handles.bladeCylRods = [bladeRodL, bladeRodR];

    bladeGroup.add(leftBeam, rightBeam, bladeBoard, bladeEdge, bladeRodL, bladeRodR);
    registerPart(
      'exc-blade',
      bladeGroup,
      new THREE.Vector3(0.9, -0.25, 0),
      'Lâmina Frontal Hidráulica (Dozer)',
      'Lâmina niveladora articulada por cilindros duplos para patolamento e limpeza de praça.',
      bladePivot,
      'blade'
    );

    // Kinematic Swing Group (upper structure rotates around Y)
    const swingGroup = new THREE.Group();
    handles.swingGroup = swingGroup;
    excavatorRoot.add(swingGroup);

    // 2. Swing Turret & Engine House
    const turretGeo = new THREE.BoxGeometry(2.8, 0.85, 2.2);
    disposables.push(turretGeo);
    const turret = new THREE.Mesh(turretGeo, paintMat);
    turret.position.set(-0.25, 1.15, 0);
    registerPart(
      'exc-turret',
      turret,
      new THREE.Vector3(0, 0.65, 0),
      'Plataforma Giratória e Casa de Bombas',
      'Compartimento das bombas axiais principais, motor diesel e radiadores de óleo hidráulico.',
      swingGroup,
      'swing'
    );

    // 3. Counterweight
    const cwGeo = new THREE.BoxGeometry(0.72, 0.92, 2.26);
    disposables.push(cwGeo);
    const counterweight = new THREE.Mesh(cwGeo, darkSteelMat);
    counterweight.position.set(-1.75, 1.2, 0);
    registerPart(
      'exc-counterweight',
      counterweight,
      new THREE.Vector3(-1.0, 0.5, 0),
      'Contrapeso Traseiro',
      'Estrutura de ferro fundido para estabilidade no ciclo de escavação com caçamba carregada.',
      swingGroup,
      'swing'
    );

    // 4. Operator Cab + Glass
    const cabGroup = new THREE.Group();
    const cabFrameGeo = new THREE.BoxGeometry(1.1, 0.95, 0.88);
    const cabWinGeo = new THREE.BoxGeometry(0.95, 0.72, 0.91);
    disposables.push(cabFrameGeo, cabWinGeo);
    const cabFrame = new THREE.Mesh(cabFrameGeo, darkSteelMat);
    const cabWin = new THREE.Mesh(cabWinGeo, cabGlassMat);
    cabWin.position.set(0.08, 0.04, 0);
    cabGroup.add(cabFrame, cabWin);
    cabGroup.position.set(0.55, 1.72, 0.62);
    registerPart(
      'exc-cab',
      cabGroup,
      new THREE.Vector3(0, 1.15, 0.7),
      'Cabine FOPS/ROPS Pressurizada',
      'Estação ergonômica com joysticks piloto eletro-hidráulicos e monitor de diagnóstico.',
      swingGroup,
      'swing'
    );

    // 5. Boom Pivot & Boom Arm
    const boomPivot = new THREE.Group();
    boomPivot.position.set(0.75, 1.28, 0);
    handles.boomPivot = boomPivot;
    swingGroup.add(boomPivot);

    const boomShape = new THREE.Shape();
    boomShape.moveTo(0, 0);
    boomShape.lineTo(1.7, 1.45);
    boomShape.lineTo(3.15, 1.38);
    boomShape.lineTo(3.05, 1.02);
    boomShape.lineTo(1.75, 1.05);
    boomShape.lineTo(0.25, -0.2);
    boomShape.closePath();
    const boomGeo = new THREE.ExtrudeGeometry(boomShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    disposables.push(boomGeo);
    const boom = new THREE.Mesh(boomGeo, paintMat);
    boom.position.set(0, 0, -0.21);
    registerPart(
      'exc-boom',
      boom,
      new THREE.Vector3(0.55, 0.75, 0),
      'Lança Principal (Boom)',
      'Estrutura soldada de aço de alta resistência acionada por dois cilindros hidráulicos duplos.',
      boomPivot,
      'boom'
    );

    // 6. Stick Pivot & Stick Arm (child of boomPivot)
    const stickPivot = new THREE.Group();
    stickPivot.position.set(3.05, 1.2, 0);
    handles.stickPivot = stickPivot;
    boomPivot.add(stickPivot);

    const stickGeo = new THREE.BoxGeometry(0.32, 1.85, 0.34);
    disposables.push(stickGeo);
    const stick = new THREE.Mesh(stickGeo, paintMat);
    stick.rotation.z = -0.22;
    stick.position.set(0.18, -0.78, 0);
    registerPart(
      'exc-stick',
      stick,
      new THREE.Vector3(0.85, 0.25, 0),
      'Braço (Stick)',
      'Braço articulado de penetração conectado ao cilindro hidráulico superior da lança.',
      stickPivot,
      'stick'
    );

    // 7. Bucket Pivot & Bucket (child of stickPivot)
    const bucketPivot = new THREE.Group();
    bucketPivot.position.set(0.38, -1.62, 0);
    handles.bucketPivot = bucketPivot;
    stickPivot.add(bucketPivot);

    const bucketGroup = new THREE.Group();
    const bucketGeo = new THREE.BoxGeometry(0.75, 0.68, 0.88);
    const toothGeo = new THREE.ConeGeometry(0.08, 0.24, 6);
    disposables.push(bucketGeo, toothGeo);
    const bucketBody = new THREE.Mesh(bucketGeo, darkSteelMat);
    bucketBody.rotation.z = 0.38;
    bucketBody.position.set(0.22, -0.22, 0);
    bucketGroup.add(bucketBody);
    [-0.28, 0, 0.28].forEach((zT) => {
      const tooth = new THREE.Mesh(toothGeo, copperAccentMat);
      tooth.rotation.z = -Math.PI / 2 + 0.35;
      tooth.position.set(0.62, -0.4, zT);
      bucketGroup.add(tooth);
    });
    registerPart(
      'exc-bucket',
      bucketGroup,
      new THREE.Vector3(0.75, -0.35, 0),
      'Caçamba de Rocha com Dentes',
      'Conjunto de escavação reforçado com dentes substituíveis e cilindro de basculamento.',
      bucketPivot,
      'bucket'
    );

    // 8. Twin Hydraulic Cylinders
    const cylGroup = new THREE.Group();
    const barrelGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.1, 16);
    const rodGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.95, 16);
    disposables.push(barrelGeo, rodGeo);
    const boomRods: THREE.Mesh[] = [];
    [-0.32, 0.32].forEach((zPos) => {
      const barrel = new THREE.Mesh(barrelGeo, darkSteelMat);
      barrel.rotation.z = -0.78;
      barrel.position.set(0, 0, zPos);
      const rod = new THREE.Mesh(rodGeo, chromeMat);
      rod.rotation.z = -0.78;
      rod.position.set(0.55, 0.54, zPos);
      boomRods.push(rod);
      cylGroup.add(barrel, rod);
    });
    handles.excavatorBoomRods = boomRods;
    cylGroup.position.set(1.25, 1.25, 0);
    registerPart(
      'exc-cylinders',
      cylGroup,
      new THREE.Vector3(0.45, -0.35, 0.65),
      'Cilindros Hidráulicos da Lança',
      'Atuadores de dupla ação operando até 320 bar com amortecimento de fim de curso.',
      swingGroup,
      'boom'
    );
  } else if (modelType === 'haul_truck') {
    const truckRoot = new THREE.Group();
    handles.truckRoot = truckRoot;
    group.add(truckRoot);

    // 1. 4 Massive Mining Tires (with front steerable hubs)
    const wheelsGroup = new THREE.Group();
    const tireGeo = new THREE.CylinderGeometry(0.78, 0.78, 0.52, 28);
    const rimGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.56, 20);
    disposables.push(tireGeo, rimGeo);

    const wheelMeshes: THREE.Object3D[] = [];
    const buildWheel = (x: number, y: number, z: number) => {
      const wheelUnit = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, rubberMat);
      tire.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(rimGeo, paintMat);
      rim.rotation.x = Math.PI / 2;
      wheelUnit.add(tire, rim);
      wheelUnit.position.set(x, y, z);
      wheelMeshes.push(wheelUnit);
      return wheelUnit;
    };

    const rearLeft = buildWheel(-1.35, 0.78, -1.15);
    const rearRight = buildWheel(-1.35, 0.78, 1.15);

    const frontLeftSteer = new THREE.Group();
    frontLeftSteer.position.set(1.35, 0.78, -1.15);
    frontLeftSteer.add(buildWheel(0, 0, 0));

    const frontRightSteer = new THREE.Group();
    frontRightSteer.position.set(1.35, 0.78, 1.15);
    frontRightSteer.add(buildWheel(0, 0, 0));

    handles.frontLeftSteer = frontLeftSteer;
    handles.frontRightSteer = frontRightSteer;
    handles.wheelMeshes = wheelMeshes;

    wheelsGroup.add(rearLeft, rearRight, frontLeftSteer, frontRightSteer);
    registerPart(
      'trk-wheels',
      wheelsGroup,
      new THREE.Vector3(0, -0.45, 0),
      'Rodas, Direção e Freios Banhados a Óleo',
      'Pneus gigantes fora-de-estrada e conjuntos de freio a disco múltiplos com arrefecimento contínuo.',
      truckRoot,
      'steer'
    );

    // 2. Main Chassis Frame
    const chassisGeo = new THREE.BoxGeometry(3.8, 0.45, 1.75);
    disposables.push(chassisGeo);
    const chassis = new THREE.Mesh(chassisGeo, darkSteelMat);
    chassis.position.set(0, 0.92, 0);
    registerPart(
      'trk-chassis',
      chassis,
      new THREE.Vector3(0, 0.1, 0),
      'Chassi Principal e Trem de Força',
      'Longarinas em seção caixa com motor diesel V16/V18 e suspensão hidropneumática.',
      truckRoot
    );

    // 3. Operator Deck & Cab
    const cabGroup = new THREE.Group();
    const deckGeo = new THREE.BoxGeometry(1.3, 0.35, 2.35);
    const cabGeo = new THREE.BoxGeometry(0.95, 0.82, 0.95);
    const winGeo = new THREE.BoxGeometry(0.82, 0.55, 0.98);
    disposables.push(deckGeo, cabGeo, winGeo);
    const deck = new THREE.Mesh(deckGeo, darkSteelMat);
    const cab = new THREE.Mesh(cabGeo, paintMat);
    cab.position.set(0, 0.56, -0.58);
    const win = new THREE.Mesh(winGeo, cabGlassMat);
    win.position.set(0.08, 0.62, -0.58);
    cabGroup.add(deck, cab, win);
    cabGroup.position.set(1.35, 1.5, 0);
    registerPart(
      'trk-cab',
      cabGroup,
      new THREE.Vector3(0.9, 0.65, 0),
      'Convés Superior e Cabine ROPS',
      'Posto de comando com monitoramento eletrônico de carga útil e retardador dinâmico.',
      truckRoot
    );

    // 4. Dump Body Pivot (Báscula)
    const dumpBodyPivot = new THREE.Group();
    dumpBodyPivot.position.set(-1.6, 1.4, 0);
    handles.dumpBodyPivot = dumpBodyPivot;
    truckRoot.add(dumpBodyPivot);

    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-0.7, 0.15);
    bodyShape.lineTo(2.35, 0);
    bodyShape.lineTo(3.4, 0.95);
    bodyShape.lineTo(2.5, 1.15);
    bodyShape.lineTo(-0.5, 1.1);
    bodyShape.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 2.36,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    disposables.push(bodyGeo);
    const dumpBody = new THREE.Mesh(bodyGeo, paintMat);
    dumpBody.position.set(0, 0, -1.18);
    registerPart(
      'trk-dump',
      dumpBody,
      new THREE.Vector3(-0.3, 1.25, 0),
      'Báscula Reforçada de Minério',
      'Caçamba de aço resistente à abrasão com aba protetora sobre a cabine (canopy).',
      dumpBodyPivot,
      'dump'
    );

    // 5. Hoist Cylinders
    const hoistGroup = new THREE.Group();
    const hBarrelGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.95, 16);
    const hRodGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.95, 16);
    disposables.push(hBarrelGeo, hRodGeo);
    const hoistRods: THREE.Mesh[] = [];
    [-0.65, 0.65].forEach((zPos) => {
      const b = new THREE.Mesh(hBarrelGeo, darkSteelMat);
      b.rotation.z = -0.35;
      b.position.set(0, 0, zPos);
      const r = new THREE.Mesh(hRodGeo, chromeMat);
      r.rotation.z = -0.35;
      r.position.set(0.22, 0.55, zPos);
      hoistRods.push(r);
      hoistGroup.add(b, r);
    });
    handles.hoistRods = hoistRods;
    hoistGroup.position.set(-0.15, 1.05, 0);
    registerPart(
      'trk-hoist',
      hoistGroup,
      new THREE.Vector3(0, 0.5, 0.8),
      'Cilindros Telescópicos de Basculamento',
      'Sistema hidráulico de dois estágios para elevação da báscula carregada.',
      truckRoot,
      'dump'
    );
  } else {
    // hydraulic_unit
    const baseGeo = new THREE.BoxGeometry(4.4, 0.24, 2.3);
    disposables.push(baseGeo);
    const basePlate = new THREE.Mesh(baseGeo, darkSteelMat);
    basePlate.position.set(0, 0.12, 0);
    registerPart(
      'hyd-base',
      basePlate,
      new THREE.Vector3(0, -0.45, 0),
      'Base Estrutural do Skid Hidráulico',
      'Chassi de montagem com amortecedores de vibração e dreno coletor de óleo.'
    );

    const pumpGroup = new THREE.Group();
    const pumpBodyGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.05, 24);
    const pumpFlangeGeo = new THREE.CylinderGeometry(0.66, 0.66, 0.18, 24);
    const shaftGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.55, 8);
    disposables.push(pumpBodyGeo, pumpFlangeGeo, shaftGeo);
    const pumpBody = new THREE.Mesh(pumpBodyGeo, darkSteelMat);
    pumpBody.rotation.z = Math.PI / 2;
    const flange = new THREE.Mesh(pumpFlangeGeo, paintMat);
    flange.rotation.z = Math.PI / 2;
    flange.position.set(0.45, 0, 0);
    const shaft = new THREE.Mesh(shaftGeo, chromeMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(-0.7, 0, 0);
    handles.pumpShaft = shaft;
    pumpGroup.add(pumpBody, flange, shaft);
    pumpGroup.position.set(-1.35, 0.85, 0.2);
    registerPart(
      'hyd-pump',
      pumpGroup,
      new THREE.Vector3(-0.95, 0.5, 0),
      'Bomba Axial de Pistões (Vazão Variável)',
      'Regulação eletrônica de placa oscilante (swashplate) com compensador de pressão e potência.'
    );

    const valveGroup = new THREE.Group();
    const blockGeo = new THREE.BoxGeometry(1.35, 0.72, 1.15);
    const coilGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.34, 16);
    const solenoidAMat = copperAccentMat.clone();
    const solenoidBMat = copperAccentMat.clone();
    disposables.push(blockGeo, coilGeo, solenoidAMat, solenoidBMat);
    handles.solenoidAMat = solenoidAMat;
    handles.solenoidBMat = solenoidBMat;
    const block = new THREE.Mesh(blockGeo, chromeMat);
    valveGroup.add(block);
    [-0.35, 0.35].forEach((xOff, idx) => {
      [-0.28, 0.28].forEach((zOff) => {
        const coil = new THREE.Mesh(coilGeo, idx === 0 ? solenoidAMat : solenoidBMat);
        coil.position.set(xOff, 0.5, zOff);
        valveGroup.add(coil);
      });
    });
    valveGroup.position.set(0.25, 0.85, -0.35);
    registerPart(
      'hyd-valves',
      valveGroup,
      new THREE.Vector3(0, 1.0, -0.55),
      'Bloco de Comando e Válvulas Proporcionais',
      'Distribuidor hidráulico de centro fechado com solenoides proporcionais e válvulas de alívio.'
    );

    const cylGroup = new THREE.Group();
    const barrelGeo = new THREE.CylinderGeometry(0.3, 0.3, 1.55, 24);
    const collarGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.22, 24);
    const pistonRodGeo = new THREE.CylinderGeometry(0.16, 0.16, 1.35, 20);
    disposables.push(barrelGeo, collarGeo, pistonRodGeo);
    const barrel = new THREE.Mesh(barrelGeo, paintMat);
    barrel.rotation.z = Math.PI / 2;
    const collar = new THREE.Mesh(collarGeo, darkSteelMat);
    collar.rotation.z = Math.PI / 2;
    collar.position.set(0.7, 0, 0);
    const rod = new THREE.Mesh(pistonRodGeo, chromeMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0.95, 0, 0);
    handles.actuatorRod = rod;
    cylGroup.add(barrel, collar, rod);
    cylGroup.position.set(0.85, 0.65, 0.68);
    registerPart(
      'hyd-cylinder',
      cylGroup,
      new THREE.Vector3(0.85, 0.35, 0.65),
      'Cilindro Atuador de Alta Pressão',
      'Camisa brunida com vedações de poliuretano e haste cromada resistente à corrosão.',
      group,
      'rod'
    );

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.95, 1.15, 0.2),
      new THREE.Vector3(-0.6, 1.55, -0.1),
      new THREE.Vector3(0.15, 1.32, -0.35),
      new THREE.Vector3(0.85, 0.95, 0.55),
    ]);
    const hoseGeo = new THREE.TubeGeometry(curve, 28, 0.065, 12, false);
    const hoseMat = rubberMat.clone();
    disposables.push(hoseGeo, hoseMat);
    handles.hoseMat = hoseMat;
    const hose = new THREE.Mesh(hoseGeo, hoseMat);
    registerPart(
      'hyd-hoses',
      hose,
      new THREE.Vector3(0, 1.3, 0),
      'Mangueiras e Linhas de Alta Pressão (SAE 100R13)',
      'Interligação de descarga da bomba para o pórtico P do bloco principal e linha de avanço.'
    );
  }

  return { group, parts, handles, disposables };
}

function resolveCustomMeshComponentId(
  rawNodeName: string,
  meshIndex: number,
  usedIds: Set<string>,
  existingMeta?: Record<string, Component3DMetadata>
): string {
  const legacyId = `custom-mesh-${meshIndex}`;
  if (existingMeta && Object.prototype.hasOwnProperty.call(existingMeta, legacyId)) {
    usedIds.add(legacyId);
    return legacyId;
  }
  const trimmed = rawNodeName.trim();
  const isGeneric = !trimmed || /^mesh([_-]?\d+)?$/i.test(trimmed) || /^object([_-]?\d+)?$/i.test(trimmed);
  if (!isGeneric) {
    const slug = trimmed
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (slug) {
      let candidate = `glb-${slug}`;
      let suffix = 2;
      while (usedIds.has(candidate)) {
        candidate = `glb-${slug}-${suffix++}`;
      }
      usedIds.add(candidate);
      return candidate;
    }
  }
  let fallback = legacyId;
  let seq = meshIndex;
  while (usedIds.has(fallback)) {
    fallback = `custom-mesh-${++seq}`;
  }
  usedIds.add(fallback);
  return fallback;
}

function normalizeAndRegisterLoadedModel(
  root: THREE.Object3D,
  assetName: string,
  parts: ExplodablePart[],
  handles: RigHandles,
  disposables: Array<{ dispose: () => void }>,
  optimizeTextures = false,
  existingMeta?: Record<string, Component3DMetadata>
) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const hasValidDims =
    !box.isEmpty() &&
    Number.isFinite(size.x) &&
    Number.isFinite(size.y) &&
    Number.isFinite(size.z) &&
    Math.max(size.x, size.y, size.z) > 0;

  if (hasValidDims) {
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetScale = 3.8 / maxDim;
    root.scale.multiplyScalar(targetScale);
  }

  root.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(root);
  if (!scaledBox.isEmpty() && Number.isFinite(scaledBox.min.y)) {
    const center = scaledBox.getCenter(new THREE.Vector3());
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= scaledBox.min.y;
  }

  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(wrapper);
  const finalSphere = new THREE.Sphere();
  if (!finalBox.isEmpty()) {
    finalBox.getBoundingSphere(finalSphere);
    const c = finalBox.getCenter(new THREE.Vector3());
    handles.modelCenter = [
      Number.isFinite(c.x) ? c.x : 0,
      Number.isFinite(c.y) ? c.y : 1.0,
      Number.isFinite(c.z) ? c.z : 0,
    ];
    handles.modelRadius = Number.isFinite(finalSphere.radius) && finalSphere.radius > 0.2 ? finalSphere.radius : 2.6;
  } else {
    handles.modelCenter = [0, 1.0, 0];
    handles.modelRadius = 2.6;
  }

  handles.customRoot = wrapper;
  handles.customBasePos = wrapper.position.clone();

  const downscaleTextureIfNeeded = (tex: THREE.Texture | null | undefined, isColorTex = false) => {
    if (!tex) return;
    if (isColorTex && tex.colorSpace !== THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
    }
    if (!optimizeTextures || !tex.image) return;
    const img = tex.image as { width?: number; height?: number };
    const w = img.width || 0;
    const h = img.height || 0;
    if (Math.max(w, h) <= 1024) return;
    try {
      const scale = 1024 / Math.max(w, h);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(64, Math.round(w * scale));
      canvas.height = Math.max(64, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(tex.image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
        tex.image = canvas;
        tex.needsUpdate = true;
      }
    } catch {
      // ignore cross-origin or non-canvas textures
    }
  };

  let meshIndex = 0;
  const usedComponentIds = new Set<string>();
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      if (m.geometry) {
        if (!m.geometry.attributes?.normal) {
          m.geometry.computeVertexNormals();
        }
        m.geometry.computeBoundingBox();
        m.geometry.computeBoundingSphere();
      }
      m.castShadow = true;
      m.receiveShadow = true;
      const idx = meshIndex++;
      const rawNodeName = (m.name || m.parent?.name || '').trim();
      const componentId = resolveCustomMeshComponentId(rawNodeName, idx, usedComponentIds, existingMeta);
      const partLabel = rawNodeName || `${assetName} — Componente ${idx + 1}`;
      m.userData.componentId = componentId;
      m.userData.rawNodeName = rawNodeName || partLabel;
      m.userData.partTitle = partLabel;
      m.userData.partSpec =
        'Subconjunto carregado do arquivo 3D. Use o Modo Inspeção para registrar especificações técnicas ou vincular arquivos.';
      m.userData.implementKey = 'custom';

      const cloneMat = (mat: THREE.Material) => {
        const cloned = mat.clone();
        const std = cloned as THREE.MeshStandardMaterial;
        cloned.userData.__baseTransparent = Boolean(cloned.transparent);
        cloned.userData.__baseOpacity = typeof cloned.opacity === 'number' ? cloned.opacity : 1;
        cloned.userData.__baseDepthWrite = cloned.depthWrite !== false;
        cloned.userData.__baseEmissive = std.emissive ? std.emissive.getHex() : 0x000000;
        cloned.userData.__baseEmissiveIntensity =
          typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 0;
        if (typeof std.envMapIntensity === 'number') {
          std.envMapIntensity = Math.max(std.envMapIntensity, 1.08);
        }
        downscaleTextureIfNeeded(std.map, true);
        downscaleTextureIfNeeded(std.emissiveMap, true);
        downscaleTextureIfNeeded(std.normalMap, false);
        downscaleTextureIfNeeded(std.roughnessMap, false);
        downscaleTextureIfNeeded(std.metalnessMap, false);
        cloned.needsUpdate = true;
        disposables.push(cloned);
        return cloned;
      };

      if (Array.isArray(m.material)) {
        m.material = m.material.map(cloneMat);
      } else if (m.material) {
        m.material = cloneMat(m.material);
      }

      const b = new THREE.Box3().setFromObject(m);
      const wc = b.isEmpty() ? new THREE.Vector3(0, 1, 0) : b.getCenter(new THREE.Vector3());
      const isSkinned = Boolean((m as THREE.SkinnedMesh).isSkinnedMesh);
      const dir = new THREE.Vector3(0, 0, 0);
      if (!isSkinned) {
        dir.copy(wc);
        dir.y = Math.max(0.25, dir.y);
        if (dir.lengthSq() < 0.01) dir.set(0, 0.6, 0);
        dir.normalize().multiplyScalar(0.8);
      }

      parts.push({
        componentId,
        mesh: m,
        basePos: m.position.clone(),
        explodeOffset: dir,
        partTitle: partLabel,
        partSpec: m.userData.partSpec,
        worldCenter: [wc.x, wc.y, wc.z],
      });
    }
  });

  return wrapper;
}

// Studio Environment Map (RoomEnvironment + PMREMGenerator) inside R3F
const StudioEnvironment: React.FC = () => {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();
    return () => {
      if (scene.environment === envRT.texture) {
        scene.environment = null;
      }
      envRT.dispose();
    };
  }, [gl, scene]);
  return null;
};

// Floor Grid + Soft Radial Contact Shadow + Attached Reference Image Display Board
const StudioStage: React.FC<{
  activeTextureImageUrl?: string | null;
  suppressDefaultBoard?: boolean;
  hideFloorGrid?: boolean;
  onSelectBoard: () => void;
}> = ({ activeTextureImageUrl, suppressDefaultBoard, hideFloorGrid, onSelectBoard }) => {
  const { gl } = useThree();
  const [boardTex, setBoardTex] = useState<THREE.Texture | null>(null);
  const boardTexRef = useRef<THREE.Texture | null>(null);

  const maxAniso = useMemo(() => gl.capabilities.getMaxAnisotropy(), [gl]);
  const floorTex = useMemo(() => createFloorGridTexture(maxAniso), [maxAniso]);
  const shadowTex = useMemo(() => createProceduralShadowTexture(), []);

  useEffect(() => {
    return () => {
      floorTex.dispose();
      shadowTex.dispose();
    };
  }, [floorTex, shadowTex]);

  useEffect(() => {
    let cancelled = false;

    const disposeCurrentBoardTex = () => {
      if (boardTexRef.current) {
        boardTexRef.current.dispose();
        boardTexRef.current = null;
      }
    };

    if (!activeTextureImageUrl || suppressDefaultBoard) {
      disposeCurrentBoardTex();
      setBoardTex(null);
      return;
    }

    const loader = new THREE.TextureLoader();
    loader.load(
      activeTextureImageUrl,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAniso;
        disposeCurrentBoardTex();
        boardTexRef.current = tex;
        setBoardTex(tex);
      },
      undefined,
      () => {
        if (!cancelled) {
          disposeCurrentBoardTex();
          setBoardTex(null);
        }
      }
    );

    return () => {
      cancelled = true;
      disposeCurrentBoardTex();
    };
  }, [activeTextureImageUrl, suppressDefaultBoard, maxAniso]);

  return (
    <group>
      {/* Procedural Grid Floor (hidden in AR / Photo background mode unless alignment grid is toggled on) */}
      {!hideFloorGrid && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          userData={{ nonInteractiveStage: true }}
        >
          <planeGeometry args={[48, 48]} />
          <meshStandardMaterial map={floorTex} roughness={0.85} metalness={0.12} />
        </mesh>
      )}

      {/* Radial Contact Shadow Grounding */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, 0]}
        userData={{ nonInteractiveStage: true }}
      >
        <planeGeometry args={[7.2, 5.6]} />
        <meshBasicMaterial
          map={shadowTex}
          transparent
          depthWrite={false}
          opacity={hideFloorGrid ? 0.44 : 0.55}
        />
      </mesh>

      {/* Attached Image / AI 3D Render Reference Display Board */}
      {boardTex && !suppressDefaultBoard && (
        <group position={[-0.2, 1.58, -3.15]}>
          <mesh castShadow>
            <boxGeometry args={[3.25, 2.25, 0.1]} />
            <meshStandardMaterial color={0x202a36} roughness={0.42} metalness={0.72} />
          </mesh>
          <mesh
            position={[0, 0, 0.056]}
            onClick={(e) => {
              e.stopPropagation();
              onSelectBoard();
            }}
          >
            <planeGeometry args={[3.0, 2.02]} />
            <meshStandardMaterial map={boardTex} color={0xffffff} roughness={0.35} metalness={0.08} />
          </mesh>
          <mesh position={[-1.1, -0.82, 0]}>
            <cylinderGeometry args={[0.06, 0.06, 1.5, 12]} />
            <meshStandardMaterial color={0x202a36} roughness={0.42} metalness={0.72} />
          </mesh>
          <mesh position={[1.1, -0.82, 0]}>
            <cylinderGeometry args={[0.06, 0.06, 1.5, 12]} />
            <meshStandardMaterial color={0x202a36} roughness={0.42} metalness={0.72} />
          </mesh>
        </group>
      )}
    </group>
  );
};

// User-Placed Interactive Image inside the 3D Scenario
const Scene3DImagePlane: React.FC<{
  item: Scene3DImageItem;
  isSelected: boolean;
  onSelect: (item: Scene3DImageItem) => void;
}> = ({ item, isSelected, onSelect }) => {
  const { gl } = useThree();
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const [aspect, setAspect] = useState(1.5);
  const texRef = useRef<THREE.Texture | null>(null);
  const maxAniso = useMemo(() => gl.capabilities.getMaxAnisotropy(), [gl]);

  useEffect(() => {
    let cancelled = false;

    const cleanupTex = () => {
      if (texRef.current) {
        texRef.current.dispose();
        texRef.current = null;
      }
    };

    if (!item.imageUrl) {
      cleanupTex();
      setTex(null);
      return;
    }

    const loader = new THREE.TextureLoader();
    loader.load(
      item.imageUrl,
      (loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.anisotropy = maxAniso;
        const img = loaded.image as { width?: number; height?: number } | undefined;
        if (img && img.width && img.height) {
          const ratio = THREE.MathUtils.clamp(img.width / img.height, 0.45, 2.5);
          setAspect(ratio);
        }
        cleanupTex();
        texRef.current = loaded;
        setTex(loaded);
      },
      undefined,
      () => {
        if (!cancelled) {
          cleanupTex();
          setTex(null);
        }
      }
    );

    return () => {
      cancelled = true;
      cleanupTex();
    };
  }, [item.imageUrl, maxAniso]);

  if (!item.visible || !tex) return null;

  const baseHeight = item.placement === 'backdrop' ? 2.4 : item.placement === 'floor' ? 2.0 : 1.7;
  const w = baseHeight * aspect;
  const h = baseHeight;
  const posX = item.position[0];
  const posY = item.placement === 'floor' ? Math.max(0.035, item.position[1]) : item.position[1];
  const posZ = item.position[2];
  const opacity = THREE.MathUtils.clamp(item.opacity ?? 1, 0.2, 1);
  const frameColor = isSelected ? 0xf28c28 : 0x202a36;

  if (item.placement === 'floor') {
    return (
      <group
        position={[posX, posY, posZ]}
        rotation={[-Math.PI / 2, 0, item.rotationY]}
        scale={[item.scale, item.scale, item.scale]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item);
        }}
      >
        <mesh position={[0, 0, -0.01]}>
          <planeGeometry args={[w + 0.14, h + 0.14]} />
          <meshStandardMaterial
            color={frameColor}
            roughness={0.55}
            metalness={0.5}
            polygonOffset
            polygonOffsetFactor={1}
          />
        </mesh>
        <mesh>
          <planeGeometry args={[w, h]} />
          <meshStandardMaterial
            map={tex}
            color={0xffffff}
            roughness={0.45}
            metalness={0.05}
            transparent={opacity < 0.99}
            opacity={opacity}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      </group>
    );
  }

  return (
    <group
      position={[posX, posY, posZ]}
      rotation={[0, item.rotationY, 0]}
      scale={[item.scale, item.scale, item.scale]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(item);
      }}
    >
      {/* Frame Backing */}
      <mesh castShadow>
        <boxGeometry args={[w + 0.18, h + 0.18, 0.08]} />
        <meshStandardMaterial
          color={frameColor}
          roughness={0.4}
          metalness={0.72}
          emissive={isSelected ? 0xf28c28 : 0x000000}
          emissiveIntensity={isSelected ? 0.25 : 0}
        />
      </mesh>

      {/* Front Image Plane */}
      <mesh position={[0, 0, 0.045]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial
          map={tex}
          color={0xffffff}
          roughness={0.35}
          metalness={0.06}
          transparent={opacity < 0.99}
          opacity={opacity}
        />
      </mesh>

      {/* Back Image Plane for floating panels */}
      {item.placement === 'floating' && (
        <mesh position={[0, 0, -0.045]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[w, h]} />
          <meshStandardMaterial
            map={tex}
            color={0xffffff}
            roughness={0.35}
            metalness={0.06}
            transparent={opacity < 0.99}
            opacity={opacity}
          />
        </mesh>
      )}

      {/* Support Legs for Floor Stand */}
      {item.placement === 'stand' && posY > 0.45 && (
        <>
          <mesh position={[-w * 0.34, -posY * 0.5, 0]}>
            <cylinderGeometry args={[0.045, 0.055, Math.max(0.2, posY), 10]} />
            <meshStandardMaterial color={0x202a36} roughness={0.45} metalness={0.72} />
          </mesh>
          <mesh position={[w * 0.34, -posY * 0.5, 0]}>
            <cylinderGeometry args={[0.045, 0.055, Math.max(0.2, posY), 10]} />
            <meshStandardMaterial color={0x202a36} roughness={0.45} metalness={0.72} />
          </mesh>
        </>
      )}
    </group>
  );
};

interface SceneRigProps {
  modelType: MiningModel3DType;
  modelName: string;
  activeAsset?: Model3DAsset | null;
  activeTextureImageUrl?: string | null;
  scene3DImages: Scene3DImageItem[];
  selectedSceneImageId: string | null;
  isSoftwareGl: boolean;
  transparentBg: boolean;
  showArFloorGrid: boolean;
  arModelScale: number;
  arOffsetY: number;
  interactionMode: 'orbit' | 'manipulate';
  explodeRef: React.MutableRefObject<number>;
  kinematicsRef: React.MutableRefObject<KinematicsTarget>;
  cameraPresetRef: React.MutableRefObject<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>;
  zoomDeltaRef: React.MutableRefObject<number>;
  orbitRotateDeltaRef: React.MutableRefObject<{ azimuth: number; polar: number }>;
  orbitControlsRef: React.MutableRefObject<OrbitControlsImpl | null>;
  selectedCustomPartRef: React.MutableRefObject<{
    mesh: THREE.Object3D;
    baseRotZ: number;
    basePosY: number;
  } | null>;
  componentsMeta?: Record<string, Component3DMetadata>;
  annotations: Annotation3DItem[];
  faultMarkers: FaultSimulationCase[];
  activeScenario?: Scenario3DConfig | null;
  selectedComponentId?: string | null;
  selectedAnnotationId?: string | null;
  hoveredAnnotationId?: string | null;
  canTransformAnnotations?: boolean;
  transformMode?: AnnotationTransformMode;
  onDraggingTransformChange?: (dragging: boolean) => void;
  onTransformAnnotationEnd?: (
    annId: string,
    pos: [number, number, number],
    rot: [number, number, number],
    scaleVec: [number, number, number],
    localOffset?: [number, number, number]
  ) => void;
  raycastBridgeRef?: React.MutableRefObject<
    ((ndcX: number, ndcY: number) => {
      annotationId?: string;
      componentId?: string;
      worldPoint?: [number, number, number];
    }) | null
  >;
  xrayMode: boolean;
  optimizeTextures: boolean;
  placementAnnotationDraft?: {
    active: boolean;
    type: Annotation3DType;
    text: string;
    color: string;
  };
  focusComponentRef: React.MutableRefObject<((componentId: string) => void) | null>;
  exportGlbRef: React.MutableRefObject<(() => Promise<void>) | null>;
  onComponentsDetected?: (list: DetectedComponentInfo[]) => void;
  onSelectPart: (
    title: string,
    spec: string,
    implementKey?: ImplementDragKey,
    mesh?: THREE.Object3D,
    componentId?: string,
    detectedMeta?: DetectedComponentInfo
  ) => void;
  onPlaceAnnotationAtPoint?: (
    point: [number, number, number],
    componentId?: string,
    componentName?: string
  ) => void;
  onSelectAnnotation?: (ann: Annotation3DItem) => void;
  onSelectSceneImage: (item: Scene3DImageItem) => void;
  onSyncKinematicsUi: (next: KinematicsTarget) => void;
  onStartDirectImplementDrag: (implementKey: ImplementDragKey, clientX: number, clientY: number) => void;
  onCustomLoadState: (state: {
    loading: boolean;
    progress: number | null;
    stage: string;
    error: string | null;
    hasAnim: boolean;
  }) => void;
  onCaptureRef: React.MutableRefObject<(() => string | null) | null>;
  onGlReady?: (gl: THREE.WebGLRenderer) => void;
  loadRetryKey?: number;
  isolatedPartId?: string | null;
  hiddenPartIds?: string[];
  onInvalidateRef?: React.MutableRefObject<(() => void) | null>;
  onAssetCachedOffline?: (assetId: string) => void;
  onWebglContextChange?: (lost: boolean) => void;
  onDoubleTapPart?: (componentId?: string) => void;
  activeAppId?: string;
  emptyScene?: boolean;
  onSingleMeshDetected?: (isSingleMesh: boolean) => void;
  onModelBoundsChange?: (bounds: { center: [number, number, number]; radius: number }) => void;
  modelBoundsRef?: React.MutableRefObject<{ center: [number, number, number]; radius: number }>;
}

const MiningEquipmentScene: React.FC<SceneRigProps> = ({
  modelType,
  modelName,
  activeAsset,
  activeTextureImageUrl,
  scene3DImages,
  selectedSceneImageId,
  isSoftwareGl,
  transparentBg,
  showArFloorGrid,
  arModelScale,
  arOffsetY,
  interactionMode,
  explodeRef,
  kinematicsRef,
  cameraPresetRef,
  zoomDeltaRef,
  orbitRotateDeltaRef,
  orbitControlsRef,
  selectedCustomPartRef,
  componentsMeta,
  annotations,
  faultMarkers,
  activeScenario,
  selectedComponentId,
  selectedAnnotationId,
  hoveredAnnotationId,
  canTransformAnnotations,
  transformMode,
  onDraggingTransformChange,
  onTransformAnnotationEnd,
  raycastBridgeRef,
  xrayMode,
  optimizeTextures,
  placementAnnotationDraft,
  focusComponentRef,
  exportGlbRef,
  onComponentsDetected,
  onSelectPart,
  onPlaceAnnotationAtPoint,
  onSelectAnnotation,
  onSelectSceneImage,
  onSyncKinematicsUi,
  onStartDirectImplementDrag,
  onCustomLoadState,
  onCaptureRef,
  onGlReady,
  loadRetryKey = 0,
  isolatedPartId = null,
  hiddenPartIds = [],
  onInvalidateRef,
  onAssetCachedOffline,
  onWebglContextChange,
  onDoubleTapPart,
  activeAppId,
  emptyScene = false,
  onSingleMeshDetected,
  onModelBoundsChange,
  modelBoundsRef,
}) => {
  const { gl, scene, camera, invalidate } = useThree();
  const rootGroupRef = useRef<THREE.Group | null>(null);
  const partsRef = useRef<ExplodablePart[]>([]);
  const partMeshLookupRef = useRef<Record<string, THREE.Object3D>>({});
  const handlesRef = useRef<RigHandles>({});
  const cycleClockRef = useRef(0);
  const componentsMetaRef = useRef(componentsMeta);
  const offsetsDirtyRef = useRef(true);
  const documentHiddenRef = useRef(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const pointerDownMetaRef = useRef<{
    pos: TapPoint;
    at: number;
    multiTouch: boolean;
    pointerId: number;
  } | null>(null);
  const activePointerIdsRef = useRef<Set<number>>(new Set());
  const lastTapMetaRef = useRef<{ time: number; pos: TapPoint | null }>({ time: 0, pos: null });
  const [componentCenters, setComponentCenters] = useState<Record<string, [number, number, number]>>({});

  useEffect(() => {
    componentsMetaRef.current = componentsMeta;
    offsetsDirtyRef.current = true;
    invalidate();
  }, [componentsMeta, invalidate]);

  useEffect(() => {
    onGlReady?.(gl);
    if (onInvalidateRef) {
      onInvalidateRef.current = () => invalidate();
    }
    const canvas = gl.domElement;
    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      onWebglContextChange?.(true);
    };
    const handleContextRestored = () => {
      onWebglContextChange?.(false);
      invalidate();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      if (onInvalidateRef) {
        onInvalidateRef.current = null;
      }
    };
  }, [gl, onGlReady, onInvalidateRef, onWebglContextChange, invalidate]);

  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      documentHiddenRef.current = hidden;
      if (!hidden) {
        invalidate();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [invalidate]);

  // Smooth kinematic interpolators
  const smoothRef = useRef({
    explode: 0,
    swing: 0,
    boom: 0,
    stick: 0,
    bucket: 0,
    blade: 0,
    track: 0,
    dump: 0,
    steer: 0,
    drive: 0,
    rod: 0,
    customYaw: 0,
    customPitch: 0,
    customLift: 0,
    customPartRotZ: 0,
    customPartLiftY: 0,
  });

  const isCustomFileAsset = Boolean(
    activeAsset &&
      (activeAsset.sourceKind === 'glb' ||
        activeAsset.sourceKind === 'gltf' ||
        activeAsset.sourceKind === 'stl' ||
        activeAsset.sourceKind === 'obj') &&
      (activeAsset.fileDataUrl || activeAsset.fileServerUrl || activeAsset.hasLocalBlob)
  );

  // Toggle Studio / Scenario opaque background vs Transparent AR / Photo background cleanly
  useEffect(() => {
    if (transparentBg) {
      scene.background = null;
      scene.fog = null;
      gl.setClearColor(0x000000, 0);
      gl.setClearAlpha(0);
    } else {
      const preset = activeScenario ? SCENARIO_PRESET_INFO[activeScenario.preset] : null;
      const bgHex = preset?.bgColor || '#101B2D';
      const fogHex = preset?.fogColor || '#101B2D';
      scene.background = new THREE.Color(bgHex);
      scene.fog = new THREE.FogExp2(fogHex, 0.036);
      gl.setClearColor(bgHex, 1);
      gl.setClearAlpha(1);
    }
  }, [transparentBg, activeScenario, scene, gl]);

  // Register screenshot capture, component camera focus & GLB export callbacks
  useEffect(() => {
    onCaptureRef.current = () => {
      gl.render(scene, camera);
      try {
        return gl.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    };
    focusComponentRef.current = (componentId: string) => {
      const part = partsRef.current.find((p) => p.componentId === componentId);
      if (!part) return;
      part.mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(part.mesh);
      const center = box.isEmpty()
        ? new THREE.Vector3(...part.worldCenter)
        : box.getCenter(new THREE.Vector3());
      const size = box.isEmpty() ? new THREE.Vector3(1, 1, 1) : box.getSize(new THREE.Vector3());
      const radius = Math.max(size.length() * 1.15, 2.6);
      cameraPresetRef.current = {
        pos: new THREE.Vector3(center.x + radius * 0.85, center.y + radius * 0.55, center.z + radius * 0.9),
        target: center.clone(),
      };
    };
    exportGlbRef.current = async () => {
      if (!rootGroupRef.current) {
        throw new Error('Cena 3D vazia para exportação.');
      }
      const exporter = new GLTFExporter();
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        exporter.parse(
          rootGroupRef.current!,
          (result) => {
            if (result instanceof ArrayBuffer) {
              resolve(result);
            } else {
              const json = JSON.stringify(result);
              resolve(new TextEncoder().encode(json).buffer);
            }
          },
          (err) => reject(err instanceof Error ? err : new Error('Falha ao exportar GLB.')),
          { binary: true }
        );
      });
      const blob = new Blob([buffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${modelName.replace(/[^a-z0-9_-]/gi, '_')}_Training_3D.glb`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    return () => {
      onCaptureRef.current = null;
      focusComponentRef.current = null;
      exportGlbRef.current = null;
    };
  }, [gl, scene, camera, modelName, onCaptureRef, focusComponentRef, exportGlbRef, cameraPresetRef]);

  // Apply component-level visibility (isolated / hidden), opacity, X-ray, highlight & fault tint
  const applyVisualOverrides = React.useCallback(() => {
    const parts = partsRef.current;
    if (!parts.length) return;
    const faultIds = new Set(
      (faultMarkers || [])
        .filter((f) => f.showVisualIndicator !== false)
        .map((f) => f.componentId)
    );
    const localHiddenSet = new Set(hiddenPartIds || []);

    for (const part of parts) {
      const meta = componentsMeta?.[part.componentId];
      const hiddenByMeta = meta?.hidden === true;
      const hiddenByLocal = localHiddenSet.has(part.componentId);
      const hiddenByIsolation = Boolean(isolatedPartId && part.componentId !== isolatedPartId);
      part.mesh.visible = !hiddenByMeta && !hiddenByLocal && !hiddenByIsolation;

      const isSelected = part.componentId === selectedComponentId;
      const isFaulted = faultIds.has(part.componentId);
      const userOpacity = typeof meta?.opacity === 'number' ? meta.opacity : 1;
      const targetOpacity = xrayMode ? (isSelected ? 1 : Math.min(userOpacity, 0.24)) : userOpacity;

      part.mesh.traverse((child) => {
        const m = child as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          const baseOpacity =
            typeof mat.userData.__baseOpacity === 'number' ? mat.userData.__baseOpacity : 1;
          const baseTransparent = Boolean(mat.userData.__baseTransparent);
          const baseDepthWrite = mat.userData.__baseDepthWrite !== false;
          const finalOpacity = THREE.MathUtils.clamp(baseOpacity * targetOpacity, 0.08, 1);
          mat.transparent = finalOpacity < 0.99 || baseTransparent;
          mat.opacity = finalOpacity;
          mat.depthWrite = finalOpacity < 0.99 ? false : baseDepthWrite;

          const std = mat as THREE.MeshStandardMaterial;
          if (std.emissive) {
            if (isSelected) {
              std.emissive.setHex(0xf28c28);
              std.emissiveIntensity = 0.55;
            } else if (isFaulted) {
              std.emissive.setHex(0xef4444);
              std.emissiveIntensity = 0.35;
            } else {
              const baseHex =
                typeof mat.userData.__baseEmissive === 'number' ? mat.userData.__baseEmissive : 0;
              const baseInt =
                typeof mat.userData.__baseEmissiveIntensity === 'number'
                  ? mat.userData.__baseEmissiveIntensity
                  : 0;
              std.emissive.setHex(baseHex);
              std.emissiveIntensity = baseInt;
            }
          }
          mat.needsUpdate = true;
        }
      });
    }
    invalidate();
  }, [componentsMeta, selectedComponentId, xrayMode, faultMarkers, isolatedPartId, hiddenPartIds, invalidate]);

  useEffect(() => {
    applyVisualOverrides();
  }, [applyVisualOverrides]);

  // Register 3D raycast bridge for hand-tracking pointer selection (nearest visible hit only; never pierce occluders)
  useEffect(() => {
    if (!raycastBridgeRef) return;
    raycastBridgeRef.current = (ndcX: number, ndcY: number) => {
      _rayNdc.set(ndcX, ndcY);
      _raycaster.setFromCamera(_rayNdc, camera);
      const hits = _raycaster.intersectObjects(scene.children, true);
      const resolved = resolveNearestVisible3DHit(hits);
      return {
        annotationId: resolved.annotationId,
        componentId: resolved.componentId,
        partTitle: resolved.partTitle,
        partSpec: resolved.partSpec,
        worldPoint: resolved.worldPoint,
      };
    };
    return () => {
      raycastBridgeRef.current = null;
    };
  }, [raycastBridgeRef, camera, scene]);

  const publishDetectedParts = (parts: ExplodablePart[]) => {
    const centers: Record<string, [number, number, number]> = {};
    const meshLookup: Record<string, THREE.Object3D> = {};
    const list: DetectedComponentInfo[] = parts.map((p) => {
      centers[p.componentId] = p.worldCenter;
      meshLookup[p.componentId] = p.mesh;
      return {
        componentId: p.componentId,
        name: p.partTitle,
        defaultSpec: p.partSpec,
        worldCenter: p.worldCenter,
        nodeName: typeof p.mesh.userData?.rawNodeName === 'string' ? p.mesh.userData.rawNodeName : undefined,
      };
    });
    partMeshLookupRef.current = meshLookup;
    setComponentCenters(centers);
    onComponentsDetected?.(list);
  };

  // Build procedural rig OR parse custom 3D file (.glb / .gltf / .stl / .obj) safely with AbortController & CacheStorage
  useEffect(() => {
    const container = rootGroupRef.current;
    if (!container) return;

    let cancelled = false;
    const abortController = new AbortController();
    const disposables: Array<{ dispose: () => void }> = [];
    container.clear();
    partsRef.current = [];
    handlesRef.current = {};
    selectedCustomPartRef.current = null;
    offsetsDirtyRef.current = true;
    onCustomLoadState({ loading: false, progress: null, stage: '', error: null, hasAnim: false });

    // Reset smooth interpolators
    smoothRef.current = {
      explode: 0,
      swing: 0,
      boom: 0,
      stick: 0,
      bucket: 0,
      blade: 0,
      track: 0,
      dump: 0,
      steer: 0,
      drive: 0,
      rod: 0,
      customYaw: 0,
      customPitch: 0,
      customLift: 0,
      customPartRotZ: 0,
      customPartLiftY: 0,
    };

    const syncBoundsAndFrame = (customModelLoaded: boolean) => {
      container.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(container);
      const s = new THREE.Sphere();
      if (!b.isEmpty()) {
        b.getBoundingSphere(s);
        const c = b.getCenter(new THREE.Vector3());
        const center: [number, number, number] = [
          Number.isFinite(c.x) ? Number(c.x.toFixed(2)) : 0,
          Number.isFinite(c.y) ? Number(c.y.toFixed(2)) : 1.0,
          Number.isFinite(c.z) ? Number(c.z.toFixed(2)) : 0,
        ];
        const radius = Number.isFinite(s.radius) && s.radius > 0.35 ? s.radius : 2.8;
        onModelBoundsChange?.({ center, radius });
        if (customModelLoaded) {
          const dist = Math.max(4.4, radius * 2.5);
          const pose = computeCameraPresetPose('iso', center, dist);
          cameraPresetRef.current = {
            pos: new THREE.Vector3(...pose.position),
            target: new THREE.Vector3(...pose.target),
          };
        }
      } else {
        onModelBoundsChange?.({ center: INITIAL_ORBIT_TARGET, radius: 2.8 });
      }
    };

    if (emptyScene) {
      publishDetectedParts([]);
      onSingleMeshDetected?.(false);
      onModelBoundsChange?.({ center: INITIAL_ORBIT_TARGET, radius: 2.8 });
      invalidate();
      return;
    }

    if (!isCustomFileAsset) {
      onSingleMeshDetected?.(false);
      const effectiveType: MiningModel3DType = activeAsset?.aiDetectedKind || modelType;
      const assembly = buildCompositeMiningAssembly(effectiveType, isSoftwareGl);
      container.add(assembly.group);
      partsRef.current = assembly.parts;
      handlesRef.current = assembly.handles;
      disposables.push(...assembly.disposables);
      publishDetectedParts(assembly.parts);
      syncBoundsAndFrame(false);
      applyVisualOverrides();
    } else if (activeAsset) {
      onCustomLoadState({
        loading: true,
        progress: 5,
        stage: 'Lendo arquivo 3D...',
        error: null,
        hasAnim: false,
      });
      const kind = activeAsset.sourceKind;

      const loadAssetBuffer = async (): Promise<ArrayBuffer> => {
        const local = await getBinary3DAssetLocal(activeAsset.id).catch(() => null);
        if (local?.blob && local.blob.size > 0) {
          onAssetCachedOffline?.(activeAsset.id);
          onCustomLoadState({
            loading: true,
            progress: 72,
            stage: 'Carregando modelo 3D local (IndexedDB)...',
            error: null,
            hasAnim: false,
          });
          return local.blob.arrayBuffer();
        }

        const cacheStorageHit = await get3DModelFromCacheStorage(activeAsset.id).catch(() => null);
        if (cacheStorageHit?.blob && cacheStorageHit.blob.size > 0) {
          const buf = await cacheStorageHit.blob.arrayBuffer();
          saveBinary3DAssetLocal({
            id: activeAsset.id,
            fileName: cacheStorageHit.fileName,
            mimeType: cacheStorageHit.mimeType,
            size: cacheStorageHit.blob.size,
            blob: cacheStorageHit.blob,
            savedAt: new Date().toISOString(),
          }).catch(() => undefined);
          onAssetCachedOffline?.(activeAsset.id);
          onCustomLoadState({
            loading: true,
            progress: 72,
            stage: 'Carregando modelo 3D em cache offline...',
            error: null,
            hasAnim: false,
          });
          return buf;
        }

        const rawSourceUrl = activeAsset.fileServerUrl || activeAsset.fileDataUrl;
        if (!rawSourceUrl) {
          throw new Error('Arquivo 3D não encontrado no armazenamento local nem no servidor.');
        }
        const sourceUrl = buildAppAssetUrl(rawSourceUrl, activeAppId);
        const response = await fetch(sourceUrl, {
          signal: abortController.signal,
          credentials: 'include',
        });
        if (!response.ok) {
          throw new Error(`Falha ao baixar modelo 3D (HTTP ${response.status}).`);
        }
        const total = Number(response.headers.get('content-length') || activeAsset.fileSize || 0);
        let resultBuffer: ArrayBuffer;
        if (response.body && total > 0 && !sourceUrl.startsWith('data:')) {
          const reader = response.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (cancelled) return new ArrayBuffer(0);
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              const pct = Math.min(88, Math.max(8, Math.round((received / total) * 85)));
              onCustomLoadState({
                loading: true,
                progress: pct,
                stage: `Transferindo modelo 3D (${(received / (1024 * 1024)).toFixed(1)} MB)...`,
                error: null,
                hasAnim: false,
              });
            }
          }
          const combined = new Uint8Array(received);
          let offset = 0;
          for (const chunk of chunks) {
            combined.set(chunk, offset);
            offset += chunk.byteLength;
          }
          resultBuffer = combined.buffer;
        } else {
          onCustomLoadState({
            loading: true,
            progress: 65,
            stage: 'Preparando geometria 3D...',
            error: null,
            hasAnim: false,
          });
          resultBuffer = await response.arrayBuffer();
        }

        if (kind === 'glb') {
          const hdr = inspectGlbBinaryHeader(resultBuffer);
          if (!hdr.valid) {
            throw new Error(hdr.error || 'Arquivo GLB inválido recebido do servidor.');
          }
        } else if (kind === 'gltf') {
          const gltfCheck = inspectGltfJson(new TextDecoder().decode(resultBuffer));
          if (!gltfCheck.valid) {
            throw new Error(gltfCheck.error || 'Arquivo GLTF inválido recebido do servidor.');
          }
        }

        // Cache validated remote 3D binary automatically in IndexedDB + Cache Storage for offline field use
        if (!cancelled && resultBuffer.byteLength > 0) {
          const mimeType =
            kind === 'glb'
              ? 'model/gltf-binary'
              : kind === 'gltf'
              ? 'model/gltf+json'
              : 'application/octet-stream';
          const cachedBlob = new Blob([resultBuffer], { type: mimeType });
          const fileName = activeAsset.fileName || `${activeAsset.name}.${kind}`;
          Promise.all([
            saveBinary3DAssetLocal({
              id: activeAsset.id,
              fileName,
              mimeType,
              size: resultBuffer.byteLength,
              blob: cachedBlob,
              savedAt: new Date().toISOString(),
            }),
            save3DModelToCacheStorage({
              id: activeAsset.id,
              fileName,
              mimeType,
              blob: cachedBlob,
            }),
          ])
            .then(() => {
              if (!cancelled) onAssetCachedOffline?.(activeAsset.id);
            })
            .catch(() => undefined);
        }

        return resultBuffer;
      };

      let activeDracoLoader: DRACOLoader | null = null;

      (async () => {
        try {
          const buffer = await loadAssetBuffer();
          if (cancelled || !rootGroupRef.current) return;
          if (!buffer || buffer.byteLength === 0) {
            throw new Error('O arquivo 3D retornado está vazio.');
          }

          onCustomLoadState({
            loading: true,
            progress: 92,
            stage: 'Validando e montando geometria 3D na cena...',
            error: null,
            hasAnim: false,
          });

          const customParts: ExplodablePart[] = [];
          const customHandles: RigHandles = {};

          const registerMaterialAndTextures = (mat: THREE.Material) => {
            disposables.push(mat);
            const std = mat as THREE.MeshStandardMaterial;
            const texKeys = [
              'map',
              'normalMap',
              'roughnessMap',
              'metalnessMap',
              'aoMap',
              'emissiveMap',
              'alphaMap',
              'bumpMap',
            ] as const;
            texKeys.forEach((k) => {
              const t = std[k];
              if (t && typeof t.dispose === 'function') disposables.push(t);
            });
          };

          if (kind === 'glb' || kind === 'gltf') {
            if (kind === 'glb') {
              const hdr = inspectGlbBinaryHeader(buffer);
              if (!hdr.valid) {
                throw new Error(hdr.error || 'Arquivo GLB corrompido.');
              }
            }
            const dracoLoader = new DRACOLoader();
            dracoLoader.setDecoderPath('/draco/');
            activeDracoLoader = dracoLoader;

            const loader = new GLTFLoader();
            loader.setDRACOLoader(dracoLoader);
            loader.setMeshoptDecoder(MeshoptDecoder);
            loader.parse(
              buffer,
              '',
              (gltf) => {
                dracoLoader.dispose();
                if (activeDracoLoader === dracoLoader) activeDracoLoader = null;
                if (cancelled || !rootGroupRef.current) return;
                const wrapped = normalizeAndRegisterLoadedModel(
                  gltf.scene,
                  activeAsset.name,
                  customParts,
                  customHandles,
                  disposables,
                  optimizeTextures,
                  componentsMetaRef.current
                );
                if (customParts.length === 0) {
                  onCustomLoadState({
                    loading: false,
                    progress: null,
                    stage: '',
                    error: 'O arquivo 3D foi lido, mas não possui nenhuma malha renderizável (0 meshes).',
                    hasAnim: false,
                  });
                  return;
                }
                let hasAnim = false;
                if (gltf.animations && gltf.animations.length > 0) {
                  const mixer = new THREE.AnimationMixer(gltf.scene);
                  gltf.animations.forEach((clip) => mixer.clipAction(clip).play());
                  customHandles.mixer = mixer;
                  customHandles.hasAnimations = true;
                  hasAnim = true;
                }
                gltf.scene.traverse((obj) => {
                  const mesh = obj as THREE.Mesh;
                  if (mesh.isMesh) {
                    if (mesh.geometry) disposables.push(mesh.geometry);
                    if (Array.isArray(mesh.material)) {
                      mesh.material.forEach(registerMaterialAndTextures);
                    } else if (mesh.material) {
                      registerMaterialAndTextures(mesh.material);
                    }
                  }
                });
                rootGroupRef.current.add(wrapped);
                partsRef.current = customParts;
                handlesRef.current = customHandles;
                publishDetectedParts(customParts);
                onSingleMeshDetected?.(customParts.length <= 1);
                syncBoundsAndFrame(true);
                applyVisualOverrides();
                invalidate();
                onCustomLoadState({ loading: false, progress: null, stage: '', error: null, hasAnim });
              },
              () => {
                dracoLoader.dispose();
                if (activeDracoLoader === dracoLoader) activeDracoLoader = null;
                if (!cancelled) {
                  onCustomLoadState({
                    loading: false,
                    progress: null,
                    stage: '',
                    error: 'Não foi possível interpretar este arquivo GLB/GLTF. Verifique se o arquivo não está corrompido ou se as texturas estão embutidas (GLB único).',
                    hasAnim: false,
                  });
                }
              }
            );
          } else if (kind === 'stl') {
            const loader = new STLLoader();
            const geometry = loader.parse(buffer);
            geometry.computeVertexNormals();
            const stlMat = new THREE.MeshStandardMaterial({
              color: 0xf28c28,
              roughness: 0.35,
              metalness: 0.45,
            });
            disposables.push(geometry, stlMat);
            const mesh = new THREE.Mesh(geometry, stlMat);
            const wrapped = normalizeAndRegisterLoadedModel(
              mesh,
              activeAsset.name,
              customParts,
              customHandles,
              disposables,
              optimizeTextures,
              componentsMetaRef.current
            );
            rootGroupRef.current.add(wrapped);
            partsRef.current = customParts;
            handlesRef.current = customHandles;
            publishDetectedParts(customParts);
            onSingleMeshDetected?.(customParts.length <= 1);
            syncBoundsAndFrame(true);
            applyVisualOverrides();
            invalidate();
            onCustomLoadState({ loading: false, progress: null, stage: '', error: null, hasAnim: false });
          } else if (kind === 'obj') {
            const loader = new OBJLoader();
            const text = new TextDecoder().decode(buffer);
            const objGroup = loader.parse(text);
            const objMat = new THREE.MeshStandardMaterial({
              color: 0xe2e8f0,
              roughness: 0.38,
              metalness: 0.55,
            });
            disposables.push(objMat);
            objGroup.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                const m = child as THREE.Mesh;
                if (m.geometry) disposables.push(m.geometry);
                m.material = objMat;
              }
            });
            const wrapped = normalizeAndRegisterLoadedModel(
              objGroup,
              activeAsset.name,
              customParts,
              customHandles,
              disposables,
              optimizeTextures,
              componentsMetaRef.current
            );
            rootGroupRef.current.add(wrapped);
            partsRef.current = customParts;
            handlesRef.current = customHandles;
            publishDetectedParts(customParts);
            onSingleMeshDetected?.(customParts.length <= 1);
            syncBoundsAndFrame(true);
            applyVisualOverrides();
            invalidate();
            onCustomLoadState({ loading: false, progress: null, stage: '', error: null, hasAnim: false });
          }
        } catch (err) {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) {
            return;
          }
          onCustomLoadState({
            loading: false,
            progress: null,
            stage: '',
            error: err instanceof Error ? err.message : 'Falha ao carregar o arquivo 3D selecionado.',
            hasAnim: false,
          });
        }
      })();

      return () => {
        cancelled = true;
        abortController.abort();
        activeDracoLoader?.dispose();
        handlesRef.current.mixer?.stopAllAction();
        container.clear();
        const uniqueDisposables = new Set(disposables);
        uniqueDisposables.forEach((d) => {
          try {
            d.dispose();
          } catch {
            // ignore redundant dispose
          }
        });
        try {
          gl.renderLists?.dispose();
        } catch {
          // ignore renderLists dispose errors
        }
      };
    }

    return () => {
      cancelled = true;
      abortController.abort();
      handlesRef.current.mixer?.stopAllAction();
      container.clear();
      const uniqueDisposables = new Set(disposables);
      uniqueDisposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore redundant dispose
        }
      });
      try {
        gl.renderLists?.dispose();
      } catch {
        // ignore renderLists dispose errors
      }
    };
  }, [
    modelType,
    activeAsset?.id,
    activeAsset?.fileName,
    activeAsset?.fileSize,
    activeAsset?.createdAt,
    activeAsset?.fileDataUrl,
    activeAsset?.fileServerUrl,
    activeAsset?.hasLocalBlob,
    activeAsset?.aiDetectedKind,
    optimizeTextures,
    isCustomFileAsset,
    isSoftwareGl,
    loadRetryKey,
    emptyScene,
    gl,
  ]);

  // Real-Time R3F Frame Loop: Kinematics, AutoCycle, Exploded View, Smooth Camera Presets & On-Demand Invalidation
  useFrame((_, rawDelta) => {
    if (documentHiddenRef.current) return;
    const dt = Math.min(0.05, rawDelta);
    const target = kinematicsRef.current;
    const handles = handlesRef.current;
    const s = smoothRef.current;

    // 1. Auto Cycle kinematics (only when articulated equipment OR custom file with embedded animations)
    if (target.autoCycle) {
      cycleClockRef.current += dt;
      const t = cycleClockRef.current;
      if (isCustomFileAsset) {
        if (handles.mixer) {
          handles.mixer.update(dt);
        }
      } else {
        const effType = activeAsset?.aiDetectedKind || modelType;
        if (effType === 'excavator') {
          target.swingAngle = Math.sin(t * 0.8) * 0.65;
          target.boomAngle = 0.22 + Math.sin(t * 1.3) * 0.22;
          target.stickAngle = Math.sin(t * 1.3 + 0.8) * 0.38;
          target.bucketAngle = Math.sin(t * 1.8) * 0.55;
          target.bladeAngle = Math.sin(t * 0.9) * 0.16;
        } else if (effType === 'haul_truck') {
          target.dumpAngle = 0.42 + Math.sin(t * 1.1 - Math.PI / 2) * 0.4;
          target.steerAngle = Math.sin(t * 0.9) * 0.22;
        } else {
          target.pumpRunning = true;
          target.rodExtend = 0.55 + Math.sin(t * 1.7) * 0.5;
          target.valveState = Math.sin(t * 1.7) >= 0 ? 'valveA' : 'valveB';
        }
      }
    }

    // 2. Smooth Exploded View + Per-Component Manual Reposition Offset
    const prevExplode = s.explode;
    s.explode = THREE.MathUtils.damp(s.explode, explodeRef.current, 7, dt);
    if (
      offsetsDirtyRef.current ||
      Math.abs(s.explode - prevExplode) > 0.0001 ||
      Math.abs(s.explode - explodeRef.current) > 0.002
    ) {
      offsetsDirtyRef.current = false;
      const metaMap = componentsMetaRef.current;
      for (const part of partsRef.current) {
        const offset = metaMap?.[part.componentId]?.offset;
        _vec3.copy(part.explodeOffset).multiplyScalar(s.explode).add(part.basePos);
        if (offset) {
          _vec3.x += offset[0];
          _vec3.y += offset[1];
          _vec3.z += offset[2];
        }
        part.mesh.position.copy(_vec3);
      }
    }

    // 3. Articulated Excavator Kinematics
    if (
      handles.excavatorRoot &&
      handles.swingGroup &&
      handles.boomPivot &&
      handles.stickPivot &&
      handles.bucketPivot
    ) {
      s.swing = THREE.MathUtils.damp(s.swing, target.swingAngle, 9, dt);
      s.boom = THREE.MathUtils.damp(s.boom, target.boomAngle, 9, dt);
      s.stick = THREE.MathUtils.damp(s.stick, target.stickAngle, 9, dt);
      s.bucket = THREE.MathUtils.damp(s.bucket, target.bucketAngle, 9, dt);
      s.blade = THREE.MathUtils.damp(s.blade, target.bladeAngle, 9, dt);
      s.track = THREE.MathUtils.damp(s.track, target.trackOffset, 9, dt);

      handles.excavatorRoot.position.x = s.track;
      handles.swingGroup.rotation.y = s.swing;
      handles.boomPivot.rotation.z = s.boom;
      handles.stickPivot.rotation.z = s.stick;
      handles.bucketPivot.rotation.z = s.bucket;

      if (handles.bladePivot) {
        handles.bladePivot.rotation.z = s.blade;
      }
      if (handles.bladeCylRods) {
        handles.bladeCylRods.forEach((rod) => {
          rod.position.y = 0.25 + s.blade * 0.25;
        });
      }
      if (handles.excavatorBoomRods) {
        handles.excavatorBoomRods.forEach((rod) => {
          rod.position.x = 0.55 + s.boom * 0.35;
          rod.position.y = 0.54 + s.boom * 0.35;
        });
      }
    }

    // 4. Articulated Haul Truck Kinematics
    if (handles.truckRoot && handles.dumpBodyPivot) {
      s.dump = THREE.MathUtils.damp(s.dump, target.dumpAngle, 8, dt);
      s.steer = THREE.MathUtils.damp(s.steer, target.steerAngle, 9, dt);
      s.drive = THREE.MathUtils.damp(s.drive, target.driveOffset, 9, dt);

      handles.truckRoot.position.x = s.drive;
      handles.dumpBodyPivot.rotation.z = s.dump;
      if (handles.frontLeftSteer) handles.frontLeftSteer.rotation.y = s.steer;
      if (handles.frontRightSteer) handles.frontRightSteer.rotation.y = s.steer;
      if (handles.wheelMeshes) {
        const roll = -s.drive / 0.78;
        handles.wheelMeshes.forEach((w) => {
          w.rotation.z = roll;
        });
      }
      if (handles.hoistRods) {
        handles.hoistRods.forEach((r) => {
          r.position.y = 0.45 + s.dump * 0.95;
          r.position.x = 0.22 - s.dump * 0.25;
          r.rotation.z = -0.35 + s.dump * 0.28;
        });
      }
    }

    // 5. Hydraulic Skid Kinematics
    if (handles.actuatorRod) {
      s.rod = THREE.MathUtils.damp(s.rod, target.rodExtend, 9, dt);
      handles.actuatorRod.position.x = 0.75 + s.rod;
      if (handles.pumpShaft && target.pumpRunning) {
        handles.pumpShaft.rotation.x += dt * 7.5;
      }
      if (handles.solenoidAMat && handles.solenoidBMat) {
        handles.solenoidAMat.emissive.setHex(target.valveState === 'valveA' ? 0xf28c28 : 0x000000);
        handles.solenoidAMat.emissiveIntensity = target.valveState === 'valveA' ? 0.9 : 0;
        handles.solenoidBMat.emissive.setHex(target.valveState === 'valveB' ? 0x10b981 : 0x000000);
        handles.solenoidBMat.emissiveIntensity = target.valveState === 'valveB' ? 0.9 : 0;
      }
      if (handles.hoseMat) {
        handles.hoseMat.emissive.setHex(target.pumpRunning ? 0xf28c28 : 0x000000);
        handles.hoseMat.emissiveIntensity = target.pumpRunning ? 0.22 : 0;
      }
    }

    // 6. Custom Uploaded 3D Model + Selected Sub-Implement Manipulation
    if (handles.customRoot && handles.customBasePos) {
      s.customYaw = THREE.MathUtils.damp(s.customYaw, target.customYaw, 9, dt);
      s.customPitch = THREE.MathUtils.damp(s.customPitch, target.customPitch, 9, dt);
      s.customLift = THREE.MathUtils.damp(s.customLift, target.customLift, 9, dt);
      handles.customRoot.rotation.y = s.customYaw;
      handles.customRoot.rotation.z = s.customPitch;
      handles.customRoot.position.y = handles.customBasePos.y + s.customLift;
    }

    if (selectedCustomPartRef.current) {
      s.customPartRotZ = THREE.MathUtils.damp(
        s.customPartRotZ,
        target.selectedCustomPartRotZ,
        9,
        dt
      );
      s.customPartLiftY = THREE.MathUtils.damp(
        s.customPartLiftY,
        target.selectedCustomPartLiftY,
        9,
        dt
      );
      const { mesh, baseRotZ, basePosY } = selectedCustomPartRef.current;
      mesh.rotation.z = baseRotZ + s.customPartRotZ;
      mesh.position.y = basePosY + s.customPartLiftY;
    }

    // 7. Smooth Camera Presets + Explicit Zoom & Rotation Button Impulse
    const controls = orbitControlsRef.current;
    if (controls) {
      if (cameraPresetRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraPresetRef.current.pos.x, 6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraPresetRef.current.pos.y, 6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraPresetRef.current.pos.z, 6, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraPresetRef.current.target.x, 6, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraPresetRef.current.target.y, 6, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraPresetRef.current.target.z, 6, dt);
        const arrived =
          camera.position.distanceTo(cameraPresetRef.current.pos) < 0.03 &&
          controls.target.distanceTo(cameraPresetRef.current.target) < 0.03;
        if (arrived) {
          cameraPresetRef.current = null;
        }
      }

      if (Math.abs(zoomDeltaRef.current) > 0.001) {
        _zoomVec.copy(camera.position).sub(controls.target);
        const dist = _zoomVec.length();
        const radius = modelBoundsRef?.current?.radius || 2.8;
        const minD = Math.max(0.45, radius * 0.35);
        const maxD = Math.max(24, radius * 8);
        const nextDist = THREE.MathUtils.clamp(dist + zoomDeltaRef.current, minD, maxD);
        _zoomVec.normalize().multiplyScalar(nextDist);
        camera.position.copy(controls.target).add(_zoomVec);
        zoomDeltaRef.current = 0;
      }

      if (
        Math.abs(orbitRotateDeltaRef.current.azimuth) > 0.0001 ||
        Math.abs(orbitRotateDeltaRef.current.polar) > 0.0001
      ) {
        _zoomVec.copy(camera.position).sub(controls.target);
        const spherical = new THREE.Spherical().setFromVector3(_zoomVec);
        spherical.theta += orbitRotateDeltaRef.current.azimuth;
        spherical.phi = THREE.MathUtils.clamp(
          spherical.phi + orbitRotateDeltaRef.current.polar,
          0.18,
          Math.PI / 2 - 0.04
        );
        _zoomVec.setFromSpherical(spherical);
        camera.position.copy(controls.target).add(_zoomVec);
        orbitRotateDeltaRef.current.azimuth = 0;
        orbitRotateDeltaRef.current.polar = 0;
      }

      controls.update();
    }

    const needsMoreFrames =
      (target.autoCycle && (!isCustomFileAsset || Boolean(handles.mixer))) ||
      Boolean(target.autoOrbit) ||
      Boolean(cameraPresetRef.current) ||
      Math.abs(zoomDeltaRef.current) > 0.001 ||
      Math.abs(orbitRotateDeltaRef.current.azimuth) > 0.0001 ||
      Math.abs(orbitRotateDeltaRef.current.polar) > 0.0001 ||
      Math.abs(s.explode - explodeRef.current) > 0.002 ||
      Math.abs(s.swing - target.swingAngle) > 0.001 ||
      Math.abs(s.boom - target.boomAngle) > 0.001 ||
      Math.abs(s.stick - target.stickAngle) > 0.001 ||
      Math.abs(s.bucket - target.bucketAngle) > 0.001 ||
      Math.abs(s.blade - target.bladeAngle) > 0.001 ||
      Math.abs(s.track - target.trackOffset) > 0.001 ||
      Math.abs(s.dump - target.dumpAngle) > 0.001 ||
      Math.abs(s.steer - target.steerAngle) > 0.001 ||
      Math.abs(s.drive - target.driveOffset) > 0.001 ||
      Math.abs(s.rod - target.rodExtend) > 0.001 ||
      Math.abs(s.customYaw - target.customYaw) > 0.001 ||
      Math.abs(s.customPitch - target.customPitch) > 0.001 ||
      Math.abs(s.customLift - target.customLift) > 0.001 ||
      Math.abs(s.customPartRotZ - target.selectedCustomPartRotZ) > 0.001 ||
      Math.abs(s.customPartLiftY - target.selectedCustomPartLiftY) > 0.001 ||
      Boolean(target.pumpRunning);

    if (needsMoreFrames) {
      invalidate();
    }
  });

  const resolvePartUserData = (startObj: THREE.Object3D | null) => {
    let cur: THREE.Object3D | null = startObj;
    let partTitle = '';
    let partSpec = '';
    let componentId = '';
    let implementKey: ImplementDragKey | undefined;
    while (cur && cur !== rootGroupRef.current) {
      if (!partTitle && typeof cur.userData?.partTitle === 'string') {
        partTitle = cur.userData.partTitle;
      }
      if (!partSpec && typeof cur.userData?.partSpec === 'string') {
        partSpec = cur.userData.partSpec;
      }
      if (!componentId && typeof cur.userData?.componentId === 'string') {
        componentId = cur.userData.componentId;
      }
      if (!implementKey && typeof cur.userData?.implementKey === 'string') {
        implementKey = cur.userData.implementKey as ImplementDragKey;
      }
      cur = cur.parent;
    }
    return { partTitle, partSpec, componentId, implementKey };
  };

  const handleGroupPointerDown = (e: ThreeEvent<PointerEvent>) => {
    // Mouse selection uses left button only; right/middle mouse drag pans camera
    if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.button !== 0) return;

    const pid = e.nativeEvent.pointerId;
    activePointerIdsRef.current.add(pid);
    const isMulti = activePointerIdsRef.current.size > 1;
    const hitObj = e.object;
    const { implementKey } = resolvePartUserData(hitObj);

    pointerDownMetaRef.current = {
      pos: { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY },
      at: performance.now(),
      multiTouch: isMulti,
      pointerId: pid,
    };

    // Start direct implement drag immediately when explicitly in manipulate mode or Shift-dragging
    if (
      !isMulti &&
      !placementAnnotationDraft?.active &&
      implementKey &&
      (interactionMode === 'manipulate' || e.shiftKey)
    ) {
      e.stopPropagation();
      onStartDirectImplementDrag(implementKey, e.nativeEvent.clientX, e.nativeEvent.clientY);
    }
  };

  const handleGroupPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.button !== 0) return;

    const pid = e.nativeEvent.pointerId;
    const wasMulti = activePointerIdsRef.current.size > 1 || pointerDownMetaRef.current?.multiTouch;
    activePointerIdsRef.current.delete(pid);

    const startMeta = pointerDownMetaRef.current;
    if (!startMeta || startMeta.pointerId !== pid) return;
    pointerDownMetaRef.current = null;

    const nowMs = performance.now();
    const { kind, nextLastTapTime, nextLastTapPos } = classifyTapGesture({
      startPos: startMeta.pos,
      endPos: { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY },
      elapsedMs: nowMs - startMeta.at,
      isMultiTouch: Boolean(wasMulti),
      lastTapTime: lastTapMetaRef.current.time,
      lastTapPos: lastTapMetaRef.current.pos,
      nowMs,
      maxMovePx: 8,
      maxTapDurationMs: 650,
    });
    lastTapMetaRef.current = { time: nextLastTapTime, pos: nextLastTapPos };

    if (kind === 'ignore') return;

    const hitObj = e.object;
    const { partTitle, partSpec, componentId, implementKey } = resolvePartUserData(hitObj);

    if (placementAnnotationDraft?.active && onPlaceAnnotationAtPoint) {
      e.stopPropagation();
      const localPt = [
        Number(e.point.x.toFixed(2)),
        Number(e.point.y.toFixed(2)),
        Number(e.point.z.toFixed(2)),
      ] as [number, number, number];
      onPlaceAnnotationAtPoint(localPt, componentId || undefined, partTitle || undefined);
      return;
    }

    // Stop propagation immediately on the nearest visible mesh so occluded objects behind it are never picked
    e.stopPropagation();

    if (partTitle || componentId) {
      const resolvedTitle = partTitle || componentId;
      if (implementKey === 'custom') {
        selectedCustomPartRef.current = {
          mesh: hitObj,
          baseRotZ: hitObj.rotation.z,
          basePosY: hitObj.position.y,
        };
        kinematicsRef.current.selectedCustomPartRotZ = 0;
        kinematicsRef.current.selectedCustomPartLiftY = 0;
        smoothRef.current.customPartRotZ = 0;
        smoothRef.current.customPartLiftY = 0;
        onSyncKinematicsUi({ ...kinematicsRef.current });
      }
      const matchedPart = partsRef.current.find((p) => p.componentId === componentId);
      const detectedMeta: DetectedComponentInfo | undefined = componentId
        ? {
            componentId,
            name: resolvedTitle,
            defaultSpec: partSpec,
            worldCenter: matchedPart?.worldCenter || [e.point.x, e.point.y, e.point.z],
          }
        : undefined;

      // Single click / single tap opens immediately; double-tap focuses camera without duplicate re-open if already selected
      if (kind === 'tap' || componentId !== selectedComponentId) {
        onSelectPart(
          resolvedTitle,
          partSpec,
          implementKey,
          hitObj,
          componentId || undefined,
          detectedMeta
        );
      }

      if (kind === 'double_tap') {
        if (componentId) {
          focusComponentRef.current?.(componentId);
          invalidate();
        }
        onDoubleTapPart?.(componentId || undefined);
      }
    }
  };

  const handleGroupPointerCancel = (e: ThreeEvent<PointerEvent>) => {
    activePointerIdsRef.current.delete(e.nativeEvent.pointerId);
    pointerDownMetaRef.current = null;
  };

  const scenarioLightScale = activeScenario?.lightIntensity ?? 1.25;
  const machineOffset = !transparentBg && activeScenario?.machinePos ? activeScenario.machinePos : [0, 0, 0];
  const machineRotY = !transparentBg && activeScenario?.machineRotY ? activeScenario.machineRotY : 0;

  return (
    <>
      <StudioEnvironment />

      {/* Three-Point Studio / Scenario Lighting */}
      <hemisphereLight args={[0xcbd5e1, 0x1e293b, 0.85 * scenarioLightScale]} />
      <directionalLight
        position={[6, 9, 5]}
        color={0xfff1dc}
        intensity={1.85 * scenarioLightScale}
        castShadow={!isSoftwareGl}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-6, 4, -5]} color={0x93c5fd} intensity={0.95 * scenarioLightScale} />

      <group
        scale={transparentBg ? arModelScale : 1}
        position={[0, transparentBg ? arOffsetY : 0, 0]}
      >
        <StudioStage
          activeTextureImageUrl={activeTextureImageUrl}
          hideFloorGrid={(transparentBg && !showArFloorGrid) || Boolean(activeScenario && !transparentBg)}
          suppressDefaultBoard={
            transparentBg ||
            scene3DImages.some(
              (img) =>
                img.visible &&
                (img.imageUrl === activeTextureImageUrl || img.placement === 'stand')
            )
          }
          onSelectBoard={() =>
            onSelectPart(
              'Painel Técnico 3D Anexado',
              'Imagem técnica ou renderização 3D gerada por IA vinculada ao equipamento.'
            )
          }
        />

        {/* Scenario 3D Training Environment */}
        <Scenario3DEnvironment scenario={activeScenario} transparentBg={transparentBg} />

        {/* User-Placed Images inside the 3D Scenario */}
        {scene3DImages.map((imgItem) => (
          <Scene3DImagePlane
            key={imgItem.id}
            item={imgItem}
            isSelected={imgItem.id === selectedSceneImageId}
            onSelect={onSelectSceneImage}
          />
        ))}

        {/* Articulated Machine Group + Spatial Annotations & Fault Beacons */}
        <group
          position={[machineOffset[0], machineOffset[1], machineOffset[2]]}
          rotation={[0, machineRotY, 0]}
        >
          <group
            ref={rootGroupRef}
            onPointerDown={handleGroupPointerDown}
            onPointerUp={handleGroupPointerUp}
            onPointerCancel={handleGroupPointerCancel}
            onPointerOver={(e) => {
              const { partTitle, componentId } = resolvePartUserData(e.object);
              if (partTitle || componentId) {
                e.stopPropagation();
                gl.domElement.style.cursor = 'pointer';
              }
            }}
            onPointerOut={() => {
              gl.domElement.style.cursor = 'grab';
            }}
          />
          <Annotations3DLayer
            annotations={annotations}
            faultMarkers={faultMarkers}
            componentCenters={componentCenters}
            partMeshLookupRef={partMeshLookupRef}
            selectedAnnotationId={selectedAnnotationId}
            hoveredAnnotationId={hoveredAnnotationId}
            canTransform={canTransformAnnotations}
            transformMode={transformMode}
            onSelectAnnotation={onSelectAnnotation}
            onDraggingTransformChange={onDraggingTransformChange}
            onTransformAnnotationEnd={onTransformAnnotationEnd}
          />
        </group>
      </group>
    </>
  );
};

class CanvasErrorBoundary extends React.Component<
  {
    resetKey?: string;
    fallback: (retry: () => void) => React.ReactNode;
    children: React.ReactNode;
  },
  { hasError: boolean }
> {
  constructor(props: {
    resetKey?: string;
    fallback: (retry: () => void) => React.ReactNode;
    children: React.ReactNode;
  }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return this.props.fallback(() => this.setState({ hasError: false }));
    }
    return this.props.children;
  }
}

export const Equipment3DViewer: React.FC<Equipment3DViewerProps> = ({
  modelType,
  modelName,
  manufacturer,
  activeAsset,
  activeTextureImageUrl,
  scene3DImages,
  availableGalleryImages = [],
  viewerRef,
  componentsMeta,
  annotations = [],
  faultMarkers = [],
  activeScenario,
  selectedComponentId,
  selectedAnnotationId,
  xrayMode = false,
  optimizeTextures = false,
  workspaceMode = 'student',
  interactionSettings,
  transformMode = 'translate',
  placementAnnotationDraft,
  onPartSelected,
  onComponentsDetected,
  onSelectComponent,
  onPlaceAnnotationAtPoint,
  onSelectAnnotation,
  onUpdateAnnotationTransform,
  onChangeInteractionSettings,
  onGestureDetected,
  onOpenInteractionSettings,
  onRequestCloseContentWindow,
  onOpenInspectionForSelected,
  onToggleXrayExternal,
  onExplodeChangeExternal,
  onSceneImagesChange,
  onPhotoCaptured,
  onNotify,
  deviceMode = 'auto',
  activeAppId,
  offlineCachedIds,
  onAssetCachedOffline,
  emptyScene = false,
  onOpenLibrary,
  onOpenModelManager,
  onImport3DFile,
  onRemoveCurrentModel,
  onToggleVoice,
  voiceActive = false,
  voiceEngineState = 'idle',
  voiceStatus = null,
  instructorSpeaking = false,
  instructorSubtitle = null,
  onStopSpeaking,
  onHelpVoice,
  onManualVoiceTranscript,
  linkedEquipmentFiles = [],
  onOpenMediaItem,
  onRequestComponentFiles,
  onSingleMeshChange,
  fillParent = false,
  gestureWorkspaceRef,
  onWorkspaceArea2Cursor,
}) => {
  const effectiveInteractionSettings = interactionSettings || DEFAULT_INTERACTION_SETTINGS;
  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const explodeRef = useRef(0);
  const kinematicsRef = useRef<KinematicsTarget>({ ...INITIAL_KINEMATICS });
  const cameraPresetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const zoomDeltaRef = useRef(0);
  const orbitRotateDeltaRef = useRef({ azimuth: 0, polar: 0 });
  const orbitControlsRef = useRef<OrbitControlsImpl | null>(null);
  const selectedCustomPartRef = useRef<{
    mesh: THREE.Object3D;
    baseRotZ: number;
    basePosY: number;
  } | null>(null);
  const captureFnRef = useRef<(() => string | null) | null>(null);
  const focusComponentRef = useRef<((componentId: string) => void) | null>(null);
  const exportGlbRef = useRef<(() => Promise<void>) | null>(null);
  const glInstanceRef = useRef<THREE.WebGLRenderer | null>(null);
  const invalidateFnRef = useRef<(() => void) | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  const triggerInvalidate = React.useCallback(() => {
    invalidateFnRef.current?.();
  }, []);

  const [interactionMode, setInteractionMode] = useState<'orbit' | 'manipulate'>('orbit');
  const [draggingImplement, setDraggingImplement] = useState<ImplementDragKey | null>(null);
  const [explodeValue, setExplodeValue] = useState(0);
  const [dockTab, setDockTab] = useState<'implements' | 'sceneImages' | 'ar' | 'camera'>('implements');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [localSceneImages, setLocalSceneImages] = useState<Scene3DImageItem[]>(scene3DImages || []);
  const [selectedSceneImageId, setSelectedSceneImageId] = useState<string | null>(
    scene3DImages?.[0]?.id || null
  );
  const [selectedPart, setSelectedPart] = useState<{
    title: string;
    spec: string;
    implementKey?: ImplementDragKey;
    componentId?: string;
  } | null>(null);
  const [loadingCustomModel, setLoadingCustomModel] = useState(false);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [loadStage, setLoadStage] = useState('');
  const [customLoadError, setCustomLoadError] = useState<string | null>(null);
  const [hasCustomAnimations, setHasCustomAnimations] = useState(false);
  const [kinUi, setKinUi] = useState<KinematicsTarget>({ ...INITIAL_KINEMATICS });

  // Mobile UX, Performance & Offline States
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1280, h: 800 }
  );
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>('auto');
  const [mobileActiveTab, setMobileActiveTab] = useState<Mobile3DTabId | null>(null);
  const [mobileControlsHidden, setMobileControlsHidden] = useState(false);
  const [localIsolatedPartId, setLocalIsolatedPartId] = useState<string | null>(null);
  const [localHiddenPartIds, setLocalHiddenPartIds] = useState<string[]>([]);
  const [detectedParts, setDetectedParts] = useState<DetectedComponentInfo[]>([]);
  const [localCachedAssetIds, setLocalCachedAssetIds] = useState<Set<string>>(() => new Set());
  const [downloadingOfflineAsset, setDownloadingOfflineAsset] = useState(false);
  const [loadRetryKey, setLoadRetryKey] = useState(0);
  const [webglLost, setWebglLost] = useState(false);
  const [isSingleMeshModel, setIsSingleMeshModel] = useState(false);
  const [gesturesPaused, setGesturesPaused] = useState(false);
  const gesturesPausedRef = useRef(false);
  const [modelBounds, setModelBounds] = useState<{ center: [number, number, number]; radius: number }>({
    center: INITIAL_ORBIT_TARGET,
    radius: 2.8,
  });
  const modelBoundsRef = useRef<{ center: [number, number, number]; radius: number }>({
    center: INITIAL_ORBIT_TARGET,
    radius: 2.8,
  });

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
    emitMobile3DActive('equipment-3d-viewer', isMobile3D);
    return () => {
      emitMobile3DActive('equipment-3d-viewer', false);
    };
  }, [isMobile3D]);

  useEffect(() => {
    let active = true;
    getAllBinary3DAssetIdsLocal()
      .then((ids) => {
        if (active) {
          setLocalCachedAssetIds(new Set(ids));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activeAsset?.id]);

  const combinedCachedAssetIds = useMemo(() => {
    const merged = new Set<string>(localCachedAssetIds);
    if (offlineCachedIds) {
      offlineCachedIds.forEach((id) => merged.add(id));
    }
    return merged;
  }, [localCachedAssetIds, offlineCachedIds]);

  const resolvedQuality = useMemo(
    () =>
      resolveQualityConfig(
        qualityPreset,
        isSoftwareGl,
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        isMobile3D
      ),
    [qualityPreset, isSoftwareGl, isMobile3D]
  );

  // Augmented Reality Capability Detection & States
  const [arCapabilities, setArCapabilities] = useState<ArCapabilityReport | null>(null);
  const [webXrActive, setWebXrActive] = useState(false);
  const [bgMode, setBgMode] = useState<'studio' | 'ar_camera' | 'photo_bg'>('studio');
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [arStreamActive, setArStreamActive] = useState(false);
  const [arError, setArError] = useState<string | null>(null);
  const [arFrozenFrameUrl, setArFrozenFrameUrl] = useState<string | null>(null);
  const [photoBgUrl, setPhotoBgUrl] = useState<string | null>(null);
  const [photoBgLabel, setPhotoBgLabel] = useState<string>('');
  const [arModelScale, setArModelScale] = useState(1.0);
  const [arOffsetY, setArOffsetY] = useState(0);
  const [showArFloorGrid, setShowArFloorGrid] = useState(false);
  const [isFullscreen3D, setIsFullscreen3D] = useState(false);
  const [fullscreenHideHud, setFullscreenHideHud] = useState(false);
  const [draggingAnnotationTransform, setDraggingAnnotationTransform] = useState(false);

  // Hand Tracking & Natural Gesture States (100% browser-local MediaPipe)
  const [gesturesActive, setGesturesActive] = useState(false);
  const [gestureLoading, setGestureLoading] = useState(false);
  const [gestureError, setGestureError] = useState<string | null>(null);
  const [gestureHudStatus, setGestureHudStatus] = useState<string | null>(null);
  const [handPointer, setHandPointer] = useState<{
    x: number;
    y: number;
    pinching: boolean;
    pinchProgress: number;
    remainingMs: number;
    targetLabel?: string;
    awaitingRelease?: boolean;
  } | null>(null);
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null);

  const viewerContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const arVideoRef = useRef<HTMLVideoElement | null>(null);
  const arStreamRef = useRef<MediaStream | null>(null);
  const gestureVideoRef = useRef<HTMLVideoElement | null>(null);
  const gestureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gestureStreamRef = useRef<MediaStream | null>(null);
  const gestureRafRef = useRef<number | null>(null);
  const raycastBridgeRef = useRef<
    ((ndcX: number, ndcY: number) => {
      annotationId?: string;
      componentId?: string;
      partTitle?: string;
      partSpec?: string;
      worldPoint?: [number, number, number];
    }) | null
  >(null);
  const photoBgImgRef = useRef<HTMLImageElement | null>(null);
  const nativeFsRequestedRef = useRef(false);
  const lastUnifiedSelectionRef = useRef<SelectionDedupRecord | null>(null);

  // Latest state refs for real-time gesture frame loop
  const latestAnnotationsRef = useRef(annotations);
  latestAnnotationsRef.current = annotations;
  const latestSelectedAnnIdRef = useRef(selectedAnnotationId);
  latestSelectedAnnIdRef.current = selectedAnnotationId;
  const latestWorkspaceModeRef = useRef(workspaceMode);
  latestWorkspaceModeRef.current = workspaceMode;
  const latestSettingsRef = useRef(effectiveInteractionSettings);
  latestSettingsRef.current = effectiveInteractionSettings;
  const latestSelectedCompIdRef = useRef(selectedComponentId);
  latestSelectedCompIdRef.current = selectedComponentId || selectedPart?.componentId;
  const latestDetectedPartsRef = useRef(detectedParts);
  latestDetectedPartsRef.current = detectedParts;
  const latestComponentsMetaRef = useRef(componentsMeta);
  latestComponentsMetaRef.current = componentsMeta;
  const dispatchUnifiedSelectionRef = useRef<
    (params: {
      source: SelectionInputSource;
      componentId?: string;
      annotation?: Annotation3DItem;
      partTitle?: string;
      partSpec?: string;
      implementKey?: ImplementDragKey;
      detectedMeta?: DetectedComponentInfo;
    }) => void
  >(() => undefined);
  dispatchUnifiedSelectionRef.current = (params) => {
    const now = performance.now();
    const targetKey = params.annotation
      ? `ann:${params.annotation.id}`
      : params.componentId
      ? `comp:${params.componentId}`
      : params.partTitle
      ? `part:${params.partTitle}`
      : '';
    if (
      !shouldDispatchUnifiedSelection(
        lastUnifiedSelectionRef.current,
        targetKey,
        params.source,
        now,
        240
      )
    ) {
      return;
    }
    lastUnifiedSelectionRef.current = {
      targetKey,
      source: params.source,
      at: now,
    };

    if (params.annotation) {
      onSelectAnnotation?.(params.annotation);
      if (params.source === 'gesture_pinch') {
        onGestureDetected?.('open_content', params.annotation.id);
      }
      triggerInvalidate();
      return;
    }

    if (params.componentId) {
      const matchedMeta =
        params.detectedMeta ||
        latestDetectedPartsRef.current.find((p) => p.componentId === params.componentId);
      const customMeta = latestComponentsMetaRef.current?.[params.componentId];
      const title =
        params.partTitle || customMeta?.name || matchedMeta?.name || params.componentId;
      const spec =
        params.partSpec || customMeta?.functionDesc || matchedMeta?.defaultSpec || '';

      setSelectedPart({
        title,
        spec,
        implementKey: params.implementKey,
        componentId: params.componentId,
      });
      onPartSelected?.(title, spec);
      onSelectComponent?.(params.componentId, matchedMeta);
      if (params.source === 'gesture_pinch') {
        onGestureDetected?.('open_content', params.componentId);
      }
      triggerInvalidate();
    } else if (params.partTitle) {
      setSelectedPart({
        title: params.partTitle,
        spec: params.partSpec || '',
        implementKey: params.implementKey,
      });
      onPartSelected?.(params.partTitle, params.partSpec || '');
      triggerInvalidate();
    }
  };

  const gestureCallbacksRef = useRef({
    onSelectAnnotation,
    onSelectComponent,
    onUpdateAnnotationTransform,
    onGestureDetected,
    onRequestCloseContentWindow,
    onRequestComponentFiles,
    onWorkspaceArea2Cursor,
  });
  gestureCallbacksRef.current = {
    onSelectAnnotation,
    onSelectComponent,
    onUpdateAnnotationTransform,
    onGestureDetected,
    onRequestCloseContentWindow,
    onRequestComponentFiles,
    onWorkspaceArea2Cursor,
  };

  const enterFullscreenOnly3D = (hideHud = true) => {
    setIsFullscreen3D(true);
    setFullscreenHideHud(hideHud);
    const el = viewerContainerRef.current;
    if (el && el.requestFullscreen && !document.fullscreenElement) {
      nativeFsRequestedRef.current = true;
      el.requestFullscreen().catch(() => {
        nativeFsRequestedRef.current = false;
      });
    }
  };

  const exitFullscreen3D = () => {
    setIsFullscreen3D(false);
    setFullscreenHideHud(false);
    if (document.fullscreenElement && nativeFsRequestedRef.current) {
      nativeFsRequestedRef.current = false;
      document.exitFullscreen().catch(() => undefined);
    }
  };

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && isFullscreen3D) {
        exitFullscreen3D();
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement && nativeFsRequestedRef.current) {
        nativeFsRequestedRef.current = false;
        setIsFullscreen3D(false);
        setFullscreenHideHud(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullscreen3D]);

  // Keyboard Fallback Controls for Accessibility & Non-Camera Environments
  useEffect(() => {
    const onViewerKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        cameraPresetRef.current = null;
        orbitRotateDeltaRef.current.azimuth += 0.22;
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        cameraPresetRef.current = null;
        orbitRotateDeltaRef.current.azimuth -= 0.22;
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        cameraPresetRef.current = null;
        orbitRotateDeltaRef.current.polar -= 0.14;
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        cameraPresetRef.current = null;
        orbitRotateDeltaRef.current.polar += 0.14;
      } else if (ev.key === '+' || ev.key === '=') {
        cameraPresetRef.current = null;
        zoomDeltaRef.current = -0.8;
      } else if (ev.key === '-' || ev.key === '_') {
        cameraPresetRef.current = null;
        zoomDeltaRef.current = 0.8;
      } else if (ev.key === 'Escape') {
        gestureCallbacksRef.current.onRequestCloseContentWindow?.();
      }
    };
    window.addEventListener('keydown', onViewerKeyDown);
    return () => window.removeEventListener('keydown', onViewerKeyDown);
  }, []);

  const stopGestureCamera = () => {
    if (gestureRafRef.current !== null) {
      cancelAnimationFrame(gestureRafRef.current);
      gestureRafRef.current = null;
    }
    if (gestureStreamRef.current) {
      gestureStreamRef.current.getTracks().forEach((track) => track.stop());
      gestureStreamRef.current = null;
    }
    if (gestureVideoRef.current) {
      gestureVideoRef.current.srcObject = null;
    }
    if (gestureCanvasRef.current) {
      const ctx = gestureCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, gestureCanvasRef.current.width, gestureCanvasRef.current.height);
    }
    gesturesPausedRef.current = false;
    setGesturesPaused(false);
    setGesturesActive(false);
    setGestureLoading(false);
    setHandPointer(null);
    setHoveredAnnotationId(null);
    gestureCallbacksRef.current.onWorkspaceArea2Cursor?.(null);
  };

  useEffect(() => stopGestureCamera, []);

  // Real local MediaPipe HandLandmarker camera loop
  const toggleHandGestureMode = async (overridePreferFront?: boolean) => {
    const isFacingSwitch = typeof overridePreferFront === 'boolean';
    if (gesturesActive && !isFacingSwitch) {
      stopGestureCamera();
      setGestureHudStatus('Controle 3D por gestos desativado.');
      return;
    }
    if (gesturesActive && isFacingSwitch) {
      stopGestureCamera();
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const errMsg =
        'Câmera indisponível neste navegador (verifique permissões ou HTTPS). Use mouse, toque ou teclas direcionais.';
      setGestureError(errMsg);
      onNotify?.(errMsg, 'error');
      return;
    }

    const useFront = isFacingSwitch
      ? overridePreferFront
      : latestSettingsRef.current.preferFrontCamera;

    setGestureError(null);
    setGestureLoading(true);
    setGestureHudStatus('Iniciando detecção local de mãos...');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: useFront ? 'user' : 'environment' },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      gestureStreamRef.current = stream;

      if (gestureVideoRef.current) {
        gestureVideoRef.current.srcObject = stream;
        await gestureVideoRef.current.play().catch(() => undefined);
      }

      const landmarker = await initializeHandLandmarker();
      if (!landmarker) {
        const msg =
          getLastHandTrackingError() ||
          'Detector local de mãos indisponível neste dispositivo. Usando controles convencionais.';
        stopGestureCamera();
        setGestureError(msg);
        setGestureHudStatus(null);
        onNotify?.(msg, 'error');
        return;
      }

      if (
        onChangeInteractionSettings &&
        (!latestSettingsRef.current.handTrackingEnabled ||
          latestSettingsRef.current.preferFrontCamera !== useFront)
      ) {
        onChangeInteractionSettings({
          ...latestSettingsRef.current,
          cameraEnabled: true,
          handTrackingEnabled: true,
          preferFrontCamera: useFront,
        });
      }

      gesturesPausedRef.current = false;
      setGesturesPaused(false);
      setGestureLoading(false);
      setGesturesActive(true);
      setGestureHudStatus(
        'Gestos 3D ativos · Mova no eixo X p/ girar · Pinça seleciona · Palma aberta pausa'
      );

      let lastVideoTime = -1;
      let prevPointer: { x: number; y: number } | null = null;
      let smoothPointer: { x: number; y: number } | null = null;
      let prevTwoHandSpan: number | null = null;
      let prevTwoHandX: number | null = null;
      let stableGesture: GestureCommandType = 'none';
      let stableSince = 0;
      let lastDispatchedGesture: GestureCommandType = 'none';
      let lastDispatchedAt = 0;
      let lastHoveredAnnId: string | undefined;
      let lastDragSyncAt = 0;
      let dwellState: PinchDwellState = createInitialPinchDwellState(PINCH_CONFIRM_DURATION_MS);

      const tick = () => {
        const video = gestureVideoRef.current;
        const canvas = gestureCanvasRef.current;
        if (!video || !gestureStreamRef.current) return;

        if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          try {
            const result = landmarker.detectForVideo(video, performance.now());
            const landmarksList = result?.landmarks || [];
            const mirror = latestSettingsRef.current.preferFrontCamera;

            const analyzed = analyzeHandLandmarks(
              landmarksList,
              latestSettingsRef.current,
              mirror
            );

            if (canvas) {
              if (canvas.width !== (video.videoWidth || 320)) {
                canvas.width = video.videoWidth || 320;
                canvas.height = video.videoHeight || 240;
              }
              drawHandLandmarksOverlay(
                canvas,
                landmarksList,
                mirror,
                Boolean(analyzed?.isPinching)
              );
            }

            const nowMs = Date.now();

            if (analyzed && analyzed.handCount > 0) {
              if (gesturesPausedRef.current) {
                dwellState = stepPinchDwellState(dwellState, {
                  nowMs,
                  handDetected: true,
                  paused: true,
                  isPinching: false,
                  targetKey: null,
                }).nextState;
                setHandPointer(null);
                gestureCallbacksRef.current.onWorkspaceArea2Cursor?.(null);
                prevPointer = null;
                smoothPointer = null;
                prevTwoHandSpan = null;
                prevTwoHandX = null;
                gestureRafRef.current = requestAnimationFrame(tick);
                return;
              }

              // Gentle EMA smoothing filters hand tremor without lagging intentional movement
              const ptrX = smoothPointer
                ? smoothPointer.x + (analyzed.pointerX - smoothPointer.x) * 0.42
                : analyzed.pointerX;
              const ptrY = smoothPointer
                ? smoothPointer.y + (analyzed.pointerY - smoothPointer.y) * 0.42
                : analyzed.pointerY;
              smoothPointer = { x: ptrX, y: ptrY };

              const isPinchingNow = analyzed.isPinching;

              const wsRect =
                gestureWorkspaceRef?.current?.getBoundingClientRect() ||
                viewerContainerRef.current?.getBoundingClientRect();
              const canvasRect =
                canvasContainerRef.current?.getBoundingClientRect() ||
                viewerContainerRef.current?.getBoundingClientRect();

              let pointerInCanvas = true;
              let relX = ptrX;
              let relY = ptrY;
              let absClientX = 0;
              let absClientY = 0;
              let rayHit:
                | {
                    annotationId?: string;
                    componentId?: string;
                    partTitle?: string;
                    partSpec?: string;
                    worldPoint?: [number, number, number];
                  }
                | undefined;
              let hoveredDomTarget: HTMLElement | null = null;

              if (wsRect && canvasRect && canvasRect.width > 0 && canvasRect.height > 0) {
                absClientX = wsRect.left + ptrX * wsRect.width;
                absClientY = wsRect.top + ptrY * wsRect.height;

                const insideCanvas =
                  absClientX >= canvasRect.left &&
                  absClientX <= canvasRect.right &&
                  absClientY >= canvasRect.top &&
                  absClientY <= canvasRect.bottom;

                if (insideCanvas) {
                  pointerInCanvas = true;
                  relX = (absClientX - canvasRect.left) / canvasRect.width;
                  relY = (absClientY - canvasRect.top) / canvasRect.height;
                  const ndcX = relX * 2 - 1;
                  const ndcY = -(relY * 2 - 1);
                  rayHit = raycastBridgeRef.current?.(ndcX, ndcY);
                } else {
                  pointerInCanvas = false;
                  const hitEl = document
                    .elementFromPoint(absClientX, absClientY)
                    ?.closest('[data-gesture-target]') as HTMLElement | null;
                  hoveredDomTarget = hitEl;
                }
              } else {
                const ndcX = ptrX * 2 - 1;
                const ndcY = -(ptrY * 2 - 1);
                rayHit = raycastBridgeRef.current?.(ndcX, ndcY);
              }

              if (rayHit?.annotationId !== lastHoveredAnnId) {
                lastHoveredAnnId = rayHit?.annotationId;
                setHoveredAnnotationId(lastHoveredAnnId || null);
              }

              // Identify the current object under the virtual hand cursor
              let targetKey: string | null = null;
              let targetLabel: string | null = null;
              if (!pointerInCanvas && hoveredDomTarget) {
                const rawAttr = hoveredDomTarget.getAttribute('data-gesture-target');
                const domId =
                  (rawAttr && rawAttr !== 'true' ? rawAttr : null) ||
                  hoveredDomTarget.getAttribute('aria-label') ||
                  hoveredDomTarget.textContent?.trim()?.slice(0, 48) ||
                  'ui-target';
                targetKey = `dom:${domId}`;
                targetLabel =
                  hoveredDomTarget.getAttribute('aria-label') ||
                  hoveredDomTarget.textContent?.trim()?.slice(0, 28) ||
                  'Abrir item';
              } else if (pointerInCanvas && rayHit?.annotationId) {
                const ann = latestAnnotationsRef.current.find(
                  (a) => a.id === rayHit?.annotationId
                );
                targetKey = `ann:${rayHit.annotationId}`;
                targetLabel = ann?.text || ann?.name || 'Objeto 3D';
              } else if (pointerInCanvas && rayHit?.componentId) {
                const customMeta = latestComponentsMetaRef.current?.[rayHit.componentId];
                const det = latestDetectedPartsRef.current.find(
                  (p) => p.componentId === rayHit?.componentId
                );
                targetKey = `comp:${rayHit.componentId}`;
                targetLabel =
                  customMeta?.name || det?.name || rayHit.partTitle || rayHit.componentId;
              }

              // Strict 3-second pinch dwell state machine
              const dwellStep = stepPinchDwellState(dwellState, {
                nowMs,
                handDetected: true,
                paused: false,
                isPinching: isPinchingNow,
                targetKey,
                targetLabel,
                durationMs: PINCH_CONFIRM_DURATION_MS,
              });
              dwellState = dwellStep.nextState;

              // Update virtual cursor with live 0..1 progress ring on either Area 1 (3D) or Area 2 (side panel)
              if (pointerInCanvas) {
                gestureCallbacksRef.current.onWorkspaceArea2Cursor?.(null);
                setHandPointer({
                  x: relX,
                  y: relY,
                  pinching: isPinchingNow,
                  pinchProgress: dwellState.progress,
                  remainingMs: dwellState.remainingMs,
                  targetLabel: targetLabel || undefined,
                  awaitingRelease: dwellState.requireRelease,
                });
              } else {
                setHandPointer(null);
                gestureCallbacksRef.current.onWorkspaceArea2Cursor?.({
                  clientX: absClientX,
                  clientY: absClientY,
                  pinching: isPinchingNow,
                  hoveredLabel: targetLabel || undefined,
                  pinchProgress: dwellState.progress,
                  awaitingRelease: dwellState.requireRelease,
                });
              }

              // Two-hand zoom (hands apart = zoom out, closer = zoom in) + orbit (only when pointer in 3D canvas)
              if (pointerInCanvas && analyzed.handCount >= 2 && analyzed.twoHandSpan !== null) {
                if (prevTwoHandSpan !== null) {
                  const spanDelta = analyzed.twoHandSpan - prevTwoHandSpan;
                  if (Math.abs(spanDelta) > 0.008) {
                    cameraPresetRef.current = null;
                    zoomDeltaRef.current = -spanDelta * 18 * latestSettingsRef.current.moveSpeed;
                    triggerInvalidate();
                  }
                }
                if (prevTwoHandX !== null) {
                  const xDelta = ptrX - prevTwoHandX;
                  if (Math.abs(xDelta) > 0.006) {
                    cameraPresetRef.current = null;
                    orbitRotateDeltaRef.current.azimuth -=
                      xDelta * 4.2 * latestSettingsRef.current.rotateSpeed;
                    triggerInvalidate();
                  }
                }
                prevTwoHandSpan = analyzed.twoHandSpan;
                prevTwoHandX = ptrX;
              } else {
                prevTwoHandSpan = null;
                prevTwoHandX = null;
              }

              // Single-hand horizontal motion rotates model smoothly when open hand moves over 3D canvas (never during pinch selection)
              if (
                pointerInCanvas &&
                analyzed.handCount === 1 &&
                !isPinchingNow &&
                !analyzed.isOpenPalm &&
                prevPointer
              ) {
                const dx = ptrX - prevPointer.x;
                if (Math.abs(dx) > 0.0075) {
                  cameraPresetRef.current = null;
                  orbitRotateDeltaRef.current.azimuth -=
                    dx * 3.6 * latestSettingsRef.current.rotateSpeed;
                  triggerInvalidate();
                }
              }

              // Pinch drag movement ONLY in empty space (never rotate the model away while holding 3s pinch on a 3D object!)
              if (
                pointerInCanvas &&
                isPinchingNow &&
                dwellState.status !== 'holding' &&
                !targetKey &&
                prevPointer
              ) {
                const dx = ptrX - prevPointer.x;
                const dy = ptrY - prevPointer.y;
                if (Math.abs(dx) > 0.005 || Math.abs(dy) > 0.005) {
                  const selAnn = latestAnnotationsRef.current.find(
                    (a) => a.id === latestSelectedAnnIdRef.current
                  );
                  if (
                    latestWorkspaceModeRef.current === 'instructor' &&
                    selAnn &&
                    !selAnn.locked &&
                    gestureCallbacksRef.current.onUpdateAnnotationTransform &&
                    nowMs - lastDragSyncAt > 90
                  ) {
                    lastDragSyncAt = nowMs;
                    const speed = 4.5 * latestSettingsRef.current.moveSpeed;
                    const nextPos: [number, number, number] = [
                      Number(THREE.MathUtils.clamp(selAnn.position[0] + dx * speed, -6, 6).toFixed(2)),
                      Number(THREE.MathUtils.clamp(selAnn.position[1] - dy * speed, -2, 6).toFixed(2)),
                      selAnn.position[2],
                    ];
                    gestureCallbacksRef.current.onUpdateAnnotationTransform(
                      selAnn.id,
                      nextPos,
                      selAnn.rotation || [0, 0, 0],
                      selAnn.scaleVec || [1, 1, 1],
                      selAnn.localOffset
                    );
                    gestureCallbacksRef.current.onGestureDetected?.('pinch_move', selAnn.id);
                  } else {
                    cameraPresetRef.current = null;
                    orbitRotateDeltaRef.current.azimuth -=
                      dx * 3.6 * latestSettingsRef.current.rotateSpeed;
                    orbitRotateDeltaRef.current.polar -=
                      dy * 2.2 * latestSettingsRef.current.rotateSpeed;
                    triggerInvalidate();
                  }
                }
              }

              prevPointer = { x: ptrX, y: ptrY };

              // Execute unified selection ONLY when 3-second pinch dwell completes
              if (dwellStep.justConfirmed && dwellStep.confirmedTargetKey) {
                const confirmedKey = dwellStep.confirmedTargetKey;
                if (confirmedKey.startsWith('dom:') && hoveredDomTarget) {
                  hoveredDomTarget.click();
                  gestureCallbacksRef.current.onGestureDetected?.('open_content');
                } else if (confirmedKey.startsWith('ann:')) {
                  const annId = confirmedKey.slice(4);
                  const matchedAnn = latestAnnotationsRef.current.find((a) => a.id === annId);
                  if (matchedAnn) {
                    dispatchUnifiedSelectionRef.current({
                      source: 'gesture_pinch',
                      annotation: matchedAnn,
                    });
                  }
                } else if (confirmedKey.startsWith('comp:')) {
                  const compId = confirmedKey.slice(5);
                  dispatchUnifiedSelectionRef.current({
                    source: 'gesture_pinch',
                    componentId: compId,
                    partTitle: rayHit?.partTitle,
                    partSpec: rayHit?.partSpec,
                  });
                }
              }

              // Debounced discrete open-palm pause gesture (never triggers pinch selection!)
              if (analyzed.detectedGesture !== stableGesture) {
                stableGesture = analyzed.detectedGesture;
                stableSince = nowMs;
              } else if (
                (analyzed.isOpenPalm || analyzed.detectedGesture === 'open_palm_close') &&
                nowMs - stableSince >= latestSettingsRef.current.gestureConfirmMs &&
                (analyzed.detectedGesture !== lastDispatchedGesture || nowMs - lastDispatchedAt > 1100)
              ) {
                lastDispatchedGesture = analyzed.detectedGesture;
                lastDispatchedAt = nowMs;
                gesturesPausedRef.current = true;
                setGesturesPaused(true);
                setGestureHudStatus(
                  'Gestos pausados (palma aberta). Clique em "Retomar Gestos" para continuar.'
                );
                gestureCallbacksRef.current.onRequestCloseContentWindow?.();
                gestureCallbacksRef.current.onGestureDetected?.('open_palm_close');
              }

              if (!gesturesPausedRef.current) {
                if (dwellState.status === 'holding') {
                  const elapsedSec = Math.min(
                    3.0,
                    (PINCH_CONFIRM_DURATION_MS - dwellState.remainingMs) / 1000
                  ).toFixed(1);
                  setGestureHudStatus(
                    `Segure a pinça em "${targetLabel || 'Objeto 3D'}": ${elapsedSec}s / 3.0s`
                  );
                } else if (dwellState.status === 'awaiting_release') {
                  setGestureHudStatus(
                    'Seleção confirmada! Afaste os dedos antes de iniciar outra seleção.'
                  );
                } else if (dwellStep.justCanceled) {
                  setGestureHudStatus(
                    'Pinça cancelada — mantenha os dedos unidos sobre o objeto por 3 segundos.'
                  );
                } else if (isPinchingNow && !targetKey) {
                  setGestureHudStatus('Posicione o cursor sobre um componente para selecionar');
                } else if (targetLabel) {
                  setGestureHudStatus(
                    `Sobre "${targetLabel}" · Faça pinça por 3s para abrir conteúdo`
                  );
                } else {
                  setGestureHudStatus(analyzed.hudMessage || 'Mão detectada');
                }
              }
            } else {
              // Hand lost -> cancel active 3s dwell immediately
              dwellState = stepPinchDwellState(dwellState, {
                nowMs,
                handDetected: false,
                paused: gesturesPausedRef.current,
                isPinching: false,
                targetKey: null,
              }).nextState;
              setHandPointer(null);
              gestureCallbacksRef.current.onWorkspaceArea2Cursor?.(null);
              prevPointer = null;
              smoothPointer = null;
              prevTwoHandSpan = null;
              prevTwoHandX = null;
              if (!gesturesPausedRef.current) {
                setGestureHudStatus('Nenhuma mão detectada — posicione a mão na câmera');
              }
            }
          } catch {
            // Keep video frame alive cleanly on transient MediaPipe video-timestamp warnings
          }
        }

        gestureRafRef.current = requestAnimationFrame(tick);
      };

      gestureRafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopGestureCamera();
      const msg =
        err instanceof Error &&
        (err.message.toLowerCase().includes('permission') ||
          err.message.toLowerCase().includes('denied'))
          ? 'Permissão de câmera negada para rastreamento de mãos. Libere nas configurações do navegador ou use mouse/toque.'
          : 'Não foi possível iniciar a câmera para controle por gestos.';
      setGestureError(msg);
      onNotify?.(msg, 'error');
    }
  };

  const switchGestureCameraFacing = () => {
    const nextPreferFront = !latestSettingsRef.current.preferFrontCamera;
    if (onChangeInteractionSettings) {
      onChangeInteractionSettings({
        ...latestSettingsRef.current,
        preferFrontCamera: nextPreferFront,
      });
    }
    if (gesturesActive) {
      void toggleHandGestureMode(nextPreferFront);
    } else {
      onNotify?.(
        nextPreferFront
          ? 'Câmera de gestos definida para Frontal.'
          : 'Câmera de gestos definida para Traseira.',
        'info'
      );
    }
  };

  const stopArCameraStream = () => {
    if (arStreamRef.current) {
      arStreamRef.current.getTracks().forEach((track) => track.stop());
      arStreamRef.current = null;
    }
    if (arVideoRef.current) {
      arVideoRef.current.srcObject = null;
    }
    setArStreamActive(false);
  };

  useEffect(() => {
    if (bgMode !== 'ar_camera' || arFrozenFrameUrl) {
      stopArCameraStream();
      return;
    }

    let cancelled = false;
    setArError(null);

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setArError(
          'Câmera ao vivo indisponível neste navegador. Use "Foto do Celular" abaixo para usar uma imagem da câmera ou galeria.'
        );
        return;
      }

      stopArCameraStream();

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: cameraFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        arStreamRef.current = stream;
        if (arVideoRef.current) {
          arVideoRef.current.srcObject = stream;
          await arVideoRef.current.play().catch(() => undefined);
        }
        setArStreamActive(true);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          setArError(
            msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
              ? 'Permissão de câmera negada. Libere a câmera no navegador ou selecione uma foto do celular como fundo.'
              : 'Não foi possível iniciar a câmera neste dispositivo. Você pode usar uma foto do celular ou galeria como fundo.'
          );
          setArStreamActive(false);
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopArCameraStream();
    };
  }, [bgMode, cameraFacing, arFrozenFrameUrl]);

  useEffect(() => {
    let active = true;
    detectArCapabilities()
      .then((cap) => {
        if (active) setArCapabilities(cap);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      stopArCameraStream();
    };
  }, []);

  const handleStartWebXrSession = async () => {
    const xrNav = navigator as Navigator & {
      xr?: { requestSession: (mode: string, opts?: Record<string, unknown>) => Promise<XRSession> };
    };
    const gl = glInstanceRef.current;
    if (!xrNav.xr || !gl || !arCapabilities?.webXrSupported) {
      onNotify?.('WebXR immersive-ar não é suportado neste dispositivo. Modo 3D/WebAR mantido.', 'info');
      return;
    }
    try {
      const session = await xrNav.xr.requestSession('immersive-ar', {
        optionalFeatures: ['local-floor', 'hit-test', 'dom-overlay'],
        domOverlay: viewerContainerRef.current ? { root: viewerContainerRef.current } : undefined,
      });
      gl.xr.enabled = true;
      await gl.xr.setSession(session);
      setWebXrActive(true);
      session.addEventListener('end', () => {
        setWebXrActive(false);
      });
      onNotify?.('Sessão WebXR (ARCore/ARKit) iniciada!', 'success');
    } catch {
      onNotify?.('Não foi possível iniciar a sessão WebXR nativa. Usando modo 3D convencional.', 'info');
      setWebXrActive(false);
    }
  };

  useEffect(() => {
    if (scene3DImages) {
      setLocalSceneImages(scene3DImages);
      setSelectedSceneImageId((prev) =>
        prev && scene3DImages.some((i) => i.id === prev)
          ? prev
          : scene3DImages[0]?.id || null
      );
    }
  }, [scene3DImages]);

  const effectiveSceneImages = scene3DImages ?? localSceneImages;
  const selectedSceneImage = useMemo(
    () =>
      effectiveSceneImages.find((img) => img.id === selectedSceneImageId) ||
      effectiveSceneImages[0] ||
      null,
    [effectiveSceneImages, selectedSceneImageId]
  );

  const commitSceneImages = (next: Scene3DImageItem[], auditAction?: string) => {
    setLocalSceneImages(next);
    onSceneImagesChange?.(next, auditAction);
  };

  const addImageToScene = (
    name: string,
    imageUrl: string,
    placement: Scene3DImagePlacement = 'stand'
  ) => {
    const defaults = getPlacementDefaults(placement, effectiveSceneImages.length);
    const newItem: Scene3DImageItem = {
      id: `s3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      imageUrl,
      placement,
      position: defaults.position,
      rotationY: defaults.rotationY,
      scale: defaults.scale,
      opacity: 1,
      visible: true,
      addedAt: new Date().toISOString(),
    };
    const next = [...effectiveSceneImages, newItem];
    commitSceneImages(next, `Imagem adicionada ao cenário 3D: ${name}`);
    setSelectedSceneImageId(newItem.id);
    setDockTab('sceneImages');
    setDockCollapsed(false);
    onNotify?.(`Imagem "${name}" posicionada no cenário 3D!`, 'success');
  };

  const handleUploadSceneImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify?.(check.error || 'Imagem inválida.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl) {
        addImageToScene(file.name.replace(/\.[^.]+$/, ''), dataUrl, 'stand');
      }
    };
    reader.onerror = () => onNotify?.('Falha ao ler imagem selecionada.', 'error');
    reader.readAsDataURL(file);
  };

  const updateSelectedSceneImage = (
    patch: Partial<Scene3DImageItem>,
    auditAction?: string
  ) => {
    if (!selectedSceneImage) return;
    const next = effectiveSceneImages.map((img) =>
      img.id === selectedSceneImage.id ? { ...img, ...patch } : img
    );
    commitSceneImages(next, auditAction);
  };

  const removeSceneImage = (imgId: string) => {
    const target = effectiveSceneImages.find((i) => i.id === imgId);
    const next = effectiveSceneImages.filter((i) => i.id !== imgId);
    commitSceneImages(
      next,
      target ? `Imagem removida do cenário 3D: ${target.name}` : 'Imagem removida do cenário 3D'
    );
    setSelectedSceneImageId(next[0]?.id || null);
    onNotify?.('Imagem removida do cenário 3D.', 'info');
  };

  const handleUploadBgPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateUploadedFile(file, 'image');
    if (!check.ok) {
      onNotify?.(check.error || 'Imagem inválida.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl) {
        setArFrozenFrameUrl(null);
        setPhotoBgUrl(dataUrl);
        setPhotoBgLabel(file.name.replace(/\.[^.]+$/, ''));
        setBgMode('photo_bg');
        setDockTab('ar');
        onNotify?.('Foto do celular aplicada como fundo 3D!', 'success');
      }
    };
    reader.onerror = () => onNotify?.('Falha ao ler imagem do celular.', 'error');
    reader.readAsDataURL(file);
  };

  const handleFreezeCameraFrame = () => {
    const video = arVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const off = document.createElement('canvas');
    off.width = video.videoWidth;
    off.height = video.videoHeight;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    if (cameraFacing === 'user') {
      ctx.translate(off.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, off.width, off.height);
    setArFrozenFrameUrl(off.toDataURL('image/jpeg', 0.92));
    onNotify?.('Frame da câmera congelado para ajuste fino do 3D.', 'info');
  };

  const captureCompositeSnapshot = (): string | null => {
    const glUrl = captureFnRef.current?.() ?? null;
    if (bgMode === 'studio') return glUrl;

    const container = viewerContainerRef.current;
    if (!container || !glUrl) return glUrl;

    const width = Math.max(640, container.clientWidth * 2);
    const height = Math.max(480, container.clientHeight * 2);
    const comp = document.createElement('canvas');
    comp.width = width;
    comp.height = height;
    const ctx = comp.getContext('2d');
    if (!ctx) return glUrl;

    ctx.fillStyle = '#101B2D';
    ctx.fillRect(0, 0, width, height);

    const drawCover = (
      source: CanvasImageSource,
      srcW: number,
      srcH: number,
      mirrorX = false
    ) => {
      if (!srcW || !srcH) return;
      const scale = Math.max(width / srcW, height / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const dx = (width - drawW) / 2;
      const dy = (height - drawH) / 2;
      ctx.save();
      if (mirrorX) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(source, dx, dy, drawW, drawH);
      ctx.restore();
    };

    try {
      if (bgMode === 'ar_camera' && !arFrozenFrameUrl && arVideoRef.current) {
        const v = arVideoRef.current;
        if (v.videoWidth > 0 && v.videoHeight > 0) {
          drawCover(v, v.videoWidth, v.videoHeight, cameraFacing === 'user');
        }
      } else if (photoBgImgRef.current && photoBgImgRef.current.complete) {
        const img = photoBgImgRef.current;
        drawCover(img, img.naturalWidth, img.naturalHeight, false);
      }

      const glCanvas = container.querySelector('canvas');
      if (glCanvas) {
        ctx.drawImage(glCanvas, 0, 0, width, height);
      }
      return comp.toDataURL('image/png');
    } catch {
      return glUrl;
    }
  };

  const handleTakePhoto = (silentDownload = false): string | null => {
    const dataUrl = captureCompositeSnapshot();
    if (!dataUrl) {
      onNotify?.('Não foi possível capturar a foto 3D.', 'error');
      return null;
    }
    if (!silentDownload) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${modelName.replace(/[^a-z0-9_-]/gi, '_')}_${
        bgMode === 'studio' ? '3D_Foto' : 'RA_3D'
      }.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    onPhotoCaptured?.(dataUrl);
    onNotify?.(
      bgMode === 'studio' ? 'Foto 3D capturada e salva!' : 'Foto em Realidade Aumentada salva!',
      'success'
    );
    return dataUrl;
  };

  const handleDownloadArPhoto = () => {
    handleTakePhoto(false);
  };

  const updateExplode = (nextVal: number) => {
    const clamped = THREE.MathUtils.clamp(nextVal, 0, 1);
    setExplodeValue(clamped);
    onExplodeChangeExternal?.(clamped);
  };

  useImperativeHandle(viewerRef, () => ({
    captureSnapshot: () => captureCompositeSnapshot(),
    enterFullscreenOnly3D: () => enterFullscreenOnly3D(true),
    exitFullscreen3D: () => exitFullscreen3D(),
    takePhotoSnapshot: () => handleTakePhoto(false),
    focusComponentById: (componentId: string) => focusComponentRef.current?.(componentId),
    resetAll: () => resetAll(),
    exportAsGlb: async () => {
      if (!exportGlbRef.current) {
        onNotify?.('Exportador GLB indisponível no momento.', 'error');
        return;
      }
      await exportGlbRef.current();
    },
    setExplode: (v: number) => updateExplode(v),
    rotateLeft: () => {
      cameraPresetRef.current = null;
      orbitRotateDeltaRef.current.azimuth += 0.38;
      triggerInvalidate();
    },
    rotateRight: () => {
      cameraPresetRef.current = null;
      orbitRotateDeltaRef.current.azimuth -= 0.38;
      triggerInvalidate();
    },
    startAutoRotate: () => {
      applyKinematicsUpdate((p) => ({ ...p, autoOrbit: true }));
      triggerInvalidate();
    },
    stopAutoRotate: () => {
      applyKinematicsUpdate((p) => ({ ...p, autoOrbit: false }));
      triggerInvalidate();
    },
    applyPreset: (preset: CameraPresetId | 'side') => applyCameraPreset(preset),
    zoomIn: () => {
      cameraPresetRef.current = null;
      zoomDeltaRef.current = -1.1;
      triggerInvalidate();
    },
    zoomOut: () => {
      cameraPresetRef.current = null;
      zoomDeltaRef.current = 1.1;
      triggerInvalidate();
    },
    centerCamera: () => centerCamera(),
    highlightPartByKeywords: (keywords: string[]) => {
      const normalized = keywords.map((k) => normalizeVoiceText(k)).filter(Boolean);
      const match = detectedParts.find((p) => {
        const customMeta = componentsMeta?.[p.componentId];
        const haystack = normalizeVoiceText(
          `${p.name} ${p.defaultSpec} ${p.componentId} ${customMeta?.name || ''} ${customMeta?.functionDesc || ''} ${customMeta?.technicalCode || ''}`
        );
        return normalized.some((kw) => haystack.includes(kw));
      });
      if (!match) return false;
      const customMeta = componentsMeta?.[match.componentId];
      setSelectedPart({
        title: customMeta?.name || match.name,
        spec: customMeta?.functionDesc || match.defaultSpec || 'Não cadastrado',
        componentId: match.componentId,
      });
      onSelectComponent?.(match.componentId, match);
      focusComponentRef.current?.(match.componentId);
      triggerInvalidate();
      return true;
    },
    setComponentsDrawerOpen: (open: boolean) => {
      setMobileActiveTab(open ? 'components' : null);
    },
    showInspectionPoints: () => {
      setMobileActiveTab('components');
      if (annotations[0]) {
        onSelectAnnotation?.(annotations[0]);
      }
      triggerInvalidate();
    },
    getSelectedComponentId: () => selectedPart?.componentId || selectedComponentId || null,
    getDetectedComponents: () => detectedParts,
  }));

  useEffect(() => {
    explodeRef.current = explodeValue;
  }, [explodeValue]);

  const stopHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };
  useEffect(() => stopHold, []);

  // Reset kinematics when switching equipment or active 3D asset
  useEffect(() => {
    kinematicsRef.current = { ...INITIAL_KINEMATICS };
    setKinUi({ ...INITIAL_KINEMATICS });
    setExplodeValue(0);
    setSelectedPart(null);
  }, [modelType, activeAsset?.id]);

  const applyKinematicsUpdate = (updater: (prev: KinematicsTarget) => KinematicsTarget) => {
    const next = updater(kinematicsRef.current);
    kinematicsRef.current = next;
    setKinUi({ ...next });
  };

  const startHoldAction = (stepFn: (prev: KinematicsTarget) => KinematicsTarget) => {
    stopHold();
    applyKinematicsUpdate(stepFn);
    holdTimerRef.current = window.setInterval(() => {
      applyKinematicsUpdate(stepFn);
    }, 55);
  };

  // Direct pointer drag manipulation in 3D space (stops OrbitControls temporarily while dragging the implement)
  const startDirectImplementDrag = (
    implementKey: ImplementDragKey,
    startX: number,
    startY: number
  ) => {
    setDraggingImplement(implementKey);
    let lastX = startX;
    let lastY = startY;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - lastX;
      const dy = ev.clientY - lastY;
      lastX = ev.clientX;
      lastY = ev.clientY;

      applyKinematicsUpdate((p) => {
        const next = { ...p, autoCycle: false };
        if (implementKey === 'boom') {
          next.boomAngle = THREE.MathUtils.clamp(p.boomAngle - dy * 0.008, -0.35, 0.58);
        } else if (implementKey === 'stick') {
          next.stickAngle = THREE.MathUtils.clamp(p.stickAngle + dx * 0.009, -0.78, 0.68);
        } else if (implementKey === 'bucket') {
          next.bucketAngle = THREE.MathUtils.clamp(
            p.bucketAngle + (dx - dy) * 0.01,
            -0.95,
            0.88
          );
        } else if (implementKey === 'blade') {
          next.bladeAngle = THREE.MathUtils.clamp(p.bladeAngle - dy * 0.007, -0.32, 0.34);
        } else if (implementKey === 'swing') {
          next.swingAngle = p.swingAngle + dx * 0.012;
        } else if (implementKey === 'dump') {
          next.dumpAngle = THREE.MathUtils.clamp(p.dumpAngle - dy * 0.008, 0, 0.84);
        } else if (implementKey === 'steer') {
          next.steerAngle = THREE.MathUtils.clamp(p.steerAngle + dx * 0.008, -0.45, 0.45);
        } else if (implementKey === 'rod') {
          next.rodExtend = THREE.MathUtils.clamp(p.rodExtend + dx * 0.009, 0, 1.15);
          next.valveState = dx >= 0 ? 'valveA' : 'valveB';
        } else if (implementKey === 'custom') {
          next.selectedCustomPartRotZ = THREE.MathUtils.clamp(
            p.selectedCustomPartRotZ + dx * 0.012,
            -1.4,
            1.4
          );
          next.selectedCustomPartLiftY = THREE.MathUtils.clamp(
            p.selectedCustomPartLiftY - dy * 0.006,
            -0.6,
            1.2
          );
        }
        return next;
      });
    };

    const onUp = () => {
      setDraggingImplement(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const applyCameraPreset = (preset: CameraPresetId | 'side') => {
    const normalized: CameraPresetId = preset === 'side' ? 'right' : preset;
    const bounds = modelBoundsRef.current;
    const distance = Math.max(4.6, bounds.radius * 2.55);
    const pose = computeCameraPresetPose(normalized, bounds.center, distance);
    cameraPresetRef.current = {
      pos: new THREE.Vector3(...pose.position),
      target: new THREE.Vector3(...pose.target),
    };
    triggerInvalidate();
  };

  const centerCamera = () => {
    const targetId = selectedPart?.componentId || selectedComponentId;
    if (targetId && focusComponentRef.current) {
      focusComponentRef.current(targetId);
      triggerInvalidate();
      return;
    }
    applyCameraPreset('iso');
  };

  const toggleIsolatePart = (partId: string) => {
    setLocalIsolatedPartId((prev) => (prev === partId ? null : partId));
    setLocalHiddenPartIds((prev) => prev.filter((id) => id !== partId));
    triggerInvalidate();
  };

  const toggleHidePart = (partId: string) => {
    if (localIsolatedPartId === partId) {
      setLocalIsolatedPartId(null);
    }
    setLocalHiddenPartIds((prev) =>
      prev.includes(partId) ? prev.filter((id) => id !== partId) : [...prev, partId]
    );
    triggerInvalidate();
  };

  const showAllParts = () => {
    setLocalIsolatedPartId(null);
    setLocalHiddenPartIds([]);
    triggerInvalidate();
  };

  const handleDownloadOfflineAsset = async () => {
    if (!activeAsset || downloadingOfflineAsset) return;
    setDownloadingOfflineAsset(true);
    try {
      let blob: Blob | null = null;
      if (activeAsset.fileServerUrl) {
        const res = await fetch(buildAppAssetUrl(activeAsset.fileServerUrl, activeAppId), {
          credentials: 'include',
        });
        if (!res.ok) {
          throw new Error(`Erro HTTP ${res.status}`);
        }
        blob = await res.blob();
      } else if (activeAsset.fileDataUrl) {
        const res = await fetch(activeAsset.fileDataUrl);
        blob = await res.blob();
      }
      if (!blob) {
        throw new Error('Arquivo binário indisponível para gravação offline.');
      }
      await saveBinary3DAssetLocal({
        id: activeAsset.id,
        fileName: activeAsset.fileName || `${activeAsset.name}.glb`,
        mimeType: blob.type || 'model/gltf-binary',
        size: blob.size,
        blob,
        savedAt: new Date().toISOString(),
      });
      setLocalCachedAssetIds((prev) => {
        const next = new Set(prev);
        next.add(activeAsset.id);
        return next;
      });
      onAssetCachedOffline?.(activeAsset.id);
      onNotify?.(`"${activeAsset.name}" salvo no dispositivo para uso offline.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao salvar modelo offline.';
      onNotify?.(msg, 'error');
    } finally {
      setDownloadingOfflineAsset(false);
    }
  };

  const resetAll = () => {
    setExplodeValue(0);
    setSelectedPart(null);
    setLocalIsolatedPartId(null);
    setLocalHiddenPartIds([]);
    kinematicsRef.current = { ...INITIAL_KINEMATICS };
    setKinUi({ ...INITIAL_KINEMATICS });
    applyCameraPreset('iso');
    triggerInvalidate();
  };

  const isCustomModel = Boolean(
    activeAsset &&
      (activeAsset.sourceKind === 'glb' ||
        activeAsset.sourceKind === 'gltf' ||
        activeAsset.sourceKind === 'stl' ||
        activeAsset.sourceKind === 'obj')
  );

  const effectiveType: MiningModel3DType = activeAsset?.aiDetectedKind || modelType;

  const dragLabelMap: Record<ImplementDragKey, string> = {
    boom: 'Lança Principal',
    stick: 'Braço (Stick)',
    bucket: 'Caçamba',
    blade: 'Lâmina Frontal',
    swing: 'Torre Giratória',
    dump: 'Báscula',
    steer: 'Direção das Rodas',
    rod: 'Haste do Cilindro',
    custom: selectedPart?.title || 'Subconjunto 3D',
  };

  const transparentBg =
    bgMode === 'ar_camera' || (bgMode === 'photo_bg' && Boolean(photoBgUrl));

  const effectiveHiddenPartIds = useMemo(() => {
    const set = new Set<string>(localHiddenPartIds);
    if (componentsMeta) {
      Object.entries(componentsMeta).forEach(([cid, meta]) => {
        if (meta?.hidden) set.add(cid);
      });
    }
    return Array.from(set);
  }, [localHiddenPartIds, componentsMeta]);

  const mobileParts: Mobile3DPartItem[] = useMemo(() => {
    const hiddenSet = new Set(effectiveHiddenPartIds);
    return detectedParts.map((part) => {
      const customMeta = componentsMeta?.[part.componentId];
      return {
        id: part.componentId,
        name: customMeta?.name || part.name,
        subtitle: customMeta?.functionDesc || part.defaultSpec || undefined,
        isHidden: hiddenSet.has(part.componentId),
        isIsolated: localIsolatedPartId === part.componentId,
      };
    });
  }, [detectedParts, componentsMeta, effectiveHiddenPartIds, localIsolatedPartId]);

  const activePartIdForMobile = selectedPart?.componentId || selectedComponentId || null;
  const selectedDetectedForMobile = useMemo(
    () => detectedParts.find((d) => d.componentId === activePartIdForMobile) || null,
    [detectedParts, activePartIdForMobile]
  );
  const selectedMetaForMobile =
    activePartIdForMobile && componentsMeta ? componentsMeta[activePartIdForMobile] || null : null;

  const offlineInfo = useMemo(
    () => resolveAssetOfflineAvailability(activeAsset, combinedCachedAssetIds),
    [activeAsset, combinedCachedAssetIds]
  );

  return (
    <div
      ref={viewerContainerRef}
      className={
        isFullscreen3D
          ? `fixed inset-0 z-50 w-screen h-[100dvh] bg-[#101B2D] select-none flex ${
              isMobile3D && isLandscape ? 'flex-row' : 'flex-col'
            }`
          : isMobile3D
          ? isLandscape
            ? 'relative w-full h-[78dvh] min-h-[360px] max-h-[680px] rounded-xl overflow-hidden bg-[#101B2D] border border-[#202A36] select-none flex flex-row'
            : 'relative w-full h-[80dvh] min-h-[460px] max-h-[820px] rounded-xl overflow-hidden bg-[#101B2D] border border-[#202A36] select-none flex flex-col'
          : fillParent
          ? 'relative w-full h-full min-h-[500px] rounded-xl overflow-hidden bg-[#101B2D] border border-[#202A36] select-none'
          : 'relative w-full h-[500px] sm:h-[560px] rounded-xl overflow-hidden bg-[#101B2D] border border-[#202A36] select-none'
      }
    >
      {/* Background Media Layer (Live AR Camera or Mobile Photo/Gallery Image) */}
      {bgMode === 'ar_camera' && !arFrozenFrameUrl && (
        <video
          ref={arVideoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover z-0 pointer-events-none ${
            cameraFacing === 'user' ? '-scale-x-100' : ''
          }`}
        />
      )}

      {((bgMode === 'ar_camera' && arFrozenFrameUrl) ||
        (bgMode === 'photo_bg' && photoBgUrl)) && (
        <img
          ref={photoBgImgRef}
          src={(bgMode === 'ar_camera' ? arFrozenFrameUrl : photoBgUrl) || ''}
          referrerPolicy="no-referrer"
          alt="Imagem de fundo do celular para visualização 3D"
          className="absolute inset-0 w-full h-full object-cover z-0 pointer-events-none"
        />
      )}

      {/* Camera Permission / Fallback Helper Banner (non-blocking for 3D or photo upload) */}
      {bgMode === 'ar_camera' && arError && !arFrozenFrameUrl && (
        <div className="absolute inset-x-3 top-24 z-20 mx-auto max-w-md rounded-xl bg-[#101B2D]/95 border border-amber-500/40 p-3 text-white shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-amber-400">Câmera RA indisponível</p>
              <p className="text-[11px] text-slate-200 mt-0.5 leading-snug">{arError}</p>
            </div>
            <button
              type="button"
              onClick={() => setBgMode('studio')}
              className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-[#202A36] cursor-pointer"
              aria-label="Fechar aviso da câmera"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCameraFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-xs font-semibold cursor-pointer"
            >
              Tentar Outra Câmera
            </button>
            <label className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5" />
              Foto do Celular
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleUploadBgPhoto}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {/* React Three Fiber Interactive 3D Canvas */}
      <div
        ref={canvasContainerRef}
        className="relative z-[1] flex-1 min-w-0 min-h-0 w-full h-full touch-none overscroll-contain"
      >
        <CanvasErrorBoundary
          resetKey={`${modelType}-${activeAsset?.id || 'default'}-${loadRetryKey}`}
          fallback={(retry) => (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white">
              <Layers className="w-8 h-8 text-[#F28C28] mb-3" />
              <p className="text-sm font-semibold">
                Visualizador 3D Interativo Indisponível neste Dispositivo
              </p>
              <p className="text-xs text-slate-300 mt-1 max-w-md">
                WebGL encontrou um problema ou não está habilitado neste navegador. Você pode tentar recarregar ou usar a aba Fotografia e PDFs para {manufacturer} {modelName}.
              </p>
              <button
                type="button"
                onClick={retry}
                className="mt-4 min-h-[48px] px-4 py-2 rounded-lg bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Recarregar Cena 3D
              </button>
            </div>
          )}
        >
          <Canvas
            frameloop="demand"
            shadows={resolvedQuality.shadows}
            dpr={resolvedQuality.dpr}
            camera={{ position: [5.6, 3.6, 6.0], fov: 42, near: 0.05, far: 200 }}
            gl={{
              alpha: true,
              preserveDrawingBuffer: true,
              antialias: resolvedQuality.antialias,
              powerPreference: 'high-performance',
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.12,
            }}
            style={{ background: 'transparent', touchAction: 'none' }}
            className={
              draggingImplement
                ? 'cursor-grabbing'
                : interactionMode === 'manipulate'
                ? 'cursor-pointer'
                : 'cursor-grab active:cursor-grabbing'
            }
          >
            <MiningEquipmentScene
              modelType={modelType}
              modelName={modelName}
              activeAsset={activeAsset}
              activeTextureImageUrl={activeTextureImageUrl}
              scene3DImages={effectiveSceneImages}
              selectedSceneImageId={selectedSceneImageId}
              isSoftwareGl={isSoftwareGl || resolvedQuality.preset === 'low'}
              transparentBg={transparentBg}
              showArFloorGrid={showArFloorGrid}
              arModelScale={arModelScale}
              arOffsetY={arOffsetY}
              interactionMode={interactionMode}
              explodeRef={explodeRef}
              kinematicsRef={kinematicsRef}
              cameraPresetRef={cameraPresetRef}
              zoomDeltaRef={zoomDeltaRef}
              orbitRotateDeltaRef={orbitRotateDeltaRef}
              orbitControlsRef={orbitControlsRef}
              selectedCustomPartRef={selectedCustomPartRef}
              componentsMeta={componentsMeta}
              annotations={annotations}
              faultMarkers={faultMarkers}
              activeScenario={activeScenario}
              selectedComponentId={selectedComponentId}
              selectedAnnotationId={selectedAnnotationId}
              hoveredAnnotationId={hoveredAnnotationId}
              canTransformAnnotations={workspaceMode === 'instructor'}
              transformMode={transformMode}
              onDraggingTransformChange={setDraggingAnnotationTransform}
              onTransformAnnotationEnd={onUpdateAnnotationTransform}
              raycastBridgeRef={raycastBridgeRef}
              xrayMode={xrayMode}
              optimizeTextures={optimizeTextures || resolvedQuality.preset !== 'high'}
              placementAnnotationDraft={placementAnnotationDraft}
              focusComponentRef={focusComponentRef}
              exportGlbRef={exportGlbRef}
              loadRetryKey={loadRetryKey}
              isolatedPartId={localIsolatedPartId}
              hiddenPartIds={effectiveHiddenPartIds}
              onInvalidateRef={invalidateFnRef}
              activeAppId={activeAppId}
              onAssetCachedOffline={(assetId) => {
                setLocalCachedAssetIds((prev) => {
                  const next = new Set(prev);
                  next.add(assetId);
                  return next;
                });
                onAssetCachedOffline?.(assetId);
              }}
              onWebglContextChange={setWebglLost}
              emptyScene={emptyScene}
              modelBoundsRef={modelBoundsRef}
              onModelBoundsChange={(nextBounds) => {
                modelBoundsRef.current = nextBounds;
                setModelBounds(nextBounds);
              }}
              onSingleMeshDetected={(single) => {
                setIsSingleMeshModel(single);
                onSingleMeshChange?.(single);
              }}
              onDoubleTapPart={(componentId) => {
                if (componentId) {
                  focusComponentRef.current?.(componentId);
                  triggerInvalidate();
                }
              }}
              onComponentsDetected={(list) => {
                setDetectedParts(list);
                onComponentsDetected?.(list);
              }}
              onSelectPart={(title, spec, implementKey, _mesh, componentId, detectedMeta) => {
                dispatchUnifiedSelectionRef.current({
                  source: 'mouse',
                  componentId,
                  partTitle: title,
                  partSpec: spec,
                  implementKey,
                  detectedMeta,
                });
              }}
              onPlaceAnnotationAtPoint={onPlaceAnnotationAtPoint}
              onSelectAnnotation={(ann) => {
                dispatchUnifiedSelectionRef.current({
                  source: 'mouse',
                  annotation: ann,
                });
              }}
              onSelectSceneImage={(imgItem) => {
                setSelectedSceneImageId(imgItem.id);
                setDockTab('sceneImages');
                setDockCollapsed(false);
                setSelectedPart({
                  title: `Imagem 3D: ${imgItem.name}`,
                  spec: `Posição (${imgItem.position.map((v) => v.toFixed(1)).join(', ')}) · Escala ${imgItem.scale.toFixed(1)}x`,
                });
              }}
              onSyncKinematicsUi={(next) => setKinUi(next)}
              onStartDirectImplementDrag={startDirectImplementDrag}
              onCustomLoadState={({ loading, progress, stage, error, hasAnim }) => {
                setLoadingCustomModel(loading);
                setLoadProgress(progress);
                setLoadStage(stage);
                setCustomLoadError(error);
                setHasCustomAnimations(hasAnim);
              }}
              onCaptureRef={captureFnRef}
              onGlReady={(gl) => {
                glInstanceRef.current = gl;
              }}
            />

            <OrbitControls
              ref={orbitControlsRef}
              makeDefault
              enabled={draggingImplement === null && !draggingAnnotationTransform}
              enableDamping={resolvedQuality.preset !== 'low' && !isSoftwareGl}
              dampingFactor={0.07}
              enableZoom
              enableRotate
              enablePan
              screenSpacePanning
              touches={{
                ONE: THREE.TOUCH.ROTATE,
                TWO: THREE.TOUCH.DOLLY_PAN,
              }}
              autoRotate={kinUi.autoOrbit}
              autoRotateSpeed={1.6}
              minDistance={Math.max(0.45, modelBounds.radius * 0.35)}
              maxDistance={Math.max(24, modelBounds.radius * 8)}
              maxPolarAngle={Math.PI / 2 - 0.04}
              target={modelBounds.center}
              onStart={() => {
                cameraPresetRef.current = null;
              }}
              onChange={() => {
                triggerInvalidate();
              }}
            />
          </Canvas>
        </CanvasErrorBoundary>

        {/* Hand-tracking 3D virtual pointer cursor with 3-second circular dwell progress */}
        {gesturesActive && handPointer && effectiveInteractionSettings.showGestureCursor !== false && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{
              left: `${(handPointer.x * 100).toFixed(2)}%`,
              top: `${(handPointer.y * 100).toFixed(2)}%`,
            }}
          >
            <div className="relative w-11 h-11 flex items-center justify-center">
              {handPointer.pinching && handPointer.pinchProgress > 0 && !handPointer.awaitingRelease && (
                <svg className="w-11 h-11 -rotate-90" viewBox="0 0 40 40" aria-hidden="true">
                  <circle
                    cx="20"
                    cy="20"
                    r="16"
                    fill="none"
                    stroke="rgba(16,27,45,0.65)"
                    strokeWidth="3.5"
                  />
                  <circle
                    cx="20"
                    cy="20"
                    r="16"
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray={100.53}
                    strokeDashoffset={100.53 * (1 - Math.min(1, Math.max(0, handPointer.pinchProgress)))}
                  />
                </svg>
              )}
              <span
                className={`absolute w-5 h-5 rounded-full border-2 shadow-lg transition-transform ${
                  handPointer.awaitingRelease
                    ? 'scale-75 bg-sky-400 border-white'
                    : handPointer.pinching
                    ? 'scale-75 bg-emerald-400 border-white'
                    : 'bg-[#F28C28]/45 border-[#F28C28]'
                }`}
              />
            </div>
            {(handPointer.targetLabel || (handPointer.pinching && handPointer.pinchProgress > 0)) && (
              <span className="mt-0.5 px-2 py-0.5 rounded bg-[#101B2D]/95 text-[10px] font-bold text-[#F28C28] whitespace-nowrap border border-[#F28C28]/50 tabular-nums">
                {handPointer.awaitingRelease
                  ? 'Selecionado · Afaste os dedos'
                  : handPointer.pinching && handPointer.pinchProgress > 0
                  ? `${handPointer.targetLabel ? `${handPointer.targetLabel} · ` : ''}${Math.min(
                      3.0,
                      (PINCH_CONFIRM_DURATION_MS - handPointer.remainingMs) / 1000
                    ).toFixed(1)}s / 3.0s`
                  : handPointer.targetLabel}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Hidden/PiP Local Hand-Tracking Video + 21-Landmark Canvas */}
      {(gesturesActive || gestureLoading) && (
        <div
          className={`fixed sm:absolute bottom-24 right-3 z-20 rounded-xl overflow-hidden border border-[#F28C28]/70 bg-[#101B2D] shadow-xl transition-opacity ${
            gesturesActive && !fullscreenHideHud ? 'w-36 h-28 opacity-95' : 'w-1 h-1 opacity-0 pointer-events-none'
          }`}
        >
          <video
            ref={gestureVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${
              effectiveInteractionSettings.preferFrontCamera ? '-scale-x-100' : ''
            }`}
          />
          <canvas
            ref={gestureCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />
          <div className="absolute bottom-1 inset-x-1 px-1.5 py-0.5 rounded bg-[#101B2D]/90 text-[9px] font-mono text-[#F28C28] text-center truncate">
            Rastreamento Local
          </div>
        </div>
      )}

      {/* Empty Scene State — When default model removed or no model selected */}
      {emptyScene && !loadingCustomModel && (
        <div className="absolute inset-0 z-15 flex items-center justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-[#101B2D]/95 border border-[#F28C28]/50 p-5 text-center text-white shadow-2xl space-y-3">
            <div className="w-12 h-12 rounded-xl bg-[#F28C28]/15 border border-[#F28C28]/40 text-[#F28C28] flex items-center justify-center mx-auto">
              <Box className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Selecionar modelo 3D</h3>
              <p className="text-xs text-slate-300 mt-1">
                Nenhum modelo 3D ativo na tela. Selecione um arquivo da Biblioteca 3D independente ou importe um novo modelo (GLB, GLTF, OBJ ou STL). Os arquivos salvos permanecem preservados.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onOpenModelManager && (
                <button
                  type="button"
                  onClick={onOpenModelManager}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  Gerenciador 3D
                </button>
              )}
              {onOpenLibrary && (
                <button
                  type="button"
                  onClick={onOpenLibrary}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B2738] hover:bg-[#26364c] border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4 text-[#F28C28]" />
                  Abrir Biblioteca 3D
                </button>
              )}
              {onImport3DFile && (
                <label className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B2738] hover:bg-[#26364c] border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-4 h-4 text-sky-400" />
                  Importar GLB / GLTF / OBJ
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
            </div>
          </div>
        </div>
      )}

      {/* Single-Mesh Model Notice */}
      {!emptyScene && isSingleMeshModel && !isMobile3D && !(isFullscreen3D && fullscreenHideHud) && (
        <div className="absolute bottom-[17rem] left-3 z-10 max-w-sm rounded-lg bg-[#101B2D]/90 border border-amber-400/50 px-3 py-1.5 text-[11px] text-amber-200 flex items-center gap-2 shadow">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Modelo de malha única — seleção individual de subcomponentes indisponível.</span>
        </div>
      )}

      {/* Voice Command Live HUD Status & AI Instructor Subtitles (5-state non-pulsing indicator) */}
      {!isMobile3D &&
        (voiceActive || voiceStatus || instructorSpeaking || instructorSubtitle) &&
        !(isFullscreen3D && fullscreenHideHud) && (
          <div
            role="status"
            aria-live="polite"
            className={`absolute top-12 left-1/2 -translate-x-1/2 z-20 max-w-[90%] sm:max-w-lg rounded-xl px-3 py-2 text-[11px] font-semibold border bg-[#101B2D]/95 text-white shadow-lg flex flex-col gap-1 ${
              voiceEngineState === 'error'
                ? 'border-red-500/80'
                : instructorSpeaking || voiceEngineState === 'speaking'
                ? 'border-amber-400/80'
                : voiceEngineState === 'processing'
                ? 'border-sky-400/80'
                : voiceEngineState === 'listening' || voiceActive
                ? 'border-emerald-400/80'
                : 'border-slate-500/70'
            }`}
          >
            <div className="flex items-center gap-2">
              {instructorSpeaking || voiceEngineState === 'speaking' ? (
                <Volume2 className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              ) : voiceEngineState === 'error' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-400" />
              ) : voiceEngineState === 'processing' ? (
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              ) : voiceEngineState === 'listening' || voiceActive ? (
                <Mic className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              ) : (
                <MicOff className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              )}
              <span className="truncate font-bold">
                {instructorSpeaking || voiceEngineState === 'speaking'
                  ? 'Instrutor falando'
                  : voiceStatus ||
                    (voiceEngineState === 'listening'
                      ? 'Estou ouvindo...'
                      : voiceEngineState === 'processing'
                      ? 'Processando sua pergunta...'
                      : 'Comando de voz desativado.')}
              </span>
              {(instructorSpeaking || voiceEngineState === 'speaking') && onStopSpeaking && (
                <button
                  type="button"
                  onClick={onStopSpeaking}
                  className="ml-1 px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <VolumeX className="w-3 h-3" />
                  Parar fala
                </button>
              )}
              {onHelpVoice && (
                <button
                  type="button"
                  onClick={onHelpVoice}
                  aria-label="Comandos de voz"
                  className="px-1.5 py-0.5 rounded bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <HelpCircle className="w-3 h-3 text-[#F28C28]" />
                  Ajuda
                </button>
              )}
            </div>
            {instructorSubtitle && (
              <p className="text-[11px] text-slate-200 font-normal leading-snug line-clamp-3">
                {instructorSubtitle}
              </p>
            )}
          </div>
        )}

      {/* Honest Gesture Status / Error HUD Toast */}
      {(gestureHudStatus || gestureError) && !(isFullscreen3D && fullscreenHideHud) && (
        <div
          className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[92%] rounded-lg px-3 py-1.5 text-[11px] font-bold border shadow-md flex flex-wrap items-center gap-2 ${
            gestureError
              ? 'bg-[#101B2D] border-red-500 text-red-300'
              : gesturesPaused
              ? 'bg-[#101B2D] border-amber-400 text-amber-200'
              : 'bg-[#101B2D] border-[#F28C28]/70 text-white'
          }`}
        >
          <Hand className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
          <span className="truncate max-w-[260px] sm:max-w-sm">{gestureError || gestureHudStatus}</span>
          {gesturesActive && gesturesPaused && (
            <button
              type="button"
              onClick={() => {
                gesturesPausedRef.current = false;
                setGesturesPaused(false);
                setGestureHudStatus('Gestos 3D retomados · Aponte ou faça pinça');
              }}
              className="px-2 py-0.5 rounded bg-emerald-500 text-[#101B2D] text-[10px] font-bold cursor-pointer"
            >
              Retomar Gestos
            </button>
          )}
          {gesturesActive && (
            <button
              type="button"
              onClick={switchGestureCameraFacing}
              title="Alternar câmera frontal/traseira"
              className="px-2 py-0.5 rounded bg-[#202A36] hover:bg-[#2c3a4a] text-sky-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <SwitchCamera className="w-3 h-3" />
              {effectiveInteractionSettings.preferFrontCamera ? 'Frontal' : 'Traseira'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setGestureError(null);
              setGestureHudStatus(null);
            }}
            aria-label="Fechar aviso de gestos"
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Progressive 25MB 3D Loading Overlay */}
      {loadingCustomModel && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#101B2D]/85 p-4 pointer-events-none">
          <div className="w-full max-w-sm rounded-xl bg-[#131E2E] border border-[#F28C28]/50 p-4 text-white space-y-2.5 shadow-xl">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[#F28C28]">Carregando Modelo 3D</span>
              <span className="font-mono">{loadProgress !== null ? `${loadProgress}%` : '...'}</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#202A36] overflow-hidden">
              <div
                className="h-full bg-[#F28C28] transition-all duration-200"
                style={{ width: `${Math.max(8, loadProgress || 15)}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-300">{loadStage || 'Preparando geometria e texturas...'}</p>
          </div>
        </div>
      )}

      {/* Custom Model Load Error & Retry Banner */}
      {!loadingCustomModel && customLoadError && (
        <div className="absolute inset-x-3 top-14 z-25 mx-auto max-w-md rounded-xl bg-[#101B2D]/95 border border-red-500/70 p-4 text-white shadow-xl">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-red-300">Falha ao carregar modelo 3D</p>
              <p className="text-xs text-slate-200 mt-1 leading-snug">{customLoadError}</p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCustomLoadError(null);
                setLoadRetryKey((k) => k + 1);
              }}
              className="min-h-[48px] px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Tentar novamente
            </button>
          </div>
        </div>
      )}

      {/* WebGL Context Lost Recovery Overlay */}
      {webglLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#101B2D]/90 p-4 text-center text-white">
          <div className="max-w-sm rounded-xl bg-[#131E2E] border border-amber-500/60 p-4 space-y-3">
            <AlertTriangle className="w-7 h-7 text-amber-400 mx-auto" />
            <p className="text-sm font-bold">Memória gráfica 3D reiniciada</p>
            <p className="text-xs text-slate-300">
              O navegador liberou o contexto WebGL em segundo plano. Reduza a qualidade para Média/Baixa se o aparelho aquecer.
            </p>
            <button
              type="button"
              onClick={() => {
                setWebglLost(false);
                setQualityPreset('low');
                setLoadRetryKey((k) => k + 1);
              }}
              className="min-h-[48px] w-full px-4 rounded-xl bg-[#F28C28] text-[#101B2D] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recarregar Cena 3D
            </button>
          </div>
        </div>
      )}

      {/* Placement Mode Banner when inserting arrows/markers directly on 3D */}
      {placementAnnotationDraft?.active && !(isFullscreen3D && fullscreenHideHud) && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-xl bg-emerald-500 text-[#101B2D] px-3.5 py-2 text-xs font-bold shadow-lg flex items-center gap-2 pointer-events-none">
          <Sparkles className="w-4 h-4 shrink-0" />
          Clique em qualquer peça do modelo 3D para fixar: {placementAnnotationDraft.type.replace('_', ' ')}
        </div>
      )}

      {!isMobile3D && (<>
      {/* Top-Left Minimal Spec & Interaction Mode Badge (hidden in pure 3D fullscreen) */}
      {!(isFullscreen3D && fullscreenHideHud) && (
      <div className="absolute top-3 left-3 z-10 max-w-[74%] space-y-2">
        <div className="bg-[#101B2D]/95 border border-white/15 rounded-lg px-3 py-2 text-white">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#F28C28] truncate">
            {manufacturer} · {modelName} {activeAsset ? `· ${activeAsset.name}` : ''}
          </p>
          <p className="text-xs text-slate-200 mt-0.5">
            {draggingImplement
              ? `Movendo em tempo real: ${dragLabelMap[draggingImplement]}`
              : selectedPart
              ? selectedPart.title
              : interactionMode === 'manipulate'
              ? 'Arraste qualquer implemento (caçamba, lâmina, lança) direto no 3D'
              : 'Arraste para girar · Pinça/Scroll para zoom · Toque nas peças'}
          </p>
          {selectedPart && !draggingImplement && (
            <p className="text-[11px] text-slate-400 mt-0.5 max-w-xs leading-snug">
              {selectedPart.spec}
            </p>
          )}
          {selectedPart && (selectedPart.componentId || selectedComponentId) && onOpenInspectionForSelected && (
            <button
              type="button"
              onClick={onOpenInspectionForSelected}
              className="mt-1.5 min-h-[30px] px-2.5 py-1 rounded-md bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Search className="w-3 h-3" />
              Modo Inspeção / Anexos da Peça
            </button>
          )}
          {customLoadError && (
            <p className="text-[11px] text-red-400 mt-1 font-semibold">{customLoadError}</p>
          )}
        </div>

        {/* Mode Switcher: Camera Orbit/Zoom, Implement Drag, AR Live Camera & Mobile Photo Backdrop */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#101B2D]/95 border border-white/15">
          <button
            type="button"
            onClick={() => setInteractionMode('orbit')}
            className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
              interactionMode === 'orbit'
                ? 'bg-[#F28C28] text-[#101B2D]'
                : 'text-slate-200 hover:bg-[#202A36]'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5" />
            Girar &amp; Zoom 3D
          </button>
          <button
            type="button"
            onClick={() => setInteractionMode('manipulate')}
            className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
              interactionMode === 'manipulate'
                ? 'bg-emerald-500 text-[#101B2D]'
                : 'text-slate-200 hover:bg-[#202A36]'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            Arrastar Implementos
          </button>
          {onOpenInspectionForSelected && (
            <button
              type="button"
              onClick={onOpenInspectionForSelected}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                selectedComponentId
                  ? 'bg-amber-400 text-[#101B2D]'
                  : 'text-slate-200 hover:bg-[#202A36]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Modo Inspeção
            </button>
          )}
          {onToggleXrayExternal && (
            <button
              type="button"
              onClick={onToggleXrayExternal}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                xrayMode
                  ? 'bg-cyan-400 text-[#101B2D]'
                  : 'text-slate-200 hover:bg-[#202A36]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Interno (Raio-X)
            </button>
          )}
          {arCapabilities?.webArCameraSupported ? (
            <button
              type="button"
              onClick={() => {
                if (bgMode === 'ar_camera') {
                  setBgMode('studio');
                  setArFrozenFrameUrl(null);
                } else {
                  setArFrozenFrameUrl(null);
                  setBgMode('ar_camera');
                  setDockTab('ar');
                  setDockCollapsed(false);
                }
              }}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                bgMode === 'ar_camera'
                  ? 'bg-sky-400 text-[#101B2D]'
                  : 'text-slate-200 hover:bg-[#202A36]'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              {bgMode === 'ar_camera' ? 'Sair da Câmera RA' : 'Câmera RA'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDockTab('ar');
                setDockCollapsed(false);
                onNotify?.(
                  arCapabilities?.statusSummary || 'RA não suportada neste dispositivo. Usando Modo 3D convencional.',
                  'info'
                );
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 text-amber-300 bg-[#202A36]/90 cursor-pointer"
              title="Verificar requisitos de Realidade Aumentada"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              RA Indisponível (3D)
            </button>
          )}
          <label
            className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
              bgMode === 'photo_bg'
                ? 'bg-purple-400 text-[#101B2D]'
                : 'text-slate-200 hover:bg-[#202A36]'
            }`}
            title="Tirar foto ou escolher imagem do celular como fundo 3D"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Fundo Foto Celular
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleUploadBgPhoto}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => toggleHandGestureMode()}
            disabled={gestureLoading}
            className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
              gesturesActive
                ? gesturesPaused
                  ? 'bg-amber-400 text-[#101B2D]'
                  : 'bg-emerald-500 text-[#101B2D]'
                : 'text-slate-200 hover:bg-[#202A36] border border-[#F28C28]/40'
            }`}
            title="Ativar controle 3D local por gestos das mãos via webcam"
          >
            <Hand className="w-3.5 h-3.5 text-[#F28C28]" />
            {gestureLoading
              ? 'Iniciando Gestos...'
              : gesturesActive
              ? gesturesPaused
                ? 'Gestos Pausados'
                : 'Gestos 3D Ativos'
              : 'Controle 3D por Gestos'}
          </button>
          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${
                voiceEngineState === 'error'
                  ? 'bg-red-600 text-white border-red-400'
                  : instructorSpeaking || voiceEngineState === 'speaking'
                  ? 'bg-amber-400 text-[#101B2D] border-amber-300'
                  : voiceEngineState === 'processing'
                  ? 'bg-sky-400 text-[#101B2D] border-sky-300'
                  : voiceActive || voiceEngineState === 'listening'
                  ? 'bg-emerald-500 text-[#101B2D] border-emerald-400'
                  : 'text-slate-200 hover:bg-[#202A36] border-sky-400/40'
              }`}
              title="Ativar ou desativar comandos de voz (Português / Inglês)"
            >
              {instructorSpeaking || voiceEngineState === 'speaking' ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : voiceActive ? (
                <Mic className="w-3.5 h-3.5" />
              ) : (
                <MicOff className="w-3.5 h-3.5 text-slate-400" />
              )}
              {instructorSpeaking || voiceEngineState === 'speaking'
                ? 'Instrutor falando'
                : voiceEngineState === 'processing'
                ? 'Processando...'
                : voiceEngineState === 'error'
                ? 'Erro Voz'
                : voiceActive
                ? 'Ouvindo...'
                : 'Voz 3D'}
            </button>
          )}
          {onOpenModelManager && (
            <button
              type="button"
              onClick={onOpenModelManager}
              className="min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 text-slate-950 bg-[#F28C28] hover:bg-[#e07d1d] cursor-pointer"
              title="Abrir Gerenciador de Modelos 3D (Dispositivo e Google Drive)"
            >
              <Layers className="w-3.5 h-3.5" />
              Gerenciador 3D
            </button>
          )}
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 text-slate-200 hover:bg-[#202A36] border border-white/15 cursor-pointer"
              title="Abrir Biblioteca 3D independente"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#F28C28]" />
              Biblioteca 3D
            </button>
          )}
          {onRemoveCurrentModel && !emptyScene && (
            <button
              type="button"
              onClick={onRemoveCurrentModel}
              className="min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 text-amber-300 hover:bg-red-950/60 border border-amber-500/30 cursor-pointer"
              title="Remover modelo da tela principal sem excluir os arquivos salvos"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar Tela
            </button>
          )}
          {onOpenInteractionSettings && (
            <button
              type="button"
              onClick={onOpenInteractionSettings}
              className="min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 text-slate-200 hover:bg-[#202A36] cursor-pointer"
              title="Configurações de Gestos, Câmera e Sensibilidade"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
              Config. Gestos
            </button>
          )}
        </div>
      </div>
      )}

      {/* Top-Right Compact Zoom, Orbit, Photo & Fullscreen Touch Strip */}
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5">
        {isFullscreen3D && (
          <div className="flex items-center gap-1.5 mb-1">
            <button
              type="button"
              onClick={() => handleTakePhoto(false)}
              title="Tirar Foto 3D"
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow"
            >
              <Camera className="w-4 h-4" />
              Tirar Foto
            </button>
            <button
              type="button"
              onClick={() => setFullscreenHideHud((v) => !v)}
              title={fullscreenHideHud ? 'Mostrar Controles 3D' : 'Somente Imagem 3D'}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#101B2D]/95 border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#F28C28]" />
              {fullscreenHideHud ? 'Controles' : 'Só 3D'}
            </button>
            <button
              type="button"
              onClick={exitFullscreen3D}
              title="Sair da Tela Cheia"
              aria-label="Sair da Tela Cheia"
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#101B2D]/95 border border-white/20 text-white hover:border-red-400 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Minimize2 className="w-4 h-4 text-red-400" />
              Sair
            </button>
          </div>
        )}

        {!(isFullscreen3D && fullscreenHideHud) && (
          <>
            {!isFullscreen3D && (
              <>
                <button
                  type="button"
                  onClick={() => enterFullscreenOnly3D(true)}
                  title="Tela Cheia somente com a Imagem 3D"
                  aria-label="Tela Cheia somente com a Imagem 3D"
                  className="w-9 h-9 rounded-lg bg-[#101B2D]/95 border border-white/15 text-white hover:border-[#F28C28] flex items-center justify-center cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4 text-[#F28C28]" />
                </button>
                <button
                  type="button"
                  onClick={() => handleTakePhoto(false)}
                  title="Tirar Foto 3D"
                  aria-label="Tirar Foto 3D"
                  className="w-9 h-9 rounded-lg bg-[#101B2D]/95 border border-white/15 text-white hover:border-emerald-400 flex items-center justify-center cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-emerald-400" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                cameraPresetRef.current = null;
                zoomDeltaRef.current = -0.9;
              }}
              title="Aproximar Zoom"
              aria-label="Aproximar Zoom"
              className="w-9 h-9 rounded-lg bg-[#101B2D]/95 border border-white/15 text-white hover:border-[#F28C28] flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-4 h-4 text-[#F28C28]" />
            </button>
            <button
              type="button"
              onClick={() => {
                cameraPresetRef.current = null;
                zoomDeltaRef.current = 0.9;
              }}
              title="Afastar Zoom"
              aria-label="Afastar Zoom"
              className="w-9 h-9 rounded-lg bg-[#101B2D]/95 border border-white/15 text-white hover:border-[#F28C28] flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-4 h-4 text-[#F28C28]" />
            </button>
            <button
              type="button"
              onClick={() => {
                cameraPresetRef.current = null;
                orbitRotateDeltaRef.current.azimuth += 0.35;
              }}
              title="Rotacionar Câmera Esquerda"
              aria-label="Rotacionar Câmera Esquerda"
              className="w-9 h-9 rounded-lg bg-[#101B2D]/95 border border-white/15 text-white hover:border-[#F28C28] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-sky-400" />
            </button>
            <button
              type="button"
              onClick={() => {
                cameraPresetRef.current = null;
                orbitRotateDeltaRef.current.azimuth -= 0.35;
              }}
              title="Rotacionar Câmera Direita"
              aria-label="Rotacionar Câmera Direita"
              className="w-9 h-9 rounded-lg bg-[#101B2D]/95 border border-white/15 text-white hover:border-[#F28C28] flex items-center justify-center cursor-pointer"
            >
              <RotateCw className="w-4 h-4 text-sky-400" />
            </button>
          </>
        )}
      </div>

      {/* Collapsible Bottom Control Dock (hidden in pure 3D fullscreen) */}
      {!(isFullscreen3D && fullscreenHideHud) && (
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(860px,96%)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-t-lg bg-[#101B2D]/95 border border-white/15 text-[11px] font-semibold text-slate-200 hover:text-white cursor-pointer"
        >
          {dockCollapsed ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#F28C28]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#F28C28]" />
          )}
          {dockCollapsed ? 'Mostrar Controles e Implementos 3D' : 'Ocultar Controles'}
        </button>

        {!dockCollapsed && (
          <div className="w-full rounded-xl bg-[#101B2D]/95 border border-white/15 p-3 space-y-2.5 text-white max-h-[250px] overflow-y-auto">
            {/* Compact Tab Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDockTab('implements')}
                  className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    dockTab === 'implements'
                      ? 'bg-[#F28C28] text-[#101B2D]'
                      : 'bg-[#202A36] text-slate-200 hover:bg-[#2c3a4a]'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  Implementos
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab('sceneImages')}
                  className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    dockTab === 'sceneImages'
                      ? 'bg-[#F28C28] text-[#101B2D]'
                      : 'bg-[#202A36] text-slate-200 hover:bg-[#2c3a4a]'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Cenário 3D ({effectiveSceneImages.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab('ar')}
                  className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    dockTab === 'ar'
                      ? 'bg-sky-400 text-[#101B2D]'
                      : 'bg-[#202A36] text-slate-200 hover:bg-[#2c3a4a]'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  RA &amp; Fundo
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab('camera')}
                  className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    dockTab === 'camera'
                      ? 'bg-[#F28C28] text-[#101B2D]'
                      : 'bg-[#202A36] text-slate-200 hover:bg-[#2c3a4a]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Câmera &amp; Explodida
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    applyKinematicsUpdate((p) => ({ ...p, autoCycle: !p.autoCycle }))
                  }
                  className={`px-2.5 py-1.5 min-h-[36px] rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    kinUi.autoCycle
                      ? 'bg-emerald-500 text-[#101B2D]'
                      : 'bg-[#202A36] text-white hover:bg-[#2c3a4a]'
                  }`}
                >
                  {kinUi.autoCycle ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5 text-[#F28C28]" />
                  )}
                  {kinUi.autoCycle
                    ? 'Pausar Ciclo'
                    : isCustomModel && hasCustomAnimations
                    ? 'Animar 3D'
                    : 'Ciclo Auto'}
                </button>
                <button
                  type="button"
                  onClick={resetAll}
                  title="Posição Neutra e Câmera Padrão"
                  className="px-2.5 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[#F28C28] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Zerar
                </button>
              </div>
            </div>

            {dockTab === 'ar' ? (
              <div className="space-y-2.5">
                {arCapabilities && (
                  <div
                    className={`rounded-lg p-2.5 border text-[11px] space-y-1 ${
                      arCapabilities.webXrSupported || arCapabilities.webArCameraSupported
                        ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-100'
                        : 'bg-amber-950/40 border-amber-500/40 text-amber-100'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        Compatibilidade RA (
                        {arCapabilities.isIOS
                          ? 'iOS'
                          : arCapabilities.isAndroid
                          ? 'Android'
                          : arCapabilities.isMobileDevice
                          ? 'Dispositivo Móvel'
                          : 'Desktop'}
                        )
                      </span>
                      <span className="font-mono text-[10px]">
                        WebXR: {arCapabilities.webXrSupported ? 'Ativo' : 'Indisponível'} · WebAR Câmera:{' '}
                        {arCapabilities.webArCameraSupported ? 'Ativa' : 'Indisponível'}
                      </span>
                    </div>
                    <p className="text-slate-200">{arCapabilities.statusSummary}</p>
                    {arCapabilities.requirementsNotice && (
                      <p className="text-amber-200 text-[10px] leading-relaxed">
                        {arCapabilities.requirementsNotice}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {arCapabilities?.webArCameraSupported && (
                    <button
                      type="button"
                      onClick={() => {
                        setArFrozenFrameUrl(null);
                        setBgMode('ar_camera');
                      }}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        bgMode === 'ar_camera' && !arFrozenFrameUrl
                          ? 'bg-sky-400 text-[#101B2D]'
                          : 'bg-[#202A36] hover:bg-[#2c3a4a] text-white'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {bgMode === 'ar_camera' && arStreamActive
                        ? 'Câmera RA Ativa'
                        : 'Ligar Câmera RA'}
                    </button>
                  )}

                  {arCapabilities?.webXrSupported && (
                    <button
                      type="button"
                      onClick={handleStartWebXrSession}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        webXrActive
                          ? 'bg-emerald-400 text-[#101B2D]'
                          : 'bg-[#202A36] hover:bg-[#2c3a4a] text-sky-300 border border-sky-400/40'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {webXrActive ? 'WebXR ARCore/ARKit Ativo' : 'Abrir WebXR RA Nativo'}
                    </button>
                  )}

                  {bgMode === 'ar_camera' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setArFrozenFrameUrl(null);
                          setCameraFacing((f) => (f === 'environment' ? 'user' : 'environment'));
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-100 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <SwitchCamera className="w-3.5 h-3.5 text-sky-400" />
                        {cameraFacing === 'environment' ? 'Câmera Traseira' : 'Câmera Frontal'}
                      </button>

                      {arFrozenFrameUrl ? (
                        <button
                          type="button"
                          onClick={() => setArFrozenFrameUrl(null)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-500 text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Retomar Vídeo
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleFreezeCameraFrame}
                          disabled={!arStreamActive}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] disabled:opacity-45 text-slate-100 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Aperture className="w-3.5 h-3.5 text-amber-400" />
                          Congelar Fundo
                        </button>
                      )}
                    </>
                  )}

                  <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    Foto da Câmera / Celular
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleUploadBgPhoto}
                      className="hidden"
                    />
                  </label>

                  <label className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#F28C28]" />
                    Galeria do Celular
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadBgPhoto}
                      className="hidden"
                    />
                  </label>

                  {transparentBg && (
                    <button
                      type="button"
                      onClick={handleDownloadArPhoto}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Capturar Foto RA
                    </button>
                  )}

                  {bgMode !== 'studio' && (
                    <button
                      type="button"
                      onClick={() => {
                        setBgMode('studio');
                        setArFrozenFrameUrl(null);
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 text-red-400" />
                      Voltar ao Estúdio 3D
                    </button>
                  )}
                </div>

                {availableGalleryImages.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400 mr-1">Fotos do equipamento:</span>
                    {availableGalleryImages.slice(0, 4).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setArFrozenFrameUrl(null);
                          setPhotoBgUrl(g.url);
                          setPhotoBgLabel(g.label);
                          setBgMode('photo_bg');
                        }}
                        className={`min-h-[32px] px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                          bgMode === 'photo_bg' && photoBgUrl === g.url
                            ? 'bg-purple-400 text-[#101B2D] border-purple-400'
                            : 'bg-[#202A36] text-slate-200 border-white/10 hover:border-purple-400/60'
                        }`}
                      >
                        <img
                          src={g.url}
                          alt={g.label}
                          className="w-4 h-4 rounded object-cover"
                        />
                        <span className="max-w-[100px] truncate">{g.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#202A36]/70 rounded-lg p-2.5 border border-white/10">
                  <label className="flex items-center gap-2 text-[11px]">
                    <span className="text-slate-300 whitespace-nowrap">Escala 3D</span>
                    <input
                      type="range"
                      min={0.35}
                      max={2.2}
                      step={0.05}
                      value={arModelScale}
                      onChange={(e) => setArModelScale(parseFloat(e.target.value))}
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                    <span className="font-mono text-sky-400 w-9 text-right">
                      {arModelScale.toFixed(2)}x
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-[11px]">
                    <span className="text-slate-300 whitespace-nowrap">Altura RA</span>
                    <input
                      type="range"
                      min={-1.5}
                      max={1.5}
                      step={0.05}
                      value={arOffsetY}
                      onChange={(e) => setArOffsetY(parseFloat(e.target.value))}
                      className="w-full accent-[#F28C28] cursor-pointer"
                    />
                    <span className="font-mono text-[#F28C28] w-10 text-right">
                      {arOffsetY.toFixed(2)}
                    </span>
                  </label>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowArFloorGrid((v) => !v)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        showArFloorGrid
                          ? 'bg-sky-400 text-[#101B2D]'
                          : 'bg-[#101B2D] text-slate-300 hover:text-white'
                      }`}
                    >
                      {showArFloorGrid ? 'Grade Piso: Visível' : 'Grade Piso: Oculta'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setArModelScale(1.0);
                        setArOffsetY(0);
                      }}
                      className="min-h-[32px] px-2.5 py-1 rounded-md bg-[#101B2D] hover:bg-[#19283f] text-[11px] font-semibold text-slate-200 cursor-pointer"
                    >
                      Centralizar
                    </button>
                  </div>
                </div>

                {bgMode === 'photo_bg' && photoBgLabel && (
                  <p className="text-[11px] text-slate-300">
                    Fundo ativo: <strong className="text-white">{photoBgLabel}</strong> — gire, dê zoom ou arraste os implementos 3D livremente sobre a imagem.
                  </p>
                )}
              </div>
            ) : dockTab === 'sceneImages' ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Inserir Imagem no Cenário 3D
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadSceneImage}
                        className="hidden"
                      />
                    </label>
                    {availableGalleryImages.slice(0, 3).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => addImageToScene(g.label, g.url, 'stand')}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-[#F28C28]" />
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                {effectiveSceneImages.length === 0 ? (
                  <p className="text-[11px] text-slate-300 bg-[#202A36]/70 rounded-lg px-3 py-2">
                    Nenhuma imagem posicionada no cenário 3D. Envie uma imagem ou use os botões acima para adicionar painéis, fundo técnico ou planta no piso 3D.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {effectiveSceneImages.map((img) => {
                        const isSel = img.id === selectedSceneImage?.id;
                        return (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => setSelectedSceneImageId(img.id)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                              isSel
                                ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                                : 'bg-[#202A36] text-slate-200 border-white/10 hover:border-[#F28C28]/60'
                            }`}
                          >
                            <img
                              src={img.imageUrl}
                              alt={img.name}
                              className="w-5 h-5 rounded object-cover"
                            />
                            <span className="max-w-[110px] truncate">{img.name}</span>
                            {!img.visible && <EyeOff className="w-3 h-3 opacity-70" />}
                          </button>
                        );
                      })}
                    </div>

                    {selectedSceneImage && (
                      <div className="space-y-2 bg-[#202A36]/75 rounded-lg p-2.5 border border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {(
                              [
                                { id: 'stand', label: 'Painel' },
                                { id: 'backdrop', label: 'Fundo' },
                                { id: 'floor', label: 'Piso' },
                                { id: 'floating', label: 'Flutuante' },
                              ] as const
                            ).map((mode) => (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() => {
                                  const idx = effectiveSceneImages.findIndex(
                                    (i) => i.id === selectedSceneImage.id
                                  );
                                  const defs = getPlacementDefaults(mode.id, Math.max(0, idx));
                                  updateSelectedSceneImage(
                                    {
                                      placement: mode.id,
                                      position: defs.position,
                                      rotationY: defs.rotationY,
                                      scale: defs.scale,
                                    },
                                    `Modo da imagem 3D alterado para ${mode.label}`
                                  );
                                }}
                                className={`min-h-[32px] px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                                  selectedSceneImage.placement === mode.id
                                    ? 'bg-[#F28C28] text-[#101B2D]'
                                    : 'bg-[#101B2D] text-slate-200 hover:bg-[#1a2940]'
                                }`}
                              >
                                {mode.label}
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedSceneImage({
                                  visible: !selectedSceneImage.visible,
                                })
                              }
                              className="min-h-[32px] px-2.5 py-1 rounded bg-[#101B2D] text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {selectedSceneImage.visible ? (
                                <>
                                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                                  Visível
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                                  Oculta
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeSceneImage(selectedSceneImage.id)}
                              className="min-h-[32px] px-2.5 py-1 rounded bg-red-600/90 hover:bg-red-600 text-[11px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remover
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                          <label className="space-y-0.5">
                            <div className="flex justify-between">
                              <span>Pos. X</span>
                              <span className="font-mono text-[#F28C28]">
                                {selectedSceneImage.position[0].toFixed(1)}m
                              </span>
                            </div>
                            <input
                              type="range"
                              min={-6}
                              max={6}
                              step={0.1}
                              value={selectedSceneImage.position[0]}
                              onChange={(e) =>
                                updateSelectedSceneImage({
                                  position: [
                                    parseFloat(e.target.value),
                                    selectedSceneImage.position[1],
                                    selectedSceneImage.position[2],
                                  ],
                                })
                              }
                              className="w-full accent-[#F28C28] cursor-pointer"
                            />
                          </label>

                          <label className="space-y-0.5">
                            <div className="flex justify-between">
                              <span>Altura Y</span>
                              <span className="font-mono text-[#F28C28]">
                                {selectedSceneImage.position[1].toFixed(1)}m
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.04}
                              max={5}
                              step={0.05}
                              value={selectedSceneImage.position[1]}
                              onChange={(e) =>
                                updateSelectedSceneImage({
                                  position: [
                                    selectedSceneImage.position[0],
                                    parseFloat(e.target.value),
                                    selectedSceneImage.position[2],
                                  ],
                                })
                              }
                              className="w-full accent-[#F28C28] cursor-pointer"
                            />
                          </label>

                          <label className="space-y-0.5">
                            <div className="flex justify-between">
                              <span>Profund. Z</span>
                              <span className="font-mono text-[#F28C28]">
                                {selectedSceneImage.position[2].toFixed(1)}m
                              </span>
                            </div>
                            <input
                              type="range"
                              min={-7}
                              max={5}
                              step={0.1}
                              value={selectedSceneImage.position[2]}
                              onChange={(e) =>
                                updateSelectedSceneImage({
                                  position: [
                                    selectedSceneImage.position[0],
                                    selectedSceneImage.position[1],
                                    parseFloat(e.target.value),
                                  ],
                                })
                              }
                              className="w-full accent-[#F28C28] cursor-pointer"
                            />
                          </label>

                          <label className="space-y-0.5">
                            <div className="flex justify-between">
                              <span>Rotação</span>
                              <span className="font-mono text-sky-400">
                                {Math.round(THREE.MathUtils.radToDeg(selectedSceneImage.rotationY))}°
                              </span>
                            </div>
                            <input
                              type="range"
                              min={-Math.PI}
                              max={Math.PI}
                              step={0.04}
                              value={selectedSceneImage.rotationY}
                              onChange={(e) =>
                                updateSelectedSceneImage({
                                  rotationY: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-sky-400 cursor-pointer"
                            />
                          </label>

                          <label className="space-y-0.5">
                            <div className="flex justify-between">
                              <span>Escala</span>
                              <span className="font-mono text-emerald-400">
                                {selectedSceneImage.scale.toFixed(1)}x
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.3}
                              max={3}
                              step={0.05}
                              value={selectedSceneImage.scale}
                              onChange={(e) =>
                                updateSelectedSceneImage({
                                  scale: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-emerald-400 cursor-pointer"
                            />
                          </label>

                          <label className="space-y-0.5">
                            <div className="flex justify-between">
                              <span>Opacidade</span>
                              <span className="font-mono text-slate-300">
                                {Math.round((selectedSceneImage.opacity ?? 1) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.2}
                              max={1}
                              step={0.05}
                              value={selectedSceneImage.opacity ?? 1}
                              onChange={(e) =>
                                updateSelectedSceneImage({
                                  opacity: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-[#F28C28] cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : dockTab === 'implements' ? (
              isCustomModel ? (
                <div className="space-y-2.5">
                  {/* Real-time Sliders for Custom 3D Models + Selected Sub-Implement */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="bg-[#202A36]/75 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Rotação Modelo</span>
                        <span className="font-mono text-[#F28C28]">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.customYaw))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-Math.PI}
                        max={Math.PI}
                        step={0.02}
                        value={THREE.MathUtils.clamp(kinUi.customYaw, -Math.PI, Math.PI)}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            customYaw: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#F28C28] cursor-pointer"
                      />
                    </label>
                    <label className="bg-[#202A36]/75 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Inclinação (Pitch)</span>
                        <span className="font-mono text-[#F28C28]">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.customPitch))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.85}
                        max={0.85}
                        step={0.02}
                        value={kinUi.customPitch}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            customPitch: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#F28C28] cursor-pointer"
                      />
                    </label>
                    <label className="bg-[#202A36]/75 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Elevação</span>
                        <span className="font-mono text-emerald-400">
                          {kinUi.customLift.toFixed(2)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.6}
                        step={0.02}
                        value={kinUi.customLift}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            customLift: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </label>
                  </div>

                  {selectedCustomPartRef.current && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-white/10">
                      <label className="bg-[#202A36] rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                        <div className="flex justify-between font-semibold text-emerald-300">
                          <span className="truncate">
                            Articular Peça: {selectedPart?.title || 'Subconjunto'}
                          </span>
                          <span className="font-mono">
                            {Math.round(THREE.MathUtils.radToDeg(kinUi.selectedCustomPartRotZ))}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-1.4}
                          max={1.4}
                          step={0.02}
                          value={kinUi.selectedCustomPartRotZ}
                          onChange={(e) =>
                            applyKinematicsUpdate((p) => ({
                              ...p,
                              autoCycle: false,
                              selectedCustomPartRotZ: parseFloat(e.target.value),
                            }))
                          }
                          className="w-full accent-emerald-400 cursor-pointer"
                        />
                      </label>
                      <label className="bg-[#202A36] rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                        <div className="flex justify-between font-semibold text-emerald-300">
                          <span>Curso Vertical da Peça</span>
                          <span className="font-mono">
                            {kinUi.selectedCustomPartLiftY.toFixed(2)}m
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-0.6}
                          max={1.2}
                          step={0.02}
                          value={kinUi.selectedCustomPartLiftY}
                          onChange={(e) =>
                            applyKinematicsUpdate((p) => ({
                              ...p,
                              autoCycle: false,
                              selectedCustomPartLiftY: parseFloat(e.target.value),
                            }))
                          }
                          className="w-full accent-emerald-400 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({ ...p, autoCycle: false, customYaw: p.customYaw - 0.16 }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[#F28C28]" />
                      Girar Esq.
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({ ...p, autoCycle: false, customYaw: p.customYaw + 0.16 }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-[#F28C28]" />
                      Girar Dir.
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          customPitch: Math.min(0.85, p.customPitch + 0.08),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-[#F28C28]" />
                      Inclinar +
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          customPitch: Math.max(-0.85, p.customPitch - 0.08),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-[#F28C28]" />
                      Inclinar −
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          customLift: Math.min(1.6, p.customLift + 0.12),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-emerald-400" />
                      Elevar
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          customLift: Math.max(0, p.customLift - 0.12),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-emerald-400" />
                      Abaixar
                    </button>
                  </div>
                </div>
              ) : effectiveType === 'excavator' ? (
                <div className="space-y-2">
                  {/* Real-Time Precision Sliders for Excavator Implements (Lança, Braço, Caçamba, Lâmina, Giro) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Lança (Boom)</span>
                        <span className="font-mono text-[#F28C28]">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.boomAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.35}
                        max={0.58}
                        step={0.01}
                        value={kinUi.boomAngle}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            boomAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#F28C28] cursor-pointer"
                      />
                    </label>

                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Braço (Stick)</span>
                        <span className="font-mono text-[#F28C28]">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.stickAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.78}
                        max={0.68}
                        step={0.01}
                        value={kinUi.stickAngle}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            stickAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#F28C28] cursor-pointer"
                      />
                    </label>

                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Caçamba</span>
                        <span className="font-mono text-emerald-400">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.bucketAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.95}
                        max={0.88}
                        step={0.01}
                        value={kinUi.bucketAngle}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            bucketAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </label>

                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Lâmina Frontal</span>
                        <span className="font-mono text-amber-300">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.bladeAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.32}
                        max={0.34}
                        step={0.01}
                        value={kinUi.bladeAngle}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            bladeAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </label>

                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1 col-span-2 sm:col-span-1">
                      <div className="flex justify-between font-semibold">
                        <span>Giro da Torre</span>
                        <span className="font-mono text-sky-400">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.swingAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-Math.PI}
                        max={Math.PI}
                        step={0.02}
                        value={THREE.MathUtils.clamp(kinUi.swingAngle, -Math.PI, Math.PI)}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            swingAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-sky-400 cursor-pointer"
                      />
                    </label>
                  </div>

                  {/* Quick Hold / Tap Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            boomAngle: Math.min(0.58, p.boomAngle + 0.06),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="flex-1 min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5 text-[#F28C28]" />
                        Lança
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            boomAngle: Math.max(-0.35, p.boomAngle - 0.06),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Baixar Lança"
                      >
                        <ArrowDown className="w-3.5 h-3.5 text-[#F28C28]" />
                      </button>
                    </div>

                    <div className="flex gap-1">
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            stickAngle: Math.min(0.68, p.stickAngle + 0.07),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="flex-1 min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5 text-[#F28C28]" />
                        Braço
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            stickAngle: Math.max(-0.78, p.stickAngle - 0.07),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Recolher Braço"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 text-[#F28C28]" />
                      </button>
                    </div>

                    <div className="flex gap-1">
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            bucketAngle: Math.min(0.88, p.bucketAngle + 0.09),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="flex-1 min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5 text-emerald-400" />
                        Caçamba
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            bucketAngle: Math.max(-0.95, p.bucketAngle - 0.09),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Fechar Caçamba"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                      </button>
                    </div>

                    <div className="flex gap-1">
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            bladeAngle: Math.min(0.34, p.bladeAngle + 0.05),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="flex-1 min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5 text-amber-400" />
                        Lâmina
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            bladeAngle: Math.max(-0.32, p.bladeAngle - 0.05),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Abaixar Lâmina"
                      >
                        <ArrowDown className="w-3.5 h-3.5 text-amber-400" />
                      </button>
                    </div>

                    <div className="flex gap-1">
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            swingAngle: p.swingAngle + 0.14,
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="flex-1 min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                        Giro
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            swingAngle: p.swingAngle - 0.14,
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Girar Torre Direita"
                      >
                        <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                      </button>
                    </div>

                    <div className="flex gap-1">
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            trackOffset: Math.min(1.8, p.trackOffset + 0.15),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="flex-1 min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5 text-amber-400" />
                        Esteira
                      </button>
                      <button
                        type="button"
                        onPointerDown={() =>
                          startHoldAction((p) => ({
                            ...p,
                            autoCycle: false,
                            trackOffset: Math.max(-1.8, p.trackOffset - 0.15),
                          }))
                        }
                        onPointerUp={stopHold}
                        onPointerLeave={stopHold}
                        onPointerCancel={stopHold}
                        className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Recuar Esteira"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : effectiveType === 'haul_truck' ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Basculamento (Caçamba)</span>
                        <span className="font-mono text-[#F28C28]">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.dumpAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.84}
                        step={0.01}
                        value={kinUi.dumpAngle}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            dumpAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#F28C28] cursor-pointer"
                      />
                    </label>
                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Esterçamento Direção</span>
                        <span className="font-mono text-sky-400">
                          {Math.round(THREE.MathUtils.radToDeg(kinUi.steerAngle))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.45}
                        max={0.45}
                        step={0.01}
                        value={kinUi.steerAngle}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            steerAngle: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-sky-400 cursor-pointer"
                      />
                    </label>
                    <label className="bg-[#202A36]/80 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1">
                      <div className="flex justify-between font-semibold">
                        <span>Deslocamento</span>
                        <span className="font-mono text-emerald-400">
                          {kinUi.driveOffset.toFixed(1)}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-2.2}
                        max={2.2}
                        step={0.05}
                        value={kinUi.driveOffset}
                        onChange={(e) =>
                          applyKinematicsUpdate((p) => ({
                            ...p,
                            autoCycle: false,
                            driveOffset: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-emerald-400 cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          dumpAngle: Math.min(0.84, p.dumpAngle + 0.08),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-[#F28C28]" />
                      Bascular ↑
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          dumpAngle: Math.max(0, p.dumpAngle - 0.08),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-[#F28C28]" />
                      Abaixar ↓
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          steerAngle: Math.min(0.45, p.steerAngle + 0.08),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                      Esterçar Esq.
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          steerAngle: Math.max(-0.45, p.steerAngle - 0.08),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                      Esterçar Dir.
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          driveOffset: Math.min(2.2, p.driveOffset + 0.16),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
                      Avançar
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          driveOffset: Math.max(-2.2, p.driveOffset - 0.16),
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-emerald-400" />
                      Ré
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block bg-[#202A36]/80 rounded-lg px-3 py-1.5 text-[11px] space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>Curso da Haste Hidráulica</span>
                      <span className="font-mono text-[#F28C28]">
                        {Math.round((kinUi.rodExtend / 1.15) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.15}
                      step={0.01}
                      value={kinUi.rodExtend}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        applyKinematicsUpdate((p) => ({
                          ...p,
                          autoCycle: false,
                          rodExtend: val,
                          valveState: val >= p.rodExtend ? 'valveA' : 'valveB',
                        }));
                      }}
                      className="w-full accent-[#F28C28] cursor-pointer"
                    />
                  </label>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          rodExtend: Math.min(1.15, p.rodExtend + 0.1),
                          valveState: 'valveA',
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5 text-[#F28C28]" />
                      Avançar Haste
                    </button>
                    <button
                      type="button"
                      onPointerDown={() =>
                        startHoldAction((p) => ({
                          ...p,
                          autoCycle: false,
                          rodExtend: Math.max(0, p.rodExtend - 0.1),
                          valveState: 'valveB',
                        }))
                      }
                      onPointerUp={stopHold}
                      onPointerLeave={stopHold}
                      onPointerCancel={stopHold}
                      className="min-h-[38px] px-2 py-1 rounded-lg bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-emerald-400" />
                      Recuar Haste
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyKinematicsUpdate((p) => ({
                          ...p,
                          autoCycle: false,
                          valveState: p.valveState === 'valveA' ? 'neutral' : 'valveA',
                        }))
                      }
                      className={`min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        kinUi.valveState === 'valveA'
                          ? 'bg-[#F28C28] text-[#101B2D]'
                          : 'bg-[#202A36] hover:bg-[#2c3a4a] text-white'
                      }`}
                    >
                      Solenoide A
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyKinematicsUpdate((p) => ({
                          ...p,
                          autoCycle: false,
                          valveState: p.valveState === 'valveB' ? 'neutral' : 'valveB',
                        }))
                      }
                      className={`min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        kinUi.valveState === 'valveB'
                          ? 'bg-emerald-500 text-[#101B2D]'
                          : 'bg-[#202A36] hover:bg-[#2c3a4a] text-white'
                      }`}
                    >
                      Solenoide B
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyKinematicsUpdate((p) => ({
                          ...p,
                          pumpRunning: !p.pumpRunning,
                        }))
                      }
                      className={`min-h-[38px] col-span-2 sm:col-span-1 px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        kinUi.pumpRunning
                          ? 'bg-emerald-500 text-[#101B2D]'
                          : 'bg-[#202A36] hover:bg-[#2c3a4a] text-[#F28C28]'
                      }`}
                    >
                      {kinUi.pumpRunning ? 'Bomba Ligada' : 'Ligar Bomba'}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 text-xs font-medium min-w-[190px] flex-1">
                    <span className="text-slate-300 whitespace-nowrap">Vista Explodida</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={explodeValue}
                      onChange={(e) => updateExplode(parseFloat(e.target.value))}
                      className="w-full accent-[#F28C28] cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-[#F28C28] w-9 text-right">
                      {Math.round(explodeValue * 100)}%
                    </span>
                  </label>

                  {onToggleXrayExternal && (
                    <button
                      type="button"
                      onClick={onToggleXrayExternal}
                      className={`px-3 py-1.5 min-h-[36px] rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        xrayMode
                          ? 'bg-cyan-400 text-[#101B2D]'
                          : 'bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      {xrayMode ? 'Raio-X Ativo' : 'Ver Internos (Raio-X)'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      applyKinematicsUpdate((p) => ({ ...p, autoOrbit: !p.autoOrbit }))
                    }
                    className={`px-3 py-1.5 min-h-[36px] rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      kinUi.autoOrbit
                        ? 'bg-sky-500 text-[#101B2D]'
                        : 'bg-[#202A36] hover:bg-[#2c3a4a] text-slate-200'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    {kinUi.autoOrbit ? 'Parar Órbita Auto' : 'Órbita Automática'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyCameraPreset('iso')}
                      className="px-3 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      Isométrica
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCameraPreset('front')}
                      className="px-3 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      Frontal
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCameraPreset('side')}
                      className="px-3 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      Lateral
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCameraPreset('top')}
                      className="px-3 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      Superior
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        cameraPresetRef.current = null;
                        orbitRotateDeltaRef.current.polar -= 0.18;
                      }}
                      title="Inclinar câmera para cima (ou Seta ↑)"
                      className="px-2.5 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-sky-400" />
                      Subir
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        cameraPresetRef.current = null;
                        orbitRotateDeltaRef.current.polar += 0.18;
                      }}
                      title="Inclinar câmera para baixo (ou Seta ↓)"
                      className="px-2.5 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-sky-400" />
                      Descer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        cameraPresetRef.current = null;
                        zoomDeltaRef.current = -1.0;
                      }}
                      className="px-2.5 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5 text-[#F28C28]" />
                      Zoom +
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        cameraPresetRef.current = null;
                        zoomDeltaRef.current = 1.0;
                      }}
                      className="px-2.5 py-1.5 min-h-[36px] rounded-md bg-[#202A36] hover:bg-[#2c3a4a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5 text-[#F28C28]" />
                      Zoom −
                    </button>
                  </div>
                </div>
                <p className="text-[10px] text-slate-400">
                  Atalhos de teclado sem câmera: Setas (orbitar), + / − (zoom) e Esc (fechar janela interativa).
                </p>
              </div>
            )}
          </div>
        )}
      </div>
      )}
      </>)}

      {isMobile3D && (
        <Mobile3DHud
          modelTitle={`${manufacturer} · ${modelName}`}
          parts={mobileParts}
          selectedPartId={activePartIdForMobile}
          selectedPartMetadata={selectedMetaForMobile}
          selectedDetectedInfo={selectedDetectedForMobile}
          isolatedPartId={localIsolatedPartId}
          hiddenPartIds={effectiveHiddenPartIds}
          isLandscape={isLandscape}
          isFullscreen={isFullscreen3D}
          controlsHidden={mobileControlsHidden}
          activeTab={mobileActiveTab}
          onChangeTab={(tab) => setMobileActiveTab(tab)}
          onToggleControlsHidden={(hidden) => setMobileControlsHidden(hidden)}
          onToggleFullscreen={() => {
            if (isFullscreen3D) {
              exitFullscreen3D();
            } else {
              enterFullscreenOnly3D(false);
            }
          }}
          onTakePhoto={() => handleTakePhoto(false)}
          onRotateLeft={() => {
            cameraPresetRef.current = null;
            orbitRotateDeltaRef.current.azimuth += 0.35;
            triggerInvalidate();
          }}
          onRotateRight={() => {
            cameraPresetRef.current = null;
            orbitRotateDeltaRef.current.azimuth -= 0.35;
            triggerInvalidate();
          }}
          onZoomIn={() => {
            cameraPresetRef.current = null;
            zoomDeltaRef.current = -0.9;
            triggerInvalidate();
          }}
          onZoomOut={() => {
            cameraPresetRef.current = null;
            zoomDeltaRef.current = 0.9;
            triggerInvalidate();
          }}
          onApplyPreset={(preset) => applyCameraPreset(preset)}
          onCenterCamera={centerCamera}
          onResetAll={resetAll}
          explodeValue={explodeValue}
          onChangeExplode={(v) => {
            updateExplode(v);
            triggerInvalidate();
          }}
          xrayMode={xrayMode}
          onToggleXray={
            onToggleXrayExternal
              ? () => {
                  onToggleXrayExternal();
                  triggerInvalidate();
                }
              : undefined
          }
          onSelectPart={(partId, focus = false) => {
            const found = detectedParts.find((d) => d.componentId === partId);
            const customMeta = componentsMeta?.[partId];
            dispatchUnifiedSelectionRef.current({
              source: 'touch',
              componentId: partId,
              partTitle: customMeta?.name || found?.name || partId,
              partSpec: customMeta?.functionDesc || found?.defaultSpec || 'Não cadastrado',
              detectedMeta: found,
            });
            if (focus) {
              focusComponentRef.current?.(partId);
            }
            triggerInvalidate();
          }}
          onToggleIsolatePart={toggleIsolatePart}
          onToggleHidePart={toggleHidePart}
          onShowAllParts={showAllParts}
          onOpenFullInspection={onOpenInspectionForSelected}
          hasAnimations={!isCustomModel || hasCustomAnimations}
          animationReasonIfDisabled={
            isCustomModel && !hasCustomAnimations
              ? 'Este modelo 3D importado não possui animações embarcadas no arquivo. Utilize Rotação, Zoom ou Inspeção de Peças.'
              : undefined
          }
          isAnimationPlaying={kinUi.autoCycle}
          onToggleAnimation={() => {
            applyKinematicsUpdate((p) => ({ ...p, autoCycle: !p.autoCycle }));
            triggerInvalidate();
          }}
          autoOrbit={kinUi.autoOrbit}
          onToggleAutoOrbit={() => {
            applyKinematicsUpdate((p) => ({ ...p, autoOrbit: !p.autoOrbit }));
            triggerInvalidate();
          }}
          qualityPreset={qualityPreset}
          isSoftwareGl={isSoftwareGl}
          onChangeQualityPreset={(preset) => {
            setQualityPreset(preset);
            triggerInvalidate();
          }}
          offlineStatus={offlineInfo.availability}
          offlineLabel={offlineInfo.label}
          canDownloadOffline={Boolean(
            activeAsset &&
              offlineInfo.availability !== 'offline_ready' &&
              (activeAsset.fileServerUrl || activeAsset.fileDataUrl)
          )}
          downloadingOffline={downloadingOfflineAsset}
          onDownloadOffline={handleDownloadOfflineAsset}
          emptyScene={emptyScene}
          isSingleMesh={isSingleMeshModel}
          onOpenLibrary={onOpenLibrary}
          onImport3DFile={onImport3DFile}
          onRemoveCurrentModel={onRemoveCurrentModel}
          voiceActive={voiceActive}
          voiceEngineState={voiceEngineState}
          voiceStatus={voiceStatus}
          instructorSpeaking={instructorSpeaking}
          instructorSubtitle={instructorSubtitle}
          onToggleVoice={onToggleVoice}
          onStopSpeaking={onStopSpeaking}
          onHelpVoice={onHelpVoice}
          onManualVoiceTranscript={onManualVoiceTranscript}
          gesturesActive={gesturesActive}
          gesturesPaused={gesturesPaused}
          onToggleGestures={() => void toggleHandGestureMode()}
          onResumeGestures={() => {
            gesturesPausedRef.current = false;
            setGesturesPaused(false);
            setGestureHudStatus('Gestos 3D retomados · Aponte ou faça pinça');
          }}
          onSwitchGestureCamera={switchGestureCameraFacing}
          preferFrontCamera={effectiveInteractionSettings.preferFrontCamera}
          linkedFiles={linkedEquipmentFiles}
          onOpenMediaItem={onOpenMediaItem}
        />
      )}
    </div>
  );
};

