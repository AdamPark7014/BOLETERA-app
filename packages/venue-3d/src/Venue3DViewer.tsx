/// <reference path="./react-three-fiber.d.ts" />
'use client';

import {
  useEffect,
  useMemo,
  useState,
  useRef,
  type CSSProperties,
  type MutableRefObject,
} from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import {
  OrbitControls,
  PerspectiveCamera,
  ContactShadows,
  Environment,
  Lightformer,
  Billboard,
  Line,
} from '@react-three/drei';
import * as THREE from 'three';
import { ShotCamera } from './ShotCamera';
import {
  VenueArchitecture,
  techoRealista,
  venueBounds,
  type VenueBounds,
} from './VenueArchitecture';
import { ConcertStage } from './ConcertStage';
import { EscenarioSala, pantallaMundo, type PantallaEscenario } from './EscenarioSala';
import { elencoDeCategoria, BUTACAS_ARENA, tipoDeRecinto } from './elencoCategoria';
import { SportsCourt } from './SportsCourt';
import { PistaTierra } from './PistaTierra';
import { Exterior, Ruedo } from './Exterior';
import { LugaresZona, lugaresEnMundo } from './LugaresZona';
import { SceneEffects } from './SceneEffects';
import { ApagarFuera, Demanda } from './Demanda';
import { DensidadAdaptativa } from './DensidadAdaptativa';
import { Publico } from './Publico';
import { CorreccionVertical } from './CorreccionVertical';
import { huecoDeCancha, ocupacionDeCancha } from './huecoCancha';
import { HacesPista } from './HacesPista';
import { TrazaCamara } from './TrazaCamara';
import { Gradas } from './Gradas';
import { Butacas } from './Butacas';
import { Resplandor, EntornoRecinto, FondoDegradado } from './Ambiente';
import { EtiquetasHtml } from './EtiquetasHtml';
import { detectQuality, prefersReducedMotion, type RenderQuality } from './quality';
import { TAKEN_GRAY, InstancedSeats } from './InstancedSeats';
import {
  DEFAULT_FLIGHT_MS,
  EYE_COMPENSATION,
  SCENE_THEME_NIGHT,
  SEAT_FLIGHT_MS,
  liftPose,
  mixHex,
  nearestOnScreen,
  seatFrame,
  zoneFrame,
  type CameraPose,
  type Venue3DCameraCommand,
  type Venue3DHide,
  type Venue3DSceneTheme,
} from './sceneControl';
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
import { anclasDePistas } from './anclasPista';
import { anchoHastaMuro, escenarioRodeado, type AspectoRecinto } from './aspectoSala';
import { BOCA_FONDO } from './BocaEscena';
import { Arqueria, Lona } from './Cubiertas';
import {
  alturasDeNiveles,
  calculateSightlines,
  lugaresDeZonas,
  priceHeatColor,
  projectEgressOverlaysTo3D,
  resolveGeometry,
  sightlineHeatColor,
  type EgressOverlayScene3D,
  type ZonaColocada,
} from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';
import { BT, toneHeatColor, toneZoneColor } from './btTokens';
import styles from './Venue3DViewer.module.css';
import { zonasVivas } from './capasRealistas';
import { textoAccion, textoPrecio } from './precio';
import { Rotulo } from './Rotulo';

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

/** Libre en la capa «Ocupación» del dibujo realista: el champaña del plano 2D (la web y las apps). */
const LIBRE_CHAMPANA = '#f3e2bf';
/** Ocupado y bloqueado en las capas del dibujo realista: apagados, como en el plano 2D. */
const CAPA_OCUPADO = '#3a3a41';
const CAPA_BLOQUEADO = '#1f1f24';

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
    /** Con `field`: `dirt` = pista de tierra (motocross, camionetas) en vez de la cancha de duela. */
    surface?: string;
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
  /**
   * Orden de cámara (v1.2 del puente móvil): vuela suave al recinto, a una zona, a un asiento o a la vista desde el asiento. Cada
   * orden lleva su `token`; sin ella la cámara es la de siempre.
   */
  cameraCommand?: Venue3DCameraCommand | null;
  /** `false`: el recinto abre quieto y de frente al escenario. Por omisión gira despacio hasta que la persona lo toca. */
  giroInicial?: boolean;
  /** La cámara ya llegó a donde la mandó `cameraCommand` (también cuando salta por movimiento reducido). */
  onCameraArrive?: (info: {
    token: number;
    kind: Venue3DCameraCommand['kind'];
    eye: [number, number, number];
    lookAt: [number, number, number];
    fov: number;
  }) => void;
  /**
   * Zona enfocada: las butacas (y pistas) que NO están en estos conjuntos se funden `amount` (0–1, por omisión 0.78) hacia el color
   * de «apagado» del tema. Sin ella, nada se apaga.
   */
  focus?: { seatIds: ReadonlySet<string>; gaZoneIds?: ReadonlySet<string>; amount?: number } | null;
  /** Lo que cruza la vista y se quita de la cancha (poste y marcador del centro, aro cercano). Sin él, se dibuja todo. */
  hide?: Venue3DHide;
  /** Fondo, luz, materiales y efectos (ver `resolveSceneTheme`). Sin él, la escena de siempre (`SCENE_THEME_NIGHT`). */
  sceneTheme?: Venue3DSceneTheme;
  /** `true` salta en vez de volar y apaga las animaciones; `false` las deja aunque el sistema pida menos; sin él, lo que diga el sistema. */
  reducedMotion?: boolean;
  /**
   * Con él, tocar una butaca NO la elige: avisa su id (el llamador saca de ahí la zona). El toque busca la butaca más cercana al dedo
   * en la pantalla (hasta ~36 px), así en un teléfono no hay que acertarle a una butaca de 3 px.
   */
  onPickZoneSeat?: (seatId: string) => void;
  /**
   * Dibujo realista (gradería continua, butacas con forma, público creíble, luz y cámara nuevas). Apagado por omisión: sin él, el
   * visor se ve exactamente como siempre.
   */
  realista?: boolean;
  /** Qué se ve en la pantalla grande del escenario (arte del evento o su título), solo con el dibujo realista. */
  pantalla?: PantallaEscenario;
  /**
   * Solo con el dibujo realista: categoría del evento (`MUSIC`, `FESTIVAL`, `COMEDY`, `STANDUP`, `SPORTS`…). Decide quién sale en el escenario:
   * música, el elenco musical; comedia, un micrófono con banco; cualquier otra o sin dato, el escenario vacío con su luz (un piano en un
   * partido sería información falsa).
   */
  categoria?: string;
  /**
   * Solo con el dibujo realista: fracción (0–1) de las butacas LIBRES que se dibujan con público de ambiente CUANDO toca sala llena
   * (ver `publicoModo` y la vista desde un asiento). Es decoración: esas butacas siguen libres. 0.94 por omisión; 0 la apaga.
   */
  publicoAmbiente?: number;
  /**
   * Solo con el dibujo realista: a quién se dibuja en la vista general.
   * - `'vendidos'` (por omisión, lo seguro al comprar): solo hay personas en las butacas realmente vendidas; las libres van vacías.
   * - `'lleno'`: portada o ambiente, sala llena.
   * La vista desde un asiento siempre va con la sala llena y el rótulo «Vista de ejemplo».
   */
  publicoModo?: 'lleno' | 'vendidos';
  /** `false` para que el visor no pinte el rótulo «Vista de ejemplo» (lo pinta la pantalla con `onVistaEjemplo`). */
  rotuloEjemplo?: boolean;
  /** Avisa cuando en pantalla hay (o deja de haber) público de ejemplo en la vista desde un asiento. */
  onVistaEjemplo?: (activo: boolean) => void;
  /**
   * `false` oculta los letreros de nombre de zona y el del escenario (para una toma limpia de portada). Por omisión `true`: se ven como siempre.
   */
  etiquetasZona?: boolean;
  /**
   * Nivel ligero, para GPU débil o por software (emulador, teléfonos viejos): densidad de píxeles 1, sin antialias, sombras,
   * efectos ni entorno, escena quieta sin animaciones, dibujo bajo demanda (solo cuando algo cambia) y apagado al salir de
   * pantalla. Manda sobre `realista`. Lo elige la app móvil sola al detectar la GPU.
   */
  ligero?: boolean;
  /**
   * El navegador le quitó la GPU al visor (Safari de iPhone lo hace cuando se queda sin memoria y deja el lienzo en
   * negro). Quien lo use vuelve al plano y avisa.
   */
  onSinMemoria?: () => void;
  /** Letreros de la ficha de compra: uno por color, los lugares elegidos marcados y sin el globo de selección. */
  etiquetasSobreButacas?: boolean;
  /**
   * Solo con el dibujo realista: en la vista general cada butaca libre lleva el color de su zona (el mismo de la lista de precios).
   * Desde un asiento la sala conserva su tapiz. Sin ella, el tapiz de siempre.
   */
  zonasDeColor?: boolean;
  /** Recinto a cielo abierto (estadio, explanada, plaza): sin muros ni techo, con el cielo del atardecer. */
  aireLibre?: boolean;
  /** Colores y cubierta del recinto real (`venue.look` del plano). Sin él, la sala oscura de siempre. */
  aspecto?: AspectoRecinto;
  /** Avisa una vez, cuando la escena ya pintó sus primeros cuadros: quien lo use puede tapar la espera y quitarla. */
  onListo?: () => void;
}

/** Va después de la escena, dentro del lienzo: si algo de la escena suspende, también espera. */
function AvisaListo({ onListo }: { onListo: () => void }) {
  const invalidate = useThree((s) => s.invalidate);
  const cuadros = useRef(0);
  useEffect(() => invalidate(), [invalidate]);
  useFrame(() => {
    if (cuadros.current > 2) return;
    cuadros.current += 1;
    if (cuadros.current > 2) onListo();
    else invalidate();
  });
  return null;
}

/** Fracción de las butacas libres que lleva público de ejemplo cuando toca sala llena. */
const DENSIDAD_SALA_LLENA = 0.94;

