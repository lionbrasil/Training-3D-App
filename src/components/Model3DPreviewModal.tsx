import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Download,
  Grid,
  Loader2,
  RotateCw,
  X,
} from 'lucide-react';
import { RemoteModel3DItem } from '../types/mining';
import { downloadRemoteModelBinary, RemoteDownloadProgress } from '../services/remote3DLibraryService';
import {
  validateAndInspect3DFile,
  Validated3DModelReport,
} from '../services/model3dValidatorService';
import { formatBytesCompact } from '../services/model3dLibraryService';

interface Model3DPreviewModalProps {
  isOpen: boolean;
  title: string;
  fileName: string;
  subtitle?: string;
  remoteItem?: RemoteModel3DItem | null;
  appSlugOrId?: string;
  initialBuffer?: ArrayBuffer | null;
  onInstall?: (buffer: ArrayBuffer, report: Validated3DModelReport) => void;
  onDownloadFile?: (buffer: ArrayBuffer, fileName: string) => void;
  onClose: () => void;
}

function disposeObject3D(root: THREE.Object3D | null) {
  if (!root) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (mat) {
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        std.aoMap?.dispose();
        m.dispose();
      }
    }
  });
}

function normalizePreviewScene(root: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geom = mesh.geometry;
    if (geom) {
      if (!geom.attributes.normal) {
        geom.computeVertexNormals();
      }
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      if (std.map && std.map.colorSpace !== THREE.SRGBColorSpace) {
        std.map.colorSpace = THREE.SRGBColorSpace;
        std.map.needsUpdate = true;
      }
      if ('envMapIntensity' in std) {
        std.envMapIntensity = Math.max(std.envMapIntensity || 1, 1.1);
      }
      m.needsUpdate = true;
    }
  });

  const box = new THREE.Box3().setFromObject(wrapper);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z);
  if (Number.isFinite(maxDim) && maxDim > 0.0001) {
    const scale = 3.2 / maxDim;
    root.position.sub(center);
    root.scale.multiplyScalar(scale);
    wrapper.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(wrapper);
    if (Number.isFinite(scaledBox.min.y)) {
      root.position.y -= scaledBox.min.y;
    }
  }
  return wrapper;
}

const PreviewStage: React.FC<{
  buffer: ArrayBuffer;
  fileName: string;
  autoRotate: boolean;
  wireframe: boolean;
  onError: (msg: string) => void;
}> = ({ buffer, fileName, autoRotate, wireframe, onError }) => {
  const [sceneObj, setSceneObj] = useState<THREE.Group | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    let disposed = false;
    let builtGroup: THREE.Group | null = null;
    const ext = (fileName.split('.').pop() || 'glb').toLowerCase();

    const loadPreview = async () => {
      try {
        if (ext === 'glb' || ext === 'gltf') {
          const loader = new GLTFLoader();
          const draco = new DRACOLoader();
          draco.setDecoderPath('/draco/');
          loader.setDRACOLoader(draco);
          const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) => {
            loader.parse(buffer.slice(0), '', (res) => resolve(res), reject);
          });
          draco.dispose();
          builtGroup = normalizePreviewScene(gltf.scene);
        } else if (ext === 'stl') {
          const geom = new STLLoader().parse(buffer.slice(0));
          geom.computeVertexNormals();
          const mesh = new THREE.Mesh(
            geom,
            new THREE.MeshStandardMaterial({ color: '#d4a359', metalness: 0.35, roughness: 0.45 })
          );
          builtGroup = normalizePreviewScene(mesh);
        } else if (ext === 'obj') {
          const text = new TextDecoder().decode(buffer);
          const obj = new OBJLoader().parse(text);
          builtGroup = normalizePreviewScene(obj);
        } else {
          throw new Error(`Formato .${ext} não suportado para pré-visualização.`);
        }

        if (disposed) {
          disposeObject3D(builtGroup);
          return;
        }
        setSceneObj(builtGroup);
      } catch (err) {
        if (!disposed) {
          onError(err instanceof Error ? err.message : 'Falha ao renderizar pré-visualização 3D.');
        }
      }
    };

    void loadPreview();
    return () => {
      disposed = true;
      disposeObject3D(builtGroup);
      setSceneObj(null);
    };
  }, [buffer, fileName, onError]);

  useEffect(() => {
    if (!sceneObj) return;
    sceneObj.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && 'wireframe' in m) {
          (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          m.needsUpdate = true;
        }
      }
    });
  }, [sceneObj, wireframe]);

  useFrame((_, delta) => {
    if (autoRotate && groupRef.current) {
      groupRef.current.rotation.y += delta * 0.45;
    }
  });

  if (!sceneObj) return null;
  return (
    <group ref={groupRef}>
      <primitive object={sceneObj} />
    </group>
  );
};

