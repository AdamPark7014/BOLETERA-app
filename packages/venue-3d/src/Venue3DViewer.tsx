/// <reference path="./react-three-fiber.d.ts" />
'use client';

import { useEffect, useMemo, useState, useRef, type CSSProperties } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import {
  OrbitControls,
  PerspectiveCamera,
  ContactShadows,
  Environment,
  Lightformer,
  Billboard,
  Text,
  Line,
} from '@react-three/drei';
import * as THREE from 'three';
import { ShotCamera } from './ShotCamera';
import { VenueArchitecture, venueBounds, type VenueBounds } from './VenueArchitecture';
import { ConcertStage } from './ConcertStage';
import { SportsCourt } from './SportsCourt';
import { SceneEffects } from './SceneEffects';
import { detectQuality, prefersReducedMotion, type RenderQuality } from './quality';
import { TAKEN_GRAY, InstancedSeats } from './InstancedSeats';
import { SectionNameLabels } from './SectionNameLabels';
import {
  StandingCrowd,
  mapToWorldFromSeats,
  type GaZone3D,
  type MapToWorld,
} from './StandingCrowd';
import {
  layoutSeatsAuto,
  sectionColor,
  type BowlSeat,
  type LaidOutSeat,
  type SectionPlate,
} from './bowlLayout';
import {
  calculateSightlines,
  priceHeatColor,
  projectEgressOverlaysTo3D,
  resolveGeometry,
  sightlineHeatColor,
  type EgressOverlayScene3D,
} from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';
import { BT, toneHeatColor, toneZoneColor } from './btTokens';
import styles from './Venue3DViewer.module.css';

// Paradas de las escalas de calor de @boletera/venue-engine (priceHeatColor / sightlineHeatColor),
// pasadas por el mismo tono que los asientos para que la leyenda diga lo mismo que la escena.
const PRICE_HEAT_STOPS = ['#486581', '#a16207', '#e11d48'];
const VIEW_HEAT_STOPS = ['#3f3f46', '#be4646', '#b48c32', '#38a078', '#22c55e'];
/** Ocupación: verde = casi vacía, rojo = casi llena. */
const OCC_HEAT_STOPS = ['#2f855a', '#a3a32c', '#c2410c', '#be123c'];

function occupancyColor(ratio: number) {
  const r = Math.max(0, Math.min(1, ratio)) * (OCC_HEAT_STOPS.length - 1);
  const i = Math.min(OCC_HEAT_STOPS.length - 2, Math.floor(r));
  const c = new THREE.Color(OCC_HEAT_STOPS[i]!).lerp(
    new THREE.Color(OCC_HEAT_STOPS[i + 1]!),
    r - i
  );
  return toneHeatColor(`#${c.getHexString()}`) ?? `#${c.getHexString()}`;
}

function heatScale(stops: string[]): CSSProperties {
  return { background: `linear-gradient(90deg, ${stops.map((c) => toneHeatColor(c)).join(', ')})` };
}

/** Muestra de la leyenda «Libre»: franjas con los tonos reales de las zonas (máx. 4). */
function zoneSwatch(colors: string[]): CSSProperties | undefined {
  const list = Array.from(new Set(colors.filter(Boolean))).slice(0, 4);
  if (list.length === 0) return undefined;
  if (list.length === 1) return { background: list[0] };
  const step = 100 / list.length;
  const stops = list.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(', ');
  return { background: `linear-gradient(90deg, ${stops})` };
}

export type Venue3DHeatMode = 'off' | 'price' | 'view' | 'occupancy';

export interface Seat3D extends BowlSeat {
  x: number;
  y: number;
  z: number;
}

export interface Venue3DViewerProps {
  selectedSeat?: { x: number; y: number; z: number };
  seats?: Seat3D[];
  selectedIds?: string[];
  onToggleSeat?: (seatId: string) => void;
  mode?: 'orbit' | 'seat';
  /** `false` oculta las barras superpuestas (vista desde el asiento en un panel chico). */
  chrome?: boolean;
  className?: string;
  height?: number;
  currency?: string;
  /** Authored stage position/width from the 2D designer, used to center the 3D projection. */
  stage?: {
    x: number;
    y: number;
    width: number;
    rotation?: number;
    elevation?: number;
    /** `field` = cancha (deportes): se dibuja la cancha en vez del escenario. */
    kind?: string;
  };
  aisles?: { id: string; points: [number, number][]; width?: number; levelId?: string }[];
  obstacles?: {
    id: string;
    type: string;
    points: [number, number][];
    height?: number;
    levelId?: string;
  }[];
  stairs?: {
    id: string;
    kind?: string;
    points: [number, number][];
    width?: number;
    fromLevelId?: string;
    toLevelId?: string;
  }[];
  exits?: {
    id: string;
    points: [number, number][];
    width?: number;
    label?: string;
    levelId?: string;
  }[];
  furniture?: {
    id: string;
    type: string;
    x: number;
    y: number;
    rotation?: number;
    levelId?: string;
  }[];
  focusPoints?: {
    id: string;
    label?: string;
    x: number;
    y: number;
    z?: number;
    levelId?: string;
  }[];
  /** Multi-level venue filter chips (same ids as map.venue.levels). */
  levels?: { id: string; name: string; elevation?: number; zIndex?: number }[];
  /** Full map for egress path overlays (same geometry as 2D Salidas) + view heat. */
  mapData?: SeatMapData | null;
  /**
   * Initial heat mode when uncontrolled.
   * `true` → price (same as SeatMapViewer.heatDefault).
   */
  heatDefault?: boolean | Venue3DHeatMode;
  /** Controlled heat mode (omit for internal state). */
  heatMode?: Venue3DHeatMode;
  onHeatModeChange?: (mode: Venue3DHeatMode) => void;
  /** Zonas de admisión general (pista) con su aforo y vendidos: se llenan de gente de pie. */
  gaZones?: GaZone3D[];
  /** Tocar el piso de una zona de pie (pista general) la elige para comprar por cantidad. */
  onPickGaZone?: (zone: GaZone3D) => void;
  /**
   * Nivel de detalle fijo (la app móvil lo elige y lo baja si el teléfono no da los cuadros). Sin él se detecta
   * según el equipo, como siempre.
   */
  quality?: RenderQuality;
  /**
   * Encuadre inicial de teléfono en vertical (la app móvil lo enciende): la cámara sube y se acerca lo justo para que
   * el recinto llene el ancho del cuadro, y la sala queda un poco más abajo para que los controles de arriba y la
   * hoja de abajo no la tapen. Sin él (web) el encuadre es el de siempre.
   */
  phoneFraming?: boolean;
}

function resolveHeatDefault(heatDefault?: boolean | Venue3DHeatMode): Venue3DHeatMode {
  if (heatDefault === true || heatDefault === 'price') return 'price';
  if (heatDefault === 'view') return 'view';
  return 'off';
}

function polylineCenter(points: [number, number, number][]) {
  if (!points.length) return [0, 0, 0] as [number, number, number];
  const sx = points.reduce((n, p) => n + p[0], 0) / points.length;
  const sy = points.reduce((n, p) => n + p[1], 0) / points.length;
  const sz = points.reduce((n, p) => n + p[2], 0) / points.length;
  return [sx, sy, sz] as [number, number, number];
}

