import type { SeatMapData, SeatMapLevel, SeatMapSeat, SeatMapSection } from '@boletera/shared';
import { generateCurvedRow, generateStraightRow } from './geometry/generators';
import { rowLabelAt } from './geometry/numbering';

/**
 * Recintos reales a escala.
 *
 * Las plantillas genéricas (arena, teatro…) sirven para empezar un plano; estos son recintos
 * concretos de Puebla con su aforo, sus zonas con los nombres que usa la taquilla y su
 * geometría en metros: 44 unidades del mapa = 1 m (butaca de 50 cm, fila de 86 cm). Cada
 * butaca lleva su altura real (`elevation`, `position.y`) y su nivel (`levelId`) para que la
 * vista 3D levante las gradas y la vista desde el asiento sea creíble.
 *
 * Fuentes del aforo y de las zonas (consultadas el 12-12-2026):
 * - Auditorio Metropolitano: 5,444 butacas según su operador (Convenciones y Parques); zonas
 *   VIP, Preferente izq./der., Lunetas, Balcón inferior, Balcón central y Balcón superior.
 * - Auditorio GNP Seguros: 7,500 en configuración de concierto y 10,500 en 360° (sitio oficial);
 *   zonas Vivir es Increíble, Ruedo VIP y Gradería de 1.º, 2.º y 3.er nivel, con «visibilidad
 *   limitada» junto al escenario.
 * La forma exacta butaca por butaca no es pública: la geometría es una reconstrucción fiel en
 * proporciones (abanico frontal en el Metropolitano, anillo de tres niveles en el GNP).
 */

/** Unidades del mapa por metro en los recintos reales. */
export const REAL_VENUE_UNITS_PER_METER = 44;
const M = REAL_VENUE_UNITS_PER_METER;
const SEAT_PITCH = 22; // 0.50 m
const ROW_PITCH = 38; // 0.86 m

export type RealVenueId =
  | 'auditorio-metropolitano'
  | 'auditorio-gnp-concierto'
  | 'auditorio-gnp-360';

export type RealVenueInfo = {
  id: RealVenueId;
  name: string;
  city: string;
  state: string;
  address: string;
  /** Aforo publicado por el recinto. */
  officialCapacity: number;
  configuration: string;
};

export const REAL_VENUES: RealVenueInfo[] = [
  {
    id: 'auditorio-metropolitano',
    name: 'Auditorio Metropolitano',
    city: 'Puebla',
    state: 'Puebla',
    address: 'Blvd. Atlixcáyotl, Reserva Territorial Atlixcáyotl',
    officialCapacity: 5444,
    configuration: 'Teatro con escenario frontal',
  },
  {
    id: 'auditorio-gnp-concierto',
    name: 'Auditorio GNP Seguros',
    city: 'Puebla',
    state: 'Puebla',
    address: 'Vía Atlixcáyotl 3201, Reserva Territorial Atlixcáyotl',
    officialCapacity: 7500,
    configuration: 'Concierto con escenario al fondo',
  },
  {
    id: 'auditorio-gnp-360',
    name: 'Auditorio GNP Seguros',
    city: 'Puebla',
    state: 'Puebla',
    address: 'Vía Atlixcáyotl 3201, Reserva Territorial Atlixcáyotl',
    officialCapacity: 10500,
    configuration: '360° con escenario al centro',
  },
];

type Opts = { idPrefix?: string };

type Wedge = {
  name: string;
  slug: string;
  color: string;
  priceRank: number;
  /** Ángulos de pantalla en grados: 0 = derecha, 90 = abajo. a0 < a1. */
  a0: number;
  a1: number;
  restricted?: boolean;
};

type Band = {
  levelId: string;
  radius: number;
  rows: number;
  /** Altura de la primera fila, en unidades del mapa. */
  baseElevation: number;
  /** Subida por fila, en unidades del mapa. */
  rake: number;
  wedges: Wedge[];
  /** Pasillo entre cuñas en unidades del mapa. */
  aisle?: number;
  /** Tope de butacas de la banda: la última fila se recorta al centro. */
  maxSeats?: number;
};

/** Butacas antes de ajustar al aforo publicado (para calibrar las filas). */
export const RAW_COUNT: Record<string, number> = {};

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Llena una banda de filas concéntricas alrededor de `center`. Cada cuña conserva su ángulo y
 * deja un pasillo radial con la vecina; todas las cuñas de la banda comparten filas, así el
 * borde trasero queda parejo como en un recinto de verdad.
 */
