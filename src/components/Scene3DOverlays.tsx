import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { TransformControls } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import {
  Annotation3DItem,
  FaultSimulationCase,
  Scenario3DConfig,
  ScenarioPresetId,
  ScenarioPropItem,
  ScenarioPropKind,
} from '../types/mining';

export type AnnotationTransformMode = 'none' | 'translate' | 'rotate' | 'scale';

const _anchorWorldPos = new THREE.Vector3();
const _anchorLocalOffset = new THREE.Vector3();
const _partWorldQuat = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _restPosVec = new THREE.Vector3();

const ICON_SYMBOL_MAP: Record<string, string> = {
  droplets: 'HID',
  wrench: 'INSP',
  zap: 'ELE',
  shield: 'LOTO',
  book: 'DOC',
  video: 'VID',
  alert: '!',
  gauge: 'BAR',
  arrow: '->',
  info: 'i',
};

export const SCENARIO_PRESET_INFO: Record<
  ScenarioPresetId,
  {
    label: string;
    floorColor: string;
    wallColor: string;
    bgColor: string;
    fogColor: string;
    defaultLight: number;
    defaultProps: Array<{ kind: ScenarioPropKind; label: string; position: [number, number, number]; rotationY?: number; scale?: number }>;
  }
> = {
  workshop: {
    label: 'Oficina de Manutenção',
    floorColor: '#253140',
    wallColor: '#1b2636',
    bgColor: '#101B2D',
    fogColor: '#101B2D',
    defaultLight: 1.2,
    defaultProps: [
      { kind: 'workbench', label: 'Bancada Mecânica', position: [-4.6, 0, -2.5], rotationY: 0 },
      { kind: 'tool_cabinet', label: 'Armário de Ferramentas', position: [-4.6, 0, 0.8], rotationY: 0 },
      { kind: 'safety_barrier', label: 'Barreira de Segurança', position: [4.2, 0, 2.8], rotationY: 0.4 },
    ],
  },
  open_pit: {
    label: 'Mina a Céu Aberto',
    floorColor: '#5c4632',
    wallColor: '#4a3828',
    bgColor: '#182436',
    fogColor: '#233146',
    defaultLight: 1.45,
    defaultProps: [
      { kind: 'rock_pile', label: 'Bancada de Estéril', position: [-5.5, 0, -4.5], scale: 1.4 },
      { kind: 'rock_pile', label: 'Pilha de Minério', position: [5.4, 0, -3.8], scale: 1.2 },
      { kind: 'light_tower', label: 'Torre de Iluminação', position: [-4.8, 0, 4.2], rotationY: 0.6 },
    ],
  },
  loading_face: {
    label: 'Frente de Lavra',
    floorColor: '#4f3c2d',
    wallColor: '#3c2d21',
    bgColor: '#152030',
    fogColor: '#1e2c40',
    defaultLight: 1.35,
    defaultProps: [
      { kind: 'rock_pile', label: 'Frente de Desmonte', position: [5.2, 0, -1.2], scale: 1.6 },
      { kind: 'rock_pile', label: 'Talude Superior', position: [4.8, 0, 3.0], scale: 1.3 },
      { kind: 'safety_barrier', label: 'Cones de Isolamento', position: [-4.0, 0, 3.8], rotationY: -0.3 },
    ],
  },
  fueling: {
    label: 'Área de Abastecimento',
    floorColor: '#242c37',
    wallColor: '#1a222d',
    bgColor: '#0e1726',
    fogColor: '#0e1726',
    defaultLight: 1.25,
    defaultProps: [
      { kind: 'fuel_tank', label: 'Skid de Diesel S10', position: [-4.8, 0, -1.6], rotationY: 0 },
      { kind: 'safety_barrier', label: 'Contenção Ambiental', position: [-3.2, 0, 2.8], rotationY: 0 },
      { kind: 'light_tower', label: 'Poste Antiexplosão', position: [4.6, 0, -3.2], rotationY: -0.7 },
    ],
  },
  hydraulic_running: {
    label: 'Sistema Hidráulico em Funcionamento',
    floorColor: '#182433',
    wallColor: '#131d2b',
    bgColor: '#0b1422',
    fogColor: '#0b1422',
    defaultLight: 1.15,
    defaultProps: [
      { kind: 'hydraulic_bench', label: 'Unidade de Teste 350 bar', position: [-4.4, 0, -1.8], rotationY: 0.25 },
      { kind: 'workbench', label: 'Bancada de Mangueiras', position: [4.5, 0, -2.6], rotationY: -0.3 },
    ],
  },
  inspection_bay: {
    label: 'Ambiente de Inspeção',
    floorColor: '#223042',
    wallColor: '#192433',
    bgColor: '#101B2D',
    fogColor: '#101B2D',
    defaultLight: 1.5,
    defaultProps: [
      { kind: 'light_tower', label: 'Foco de Inspeção Esq.', position: [-4.2, 0, 3.2], rotationY: 0.6 },
      { kind: 'light_tower', label: 'Foco de Inspeção Dir.', position: [4.2, 0, 3.2], rotationY: -0.6 },
      { kind: 'tool_cabinet', label: 'Kit Checklist & Ultrassom', position: [-4.5, 0, -2.8], rotationY: 0.2 },
    ],
  },
  training_room: {
    label: 'Sala de Treinamento',
    floorColor: '#263140',
    wallColor: '#1c2635',
    bgColor: '#121d2f',
    fogColor: '#121d2f',
    defaultLight: 1.3,
    defaultProps: [
      { kind: 'wall_panel', label: 'Quadro Técnico de Instrução', position: [0, 0, -5.2], rotationY: 0 },
      { kind: 'workbench', label: 'Mesa do Instrutor', position: [-4.4, 0, 2.2], rotationY: 0.4 },
    ],
  },
  disassembly_bay: {
    label: 'Área de Desmontagem e Montagem',
    floorColor: '#28323e',
    wallColor: '#1a232e',
    bgColor: '#0f1826',
    fogColor: '#0f1826',
    defaultLight: 1.35,
    defaultProps: [
      { kind: 'workbench', label: 'Cavalete de Componentes', position: [-4.6, 0, -1.4], rotationY: 0 },
      { kind: 'tool_cabinet', label: 'Torquímetro & Ferramental', position: [4.6, 0, -1.4], rotationY: -0.2 },
      { kind: 'safety_barrier', label: 'Zona de Carga Suspensa', position: [0, 0, 4.4], rotationY: 0 },
    ],
  },
};