function GeometryOverlays({
  aisles,
  obstacles,
  stairs,
  exits,
  furniture,
  focusPoints,
}: {
  aisles: Array<{ id: string; points: [number, number, number][]; width?: number }>;
  obstacles: Array<{
    id: string;
    type: string;
    points: [number, number, number][];
    height: number;
  }>;
  stairs?: Array<{ id: string; kind: string; points: [number, number, number][]; width?: number }>;
  exits?: Array<{
    id: string;
    label?: string;
    points: [number, number, number][];
    width?: number;
  }>;
  furniture?: Array<{
    id: string;
    type: string;
    label?: string;
    position: [number, number, number];
    rotation?: number;
  }>;
  focusPoints?: Array<{
    id: string;
    label?: string;
    position: [number, number, number];
    levelId?: string;
  }>;
}) {
  return (
    <group>
      {aisles.map((aisle) => {
        if (aisle.points.length < 2) return null;
        // World units: map width defaults ~24u → ~0.55m corridor when scale≈40 in engine
        const corridorW = Math.max(0.25, Math.min(2.4, (aisle.width ?? 24) * 0.025));
        return (
          <group key={aisle.id}>
            {aisle.points.slice(0, -1).map((a, i) => {
              const b = aisle.points[i + 1];
              const dx = b[0] - a[0];
              const dz = b[2] - a[2];
              const len = Math.hypot(dx, dz) || 0.01;
              const midX = (a[0] + b[0]) / 2;
              const midZ = (a[2] + b[2]) / 2;
              const rotY = Math.atan2(dx, dz);
              return (
                <mesh
                  key={`${aisle.id}-${i}`}
                  position={[midX, 0.03, midZ]}
                  rotation={[-Math.PI / 2, 0, -rotY]}
                  receiveShadow
                >
                  <planeGeometry args={[Math.max(len, 0.2), corridorW]} />
                  <meshBasicMaterial
                    color={BT.textTertiary}
                    transparent
                    opacity={0.22}
                    depthWrite={false}
                  />
                </mesh>
              );
            })}
          </group>
        );
      })}
      {(stairs ?? []).map((stair) => {
        if (stair.points.length < 2) return null;
        const stairW = Math.max(0.35, Math.min(2.8, (stair.width ?? 28) * 0.025));
        return (
          <group key={stair.id}>
            {stair.points.slice(0, -1).map((a, i) => {
              const b = stair.points[i + 1];
              const dx = b[0] - a[0];
              const dz = b[2] - a[2];
              const len = Math.hypot(dx, dz) || 0.01;
              const midX = (a[0] + b[0]) / 2;
              const midZ = (a[2] + b[2]) / 2;
              const rotY = Math.atan2(dx, dz);
              const stepY = 0.06 + i * 0.05;
              return (
                <mesh
                  key={`${stair.id}-${i}`}
                  position={[midX, stepY, midZ]}
                  rotation={[0, rotY, 0]}
                  castShadow
                >
                  <boxGeometry args={[stairW, 0.08, Math.max(len, 0.25)]} />
                  <meshStandardMaterial color={BT.goldDeep} roughness={0.7} metalness={0.1} />
                </mesh>
              );
            })}
          </group>
        );
      })}
      {(exits ?? []).map((exit) => {
        if (!exit.points.length) return null;
        const p = exit.points[0];
        const doorW = Math.max(0.45, Math.min(2.2, (exit.width ?? 32) * 0.03));
        return (
          <group key={exit.id} position={[p[0], 0, p[2]]}>
            <mesh position={[0, 1.05, 0]} castShadow>
              <boxGeometry args={[doorW, 2.1, 0.12]} />
              <meshStandardMaterial color={BT.moneyIn} roughness={0.55} />
            </mesh>
            <mesh position={[0, 2.25, 0]}>
              <boxGeometry args={[doorW * 1.05, 0.18, 0.14]} />
              <meshStandardMaterial color={BT.text} roughness={0.4} />
            </mesh>
            <Billboard position={[0, 2.6, 0]}>
              <Text
                fontSize={0.28}
                color={BT.text}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.02}
                outlineColor={BT.ink}
              >
                {exit.label ?? 'Salida'}
              </Text>
            </Billboard>
          </group>
        );
      })}
      {(furniture ?? []).map((item) => {
        const [x, y, z] = item.position;
        const rotY = ((item.rotation ?? 0) * Math.PI) / 180;
        if (item.type === 'led') {
          return (
            <group key={item.id} position={[x, y, z]} rotation={[0, rotY, 0]}>
              <mesh castShadow>
                <boxGeometry args={[2.4, 1.1, 0.12]} />
                <meshStandardMaterial
                  color={BT.inkOverlay}
                  emissive={BT.seatAccess}
                  emissiveIntensity={0.18}
                  roughness={0.35}
                  metalness={0.2}
                />
              </mesh>
              <Billboard position={[0, 0.85, 0]}>
                <Text
                  fontSize={0.22}
                  color={BT.textSecondary}
                  anchorX="center"
                  anchorY="middle"
                  outlineWidth={0.015}
                  outlineColor={BT.ink}
                >
                  LED
                </Text>
              </Billboard>
            </group>
          );
        }
        if (item.type === 'speaker') {
          return (
            <group key={item.id} position={[x, y, z]} rotation={[0, rotY, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.55, 0.9, 0.45]} />
                <meshStandardMaterial color={BT.inkOverlay} roughness={0.65} metalness={0.25} />
              </mesh>
              <mesh position={[0, 0.15, 0.2]}>
                <cylinderGeometry args={[0.18, 0.18, 0.08, 20]} />
                <meshStandardMaterial color={BT.lineStrong} roughness={0.5} />
              </mesh>
              <Billboard position={[0, 0.7, 0]}>
                <Text
                  fontSize={0.2}
                  color={BT.textSecondary}
                  anchorX="center"
                  anchorY="middle"
                  outlineWidth={0.012}
                  outlineColor={BT.ink}
                >
                  Altavoz
                </Text>
              </Billboard>
            </group>
          );
        }
        // door / default
        return (
          <group key={item.id} position={[x, 0, z]} rotation={[0, rotY, 0]}>
            <mesh position={[0, 1.0, 0]} castShadow>
              <boxGeometry args={[0.9, 2.0, 0.1]} />
              <meshStandardMaterial color={BT.goldDeep} roughness={0.6} />
            </mesh>
            <Billboard position={[0, 2.25, 0]}>
              <Text
                fontSize={0.22}
                color={BT.textSecondary}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.015}
                outlineColor={BT.ink}
              >
                {item.label ?? 'Puerta'}
              </Text>
            </Billboard>
          </group>
        );
      })}
      {(focusPoints ?? []).map((fp) => {
        const [x, y, z] = fp.position;
        return (
          <group key={fp.id} position={[x, y, z]}>
            <mesh>
              <octahedronGeometry args={[0.28, 0]} />
              <meshStandardMaterial
                color={BT.gold}
                emissive={BT.goldDeep}
                emissiveIntensity={0.2}
                roughness={0.35}
                metalness={0.15}
              />
            </mesh>
            <mesh position={[0, -0.05, 0]}>
              <sphereGeometry args={[0.12, 16, 16]} />
              <meshBasicMaterial color={BT.text} />
            </mesh>
            <Billboard position={[0, 0.55, 0]}>
              <Text
                fontSize={0.24}
                color={BT.text}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.018}
                outlineColor={BT.ink}
              >
                {fp.label ?? 'Foco'}
              </Text>
            </Billboard>
          </group>
        );
      })}
      {obstacles.map((obs) => {
        if (obs.points.length < 3) return null;
        const [cx, , cz] = polylineCenter(obs.points);
        const xs = obs.points.map((p) => p[0]);
        const zs = obs.points.map((p) => p[2]);
        const w = Math.max(Math.max(...xs) - Math.min(...xs), 0.6);
        const d = Math.max(Math.max(...zs) - Math.min(...zs), 0.6);
        const h = Math.min(Math.max(obs.height * 0.01, 0.6), 3.5);
        return (
          <mesh key={obs.id} position={[cx, h / 2, cz]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial
              color={BT.lineStrong}
              roughness={0.85}
              metalness={0.05}
              transparent
              opacity={0.72}
            />
          </mesh>
        );
      })}
    </group>
  );
}