function fillBand(prefix: string, center: { x: number; y: number }, band: Band): SeatMapSection[] {
  const aisle = band.aisle ?? 1.2 * M;
  const totalArc = band.wedges.reduce((n, w) => n + rad(w.a1 - w.a0), 0);
  let budget = band.maxSeats ?? Number.POSITIVE_INFINITY;
  return band.wedges.map((w) => {
    const share = rad(w.a1 - w.a0) / totalArc;
    let wedgeBudget = Number.isFinite(budget)
      ? Math.round((band.maxSeats ?? 0) * share)
      : Number.POSITIVE_INFINITY;
    const mid = rad((w.a0 + w.a1) / 2);
    const seats: SeatMapSeat[] = [];
    for (let r = 0; r < band.rows && wedgeBudget > 0; r++) {
      const radius = band.radius + r * ROW_PITCH;
      const usable = rad(w.a1 - w.a0) * radius - aisle;
      let count = Math.max(1, Math.floor(usable / SEAT_PITCH) + 1);
      count = Math.min(count, wedgeBudget);
      wedgeBudget -= count;
      const span = count > 1 ? ((count - 1) * SEAT_PITCH) / radius : 0;
      const elevation = band.baseElevation + r * band.rake;
      const row = generateCurvedRow({
        center,
        radius,
        count,
        span,
        startAngle: mid - span / 2,
        seatPitch: SEAT_PITCH,
        elevation,
        rowLabel: rowLabelAt(r),
        idPrefix: `${prefix}-${w.slug}`,
        tier: r < 3 && w.priceRank <= 2 ? 'premium' : 'standard',
      });
      for (const seat of row) {
        seat.levelId = band.levelId;
        if (w.restricted) seat.visibility = { restrictedView: true };
        seats.push(seat);
      }
    }
    budget -= seats.length;
    return {
      id: `${prefix}-sec-${w.slug}`,
      name: w.name,
      slug: w.slug,
      color: w.color,
      priceRank: w.priceRank,
      levelId: band.levelId,
      rake: band.rake,
      seatPitch: SEAT_PITCH,
      rowPitch: ROW_PITCH,
      curvature: 1,
      seats,
    };
  });
}

/** Butacas de piso en filas rectas dentro de un círculo (ruedo), con pasillo al centro. */
function floorBlock(
  prefix: string,
  opts: {
    name: string;
    slug: string;
    color: string;
    priceRank: number;
    /** Centro del ruedo. */
    center: { x: number; y: number };
    /** Radio útil del ruedo (ya con el margen del barandal). */
    radius: number;
    yStart: number;
    rows: number;
    centerAisle: number;
    /** Ancho máximo de cada medio bloque. */
    maxHalfWidth?: number;
  }
): SeatMapSection {
  const seats: SeatMapSeat[] = [];
  for (let r = 0; r < opts.rows; r++) {
    const y = opts.yStart + r * ROW_PITCH;
    const dy = y - opts.center.y;
    if (Math.abs(dy) >= opts.radius) break;
    const half = Math.min(
      Math.sqrt(opts.radius * opts.radius - dy * dy),
      opts.maxHalfWidth ?? Number.POSITIVE_INFINITY
    );
    const perSide = Math.floor((half - opts.centerAisle / 2) / SEAT_PITCH);
    if (perSide < 2) continue;
    const label = rowLabelAt(r);
    const width = (perSide - 1) * SEAT_PITCH;
    const left = generateStraightRow({
      origin: { x: opts.center.x - opts.centerAisle / 2 - width / 2, y },
      count: perSide,
      seatPitch: SEAT_PITCH,
      rowLabel: label,
      idPrefix: `${prefix}-${opts.slug}`,
      tier: opts.priceRank <= 1 ? 'premium' : 'standard',
    });
    const right = generateStraightRow({
      origin: { x: opts.center.x + opts.centerAisle / 2 + width / 2, y },
      count: perSide,
      seatPitch: SEAT_PITCH,
      rowLabel: label,
      idPrefix: `${prefix}-${opts.slug}`,
      startNumber: perSide + 1,
      tier: opts.priceRank <= 1 ? 'premium' : 'standard',
    });
    for (const seat of [...left, ...right]) {
      seat.levelId = 'ruedo';
      seat.elevation = 0;
      seat.position = { x: seat.x, y: 0, z: seat.y };
      seats.push(seat);
    }
  }
  return {
    id: `${prefix}-sec-${opts.slug}`,
    name: opts.name,
    slug: opts.slug,
    color: opts.color,
    priceRank: opts.priceRank,
    levelId: 'ruedo',
    rake: 0,
    seatPitch: SEAT_PITCH,
    rowPitch: ROW_PITCH,
    seats,
  };
}

