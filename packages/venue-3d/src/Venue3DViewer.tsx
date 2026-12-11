/// <reference path="./react-three-fiber.d.ts" />
'use client';

import { useMemo, useState, useCallback, useRef, type CSSProperties } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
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
import { SeatViewCamera } from './SeatViewCamera';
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

export type Venue3DHeatMode = 'off' | 'price' | 'view';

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
  stage?: { x: number; y: number; width: number; rotation?: number; elevation?: number };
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
}

function resolveHeatDefault(heatDefault?: boolean | Venue3DHeatMode): Venue3DHeatMode {
  if (heatDefault === true || heatDefault === 'price') return 'price';
  if (heatDefault === 'view') return 'view';
  return 'off';
}

function VenueShell() {
  return (
    <group>
      {/* Deep opaque ground — prevents “underfloor” void if camera dips */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.08, 0]} receiveShadow>
        <circleGeometry args={[28, 80]} />
        <meshStandardMaterial color={BT.inkSunken} roughness={1} metalness={0} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]} receiveShadow>
        <circleGeometry args={[15, 72]} />
        <meshStandardMaterial color={BT.ink} roughness={0.95} metalness={0.04} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, -1.4]} receiveShadow>
        <circleGeometry args={[3.85, 56]} />
        <meshStandardMaterial color={BT.inkRaised} roughness={0.8} metalness={0.12} />
      </mesh>
      {/* GA ring lines */}
      {[2.2, 2.9, 3.55].map((r) => (
        <mesh key={r} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, -1.4]}>
          <ringGeometry args={[r - 0.02, r, 64]} />
          <meshBasicMaterial color={BT.line} transparent opacity={0.55} />
        </mesh>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[12.1, 13.4, 72]} />
        <meshStandardMaterial color={BT.inkSunken} roughness={0.92} />
      </mesh>
      {/* Upper bowl wall */}
      <mesh position={[0, 3.1, 12.2]}>
        <boxGeometry args={[26, 6.2, 0.55]} />
        <meshStandardMaterial color={BT.ink} roughness={1} />
      </mesh>
      {/* Side wings */}
      <mesh position={[-12.5, 2.4, 2]} rotation={[0, 0.35, 0]}>
        <boxGeometry args={[0.45, 5.2, 16]} />
        <meshStandardMaterial color={BT.ink} roughness={1} />
      </mesh>
      <mesh position={[12.5, 2.4, 2]} rotation={[0, -0.35, 0]}>
        <boxGeometry args={[0.45, 5.2, 16]} />
        <meshStandardMaterial color={BT.ink} roughness={1} />
      </mesh>
    </group>
  );
}

