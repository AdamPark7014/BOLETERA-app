/**
 * Mandos aditivos del visor 3D (v1.2 del puente móvil): matemática pura, sin three ni React, para probarla con `node --test`.
 *
 * Nada de lo de aquí cambia lo que el visor dibuja hoy: son valores que el llamador pide (cámara a una zona, escena clara, etc.)
 * y, sin pedirlos, el visor se ve igual que siempre (`SCENE_THEME_NIGHT` trae los números que antes estaban escritos en la escena).
 */

export type P3 = { x: number; y: number; z: number };

const DEG = Math.PI / 180;

// ───────────────────────── cámara ─────────────────────────

/** A dónde se manda la cámara. `venue` = el recinto completo, `zone` = una zona, `seat` = un asiento visto de fuera, `seatView` = desde el asiento. */
export type Venue3DCameraKind = 'venue' | 'zone' | 'seat' | 'seatView';

export interface Venue3DCameraCommand {
  /** Cambia con cada orden: aunque el destino sea el mismo, la cámara vuela de nuevo. */
  token: number;
  kind: Venue3DCameraKind;
  /** `seat` y `seatView`: id del asiento. */
  seatId?: string;
  /** `zone`: los asientos de la zona (ids) y/o sus pistas de pie (ids de `gaZones`). */
  seatIds?: string[];
  gaZoneIds?: string[];
  /** `zone`: `oblique` (por omisión, desde el lado del escenario, en diagonal), `top` (cenital) o `stage` (desde atrás de esos lugares, con el escenario al fondo). */
  angle?: 'oblique' | 'top' | 'stage';
  /** Duración del vuelo en ms (por omisión 900; con movimiento reducido siempre 0). */
  durationMs?: number;
  /** Cuánto subir el motivo en el cuadro, 0–0.4 (fracción del alto): deja sitio a la hoja de abajo. Por omisión 0. */
  lift?: number;
}

export interface CameraPose {
  eye: P3;
  lookAt: P3;
  fov: number;
  /** `first` = ojo humano que mira alrededor (desde un asiento); `orbit` = gira y acerca alrededor del punto que mira. */
  look: 'first' | 'orbit';
}

export const DEFAULT_FLIGHT_MS = 900;
export const SEAT_FLIGHT_MS = 1200;
/** `SeatViewCamera` sube el ojo esta altura sobre la `eye` que se le da (así se calculó siempre): los destinos de cámara la descuentan. */
export const EYE_COMPENSATION = 1.2;

function norm2(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z);
  return l > 1e-6 ? [x / l, z / l] : [0, 1];
}

/**
 * Cámara a una zona: encuadra sus asientos (el 95 % más cercano a su centro, para que una butaca suelta no la aleje).
 * `oblique`: del lado del escenario, a ~38° de elevación, mirando la zona de frente (las butacas miran al escenario, así se les ve
 * la cara). `top`: casi vertical, con el escenario hacia arriba del cuadro. La distancia sale del campo de visión y del ancho del
 * cuadro (un teléfono vertical es angosto: se aleja más que una laptop).
 */
