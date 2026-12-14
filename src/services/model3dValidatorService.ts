import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

export interface GlbBinaryHeaderInfo {
  valid: boolean;
  version?: number;
  declaredByteLength?: number;
  meshCountHint?: number;
  partNamesHint?: string[];
  error?: string;
}

export interface GltfJsonInfo {
  valid: boolean;
  version?: string;
  externalDependencies: string[];
  meshCountHint: number;
  error?: string;
}

export interface Validated3DModelReport {
  valid: boolean;
  format: 'glb' | 'gltf' | 'stl' | 'obj';
  fileName: string;
  sizeBytes: number;
  meshCount: number;
  materialCount: number;
  textureCount: number;
  triangleCount: number;
  animationCount: number;
  partNames: string[];
  boundingBoxSize: [number, number, number] | null;
  warnings: string[];
}

export function inspectGlbBinaryHeader(buffer: ArrayBuffer): GlbBinaryHeaderInfo {
  if (!buffer || buffer.byteLength < 20) {
    return {
      valid: false,
      error: 'Arquivo GLB muito pequeno ou vazio. Verifique se o download/exportação foi concluído.',
    };
  }
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  // 'glTF' in little-endian ASCII = 0x46546C67
  if (magic !== 0x46546c67) {
    return {
      valid: false,
      error: 'Assinatura binária GLB inválida (cabeçalho glTF ausente). O arquivo pode estar corrompido.',
    };
  }
  const version = view.getUint32(4, true);
  if (version !== 2 && version !== 1) {
    return {
      valid: false,
      version,
      error: `Versão GLB não suportada (v${version}). Utilize GLB 2.0.`,
    };
  }
  const declaredByteLength = view.getUint32(8, true);
  if (declaredByteLength > buffer.byteLength || declaredByteLength < 20) {
    return {
      valid: false,
      version,
      declaredByteLength,
      error: 'Arquivo GLB truncado ou corrompido (tamanho declarado incompatível com o buffer).',
    };
  }

  // First chunk in GLB 2.0 must be JSON (0x4E4F534A) and parse cleanly
  if (version === 2) {
    const chunk0Length = view.getUint32(12, true);
    const chunk0Type = view.getUint32(16, true);
    if (chunk0Type !== 0x4e4f534a || chunk0Length <= 2 || 20 + chunk0Length > buffer.byteLength) {
      return {
        valid: false,
        version,
        declaredByteLength,
        error: 'Bloco JSON inicial do arquivo GLB está corrompido.',
      };
    }
    try {
      const jsonBytes = new Uint8Array(buffer, 20, chunk0Length);
      const jsonText = new TextDecoder().decode(jsonBytes).replace(/\0+$/, '').trim();
      const parsed = JSON.parse(jsonText) as {
        asset?: { version?: string };
        meshes?: Array<{ name?: string }>;
        nodes?: Array<{ name?: string; mesh?: number }>;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.asset?.version) {
        return {
          valid: false,
          version,
          declaredByteLength,
          error: 'Cabeçalho JSON interno do GLB está incompleto (asset.version ausente).',
        };
      }
      const meshNames = (Array.isArray(parsed.meshes) ? parsed.meshes : [])
        .map((m) => (typeof m?.name === 'string' ? m.name.trim() : ''))
        .filter(Boolean);
      const nodeMeshNames = (Array.isArray(parsed.nodes) ? parsed.nodes : [])
        .filter((n) => typeof n?.mesh === 'number' && typeof n?.name === 'string' && n.name.trim())
        .map((n) => String(n.name).trim());
      const combined = Array.from(new Set([...nodeMeshNames, ...meshNames])).slice(0, 120);
      return {
        valid: true,
        version,
        declaredByteLength,
        meshCountHint: Array.isArray(parsed.meshes) ? parsed.meshes.length : 0,
        partNamesHint: combined,
      };
    } catch {
      return {
        valid: false,
        version,
        declaredByteLength,
        error: 'Bloco JSON interno do arquivo GLB contém sintaxe inválida ou corrompida.',
      };
    }
  }

  return { valid: true, version, declaredByteLength };
}