function createBillboardTextTexture(params: {
  text: string;
  subtitle?: string;
  badge?: string;
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  isWarning?: boolean;
  isInteractive?: boolean;
}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 192);
    const bg = params.bgColor || 'rgba(16, 27, 45, 0.95)';
    const border = params.borderColor || '#F28C28';

    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = params.isInteractive ? 8 : 6;
    const r = 20;
    ctx.beginPath();
    ctx.moveTo(8 + r, 14);
    ctx.lineTo(504 - r, 14);
    ctx.quadraticCurveTo(504, 14, 504, 14 + r);
    ctx.lineTo(504, 178 - r);
    ctx.quadraticCurveTo(504, 178, 504 - r, 178);
    ctx.lineTo(8 + r, 178);
    ctx.quadraticCurveTo(8, 178, 8, 178 - r);
    ctx.lineTo(8, 14 + r);
    ctx.quadraticCurveTo(8, 14, 8 + r, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (params.isWarning) {
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.moveTo(58, 42);
      ctx.lineTo(90, 98);
      ctx.lineTo(26, 98);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', 58, 91);
    } else if (params.badge) {
      ctx.fillStyle = border;
      ctx.beginPath();
      ctx.arc(56, 96, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#101B2D';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(params.badge.slice(0, 4), 56, 97);
    }

    const startX = params.badge || params.isWarning ? 104 : 28;
    const maxW = 512 - startX - 24;
    ctx.fillStyle = params.textColor || '#FFFFFF';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const words = (params.text || 'Marcação 3D').split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width > maxW && current) {
        lines.push(current);
        current = w;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);

    lines.slice(0, 2).forEach((line, idx) => {
      ctx.fillText(line, startX, 34 + idx * 36);
    });

    if (params.subtitle) {
      ctx.fillStyle = '#F28C28';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(params.subtitle.slice(0, 34), startX, 128);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const AnnotationLabelSprite: React.FC<{
  text: string;
  subtitle?: string;
  badge?: string;
  color: string;
  scale: number;
  position: [number, number, number];
  opacity?: number;
  isWarning?: boolean;
  isInteractive?: boolean;
}> = ({ text, subtitle, badge, color, scale, position, opacity = 1, isWarning, isInteractive }) => {
  const texture = useMemo(
    () =>
      createBillboardTextTexture({
        text,
        subtitle,
        badge,
        borderColor: color,
        bgColor: isWarning
          ? 'rgba(69, 10, 10, 0.95)'
          : isInteractive
          ? 'rgba(12, 24, 42, 0.97)'
          : 'rgba(16, 27, 45, 0.94)',
        isWarning,
        isInteractive,
      }),
    [text, subtitle, badge, color, isWarning, isInteractive]
  );

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={position} scale={[1.75 * scale, 0.66 * scale, 1]}>
      <spriteMaterial map={texture} transparent opacity={opacity} depthTest={false} />
    </sprite>
  );
};

interface AnchoredAnnotationNodeProps {
  ann: Annotation3DItem;
  isSelected: boolean;
  isHovered: boolean;
  canTransform: boolean;
  transformMode: AnnotationTransformMode;
  partMeshLookupRef?: React.MutableRefObject<Record<string, THREE.Object3D>>;
  componentCenters: Record<string, [number, number, number]>;
  curvedArrowGeo?: THREE.TubeGeometry;
  onSelectAnnotation?: (ann: Annotation3DItem) => void;
  onDraggingTransformChange?: (dragging: boolean) => void;
  onTransformAnnotationEnd?: (
    annId: string,
    pos: [number, number, number],
    rot: [number, number, number],
    scaleVec: [number, number, number],
    localOffset?: [number, number, number]
  ) => void;
}

const AnchoredAnnotationNode: React.FC<AnchoredAnnotationNodeProps> = ({
  ann,
  isSelected,
  isHovered,
  canTransform,
  transformMode,
  partMeshLookupRef,
  componentCenters,
  curvedArrowGeo,
  onSelectAnnotation,
  onDraggingTransformChange,
  onTransformAnnotationEnd,
}) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const pulseRingRef = useRef<THREE.Mesh | null>(null);
  const draggingRef = useRef(false);
  const pointerDownRef = useRef<{ x: number; y: number; at: number; pointerId: number } | null>(null);

  const color = ann.color || '#F28C28';
  const size = THREE.MathUtils.clamp(ann.size || 1, 0.35, 3);
  const thick = THREE.MathUtils.clamp(ann.thickness || 1, 0.4, 3);
  const opacity = THREE.MathUtils.clamp(ann.opacity ?? 1, 0.15, 1);
  const sx = (ann.scaleVec?.[0] ?? 1) * size;
  const sy = (ann.scaleVec?.[1] ?? 1) * size;
  const sz = (ann.scaleVec?.[2] ?? 1) * size;
  const rot = ann.rotation || [0, 0, 0];

  // Tag group & children with annotationId so hand-tracking raycaster detects the 3D object immediately
  useEffect(() => {
    const grp = groupRef.current;
    if (!grp) return;
    grp.userData.annotationId = ann.id;
    grp.traverse((child) => {
      child.userData.annotationId = ann.id;
    });
  }, [ann.id, ann.type, ann.text, ann.visible]);

  // Sync anchored 3D position smoothly when attached to a component or equipment transform
  useFrame(({ clock }) => {
    const grp = groupRef.current;
    if (!grp) return;

    if (!draggingRef.current) {
      const mode = ann.anchorMode || (ann.componentId ? 'component_surface' : 'model_point');
      const partMesh =
        mode === 'component_surface' && ann.componentId
          ? partMeshLookupRef?.current?.[ann.componentId]
          : undefined;

      if (partMesh && grp.parent) {
        partMesh.updateMatrixWorld(true);
        grp.parent.updateMatrixWorld(true);
        if (ann.localOffset) {
          _anchorLocalOffset.set(ann.localOffset[0], ann.localOffset[1], ann.localOffset[2]);
          _anchorWorldPos.copy(_anchorLocalOffset);
          partMesh.localToWorld(_anchorWorldPos);
          grp.parent.worldToLocal(_anchorWorldPos);
          grp.position.copy(_anchorWorldPos);
        } else {
          const restCenter = componentCenters[ann.componentId!];
          if (restCenter) {
            partMesh.getWorldPosition(_anchorWorldPos);
            grp.parent.worldToLocal(_anchorWorldPos);
            _restPosVec.set(restCenter[0], restCenter[1], restCenter[2]);
            // Apply component displacement delta onto stored position
            const basePartPos = partMesh.userData.__restLocalCenter as THREE.Vector3 | undefined;
            if (basePartPos) {
              grp.position.set(
                ann.position[0] + (_anchorWorldPos.x - basePartPos.x),
                ann.position[1] + (_anchorWorldPos.y - basePartPos.y),
                ann.position[2] + (_anchorWorldPos.z - basePartPos.z)
              );
            } else {
              partMesh.userData.__restLocalCenter = _anchorWorldPos.clone();
              grp.position.set(ann.position[0], ann.position[1], ann.position[2]);
            }
          }
        }
        // Inherit Y/full rotation from moving component if desired while preserving local rotation
        partMesh.getWorldQuaternion(_partWorldQuat);
        grp.parent.getWorldQuaternion(_parentWorldQuat).invert();
        _partWorldQuat.premultiply(_parentWorldQuat);
        // Combine component orientation with object rotation
        grp.rotation.set(rot[0], rot[1], rot[2]);
        grp.quaternion.premultiply(_partWorldQuat);
      } else if (mode !== 'component_surface') {
        grp.position.set(ann.position[0], ann.position[1], ann.position[2]);
        grp.rotation.set(rot[0], rot[1], rot[2]);
      }
      grp.scale.set(sx, sy, sz);
    }

    if (pulseRingRef.current) {
      const activeGlow = isSelected || isHovered || Boolean(ann.highlightAnimation);
      if (activeGlow) {
        const wave = 1 + Math.sin(clock.elapsedTime * 3.6) * 0.12;
        pulseRingRef.current.scale.set(wave, wave, wave);
      } else {
        pulseRingRef.current.scale.set(1, 1, 1);
      }
    }
  });

  const attCount = ann.attachments?.length || 0;
  const badgeCode =
    ann.type === 'numbered_marker'
      ? String(ann.labelNumber || 1)
      : ann.iconKey
      ? ICON_SYMBOL_MAP[ann.iconKey] || '3D'
      : undefined;

  const isClickableRich =
    ann.type === 'interactive_box' ||
    ann.type === 'info_balloon' ||
    ann.type === 'inspection_point' ||
    attCount > 0;

  const showSelectionRing = isSelected || isHovered;

  return (
    <>
      <group
        ref={groupRef}
        position={ann.position}
        rotation={rot}
        scale={[sx, sy, sz]}
        onPointerDown={(e) => {
          if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.button !== 0) return;
          pointerDownRef.current = {
            x: e.nativeEvent.clientX,
            y: e.nativeEvent.clientY,
            at: performance.now(),
            pointerId: e.nativeEvent.pointerId,
          };
        }}
        onPointerUp={(e) => {
          if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.button !== 0) return;
          const start = pointerDownRef.current;
          pointerDownRef.current = null;
          if (!start || start.pointerId !== e.nativeEvent.pointerId) return;
          const moveDist = Math.hypot(e.nativeEvent.clientX - start.x, e.nativeEvent.clientY - start.y);
          const elapsed = performance.now() - start.at;
          if (moveDist > 8 || elapsed > 650) return;
          e.stopPropagation();
          onSelectAnnotation?.(ann);
        }}
        onPointerCancel={() => {
          pointerDownRef.current = null;
        }}
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        {/* Selection / Hover Spatial Highlight Ring */}
        {showSelectionRing && (
          <mesh ref={pulseRingRef} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
            <torusGeometry args={[0.42, 0.032, 10, 28]} />
            <meshStandardMaterial
              color={isHovered ? '#34D399' : '#38BDF8'}
              emissive={isHovered ? '#34D399' : '#38BDF8'}
              emissiveIntensity={0.95}
              transparent
              opacity={0.9}
            />
          </mesh>
        )}

        {ann.type === 'arrow' && (
          <group>
            <mesh position={[0, 0.55, 0]}>
              <cylinderGeometry args={[0.045 * thick, 0.045 * thick, 0.75, 12]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isSelected || isHovered ? 0.85 : 0.38}
                transparent={opacity < 0.99}
                opacity={opacity}
              />
            </mesh>
            <mesh position={[0, 0.12, 0]} rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[0.14 * thick, 0.28, 14]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isSelected || isHovered ? 0.9 : 0.42}
                transparent={opacity < 0.99}
                opacity={opacity}
              />
            </mesh>
            {ann.text && (
              <AnnotationLabelSprite
                text={ann.text}
                subtitle={attCount > 0 ? `${attCount} anexo(s) · Clique/Pinça` : undefined}
                color={color}
                scale={0.75}
                position={[0, 1.18, 0]}
                opacity={opacity}
              />
            )}
          </group>
        )}

        {ann.type === 'curved_arrow' && (
          <group>
            {curvedArrowGeo && (
              <mesh geometry={curvedArrowGeo}>
                <meshStandardMaterial
                  color={color}
                  emissive={color}
                  emissiveIntensity={isSelected || isHovered ? 0.85 : 0.38}
                  transparent={opacity < 0.99}
                  opacity={opacity}
                />
              </mesh>
            )}
            <mesh position={[0, 0.14, 0]} rotation={[Math.PI, 0, -0.35]}>
              <coneGeometry args={[0.13 * thick, 0.26, 12]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.45} />
            </mesh>
            {ann.text && (
              <AnnotationLabelSprite
                text={ann.text}
                color={color}
                scale={0.72}
                position={[-0.35, 1.05, 0]}
                opacity={opacity}
              />
            )}
          </group>
        )}

        {ann.type === 'circle' && (
          <group>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.48, 0.045 * thick, 12, 32]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isSelected || isHovered ? 0.9 : 0.45}
                transparent={opacity < 0.99}
                opacity={opacity}
              />
            </mesh>
            {ann.text && (
              <AnnotationLabelSprite
                text={ann.text}
                color={color}
                scale={0.72}
                position={[0, 0.68, 0]}
                opacity={opacity}
              />
            )}
          </group>
        )}

        {ann.type === 'numbered_marker' && (
          <group>
            <mesh>
              <sphereGeometry args={[0.15 * thick, 16, 16]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isSelected || isHovered ? 0.9 : 0.55}
              />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || `Ponto #${ann.labelNumber || 1}`}
              subtitle={attCount > 0 ? `${attCount} arquivo(s) · Abrir` : undefined}
              badge={String(ann.labelNumber || 1)}
              color={color}
              scale={0.85}
              position={[0, 0.48, 0]}
              opacity={opacity}
            />
          </group>
        )}

        {ann.type === 'icon_marker' && (
          <group>
            <mesh position={[0, 0.2, 0]}>
              <octahedronGeometry args={[0.16 * thick, 0]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isSelected || isHovered ? 0.95 : 0.55}
              />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || 'Marcador Técnico'}
              subtitle={attCount > 0 ? `${attCount} anexo(s)` : ann.code}
              badge={badgeCode || '3D'}
              color={color}
              scale={0.85}
              position={[0, 0.62, 0]}
              opacity={opacity}
            />
          </group>
        )}

        {ann.type === 'pin' && (
          <group>
            <mesh position={[0, 0.25, 0]}>
              <cylinderGeometry args={[0.025 * thick, 0.015 * thick, 0.5, 10]} />
              <meshStandardMaterial color={0xffffff} />
            </mesh>
            <mesh position={[0, 0.55, 0]}>
              <sphereGeometry args={[0.13 * thick, 16, 16]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} />
            </mesh>
            {ann.text && (
              <AnnotationLabelSprite
                text={ann.text}
                color={color}
                scale={0.75}
                position={[0, 0.95, 0]}
                opacity={opacity}
              />
            )}
          </group>
        )}

        {ann.type === 'leader_line' && (
          <group>
            <mesh position={[0, 0.05, 0]}>
              <sphereGeometry args={[0.07 * thick, 12, 12]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} />
            </mesh>
            <mesh position={[0.25, 0.42, 0]} rotation={[0, 0, -0.55]}>
              <cylinderGeometry args={[0.02 * thick, 0.02 * thick, 0.85, 8]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || 'Indicação Técnica'}
              color={color}
              scale={0.8}
              position={[0.58, 0.88, 0]}
              opacity={opacity}
            />
          </group>
        )}

        {ann.type === 'color_zone' && (
          <group>
            <mesh>
              <sphereGeometry args={[0.62, 20, 20]} />
              <meshStandardMaterial
                color={color}
                transparent
                opacity={Math.min(0.45, opacity * 0.36)}
                emissive={color}
                emissiveIntensity={0.28}
                depthWrite={false}
              />
            </mesh>
            {ann.text && (
              <AnnotationLabelSprite
                text={ann.text}
                color={color}
                scale={0.75}
                position={[0, 0.88, 0]}
                opacity={opacity}
              />
            )}
          </group>
        )}

        {(ann.type === 'text_box' || ann.type === 'component_label') && (
          <AnnotationLabelSprite
            text={ann.text || ann.componentName || 'Identificação'}
            subtitle={attCount > 0 ? `${attCount} link(s) anexo(s)` : undefined}
            color={color}
            scale={0.9}
            position={[0, 0.25, 0]}
            opacity={opacity}
          />
        )}

        {ann.type === 'info_balloon' && (
          <group>
            <mesh position={[0, 0.14, 0]}>
              <cylinderGeometry args={[0.018 * thick, 0.018 * thick, 0.28, 8]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || 'Balão Informativo'}
              subtitle={attCount > 0 ? `Abrir ${attCount} documento(s)` : 'Toque / Pinça para info'}
              badge={badgeCode || 'INFO'}
              color={color}
              scale={0.92}
              position={[0, 0.56, 0]}
              opacity={opacity}
              isInteractive
            />
          </group>
        )}

        {ann.type === 'inspection_point' && (
          <group>
            <mesh ref={ann.highlightAnimation ? pulseRingRef : undefined} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.28, 0.035 * thick, 10, 24]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.75} />
            </mesh>
            <mesh position={[0, 0.08, 0]}>
              <sphereGeometry args={[0.11 * thick, 14, 14]} />
              <meshStandardMaterial color="#FFFFFF" emissive={color} emissiveIntensity={0.85} />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || 'Ponto de Inspeção'}
              subtitle={attCount > 0 ? `${attCount} procedimento(s) · Abrir` : 'Inspecionar'}
              badge="INSP"
              color={color}
              scale={0.85}
              position={[0, 0.55, 0]}
              opacity={opacity}
              isInteractive
            />
          </group>
        )}

        {ann.type === 'interactive_box' && (
          <group>
            {/* 3D Interactive Clickable Housing */}
            <mesh castShadow>
              <boxGeometry args={[0.72, 0.42, 0.14]} />
              <meshStandardMaterial
                color={isHovered ? '#34D399' : '#101B2D'}
                emissive={isSelected || isHovered ? color : '#0F172A'}
                emissiveIntensity={isSelected || isHovered ? 0.55 : 0.25}
                roughness={0.32}
                metalness={0.65}
                transparent={opacity < 0.99}
                opacity={opacity}
              />
            </mesh>
            <mesh ref={ann.highlightAnimation && !showSelectionRing ? pulseRingRef : undefined}>
              <boxGeometry args={[0.78, 0.48, 0.1]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isHovered ? 1.1 : 0.65}
                wireframe
              />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || 'CAIXA INTERATIVA'}
              subtitle={
                attCount > 0
                  ? `${attCount} recurso(s) · Clique ou Pinça`
                  : 'Clique ou Pinça para abrir'
              }
              badge={badgeCode || '3D'}
              color={isHovered ? '#34D399' : color}
              scale={0.98}
              position={[0, 0.52, 0]}
              opacity={opacity}
              isInteractive
            />
          </group>
        )}

        {ann.type === 'safety_warning' && (
          <group>
            <mesh position={[0, 0.18, 0]}>
              <coneGeometry args={[0.17 * thick, 0.36, 3]} />
              <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={0.65} />
            </mesh>
            <AnnotationLabelSprite
              text={ann.text || 'AVISO DE SEGURANÇA'}
              subtitle={attCount > 0 ? 'Ver procedimento LOTO' : undefined}
              color="#EF4444"
              scale={0.86}
              position={[0, 0.65, 0]}
              opacity={opacity}
              isWarning
            />
          </group>
        )}

        {/* Invisible wider hit sphere for effortless pinch / click targeting on rich boxes */}
        {isClickableRich && (
          <mesh visible={false}>
            <sphereGeometry args={[0.58, 8, 8]} />
            <meshBasicMaterial transparent opacity={0} />
          </mesh>
        )}
      </group>

      {canTransform && isSelected && !ann.locked && transformMode !== 'none' && groupRef.current && (
        <TransformControls
          object={groupRef.current}
          mode={transformMode}
          size={0.75}
          space="world"
          onMouseDown={() => {
            draggingRef.current = true;
            onDraggingTransformChange?.(true);
          }}
          onMouseUp={() => {
            draggingRef.current = false;
            onDraggingTransformChange?.(false);
            const grp = groupRef.current;
            if (!grp || !onTransformAnnotationEnd) return;
            const nextPos: [number, number, number] = [
              Number(grp.position.x.toFixed(3)),
              Number(grp.position.y.toFixed(3)),
              Number(grp.position.z.toFixed(3)),
            ];
            const nextRot: [number, number, number] = [
              Number(grp.rotation.x.toFixed(3)),
              Number(grp.rotation.y.toFixed(3)),
              Number(grp.rotation.z.toFixed(3)),
            ];
            const safeSize = THREE.MathUtils.clamp(ann.size || 1, 0.35, 3);
            const nextScaleVec: [number, number, number] = [
              Number((grp.scale.x / safeSize).toFixed(2)),
              Number((grp.scale.y / safeSize).toFixed(2)),
              Number((grp.scale.z / safeSize).toFixed(2)),
            ];

            let nextLocalOffset = ann.localOffset;
            if (
              (ann.anchorMode || (ann.componentId ? 'component_surface' : 'model_point')) ===
                'component_surface' &&
              ann.componentId
            ) {
              const partMesh = partMeshLookupRef?.current?.[ann.componentId];
              if (partMesh) {
                partMesh.updateMatrixWorld(true);
                grp.updateMatrixWorld(true);
                grp.getWorldPosition(_anchorWorldPos);
                partMesh.worldToLocal(_anchorWorldPos);
                nextLocalOffset = [
                  Number(_anchorWorldPos.x.toFixed(3)),
                  Number(_anchorWorldPos.y.toFixed(3)),
                  Number(_anchorWorldPos.z.toFixed(3)),
                ];
              }
            }
            onTransformAnnotationEnd(ann.id, nextPos, nextRot, nextScaleVec, nextLocalOffset);
          }}
        />
      )}
    </>
  );
};

