'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PhoneLights, pickPhones } from './PhoneLights';
import { personColors } from './InstancedSeats';
import { conResplandor } from './materiales';
import { Publico } from './Publico';
import type { LaidOutSeat } from './bowlLayout';
import type { LugarEnMundo } from './LugaresZona';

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

let ligeroBody: THREE.BufferGeometry | null = null;
let ligeroHead: THREE.BufferGeometry | null = null;

/** Persona de adorno de lejos (pista llena en la portada): ~40 triángulos, no los ~300 de la de cerca. */
function cuerpoLigero() {
  if (ligeroBody) return ligeroBody;
  // Tronco que se afina hacia la cintura y hombros anchos encima: de lejos y desde arriba se lee gente, no estacas.
  const tronco = new THREE.CylinderGeometry(0.1, 0.075, 0.42, 6, 1, true);
  tronco.translate(0, 0.21, 0);
  const hombros = new THREE.CylinderGeometry(0.135, 0.12, 0.1, 6, 1, false);
  hombros.translate(0, 0.46, 0);
  ligeroBody = mergeGeometries([tronco.toNonIndexed(), hombros.toNonIndexed()])!;
  return ligeroBody;
}

function cabezaLigera() {
  if (ligeroHead) return ligeroHead;
  ligeroHead = new THREE.OctahedronGeometry(0.085, 0);
  ligeroHead.translate(0, 0.62, 0);
  return ligeroHead;
}