export function zoneFrame(
  points: readonly P3[],
  o: {
    stage: { x: number; z: number };
    aspect: number;
    fov: number;
    angle?: 'oblique' | 'top' | 'stage';
    unit?: number;
    /** Lado mayor del recinto: la cámara nunca se aleja más de ~1.6 veces esto. */
    span?: number;
    /** Dibujo realista: más alto y de lado (casi perpendicular al escenario), para ver la zona y el escenario juntos y sin su armadura cruzando el cuadro. Con ese ángulo, sentarse después es girar 90°, no 180°. */
    realista?: boolean;
  }
): CameraPose | null {
  if (points.length === 0) return null;
  const n = points.length;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
    cz += p.z;
  }
  cx /= n;
  cy /= n;
  cz /= n;
  const unit = Math.max(0.1, o.unit ?? 1);
  const dist = points.map((p) => Math.hypot(p.x - cx, p.z - cz)).sort((a, b) => a - b);
  const radius = Math.max(dist[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0, 1.5 * unit);
  const top = o.angle === 'top';
  const v = (o.fov * DEG) / 2;
  const tanV = Math.tan(v);
  const tanH = tanV * Math.max(0.3, o.aspect);
  const needed = Math.max((radius * 1.2) / tanH, (radius * (top ? 1.2 : 1.0)) / tanV);
  const span = o.span && o.span > 0 ? o.span : 40;
  const d = Math.min(Math.max(needed, 5 * unit), Math.max(span * 1.6, 8 * unit));
  const [ux, uz] = norm2(o.stage.x - cx, o.stage.z - cz);
  if (o.angle === 'stage') {
    // Lugares abajo al centro y escenario arriba: se entiende de un vistazo dónde quedas y qué tan lejos. En un cuadro
    // angosto (teléfono) la cámara se aleja un poco para que el escenario quepa a lo ancho.
    const lejos = Math.max(Math.hypot(o.stage.x - cx, o.stage.z - cz), span * 0.22, 5 * unit);
    const atras = lejos * (o.aspect < 0.8 ? 0.75 : 0.6);
    return {
      eye: { x: cx - ux * atras, y: cy + atras, z: cz - uz * atras },
      lookAt: { x: cx + ux * lejos * 0.32, y: cy * 0.75, z: cz + uz * lejos * 0.32 },
      fov: 44,
      look: 'orbit',
    };
  }
  const lookAt: P3 = { x: cx, y: cy + 0.2 * unit, z: cz };
  if (top) {
    // Un pequeño corrimiento hacia el lado contrario al escenario: así «arriba del cuadro» queda hacia el escenario y no hay un
    // «arriba» indefinido con la cámara perfectamente vertical.
    const off = d * 0.1;
    return {
      eye: { x: cx - ux * off, y: cy + d * 0.99, z: cz - uz * off },
      lookAt,
      fov: o.fov,
      look: 'orbit',
    };
  }
  const elevation = (o.realista ? 56 : 38) * DEG;
  // Realista: de lado, a unos 60° del eje con el escenario (hacia el lado más abierto de la sala).
  const yaw = o.realista ? (cx >= 0 ? -1 : 1) * 62 * DEG : 0;
  const rx = ux * Math.cos(yaw) - uz * Math.sin(yaw);
  const rz = ux * Math.sin(yaw) + uz * Math.cos(yaw);
  return {
    eye: {
      x: cx + rx * d * Math.cos(elevation),
      y: cy + d * Math.sin(elevation),
      z: cz + rz * d * Math.cos(elevation),
    },
    lookAt,
    fov: o.fov,
    look: 'orbit',
  };
}

/** Cámara a un asiento visto de fuera: del lado del escenario, a ~30° de elevación, a unos 5 m (18 butacas) de distancia. */
export function seatFrame(
  seat: P3,
  o: { stage: { x: number; z: number }; fov?: number; seatSize?: number }
): CameraPose {
  const size = Math.max(0.03, o.seatSize ?? 0.3);
  const d = 18 * size;
  const [ux, uz] = norm2(o.stage.x - seat.x, o.stage.z - seat.z);
  const e = 30 * DEG;
  return {
    eye: {
      x: seat.x + ux * d * Math.cos(e),
      y: seat.y + d * Math.sin(e),
      z: seat.z + uz * d * Math.cos(e),
    },
    lookAt: { x: seat.x, y: seat.y + 0.3 * size, z: seat.z },
    fov: o.fov ?? 40,
    look: 'orbit',
  };
}

/**
 * Sube al motivo en el cuadro `frac` del alto (0–0.4) apuntando la cámara un poco más abajo, sin mover el ojo. Sirve para dejar libre
 * la parte de abajo del cuadro (la hoja de la app) sin que el recinto quede escondido tras ella.
 */