export const Annotations3DLayer: React.FC<{
  annotations: Annotation3DItem[];
  faultMarkers: FaultSimulationCase[];
  componentCenters: Record<string, [number, number, number]>;
  partMeshLookupRef?: React.MutableRefObject<Record<string, THREE.Object3D>>;
  selectedAnnotationId?: string | null;
  hoveredAnnotationId?: string | null;
  canTransform?: boolean;
  transformMode?: AnnotationTransformMode;
  onSelectAnnotation?: (ann: Annotation3DItem) => void;
  onDraggingTransformChange?: (dragging: boolean) => void;
  onTransformAnnotationEnd?: (
    annId: string,
    pos: [number, number, number],
    rot: [number, number, number],
    scaleVec: [number, number, number],
    localOffset?: [number, number, number]
  ) => void;
}> = ({
  annotations,
  faultMarkers,
  componentCenters,
  partMeshLookupRef,
  selectedAnnotationId,
  hoveredAnnotationId,
  canTransform = false,
  transformMode = 'none',
  onSelectAnnotation,
  onDraggingTransformChange,
  onTransformAnnotationEnd,
}) => {
  const [, forceMountSync] = useState(0);

  // Trigger a single post-mount pass so TransformControls attaches cleanly to the selected group ref
  useEffect(() => {
    if (canTransform && selectedAnnotationId && transformMode !== 'none') {
      forceMountSync((n) => n + 1);
    }
  }, [canTransform, selectedAnnotationId, transformMode]);

  const curvedArrowGeos = useMemo(() => {
    const map = new Map<string, THREE.TubeGeometry>();
    for (const ann of annotations) {
      if (ann.type === 'curved_arrow') {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.65, 0.55, 0),
          new THREE.Vector3(-0.25, 0.72, 0),
          new THREE.Vector3(-0.02, 0.25, 0),
        ]);
        map.set(ann.id, new THREE.TubeGeometry(curve, 18, 0.045 * (ann.thickness || 1), 8, false));
      }
    }
    return map;
  }, [annotations]);

  useEffect(() => {
    return () => {
      curvedArrowGeos.forEach((g) => g.dispose());
    };
  }, [curvedArrowGeos]);

  return (
    <group>
      {annotations
        .filter((a) => a.visible)
        .map((ann) => (
          <AnchoredAnnotationNode
            key={ann.id}
            ann={ann}
            isSelected={ann.id === selectedAnnotationId}
            isHovered={ann.id === hoveredAnnotationId}
            canTransform={canTransform}
            transformMode={transformMode}
            partMeshLookupRef={partMeshLookupRef}
            componentCenters={componentCenters}
            curvedArrowGeo={curvedArrowGeos.get(ann.id)}
            onSelectAnnotation={onSelectAnnotation}
            onDraggingTransformChange={onDraggingTransformChange}
            onTransformAnnotationEnd={onTransformAnnotationEnd}
          />
        ))}

      {/* Visual Fault Simulation Beacons */}
      {faultMarkers
        .filter((f) => f.showVisualIndicator !== false)
        .map((fault) => {
          const pos = componentCenters[fault.componentId] || [0, 1.7, 0];
          const color =
            fault.severity === 'critical' || fault.severity === 'high' ? '#EF4444' : '#F59E0B';
          return (
            <group key={`fault-beacon-${fault.id}`} position={[pos[0], pos[1] + 0.55, pos[2]]}>
              <mesh>
                <octahedronGeometry args={[0.16, 0]} />
                <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} />
              </mesh>
              <AnnotationLabelSprite
                text={`FALHA: ${fault.title}`}
                color={color}
                scale={0.82}
                position={[0, 0.5, 0]}
                isWarning
              />
            </group>
          );
        })}
    </group>
  );
};