export function inspectGltfJson(text: string): GltfJsonInfo {
  try {
    const parsed = JSON.parse(text) as {
      asset?: { version?: string };
      meshes?: unknown[];
      buffers?: Array<{ uri?: string }>;
      images?: Array<{ uri?: string }>;
    };
    if (!parsed || typeof parsed !== 'object' || !parsed.asset?.version) {
      return {
        valid: false,
        externalDependencies: [],
        meshCountHint: 0,
        error: 'Arquivo GLTF inválido: propriedade obrigatória "asset.version" ausente.',
      };
    }

    const externalDependencies: string[] = [];
    const checkUri = (uri?: string) => {
      if (!uri || typeof uri !== 'string') return;
      const trimmed = uri.trim();
      if (!trimmed) return;
      if (/^data:/i.test(trimmed)) return;
      if (/^https?:\/\//i.test(trimmed)) return;
      externalDependencies.push(trimmed);
    };

    if (Array.isArray(parsed.buffers)) {
      parsed.buffers.forEach((b) => checkUri(b?.uri));
    }
    if (Array.isArray(parsed.images)) {
      parsed.images.forEach((img) => checkUri(img?.uri));
    }

    const meshCountHint = Array.isArray(parsed.meshes) ? parsed.meshes.length : 0;
    if (externalDependencies.length > 0) {
      return {
        valid: false,
        version: parsed.asset.version,
        externalDependencies,
        meshCountHint,
        error: `Este .gltf depende de arquivos externos não embutidos (${externalDependencies
          .slice(0, 3)
          .join(', ')}). Exporte como .GLB único para garantir funcionamento offline e texturas completas.`,
      };
    }

    return {
      valid: true,
      version: parsed.asset.version,
      externalDependencies: [],
      meshCountHint,
    };
  } catch {
    return {
      valid: false,
      externalDependencies: [],
      meshCountHint: 0,
      error: 'Arquivo GLTF com JSON inválido ou corrompido.',
    };
  }
}

function disposeObject3DResources(root: THREE.Object3D | null): void {
  if (!root) return;
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      geometries.add(mesh.geometry);
    }
    const matList = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
      ? [mesh.material]
      : [];
    for (const mat of matList) {
      materials.add(mat);
      const std = mat as unknown as Record<string, unknown>;
      for (const val of Object.values(std)) {
        if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
          textures.add(val as THREE.Texture);
        }
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}

function countSceneStats(root: THREE.Object3D): {
  meshCount: number;
  materialCount: number;
  textureCount: number;
  triangleCount: number;
  partNames: string[];
  boundingBoxSize: [number, number, number] | null;
  missingNormalsCount: number;
  hasInvalidBounds: boolean;
} {
  let meshCount = 0;
  let triangleCount = 0;
  let missingNormalsCount = 0;
  const materialSet = new Set<THREE.Material>();
  const textureSet = new Set<THREE.Texture>();
  const partNames: string[] = [];
  const seenNames = new Set<string>();

  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount += 1;

    const cleanName = (mesh.name || mesh.parent?.name || '').trim();
    if (cleanName && !seenNames.has(cleanName) && partNames.length < 120) {
      seenNames.add(cleanName);
      partNames.push(cleanName);
    }

    const geom = mesh.geometry;
    if (geom) {
      if (!geom.attributes?.normal) {
        missingNormalsCount += 1;
      }
      if (geom.index) {
        triangleCount += Math.round(geom.index.count / 3);
      } else if (geom.attributes?.position) {
        triangleCount += Math.round(geom.attributes.position.count / 3);
      }
    }

    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
      ? [mesh.material]
      : [];
    for (const mat of mats) {
      materialSet.add(mat);
      const std = mat as unknown as Record<string, unknown>;
      for (const val of Object.values(std)) {
        if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
          textureSet.add(val as THREE.Texture);
        }
      }
    }
  });

  let boundingBoxSize: [number, number, number] | null = null;
  let hasInvalidBounds = false;
  try {
    const box = new THREE.Box3().setFromObject(root);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      box.getSize(size);
      if (
        !Number.isFinite(size.x) ||
        !Number.isFinite(size.y) ||
        !Number.isFinite(size.z) ||
        Math.max(size.x, size.y, size.z) <= 0
      ) {
        hasInvalidBounds = true;
      } else {
        boundingBoxSize = [
          Number(size.x.toFixed(2)),
          Number(size.y.toFixed(2)),
          Number(size.z.toFixed(2)),
        ];
      }
    } else {
      hasInvalidBounds = meshCount > 0;
    }
  } catch {
    boundingBoxSize = null;
  }

  return {
    meshCount,
    materialCount: materialSet.size,
    textureCount: textureSet.size,
    triangleCount,
    partNames,
    boundingBoxSize,
    missingNormalsCount,
    hasInvalidBounds,
  };
}