export const Model3DPreviewModal: React.FC<Model3DPreviewModalProps> = ({
  isOpen,
  title,
  fileName,
  subtitle,
  remoteItem,
  appSlugOrId,
  initialBuffer,
  onInstall,
  onDownloadFile,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<RemoteDownloadProgress | null>(null);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(initialBuffer || null);
  const [report, setReport] = useState<Validated3DModelReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);

  const roomEnvTexture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    try {
      const pmrem = new THREE.PMREMGenerator(new THREE.WebGLRenderer({ antialias: false }));
      const env = new RoomEnvironment();
      const rt = pmrem.fromScene(env, 0.04);
      env.dispose();
      pmrem.dispose();
      return rt;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    return () => {
      roomEnvTexture?.dispose();
    };
  }, [roomEnvTexture]);

  useEffect(() => {
    if (!isOpen) {
      setBuffer(null);
      setReport(null);
      setError(null);
      setProgress(null);
      return;
    }

    const controller = new AbortController();
    let active = true;

    const run = async () => {
      setError(null);
      setLoading(true);
      try {
        let targetBuf = initialBuffer || null;
        if (!targetBuf && remoteItem) {
          targetBuf = await downloadRemoteModelBinary(remoteItem, {
            appSlugOrId,
            signal: controller.signal,
            onProgress: (p) => {
              if (active) setProgress(p);
            },
          });
        }
        if (!targetBuf || !active) return;
        const inspected = await validateAndInspect3DFile(targetBuf, fileName);
        if (!active) return;
        setBuffer(targetBuf);
        setReport(inspected);
      } catch (err) {
        if (controller.signal.aborted || !active) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar modelo 3D para visualização.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isOpen, initialBuffer, remoteItem, appSlugOrId, fileName]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/85 p-2 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Pré-visualização 3D: ${title}`}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0D1624] text-slate-100 shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-[#101B2D] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
              <Box className="w-3.5 h-3.5" />
              Pré-visualização 3D antes de instalar
            </span>
            <h3 className="truncate text-sm font-extrabold sm:text-base">{title}</h3>
            {subtitle && (
              <p className="truncate text-xs text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 bg-[#18263C] flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
            aria-label="Fechar pré-visualização"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3D Canvas Area */}
        <div className="relative h-[360px] sm:h-[440px] w-full bg-[#09101B]">
          {loading && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#09101B]/90 px-6 text-center">
              <Loader2 className="h-9 w-9 animate-spin text-[#F28C28]" />
              <p className="text-sm font-bold">
                Carregando e validando {fileName}...
              </p>
              {progress && (
                <div className="w-full max-w-xs space-y-1.5">
                  <div className="flex justify-between text-xs font-mono tabular-nums text-slate-400">
                    <span>{formatBytesCompact(progress.receivedBytes)}</span>
                    <span>{progress.percent}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-[#F28C28] transition-all"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {error && !loading && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-6 text-center">
              <AlertTriangle className="h-10 w-10 text-red-400" />
              <p className="max-w-md text-sm font-bold text-red-200">{error}</p>
            </div>
          )}

          {buffer && !error && (
            <Canvas
              camera={{ position: [4.2, 2.8, 4.6], fov: 42, near: 0.05, far: 150 }}
              dpr={[1, 2]}
              gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
            >
              <color attach="background" args={['#09101B']} />
              <ambientLight intensity={0.7} />
              <directionalLight position={[6, 10, 6]} intensity={1.8} />
              <directionalLight position={[-5, 4, -5]} intensity={0.9} color="#93c5fd" />
              <Suspense fallback={null}>
                <Environment preset="warehouse" />
                <PreviewStage
                  buffer={buffer}
                  fileName={fileName}
                  autoRotate={autoRotate}
                  wireframe={wireframe}
                  onError={setError}
                />
              </Suspense>
              <gridHelper args={[10, 14, '#334155', '#1e293b']} position={[0, -0.005, 0]} />
              <OrbitControls
                target={[0, 1.0, 0]}
                enableDamping
                dampingFactor={0.08}
                minDistance={1.1}
                maxDistance={18}
              />
            </Canvas>
          )}

          {/* Overlay toggles */}
          {buffer && !error && (
            <div className="absolute bottom-3 left-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
                  autoRotate
                    ? 'bg-[#F28C28] text-[#101B2D] border-[#F28C28]'
                    : 'bg-[#101B2D]/90 text-slate-200 border-slate-700'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
                Girar 360°
              </button>
              <button
                type="button"
                onClick={() => setWireframe((v) => !v)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
                  wireframe
                    ? 'bg-sky-500 text-slate-950 border-sky-400'
                    : 'bg-[#101B2D]/90 text-slate-200 border-slate-700'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                Wireframe
              </button>
            </div>
          )}
        </div>

        {/* Footer Telemetry & Actions */}
        <div className="flex flex-col gap-3 border-t border-slate-800 bg-[#101B2D] p-4 sm:flex-row sm:items-center sm:justify-between">
          {report ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-300">
              <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                GLB Válido
              </span>
              <span>{formatBytesCompact(report.sizeBytes)}</span>
              <span>{report.meshCount} malha(s)</span>
              <span>{report.triangleCount.toLocaleString('pt-BR')} triângulos</span>
              <span>{report.materialCount} material(is)</span>
            </div>
          ) : (
            <span className="text-xs text-slate-400">{fileName}</span>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {buffer && onDownloadFile && (
              <button
                type="button"
                onClick={() => onDownloadFile(buffer, fileName)}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-600 bg-[#18263C] hover:bg-[#223452] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 text-sky-400" />
                BAIXAR
              </button>
            )}
            {buffer && report && onInstall && (
              <button
                type="button"
                onClick={() => onInstall(buffer, report)}
                className="min-h-[44px] px-4 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                INSTALAR NO APLICATIVO
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