function EgressPathOverlays({
  overlay,
  highlightSection,
}: {
  overlay: EgressOverlayScene3D | null;
  highlightSection?: string | null;
}) {
  if (!overlay) return null;
  return (
    <group>
      {overlay.paths.map((path) => {
        if (path.points.length < 2) return null;
        const active =
          Boolean(highlightSection) &&
          (path.sectionName === highlightSection || path.sectionId === highlightSection);
        return (
          <Line
            key={`egress-${path.sectionId}`}
            points={path.points}
            color={active ? BT.gold : BT.textSecondary}
            lineWidth={active ? 3.5 : 1.8}
            transparent
            opacity={active ? 0.95 : 0.45}
            dashed
            dashSize={active ? 0.35 : 0.22}
            gapSize={active ? 0.18 : 0.16}
            depthWrite={false}
          />
        );
      })}
      {overlay.bottlenecks.map((b) => {
        if (b.points.length < 2) return null;
        return (
          <Line
            key={`bn-${b.edgeId}`}
            points={b.points}
            color={BT.moneyOut}
            lineWidth={5}
            transparent
            opacity={0.88}
            depthWrite={false}
          />
        );
      })}
    </group>
  );
}

/** Labels live in the HUD legend — avoid overlapping floating text on seats. */
/** Marca dorada que flota sobre cada lugar elegido: se encuentra de un vistazo en miles. */
function SelectedMarkers({
  seats,
  selectedIds,
  seatSize,
}: {
  seats: LaidOutSeat[];
  selectedIds: Set<string>;
  seatSize?: number;
}) {
  const picked = useMemo(
    () => (selectedIds.size === 0 ? [] : seats.filter((s) => selectedIds.has(s.id))),
    [seats, selectedIds]
  );
  const k = Math.min(1.3, Math.max(0.12, (seatSize ?? 0.3) / 0.3));
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!group.current) return;
    const t = clock.getElapsedTime();
    group.current.children.forEach((c, i) => {
      c.position.y = (c.userData.baseY as number) + Math.sin(t * 2 + i) * 0.04 * k;
    });
  });
  return (
    <group ref={group}>
      {picked.map((s) => (
        <group
          key={s.id}
          position={[s.px, s.py + 0.62 * k, s.pz]}
          userData={{ baseY: s.py + 0.62 * k }}
        >
          <mesh rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[0.07 * k, 0.16 * k, 20]} />
            <meshStandardMaterial
              color="#2a2010"
              emissive={BT.gold}
              emissiveIntensity={2.4}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0.12 * k, 0]}>
            <sphereGeometry args={[0.075 * k, 20, 14]} />
            <meshStandardMaterial
              color="#2a2010"
              emissive="#ffe2a6"
              emissiveIntensity={2.8}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const MIN_CAM_Y = 3.4;

/**
 * Encuadre inicial de la vista «Libre»: el recinto llena el cuadro. Antes la cámara y el punto de mira eran fijos y el
 * auditorio quedaba chico, abajo, con medio cuadro en negro. La cámara arranca detrás del público, viendo al
 * escenario: si el plano trae el escenario abajo, se pone del otro lado para que no lo tape.
 */
function overviewFrame(
  b: VenueBounds,
  aspect: number,
  seats: ReadonlyArray<{ pz: number }>,
  stageZ: number,
  phone = false
) {
  const audienceZ = seats.length ? seats.reduce((sum, seat) => sum + seat.pz, 0) / seats.length : 0;
  const side = stageZ - audienceZ > b.rz * 0.25 ? -1 : 1;
  if (phone && aspect < 0.9) return phoneOverviewFrame(b, aspect, side);
  // En un cuadro angosto (teléfono) se aleja lo justo para que no se corten las alas del recinto.
  const narrow = Math.min(2.2, Math.max(1, 1.5 / Math.max(0.4, aspect)));
  const reach = Math.max(b.rx * 1.02, b.rz * 1.15, 4) * narrow;
  const target: [number, number, number] = [b.cx, b.top * 0.25, b.cz];
  const eye: [number, number, number] = [
    b.cx,
    target[1] + Math.max(MIN_CAM_Y, reach * 1.05),
    b.cz + side * reach * 1.25,
  ];
  return { target, eye, distance: Math.hypot(eye[1] - target[1], eye[2] - target[2]) };
}

/**
 * Teléfono en vertical (cuadro más alto que ancho). El ancho manda: se calcula la distancia exacta para que la
 * elipse del recinto ocupe el ancho (en vez del factor `narrow` de arriba, que dejaba la sala chica y mucho negro
 * debajo), la cámara sube a ~58° para que la sala se vea más honda y el punto de mira se corre hacia el fondo para
 * dejar la sala un poco por debajo del centro: arriba van los controles de la app y abajo su hoja.
 */
const PHONE_FOV_V = (40 * Math.PI) / 180;
const PHONE_ELEVATION = (58 * Math.PI) / 180;
// Un poco menos de 1: el muro decorativo se recorta en los lados y las butacas llenan el ancho.
const PHONE_FILL = 0.9;
const PHONE_LIFT = 0.07;

function phoneOverviewFrame(b: VenueBounds, aspect: number, side: number) {
  const tanV = Math.tan(PHONE_FOV_V / 2);
  const tanH = tanV * Math.max(0.3, aspect);
  const distance = Math.max((b.rx * PHONE_FILL) / tanH, b.top * 3, 6);
  const baseY = b.top * 0.25;
  // Bajar la imagen un `PHONE_LIFT` de la altura: el punto de mira se corre hacia el fondo, sobre el piso.
  const shift = (PHONE_LIFT * 2 * distance * tanV) / Math.sin(PHONE_ELEVATION);
  const target: [number, number, number] = [b.cx, baseY, b.cz - side * shift];
  const eye: [number, number, number] = [
    b.cx,
    baseY + Math.max(MIN_CAM_Y, distance * Math.sin(PHONE_ELEVATION)),
    target[2] + side * distance * Math.cos(PHONE_ELEVATION),
  ];
  return { target, eye, distance };
}

function ConstrainedOrbit({
  target,
  distance,
  autoOrbit,
  onUserInteract,
}: {
  target: [number, number, number];
  distance: number;
  autoOrbit: boolean;
  onUserInteract: () => void;
}) {
  // `any` here: drei's OrbitControls imperative handle type doesn't line up cleanly
  // with the minimal {object, update} shape this clamp actually needs.
  const ref = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any

  useFrame(() => {
    const ctrl = ref.current as { object: { position: { y: number } }; update: () => void } | null;
    if (!ctrl) return;
    const cam = ctrl.object;
    if (cam.position.y < MIN_CAM_Y) {
      cam.position.y = MIN_CAM_Y;
      ctrl.update();
    }
  });

  return (
    <OrbitControls
      ref={ref}
      enablePan={false}
      // Stay above the horizon so we never look under the floor.
      minPolarAngle={0.55}
      maxPolarAngle={Math.PI / 2.35}
      minDistance={Math.max(3, distance * 0.35)}
      maxDistance={distance * 1.35}
      target={target}
      enableDamping
      dampingFactor={0.07}
      autoRotate={autoOrbit}
      autoRotateSpeed={0.55}
      onStart={onUserInteract}
    />
  );
}

/** Vistas de cámara que el comprador puede pedir. «libre» = órbita con el dedo o el mouse. */
export type Venue3DView = 'libre' | 'arriba' | 'lado' | 'asiento';

type Point3 = { x: number; y: number; z: number };
type CameraShot = { key: string; eye: Point3; lookAt: Point3; fov: number };

/**
 * Campo de visión de la vista desde el asiento: el ojo humano «enfoca» el escenario, así que se encuadra el
 * escenario con un poco de su entorno (≈2.2 veces su ancho) en vez de un gran angular fijo de 55°, que en un
 * recinto grande hacía que todo se viera lejísimos. Cerca del escenario se abre; al fondo, se cierra (≥ 24°).
 */
export function seatViewFov(
  seat: Point3 | undefined,
  stage: { x: number; z: number; width: number } | undefined,
  aspect = 1.6
): number {
  if (!seat || !stage || !(stage.width > 0)) return 50;
  const dist = Math.hypot(seat.x - stage.x, seat.z - stage.z);
  if (!(dist > 0)) return 55;
  const visible = stage.width * 2.2;
  const vertical = 2 * Math.atan(visible / (2 * dist * Math.max(1, aspect)));
  const deg = (vertical * 180) / Math.PI;
  return Math.round(Math.min(55, Math.max(24, deg)));
}

/** `eye` va 1.2 abajo porque SeatViewCamera sube el ojo esa altura sobre la base del asiento. */
function shotFor(
  view: Venue3DView,
  stageZ: number,
  seat?: Point3,
  stageLook?: Point3,
  b?: VenueBounds,
  seatFov = 55
): CameraShot | null {
  const focusZ = stageZ * 0.28;
  if (view === 'arriba' && b) {
    return {
      key: 'arriba',
      eye: { x: b.cx, y: Math.max(14, Math.max(b.rx, b.rz) * 2.3) - 1.2, z: b.cz + 0.6 },
      lookAt: { x: b.cx, y: 0, z: b.cz },
      fov: 52,
    };
  }
  if (view === 'lado' && b) {
    // Desde lo alto de la grada lateral, mirando el ruedo y el escenario en diagonal.
    return {
      key: 'lado',
      eye: { x: b.cx + b.rx * 0.78, y: b.top + 1.9 - 1.2, z: b.cz + b.rz * 0.42 },
      lookAt: { x: b.cx - b.rx * 0.15, y: b.top * 0.25, z: b.cz - b.rz * 0.2 },
      fov: 58,
    };
  }
  if (view === 'arriba') {
    return {
      key: 'arriba',
      // Dentro de la niebla (16–38): más alto se apagaba todo.
      eye: { x: 0, y: 18 - 1.2, z: focusZ + 0.6 },
      lookAt: { x: 0, y: 0, z: focusZ },
      fov: 56,
    };
  }
  if (view === 'lado') {
    return {
      key: 'lado',
      // Dentro del recinto (los muros laterales están en x = ±12.5), a la altura de la grada.
      eye: { x: 10.5, y: 3.4 - 1.2, z: focusZ + 2.5 },
      lookAt: { x: -1.5, y: 1, z: focusZ - 0.5 },
      fov: 50,
    };
  }
  if (view === 'asiento' && seat) {
    return {
      key: `asiento-${seat.x}-${seat.z}`,
      eye: seat,
      // A la altura de quien está en el escenario, no al piso.
      lookAt: stageLook ?? { x: 0, y: 1.5, z: stageZ },
      fov: seatFov,
    };
  }
  return null;
}

function Scene({
  seats,
  stageZ = -6.6,
  stagePose,
  aisles,
  obstacles,
  stairs,
  exits,
  furniture,
  focusPoints,
  egressOverlay,
  highlightEgressSection,
  selectedIds,
  heatBySeat,
  onToggleSeat,
  onHoverSeat,
  mode,
  selectedSeat,
  seatLookAt,
  autoOrbit,
  onUserInteract,
  cameraShot,
  firstPersonFov,
  seatSize,
  quality,
  animate,
  venueSeats,
  gaZones,
  toWorld,
  occupancyMode,
  stageKind,
  onPickGaZone,
  turnToken = 0,
  phoneFraming = false,
}: {
  /** Encuadre inicial de teléfono en vertical (ver `phoneOverviewFrame`). */
  phoneFraming?: boolean;
  /** Cambia → la vista desde el asiento voltea 180°. */
  turnToken?: number;
  onPickGaZone?: (zone: GaZone3D) => void;
  stageKind?: string;
  gaZones?: GaZone3D[];
  toWorld?: MapToWorld | null;
  occupancyMode?: boolean;
  /** Todas las butacas (sin filtro de nivel): el edificio no cambia al filtrar. */
  venueSeats: LaidOutSeat[];
  quality: RenderQuality;
  animate: boolean;
  seatSize?: number;
  seats: LaidOutSeat[];
  plates: SectionPlate[];
  stageZ?: number;
  stagePose?: {
    x: number;
    y: number;
    z: number;
    width: number;
    depth: number;
    rotation: number;
  };
  aisles: Array<{ id: string; points: [number, number, number][]; width?: number }>;
  obstacles: Array<{
    id: string;
    type: string;
    points: [number, number, number][];
    height: number;
  }>;
  stairs: Array<{ id: string; kind: string; points: [number, number, number][]; width?: number }>;
  exits: Array<{
    id: string;
    label?: string;
    points: [number, number, number][];
    width?: number;
  }>;
  furniture: Array<{
    id: string;
    type: string;
    label?: string;
    position: [number, number, number];
    rotation?: number;
  }>;
  focusPoints: Array<{
    id: string;
    label?: string;
    position: [number, number, number];
    levelId?: string;
  }>;
  egressOverlay: EgressOverlayScene3D | null;
  highlightEgressSection?: string | null;
  selectedIds: Set<string>;
  heatBySeat?: Map<string, string> | null;
  onToggleSeat?: (id: string) => void;
  onHoverSeat: (seat: LaidOutSeat | null) => void;
  mode: 'orbit' | 'seat';
  selectedSeat?: { x: number; y: number; z: number };
  /** Solo cuando el visor deduce el asiento: mirar al escenario. */
  seatLookAt?: { x: number; y: number; z: number };
  autoOrbit: boolean;
  onUserInteract: () => void;
  /** Cámara fija desde arriba, de lado o desde el asiento; sin ella, órbita libre. */
  cameraShot?: CameraShot | null;
  /** Campo de visión de la vista desde el asiento (ver `seatViewFov`). */
  firstPersonFov?: number;
}) {
  // Ambiente de concierto (teléfonos encendidos) solo con escenario y sin capas de datos encima.
  const concertMood = stageKind !== 'field' && !heatBySeat && !occupancyMode;
  const viewport = useThree((st) => st.size);
  const canvasAspect = Math.round((viewport.width / Math.max(1, viewport.height)) * 10) / 10 || 1.6;
  const overview = useMemo(
    () =>
      overviewFrame(
        venueBounds(
          venueSeats,
          stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }
        ),
        canvasAspect,
        venueSeats,
        stagePose?.z ?? stageZ,
        phoneFraming
      ),
    [venueSeats, stagePose, stageZ, canvasAspect, phoneFraming]
  );

  const fromSeat = Boolean(mode === 'seat' ? selectedSeat : cameraShot?.key.startsWith('asiento'));

  return (
    <>
      <color attach="background" args={['#0a0a0d']} />
      {/* Humo de concierto: lo lejano se funde en penumbra cálida. */}
      <fog attach="fog" args={['#0d0c11', 26, 70]} />
      {/* Desde un asiento el recinto se ve de adentro y de lejos: un poco más de luz de relleno (sin sumar luces, que
          recompilaría los materiales) para que los niveles altos y los bajo-balcón no se vean negros. */}
      <ambientLight intensity={fromSeat ? 1.08 : 0.78} />
      {/* Luz de sala a media intensidad, cálida, desde el techo. */}
      <directionalLight
        position={[6, 18, 9]}
        intensity={1.9}
        color="#ffe9cc"
        castShadow={quality !== 'low'}
        shadow-mapSize={quality === 'high' ? [2048, 2048] : [1024, 1024]}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-8, 9, -6]} intensity={0.65} color="#9fb4ff" />
      <hemisphereLight
        intensity={fromSeat ? 1.2 : 0.85}
        color="#fff4e0"
        groundColor={fromSeat ? '#2a2730' : '#16151a'}
      />

      <VenueArchitecture
        seats={venueSeats}
        stage={stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }}
        quality={quality}
      />
      {stageKind === 'field' && stagePose ? (
        <SportsCourt
          pose={stagePose}
          quality={quality}
          animate={animate}
          unit={(seatSize ?? 0.3) / 0.3}
        />
      ) : (
        <ConcertStage
          z={stageZ}
          pose={stagePose}
          unit={(seatSize ?? 0.3) / 0.3}
          quality={quality}
          animate={animate}
          showLabel={mode !== 'seat' && !cameraShot?.key.startsWith('asiento')}
        />
      )}
      <GeometryOverlays
        aisles={aisles}
        obstacles={obstacles}
        stairs={stairs}
        exits={exits}
        furniture={furniture}
        focusPoints={focusPoints}
      />
      <EgressPathOverlays overlay={egressOverlay} highlightSection={highlightEgressSection} />
      {/* Una sola malla por pieza (asiento, respaldo, grada) para miles de butacas; antes era un
          componente por butaca y un recinto de 7,500 trababa el teléfono. */}
      <InstancedSeats
        seats={seats}
        selectedIds={selectedIds}
        heatBySeat={heatBySeat}
        onToggleSeat={onToggleSeat}
        onHoverSeat={onHoverSeat}
        seatSize={seatSize}
        phones={concertMood}
      />
      <SelectedMarkers seats={seats} selectedIds={selectedIds} seatSize={seatSize} />
      {mode !== 'seat' && !cameraShot?.key.startsWith('asiento') ? (
        <SectionNameLabels seats={seats} seatSize={seatSize} />
      ) : null}
      {gaZones && gaZones.length > 0 && toWorld ? (
        <StandingCrowd
          zones={gaZones}
          toWorld={toWorld}
          unit={(seatSize ?? 0.3) / 0.3}
          stage={stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }}
          maxPeople={quality === 'low' ? 1500 : quality === 'medium' ? 4000 : 6000}
          occupancyColor={occupancyMode ? occupancyColor : undefined}
          phones={concertMood}
          onPickZone={onPickGaZone}
        />
      ) : null}
      {quality !== 'high' && (
        <ContactShadows position={[0, 0, 0]} opacity={0.5} scale={30} blur={2.6} far={14} />
      )}
      <SceneEffects quality={quality} />

      {/* Reflejos sin descargar nada: antes el preset «city» bajaba un HDR de GitHub en cada visita
          (y si no llegaba, la escena se quedaba en blanco). Luces de estudio hechas aquí. */}
      <Environment resolution={64} frames={1}>
        <Lightformer
          form="rect"
          intensity={1.6}
          color={BT.text}
          position={[0, 6, -8]}
          scale={[12, 3, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.6}
          color={BT.gold}
          position={[-8, 3, 4]}
          scale={[6, 2, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.5}
          color={BT.textSecondary}
          position={[8, 3, 4]}
          scale={[6, 2, 1]}
        />
      </Environment>

      {mode === 'seat' && selectedSeat ? (
        <ShotCamera
          key={`seat-${selectedSeat.x}-${selectedSeat.y}-${selectedSeat.z}`}
          target={selectedSeat}
          lookAt={seatLookAt}
          fov={firstPersonFov}
          look="first"
          turnToken={turnToken}
          onUserInteract={onUserInteract}
        />
      ) : cameraShot ? (
        <ShotCamera
          key={cameraShot.key}
          target={cameraShot.eye}
          lookAt={cameraShot.lookAt}
          fov={cameraShot.fov}
          durationMs={900}
          look={cameraShot.key.startsWith('asiento') ? 'first' : 'orbit'}
          turnToken={turnToken}
          onUserInteract={onUserInteract}
        />
      ) : (
        <>
          <PerspectiveCamera makeDefault position={overview.eye} fov={40} />
          <ConstrainedOrbit
            target={overview.target}
            distance={overview.distance}
            autoOrbit={autoOrbit}
            onUserInteract={onUserInteract}
          />
        </>
      )}
    </>
  );
}