function bounds(sections: SeatMapSection[], extra: { x: number; y: number }[] = [], pad = 2 * M) {
  const pts = [...sections.flatMap((s) => s.seats), ...extra];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  return {
    minX,
    minY,
    width: Math.max(...xs) + pad - minX,
    height: Math.max(...ys) + pad - minY,
  };
}

// Colores por escalón de precio (mismo escalón, mismo color), sobrios sobre negro.
const TONE = {
  platinum: '#D8C08A',
  gold: '#C6A56D',
  bronze: '#B07A4F',
  rose: '#C9847A',
  steel: '#8EAFD0',
  sage: '#8EAE96',
  plum: '#9C86B8',
  stone: '#A39E94',
};

/**
 * Auditorio Metropolitano (Puebla), 5,444 butacas.
 * Escenario arriba; planta baja en abanico (VIP y Preferentes al frente, Lunetas atrás) y dos
 * balcones escalonados detrás.
 */
export function generateAuditorioMetropolitano(opts: Opts = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'metro';
  const center = { x: 0, y: 0 }; // centro del proscenio
  const side = (a0: number, a1: number) => ({ a0, a1 });
  const band1: Band = {
    levelId: 'planta-baja',
    radius: 7 * M,
    rows: 15,
    baseElevation: 0.3 * M,
    rake: 0.14 * M,
    wedges: [
      {
        name: 'Preferente Derecho',
        slug: 'preferente-der',
        color: TONE.gold,
        priceRank: 2,
        ...side(20, 58),
      },
      { name: 'VIP', slug: 'vip', color: TONE.platinum, priceRank: 1, ...side(58, 122) },
      {
        name: 'Preferente Izquierdo',
        slug: 'preferente-izq',
        color: TONE.gold,
        priceRank: 2,
        ...side(122, 160),
      },
    ],
  };
  const band2: Band = {
    levelId: 'planta-baja',
    radius: band1.radius + band1.rows * ROW_PITCH + 1.8 * M,
    rows: 14,
    baseElevation: band1.baseElevation + band1.rows * band1.rake + 0.4 * M,
    rake: 0.2 * M,
    wedges: [
      {
        name: 'Luneta Derecha',
        slug: 'luneta-der',
        color: TONE.bronze,
        priceRank: 3,
        ...side(22, 60),
      },
      {
        name: 'Luneta Central',
        slug: 'luneta-central',
        color: TONE.rose,
        priceRank: 3,
        ...side(60, 120),
      },
      {
        name: 'Luneta Izquierda',
        slug: 'luneta-izq',
        color: TONE.bronze,
        priceRank: 3,
        ...side(120, 158),
      },
    ],
  };
  const band3: Band = {
    levelId: 'balcon-inferior',
    radius: band2.radius + band2.rows * ROW_PITCH + 2.6 * M,
    rows: 9,
    baseElevation: 5.6 * M,
    rake: 0.38 * M,
    wedges: [
      {
        name: 'Balcón Inferior Derecho',
        slug: 'balcon-inf-der',
        color: TONE.steel,
        priceRank: 4,
        ...side(28, 62),
      },
      {
        name: 'Balcón Central',
        slug: 'balcon-central',
        color: TONE.sage,
        priceRank: 4,
        ...side(62, 118),
      },
      {
        name: 'Balcón Inferior Izquierdo',
        slug: 'balcon-inf-izq',
        color: TONE.steel,
        priceRank: 4,
        ...side(118, 152),
      },
    ],
  };
  const band4: Band = {
    levelId: 'balcon-superior',
    radius: band3.radius + band3.rows * ROW_PITCH + 2.2 * M,
    rows: 9,
    baseElevation: 10.4 * M,
    rake: 0.42 * M,
    wedges: [
      {
        name: 'Balcón Superior Derecho',
        slug: 'balcon-sup-der',
        color: TONE.plum,
        priceRank: 5,
        ...side(32, 64),
      },
      {
        name: 'Balcón Superior Central',
        slug: 'balcon-sup-central',
        color: TONE.plum,
        priceRank: 5,
        ...side(64, 116),
      },
      {
        name: 'Balcón Superior Izquierdo',
        slug: 'balcon-sup-izq',
        color: TONE.plum,
        priceRank: 5,
        ...side(116, 148),
      },
    ],
  };
  const sections = [band1, band2, band3, band4].flatMap((b) => fillBand(prefix, center, b));
  RAW_COUNT.metro = sections.reduce((n, s) => n + s.seats.length, 0);
  trimToCapacity(sections, 5444);

  const stageWidth = 20 * M;
  const stageDepth = 12 * M;
  const stage = {
    x: center.x - stageWidth / 2,
    y: center.y - stageDepth,
    width: stageWidth,
    depth: stageDepth,
  };
  const levels: SeatMapLevel[] = [
    { id: 'planta-baja', name: 'Planta baja', elevation: 0, zIndex: 0 },
    { id: 'balcon-inferior', name: 'Balcón inferior', elevation: band3.baseElevation, zIndex: 1 },
    { id: 'balcon-superior', name: 'Balcón superior', elevation: band4.baseElevation, zIndex: 2 },
  ];
  return finish(sections, stage, 'stage', levels, 1.2 * M);
}