export function liftPose(pose: CameraPose, frac: number): CameraPose {
  const f = Math.min(0.4, Math.max(0, frac));
  if (f === 0) return pose;
  const fx = pose.lookAt.x - pose.eye.x;
  const fy = pose.lookAt.y - pose.eye.y;
  const fz = pose.lookAt.z - pose.eye.z;
  const len = Math.hypot(fx, fy, fz);
  if (len < 1e-6) return pose;
  const [dx, dy, dz] = [fx / len, fy / len, fz / len];
  // derecha = adelante × arriba(0,1,0); arriba de pantalla = derecha × adelante
  let rx = dy * 0 - dz * 1;
  let ry = dz * 0 - dx * 0;
  let rz = dx * 1 - dy * 0;
  const rl = Math.hypot(rx, ry, rz);
  if (rl < 1e-6) return pose; // mirando recto hacia abajo o arriba: sin «arriba de pantalla» definido
  rx /= rl;
  ry /= rl;
  rz /= rl;
  const ux = ry * dz - rz * dy;
  const uy = rz * dx - rx * dz;
  const uz = rx * dy - ry * dx;
  const shift = f * 2 * len * Math.tan((pose.fov * DEG) / 2);
  return {
    ...pose,
    lookAt: {
      x: pose.lookAt.x - ux * shift,
      y: pose.lookAt.y - uy * shift,
      z: pose.lookAt.z - uz * shift,
    },
  };
}

// ───────────────────────── tocar una zona ─────────────────────────

/**
 * Qué tan cerca (px) del toque cae el punto de pantalla más próximo. `xs`/`ys` son las coordenadas de pantalla de cada candidato;
 * `ok[i] = 0` lo descarta (detrás de la cámara). Devuelve el índice o −1 si ninguno cae dentro de `radio`. Se prefiere el más cercano
 * al dedo; con empate, el primero.
 */
export function nearestOnScreen(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  ok: ArrayLike<number>,
  px: number,
  py: number,
  radio: number
): number {
  let best = -1;
  let bestD = Infinity;
  const limite = radio * radio;
  for (let i = 0; i < xs.length; i++) {
    if (!ok[i]) continue;
    const dx = xs[i]! - px;
    const dy = ys[i]! - py;
    const d2 = dx * dx + dy * dy;
    if (d2 <= limite && d2 < bestD) {
      bestD = d2;
      best = i;
    }
  }
  return best;
}

// ───────────────────────── cancha: qué se oculta ─────────────────────────

/** Lo que cruza la vista y se puede quitar de la cancha (todo apagado por omisión: el visor dibuja lo de siempre). */
export interface Venue3DHide {
  /** El poste que sube del marcador central. */
  mast?: boolean;
  /** El marcador central completo (cuatro pantallas, caja y aro de luz) y su poste. */
  scoreboard?: boolean;
  /** El aro (con su tablero y poste) del lado más cercano a la cámara. */
  nearHoop?: boolean;
}

/**
 * Cuál aro es el «cercano»: el del lado de la cancha donde está la cámara. `localZ` es la z de la cámara en el sistema de la cancha
 * (largo = z). Con la cámara casi en la línea de medio campo (`|localZ| < banda`) se queda el lado de antes: así el aro no parpadea
 * al girar la vista por el centro.
 */
export function nearHoopSide(localZ: number, previous: -1 | 1 | 0, band = 0.5): -1 | 1 {
  if (Math.abs(localZ) < band && previous !== 0) return previous;
  return localZ < 0 ? -1 : 1;
}

// ───────────────────────── tema de la escena ─────────────────────────

/** Valores de la escena (fondo, luz, materiales, efectos). Sin pedirlo, el visor usa `SCENE_THEME_NIGHT`: los de siempre. */
export interface Venue3DSceneTheme {
  /** Color del fondo y de la niebla lejana. */
  background: string;
  fog: { color: string; near: number; far: number } | null;
  light: {
    /** Luz ambiente en la vista general y desde un asiento (que lleva más relleno). */
    ambient: number;
    ambientSeat: number;
    sun: { color: string; intensity: number; shadows: boolean };
    fill: { color: string; intensity: number };
    hemisphere: {
      sky: string;
      ground: string;
      groundSeat: string;
      intensity: number;
      intensitySeat: number;
    };
    /** Los focos cálidos colgados sobre las gradas. */
    houseLights: boolean;
  };
  materials: {
    /** Color del piso del edificio; `null` lo quita. */
    floor: string | null;
    /** Color del muro con paneles; `null` quita muro y cinta LED. */
    wall: string | null;
    /** El techo con armaduras y lámparas (se ve desde dentro). */
    roof: boolean;
    /** Color de lo ocupado, de lo elegido y hacia dónde se apagan las zonas no enfocadas. */
    taken: string;
    selected: string;
    dimTo: string;
    /** `night` baja el color de cada zona a un tono sobrio (como siempre); `pure` lo respeta tal cual (metales claros u oscuros). */
    zoneTone: 'night' | 'pure';
  };
  effects: {
    bloom: boolean;
    vignette: boolean;
    /** Oclusión ambiental (solo calidad alta) y tono fílmico. */
    ao: boolean;
    filmicTone: boolean;
  };
}

