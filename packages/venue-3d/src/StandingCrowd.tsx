'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PhoneLights, pickPhones } from './PhoneLights';

/**
 * Público de pie en una zona de admisión general (pista, «GA»): no hay butacas que pintar, así
 * que se reparten personas dentro del contorno de la zona, tantas como boletos vendidos (con tope
 * para no trabar el teléfono). De lejos se lee qué tan llena está la pista.
 */

export type GaZone3D = {
  id: string;
  name: string;
  /** Contorno en coordenadas del plano 2D. */
  points: [number, number][];
  capacity: number;
  sold: number;
  color?: string;
  levelId?: string;
};

/** Paso del plano al mundo 3D (el mismo que usa la proyección de las butacas). */
export type MapToWorld = { scale: number; cx: number; cy: number };

const CLOTHES = [
  '#1b1d22',
  '#2b2f38',
  '#3a2a2a',
  '#20303a',
  '#2f2a3d',
  '#4a4a4f',
  '#5b3b2e',
  '#1f3a2c',
];
const HAIR = ['#120d0b', '#2a1b12', '#3b2a1c', '#0d0d0f', '#5a4632'];

let standingBody: THREE.BufferGeometry | null = null;
let standingHead: THREE.BufferGeometry | null = null;

function bodyGeometry() {
  if (standingBody) return standingBody;
  const legs = new THREE.CylinderGeometry(0.05, 0.045, 0.32, 8);
  legs.scale(1.25, 1, 0.8);
  legs.translate(0, 0.16, 0);
  const torso = new THREE.CylinderGeometry(0.068, 0.058, 0.24, 10);
  torso.translate(0, 0.44, 0);
  const shoulders = new THREE.SphereGeometry(0.075, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  shoulders.scale(1.2, 0.45, 0.8);
  shoulders.translate(0, 0.555, 0);
  standingBody = mergeGeometries([
    legs.toNonIndexed(),
    torso.toNonIndexed(),
    shoulders.toNonIndexed(),
  ])!;
  return standingBody;
}

function headGeometry() {
  if (standingHead) return standingHead;
  standingHead = new THREE.SphereGeometry(0.05, 12, 10);
  standingHead.scale(0.9, 1.05, 0.95);
  standingHead.translate(0, 0.64, 0.005);
  return standingHead;
}

function inside(x: number, y: number, pts: [number, number][]) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _floor = new THREE.Color();

export function StandingCrowd({
  zones,
  toWorld,
  unit,
  stage,
  maxPeople = 2600,
  occupancyColor,
  onPickZone,
  phones = false,
}: {
  /** Tocar el piso de la zona la elige para comprar por cantidad. */
  onPickZone?: (zone: GaZone3D) => void;
  zones: GaZone3D[];
  toWorld: MapToWorld;
  /** Escala de una persona (la misma `k` de las butacas). */
  unit: number;
  /** Las personas miran hacia aquí (el escenario). */
  stage: { x: number; z: number };
  maxPeople?: number;
  /** Con la capa «Ocupación» el piso de la zona toma el color de qué tan llena está. */
  occupancyColor?: (ratio: number) => string;
  /** Teléfonos encendidos entre la gente de pie. */
  phones?: boolean;
}) {
  const body = useMemo(() => bodyGeometry(), []);
  const head = useMemo(() => headGeometry(), []);
  const bodyMesh = useRef<THREE.InstancedMesh>(null);
  const headMesh = useRef<THREE.InstancedMesh>(null);

  const people = useMemo(() => {
    const totalSold = zones.reduce((n, z) => n + Math.max(0, z.sold), 0);
    const factor = totalSold > maxPeople ? maxPeople / totalSold : 1;
    const out: { x: number; z: number; rot: number; tall: number; c: number; h: number }[] = [];
    for (const zone of zones) {
      const want = Math.round(Math.max(0, Math.min(zone.sold, zone.capacity)) * factor);
      if (!want || zone.points.length < 3) continue;
      const xs = zone.points.map((p) => p[0]);
      const ys = zone.points.map((p) => p[1]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const rand = rng(zone.id);
      // Se llena de frente (cerca del escenario) hacia atrás, como entra la gente a una pista.
      const candidates: { x: number; y: number; d: number }[] = [];
      let guard = 0;
      while (candidates.length < want * 2.2 && guard++ < want * 30) {
        const x = minX + rand() * (maxX - minX);
        const y = minY + rand() * (maxY - minY);
        if (!inside(x, y, zone.points)) continue;
        const wx = (x - toWorld.cx) * toWorld.scale;
        const wz = (y - toWorld.cy) * toWorld.scale;
        candidates.push({ x, y, d: Math.hypot(wx - stage.x, wz - stage.z) + rand() * 2.5 });
      }
      candidates.sort((a, b) => a.d - b.d);
      for (const c of candidates.slice(0, want)) {
        const wx = (c.x - toWorld.cx) * toWorld.scale;
        const wz = (c.y - toWorld.cy) * toWorld.scale;
        out.push({
          x: wx,
          z: wz,
          rot: Math.atan2(stage.x - wx, stage.z - wz) + (rand() - 0.5) * 0.7,
          tall: 0.9 + rand() * 0.2,
          c: Math.floor(rand() * CLOTHES.length),
          h: Math.floor(rand() * HAIR.length),
        });
      }
    }
    return out;
  }, [zones, toWorld, stage.x, stage.z, maxPeople]);

  useLayoutEffect(() => {
    const b = bodyMesh.current;
    const h = headMesh.current;
    if (!b || !h) return;
    b.count = people.length;
    h.count = people.length;
    for (let i = 0; i < people.length; i++) {
      const p = people[i]!;
      _dummy.position.set(p.x, 0.02, p.z);
      _dummy.rotation.set(0, p.rot, 0);
      _dummy.scale.set(unit, unit * p.tall, unit);
      _dummy.updateMatrix();
      b.setMatrixAt(i, _dummy.matrix);
      h.setMatrixAt(i, _dummy.matrix);
      b.setColorAt(i, _color.set(CLOTHES[p.c]!));
      h.setColorAt(i, _color.set(HAIR[p.h]!));
    }
    b.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
  }, [people, unit]);

  const phonePoints = useMemo(
    () =>
      phones
        ? pickPhones(
            people,
            0.13,
            (p, i) => (Math.imul(i + 1, 2654435761) >>> 0) ^ (p.c * 97 + p.h),
            (p, seed) => ({ x: p.x, y: 0.86 * unit * p.tall, z: p.z, seed: seed >>> 10 })
          )
        : [],
    [people, phones, unit]
  );

  const floors = useMemo(
    () =>
      zones
        .filter((z) => z.points.length >= 3)
        .map((z) => {
          const shape = new THREE.Shape(
            z.points.map(
              ([x, y]) =>
                new THREE.Vector2(
                  (x - toWorld.cx) * toWorld.scale,
                  (y - toWorld.cy) * toWorld.scale
                )
            )
          );
          const geo = new THREE.ShapeGeometry(shape);
          // El plano XY de la forma se acuesta sobre el piso (XZ).
          geo.rotateX(Math.PI / 2);
          const ratio = z.capacity > 0 ? z.sold / z.capacity : 0;
          return {
            id: z.id,
            zone: z,
            geo,
            color: occupancyColor
              ? occupancyColor(ratio)
              : _floor
                  .set(z.color ?? '#8a6a3d')
                  // Piso de pista real: concreto oscuro bajo la gente; el tono de la zona apenas se insinúa.
                  .lerp(new THREE.Color('#0e0d0f'), 0.9)
                  .getStyle(),
          };
        }),
    [zones, toWorld, occupancyColor]
  );

  const cap = Math.max(1, people.length);
  return (
    <group>
      {floors.map((f) => (
        <mesh
          key={f.id}
          geometry={f.geo}
          position={[0, 0.012, 0]}
          receiveShadow
          onClick={
            onPickZone
              ? (e) => {
                  e.stopPropagation();
                  onPickZone(f.zone);
                }
              : undefined
          }
          onPointerOver={
            onPickZone
              ? () => {
                  document.body.style.cursor = 'pointer';
                }
              : undefined
          }
          onPointerOut={
            onPickZone
              ? () => {
                  document.body.style.cursor = '';
                }
              : undefined
          }
        >
          <meshStandardMaterial
            color={f.color}
            roughness={0.85}
            metalness={0.05}
            side={THREE.DoubleSide}
            transparent={Boolean(occupancyColor)}
            opacity={occupancyColor ? 0.85 : 1}
          />
        </mesh>
      ))}
      <instancedMesh
        ref={bodyMesh}
        args={[body, undefined, cap]}
        castShadow
        receiveShadow
        frustumCulled={false}
      >
        <meshStandardMaterial roughness={0.9} metalness={0} />
      </instancedMesh>
      <instancedMesh ref={headMesh} args={[head, undefined, cap]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.7} metalness={0} />
      </instancedMesh>
      <PhoneLights points={phonePoints} size={0.045 * unit} />
    </group>
  );
}

/** Saca el paso plano → mundo de dos butacas ya proyectadas (lejanas entre sí). */
export function mapToWorldFromSeats(
  seats: { x?: number; y?: number; px: number; pz: number }[]
): MapToWorld | null {
  const pts = seats.filter(
    (s) => typeof s.x === 'number' && typeof s.y === 'number' && Number.isFinite(s.px)
  ) as { x: number; y: number; px: number; pz: number }[];
  if (pts.length < 2) return null;
  let a = pts[0]!;
  let b = pts[0]!;
  for (const p of pts) {
    if (p.x < a.x) a = p;
    if (p.x > b.x) b = p;
  }
  if (b.x - a.x < 1e-6) return null;
  const scale = (b.px - a.px) / (b.x - a.x);
  if (!Number.isFinite(scale) || scale === 0) return null;
  return { scale, cx: a.x - a.px / scale, cy: a.y - a.pz / scale };
}