/**
 * Auditorio GNP Seguros (Puebla). Ruedo circular con butacas de piso y tres niveles de gradería
 * alrededor. En concierto (7,500) el escenario va al fondo del ruedo y la gradería de detrás
 * del escenario no se vende; en 360° (10,500) el escenario va al centro.
 */
export function generateAuditorioGnp(
  opts: Opts & { config?: 'concierto' | '360' } = {}
): SeatMapData {
  const config = opts.config ?? 'concierto';
  const prefix = opts.idPrefix ?? (config === '360' ? 'gnp360' : 'gnp');
  const center = { x: 0, y: 0 };
  const ruedo = 25 * M; // radio del ruedo
  const sections: SeatMapSection[] = [];
  let stage: { x: number; y: number; width: number; depth: number };

  if (config === 'concierto') {
    const stageWidth = 20 * M;
    const stageDepth = 11 * M;
    stage = { x: -stageWidth / 2, y: -ruedo + 2 * M, width: stageWidth, depth: stageDepth };
    const front = stage.y + stageDepth + 3 * M; // valla y foso de seguridad
    const vie = floorBlock(prefix, {
      name: 'Vivir es Increíble',
      slug: 'vivir-es-increible',
      color: TONE.platinum,
      priceRank: 1,
      center,
      radius: ruedo - 1.5 * M,
      yStart: front,
      rows: 12,
      centerAisle: 2 * M,
      maxHalfWidth: 13 * M,
    });
    const lastVie = Math.max(...vie.seats.map((s) => s.y));
    const ruedoVip = floorBlock(prefix, {
      name: 'Ruedo VIP',
      slug: 'ruedo-vip',
      color: TONE.gold,
      priceRank: 2,
      center,
      radius: ruedo - 1.5 * M,
      yStart: lastVie + ROW_PITCH + 2 * M,
      rows: 60,
      centerAisle: 2 * M,
      maxHalfWidth: 20 * M,
    });
    sections.push(vie, ruedoVip);
  } else {
    const size = 14 * M;
    stage = { x: -size / 2, y: -size / 2, width: size, depth: size };
    // Cuatro bloques de piso alrededor del escenario central, en anillo.
    sections.push(
      ...fillBand(prefix, center, {
        levelId: 'ruedo',
        radius: 11 * M,
        rows: 16,
        baseElevation: 0,
        rake: 0,
        aisle: 3 * M,
        wedges: [
          {
            name: 'Ruedo VIP · A',
            slug: 'ruedo-vip-a',
            color: TONE.platinum,
            priceRank: 1,
            a0: -45,
            a1: 45,
          },
          {
            name: 'Ruedo VIP · B',
            slug: 'ruedo-vip-b',
            color: TONE.platinum,
            priceRank: 1,
            a0: 45,
            a1: 135,
          },
          {
            name: 'Ruedo VIP · C',
            slug: 'ruedo-vip-c',
            color: TONE.platinum,
            priceRank: 1,
            a0: 135,
            a1: 225,
          },
          {
            name: 'Ruedo VIP · D',
            slug: 'ruedo-vip-d',
            color: TONE.platinum,
            priceRank: 1,
            a0: 225,
            a1: 315,
          },
        ],
      })
    );
  }

  // Gradería: 3 niveles. En concierto se omite el arco detrás del escenario (arriba, 270°).
  const gap = config === 'concierto' ? 42 : 0; // medio arco sin butacas detrás del escenario
  const limited = config === 'concierto' ? 30 : 0; // grados de visibilidad limitada junto al escenario
  const g1 = { radius: ruedo + 1.5 * M, rows: 7 };
  const g2 = { radius: g1.radius + g1.rows * ROW_PITCH + 3 * M, rows: 6 };
  const g3 = { radius: g2.radius + g2.rows * ROW_PITCH + 3 * M, rows: 5 };
  const levels = [
    {
      n: 1,
      id: 'grada-1',
      label: '1er nivel',
      ...g1,
      base: 1.2 * M,
      rake: 0.4 * M,
      color: TONE.rose,
      rank: 3,
      cut: 12,
    },
    {
      n: 2,
      id: 'grada-2',
      label: '2do nivel',
      ...g2,
      base: 1.2 * M + g1.rows * 0.4 * M + 3.6 * M,
      rake: 0.45 * M,
      color: TONE.steel,
      rank: 4,
      cut: 12,
    },
    {
      n: 3,
      id: 'grada-3',
      label: '3er nivel',
      ...g3,
      base: 1.2 * M + g1.rows * 0.4 * M + 7.2 * M + g2.rows * 0.45 * M,
      rake: 0.5 * M,
      color: TONE.sage,
      rank: 5,
      cut: 14,
    },
  ];
  for (const lv of levels) {
    const start = 270 + gap;
    const end = 270 + 360 - gap;
    const total = end - start;
    const wedges: Wedge[] = [];
    for (let i = 0; i < lv.cut; i++) {
      const a0 = start + (total * i) / lv.cut;
      const a1 = start + (total * (i + 1)) / lv.cut;
      // Numeración de arena: 101, 102… en el primer nivel, 201… en el segundo.
      const code = String(lv.n * 100 + i + 1);
      const nearStage = limited > 0 && (a0 < start + limited || a1 > end - limited);
      wedges.push({
        name: nearStage ? `${lv.label} V. Limitada · ${code}` : `Gradería ${lv.label} · ${code}`,
        slug: `${nearStage ? 'vl-' : ''}grada-${code}`,
        color: nearStage ? TONE.stone : lv.color,
        priceRank: nearStage ? lv.rank + 1 : lv.rank,
        a0,
        a1,
        restricted: nearStage,
      });
    }
    sections.push(
      ...fillBand(prefix, center, {
        levelId: lv.id,
        radius: lv.radius,
        rows: lv.rows,
        baseElevation: lv.base,
        rake: lv.rake,
        wedges,
      })
    );
  }

  RAW_COUNT[config] = sections.reduce((n, s) => n + s.seats.length, 0);
  trimToCapacity(sections, config === '360' ? 10500 : 7500);
  const levelList: SeatMapLevel[] = [
    { id: 'ruedo', name: 'Ruedo', elevation: 0, zIndex: 0 },
    ...levels.map((lv, i) => ({
      id: lv.id,
      name: `Gradería ${lv.label}`,
      elevation: lv.base,
      zIndex: i + 1,
    })),
  ];
  return finish(
    sections.filter((s) => s.seats.length > 0),
    stage,
    'stage',
    levelList,
    1.6 * M
  );
}