/** Lo de siempre: los mismos números que estaban escritos en `Scene`, `SceneEffects` y `VenueArchitecture`. */
export const SCENE_THEME_NIGHT: Venue3DSceneTheme = {
  background: '#0a0a0d',
  fog: { color: '#0d0c11', near: 26, far: 70 },
  light: {
    ambient: 0.78,
    ambientSeat: 1.08,
    sun: { color: '#ffe9cc', intensity: 1.9, shadows: true },
    fill: { color: '#9fb4ff', intensity: 0.65 },
    hemisphere: {
      sky: '#fff4e0',
      ground: '#16151a',
      groundSeat: '#2a2730',
      intensity: 0.85,
      intensitySeat: 1.2,
    },
    houseLights: true,
  },
  materials: {
    floor: '#18171b',
    wall: '#9a96a0',
    roof: true,
    taken: '#4a4a50',
    selected: '#C6A56D',
    dimTo: '#1B1B1F',
    zoneTone: 'night',
  },
  effects: { bloom: true, vignette: true, ao: true, filmicTone: true },
};

/**
 * Escena clara («papel»): fondo marfil, luz de día con sombra suave, sin muro, techo ni cinta LED, ocupado en gris tibio y lo no
 * enfocado que se funde hacia el papel. Los colores de cada zona se respetan tal cual (`zoneTone: 'pure'`) para metales como
 * Bronce, Plata, Oro y Platino; sin brillo, viñeta ni tono fílmico (con ellos el blanco del papel sale gris).
 */
export const SCENE_THEME_PAPER: Venue3DSceneTheme = {
  background: '#F6F3EC',
  fog: { color: '#F6F3EC', near: 70, far: 190 },
  light: {
    ambient: 0.55,
    ambientSeat: 0.7,
    sun: { color: '#fff6e6', intensity: 2.4, shadows: true },
    fill: { color: '#dfe6f5', intensity: 0.35 },
    hemisphere: {
      sky: '#ffffff',
      ground: '#d9d3c6',
      groundSeat: '#d9d3c6',
      intensity: 1.0,
      intensitySeat: 1.1,
    },
    houseLights: false,
  },
  materials: {
    floor: '#ECE8DE',
    wall: null,
    roof: false,
    taken: '#C4BEB1',
    selected: '#C9A063',
    dimTo: '#F6F3EC',
    zoneTone: 'pure',
  },
  effects: { bloom: false, vignette: false, ao: true, filmicTone: false },
};

/** Lo que el llamador puede cambiar de la escena: cualquier parte, el resto queda como la base. */
export type Venue3DSceneThemeInput = {
  background?: string;
  fog?: Venue3DSceneTheme['fog'];
  light?: {
    ambient?: number;
    ambientSeat?: number;
    sun?: Partial<Venue3DSceneTheme['light']['sun']>;
    fill?: Partial<Venue3DSceneTheme['light']['fill']>;
    hemisphere?: Partial<Venue3DSceneTheme['light']['hemisphere']>;
    houseLights?: boolean;
  };
  materials?: Partial<Venue3DSceneTheme['materials']>;
  effects?: Partial<Venue3DSceneTheme['effects']>;
};

const HEX = /^#[0-9a-f]{6}$/i;

function color(valor: unknown, porOmision: string): string {
  return typeof valor === 'string' && HEX.test(valor) ? valor : porOmision;
}