export async function validateAndInspect3DFile(
  buffer: ArrayBuffer,
  fileName: string
): Promise<Validated3DModelReport> {
  const lower = fileName.trim().toLowerCase();
  const format: Validated3DModelReport['format'] = lower.endsWith('.gltf')
    ? 'gltf'
    : lower.endsWith('.stl')
    ? 'stl'
    : lower.endsWith('.obj')
    ? 'obj'
    : 'glb';

  if (
    !lower.endsWith('.glb') &&
    !lower.endsWith('.gltf') &&
    !lower.endsWith('.stl') &&
    !lower.endsWith('.obj')
  ) {
    throw new Error('Formato não suportado. Utilize arquivos .GLB ou .GLTF (ou .STL / .OBJ).');
  }

  if (!buffer || buffer.byteLength <= 0) {
    throw new Error('O arquivo 3D está vazio (0 bytes).');
  }

  const warnings: string[] = [];
  let headerMeshHint = 1;
  let headerPartNamesHint: string[] = [];

  if (format === 'glb') {
    const header = inspectGlbBinaryHeader(buffer);
    if (!header.valid) {
      throw new Error(header.error || 'Arquivo GLB corrompido.');
    }
    if (typeof header.meshCountHint === 'number') {
      headerMeshHint = header.meshCountHint;
    }
    if (Array.isArray(header.partNamesHint)) {
      headerPartNamesHint = header.partNamesHint;
    }
  } else if (format === 'gltf') {
    const text = new TextDecoder().decode(buffer);
    const gltfInfo = inspectGltfJson(text);
    if (!gltfInfo.valid) {
      throw new Error(gltfInfo.error || 'Arquivo GLTF inválido.');
    }
    headerMeshHint = gltfInfo.meshCountHint;
  }

  // In non-browser / headless test environments without DOM Image/Worker, return validated header summary cleanly
  const hasBrowserDom =
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined';

  if (!hasBrowserDom) {
    if (headerMeshHint === 0 && (format === 'glb' || format === 'gltf')) {
      throw new Error('O arquivo 3D não contém malhas (0 meshes declaradas).');
    }
    return {
      valid: true,
      format,
      fileName,
      sizeBytes: buffer.byteLength,
      meshCount: headerMeshHint,
      materialCount: 0,
      textureCount: 0,
      triangleCount: 0,
      animationCount: 0,
      partNames: headerPartNamesHint,
      boundingBoxSize: null,
      warnings,
    };
  }

  if (format === 'glb' || format === 'gltf') {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    let parsedScene: THREE.Object3D | null = null;

    try {
      const loader = new GLTFLoader();
      loader.setDRACOLoader(dracoLoader);
      loader.setMeshoptDecoder(MeshoptDecoder);

      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
          loader.parse(
            buffer,
            '',
            (res) => resolve(res),
            (err) =>
              reject(
                err instanceof Error
                  ? err
                  : new Error('Falha ao decodificar geometria GLB/GLTF. Verifique se o arquivo está completo.')
              )
          );
        }
      );

      parsedScene = gltf.scene;
      const stats = countSceneStats(gltf.scene);
      if (stats.meshCount === 0) {
        throw new Error('O arquivo 3D foi lido, mas não contém nenhuma malha visível (0 meshes).');
      }
      if (stats.hasInvalidBounds) {
        throw new Error('O arquivo 3D possui coordenadas inválidas ou escala zerada.');
      }
      if (stats.missingNormalsCount > 0) {
        warnings.push(
          `${stats.missingNormalsCount} malha(s) sem normais de vértice: normais serão recalculadas automaticamente na exibição.`
        );
      }
      if (stats.triangleCount > 1_500_000) {
        warnings.push(
          `Modelo pesado (${stats.triangleCount.toLocaleString('pt-BR')} triângulos). Pode exigir mais memória em celulares.`
        );
      }

      return {
        valid: true,
        format,
        fileName,
        sizeBytes: buffer.byteLength,
        meshCount: stats.meshCount,
        materialCount: stats.materialCount,
        textureCount: stats.textureCount,
        triangleCount: stats.triangleCount,
        animationCount: Array.isArray(gltf.animations) ? gltf.animations.length : 0,
        partNames: stats.partNames.length > 0 ? stats.partNames : headerPartNamesHint,
        boundingBoxSize: stats.boundingBoxSize,
        warnings,
      };
    } finally {
      disposeObject3DResources(parsedScene);
      dracoLoader.dispose();
    }
  }

  if (format === 'stl') {
    let geometry: THREE.BufferGeometry | null = null;
    try {
      const loader = new STLLoader();
      geometry = loader.parse(buffer);
      const triCount = geometry.index
        ? Math.round(geometry.index.count / 3)
        : geometry.attributes?.position
        ? Math.round(geometry.attributes.position.count / 3)
        : 0;
      if (triCount <= 0) {
        throw new Error('Arquivo STL inválido ou sem triângulos.');
      }
      geometry.computeBoundingBox();
      const size = new THREE.Vector3();
      geometry.boundingBox?.getSize(size);
      return {
        valid: true,
        format,
        fileName,
        sizeBytes: buffer.byteLength,
        meshCount: 1,
        materialCount: 1,
        textureCount: 0,
        triangleCount: triCount,
        animationCount: 0,
        partNames: [fileName.replace(/\.[^/.]+$/, '')],
        boundingBoxSize: [
          Number(size.x.toFixed(2)),
          Number(size.y.toFixed(2)),
          Number(size.z.toFixed(2)),
        ],
        warnings,
      };
    } finally {
      geometry?.dispose();
    }
  }

  // OBJ
  let objGroup: THREE.Group | null = null;
  try {
    const loader = new OBJLoader();
    const text = new TextDecoder().decode(buffer);
    objGroup = loader.parse(text);
    const stats = countSceneStats(objGroup);
    if (stats.meshCount === 0) {
      throw new Error('Arquivo OBJ inválido ou sem geometrias 3D.');
    }
    return {
      valid: true,
      format,
      fileName,
      sizeBytes: buffer.byteLength,
      meshCount: stats.meshCount,
      materialCount: stats.materialCount,
      textureCount: stats.textureCount,
      triangleCount: stats.triangleCount,
      animationCount: 0,
      partNames: stats.partNames,
      boundingBoxSize: stats.boundingBoxSize,
      warnings,
    };
  } finally {
    disposeObject3DResources(objGroup);
  }
}