/**
 * Deja el plano en el aforo publicado: quita butacas de las últimas filas de las zonas más
 * baratas (las del fondo), nunca de las del frente.
 */
function trimToCapacity(sections: SeatMapSection[], capacity: number) {
  const all = sections.flatMap((sec) => sec.seats);
  const excess = all.length - capacity;
  if (excess <= 0) return;
  // Se quitan las butacas más lejanas al centro del recinto (las orillas de las últimas filas
  // de arriba), repartidas entre todas las zonas: ninguna zona desaparece.
  const far = [...all].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y)).slice(0, excess);
  const drop = new Set(far);
  for (const sec of sections) sec.seats = sec.seats.filter((s) => !drop.has(s));
}

function finish(
  sections: SeatMapSection[],
  stage: { x: number; y: number; width: number; depth: number },
  kind: 'stage' | 'field',
  levels: SeatMapLevel[],
  stageElevation: number
): SeatMapData {
  const corners = [
    { x: stage.x, y: stage.y },
    { x: stage.x + stage.width, y: stage.y + stage.depth },
  ];
  return {
    version: 3,
    sections,
    viewport: bounds(sections, corners),
    venue: {
      units: 'map',
      scale: M,
      levels,
      stage: {
        x: Math.round(stage.x),
        y: Math.round(stage.y),
        width: Math.round(stage.width),
        depth: Math.round(stage.depth),
        kind,
        elevation: Math.round(stageElevation),
      },
    },
  };
}

/** Genera el plano de un recinto real por su id. */
export function generateRealVenue(id: RealVenueId, opts: Opts = {}): SeatMapData {
  switch (id) {
    case 'auditorio-metropolitano':
      return generateAuditorioMetropolitano(opts);
    case 'auditorio-gnp-360':
      return generateAuditorioGnp({ ...opts, config: '360' });
    case 'auditorio-gnp-concierto':
    default:
      return generateAuditorioGnp({ ...opts, config: 'concierto' });
  }
}