function numero(valor: unknown, porOmision: number, min: number, max: number): number {
  return typeof valor === 'number' && Number.isFinite(valor)
    ? Math.min(max, Math.max(min, valor))
    : porOmision;
}

function logico(valor: unknown, porOmision: boolean): boolean {
  return typeof valor === 'boolean' ? valor : porOmision;
}

/**
 * Une un tema pedido con su base (`SCENE_THEME_NIGHT` por omisión), validando cada valor: un color que no es `#RRGGBB` o un número
 * fuera de rango se cambia por el de la base, nunca rompe la escena. `fog: null` quita la niebla; `floor: null`, el piso.
 */
export function resolveSceneTheme(
  input?: Venue3DSceneThemeInput | null,
  base: Venue3DSceneTheme = SCENE_THEME_NIGHT
): Venue3DSceneTheme {
  if (!input) return base;
  const l = input.light ?? {};
  const m = input.materials ?? {};
  const e = input.effects ?? {};
  const niebla =
    input.fog === null
      ? null
      : input.fog
        ? {
            color: color(input.fog.color, base.fog?.color ?? base.background),
            near: numero(input.fog.near, base.fog?.near ?? 26, 0, 1000),
            far: numero(input.fog.far, base.fog?.far ?? 70, 1, 2000),
          }
        : base.fog;
  const piso =
    m.floor === null
      ? null
      : m.floor === undefined
        ? base.materials.floor
        : color(m.floor, base.materials.floor ?? '#18171b');
  const muro =
    m.wall === null
      ? null
      : m.wall === undefined
        ? base.materials.wall
        : color(m.wall, base.materials.wall ?? '#9a96a0');
  return {
    background: color(input.background, base.background),
    fog: niebla && niebla.far <= niebla.near ? { ...niebla, far: niebla.near + 1 } : niebla,
    light: {
      ambient: numero(l.ambient, base.light.ambient, 0, 10),
      ambientSeat: numero(l.ambientSeat, base.light.ambientSeat, 0, 10),
      sun: {
        color: color(l.sun?.color, base.light.sun.color),
        intensity: numero(l.sun?.intensity, base.light.sun.intensity, 0, 20),
        shadows: logico(l.sun?.shadows, base.light.sun.shadows),
      },
      fill: {
        color: color(l.fill?.color, base.light.fill.color),
        intensity: numero(l.fill?.intensity, base.light.fill.intensity, 0, 20),
      },
      hemisphere: {
        sky: color(l.hemisphere?.sky, base.light.hemisphere.sky),
        ground: color(l.hemisphere?.ground, base.light.hemisphere.ground),
        groundSeat: color(l.hemisphere?.groundSeat, base.light.hemisphere.groundSeat),
        intensity: numero(l.hemisphere?.intensity, base.light.hemisphere.intensity, 0, 10),
        intensitySeat: numero(
          l.hemisphere?.intensitySeat,
          base.light.hemisphere.intensitySeat,
          0,
          10
        ),
      },
      houseLights: logico(l.houseLights, base.light.houseLights),
    },
    materials: {
      floor: piso,
      wall: muro,
      roof: logico(m.roof, base.materials.roof),
      taken: color(m.taken, base.materials.taken),
      selected: color(m.selected, base.materials.selected),
      dimTo: color(m.dimTo, base.materials.dimTo),
      zoneTone:
        m.zoneTone === 'pure' || m.zoneTone === 'night' ? m.zoneTone : base.materials.zoneTone,
    },
    effects: {
      bloom: logico(e.bloom, base.effects.bloom),
      vignette: logico(e.vignette, base.effects.vignette),
      ao: logico(e.ao, base.effects.ao),
      filmicTone: logico(e.filmicTone, base.effects.filmicTone),
    },
  };
}

/** Mezcla `a` hacia `b` (t = 0 → a, t = 1 → b). Colores `#RRGGBB`. */
export function mixHex(a: string, b: string, t: number): string {
  const f = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = f(a);
  const y = f(b);
  const k = Math.min(1, Math.max(0, t));
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * k)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}