const PropMesh: React.FC<{ prop: ScenarioPropItem }> = ({ prop }) => {
  const color = prop.color || '#F28C28';
  return (
    <group
      position={prop.position}
      rotation={[0, prop.rotationY || 0, 0]}
      scale={[prop.scale || 1, prop.scale || 1, prop.scale || 1]}
    >
      {prop.kind === 'workbench' && (
        <group>
          <mesh position={[0, 0.9, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.1, 0.1, 0.95]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.6} />
          </mesh>
          {[-0.9, 0.9].map((x) =>
            [-0.38, 0.38].map((z) => (
              <mesh key={`${x}-${z}`} position={[x, 0.45, z]} castShadow>
                <boxGeometry args={[0.1, 0.9, 0.1]} />
                <meshStandardMaterial color="#1e293b" metalness={0.7} />
              </mesh>
            ))
          )}
        </group>
      )}

      {prop.kind === 'tool_cabinet' && (
        <group>
          <mesh position={[0, 0.8, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.25, 1.6, 0.72]} />
            <meshStandardMaterial color="#b91c1c" roughness={0.38} metalness={0.4} />
          </mesh>
          {[0.35, 0.65, 0.95, 1.25].map((y) => (
            <mesh key={y} position={[0, y, 0.37]}>
              <boxGeometry args={[1.05, 0.05, 0.04]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.85} />
            </mesh>
          ))}
        </group>
      )}

      {prop.kind === 'safety_barrier' && (
        <group>
          {[-0.9, 0, 0.9].map((x) => (
            <mesh key={x} position={[x, 0.45, 0]} castShadow>
              <coneGeometry args={[0.22, 0.9, 12]} />
              <meshStandardMaterial color="#f97316" roughness={0.45} />
            </mesh>
          ))}
          <mesh position={[0, 0.65, 0]}>
            <boxGeometry args={[2.2, 0.09, 0.05]} />
            <meshStandardMaterial color="#facc15" />
          </mesh>
        </group>
      )}

      {prop.kind === 'light_tower' && (
        <group>
          <mesh position={[0, 0.35, 0]} castShadow>
            <boxGeometry args={[0.9, 0.7, 0.9]} />
            <meshStandardMaterial color={color} roughness={0.4} metalness={0.4} />
          </mesh>
          <mesh position={[0, 2.2, 0]}>
            <cylinderGeometry args={[0.06, 0.08, 3.2, 10]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} />
          </mesh>
          <mesh position={[0, 3.85, 0]}>
            <boxGeometry args={[0.75, 0.28, 0.28]} />
            <meshStandardMaterial color="#fef08a" emissive="#fde047" emissiveIntensity={1.2} />
          </mesh>
        </group>
      )}

      {prop.kind === 'rock_pile' && (
        <group>
          <mesh position={[0, 0.65, 0]} castShadow receiveShadow>
            <dodecahedronGeometry args={[1.25, 0]} />
            <meshStandardMaterial color="#6b5643" roughness={0.95} metalness={0.05} />
          </mesh>
          <mesh position={[0.9, 0.42, 0.5]} castShadow>
            <dodecahedronGeometry args={[0.75, 0]} />
            <meshStandardMaterial color="#594636" roughness={0.95} />
          </mesh>
          <mesh position={[-0.85, 0.35, -0.4]} castShadow>
            <dodecahedronGeometry args={[0.68, 0]} />
            <meshStandardMaterial color="#735d49" roughness={0.95} />
          </mesh>
        </group>
      )}

      {prop.kind === 'fuel_tank' && (
        <group>
          <mesh position={[0, 1.05, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.8, 0.8, 2.6, 20]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.45} />
          </mesh>
          <mesh position={[0, 0.25, 0]}>
            <boxGeometry args={[2.7, 0.5, 1.5]} />
            <meshStandardMaterial color="#1e293b" metalness={0.6} />
          </mesh>
        </group>
      )}

      {prop.kind === 'hydraulic_bench' && (
        <group>
          <mesh position={[0, 0.65, 0]} castShadow>
            <boxGeometry args={[1.8, 1.3, 1.0]} />
            <meshStandardMaterial color="#1e3a5f" roughness={0.4} metalness={0.5} />
          </mesh>
          <mesh position={[0, 1.35, 0]}>
            <boxGeometry args={[1.6, 0.16, 0.7]} />
            <meshStandardMaterial color={color} />
          </mesh>
        </group>
      )}

      {prop.kind === 'wall_panel' && (
        <group>
          <mesh position={[0, 2.1, 0]} castShadow>
            <boxGeometry args={[5.8, 2.8, 0.16]} />
            <meshStandardMaterial color="#1e293b" roughness={0.55} />
          </mesh>
          <mesh position={[0, 2.15, 0.1]}>
            <planeGeometry args={[5.2, 2.2]} />
            <meshStandardMaterial color="#0f172a" emissive="#1e3a8a" emissiveIntensity={0.2} />
          </mesh>
        </group>
      )}
    </group>
  );
};