/** Rótulo «Vista de ejemplo»: arriba al centro, debajo de donde las apps ponen sus botones; no recibe toques. */
const ROTULO_EJEMPLO: React.CSSProperties = {
  position: 'absolute',
  top: 'calc(env(safe-area-inset-top, 0px) + 64px)',
  left: '50%',
  transform: 'translateX(-50%)',
  zIndex: 5,
  padding: '7px 14px',
  borderRadius: 999,
  background: 'rgba(8, 10, 18, 0.72)',
  border: '1px solid rgba(255, 255, 255, 0.2)',
  color: '#fff',
  font: '600 13px/1.2 system-ui, -apple-system, Roboto, sans-serif',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
};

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
              <Rotulo
                fontSize={0.28}
                color={BT.text}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.02}
                outlineColor={BT.ink}
              >
                {exit.label ?? 'Salida'}
              </Rotulo>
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
                <Rotulo
                  fontSize={0.22}
                  color={BT.textSecondary}
                  anchorX="center"
                  anchorY="middle"
                  outlineWidth={0.015}
                  outlineColor={BT.ink}
                >
                  LED
                </Rotulo>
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
                <Rotulo
                  fontSize={0.2}
                  color={BT.textSecondary}
                  anchorX="center"
                  anchorY="middle"
                  outlineWidth={0.012}
                  outlineColor={BT.ink}
                >
                  Altavoz
                </Rotulo>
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
              <Rotulo
                fontSize={0.22}
                color={BT.textSecondary}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.015}
                outlineColor={BT.ink}
              >
                {item.label ?? 'Puerta'}
              </Rotulo>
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
              <Rotulo
                fontSize={0.24}
                color={BT.text}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.018}
                outlineColor={BT.ink}
              >
                {fp.label ?? 'Foco'}
              </Rotulo>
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
/** Alfiler dorado con palomita, dibujado plano: sin luz propia, para que el brillo de la escena no lo vuelva un foco. */
/** Con varias butacas juntas el alfiler dice cuántas; con una, la palomita. */
function texturaAlfiler(cuantas: number): THREE.CanvasTexture {
  const lienzo = document.createElement('canvas');
  lienzo.width = 192;
  lienzo.height = 240;
  const g = lienzo.getContext('2d');
  if (g) {
    const oro = g.createLinearGradient(0, 16, 0, 176);
    oro.addColorStop(0, '#f0d596');
    oro.addColorStop(1, '#c79a45');
    g.beginPath();
    g.arc(96, 92, 74, Math.PI * 0.78, Math.PI * 0.22);
    g.lineTo(96, 226);
    g.closePath();
    g.fillStyle = oro;
    g.fill();
    g.lineJoin = 'round';
    g.lineWidth = 10;
    g.strokeStyle = '#14100a';
    g.stroke();
    if (cuantas > 1) {
      g.fillStyle = '#14100a';
      g.font = `800 ${cuantas > 9 ? 78 : 96}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(cuantas), 96, 97);
    } else {
      g.beginPath();
      g.moveTo(62, 94);
      g.lineTo(86, 118);
      g.lineTo(130, 70);
      g.lineCap = 'round';
      g.lineWidth = 17;
      g.stroke();
    }
  }
  const textura = new THREE.CanvasTexture(lienzo);
  textura.colorSpace = THREE.SRGBColorSpace;
  return textura;
}

/** Alto del alfiler en pixeles de pantalla: siempre el mismo, de lejos y de cerca. */
const ALFILER_PX = 56;

/** Un alfiler por grupo de lugares juntos, siempre al mismo tamaño en pantalla y por encima de todo. */
function AlfileresDeLugar({ seats, k }: { seats: LaidOutSeat[]; k: number }) {
  const grupos = useMemo(() => {
    const lista: { x: number; y: number; z: number; n: number }[] = [];
    for (const s of seats) {
      const g = lista.find((c) => Math.hypot(c.x - s.px, c.z - s.pz) < 3 * k);
      if (!g) {
        lista.push({ x: s.px, y: s.py, z: s.pz, n: 1 });
        continue;
      }
      g.x = (g.x * g.n + s.px) / (g.n + 1);
      g.z = (g.z * g.n + s.pz) / (g.n + 1);
      g.y = Math.max(g.y, s.py);
      g.n += 1;
    }
    return lista;
  }, [seats, k]);
  const cuantas = grupos.map((g) => g.n).join(',');
  const materiales = useMemo(
    () =>
      cuantas.split(',').map(
        (n) =>
          new THREE.SpriteMaterial({
            map: texturaAlfiler(Number(n)),
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            fog: false,
          })
      ),
    [cuantas]
  );
  useEffect(
    () => () => {
      for (const m of materiales) {
        m.map?.dispose();
        m.dispose();
      }
    },
    [materiales]
  );
  const grupo = useRef<THREE.Group>(null);
  useFrame(({ camera, size }) => {
    if (!grupo.current) return;
    const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 40;
    const porPixel = (2 * Math.tan((fov * Math.PI) / 360)) / size.height;
    for (const c of grupo.current.children) {
      const alto = camera.position.distanceTo(c.position) * porPixel * ALFILER_PX;
      c.scale.set(alto * 0.8, alto, 1);
    }
  });
  return (
    <group ref={grupo}>
      {grupos.map((g, i) => (
        <sprite
          key={i}
          material={materiales[i]}
          center={[0.5, 0]}
          position={[g.x, g.y + 0.4 * k, g.z]}
          renderOrder={30}
        />
      ))}
    </group>
  );
}

/** Marca dorada que flota sobre cada lugar elegido: se encuentra de un vistazo en miles. */
function SelectedMarkers({
  seats,
  selectedIds,
  seatSize,
  aLaVista = false,
}: {
  seats: LaidOutSeat[];
  selectedIds: Set<string>;
  seatSize?: number;
  /** Un alfiler por grupo, siempre del mismo tamaño en pantalla, en vez de una marca por butaca. */
  aLaVista?: boolean;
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
  if (aLaVista) return picked.length ? <AlfileresDeLugar seats={picked} k={k} /> : null;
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
function luminancia(hex: string): number {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}
/** Base que `projectTo3D` le suma a toda la altura de las butacas. */
const PROJECTION_FLOOR = 0.16;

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
  phone = false,
  realista = false,
  sala?: { w: number; d: number; y: number; h: number; metro: number; alto?: number },
  /** Lo más alto del escenario (armadura de luces), para que no quede cortado en recintos chicos. */
  cima?: { x: number; y: number; z: number },
  /** Arena: la cámara se acerca hasta llenar el ancho y mira más de frente; en un concierto apunta hacia el escenario. */
  arena?: { concierto: boolean; escenario: { x: number; z: number; ancho: number } }
) {
  const audienceZ = seats.length ? seats.reduce((sum, seat) => sum + seat.pz, 0) / seats.length : 0;
  const side = stageZ - audienceZ > b.rz * 0.25 ? -1 : 1;
  // Sala con el escenario en un extremo (auditorio, teatro): dentro de la sala, sobre el público, mirando al escenario.
  if (realista && sala && Math.abs(stageZ - audienceZ) > b.rz * 0.25)
    return salaFrame(
      b,
      aspect,
      stageZ,
      -side,
      sala,
      seats.map((s) => Math.abs(s.pz - stageZ))
    );
  if (phone && aspect < 0.9)
    return {
      ...phoneOverviewFrame(b, aspect, side, realista, cima, arena),
      fov: 40,
      adentro: false,
    };
  // En un cuadro angosto (teléfono) se aleja lo justo para que no se corten las alas del recinto.
  const narrow = Math.min(2.2, Math.max(1, 1.5 / Math.max(0.4, aspect)));
  const reach = Math.max(b.rx * 1.02, b.rz * 1.15, 4) * narrow;
  const target: [number, number, number] = [b.cx, b.top * 0.25, b.cz];
  const eye: [number, number, number] = [
    b.cx,
    target[1] + Math.max(MIN_CAM_Y, reach * 1.05),
    b.cz + side * reach * 1.25,
  ];
  return {
    target,
    eye,
    distance: Math.hypot(eye[1] - target[1], eye[2] - target[2]),
    fov: 40,
    adentro: false,
  };
}

/**
 * Plano sin butaca numerada: la vista aérea más cercana en la que cabe el recinto completo, con sus gradas y la armadura del escenario. En un
 * teléfono parado, un recinto ancho con gradas por los dos lados se mira a lo largo, para que llene la pantalla en vez de cortarse.
 */
function encuadreCompleto(
  puntos: ReadonlyArray<{ px: number; py: number; pz: number }>,
  stageZ: number,
  aspect: number,
  phone: boolean,
  cima?: { x: number; y: number; z: number }
) {
  const ps: [number, number, number][] = [];
  for (const p of puntos) ps.push([p.px, p.py, p.pz], [p.px, 0, p.pz]);
  if (cima) ps.push([cima.x, cima.y, cima.z]);
  const caja = (i: number) => {
    let a = Infinity;
    let b = -Infinity;
    for (const p of ps) {
      a = Math.min(a, p[i]!);
      b = Math.max(b, p[i]!);
    }
    return [a, b] as const;
  };
  const [x0, x1] = caja(0);
  const [z0, z1] = caja(2);
  const alFondo = Math.abs(stageZ - (z0 + z1) / 2) > (z1 - z0) * 0.3;
  const lado = alFondo && stageZ > (z0 + z1) / 2 ? -1 : 1;
  const tanV = Math.tan((20 * Math.PI) / 180) * 0.92;
  const tanH = Math.tan((20 * Math.PI) / 180) * Math.max(0.3, aspect) * 0.88;
  const el = ((phone && aspect < 0.9 ? 50 : 40) * Math.PI) / 180;
  const giros = alFondo || aspect >= 0.9 ? [0] : [0, Math.PI / 2];
  let mejor: { eye: [number, number, number]; target: [number, number, number]; d: number } | null =
    null;
  for (const giro of giros) {
    const [s, c] = [Math.sin(giro), Math.cos(giro) * lado];
    // Hacia la cámara, a la derecha y hacia arriba del cuadro.
    const w = [s * Math.cos(el), Math.sin(el), c * Math.cos(el)] as const;
    const u = [c, 0, -s] as const;
    const v = [-s * Math.sin(el), Math.cos(el), -c * Math.sin(el)] as const;
    const por = (p: readonly number[], q: readonly number[]) =>
      p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
    const t: [number, number, number] = [(x0 + x1) / 2, 0, (z0 + z1) / 2];
    let d = 6;
    for (let it = 0; it < 8; it++) {
      d = 6;
      const rel = ps.map((p) => [p[0] - t[0], p[1] - t[1], p[2] - t[2]]);
      for (const p of rel)
        d = Math.max(
          d,
          por(p, w) + Math.max(Math.abs(por(p, u)) / tanH, Math.abs(por(p, v)) / tanV)
        );
      let arriba = -Infinity;
      let abajo = Infinity;
      for (const p of rel) {
        const y = por(p, v) / (d - por(p, w));
        arriba = Math.max(arriba, y);
        abajo = Math.min(abajo, y);
      }
      // Se centra a lo alto moviendo el punto de mira sobre el piso.
      const corre = (((arriba + abajo) / 2) * d) / Math.sin(el);
      t[0] -= s * corre;
      t[2] -= c * corre;
    }
    if (!mejor || d < mejor.d)
      mejor = { d, target: t, eye: [t[0] + w[0] * d, t[1] + w[1] * d, t[2] + w[2] * d] };
  }
  return { target: mejor!.target, eye: mejor!.eye, distance: mejor!.d, fov: 40, adentro: false };
}

/**
 * Encuadre general del dibujo realista en una sala con escenario: la cámara flota dentro de la sala, sobre el público y a unos 40 m del
 * escenario, mirando hacia él y un poco hacia abajo. El campo de visión se elige para que el escenario y sus telones llenen el ANCHO del
 * cuadro (en el teléfono, vertical y largo; en pantalla ancha, más cerrado) y el público llena el resto: sin vacío arriba ni abajo, ni
 * muro por fuera. Las alas de la grada se salen por los lados y se recorren con el dedo.
 */
function salaFrame(
  b: VenueBounds,
  aspect: number,
  stageZ: number,
  sd: number,
  sala: { w: number; d: number; y: number; h: number; metro: number; alto?: number },
  /** Qué tan lejos del escenario queda cada butaca. */
  lejos: number[]
) {
  const m = sala.metro;
  const techo = techoRealista(b, m);
  const ojoY = Math.min(b.top + 2.5 * m, techo - 1.4 * m);
  let ojoZ = b.cz - sd * b.rz * 0.28;
  // En una sala chica la cámara de siempre quedaba a unos 4 m del escenario y la pantalla se salía del cuadro: se corre hacia el fondo (sin
  // pasar del borde que los controles permiten) hasta unos 8 m de distancia.
  const faltan = 8 * m - Math.abs(ojoZ - stageZ);
  if (faltan > 0) ojoZ -= sd * Math.min(faltan, b.rz * 0.58);
  // Si casi todo el público queda detrás de la cámara, se abría viendo un escenario sin una sola butaca: se retrocede hasta la última fila.
  const ojoLejos = Math.abs(ojoZ - stageZ);
  if (lejos.filter((l) => l < ojoLejos - 2 * m).length < lejos.length * 0.3)
    ojoZ =
      b.cz -
      sd * Math.min(b.rz * 0.86, lejos.reduce((x, l) => Math.max(x, l), 0) + sd * (b.cz - stageZ));
  const d = Math.max(8 * m, Math.abs(ojoZ - stageZ));
  const ancho = sala.w * 1.15;
  const hfov = 2 * Math.atan(ancho / 2 / d);
  let vfov = Math.min(
    76,
    Math.max(40, (2 * Math.atan(Math.tan(hfov / 2) / Math.max(0.3, aspect)) * 180) / Math.PI)
  );
  const pisoEscenario = sala.y + sala.h;
  const haciaEscenario = Math.atan2(ojoY - pisoEscenario, d);
  // Lo más alto del escenario (armadura de luces) tiene que caber en el cuadro: en un recinto chico el ojo está cerca y la pantalla
  // quedaba cortada arriba. Primero se abre el lente (hasta 82°) y, si aún no cabe, el piso del escenario baja en el cuadro.
  const haciaArriba = sala.alto != null ? Math.atan2(sala.alto - ojoY, d) : -Infinity;
  // Fracción del semicuadro bajo el centro donde cae el piso del escenario: 0.2 = al 40 % desde arriba.
  let f = 0.2;
  let cabeceo = 0;
  for (let it = 0; it < 12; it++) {
    const tanV = Math.tan((vfov * Math.PI) / 360);
    cabeceo = -(haciaEscenario + Math.atan(f * tanV));
    const bordeArriba = cabeceo + (vfov * Math.PI) / 360;
    if (bordeArriba >= haciaArriba + 0.04) break;
    if (vfov < 82) vfov = Math.min(82, vfov * 1.1);
    else f -= 0.12;
  }
  // El punto de mira va sobre el rayo de la cámara, a lo más hasta el borde del recinto: los controles jalan hacia adentro un punto que lo
  // pasa, y en un recinto chico eso inclinaba la cámara casi al doble y cortaba la pantalla.
  const largo = Math.min(
    ojoY / Math.max(0.2, Math.sin(-cabeceo)),
    (1.17 * b.rz) / Math.max(0.2, Math.cos(cabeceo))
  );
  const target: [number, number, number] = [
    b.cx,
    Math.max(0, ojoY + Math.sin(cabeceo) * largo),
    ojoZ + sd * largo * Math.cos(cabeceo),
  ];
  const eye: [number, number, number] = [b.cx, ojoY, ojoZ];
  return { target, eye, distance: largo, fov: vfov, adentro: true };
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

function phoneOverviewFrame(
  b: VenueBounds,
  aspect: number,
  side: number,
  realista = false,
  cima?: { x: number; y: number; z: number },
  arena?: { concierto: boolean; escenario: { x: number; z: number; ancho: number } }
) {
  if (realista) return phoneOverviewFrameRealista(b, aspect, side, cima, arena);
  const ELEV = PHONE_ELEVATION;
  const FILL = PHONE_FILL;
  const LIFT = PHONE_LIFT;
  const tanV = Math.tan(PHONE_FOV_V / 2);
  const tanH = tanV * Math.max(0.3, aspect);
  const distance = Math.max((b.rx * FILL) / tanH, b.top * 3, 6);
  const baseY = b.top * 0.25;
  // Bajar la imagen un `LIFT` de la altura: el punto de mira se corre hacia el fondo, sobre el piso.
  const shift = (LIFT * 2 * distance * tanV) / Math.sin(ELEV);
  const target: [number, number, number] = [b.cx, baseY, b.cz - side * shift];
  const eye: [number, number, number] = [
    b.cx,
    baseY + Math.max(MIN_CAM_Y, distance * Math.sin(ELEV)),
    target[2] + side * distance * Math.cos(ELEV),
  ];
  return { target, eye, distance };
}

/**
 * Teléfono en vertical, dibujo realista: cámara de tres cuartos (≈ 36°), nunca cenital. Si el recinto es más ancho que hondo se
 * mira de lado, con el eje largo a lo alto de la pantalla, para que llene el ancho y más de la mitad del alto (de frente, una
 * sala de 13 × 9 deja el 70 % del cuadro vacío).
 */
function phoneOverviewFrameRealista(
  b: VenueBounds,
  aspect: number,
  side: number,
  cima?: { x: number; y: number; z: number },
  arena?: { concierto: boolean; escenario: { x: number; z: number; ancho: number } }
) {
  // Escenario arriba y de frente: cámara de tres cuartos desde atrás y arriba. Llena por altura (≈ 56 % del cuadro); lo que
  // sobra de ancho se recorta en las alas y se recorre con el dedo.
  const ELEV = ((arena ? (arena.concierto ? 25 : 52) : 40) * Math.PI) / 180;
  const tanV = Math.tan(PHONE_FOV_V / 2);
  const tanH = tanV * Math.max(0.3, aspect);
  const dAncho = b.rx / tanH;
  const dAlto = (2 * b.rz * Math.sin(ELEV) + b.top * Math.cos(ELEV)) / (2 * tanV * 0.56);
  let distance = Math.max(Math.min(dAncho, Math.max(dAlto, dAncho * 0.5)), b.top * 3, 6);
  const baseY = b.top * 0.2;
  // Arena: la cámara se acerca hasta llenar el ancho del cuadro (las alas del aro se recortan) y mira más de frente. En un partido el
  // aro entero es la vista; en un concierto el escenario con su muro de video tiene que quedar grande: se acerca hasta que ocupe ~72 %
  // del ancho y el punto de mira se corre hacia él, con la pista debajo.
  let mx = b.cx;
  let mz = b.cz;
  if (arena) {
    if (!arena.concierto) {
      // Partido: desde más arriba (52°) la gradería se ve de frente, sin la fachada de atrás tapando las secciones de este lado, y el
      // aro entero llena el alto del cuadro (≈ 88 %) sin pasar del ancho.
      const dAlto88 = (2 * b.rz * Math.sin(ELEV) + b.top * Math.cos(ELEV)) / (2 * tanV * 0.88);
      // El aro de gradas entero a la vista (con la cancha y su piso al centro): casi al ancho del cuadro, sin que la fachada de este lado ni las
      // gradas de los lados se salgan de más.
      distance = Math.max(Math.min(dAlto88, dAncho * 0.95) * 0.62, dAncho * 0.2, b.top * 2, 6);
      // El punto de mira un poco más lejos del lado de la cámara: la cancha baja en el cuadro y arriba se ven más gradas en lugar de piso vacío abajo.
      mz = b.cz - b.rz * 0.03;
    } else {
      const k = 0;
      mx = b.cx + (arena.escenario.x - b.cx) * k;
      mz = b.cz + (arena.escenario.z - b.cz) * k;
      const dts = Math.hypot(arena.escenario.x - mx, arena.escenario.z - mz);
      let d = Math.max(b.top * 3, 6);
      for (let it = 0; it < 120; it++) {
        const horiz = d * Math.cos(ELEV) + dts;
        const vert = d * Math.sin(ELEV) + baseY;
        const ds = Math.hypot(horiz, vert);
        if (arena.escenario.ancho / (2 * ds * tanH) <= 0.84) break;
        d *= 1.03;
      }
      // Un poco más cerca que antes (el escenario era pequeño en el cuadro): el tope baja de 1.1 a 0.9 veces el ancho.
      distance = Math.min(d, dAncho * 0.9);
    }
  }
  const target: [number, number, number] = [mx, baseY, mz];
  const poner = (dist: number): [number, number, number] => [
    mx,
    baseY + Math.max(MIN_CAM_Y, dist * Math.sin(ELEV)),
    mz + side * dist * Math.cos(ELEV),
  ];
  let eye = poner(distance);
  // La cima del escenario (pantalla y armadura de luces) tiene que caber en el cuadro: en un recinto chico quedaba cortada arriba.
  if (cima) {
    for (let it = 0; it < 14; it++) {
      const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
      const lf = Math.hypot(f[0]!, f[1]!, f[2]!) || 1;
      f[0]! /= lf;
      f[1]! /= lf;
      f[2]! /= lf;
      // «Arriba» de la cámara: la vertical sin su parte a lo largo del frente.
      let u = [-f[1]! * f[0]!, 1 - f[1]! * f[1]!, -f[1]! * f[2]!];
      const lu = Math.hypot(u[0]!, u[1]!, u[2]!) || 1;
      u = [u[0]! / lu, u[1]! / lu, u[2]! / lu];
      const v = [cima.x - eye[0], cima.y - eye[1], cima.z - eye[2]];
      const prof = v[0]! * f[0]! + v[1]! * f[1]! + v[2]! * f[2]!;
      const alto = v[0]! * u[0]! + v[1]! * u[1]! + v[2]! * u[2]!;
      if (prof <= 0.1 || alto / (prof * tanV) <= 0.9) break;
      distance *= 1.08;
      eye = poner(distance);
    }
  }
  return { target, eye, distance };
}

function ConstrainedOrbit({
  target,
  distance,
  autoOrbit,
  onUserInteract,
  realista = false,
  limite,
  adentro,
}: {
  /** Altura del techo, si la cámara está dentro de la sala: no se deja salir por los muros ni por el techo. */
  adentro?: number;
  target: [number, number, number];
  distance: number;
  autoOrbit: boolean;
  onUserInteract: () => void;
  /** Cámara humana: inercia, zoom hacia donde apunta el dedo, paneo con dos dedos y topes suaves. */
  realista?: boolean;
  limite?: VenueBounds;
}) {
  // `any` here: drei's OrbitControls imperative handle type doesn't line up cleanly
  // with the minimal {object, update} shape this clamp actually needs.
  const ref = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any

  useFrame(() => {
    const ctrl = ref.current as {
      object: { position: { y: number } };
      target: THREE.Vector3;
      update: () => void;
    } | null;
    if (!ctrl) return;
    const cam = ctrl.object;
    if (realista && limite) {
      // Tope suave: el punto de mira no se sale del recinto (se le jala de vuelta, no se corta de golpe).
      const t = ctrl.target;
      const ex = (t.x - limite.cx) / Math.max(1e-3, limite.rx * 0.9);
      const ez = (t.z - limite.cz) / Math.max(1e-3, limite.rz * 0.9);
      const r = Math.hypot(ex, ez);
      if (r > 1) {
        const k = 1 / r + (1 - 1 / r) * 0.82;
        t.x = limite.cx + (t.x - limite.cx) * k;
        t.z = limite.cz + (t.z - limite.cz) * k;
      }
      t.y = Math.min(Math.max(t.y, 0), limite.top);
    }
    if (realista && limite && adentro !== undefined) {
      const p = cam.position as unknown as THREE.Vector3;
      const ex = (p.x - limite.cx) / Math.max(1e-3, limite.rx * 0.9);
      const ez = (p.z - limite.cz) / Math.max(1e-3, limite.rz * 0.9);
      const r = Math.hypot(ex, ez);
      let toco = false;
      if (r > 1) {
        p.x = limite.cx + (p.x - limite.cx) / r;
        p.z = limite.cz + (p.z - limite.cz) / r;
        toco = true;
      }
      if (p.y > adentro - 0.35) {
        p.y = adentro - 0.35;
        toco = true;
      }
      if (toco) ctrl.update();
    }
    if (cam.position.y < (realista ? 0.6 : MIN_CAM_Y)) {
      cam.position.y = realista ? 0.6 : MIN_CAM_Y;
      ctrl.update();
    }
  });

  return (
    <OrbitControls
      ref={ref}
      enablePan={realista}
      zoomToCursor={realista}
      screenSpacePanning
      // Stay above the horizon so we never look under the floor.
      minPolarAngle={0.55}
      maxPolarAngle={Math.PI / 2.35}
      minDistance={realista ? Math.max(1.2, distance * 0.08) : Math.max(3, distance * 0.35)}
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

/** Anota cada cuadro dónde está la cámara (ojo, hacia dónde mira, campo de visión): de ahí salen los vuelos suaves. */
function PoseTracker({
  data,
}: {
  data: MutableRefObject<{
    ok: boolean;
    eye: Point3;
    look: Point3;
    fov: number;
  }>;
}) {
  useFrame(({ camera }) => {
    const t = data.current;
    camera.getWorldDirection(_dir);
    t.eye.x = camera.position.x;
    t.eye.y = camera.position.y;
    t.eye.z = camera.position.z;
    t.look.x = camera.position.x + _dir.x * 4;
    t.look.y = camera.position.y + _dir.y * 4;
    t.look.z = camera.position.z + _dir.z * 4;
    const f = (camera as THREE.PerspectiveCamera).fov;
    t.fov = typeof f === 'number' ? f : 40;
    t.ok = true;
  });
  return null;
}

const _dir = new THREE.Vector3();
const _pick = new THREE.Vector3();

/**
 * Tocar una butaca sin acertarle: con un toque corto (sin arrastre) se busca la butaca más cercana al dedo en la pantalla (hasta 36 px)
 * y se avisa su id. Vive aparte de los clics de las butacas, que con miles de butacas de 3 px casi nunca aciertan.
 */
function SeatPicker({ seats, onPick }: { seats: LaidOutSeat[]; onPick: (seatId: string) => void }) {
  const { camera, gl } = useThree();
  const list = useRef(seats);
  list.current = seats;
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      // Un arrastre para girar la vista o una pulsación larga no son un toque.
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 700)
        return;
      const rect = el.getBoundingClientRect();
      const reales = list.current.filter((s) => !s.decorative);
      const n = reales.length;
      const xs = new Float32Array(n);
      const ys = new Float32Array(n);
      const ok = new Uint8Array(n);
      camera.updateMatrixWorld();
      for (let i = 0; i < n; i++) {
        const s = reales[i]!;
        _pick.set(s.px, s.py + 0.15, s.pz).project(camera);
        ok[i] = _pick.z > -1 && _pick.z < 1 ? 1 : 0;
        xs[i] = (_pick.x * 0.5 + 0.5) * rect.width;
        ys[i] = (-_pick.y * 0.5 + 0.5) * rect.height;
      }
      const i = nearestOnScreen(xs, ys, ok, e.clientX - rect.left, e.clientY - rect.top, 36);
      const id = i >= 0 ? reales[i]!.id : null;
      // Un instante después: si el mismo toque acaba de elegir una pista de pie, esa ya avisó y esta no repite.
      if (id) window.setTimeout(() => pick.current(id), 60);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, [camera, gl]);
  return null;
}

/** ¿Estos efectos son los de siempre (escena nocturna)? Entonces se usa el armado de siempre, sin cambiar nada. */
function isNightEffects(e: Venue3DSceneTheme['effects']): boolean {
  const n = SCENE_THEME_NIGHT.effects;
  return (
    e.bloom === n.bloom &&
    e.vignette === n.vignette &&
    e.ao === n.ao &&
    e.filmicTone === n.filmicTone
  );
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
  pistaDeTierra = false,
  soloDePie = false,
  colocadas = null,
  ruedoDeTierra = false,
  onPickGaZone,
  turnToken = 0,
  phoneFraming = false,
  cameraCommand = null,
  onCameraArrive,
  focusIds = null,
  dimAmount = 0,
  hide,
  theme = SCENE_THEME_NIGHT,
  reduceMotion,
  eyeHeight = 1.2,
  stageLook,
  onPickSeat,
  realista = false,
  ligero = false,
  alCambiarDensidad,
  pantalla,
  categoria,
  publicoAmbiente = DENSIDAD_SALA_LLENA,
  publicoModo = 'vendidos',
  onEjemplo,
  etiquetasZona = true,
  etiquetasSobreButacas = false,
  capaDirecta = false,
  aireLibre = false,
  aspecto,
  pisoDeZona = false,
}: {
  etiquetasSobreButacas?: boolean;
  /** El mapa de colores de la capa ya viene hecho para la sala a oscuras (Precio por zona, Ocupación): no se vuelve a «aclarar». */
  capaDirecta?: boolean;
  /** Recinto a cielo abierto (ver `Venue3DViewerProps.aireLibre`). */
  aireLibre?: boolean;
  /** Ver `Venue3DViewerProps.aspecto`. */
  aspecto?: AspectoRecinto;
  /** Las zonas de pie llevan su color en el piso. */
  pisoDeZona?: boolean;
  realista?: boolean;
  pantalla?: PantallaEscenario;
  categoria?: string;
  publicoAmbiente?: number;
  publicoModo?: 'lleno' | 'vendidos';
  /** Hay (o ya no) público de ejemplo a la vista desde un asiento. Debe ser una función estable. */
  onEjemplo?: (activo: boolean) => void;
  etiquetasZona?: boolean;
  /** Nivel ligero (GPU débil): sin sombras de contacto, efectos ni entorno; dibujo bajo demanda. */
  ligero?: boolean;
  /** Densidad de píxeles que pide el nivel ligero (nítido en reposo, 1 al mover). */
  alCambiarDensidad?: (dpr: number) => void;
  cameraCommand?: Venue3DCameraCommand | null;
  onCameraArrive?: Venue3DViewerProps['onCameraArrive'];
  focusIds?: ReadonlySet<string> | null;
  dimAmount?: number;
  hide?: Venue3DHide;
  theme?: Venue3DSceneTheme;
  reduceMotion?: boolean;
  /** Altura de los ojos sentado y adónde mira la vista desde el asiento (para `cameraCommand`). */
  eyeHeight?: number;
  stageLook?: { x: number; y: number; z: number };
  onPickSeat?: (seatId: string) => void;
  /** Encuadre inicial de teléfono en vertical (ver `phoneOverviewFrame`). */
  phoneFraming?: boolean;
  /** Cambia → la vista desde el asiento voltea 180°. */
  turnToken?: number;
  onPickGaZone?: (zone: GaZone3D) => void;
  stageKind?: string;
  /** `stage.surface === 'dirt'`: pista de tierra en vez de la cancha. */
  pistaDeTierra?: boolean;
  /** El plano no tiene butacas: `venueSeats` son solo puntos para medir. */
  soloDePie?: boolean;
  gaZones?: GaZone3D[];
  /** Plano solo de pie: un lugar dibujado por cada persona del cupo. */
  colocadas?: ZonaColocada[] | null;
  /** Escenario en medio de un ruedo de tierra (`stage.surface: 'dirt'` con `kind: 'stage'`). */
  ruedoDeTierra?: boolean;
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
    height?: number;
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
  // Solo las butacas ya vendidas llevan público: las libres siempre se distinguen y se pueden tocar.
  const vendidas = useMemo(
    () => seats.filter((st) => !st.decorative && st.status === 'sold'),
    [seats]
  );
  // Público de adorno: una parte (fija, por id) de las libres. Solo se dibuja en la portada (`publicoModo: 'lleno'`) y en la vista
  // desde un asiento (ver `publicoVisible`): al elegir lugar, una butaca libre se ve libre.
  const ambiente = useMemo(() => {
    const k = realista ? Math.min(1, Math.max(0, publicoAmbiente)) : 0;
    if (k <= 0) return [];
    return seats.filter((st) => {
      if (st.decorative || (st.status && st.status !== 'available')) return false;
      let h = 2166136261;
      for (let i = 0; i < st.id.length; i++) h = Math.imul(h ^ st.id.charCodeAt(i), 16777619);
      return ((h >>> 0) % 1000) / 1000 < k;
    });
  }, [seats, realista, publicoAmbiente]);
  const viewport = useThree((st) => st.size);
  const metro = (seatSize ?? 0.3) / 0.5;
  // Realista: sala o arena y quién sale en el escenario según el tipo de evento.
  const tipoRecinto = useMemo(
    // A cielo abierto, o en un plano solo de pie, el escenario es el de una arena: sin proscenio, telones ni ciclorama. (Con el escenario
    // en medio del público, el telón de teatro salía como una torre azul que tapaba las zonas de atrás.)
    () =>
      aireLibre || soloDePie || (stagePose && escenarioRodeado(venueSeats, stagePose))
        ? 'arena'
        : tipoDeRecinto(venueSeats.length, stageKind),
    [venueSeats, stagePose, stageKind, aireLibre, soloDePie]
  );
  const elenco = useMemo(() => elencoDeCategoria(categoria), [categoria]);
  // Realista, partido: cuánto piso libre queda entre la cancha y la primera grada (ahí van la mesa de jueces, las bancas, las vallas y los túneles).
  const huecoCancha = useMemo(
    () =>
      realista && stageKind === 'field' && stagePose
        ? huecoDeCancha(venueSeats, stagePose)
        : undefined,
    [realista, stageKind, stagePose, venueSeats]
  );
  const ocupacionCancha = useMemo(
    () =>
      realista && stageKind === 'field' && stagePose
        ? ocupacionDeCancha(venueSeats, stagePose)
        : undefined,
    [realista, stageKind, stagePose, venueSeats]
  );
  // Dónde queda la pantalla del escenario (centro y ancho): la vista desde un asiento mira a ella, no al centro de la tarima.
  const pantallaEnMundo = useMemo(
    () =>
      realista && stagePose ? pantallaMundo(stagePose, stageZ, metro, tipoRecinto) : undefined,
    [realista, stagePose, stageZ, metro, tipoRecinto]
  );
  // Lo que el escenario (o la cancha) ocupa en el mundo: ningún letrero se pone encima.
  const zonaEscenario = useMemo(() => {
    if (!realista || !stagePose) return null;
    const rot = stagePose.rotation ?? 0;
    const hw = stagePose.width / 2;
    const hd = stagePose.depth / 2;
    const base = stagePose.y + (stagePose.height ?? 0.2);
    const alturas =
      stageKind === 'field'
        ? [base, base + 12 * metro]
        : !pantallaEnMundo
          ? [base]
          : [base, pantallaEnMundo.arriba];
    const out: { x: number; y: number; z: number }[] = [];
    for (const y of alturas)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          out.push({
            x: stagePose.x + Math.cos(rot) * sx * hw + Math.sin(rot) * sz * hd,
            y,
            z: stagePose.z - Math.sin(rot) * sx * hw + Math.cos(rot) * sz * hd,
          });
    return out;
  }, [realista, stagePose, stageKind, pantallaEnMundo, metro]);
  // Un estadio, o un escenario con público alrededor, se ve desde arriba aunque sea a cielo abierto: desde adentro se perdían las gradas.
  const vistaDentro =
    tipoRecinto === 'sala' ||
    (aireLibre &&
      venueSeats.length <= BUTACAS_ARENA &&
      !(stagePose && escenarioRodeado(venueSeats, stagePose)));
  const canvasAspect = Math.round((viewport.width / Math.max(1, viewport.height)) * 10) / 10 || 1.6;
  const overview = useMemo(
    () =>
      soloDePie && colocadas && venueSeats.length > 0
        ? encuadreCompleto(
            venueSeats,
            stagePose?.z ?? stageZ,
            canvasAspect,
            phoneFraming,
            pantallaEnMundo && stageKind !== 'field'
              ? { x: pantallaEnMundo.x, y: pantallaEnMundo.arriba, z: pantallaEnMundo.z }
              : undefined
          )
        : overviewFrame(
            venueBounds(
              venueSeats,
              stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }
            ),
            canvasAspect,
            venueSeats,
            stagePose?.z ?? stageZ,
            phoneFraming,
            realista,
            // Una arena (concierto o partido) no se ve «desde adentro» de una sala: tiene su vista aérea de siempre.
            stagePose && vistaDentro
              ? {
                  w: stagePose.width,
                  d: stagePose.depth,
                  y: stagePose.y,
                  h: stagePose.height ?? 0.2,
                  metro: (seatSize ?? 0.3) / 0.5,
                  alto: pantallaEnMundo?.arriba,
                }
              : undefined,
            pantallaEnMundo && stageKind !== 'field'
              ? { x: pantallaEnMundo.x, y: pantallaEnMundo.arriba, z: pantallaEnMundo.z }
              : undefined,
            tipoRecinto === 'arena' && stagePose && !vistaDentro
              ? {
                  concierto: stageKind !== 'field',
                  escenario: {
                    x: stagePose.x,
                    z: stagePose.z,
                    ancho: pantallaEnMundo?.ancho ?? stagePose.width,
                  },
                }
              : undefined
          ),
    [
      venueSeats,
      stagePose,
      stageZ,
      canvasAspect,
      phoneFraming,
      realista,
      seatSize,
      tipoRecinto,
      pantallaEnMundo,
      vistaDentro,
      soloDePie,
      colocadas,
      stageKind,
    ]
  );

  // ── Orden de cámara (v1.2): el destino sale de la geometría ya colocada; la cámara vuela desde donde esté ahora. ──
  const seatSizeUnit = (seatSize ?? 0.3) / 0.3;
  // Realista, sentado: cuántos grados bajo el horizonte queda el borde de arriba del respaldo de la fila de enfrente (ver `ShotCamera`).
  const respaldoDeFrente = useMemo(() => {
    if (!realista) return undefined;
    const sx = stagePose?.x ?? 0;
    const sz = stagePose?.z ?? stageZ;
    const butacas = venueSeats.filter((st) => !st.decorative);
    return (ojo: Point3): number | undefined => {
      const dx = sx - ojo.x;
      const dz = sz - ojo.z;
      const largo = Math.hypot(dx, dz);
      if (!(largo > 1e-6)) return undefined;
      const ux = dx / largo;
      const uz = dz / largo;
      // El respaldo que queda más alto en el cuadro es el de la fila más lejana de las dos de enfrente: la pegada al ojo cae al borde
      // de abajo. Se encuadra con el más alto, para que el rojo de las butacas no se coma el cuadro.
      let angulo: number | undefined;
      for (const st of butacas) {
        const rx = st.px - ojo.x;
        const rz = st.pz - ojo.z;
        const along = rx * ux + rz * uz;
        if (along < 0.25 * metro || along > 2.1 * metro) continue;
        if (Math.abs(rx * uz - rz * ux) > 0.4 * metro) continue;
        // El respaldo queda ~0.17 m detrás del centro de su butaca (hacia nosotros): su borde de arriba está más cerca que el centro.
        const alRespaldo = Math.max(0.3 * metro, along - 0.17 * metro);
        const a = (Math.atan2(ojo.y - (st.py + 1.05 * metro), alRespaldo) * 180) / Math.PI;
        if (angulo === undefined || a < angulo) angulo = a;
      }
      return angulo;
    };
  }, [realista, venueSeats, stagePose, stageZ, metro]);
  const bounds0 = useMemo(
    () =>
      venueBounds(venueSeats, stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }),
    [venueSeats, stagePose, stageZ]
  );
  const planoBoca = useMemo(() => {
    if (!stagePose) return null;
    const giro = stagePose.rotation ?? 0;
    const d = stagePose.depth * BOCA_FONDO;
    return { x: stagePose.x + Math.sin(giro) * d, z: stagePose.z + Math.cos(giro) * d, giro };
  }, [stagePose]);
  // En el dibujo ligero no hay muro del frente: el de la sala solo se corta si pasaría por delante del escenario.
  const escenarioFuera =
    planoBoca != null &&
    stagePose != null &&
    Math.hypot(
      (stagePose.x - Math.sin(planoBoca.giro) * stagePose.depth * 0.5 - bounds0.cx) / bounds0.rx,
      (stagePose.z - Math.cos(planoBoca.giro) * stagePose.depth * 0.5 - bounds0.cz) / bounds0.rz
    ) > 1;
  // Muro del frente de la sala, a los lados del hueco del escenario.
  const muroEscenario = useMemo(
    () =>
      aspecto?.wall && planoBoca && tipoRecinto === 'sala'
        ? anchoHastaMuro(bounds0, planoBoca, planoBoca.giro)
        : null,
    [aspecto?.wall, planoBoca, tipoRecinto, bounds0]
  );
  const commandPose = useMemo((): {
    shot: CameraShot;
    pose: CameraPose;
    flight: number;
    unit: number;
  } | null => {
    const cmd = cameraCommand;
    if (!cmd) return null;
    const stage = stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ };
    const b = venueBounds(venueSeats, stage);
    let pose: CameraPose | null = null;
    if (cmd.kind === 'venue') {
      pose = {
        eye: { x: overview.eye[0], y: overview.eye[1], z: overview.eye[2] },
        lookAt: { x: overview.target[0], y: overview.target[1], z: overview.target[2] },
        fov: overview.fov,
        look: 'orbit',
      };
    } else if (cmd.kind === 'zone') {
      const ids = new Set(cmd.seatIds ?? []);
      const points: { x: number; y: number; z: number }[] = [];
      if (ids.size > 0)
        for (const sd of venueSeats)
          if (!sd.decorative && ids.has(sd.id)) points.push({ x: sd.px, y: sd.py, z: sd.pz });
      const gaIds = new Set(cmd.gaZoneIds ?? []);
      if (gaIds.size > 0 && toWorld)
        for (const z of gaZones ?? [])
          if (gaIds.has(z.id))
            for (const pt of z.points)
              points.push({
                x: (pt[0] - toWorld.cx) * toWorld.scale,
                y: 0,
                z: (pt[1] - toWorld.cy) * toWorld.scale,
              });
      pose = zoneFrame(points, {
        stage,
        aspect: canvasAspect,
        fov: 40,
        angle: cmd.angle,
        unit: seatSizeUnit,
        span: Math.max(b.rx, b.rz) * 2,
        realista,
      });
    } else if (cmd.kind === 'seat' || cmd.kind === 'seatView') {
      const sd = cmd.seatId ? venueSeats.find((x) => x.id === cmd.seatId) : undefined;
      if (sd && cmd.kind === 'seat') {
        pose = seatFrame({ x: sd.px, y: sd.py, z: sd.pz }, { stage, seatSize });
      } else if (sd) {
        // La misma toma que «Sentarme»: ojo a la altura de una persona sentada, mirando al escenario, con su campo de visión.
        pose = {
          eye: { x: sd.px, y: sd.py + eyeHeight, z: sd.pz },
          lookAt: stageLook ?? { x: 0, y: 0.8, z: stageZ },
          fov: seatViewFov(
            { x: sd.px, y: sd.py, z: sd.pz },
            stagePose ?? { x: 0, z: stageZ, width: 6 }
          ),
          look: 'first',
        };
      }
    }
    if (!pose) return null;
    if (pose.look === 'orbit' && cmd.lift) pose = liftPose(pose, cmd.lift);
    const shot: CameraShot = {
      key: `cmd-${cmd.token}`,
      // `SeatViewCamera` sube el ojo 1.2 sobre lo que se le da: aquí se descuenta.
      eye: { x: pose.eye.x, y: pose.eye.y - EYE_COMPENSATION, z: pose.eye.z },
      lookAt: pose.lookAt,
      fov: pose.fov,
    };
    const flight = reduceMotion
      ? 0
      : Math.max(
          0,
          cmd.durationMs ?? (cmd.kind === 'seatView' ? SEAT_FLIGHT_MS : DEFAULT_FLIGHT_MS)
        );
    return { shot, pose, flight, unit: seatSizeUnit };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cameraCommand,
    venueSeats,
    stagePose,
    stageZ,
    gaZones,
    toWorld,
    canvasAspect,
    overview,
    eyeHeight,
    stageLook,
    seatSize,
    reduceMotion,
  ]);

  // La cámara de donde sale cada vuelo: se mide cada cuadro y se congela al llegar una orden nueva (así el vuelo arranca del
  // punto exacto donde estaba, aunque antes la moviera la persona con el dedo).
  const tracked = useRef({
    ok: false,
    eye: { x: 0, y: 0, z: 0 },
    look: { x: 0, y: 0, z: 0 },
    fov: 40,
  });
  const frozen = useRef<{
    token: number;
    from?: { eye: Point3; look: Point3; fov: number };
  } | null>(null);
  if (cameraCommand && frozen.current?.token !== cameraCommand.token) {
    const t = tracked.current;
    frozen.current = {
      token: cameraCommand.token,
      from: t.ok ? { eye: { ...t.eye }, look: { ...t.look }, fov: t.fov } : undefined,
    };
  }
  const threeCamera = useThree((st) => st.camera);
  const arrived = () => {
    if (!cameraCommand || !commandPose) return;
    const c = threeCamera as THREE.PerspectiveCamera;
    onCameraArrive?.({
      token: cameraCommand.token,
      kind: cameraCommand.kind,
      eye: [c.position.x, c.position.y, c.position.z],
      lookAt: [commandPose.pose.lookAt.x, commandPose.pose.lookAt.y, commandPose.pose.lookAt.z],
      fov: typeof c.fov === 'number' ? c.fov : commandPose.pose.fov,
    });
  };

  const fromSeat = Boolean(
    commandPose
      ? commandPose.pose.look === 'first'
      : mode === 'seat'
        ? selectedSeat
        : cameraShot?.key.startsWith('asiento')
  );
  // Concierto con pista de pie (en una arena o en una sala grande): las butacas y la gente sentada quedan en la misma penumbra que la pista, con la
  // luz del escenario que baja con la distancia. Un teatro sin pista conserva su luz de sala.
  const penumbraDeConcierto =
    realista &&
    !fromSeat &&
    stageKind !== 'field' &&
    (tipoRecinto === 'arena' || Boolean(gaZones && gaZones.length > 0));
  // Concierto con pista (dibujo realista): haces suaves de la armadura sobre las primeras filas de la gente.
  const hacesPista = useMemo(() => {
    // A cielo abierto, o con cada zona de su color, los haces se leían como niebla: se quedan los del escenario.
    if (
      aireLibre ||
      pisoDeZona ||
      !penumbraDeConcierto ||
      !stagePose ||
      !pantallaEnMundo ||
      !gaZones?.length
    )
      return null;
    let hx = bounds0.cx - stagePose.x;
    let hz = bounds0.cz - stagePose.z;
    const l = Math.hypot(hx, hz);
    if (l < 1e-6) {
      hx = 0;
      hz = 1;
    } else {
      hx /= l;
      hz /= l;
    }
    return {
      origen: { x: stagePose.x, y: pantallaEnMundo.arriba - 0.5 * metro, z: stagePose.z },
      haciaPista: { x: hx, z: hz },
      ancho: stagePose.width,
    };
  }, [
    aireLibre,
    pisoDeZona,
    penumbraDeConcierto,
    stagePose,
    pantallaEnMundo,
    gaZones,
    bounds0,
    metro,
  ]);
  // El público de adorno: desde un asiento (sala llena de ejemplo; los lugares elegidos se quedan libres) y en la portada
  // (`publicoModo: 'lleno'`) sin nada elegido. Al comprar (`'vendidos'`, por omisión) solo hay personas en lo vendido. Nunca con
  // capas de datos o enfoque.
  const adornoPermitido =
    !focusIds &&
    !heatBySeat &&
    !occupancyMode &&
    (fromSeat || (publicoModo === 'lleno' && selectedIds.size === 0));
  const publicoVisible = useMemo(() => {
    if (ambiente.length === 0 || !adornoPermitido) return vendidas;
    const libres = selectedIds.size ? ambiente.filter((st) => !selectedIds.has(st.id)) : ambiente;
    return [...vendidas, ...libres];
  }, [vendidas, ambiente, adornoPermitido, selectedIds]);
  // De dónde viene el contraluz del público (realista, con escenario): la tarima y hasta dónde derrama su luz.
  const focoPublico = useMemo(
    () =>
      realista && stagePose && stageKind !== 'field'
        ? { x: stagePose.x, z: stagePose.z, r: Math.max(stagePose.width * 1.7, 14 * metro) }
        : null,
    [realista, stagePose, stageKind, metro]
  );
  // La pista (admisión general) también se ve con gente en la portada de un concierto, aunque aún no haya ventas, y desde un asiento:
  // de adorno (figuras de pocos triángulos), con las mismas condiciones que el público sentado.
  const pistaDeAdorno = realista && ambiente.length > 0 && adornoPermitido && stageKind !== 'field';
  const gaZonesVistas = useMemo(() => {
    if (!pistaDeAdorno || !gaZones || gaZones.length === 0) return gaZones;
    const k = Math.min(1, Math.max(0, publicoAmbiente)) * 0.9;
    return gaZones.map((z) => ({ ...z, sold: Math.max(z.sold, Math.round(z.capacity * k)) }));
  }, [pistaDeAdorno, gaZones, publicoAmbiente]);
  // Un cuadrito por lugar en los planos sin butaca numerada.
  const puestos = useMemo(
    () => (colocadas && toWorld ? lugaresEnMundo(colocadas, toWorld) : undefined),
    [colocadas, toWorld]
  );
  const enGrada = useMemo(
    () => new Set((colocadas ?? []).filter((z) => z.grada).map((z) => z.id)),
    [colocadas]
  );
  // Letrero de cada zona sin butacas, sobre un lugar de su fila de en medio. En un anillo, del lado de la cámara y corrido de zona en zona
  // para que no queden en columna.
  const clavesZona = (gaZones ?? [])
    .map((z) => `${z.id}|${z.name}|${z.color}|${z.points}`)
    .join('\n');
  const letrerosDeZona = useMemo(() => {
    if (!toWorld) return undefined;
    // Plano con butacas y además zonas de pie: ahí no hay lugares colocados y el nombre va al centro del contorno.
    if (!colocadas)
      return gaZones
        ?.filter((z) => z.points.length >= 3)
        .map((z) => {
          const medio = (k: 0 | 1) => z.points.reduce((n, q) => n + q[k], 0) / z.points.length;
          return {
            texto: z.name,
            x: (medio(0) - toWorld.cx) * toWorld.scale,
            y: 0.1,
            z: (medio(1) - toWorld.cy) * toWorld.scale,
            color: z.color ?? '#c9a063',
            peso: z.capacity,
          };
        });
    return colocadas.flatMap((z, i) => {
      const zona = gaZones?.find((g) => g.id === z.id);
      const fila = z.filas[Math.floor(z.filas.length / 2)];
      const ls = fila?.tramos.flatMap((t) => t.lugares) ?? [];
      if (!zona || !fila || ls.length === 0) return [];
      const angulo = Math.PI / 2 + (i % 2 ? -1 : 1) * 0.42;
      const l = z.anillo
        ? ls.reduce((m, q) =>
            -q.fx * Math.cos(angulo) - q.fy * Math.sin(angulo) >
            -m.fx * Math.cos(angulo) - m.fy * Math.sin(angulo)
              ? q
              : m
          )
        : ls[Math.floor(ls.length / 2)]!;
      return [
        {
          texto: zona.name,
          x: (l.x - toWorld.cx) * toWorld.scale,
          y: fila.alto * toWorld.scale + 1.2 * metro,
          z: (l.y - toWorld.cy) * toWorld.scale,
          color: zona.color ?? '#c9a063',
          peso: z.total,
        },
      ];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colocadas, toWorld, clavesZona, metro]);
  // El ruedo llega hasta la primera grada que rodea al escenario.
  const radioRuedo = useMemo(() => {
    if (!ruedoDeTierra || !colocadas || !toWorld || !stagePose) return 0;
    let r = Infinity;
    for (const z of colocadas)
      if (z.grada && z.anillo)
        for (const t of z.filas[0]?.piso ?? [])
          for (const [x, y] of t.frente)
            r = Math.min(
              r,
              Math.hypot(
                (x - toWorld.cx) * toWorld.scale - stagePose.x,
                (y - toWorld.cy) * toWorld.scale - stagePose.z
              )
            );
    return Number.isFinite(r) ? r : 0;
  }, [ruedoDeTierra, colocadas, toWorld, stagePose]);
  // Dónde termina la última fila de una plaza redonda: ahí va la galería de arcos.
  const orilla = useMemo(() => {
    if (!aspecto?.arcade || !colocadas || !toWorld || !stagePose) return null;
    let radio = 0;
    let alto = 0;
    for (const z of colocadas)
      if (z.grada && z.anillo)
        for (const f of z.filas) {
          alto = Math.max(alto, f.alto * toWorld.scale);
          for (const t of f.tramos)
            for (const l of t.lugares)
              radio = Math.max(
                radio,
                Math.hypot(
                  (l.x - toWorld.cx) * toWorld.scale - stagePose.x,
                  (l.y - toWorld.cy) * toWorld.scale - stagePose.z
                )
              );
        }
    return radio > 0 ? { radio: radio * 1.03, alto } : null;
  }, [aspecto?.arcade, colocadas, toWorld, stagePose]);
  // Desde un asiento, la butaca propia no se marca: queda a un palmo de la cámara y su champaña se leía como una losa clara abajo.
  const ojo = fromSeat ? (commandPose ? commandPose.pose.eye : selectedSeat) : undefined;
  const marcados = useMemo(() => {
    if (!realista || !ojo) return selectedIds;
    const propia = seats.find(
      (st) => selectedIds.has(st.id) && Math.hypot(st.px - ojo.x, st.pz - ojo.z) < 0.35 * metro
    );
    if (!propia) return selectedIds;
    const otros = new Set(selectedIds);
    otros.delete(propia.id);
    return otros;
  }, [realista, ojo, selectedIds, seats, metro]);
  // Desde un asiento con gente de adorno a la vista: la pantalla lo dice («Vista de ejemplo»).
  const vistaEjemplo = fromSeat && adornoPermitido && publicoVisible.length > vendidas.length;
  useEffect(() => {
    onEjemplo?.(vistaEjemplo);
  }, [vistaEjemplo, onEjemplo]);
  // Realista: la luz de la sala la dan el resplandor del escenario y el entorno; las luces generales solo rellenan.
  // La vista general (portada) lleva un poco más de luz de sala que la sentada: el render de Blender se lee mejor así.
  // Un recinto con sus colores de verdad lleva la luz de sala encendida: en penumbra todos volvían a verse iguales.
  const kSala = (fromSeat ? 1 : 1.55) * (aireLibre ? 1.25 : 1) * (aspecto?.wall ? 2.4 : 1);
  const L = realista
    ? {
        ...theme.light,
        ambient: theme.light.ambient * 0.14 * kSala,
        ambientSeat: theme.light.ambientSeat * 0.16 * kSala,
        sun: { ...theme.light.sun, intensity: theme.light.sun.intensity * 0.16 * kSala },
        fill: { ...theme.light.fill, intensity: theme.light.fill.intensity * 0.2 * kSala },
        hemisphere: {
          ...theme.light.hemisphere,
          intensity: theme.light.hemisphere.intensity * 0.16 * kSala,
          intensitySeat: theme.light.hemisphere.intensitySeat * 0.18 * kSala,
        },
      }
    : theme.light;

  return (
    <>
      <PoseTracker data={tracked} />
      <color
        attach="background"
        args={[
          realista
            ? luminancia(theme.background) < 0.3
              ? '#03050a'
              : '#eceef0'
            : theme.background,
        ]}
      />
      {realista || aireLibre ? (
        <FondoDegradado
          arriba={
            luminancia(theme.background) < 0.3 ? (aireLibre ? '#060d22' : '#02030a') : '#e4e6ea'
          }
          abajo={
            luminancia(theme.background) < 0.3 ? (aireLibre ? '#22305c' : '#080b14') : '#f4f5f6'
          }
          radio={120}
        />
      ) : null}
      {/* Humo de concierto: lo lejano se funde en penumbra cálida. */}
      {theme.fog && !realista ? (
        <fog attach="fog" args={[theme.fog.color, theme.fog.near, theme.fog.far]} />
      ) : null}
      {/* Desde un asiento el recinto se ve de adentro y de lejos: un poco más de luz de relleno (sin sumar luces, que
          recompilaría los materiales) para que los niveles altos y los bajo-balcón no se vean negros. */}
      <ambientLight intensity={fromSeat ? L.ambientSeat : L.ambient} />
      {/* Luz de sala a media intensidad, cálida, desde el techo. */}
      <directionalLight
        position={[6, 18, 9]}
        intensity={L.sun.intensity}
        color={L.sun.color}
        castShadow={!realista && quality !== 'low' && L.sun.shadows}
        shadow-mapSize={quality === 'high' ? [2048, 2048] : [1024, 1024]}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-8, 9, -6]} intensity={L.fill.intensity} color={L.fill.color} />
      <hemisphereLight
        intensity={fromSeat ? L.hemisphere.intensitySeat : L.hemisphere.intensity}
        color={L.hemisphere.sky}
        groundColor={fromSeat ? L.hemisphere.groundSeat : L.hemisphere.ground}
      />

      {realista ? (
        <Resplandor
          x={stagePose?.x ?? 0}
          y={stageKind === 'field' ? 10 * metro : (stagePose?.height ?? 0.2) + 2.2 * metro}
          z={stagePose?.z ?? stageZ}
          color={stageKind === 'field' ? '#fff6e6' : '#ffe6c8'}
          colorB={stageKind === 'field' ? '#e3ecff' : '#8a97ff'}
          radio={Math.max(bounds0.rx, bounds0.rz) * (stageKind === 'field' ? 2.0 : 0.95)}
          intensidad={tipoRecinto === 'arena' ? 1.0 : stageKind === 'field' ? 0.6 : 0.8}
          sala={luminancia(theme.background) < 0.3 ? (tipoRecinto === 'arena' ? 1.7 : 0.5) : 0}
          animar={animate}
        />
      ) : null}
      <VenueArchitecture
        realista={realista}
        arena={tipoRecinto === 'arena'}
        aireLibre={aireLibre}
        aspecto={aspecto}
        corte={muroEscenario?.izq && (realista || escenarioFuera) ? planoBoca : null}
        metro={metro}
        seats={venueSeats}
        stage={stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }}
        quality={quality}
        look={{
          floor: theme.materials.floor,
          wall: theme.materials.wall,
          roof: theme.materials.roof,
          houseLights: L.houseLights,
        }}
      />
      {pistaDeTierra && stagePose ? (
        <PistaTierra pose={stagePose} metro={metro} quality={quality} />
      ) : stageKind === 'field' && stagePose ? (
        <SportsCourt
          pose={stagePose}
          quality={quality}
          animate={animate}
          unit={(seatSize ?? 0.3) / 0.3}
          hide={hide}
          realista={realista}
          piso={{ x: bounds0.cx, z: bounds0.cz, rx: bounds0.rx * 1.02, rz: bounds0.rz * 1.02 }}
          hueco={huecoCancha}
          ocupacion={ocupacionCancha}
        />
      ) : realista ? (
        <EscenarioSala
          z={stageZ}
          pose={stagePose}
          metro={metro}
          pantalla={pantalla}
          quality={quality}
          techo={techoRealista(bounds0, metro)}
          sentado={fromSeat}
          animar={animate}
          tipo={tipoRecinto}
          elenco={elenco}
          aspecto={aspecto}
          muro={muroEscenario}
        />
      ) : (
        <ConcertStage
          z={stageZ}
          pose={stagePose}
          unit={(seatSize ?? 0.3) / 0.3}
          quality={quality}
          animate={animate}
          showLabel={mode !== 'seat' && !fromSeat}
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
      {realista ? (
        <>
          <Gradas seats={seats} m={metro} seatSize={seatSize ?? 0.3} />
          <Butacas
            seats={seats}
            m={metro}
            selectedIds={marcados}
            heatBySeat={heatBySeat}
            onToggleSeat={onToggleSeat}
            onHoverSeat={onHoverSeat}
            focusIds={focusIds}
            dimAmount={dimAmount}
            look={{
              taken: theme.materials.taken,
              selected: theme.materials.selected,
              dimTo: theme.materials.dimTo,
            }}
            tapiz={stageKind === 'field' ? 'azul' : 'vino'}
            tela={aspecto?.seat}
            oscura={realista && stageKind !== 'field'}
            vivo={!fromSeat}
            rebote={
              realista && stageKind !== 'field' && (fromSeat || penumbraDeConcierto)
                ? {
                    x: stagePose?.x ?? 0,
                    z: stagePose?.z ?? stageZ,
                    r: Math.max(bounds0.rx, bounds0.rz) * (fromSeat ? 1.15 : 1.0),
                  }
                : null
            }
            penumbra={penumbraDeConcierto}
            capaDirecta={capaDirecta}
            quality={quality}
          />
          <Publico
            butacas={publicoVisible}
            m={metro}
            borroso={fromSeat}
            sala={
              luminancia(theme.background) < 0.3
                ? penumbraDeConcierto
                  ? // En un concierto con pista la gente sentada queda en la misma penumbra que la pista.
                    0.85
                  : tipoRecinto === 'arena'
                    ? 1.55 // un partido: con la luz de transmisión
                    : 0.62
                : 0.95
            }
            contorno={stageKind === 'field' ? '#fff3dc' : '#4dadff'}
            foco={focoPublico}
            escenario={
              penumbraDeConcierto
                ? {
                    x: stagePose?.x ?? 0,
                    z: stagePose?.z ?? stageZ,
                    r: Math.max(bounds0.rx, bounds0.rz),
                  }
                : null
            }
            animar={animate}
          />
        </>
      ) : (
        <InstancedSeats
          seats={seats}
          selectedIds={selectedIds}
          heatBySeat={heatBySeat}
          onToggleSeat={onToggleSeat}
          onHoverSeat={onHoverSeat}
          seatSize={seatSize}
          phones={concertMood}
          focusIds={focusIds}
          dimAmount={dimAmount}
          look={{
            taken: theme.materials.taken,
            selected: theme.materials.selected,
            dimTo: theme.materials.dimTo,
          }}
        />
      )}
      {onPickSeat ? <SeatPicker seats={seats} onPick={onPickSeat} /> : null}
      <SelectedMarkers
        seats={seats}
        selectedIds={marcados}
        seatSize={seatSize}
        aLaVista={etiquetasSobreButacas}
      />
      {etiquetasZona && mode !== 'seat' && !fromSeat ? (
        realista ? (
          <EtiquetasHtml
            seats={seats}
            distanciaRef={overview.adentro ? overview.eye[1] / 0.75 : overview.distance}
            escenario={
              stagePose && !overview.adentro
                ? {
                    x: stagePose.x,
                    // El letrero flota sobre el escenario (sobre su armadura) o sobre la cancha, no encima de lo que se quiere ver.
                    y:
                      stageKind === 'field'
                        ? stagePose.y + (stagePose.height ?? 0.2) + (pistaDeTierra ? 1 : 14) * metro
                        : pantallaEnMundo
                          ? pantallaEnMundo.arriba + 1.4 * metro
                          : (stagePose.height ?? 0.2) + 0.5 * metro,
                    z: stagePose.z,
                  }
                : null
            }
            textoEscenario={
              pistaDeTierra ? 'Pista' : stageKind === 'field' ? 'Cancha' : 'Escenario'
            }
            protegido={pistaDeTierra ? null : zonaEscenario}
            porColor={etiquetasSobreButacas}
            elegidas={etiquetasSobreButacas ? marcados : undefined}
            zonas={letrerosDeZona}
          />
        ) : (
          <SectionNameLabels
            seats={seats}
            seatSize={seatSize}
            zonas={letrerosDeZona}
            focoX={stagePose?.x}
            focoZ={stagePose?.z}
          />
        )
      ) : null}
      {hacesPista ? <HacesPista {...hacesPista} metro={metro} /> : null}
      {realista ? (
        <TrazaCamara
          gente={vendidas}
          butacas={venueSeats}
          techo={techoRealista(bounds0, metro)}
          metro={metro}
        />
      ) : null}
      {aireLibre ? (
        <Exterior cx={bounds0.cx} cz={bounds0.cz} rx={bounds0.rx} rz={bounds0.rz} metro={metro} />
      ) : null}
      {aireLibre && aspecto?.tent ? (
        <Lona b={bounds0} giro={stagePose?.rotation ?? 0} color={aspecto.tent} metro={metro} />
      ) : null}
      {aspecto?.arcade && orilla && stagePose ? (
        <Arqueria
          x={stagePose.x}
          z={stagePose.z}
          radio={orilla.radio}
          piso={orilla.alto}
          color={aspecto.arcade}
        />
      ) : null}
      {radioRuedo > 0 && stagePose ? (
        <Ruedo x={stagePose.x} z={stagePose.z} radio={radioRuedo} metro={metro} />
      ) : null}
      {colocadas && puestos && gaZonesVistas && toWorld ? (
        <LugaresZona
          zonas={gaZonesVistas}
          colocadas={colocadas}
          lugares={puestos}
          aMundo={toWorld}
          ocupado={theme.materials.taken}
          vivo={realista}
          colorOcupacion={occupancyMode ? occupancyColor : undefined}
          onPickZone={onPickGaZone}
        />
      ) : null}
      {gaZonesVistas && gaZonesVistas.length > 0 && toWorld ? (
        <StandingCrowd
          lugares={puestos}
          enGrada={enGrada}
          pisoTierra={radioRuedo > 0}
          zones={gaZonesVistas}
          toWorld={toWorld}
          unit={(seatSize ?? 0.3) / 0.3}
          stage={stagePose ? { x: stagePose.x, z: stagePose.z } : { x: 0, z: stageZ }}
          maxPeople={
            pistaDeAdorno
              ? ligero
                ? 600
                : quality === 'low'
                  ? 2200
                  : 5000
              : ligero
                ? fromSeat
                  ? 1800
                  : 600
                : quality === 'low'
                  ? 1500
                  : quality === 'medium'
                    ? 4000
                    : 6000
          }
          ambiente={pistaDeAdorno}
          realista={realista}
          occupancyColor={occupancyMode ? occupancyColor : undefined}
          // Sentado en la butaca no se elige zona: el piso es piso y no una mancha del color del precio.
          pisoDeZona={pisoDeZona && !fromSeat}
          desdeButaca={fromSeat}
          phones={concertMood}
          onPickZone={onPickGaZone}
        />
      ) : null}
      {/* Sombra de contacto: vuelve a dibujar TODA la escena en una textura cada cuadro (el doble de llamadas y de triángulos). En el dibujo
          realista no hace falta: la sala está a oscuras, el piso lo tapan las gradas y la luz de cada cosa ya viene horneada. */}
      {quality !== 'high' && !ligero && !realista && (
        <ContactShadows position={[0, 0, 0]} opacity={0.5} scale={30} blur={2.6} far={14} />
      )}
      {ligero ? null : (
        <SceneEffects
          quality={quality}
          effects={isNightEffects(theme.effects) ? undefined : theme.effects}
        />
      )}
      <Demanda
        activo={ligero}
        senal={`${mode}|${cameraCommand?.token ?? ''}|${cameraShot?.key ?? ''}|${turnToken}|${focusIds?.size ?? 0}|${selectedIds.size}`}
      />
      <ApagarFuera activo={ligero} />
      {alCambiarDensidad && <DensidadAdaptativa activo={ligero} alCambiar={alCambiarDensidad} />}

      {/* Reflejos sin descargar nada: antes el preset «city» bajaba un HDR de GitHub en cada visita
          (y si no llegaba, la escena se quedaba en blanco). Luces de estudio hechas aquí. */}
      {ligero ? null : realista ? (
        <EntornoRecinto
          stage={{ x: stagePose?.x ?? 0, y: stagePose?.height ?? 0.2, z: stagePose?.z ?? stageZ }}
          radio={Math.max(bounds0.rx, bounds0.rz)}
          noche={luminancia(theme.background) < 0.3}
          intensidad={0.16}
        />
      ) : (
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
      )}

      {commandPose ? (
        <ShotCamera
          key={commandPose.shot.key}
          target={commandPose.shot.eye}
          lookAt={commandPose.shot.lookAt}
          fov={commandPose.shot.fov}
          durationMs={commandPose.flight}
          look={commandPose.pose.look}
          turnToken={turnToken}
          onUserInteract={onUserInteract}
          from={frozen.current?.from}
          reduceMotion={reduceMotion}
          onArrived={arrived}
          minOrbitDistance={Math.max(1.2, 4 * commandPose.unit)}
          realista={realista}
          metro={metro}
          respaldoDeFrente={respaldoDeFrente}
          pantalla3d={pantallaEnMundo}
        />
      ) : mode === 'seat' && selectedSeat ? (
        <ShotCamera
          key={`seat-${selectedSeat.x}-${selectedSeat.y}-${selectedSeat.z}`}
          target={selectedSeat}
          lookAt={seatLookAt}
          fov={firstPersonFov}
          look="first"
          turnToken={turnToken}
          onUserInteract={onUserInteract}
          realista={realista}
          metro={metro}
          respaldoDeFrente={respaldoDeFrente}
          pantalla3d={pantallaEnMundo}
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
          realista={realista}
          metro={metro}
          respaldoDeFrente={respaldoDeFrente}
          pantalla3d={pantallaEnMundo}
        />
      ) : (
        <>
          <PerspectiveCamera
            makeDefault
            position={overview.eye}
            fov={overview.fov}
            near={realista ? 0.012 : undefined}
            far={realista ? 160 : undefined}
          />
          <ConstrainedOrbit
            target={overview.target}
            distance={overview.distance}
            autoOrbit={autoOrbit && !overview.adentro}
            onUserInteract={onUserInteract}
            realista={realista}
            limite={bounds0}
            adentro={overview.adentro ? techoRealista(bounds0, metro) : undefined}
          />
          {/* Vista general de una sala: las verticales (la pantalla, los telones) se ven rectas, no en trapecio. */}
          {realista && overview.adentro ? <CorreccionVertical /> : null}
        </>
      )}
    </>
  );
}

/** El color de una zona como tela de butaca: el mismo tono de la lista de precios, más hondo para que la luz de la sala no lo deslave. */
function tapizDeZona(crudo: string): string {
  const c = new THREE.Color(crudo);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(0.55, hsl.s * 1.15), Math.min(0.4, hsl.l * 0.58));
  // La luz cálida de la sala se come el azul: el turquesa salía verde y el lila, rosa. Se le devuelve antes de pintar.
  c.g = Math.min(1, c.g * 1.08);
  c.b = Math.min(1, c.b * 1.6);
  return `#${c.getHexString()}`;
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
  cameraCommand = null,
  giroInicial = true,
  onCameraArrive,
  focus = null,
  hide,
  sceneTheme,
  reducedMotion,
  onPickZoneSeat,
  realista: realistaProp = false,
  ligero = false,
  pantalla,
  categoria,
  publicoAmbiente,
  publicoModo,
  rotuloEjemplo = true,
  onVistaEjemplo,
  etiquetasZona = true,
  onSinMemoria,
  onListo,
  etiquetasSobreButacas,
  zonasDeColor = false,
  aireLibre = false,
  aspecto,
}: Venue3DViewerProps) {
  // El ligero manda: sin el dibujo realista (que cuesta más) ni sus efectos.
  const realista = realistaProp && !ligero;
  // Aviso si el navegador le quita la GPU (al desmontar, react-three-fiber ya suelta el contexto).
  const avisoMemoria = useRef(onSinMemoria);
  avisoMemoria.current = onSinMemoria;
  // Al cambiar a «Plano» el visor se desmonta y suelta el contexto a propósito: eso no es falta de memoria.
  const [dprLigero, setDprLigero] = useState(1);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  const [hover, setHover] = useState<LaidOutSeat | null>(null);
  const [vistaEjemplo, setVistaEjemplo] = useState(false);
  const avisoEjemplo = useRef({ fn: onVistaEjemplo, antes: false });
  avisoEjemplo.current.fn = onVistaEjemplo;
  useEffect(() => {
    if (avisoEjemplo.current.antes === vistaEjemplo) return;
    avisoEjemplo.current.antes = vistaEjemplo;
    avisoEjemplo.current.fn?.(vistaEjemplo);
  }, [vistaEjemplo]);
  const [autoOrbit, setAutoOrbit] = useState(giroInicial);
  const [quality, setQuality] = useState<RenderQuality>('medium');
  const [animate, setAnimate] = useState(true);
  const theme = sceneTheme ?? SCENE_THEME_NIGHT;
  // Movimiento reducido: lo que pide el llamador y, si no pide nada, lo que pide el sistema (como siempre).
  const reduceMotion = reducedMotion ?? prefersReducedMotion();
  useEffect(() => {
    setQuality(qualityProp ?? detectQuality(!chrome || height < 360));
    setAnimate(!(reducedMotion ?? prefersReducedMotion()));
  }, [chrome, height, qualityProp, reducedMotion]);
  // Pedir menos movimiento apaga también el giro automático; y una orden de cámara es la persona (o la app) tomando el mando.
  useEffect(() => {
    if (reducedMotion === true || cameraCommand) setAutoOrbit(false);
  }, [reducedMotion, cameraCommand]);
  // Si el mismo toque eligió una pista de pie, esa ya avisó: el aviso de la butaca más cercana no se repite.
  const gaPickedAt = useRef(0);
  const pickGaZone = (z: GaZone3D) => {
    gaPickedAt.current = performance.now();
    onPickGaZone?.(z);
  };
  const pickZoneSeat = onPickZoneSeat
    ? (id: string) => {
        if (performance.now() - gaPickedAt.current < 250) return;
        onPickZoneSeat(id);
      }
    : undefined;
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

  // Plano solo de pie: sin butacas no hay de dónde medir; se mide con el contorno de las zonas (puntos que no se dibujan).
  const soloDePie = seats.length === 0 && Boolean(gaZones?.length);
  // Planos sin butaca numerada: un cuadrito por lugar, según el cupo. Solo cambia con el contorno, no con lo vendido.
  const contornos = JSON.stringify(
    soloDePie ? (gaZones ?? []).map((z) => [z.id, z.points, z.capacity, z.levelId]) : null
  );
  const colocadasTodas = useMemo(() => {
    const zs = JSON.parse(contornos) as [string, [number, number][], number, string?][] | null;
    if (!zs || !stage) return null;
    return lugaresDeZonas(
      zs.map(([id, points, capacity, levelId]) => ({
        id,
        points,
        capacity,
        levelId: levelId ?? undefined,
      })),
      stage,
      alturasDeNiveles(levelsProp)
    );
    // El escenario y los niveles llegan como objeto nuevo en cada render: se comparan por valor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contornos, JSON.stringify(stage), JSON.stringify(levelsProp)]);
  const layout = useMemo(() => {
    const base: BowlSeat[] = soloDePie ? anclasDePistas(gaZones ?? []) : seats;
    const enriched: BowlSeat[] = base.map((s, i) => ({
      ...s,
      // Tono sobrio sobre --ink; conserva el matiz de la zona del mapa 2D.
      color:
        theme.materials.zoneTone === 'pure'
          ? s.color || sectionColor(s.section || String(i))
          : toneZoneColor(s.color || sectionColor(s.section || String(i))),
    }));
    const colocado = layoutSeatsAuto(enriched, {
      mode: 'published',
      stage,
      aisles: aislesProp,
      obstacles: obstaclesProp,
      stairs: stairsProp,
      exits: exitsProp,
      furniture: furnitureProp,
      focusPoints: focusPointsProp,
    });
    if (soloDePie) {
      colocado.plates = [];
      // Los puntos de medir suben a lo más alto de su grada: así la cámara y el tamaño del recinto cuentan con ella.
      const escala = mapToWorldFromSeats(colocado.seats)?.scale ?? 0;
      const topes = (colocadasTodas ?? []).map((z) => ({
        id: `ancla-${z.id}-`,
        y: (z.filas.at(-1)?.alto ?? 0) * escala,
      }));
      colocado.seats = colocado.seats.map((s) => {
        const y = topes.find((t) => s.id.startsWith(t.id))?.y ?? 0;
        return y > 0 ? { ...s, py: y + PROJECTION_FLOOR } : s;
      });
    }
    if (!realista) return colocado;
    // La proyección sube todo 0.16 sobre el piso (una base de la maqueta): en el dibujo realista el piso de la sala queda en 0.
    return {
      ...colocado,
      seats: colocado.seats.map((s) =>
        s.decorative ? s : { ...s, py: Math.max(0, s.py - PROJECTION_FLOOR) }
      ),
    };
  }, [
    realista,
    seats,
    soloDePie,
    colocadasTodas,
    gaZones,
    stage,
    aislesProp,
    obstaclesProp,
    stairsProp,
    exitsProp,
    furnitureProp,
    focusPointsProp,
    theme.materials.zoneTone,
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
  // Realista: ojos de una persona sentada a 1.20 m sobre su escalón (la butaca real mide ≈ 0.5 m de paso).
  const metro = seatSize / 0.5;
  const eyeHeight = realista ? 1.2 * metro : Math.min(1.2, Math.max(0.12, seatSize * 3.6));

  const laidOut = useMemo(() => {
    if (soloDePie) return [];
    if (levelFilter === 'ALL') return laidOutAll;
    return laidOutAll.filter((s) => !s.levelId || s.levelId === levelFilter);
  }, [laidOutAll, levelFilter, soloDePie]);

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

  // Color de zona tal cual viene del mapa (el del plano 2D), por asiento.
  const colorZonaPorId = useMemo(() => {
    const m = new Map<string, string>();
    seats.forEach((s, i) => m.set(s.id, s.color || sectionColor(s.section || String(i))));
    return m;
  }, [seats]);
  // Con más de un color de zona, «Precio» pinta cada zona con su color (como el 2D); con uno solo no diría nada y queda la escala de calor.
  const precioPorZona = realista && new Set(colorZonaPorId.values()).size > 1;

  const priceHeatBySeat = useMemo(() => {
    if (heatMode !== 'price' || !priceRange) return null;
    const heatBySeat = new Map<string, string>();
    if (precioPorZona) {
      const vivo = zonasVivas(colorZonaPorId.values());
      for (const s of laidOut) {
        if (s.decorative) continue;
        if (s.status === 'blocked' || s.visibility?.blocked) heatBySeat.set(s.id, CAPA_BLOQUEADO);
        else if (s.status === 'sold' || s.status === 'held') heatBySeat.set(s.id, CAPA_OCUPADO);
        else {
          const crudo = colorZonaPorId.get(s.id) ?? BT.textTertiary;
          heatBySeat.set(s.id, vivo.get(crudo) ?? crudo);
        }
      }
      return heatBySeat.size ? heatBySeat : null;
    }
    for (const s of laidOut) {
      if (s.decorative) continue;
      if (typeof s.price !== 'number' || !Number.isFinite(s.price)) continue;
      heatBySeat.set(
        s.id,
        toneHeatColor(priceHeatColor(s.price, priceRange.min, priceRange.max)) ?? BT.textTertiary
      );
    }
    return heatBySeat.size ? heatBySeat : null;
  }, [heatMode, laidOut, priceRange, precioPorZona, colorZonaPorId]);

  // Vista general con cada zona de su color (sin capa puesta y sin estar sentado).
  const pintarZonas =
    zonasDeColor &&
    precioPorZona &&
    heatMode === 'off' &&
    mode !== 'seat' &&
    cameraCommand?.kind !== 'seatView';
  const zonasBySeat = useMemo(() => {
    if (!pintarZonas) return null;
    const color = new Map<string, string>();
    const tapices = new Map<string, string>();
    for (const crudo of colorZonaPorId.values())
      if (!tapices.has(crudo)) tapices.set(crudo, tapizDeZona(crudo));
    for (const s of laidOut) {
      if (s.decorative) continue;
      if (s.status === 'blocked' || s.visibility?.blocked) color.set(s.id, CAPA_BLOQUEADO);
      else if (s.status === 'sold' || s.status === 'held') color.set(s.id, CAPA_OCUPADO);
      else {
        const crudo = colorZonaPorId.get(s.id) ?? BT.textTertiary;
        color.set(s.id, tapices.get(crudo) ?? crudo);
      }
    }
    return color;
  }, [pintarZonas, laidOut, colorZonaPorId]);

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
    if (realista) {
      // Como el plano 2D: libre en champaña y ocupado apagado (el degradado por sección no decía nada: todo amarillo).
      for (const s of laidOut) {
        if (s.decorative) continue;
        heat.set(
          s.id,
          s.status === 'blocked' || s.visibility?.blocked
            ? CAPA_BLOQUEADO
            : s.status === 'sold' || s.status === 'held'
              ? CAPA_OCUPADO
              : LIBRE_CHAMPANA
        );
      }
      return heat;
    }
    for (const s of laidOut) {
      if (s.decorative || !s.section) continue;
      const o = occupancy.bySection.get(s.section);
      if (o && o.total > 0) heat.set(s.id, occupancyColor(o.taken / o.total));
    }
    return heat;
  }, [heatMode, laidOut, occupancy, realista]);

  const toWorld = useMemo(() => mapToWorldFromSeats(laidOutAll), [laidOutAll]);

  const heatBySeat =
    heatMode === 'view'
      ? sightlineMeta?.heatBySeat
      : heatMode === 'price'
        ? priceHeatBySeat
        : heatMode === 'occupancy'
          ? occupancyHeatBySeat
          : zonasBySeat;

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
  // Pistas de pie: con una zona enfocada, las otras se funden hacia el color de «apagado» (igual que las butacas).
  const gaZonesShown = useMemo(() => {
    const base =
      levelFilter === 'ALL'
        ? gaZones
        : gaZones?.filter((z) => !z.levelId || z.levelId === levelFilter);
    if (!focus || !base) return base;
    const amount = focus.amount ?? 0.78;
    const enfocadas = focus.gaZoneIds;
    return base.map((z) =>
      enfocadas?.has(z.id) || !/^#[0-9a-f]{6}$/i.test(z.color ?? BT.gold)
        ? z
        : { ...z, color: mixHex(z.color ?? BT.gold, theme.materials.dimTo, amount) }
    );
  }, [gaZones, levelFilter, focus, theme.materials.dimTo]);

  const colocadas = useMemo(() => {
    if (!colocadasTodas || levelFilter === 'ALL') return colocadasTodas;
    const visibles = new Set((gaZonesShown ?? []).map((z) => z.id));
    return colocadasTodas.filter((z) => visibles.has(z.id));
  }, [colocadasTodas, levelFilter, gaZonesShown]);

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
                aria-pressed={levelFilter === 'ALL'}
                onClick={() => setLevelFilter('ALL')}
              >
                Todos
              </button>
              {levels.map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  className={levelFilter === lv.id ? styles.levelActive : styles.levelBtn}
                  aria-pressed={levelFilter === lv.id}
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
              <span>{textoPrecio(priceRange.min)}</span>
              <div className={styles.heatScale} style={heatScale(PRICE_HEAT_STOPS)} />
              <span>{textoPrecio(priceRange.max)}</span>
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
          frameloop={ligero ? 'demand' : 'always'}
          shadows={!realista && !ligero && quality !== 'low'}
          dpr={ligero ? dprLigero : realista ? [1, 3] : quality === 'high' ? [1, 2] : [1, 1.5]}
          camera={realista ? { fov: 40, near: 0.012, far: 160, position: [0, 6, 10] } : undefined}
          onCreated={({ gl: renderer }) => {
            const lienzo = renderer.domElement;
            const perdido = (ev: Event) => {
              ev.preventDefault();
              // Se decide después del desmontaje: si el lienzo ya salió de la página, lo soltamos nosotros.
              setTimeout(() => {
                if (montado.current && lienzo.isConnected) avisoMemoria.current?.();
              }, 0);
            };
            lienzo.addEventListener('webglcontextlost', perdido, { once: true });
          }}
          gl={{
            antialias: realista,
            alpha: false,
            powerPreference: ligero ? 'low-power' : 'high-performance',
            toneMapping:
              realista && quality !== 'high' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping,
            toneMappingExposure: realista ? (luminancia(theme.background) < 0.3 ? 1.15 : 0.95) : 1,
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
            autoOrbit={autoOrbit && selectedIds.length === 0 && !ligero}
            onUserInteract={() => setAutoOrbit(false)}
            cameraShot={cameraShot}
            firstPersonFov={firstPersonFov}
            seatSize={seatSize}
            quality={quality}
            animate={animate && !ligero}
            ligero={ligero}
            alCambiarDensidad={setDprLigero}
            venueSeats={laidOutAll}
            gaZones={gaZonesShown}
            toWorld={toWorld}
            occupancyMode={heatMode === 'occupancy'}
            capaDirecta={
              realista &&
              (heatMode === 'occupancy' ||
                (heatMode === 'price' && precioPorZona) ||
                zonasBySeat !== null)
            }
            // A cielo abierto y con su aspecto real también en el dibujo ligero del teléfono: sin esto se le dibujaba la pared de una sala.
            aireLibre={aireLibre}
            aspecto={aspecto}
            pisoDeZona={zonasBySeat !== null}
            stageKind={stage?.kind}
            soloDePie={soloDePie}
            colocadas={colocadas}
            ruedoDeTierra={stage?.kind !== 'field' && stage?.surface === 'dirt'}
            pistaDeTierra={stage?.kind === 'field' && stage.surface === 'dirt'}
            onPickGaZone={pickGaZone}
            turnToken={turnToken}
            phoneFraming={phoneFraming}
            cameraCommand={cameraCommand}
            onCameraArrive={onCameraArrive}
            focusIds={focus?.seatIds ?? null}
            dimAmount={focus ? (focus.amount ?? 0.78) : 0}
            hide={hide}
            theme={theme}
            reduceMotion={reduceMotion}
            eyeHeight={eyeHeight}
            stageLook={seatLookAt}
            onPickSeat={pickZoneSeat}
            realista={realista}
            pantalla={pantalla}
            categoria={categoria}
            publicoAmbiente={publicoAmbiente}
            publicoModo={publicoModo}
            onEjemplo={setVistaEjemplo}
            etiquetasZona={etiquetasZona}
            etiquetasSobreButacas={etiquetasSobreButacas}
          />
          {onListo ? <AvisaListo onListo={onListo} /> : null}
        </Canvas>

        {/* Es un <div>: la página de las apps esconde los <span> del visor sin «chrome». */}
        {vistaEjemplo && rotuloEjemplo ? (
          <div role="note" data-rotulo="ejemplo" style={ROTULO_EJEMPLO}>
            Vista de ejemplo
          </div>
        ) : null}

        {selectedIds.length > 0 && !etiquetasSobreButacas && (
          <span className={styles.selBadge}>{selectedIds.length} elegidos</span>
        )}

        {hover && !hover.decorative && (
          <div className={styles.tooltip}>
            <strong>{hover.label || 'Asiento'}</strong>
            <span>
              {hover.section || 'Zona'}
              {typeof hover.price === 'number' && hover.price > 0
                ? ` · ${textoPrecio(hover.price, currency)}`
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
            {onToggleSeat && (
              <em>
                {textoAccion(
                  window.matchMedia('(pointer: coarse)').matches,
                  selectedSet.has(hover.id)
                )}
              </em>
            )}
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
                  ? realista
                    ? { background: LIBRE_CHAMPANA }
                    : heatScale(OCC_HEAT_STOPS)
                  : heatMode === 'view'
                    ? heatScale(VIEW_HEAT_STOPS)
                    : heatMode === 'price'
                      ? precioPorZona
                        ? zoneSwatch(sections.map((s) => s.color))
                        : heatScale(PRICE_HEAT_STOPS)
                      : zoneSwatch(sections.map((s) => s.color))
              }
            />
            {heatMode === 'occupancy'
              ? realista
                ? 'Libre'
                : 'Zona · por ocupación'
              : heatMode === 'view'
                ? 'Libre · por vista'
                : heatMode === 'price'
                  ? precioPorZona
                    ? 'Libre · color de su zona (precio)'
                    : 'Libre · por precio'
                  : 'Libre (color de su zona)'}
          </li>
          {onToggleSeat && (
            <li>
              <i className={styles.legSel} /> Elegido
            </li>
          )}
          {(heatMode === 'off' ||
            ((heatMode === 'occupancy' || (heatMode === 'price' && precioPorZona)) &&
              realista)) && (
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