export function Venue3DViewer({
  selectedSeat,
  seats = [],
  selectedIds = [],
  onToggleSeat,
  mode = 'orbit',
  chrome = true,
  className,
  height = 520,
  currency = 'MXN',
  stage,
  aisles: aislesProp,
  obstacles: obstaclesProp,
  stairs: stairsProp,
  exits: exitsProp,
  furniture: furnitureProp,
  focusPoints: focusPointsProp,
  levels: levelsProp = [],
  mapData = null,
  heatDefault,
  heatMode: heatModeProp,
  onHeatModeChange,
  gaZones,
  onPickGaZone,
  quality: qualityProp,
  phoneFraming = false,
}: Venue3DViewerProps) {
  const [hover, setHover] = useState<LaidOutSeat | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [quality, setQuality] = useState<RenderQuality>('medium');
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    setQuality(qualityProp ?? detectQuality(!chrome || height < 360));
    setAnimate(!prefersReducedMotion());
  }, [chrome, height, qualityProp]);
  const [view, setView] = useState<Venue3DView>('libre');
  // Desde qué asiento se mira (no siempre el último elegido) y los anteriores, para poder regresar a ellos.
  const [viewSeatId, setViewSeatId] = useState<string | null>(null);
  const [seatTrail, setSeatTrail] = useState<string[]>([]);
  const [turnToken, setTurnToken] = useState(0);
  const viewSeatRef = useRef<string | null>(null);
  const prevSelected = useRef<string[]>(selectedIds);
  useEffect(() => {
    const prev = prevSelected.current;
    prevSelected.current = selectedIds;
    const added = selectedIds.filter((id) => !prev.includes(id));
    if (added.length === 0) return;
    const next = added[added.length - 1]!;
    const cur = viewSeatRef.current;
    if (cur && cur !== next) setSeatTrail((t) => [...t.filter((x) => x !== cur), cur].slice(-8));
    viewSeatRef.current = next;
    setViewSeatId(next);
  }, [selectedIds]);
  const sitAt = (id: string) => {
    const cur = viewSeatRef.current;
    if (cur === id) return;
    if (cur) setSeatTrail((t) => [...t.filter((x) => x !== cur && x !== id), cur].slice(-8));
    viewSeatRef.current = id;
    setViewSeatId(id);
  };
  const goBackSeat = () => {
    const prev = seatTrail[seatTrail.length - 1];
    if (!prev) return;
    setSeatTrail((t) => t.slice(0, -1));
    viewSeatRef.current = prev;
    setViewSeatId(prev);
  };
  const [levelFilter, setLevelFilter] = useState<string | 'ALL'>('ALL');
  const [showEgress, setShowEgress] = useState(false);
  const [heatModeInternal, setHeatModeInternal] = useState<Venue3DHeatMode>(() =>
    resolveHeatDefault(heatDefault)
  );
  const heatMode = heatModeProp ?? heatModeInternal;

  function setHeatMode(next: Venue3DHeatMode) {
    onHeatModeChange?.(next);
    if (heatModeProp === undefined) setHeatModeInternal(next);
  }

  function toggleHeat(mode: Exclude<Venue3DHeatMode, 'off'>) {
    setHeatMode(heatMode === mode ? 'off' : mode);
  }

  const levels = useMemo(() => {
    const list = [...levelsProp];
    list.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    return list;
  }, [levelsProp]);

  const layout = useMemo(() => {
    const enriched: BowlSeat[] = seats.map((s, i) => ({
      ...s,
      // Tono sobrio sobre --ink; conserva el matiz de la zona del mapa 2D.
      color: toneZoneColor(s.color || sectionColor(s.section || String(i))),
    }));
    return layoutSeatsAuto(enriched, {
      mode: 'published',
      stage,
      aisles: aislesProp,
      obstacles: obstaclesProp,
      stairs: stairsProp,
      exits: exitsProp,
      furniture: furnitureProp,
      focusPoints: focusPointsProp,
    });
  }, [
    seats,
    stage,
    aislesProp,
    obstaclesProp,
    stairsProp,
    exitsProp,
    furnitureProp,
    focusPointsProp,
  ]);

  const {
    seats: laidOutAll,
    plates: platesAll,
    stageZ,
    stagePose,
    aisles: aislesAll,
    obstacles: obstaclesAll,
    stairs: stairsAll,
    exits: exitsAll,
    furniture: furnitureAll,
    focusPoints: focusPointsAll,
  } = layout;
  // Tamaño real de una butaca en la escena y altura de los ojos sentado (≈ 1.15 m), para que la
  // vista desde el asiento salga a la altura de una persona en cualquier recinto.
  const seatSize = layout.seatSize ?? 0.3;
  const eyeHeight = Math.min(1.2, Math.max(0.12, seatSize * 3.6));

  const laidOut = useMemo(() => {
    if (levelFilter === 'ALL') return laidOutAll;
    return laidOutAll.filter((s) => !s.levelId || s.levelId === levelFilter);
  }, [laidOutAll, levelFilter]);

  const plates = useMemo(() => {
    if (levelFilter === 'ALL') return platesAll;
    return platesAll.filter((p) => !p.levelId || p.levelId === levelFilter);
  }, [platesAll, levelFilter]);

  const aisles = useMemo(() => {
    if (levelFilter === 'ALL') return aislesAll;
    return aislesAll.filter((a) => !a.levelId || a.levelId === levelFilter);
  }, [aislesAll, levelFilter]);

  const obstacles = useMemo(() => {
    if (levelFilter === 'ALL') return obstaclesAll;
    return obstaclesAll.filter((o) => !o.levelId || o.levelId === levelFilter);
  }, [obstaclesAll, levelFilter]);

  const stairs = useMemo(() => {
    if (levelFilter === 'ALL') return stairsAll;
    return stairsAll.filter((st) => {
      if (!st.fromLevelId && !st.toLevelId) return true;
      return st.fromLevelId === levelFilter || st.toLevelId === levelFilter;
    });
  }, [stairsAll, levelFilter]);

  const exits = useMemo(() => {
    if (levelFilter === 'ALL') return exitsAll;
    return exitsAll.filter((e) => !e.levelId || e.levelId === levelFilter);
  }, [exitsAll, levelFilter]);

  const furniture = useMemo(() => {
    if (levelFilter === 'ALL') return furnitureAll;
    return furnitureAll.filter((f) => !f.levelId || f.levelId === levelFilter);
  }, [furnitureAll, levelFilter]);

  const focusPoints = useMemo(() => {
    if (levelFilter === 'ALL') return focusPointsAll;
    return focusPointsAll.filter((f) => !f.levelId || f.levelId === levelFilter);
  }, [focusPointsAll, levelFilter]);

  const egressOverlay = useMemo(() => {
    if (!showEgress || !mapData) return null;
    return projectEgressOverlaysTo3D(mapData, {
      levelId: levelFilter === 'ALL' ? undefined : levelFilter,
    });
  }, [showEgress, mapData, levelFilter]);

  const priceRange = useMemo(() => {
    const prices: number[] = [];
    for (const s of laidOut) {
      if (s.decorative) continue;
      if (typeof s.price === 'number' && Number.isFinite(s.price) && s.price > 0) {
        prices.push(s.price);
      }
    }
    if (!prices.length) return null;
    return { min: Math.min(...prices), max: Math.max(...prices) };
  }, [laidOut]);

  const sightlineMeta = useMemo(() => {
    if (heatMode !== 'view' || !mapData) return null;
    const result = calculateSightlines(resolveGeometry(mapData), {
      levelId: levelFilter === 'ALL' ? undefined : levelFilter,
    });
    const heatBySeat = new Map<string, string>();
    const gradeBySeat = new Map<string, string>();
    for (const s of result.scores) {
      heatBySeat.set(s.seatId, toneHeatColor(sightlineHeatColor(s.score)) ?? BT.textTertiary);
      gradeBySeat.set(s.seatId, s.grade);
    }
    return { heatBySeat, gradeBySeat, summary: result.summary };
  }, [heatMode, mapData, levelFilter]);

  const priceHeatBySeat = useMemo(() => {
    if (heatMode !== 'price' || !priceRange) return null;
    const heatBySeat = new Map<string, string>();
    for (const s of laidOut) {
      if (s.decorative) continue;
      if (typeof s.price !== 'number' || !Number.isFinite(s.price)) continue;
      heatBySeat.set(
        s.id,
        toneHeatColor(priceHeatColor(s.price, priceRange.min, priceRange.max)) ?? BT.textTertiary
      );
    }
    return heatBySeat.size ? heatBySeat : null;
  }, [heatMode, laidOut, priceRange]);

  // Ocupación por sección: cuánta gente hay en cada lado del recinto.
  const occupancy = useMemo(() => {
    const bySection = new Map<string, { total: number; taken: number }>();
    for (const s of laidOutAll) {
      if (s.decorative || !s.section) continue;
      const cur = bySection.get(s.section) ?? { total: 0, taken: 0 };
      cur.total += 1;
      if (s.status === 'sold' || s.status === 'held') cur.taken += 1;
      bySection.set(s.section, cur);
    }
    for (const z of gaZones ?? []) bySection.set(z.name, { total: z.capacity, taken: z.sold });
    let total = 0;
    let taken = 0;
    for (const v of bySection.values()) {
      total += v.total;
      taken += v.taken;
    }
    return { bySection, total, taken };
  }, [laidOutAll, gaZones]);

  const occupancyHeatBySeat = useMemo(() => {
    if (heatMode !== 'occupancy') return null;
    const heat = new Map<string, string>();
    for (const s of laidOut) {
      if (s.decorative || !s.section) continue;
      const o = occupancy.bySection.get(s.section);
      if (o && o.total > 0) heat.set(s.id, occupancyColor(o.taken / o.total));
    }
    return heat;
  }, [heatMode, laidOut, occupancy]);

  const toWorld = useMemo(() => mapToWorldFromSeats(laidOutAll), [laidOutAll]);

  const heatBySeat =
    heatMode === 'view'
      ? sightlineMeta?.heatBySeat
      : heatMode === 'price'
        ? priceHeatBySeat
        : heatMode === 'occupancy'
          ? occupancyHeatBySeat
          : null;

  const hasPricedSeats = Boolean(priceRange && priceRange.max > 0);
  const showHeatToolbar = hasPricedSeats || Boolean(mapData);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const interactiveCount = laidOut.filter((s) => !s.decorative).length;

  const sections = useMemo(() => {
    const map = new Map<string, { name: string; color: string; count: number; taken: number }>();
    for (const s of laidOut) {
      if (s.decorative || !s.section) continue;
      // «Gradería 2do nivel · 204» cuenta en su familia: la leyenda no repite 40 secciones.
      const cut = s.section.lastIndexOf(' · ');
      const family = cut > 0 ? s.section.slice(0, cut) : s.section;
      const cur = map.get(family) ?? {
        name: family,
        color: s.color || sectionColor(s.section),
        count: 0,
        taken: 0,
      };
      cur.count += 1;
      if (s.status === 'sold' || s.status === 'held') cur.taken += 1;
      map.set(family, cur);
    }
    for (const z of gaZones ?? []) {
      map.set(z.name, {
        name: z.name,
        color: z.color ?? BT.gold,
        count: z.capacity,
        taken: z.sold,
      });
    }
    const list = Array.from(map.values());
    if (heatMode === 'occupancy')
      list.sort((a, b) => b.taken / Math.max(1, b.count) - a.taken / Math.max(1, a.count));
    return list;
  }, [laidOut, gaZones, heatMode]);

  const wrapStyle = { ['--venue-h' as string]: `${height}px` } as CSSProperties;

  // Vista desde el asiento: si el llamador no da coordenadas, se usa el último
  // asiento elegido ya colocado en la escena (mismas unidades que la cámara).
  // El asiento desde el que se mira: el que el comprador escogió para sentarse (o al que regresó); si ya no
  // existe en el plano, el último elegido.
  const viewSeat = useMemo(() => {
    const byView = viewSeatId ? laidOutAll.find((s) => s.id === viewSeatId) : undefined;
    if (byView) return byView;
    const lastId = selectedIds[selectedIds.length - 1];
    return lastId ? laidOutAll.find((s) => s.id === lastId) : undefined;
  }, [viewSeatId, selectedIds, laidOutAll]);
  const seatTarget = useMemo(() => {
    if (selectedSeat) return selectedSeat;
    if (mode !== 'seat' || !viewSeat) return undefined;
    return { x: viewSeat.px, y: viewSeat.py - 1.2 + eyeHeight, z: viewSeat.pz };
  }, [selectedSeat, mode, viewSeat, eyeHeight]);
  const trailSeats = useMemo(
    () =>
      seatTrail
        .map((id) => laidOutAll.find((s) => s.id === id))
        .filter((s): s is LaidOutSeat => Boolean(s)),
    [seatTrail, laidOutAll]
  );
  const pickedSeats = useMemo(
    () =>
      selectedIds
        .map((id) => laidOutAll.find((s) => s.id === id))
        .filter((s): s is LaidOutSeat => Boolean(s)),
    [selectedIds, laidOutAll]
  );
  // Se mira al centro del escenario, a la altura de quien está en él (no al piso ni al cielo).
  const seatLookAt = useMemo(
    () =>
      stagePose
        ? { x: stagePose.x, y: stagePose.y + Math.max(0.12, eyeHeight * 0.9), z: stagePose.z }
        : { x: 0, y: 0.8, z: stageZ },
    [stagePose, stageZ, eyeHeight]
  );
  // «Sentarte»: el último asiento elegido; sin asiento elegido no hay a dónde sentarse.
  const mySeat = useMemo(
    () =>
      viewSeat && (selectedIds.length > 0 || view === 'asiento')
        ? { x: viewSeat.px, y: viewSeat.py - 1.2 + eyeHeight, z: viewSeat.pz }
        : undefined,
    [viewSeat, selectedIds.length, view, eyeHeight]
  );
  const activeView: Venue3DView = view === 'asiento' && !mySeat ? 'libre' : view;
  const bounds = useMemo(
    () =>
      venueBounds(laidOutAll, stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }),
    [laidOutAll, stagePose, stageZ]
  );
  const cameraShot =
    mode === 'orbit'
      ? shotFor(
          activeView,
          stageZ,
          mySeat,
          seatLookAt,
          bounds,
          seatViewFov(mySeat, stagePose ?? { x: 0, z: stageZ, width: 6 })
        )
      : null;
  const firstPersonFov = seatViewFov(
    selectedSeat ?? mySeat,
    stagePose ?? { x: 0, z: stageZ, width: 6 }
  );

  return (
    <div
      className={`${styles.wrap} ${className ?? ''}`}
      style={wrapStyle}
      data-chrome={chrome ? undefined : 'off'}
    >
      <div className={styles.overlayTop}>
        <div className={styles.topLeft}>
          {mode === 'orbit' && (
            <div className={styles.levelBar} data-scroll-x role="toolbar" aria-label="Vista">
              {(
                [
                  ['libre', 'Libre'],
                  ['arriba', 'Arriba'],
                  ['lado', 'De lado'],
                  ['asiento', 'Sentarme'],
                ] as const
              )
                // «Sentarme» aparece hasta que hay un asiento elegido: apagado solo estorbaba.
                .filter(([id]) => id !== 'asiento' || Boolean(mySeat))
                .map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={activeView === id ? styles.levelActive : styles.levelBtn}
                    aria-pressed={activeView === id}
                    onClick={() => {
                      setAutoOrbit(false);
                      setView(activeView === id && id !== 'libre' ? 'libre' : id);
                    }}
                  >
                    {activeView === 'asiento' && id === 'asiento' ? 'Levantarme' : label}
                  </button>
                ))}
            </div>
          )}
          <span className={styles.meta}>
            {interactiveCount.toLocaleString('es-MX')} asientos
            {levelFilter !== 'ALL'
              ? ` · ${levels.find((l) => l.id === levelFilter)?.name ?? 'nivel'}`
              : ''}
            {' · '}
            {autoOrbit ? 'rotación auto' : 'órbita libre'}
          </span>
          {levels.length > 1 && (
            <div className={styles.levelBar} data-scroll-x role="toolbar" aria-label="Niveles">
              <button
                type="button"
                className={levelFilter === 'ALL' ? styles.levelActive : styles.levelBtn}
                onClick={() => setLevelFilter('ALL')}
              >
                Todos
              </button>
              {levels.map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  className={levelFilter === lv.id ? styles.levelActive : styles.levelBtn}
                  onClick={() => setLevelFilter(lv.id)}
                >
                  {lv.name}
                </button>
              ))}
            </div>
          )}
          {showHeatToolbar && (
            <div
              className={styles.levelBar}
              data-scroll-x
              role="toolbar"
              aria-label="Capas del recinto"
            >
              {occupancy.total > 0 && (
                <button
                  type="button"
                  className={heatMode === 'occupancy' ? styles.levelActive : styles.levelBtn}
                  aria-pressed={heatMode === 'occupancy'}
                  onClick={() => toggleHeat('occupancy')}
                >
                  Ocupación
                </button>
              )}
              {hasPricedSeats && (
                <button
                  type="button"
                  className={heatMode === 'price' ? styles.levelActive : styles.levelBtn}
                  aria-pressed={heatMode === 'price'}
                  onClick={() => toggleHeat('price')}
                >
                  Precio
                </button>
              )}
              {mapData && (
                <button
                  type="button"
                  className={heatMode === 'view' ? styles.levelActive : styles.levelBtn}
                  aria-pressed={heatMode === 'view'}
                  onClick={() => toggleHeat('view')}
                >
                  Vistas
                </button>
              )}
              {mapData && (
                <button
                  type="button"
                  className={showEgress ? styles.levelActive : styles.levelBtn}
                  aria-pressed={showEgress}
                  onClick={() => setShowEgress((v) => !v)}
                >
                  Salidas
                </button>
              )}
            </div>
          )}
          {heatMode === 'price' && priceRange && (
            <div className={styles.viewHeatBar} aria-hidden>
              <span>${priceRange.min.toLocaleString('es-MX', { maximumFractionDigits: 0 })}</span>
              <div className={styles.heatScale} style={heatScale(PRICE_HEAT_STOPS)} />
              <span>${priceRange.max.toLocaleString('es-MX', { maximumFractionDigits: 0 })}</span>
            </div>
          )}
          {heatMode === 'occupancy' && occupancy.total > 0 && (
            <>
              <div className={styles.viewHeatBar} aria-hidden>
                <span>Vacía</span>
                <div className={styles.heatScale} style={heatScale(OCC_HEAT_STOPS)} />
                <span>Llena</span>
              </div>
              <p className={styles.egressHint} role="status" aria-live="polite">
                {Math.round((occupancy.taken / occupancy.total) * 100)} % vendido ·{' '}
                {(occupancy.total - occupancy.taken).toLocaleString('es-MX')} lugares libres
              </p>
            </>
          )}
          {heatMode === 'view' && sightlineMeta && (
            <div className={styles.viewHeatBar} aria-hidden>
              <span>Mala</span>
              <div className={styles.heatScale} style={heatScale(VIEW_HEAT_STOPS)} />
              <span>Buena</span>
            </div>
          )}
          {heatMode === 'view' && sightlineMeta && (
            <p className={styles.egressHint} role="status" aria-live="polite">
              Calidad de vista · {sightlineMeta.heatBySeat.size} asientos
              {sightlineMeta.summary.premium ? ` · ${sightlineMeta.summary.premium} premium` : ''}
            </p>
          )}
          {showEgress && egressOverlay && (
            <p className={styles.egressHint} id="egress-3d-status" role="status" aria-live="polite">
              {egressOverlay.hasNetwork
                ? `Rutas · ${egressOverlay.paths.length} sección(es)${
                    egressOverlay.clearanceMinutes != null
                      ? ` · ~${egressOverlay.clearanceMinutes.toFixed(1)} min`
                      : ''
                  }`
                : 'Sin red de pasillos/salidas'}
            </p>
          )}
          {showEgress && (
            <ul
              className={styles.egressLegend}
              id="egress-3d-legend"
              aria-label="Leyenda de salidas"
            >
              <li>
                <i className={styles.swatchRoute} aria-hidden /> Ruta
              </li>
              <li>
                <i className={styles.swatchRouteActive} aria-hidden /> Activa
              </li>
              <li>
                <i className={styles.swatchBottleneck} aria-hidden /> Cuello
              </li>
            </ul>
          )}
        </div>
      </div>
      <div className={styles.canvas}>
        <Canvas
          shadows={quality !== 'low'}
          dpr={quality === 'high' ? [1, 2] : [1, 1.5]}
          gl={{
            antialias: false,
            alpha: false,
            powerPreference: 'high-performance',
            toneMapping: THREE.NoToneMapping,
          }}
        >
          <Scene
            seats={laidOut}
            plates={plates}
            stageZ={stageZ}
            stagePose={stagePose}
            aisles={aisles}
            obstacles={obstacles}
            stairs={stairs}
            exits={exits}
            furniture={furniture}
            focusPoints={focusPoints}
            egressOverlay={egressOverlay}
            highlightEgressSection={hover?.section ?? null}
            selectedIds={selectedSet}
            heatBySeat={heatBySeat}
            onToggleSeat={onToggleSeat}
            onHoverSeat={setHover}
            mode={mode}
            selectedSeat={seatTarget}
            seatLookAt={selectedSeat ? undefined : seatLookAt}
            autoOrbit={autoOrbit && selectedIds.length === 0}
            onUserInteract={() => setAutoOrbit(false)}
            cameraShot={cameraShot}
            firstPersonFov={firstPersonFov}
            seatSize={seatSize}
            quality={quality}
            animate={animate}
            venueSeats={laidOutAll}
            gaZones={
              levelFilter === 'ALL'
                ? gaZones
                : gaZones?.filter((z) => !z.levelId || z.levelId === levelFilter)
            }
            toWorld={toWorld}
            occupancyMode={heatMode === 'occupancy'}
            stageKind={stage?.kind}
            onPickGaZone={onPickGaZone}
            turnToken={turnToken}
            phoneFraming={phoneFraming}
          />
        </Canvas>

        {selectedIds.length > 0 && (
          <span className={styles.selBadge}>{selectedIds.length} elegidos</span>
        )}

        {hover && !hover.decorative && (
          <div className={styles.tooltip}>
            <strong>{hover.label || 'Asiento'}</strong>
            <span>
              {hover.section || 'Zona'}
              {typeof hover.price === 'number' && hover.price > 0
                ? ` · $${hover.price.toLocaleString('es-MX', { maximumFractionDigits: 0 })} ${currency}`
                : ''}
              {heatMode === 'view' && sightlineMeta?.gradeBySeat.has(hover.id)
                ? ` · vista ${sightlineMeta.gradeBySeat.get(hover.id)}`
                : ''}
              {heatMode === 'occupancy' && hover.section && occupancy.bySection.get(hover.section)
                ? ` · ${Math.round(
                    (occupancy.bySection.get(hover.section)!.taken /
                      Math.max(1, occupancy.bySection.get(hover.section)!.total)) *
                      100
                  )} % vendido`
                : ''}
            </span>
            {onToggleSeat && <em>Clic para {selectedSet.has(hover.id) ? 'quitar' : 'elegir'}</em>}
          </div>
        )}
      </div>
      {/* Sentado en un asiento: mirar alrededor, voltear, regresar al asiento anterior o sentarse en otro de
          los elegidos. Antes la vista quedaba fija hacia el escenario y no había forma de volver. */}
      {(mode === 'seat' ? Boolean(seatTarget) && !selectedSeat : activeView === 'asiento') && (
        <div className={styles.seatNav} role="toolbar" aria-label="Vista desde el asiento">
          <span className={styles.seatNavHint}>
            {viewSeat?.label ? `Desde ${viewSeat.label}` : 'Desde tu asiento'} · arrastra para mirar
            alrededor
          </span>
          <div className={styles.seatNavRow} data-scroll-x>
            <button
              type="button"
              className={styles.levelBtn}
              onClick={() => setTurnToken((n) => n + 1)}
            >
              Mirar atrás
            </button>
            {trailSeats.length > 0 &&
              // Si el anterior ya está entre los elegidos (botones de abajo), no se repite.
              !(
                pickedSeats.length > 1 &&
                pickedSeats.some((s) => s.id === trailSeats[trailSeats.length - 1]!.id)
              ) && (
                <button type="button" className={styles.levelBtn} onClick={goBackSeat}>
                  ← {trailSeats[trailSeats.length - 1]!.label || 'Asiento anterior'}
                </button>
              )}
            {pickedSeats.length > 1 &&
              pickedSeats.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={s.id === viewSeat?.id ? styles.levelActive : styles.levelBtn}
                  aria-pressed={s.id === viewSeat?.id}
                  onClick={() => sitAt(s.id)}
                >
                  {s.label || 'Asiento'}
                </button>
              ))}
          </div>
        </div>
      )}

      <div className={styles.overlayBottom}>
        <ul className={styles.legend} aria-label="Leyenda de asientos">
          <li>
            <i
              className={styles.legAvail}
              style={
                heatMode === 'occupancy'
                  ? heatScale(OCC_HEAT_STOPS)
                  : heatMode === 'view'
                    ? heatScale(VIEW_HEAT_STOPS)
                    : heatMode === 'price'
                      ? heatScale(PRICE_HEAT_STOPS)
                      : zoneSwatch(sections.map((s) => s.color))
              }
            />
            {heatMode === 'occupancy'
              ? 'Zona · por ocupación'
              : heatMode === 'view'
                ? 'Libre · por vista'
                : heatMode === 'price'
                  ? 'Libre · por precio'
                  : 'Libre (color de su zona)'}
          </li>
          {onToggleSeat && (
            <li>
              <i className={styles.legSel} /> Elegido
            </li>
          )}
          {heatMode === 'off' && (
            <li>
              <i className={styles.legSold} style={{ background: TAKEN_GRAY }} /> Ocupado
            </li>
          )}
        </ul>
        {sections.length > 0 && (
          <ul className={styles.sections}>
            {sections.slice(0, 6).map((s) => (
              <li key={s.name}>
                <i style={{ background: s.color }} />
                {s.name}
                <em>
                  {heatMode === 'occupancy'
                    ? `${Math.round((s.taken / Math.max(1, s.count)) * 100)} %`
                    : s.count}
                </em>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