export const Scenario3DEnvironment: React.FC<{
  scenario?: Scenario3DConfig | null;
  transparentBg: boolean;
}> = ({ scenario, transparentBg }) => {
  if (!scenario || transparentBg) return null;
  const presetMeta = SCENARIO_PRESET_INFO[scenario.preset] || SCENARIO_PRESET_INFO.workshop;
  const floorColor = scenario.floorColor || presetMeta.floorColor;

  return (
    <group>
      {/* Colored Floor Plane for Scenario */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.005, 0]}
        receiveShadow
        userData={{ nonInteractiveStage: true }}
      >
        <planeGeometry args={[54, 54]} />
        <meshStandardMaterial color={floorColor} roughness={0.9} metalness={0.08} />
      </mesh>

      {/* Optional Bay / Workshop Walls */}
      {scenario.wallEnabled && (
        <group>
          <mesh position={[0, 3.2, -7.2]} receiveShadow>
            <boxGeometry args={[20, 6.4, 0.3]} />
            <meshStandardMaterial color={presetMeta.wallColor} roughness={0.75} />
          </mesh>
          <mesh position={[-10, 3.2, 0]} receiveShadow>
            <boxGeometry args={[0.3, 6.4, 14.4]} />
            <meshStandardMaterial color={presetMeta.wallColor} roughness={0.75} />
          </mesh>
        </group>
      )}

      {/* Scenario Props */}
      {scenario.props.map((prop) => (
        <PropMesh key={prop.id} prop={prop} />
      ))}
    </group>
  );
};