/** Ropa y piel variadas para la gente de adorno de la pista (de lejos, un mar de colores y no de estacas grises). */
function ropaDeAdorno(r: number, ropa: THREE.Color, piel: THREE.Color) {
  const t = (r >>> 2) % 12;
  const u = ((r >>> 9) % 100) / 100;
  // Ropa de concierto: mucho negro y azul marino, algo de mezclilla y blanco, y de vez en cuando un color (nada de pasteles).
  if (t < 4) ropa.setHSL(0.62, 0.15, 0.03 + u * 0.04);
  else if (t < 7) ropa.setHSL(0.62, 0.4, 0.09 + u * 0.08);
  else if (t === 7) ropa.setHSL(0.1, 0.08, 0.34 + u * 0.22);
  else if (t < 10) ropa.setHSL(0.58, 0.35, 0.16 + u * 0.08);
  else ropa.setHSL(u, 0.5, 0.17 + u * 0.08);
  piel.setHSL(0.06 + u * 0.03, 0.38, 0.14 + ((r >>> 17) % 30) / 100);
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
const _head = new THREE.Color();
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
  ambiente = false,
  realista = false,
  pisoDeZona = false,
  desdeButaca = false,
  lugares,
  enGrada,
  pisoTierra = false,
}: {
  /** Lugares ya acomodados por zona (en orden de ocupación): la gente se para en ellos y no al azar. */
  lugares?: ReadonlyMap<string, LugarEnMundo[]>;
  /** Zonas con gradería propia: no llevan piso aquí. */
  enGrada?: ReadonlySet<string>;
  /** El piso de las zonas es de tierra (ruedo). */
  pisoTierra?: boolean;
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
  /** Gente de adorno (pista llena de lejos): figuras de pocos triángulos. */
  ambiente?: boolean;
  /** Dibujo realista: piso y gente reciben el resplandor del escenario. */
  realista?: boolean;
  /** El piso lleva el color de su zona a la vista (con las butacas pintadas por zona), no solo insinuado. */
  pisoDeZona?: boolean;
  /** Se mira desde un asiento: la gente llega hasta el fondo de la pista y va como recortes también en el teléfono. */
  desdeButaca?: boolean;
}) {
  const body = useMemo(() => (ambiente ? cuerpoLigero() : bodyGeometry()), [ambiente]);
  const head = useMemo(() => (ambiente ? cabezaLigera() : headGeometry()), [ambiente]);
  const matCuerpo = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    return realista ? conResplandor(m, { resplandor: 1.1 }) : m;
  }, [realista]);
  const matCabeza = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
    return realista ? conResplandor(m, { resplandor: 1.1 }) : m;
  }, [realista]);
  const bodyMesh = useRef<THREE.InstancedMesh>(null);
  const headMesh = useRef<THREE.InstancedMesh>(null);

  const people = useMemo(() => {
    const totalSold = zones.reduce((n, z) => n + Math.max(0, z.sold), 0);
    const factor = totalSold > maxPeople ? maxPeople / totalSold : 1;
    // Gente de adorno: la pista se llena a la densidad de un concierto (≈ 0.3 m² por persona: se tocan los hombros), de frente hacia atrás, hasta el tope
    // de personas; lo que no cabe en el tope queda vacío al fondo (un borde de multitud), no repartido en estacas sueltas.
    const metro2 = (unit * 0.6) ** 2;
    const areaZona = (z: GaZone3D) => {
      let a = 0;
      for (let i = 0, j = z.points.length - 1; i < z.points.length; j = i++) {
        a += z.points[j]![0] * z.points[i]![1] - z.points[i]![0] * z.points[j]![1];
      }
      return Math.abs(a / 2) * toWorld.scale * toWorld.scale;
    };
    const areaTotal = ambiente
      ? zones.reduce((n, z) => n + (z.sold > 0 && z.points.length >= 3 ? areaZona(z) : 0), 0)
      : 0;
    const out: {
      x: number;
      y?: number;
      z: number;
      rot: number;
      tall: number;
      r: number;
      zone?: string;
    }[] = [];
    for (const zone of zones) {
      let want = Math.round(Math.max(0, Math.min(zone.sold, zone.capacity)) * factor);
      let sembrar = want;
      if (ambiente && want > 0 && zone.points.length >= 3 && areaTotal > 0) {
        const areaZ = areaZona(zone);
        const llena = Math.min(12000, Math.round(areaZ / (0.3 * metro2)));
        const tope = Math.round((maxPeople * areaZ) / areaTotal);
        // Si lo que cabe en el tope no alcanza para llenar la zona hombro con hombro, se reparte por TODA la zona un poco más holgado
        // (hasta 1.5 veces menos denso) en lugar de dejar el fondo cerca de la cámara en piso vacío; si falta mucho, de frente hacia atrás.
        const holgura = Math.min(desdeButaca ? 2.6 : 1.5, Math.max(1, llena / Math.max(1, tope)));
        sembrar = Math.round(llena / holgura);
        want = Math.min(sembrar, tope);
      }
      if (!want || zone.points.length < 3) continue;
      const puestos = lugares?.get(zone.id);
      if (puestos) {
        const rand = rng(zone.id);
        for (const l of puestos.slice(0, want))
          out.push({
            ...l,
            rot: l.rot + (rand() - 0.5) * 0.5,
            tall: 0.9 + rand() * 0.2,
            r: Math.floor(rand() * 0xffffffff),
            zone: zone.color,
          });
        continue;
      }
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
      while (
        candidates.length < sembrar * 2.2 * (ambiente ? 0.4545 : 1) &&
        guard++ < sembrar * 30
      ) {
        const x = minX + rand() * (maxX - minX);
        const y = minY + rand() * (maxY - minY);
        if (!inside(x, y, zone.points)) continue;
        const wx = (x - toWorld.cx) * toWorld.scale;
        const wz = (y - toWorld.cy) * toWorld.scale;
        candidates.push({
          x,
          y,
          d: ambiente
            ? Math.hypot(wx - stage.x, wz - stage.z) * (0.55 + 0.9 * 0.5)
            : Math.hypot(wx - stage.x, wz - stage.z) + rand() * 2.5,
        });
      }
      if (ambiente) {
        // Gente de adorno: una masa compacta desde el escenario hacia atrás con un borde un poco irregular (nada de gente suelta en el
        // primer plano, donde antes quedaban figuras sueltas porque la distancia se mezclaba con un azar muy ancho).
        let dmax = 1;
        for (const c of candidates) dmax = Math.max(dmax, c.d);
        for (const c of candidates) c.d = c.d + (rand() - 0.5) * 0.04 * dmax;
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
          r: Math.floor(rand() * 0xffffffff),
          zone: zone.color,
        });
      }
    }
    return out;
  }, [zones, toWorld, stage.x, stage.z, maxPeople, ambiente, desdeButaca, lugares]);

  useLayoutEffect(() => {
    const k = unit * (ambiente ? 1.25 : 1);
    const b = bodyMesh.current;
    const h = headMesh.current;
    if (!b || !h) return;
    b.count = people.length;
    h.count = people.length;
    for (let i = 0; i < people.length; i++) {
      const p = people[i]!;
      _dummy.position.set(p.x, 0.02 + (p.y ?? 0), p.z);
      _dummy.rotation.set(0, p.rot, 0);
      _dummy.scale.set(k, k * p.tall, k);
      _dummy.updateMatrix();
      b.setMatrixAt(i, _dummy.matrix);
      h.setMatrixAt(i, _dummy.matrix);
      if (ambiente) ropaDeAdorno(p.r, _color, _head);
      else personColors(p.zone, p.r, _color, _head);
      b.setColorAt(i, _color);
      h.setColorAt(i, _head);
    }
    b.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
  }, [people, unit, ambiente]);

  const phonePoints = useMemo(
    () =>
      phones
        ? pickPhones(
            people,
            ambiente && realista ? 0.035 : 0.13,
            // `^` devuelve un entero CON signo: con un valor negativo `seed % 1000 < corte` se cumplía siempre y casi la mitad de la gente
            // levantaba el teléfono. En el dibujo realista de pista se pasa a sin signo.
            (p, i) => {
              const v = (Math.imul(i + 1, 2654435761) >>> 0) ^ (p.r & 0xffff);
              return ambiente && realista ? v >>> 0 : v;
            },
            (p, seed) => ({
              x: p.x,
              y: (p.y ?? 0) + 0.86 * unit * p.tall,
              z: p.z,
              seed: seed >>> 10,
            })
          )
        : [],
    [people, phones, unit, ambiente, realista]
  );

  const floors = useMemo(
    () =>
      zones
        .filter((z) => z.points.length >= 3 && !enGrada?.has(z.id))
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
          const color = occupancyColor
            ? occupancyColor(ratio)
            : desdeButaca
              ? '#100f13'
              : lugares
                ? // Con un cuadrito por lugar, el piso se queda neutro para que se cuenten.
                  _floor
                    .set(z.color ?? '#8a6a3d')
                    .lerp(new THREE.Color(pisoTierra ? '#5d452b' : '#1b1d24'), 0.86)
                    .getStyle()
                : _floor
                    .set(z.color ?? '#8a6a3d')
                    // Piso de pista real: concreto oscuro bajo la gente; el tono de la zona apenas se insinúa.
                    .lerp(new THREE.Color(realista ? '#262330' : '#0e0d0f'), pisoDeZona ? 0.6 : 0.9)
                    .multiplyScalar(pisoDeZona ? 0.42 : 1)
                    .getStyle();
          const m = new THREE.MeshStandardMaterial({
            color,
            roughness: 0.85,
            metalness: 0.05,
            side: THREE.DoubleSide,
            transparent: Boolean(occupancyColor),
            opacity: occupancyColor ? 0.85 : 1,
          });
          return {
            id: z.id,
            zone: z,
            geo,
            mat: realista ? conResplandor(m, { resplandor: lugares ? 0.4 : 1.8 }) : m,
          };
        }),
    [
      zones,
      toWorld,
      occupancyColor,
      realista,
      pisoDeZona,
      desdeButaca,
      lugares,
      enGrada,
      pisoTierra,
    ]
  );

  // Realista y de adorno: la gente de la pista son los mismos recortes de personas de espaldas del público de las butacas, de pie (con el
  // cuerpo hasta el piso). De cerca una figura de pocos triángulos se leía como pino de boliche; el recorte se lee como persona y cuesta
  // 4 triángulos en lugar de ~44.
  const comoRecortes = (ambiente && realista) || desdeButaca;
  const recortes = useMemo(
    () =>
      comoRecortes
        ? people.map(
            (p, i) =>
              ({
                id: `pie-${i}-${p.r}`,
                px: p.x,
                py: p.y ?? 0,
                pz: p.z,
                // El recorte mira hacia donde mira la persona (al escenario).
                rotY: p.rot + Math.PI,
              }) as unknown as LaidOutSeat
          )
        : [],
    [comoRecortes, people]
  );
  // Hasta dónde llega la luz del escenario en la pista: el primer tercio de la gente, contando desde la tarima.
  const luzEscenario = useMemo(() => {
    let dmax = 1;
    for (const p of people) dmax = Math.max(dmax, Math.hypot(p.x - stage.x, p.z - stage.z));
    return { x: stage.x, z: stage.z, r: dmax * 0.5 };
  }, [people, stage.x, stage.z]);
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
          <primitive object={f.mat} attach="material" />
        </mesh>
      ))}
      {comoRecortes ? (
        <Publico
          butacas={recortes}
          m={unit * 0.6}
          pie
          sala={0.55}
          contorno="#4dadff"
          escenario={luzEscenario}
          animar={realista}
        />
      ) : (
        <>
          <instancedMesh
            ref={bodyMesh}
            args={[body, undefined, cap]}
            castShadow
            receiveShadow
            frustumCulled={false}
          >
            <primitive object={matCuerpo} attach="material" />
          </instancedMesh>
          <instancedMesh ref={headMesh} args={[head, undefined, cap]} frustumCulled={false}>
            <primitive object={matCabeza} attach="material" />
          </instancedMesh>
        </>
      )}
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