function StageBlock({
  z = -6.6,
  pose,
  showLabel = true,
}: {
  z?: number;
  /** Desde el asiento el rótulo quedaba gigante frente a la cara: ahí no se pinta. */
  showLabel?: boolean;
  pose?: {
    x: number;
    y: number;
    z: number;
    width: number;
    depth: number;
    rotation: number;
  };
}) {
  const width = pose?.width ?? 8.4;
  const depth = pose?.depth ?? 3.1;
  const px = pose?.x ?? 0;
  const py = pose?.y ?? 0;
  const pz = pose?.z ?? z;
  const rotY = pose?.rotation ?? 0;

  return (
    <group position={[px, py, pz]} rotation={[0, rotY, 0]}>
      <mesh position={[0, 0.28, 0.2]} castShadow>
        <boxGeometry args={[Math.max(width, 4), 0.55, Math.max(depth, 2)]} />
        <meshStandardMaterial color={BT.inkRaised} roughness={0.5} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.58, 0]}>
        <boxGeometry args={[Math.max(width * 0.9, 3.5), 0.08, Math.max(depth * 0.75, 1.6)]} />
        <meshStandardMaterial color={BT.inkOverlay} roughness={0.7} metalness={0.1} />
      </mesh>
      {/* Pantalla del fondo: encendida tenue, para que desde el asiento se lea como escenario. */}
      <mesh position={[0, 2.4, -Math.max(depth * 0.45, 1.2)]}>
        <boxGeometry args={[Math.max(width * 1.08, 6), 3.6, 0.2]} />
        <meshStandardMaterial
          color={BT.inkOverlay}
          emissive={BT.goldDeep}
          emissiveIntensity={0.08}
          roughness={0.55}
        />
      </mesh>
      {/* Speakers */}
      {[-width * 0.55, width * 0.55].map((x) => (
        <mesh key={x} position={[x, 1.4, -0.4]} castShadow>
          <boxGeometry args={[0.7, 2.2, 0.7]} />
          <meshStandardMaterial color={BT.ink} roughness={0.6} metalness={0.4} />
        </mesh>
      ))}
      <mesh position={[-2.2, 3.8, 0.4]} rotation={[0.35, 0, 0.15]}>
        <coneGeometry args={[1.1, 4.2, 24, 1, true]} />
        <meshBasicMaterial color={BT.text} transparent opacity={0.02} depthWrite={false} />
      </mesh>
      <mesh position={[2.2, 3.8, 0.4]} rotation={[0.35, 0, -0.15]}>
        <coneGeometry args={[1.1, 4.2, 24, 1, true]} />
        <meshBasicMaterial color={BT.text} transparent opacity={0.02} depthWrite={false} />
      </mesh>
      <spotLight
        position={[0, 8, -1]}
        angle={0.5}
        penumbra={0.6}
        intensity={42}
        color={BT.text}
        castShadow
      />
      <pointLight position={[0, 2.8, -4.5]} intensity={10} color={BT.gold} distance={16} />
      {showLabel && (
        <Billboard position={[0, 1.55, 0.7]} follow lockX={false} lockY={false} lockZ={false}>
          <Text
            fontSize={0.34}
            color={BT.textSecondary}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.018}
            outlineColor={BT.ink}
          >
            Escenario
          </Text>
        </Billboard>
      )}
    </group>
  );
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
function SectionPlates({ plates }: { plates: SectionPlate[] }) {
  return (
    <group>
      {plates.map((p) => (
        <mesh
          key={p.name}
          position={[p.center[0], 0.02, p.center[2]]}
          rotation={[-Math.PI / 2, 0, p.rotY]}
          receiveShadow
        >
          <planeGeometry args={[Math.max(p.width * 0.92, 1), Math.max(p.depth * 0.92, 1)]} />
          <meshBasicMaterial color={p.color} transparent opacity={0.07} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

const MIN_CAM_Y = 3.4;

function ConstrainedOrbit({
  stageZ,
  autoOrbit,
  onUserInteract,
}: {
  stageZ: number;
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
      minDistance={8}
      maxDistance={22}
      target={[0, 1.6, stageZ * 0.28]}
      enableDamping
      dampingFactor={0.07}
      autoRotate={autoOrbit}
      autoRotateSpeed={0.55}
      onStart={onUserInteract}
    />
  );
}

function ChairSeat({
  seat,
  selected,
  hovered,
  heatColor,
  onHover,
  onClick,
}: {
  seat: LaidOutSeat;
  selected: boolean;
  hovered: boolean;
  heatColor?: string | null;
  onHover: (id: string | null) => void;
  onClick: (id: string) => void;
}) {
  if (seat.decorative) {
    return (
      <group
        position={[seat.px, seat.py, seat.pz]}
        rotation={[seat.rotX ?? 0, seat.rotY, seat.rotZ ?? 0]}
        raycast={() => null}
      >
        <mesh position={[0, 0.05, 0]} raycast={() => null}>
          <boxGeometry args={[0.2, 0.08, 0.22]} />
          <meshStandardMaterial color={seat.color || BT.seatFree} roughness={0.95} />
        </mesh>
        {/* Backrest at local +Z — same facing as interactive chairs */}
        <mesh position={[0, 0.14, 0.08]} raycast={() => null}>
          <boxGeometry args={[0.2, 0.16, 0.05]} />
          <meshStandardMaterial color={seat.color || BT.inkRaised} roughness={0.95} />
        </mesh>
      </group>
    );
  }

  const blockedView = seat.visibility?.blocked || seat.status === 'blocked';
  const restricted = seat.visibility?.restrictedView;
  const disabled =
    seat.status === 'sold' || seat.status === 'blocked' || seat.status === 'held' || blockedView;
  const zoneBase = seat.visibility?.premiumView ? BT.bonePressed : seat.color || BT.seatAccess;
  const base = heatColor || (restricted ? BT.textTertiary : zoneBase);
  // Cada estado se distingue por luminosidad y opacidad, no solo por matiz (la zona ya usa el matiz):
  // libre = tono de la zona; apartada = gris cálido translúcido; vendida = sólido oscuro; bloqueada = casi
  // invisible; elegida = dorado con brillo (el acento de selección de Black Ticket).
  const look: { color: string; opacity: number } = blockedView
    ? { color: BT.inkOverlay, opacity: 0.32 }
    : seat.status === 'sold'
      ? { color: BT.seatSold, opacity: 1 }
      : seat.status === 'held'
        ? { color: BT.seatSoldLine, opacity: 0.5 }
        : { color: base, opacity: 1 };
  // Si una butaca elegida deja de estar libre (la apartó o vendió otra persona), manda su estado real.
  const showSelected = selected && !disabled;
  const color = showSelected ? BT.gold : hovered && !disabled ? BT.bonePressed : look.color;
  const translucent = look.opacity < 1;
  const lift = selected ? 0.08 : hovered ? 0.045 : 0;

  return (
    <group
      position={[seat.px, seat.py + lift, seat.pz]}
      rotation={[seat.rotX ?? 0, seat.rotY, seat.rotZ ?? 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        if (!disabled) {
          onHover(seat.id);
          document.body.style.cursor = 'pointer';
        }
      }}
      onPointerOut={() => {
        onHover(null);
        document.body.style.cursor = 'auto';
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onClick(seat.id);
      }}
    >
      <mesh castShadow position={[0, 0.055, 0.015]}>
        <boxGeometry args={[0.26, 0.08, 0.24]} />
        <meshStandardMaterial
          color={color}
          emissive={showSelected ? BT.gold : '#000000'}
          emissiveIntensity={showSelected ? 0.5 : 0}
          roughness={0.55}
          metalness={0.08}
          opacity={translucent ? look.opacity : 1}
          transparent={translucent}
          depthWrite={!translucent}
        />
      </mesh>
      {/* Backrest behind the sitter (local +Z); layout aims local +Z toward stage */}
      <mesh castShadow position={[0, 0.16, 0.09]}>
        <boxGeometry args={[0.26, 0.18, 0.05]} />
        <meshStandardMaterial
          color={color}
          emissive={showSelected ? BT.gold : '#000000'}
          emissiveIntensity={showSelected ? 0.5 : 0}
          roughness={0.6}
          metalness={0.06}
          opacity={translucent ? look.opacity : 1}
          transparent={translucent}
          depthWrite={!translucent}
        />
      </mesh>
    </group>
  );
}

function SeatingBowl({
  seats,
  selectedIds,
  heatBySeat,
  onToggleSeat,
  onHoverSeat,
}: {
  seats: LaidOutSeat[];
  selectedIds: Set<string>;
  heatBySeat?: Map<string, string> | null;
  onToggleSeat?: (id: string) => void;
  onHoverSeat: (seat: LaidOutSeat | null) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const handleHover = useCallback(
    (id: string | null) => {
      setHovered(id);
      onHoverSeat(id ? (seats.find((s) => s.id === id) ?? null) : null);
    },
    [onHoverSeat, seats]
  );

  const deco = seats.filter((s) => s.decorative);
  const real = seats.filter((s) => !s.decorative);

  return (
    <group>
      {deco.map((seat) => (
        <ChairSeat
          key={seat.id}
          seat={seat}
          selected={false}
          hovered={false}
          onHover={() => {}}
          onClick={() => {}}
        />
      ))}
      {real.map((seat) => (
        <ChairSeat
          key={seat.id}
          seat={seat}
          selected={selectedIds.has(seat.id)}
          hovered={hovered === seat.id}
          heatColor={heatBySeat?.get(seat.id)}
          onHover={handleHover}
          onClick={(id) => onToggleSeat?.(id)}
        />
      ))}
    </group>
  );
}

/** Vistas de cámara que el comprador puede pedir. «libre» = órbita con el dedo o el mouse. */
export type Venue3DView = 'libre' | 'arriba' | 'lado' | 'asiento';

type Point3 = { x: number; y: number; z: number };
type CameraShot = { key: string; eye: Point3; lookAt: Point3; fov: number };

/** `eye` va 1.2 abajo porque SeatViewCamera sube el ojo esa altura sobre la base del asiento. */
function shotFor(view: Venue3DView, stageZ: number, seat?: Point3): CameraShot | null {
  const focusZ = stageZ * 0.28;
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
      lookAt: { x: 0, y: 1.5, z: stageZ },
      fov: 55,
    };
  }
  return null;
}

function Scene({
  seats,
  plates,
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
}: {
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
}) {
  return (
    <>
      <color attach="background" args={[BT.ink]} />
      <fog attach="fog" args={[BT.ink, 16, 38]} />
      <ambientLight intensity={0.28} />
      <directionalLight
        position={[7, 16, 5]}
        intensity={1.5}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-6, 8, -4]} intensity={0.35} color={BT.textSecondary} />
      <hemisphereLight intensity={0.4} color={BT.text} groundColor={BT.ink} />

      <VenueShell />
      <StageBlock
        z={stageZ}
        pose={stagePose}
        showLabel={mode !== 'seat' && !cameraShot?.key.startsWith('asiento')}
      />
      <GeometryOverlays
        aisles={aisles}
        obstacles={obstacles}
        stairs={stairs}
        exits={exits}
        furniture={furniture}
        focusPoints={focusPoints}
      />
      <EgressPathOverlays overlay={egressOverlay} highlightSection={highlightEgressSection} />
      <SectionPlates plates={plates} />
      <SeatingBowl
        seats={seats}
        selectedIds={selectedIds}
        heatBySeat={heatBySeat}
        onToggleSeat={onToggleSeat}
        onHoverSeat={onHoverSeat}
      />
      <ContactShadows position={[0, 0, 0]} opacity={0.55} scale={30} blur={2.6} far={14} />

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
        <SeatViewCamera target={selectedSeat} lookAt={seatLookAt} />
      ) : cameraShot ? (
        <SeatViewCamera
          key={cameraShot.key}
          target={cameraShot.eye}
          lookAt={cameraShot.lookAt}
          fov={cameraShot.fov}
          durationMs={900}
        />
      ) : (
        <>
          <PerspectiveCamera makeDefault position={[0, 11, 13.5]} fov={40} />
          <ConstrainedOrbit stageZ={stageZ} autoOrbit={autoOrbit} onUserInteract={onUserInteract} />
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
}: Venue3DViewerProps) {
  const [hover, setHover] = useState<LaidOutSeat | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [view, setView] = useState<Venue3DView>('libre');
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

  const heatBySeat =
    heatMode === 'view' ? sightlineMeta?.heatBySeat : heatMode === 'price' ? priceHeatBySeat : null;

  const hasPricedSeats = Boolean(priceRange && priceRange.max > 0);
  const showHeatToolbar = hasPricedSeats || Boolean(mapData);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const interactiveCount = laidOut.filter((s) => !s.decorative).length;

  const sections = useMemo(() => {
    const map = new Map<string, { name: string; color: string; count: number }>();
    for (const s of laidOut) {
      if (s.decorative || !s.section) continue;
      const cur = map.get(s.section) ?? {
        name: s.section,
        color: s.color || sectionColor(s.section),
        count: 0,
      };
      cur.count += 1;
      map.set(s.section, cur);
    }
    return Array.from(map.values());
  }, [laidOut]);

  const wrapStyle = { ['--venue-h' as string]: `${height}px` } as CSSProperties;

  // Vista desde el asiento: si el llamador no da coordenadas, se usa el último
  // asiento elegido ya colocado en la escena (mismas unidades que la cámara).
  const seatTarget = useMemo(() => {
    if (selectedSeat) return selectedSeat;
    if (mode !== 'seat' || selectedIds.length === 0) return undefined;
    const lastId = selectedIds[selectedIds.length - 1];
    const seat = laidOutAll.find((s) => s.id === lastId);
    return seat ? { x: seat.px, y: seat.py, z: seat.pz } : undefined;
  }, [selectedSeat, mode, selectedIds, laidOutAll]);
  const seatLookAt = useMemo(() => ({ x: 0, y: 0.8, z: stageZ }), [stageZ]);
  // «Sentarte»: el último asiento elegido; sin asiento elegido no hay a dónde sentarse.
  const mySeat = useMemo(() => {
    if (selectedIds.length === 0) return undefined;
    const lastId = selectedIds[selectedIds.length - 1];
    const seat = laidOutAll.find((s) => s.id === lastId);
    return seat ? { x: seat.px, y: seat.py, z: seat.pz } : undefined;
  }, [selectedIds, laidOutAll]);
  const activeView: Venue3DView = view === 'asiento' && !mySeat ? 'libre' : view;
  const cameraShot = mode === 'orbit' ? shotFor(activeView, stageZ, mySeat) : null;

  return (
    <div
      className={`${styles.wrap} ${className ?? ''}`}
      style={wrapStyle}
      data-chrome={chrome ? undefined : 'off'}
    >
      <div className={styles.canvas}>
        <Canvas shadows dpr={[1, 1.75]} gl={{ antialias: true, alpha: false }}>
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
          />
        </Canvas>

        <div className={styles.overlayTop}>
          <div className={styles.topLeft}>
            {mode === 'orbit' && (
              <div className={styles.levelBar} role="toolbar" aria-label="Vista">
                {(
                  [
                    ['libre', 'Libre'],
                    ['arriba', 'Arriba'],
                    ['lado', 'De lado'],
                    ['asiento', mySeat ? 'Sentarme' : 'Elige un asiento'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={activeView === id ? styles.levelActive : styles.levelBtn}
                    aria-pressed={activeView === id}
                    disabled={id === 'asiento' && !mySeat}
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
              {interactiveCount} asientos
              {levelFilter !== 'ALL'
                ? ` · ${levels.find((l) => l.id === levelFilter)?.name ?? 'nivel'}`
                : ''}
              {' · '}
              {autoOrbit ? 'rotación auto' : 'órbita libre'}
            </span>
            {levels.length > 0 && (
              <div className={styles.levelBar} role="toolbar" aria-label="Niveles">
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
              <div className={styles.levelBar} role="toolbar" aria-label="Capas del recinto">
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
              <p
                className={styles.egressHint}
                id="egress-3d-status"
                role="status"
                aria-live="polite"
              >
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
          {selectedIds.length > 0 && (
            <span className={styles.selBadge}>{selectedIds.length} elegidos</span>
          )}
        </div>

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
            </span>
            {onToggleSeat && <em>Clic para {selectedSet.has(hover.id) ? 'quitar' : 'elegir'}</em>}
          </div>
        )}

        <div className={styles.overlayBottom}>
          <ul className={styles.legend} aria-label="Leyenda de asientos">
            <li>
              <i
                className={styles.legAvail}
                style={
                  heatMode === 'view'
                    ? heatScale(VIEW_HEAT_STOPS)
                    : heatMode === 'price'
                      ? heatScale(PRICE_HEAT_STOPS)
                      : zoneSwatch(sections.map((s) => s.color))
                }
              />
              {heatMode === 'view'
                ? 'Libre · por vista'
                : heatMode === 'price'
                  ? 'Libre · por precio'
                  : 'Libre'}
            </li>
            {onToggleSeat && (
              <li>
                <i className={styles.legSel} /> Elegido
              </li>
            )}
            <li>
              <i className={styles.legHeld} /> Apartado
            </li>
            <li>
              <i className={styles.legSold} /> No disponible
            </li>
          </ul>
          {sections.length > 0 && (
            <ul className={styles.sections}>
              {sections.slice(0, 6).map((s) => (
                <li key={s.name}>
                  <i style={{ background: s.color }} />
                  {s.name}
                  <em>{s.count}</em>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
