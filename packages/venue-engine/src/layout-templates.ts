import type { SeatMapBlock, SeatMapData, SeatMapSeat, SeatMapSection } from '@boletera/shared';
import { generateBlock, generateCurvedRow, generateStraightRow } from './geometry/generators';
import { rowLabelAt, type NumberingConvention } from './geometry/numbering';

export type LayoutTemplateId = 'arena' | 'theater' | 'stadium' | 'festival';

export type TemplateOptions = {
  capacity?: number;
  sectionCount?: number;
  /** Stable id prefix so reseed can be deterministic */
  idPrefix?: string;
  /** Convención de numeración del recinto (pares/impares, letras sin I ni O, …) */
  numbering?: NumberingConvention;
};

/**
 * Reparte un aforo objetivo en una parrilla de filas × butacas.
 *
 * Las plantillas tenían filas y columnas fijas (el estadio, 5×20 y 10×6), así
 * que pedir 45.000 butacas devolvía 300: `capacity` solo recortaba, nunca
 * expandía. Aquí se deriva la parrilla del aforo, manteniendo una proporción
 * de gradería creíble (más ancha que profunda).
 */
export function gridForCapacity(
  capacity: number,
  opts: { aspect?: number; maxRows?: number; minCols?: number } = {}
): { rows: number; cols: number } {
  const aspect = opts.aspect ?? 3.2; // butacas por fila ÷ filas
  const maxRows = opts.maxRows ?? 60;
  const minCols = opts.minCols ?? 4;
  const target = Math.max(1, Math.floor(capacity));

  let rows = Math.max(1, Math.round(Math.sqrt(target / aspect)));
  rows = Math.min(rows, maxRows);
  let cols = Math.max(minCols, Math.ceil(target / rows));

  // Con aforos muy grandes se prefiere crecer en filas antes que hacer
  // graderías de 400 butacas de ancho, que no existen.
  const MAX_COLS = 80;
  if (cols > MAX_COLS) {
    cols = MAX_COLS;
    rows = Math.min(maxRows * 4, Math.ceil(target / cols));
  }
  return { rows, cols };
}

function seatId(prefix: string, sec: string, row: string, n: number) {
  return `${prefix}-${sec}-${row}-${n}`;
}

function viewportFromSections(
  sections: SeatMapSection[],
  pad = 48
): NonNullable<SeatMapData['viewport']> {
  const xs = sections.flatMap((s) => s.seats.map((seat) => seat.x));
  const ys = sections.flatMap((s) => s.seats.map((seat) => seat.y));
  if (!xs.length) return { minX: 0, minY: 0, width: 900, height: 600 };
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const maxX = Math.max(...xs) + pad;
  const maxY = Math.max(...ys) + pad;
  return { minX, minY, width: Math.max(maxX - minX, 200), height: Math.max(maxY - minY, 200) };
}

type StageSpec = { x: number; y: number; width: number; depth: number; kind?: 'stage' | 'field' };

/**
 * Empaqueta secciones y escenario. Con `stage` explícito (arena, estadio) se respeta su
 * posición; sin él, el escenario va arriba del todo, centrado sobre las butacas, y el
 * encuadre lo incluye siempre (antes podía quedar fuera del viewport).
 */
/** Escalón de precio por nombre de zona, para las plantillas que no lo fijan (1 = la más cara). */
const RANK_BY_NAME: [RegExp, number][] = [
  [/^(vip|palco)/i, 1],
  [/^(luneta|preferente)/i, 2],
  [/^(platea|pista)/i, 3],
  [/^(lateral|tribuna|balc|cabecera)/i, 4],
];

function pack(sections: SeatMapSection[], stage?: StageSpec | number): SeatMapData {
  for (const section of sections) {
    if (section.priceRank) continue;
    const hit = RANK_BY_NAME.find(([re]) => re.test(section.name));
    if (hit) section.priceRank = hit[1];
  }
  const seatViewport = viewportFromSections(sections);
  const xs = sections.flatMap((s) => s.seats.map((seat) => seat.x));
  let spec: StageSpec;
  if (typeof stage === 'object') {
    spec = stage;
  } else {
    const cx =
      stage ??
      (xs.length
        ? (Math.min(...xs) + Math.max(...xs)) / 2
        : (seatViewport.minX ?? 0) + seatViewport.width / 2);
    const width = Math.min(320, Math.max(220, seatViewport.width * 0.36));
    const seatTop = sections.flatMap((s) => s.seats.map((seat) => seat.y));
    const top = seatTop.length ? Math.min(...seatTop) : 0;
    // Siempre por encima de la primera fila, con aire: antes se encimaba con ella.
    spec = { x: cx - width / 2, y: top - 36 - 34, width, depth: 36 };
  }
  const pad = 48;
  const minX = Math.min(seatViewport.minX ?? 0, spec.x - pad);
  const minY = Math.min(seatViewport.minY ?? 0, spec.y - pad);
  const maxX = Math.max((seatViewport.minX ?? 0) + seatViewport.width, spec.x + spec.width + pad);
  const maxY = Math.max((seatViewport.minY ?? 0) + seatViewport.height, spec.y + spec.depth + pad);
  return {
    version: 3,
    sections,
    viewport: { minX, minY, width: maxX - minX, height: maxY - minY },
    venue: {
      units: 'map',
      scale: 1,
      stage: {
        x: Math.round(spec.x),
        y: Math.round(spec.y),
        width: Math.round(spec.width),
        depth: Math.round(spec.depth),
        kind: spec.kind ?? 'stage',
        elevation: 40,
      },
    },
  };
}

function withIds(seats: SeatMapSeat[], prefix: string, slug: string): SeatMapSeat[] {
  return seats.map((s, i) => {
    const row = s.row ?? 'A';
    const num = Number(String(s.label).split('-').pop()) || i + 1;
    return {
      ...s,
      id: seatId(prefix, slug, row, num),
    };
  });
}

/**
 * Arena de concierto: escenario arriba y gradas en abanico frente a él.
 *
 * Las filas son arcos concéntricos alrededor del centro del escenario, abiertos hacia abajo,
 * así que cada butaca mira al escenario (antes el abanico se abría hacia arriba y daba la
 * espalda al escenario). Sin aplastar en Y: con `yScale` el paso real entre butacas bajaba en
 * los costados y se encimaban. Cada fila de atrás es más larga (más butacas), y la última
 * fila incompleta se centra en su cuña en vez de estirarse.
 */
export function generateArenaTemplate(opts: TemplateOptions = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'arena';
  const capacity = opts.capacity ?? 240;
  const numbering = opts.numbering;
  // Con aforos grandes se abren más cuñas en vez de estirar las existentes.
  const autoSections = Math.max(4, Math.min(24, Math.round(capacity / 2000)));
  const sectionCount = Math.max(2, opts.sectionCount ?? (capacity > 2000 ? autoSections : 4));
  const palette = [
    { name: 'Lateral Izq', slug: 'lateral-izq', color: '#5b9fd4' },
    { name: 'Preferente', slug: 'preferente', color: '#c45c6a' },
    { name: 'Platea', slug: 'platea', color: '#c4a35a' },
    { name: 'Lateral Der', slug: 'lateral-der', color: '#5a9e78' },
    { name: 'General', slug: 'general', color: '#7a8fd4' },
    { name: 'Mezzanine', slug: 'mezzanine', color: '#b87a9a' },
  ];
  const seatPitch = 22;
  const rowPitch = 26;
  const rake = 14;
  const cx = 450;
  const cy = 120; // borde frontal del escenario
  // La pista (butacas de piso frente al escenario) llena el hueco de la herradura:
  // sin ella el centro quedaba vacío y las gradas del fondo lejos de todo.
  const floorCapacity = Math.round(capacity * 0.2);
  const floor = gridForCapacity(floorCapacity, { aspect: 2.6, minCols: 6 });
  const floorGap = 44; // del escenario a la primera fila de pista
  const floorWidth = (floor.cols - 1) * seatPitch;
  const floorDepth = (floor.rows - 1) * rowPitch;
  const innerRadius = Math.max(
    150 + Math.min(260, sectionCount * 10),
    Math.hypot(floorWidth / 2 + seatPitch, floorGap + floorDepth) + 56
  );
  // Abanico de 170°: las laterales llegan casi a la altura del escenario, como una herradura.
  const span = (Math.PI * 170) / 180;
  const aisle = seatPitch * 1.6; // pasillo entre cuñas, en unidades del mapa (no en ángulo)
  const bowlCapacity = capacity - floor.rows * floor.cols;
  const perSection = Math.floor(bowlCapacity / sectionCount);
  // Escalón de precio por cuña: las centrales valen más que las laterales.
  const rankFor = (s: number) => {
    const fromCenter = Math.abs(s - (sectionCount - 1) / 2) / Math.max(1, (sectionCount - 1) / 2);
    return 2 + Math.round(fromCenter * 2);
  };

  const floorSeats: SeatMapSeat[] = [];
  for (let r = 0; r < floor.rows; r++) {
    floorSeats.push(
      ...generateStraightRow({
        origin: { x: cx, y: cy + floorGap + r * rowPitch },
        count: floor.cols,
        seatPitch,
        rowLabel: rowLabelAt(r, numbering, floor.rows),
        idPrefix: `${prefix}-pista`,
        tier: 'premium',
        numbering,
      })
    );
  }
  const sections: SeatMapSection[] = [
    {
      id: `${prefix}-sec-pista`,
      name: 'Pista',
      slug: 'pista',
      color: '#d4a35a',
      rake: 0,
      seatPitch,
      rowPitch,
      priceRank: 1,
      seats: floorSeats,
    },
  ];
  let maxRadius = innerRadius;
  for (let s = 0; s < sectionCount; s++) {
    const base = palette[s % palette.length];
    // Con más cuñas que colores en la paleta, el slug se numera: si no, dos
    // secciones comparten id y el guardado del API borra una de las dos.
    const meta =
      sectionCount > palette.length
        ? {
            name: `${base.name} ${Math.floor(s / palette.length) + 1}`,
            slug: `${base.slug}-${s + 1}`,
            color: base.color,
          }
        : base;

    // Ángulos de pantalla: 0 = derecha, π/2 = abajo. La cuña 0 va a la izquierda.
    const secSpan = span / sectionCount;
    const left = Math.PI / 2 + span / 2 - s * secSpan;
    const right = left - secSpan;
    const mid = (left + right) / 2;

    // Primero cuántas butacas caben por fila (para conocer el total de filas: la
    // convención de numeración inversa lo necesita), luego se generan.
    const counts: number[] = [];
    for (let n = 0, r = 0; n < perSection; r++) {
      const radius = innerRadius + r * rowPitch;
      const usable = Math.max(0.01, secSpan - aisle / radius);
      const fit = Math.max(2, Math.floor((usable * radius) / seatPitch) + 1);
      const count = Math.min(fit, perSection - n);
      counts.push(count);
      n += count;
    }

    const seats: SeatMapSeat[] = [];
    counts.forEach((count, r) => {
      const radius = innerRadius + r * rowPitch;
      const rowSpan = count > 1 ? ((count - 1) * seatPitch) / radius : 0;
      seats.push(
        ...generateCurvedRow({
          center: { x: cx, y: cy },
          radius,
          count,
          span: rowSpan,
          startAngle: mid - rowSpan / 2,
          seatPitch,
          elevation: r * rake,
          rake: 0,
          rowLabel: rowLabelAt(r, numbering, counts.length),
          idPrefix: `${prefix}-${meta.slug}`,
          tier: r < 2 ? 'premium' : 'standard',
          numbering,
        })
      );
      maxRadius = Math.max(maxRadius, radius);
    });

    sections.push({
      id: `${prefix}-sec-${meta.slug}`,
      name: meta.name,
      slug: meta.slug,
      color: meta.color,
      rake,
      seatPitch,
      rowPitch,
      curvature: 1,
      priceRank: rankFor(s),
      seats,
    });
  }

  const stageWidth = Math.max(220, Math.min(floorWidth * 0.72 + seatPitch * 4, 900));
  const stageDepth = Math.max(56, Math.min(stageWidth * 0.32, 140));
  return pack(sections, {
    x: cx - stageWidth / 2,
    y: cy - stageDepth,
    width: stageWidth,
    depth: stageDepth,
  });
}

/** Horseshoe theater — stage top, curved orchestra + balcony */
/**
 * Toma `n` butacas por filas completas; en la última fila incompleta se quedan las del centro,
 * para que no quede un hueco de un solo lado.
 */
function takeCentered(seats: SeatMapSeat[], n: number): SeatMapSeat[] {
  if (seats.length <= n) return seats;
  const rows = new Map<string, SeatMapSeat[]>();
  for (const seat of seats) {
    const key = seat.row ?? '';
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key)!.push(seat);
  }
  const out: SeatMapSeat[] = [];
  for (const row of rows.values()) {
    const left = n - out.length;
    if (left <= 0) break;
    if (row.length <= left) {
      out.push(...row);
      continue;
    }
    const xs = row.map((seat) => seat.x);
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    const keep = new Set(
      [...row].sort((a, b) => Math.abs(a.x - mid) - Math.abs(b.x - mid)).slice(0, left)
    );
    out.push(...row.filter((seat) => keep.has(seat)));
  }
  return out;
}

export function generateTheaterTemplate(opts: TemplateOptions = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'theater';
  const capacity = Math.max(40, opts.capacity ?? 180);
  // 4 zonas de base; con 5 se separa la Galería del Balcón y con 6 la Preferente de la Luneta.
  const zones = Math.min(6, Math.max(4, opts.sectionCount ?? 4));
  const colors = {
    pref: '#c026d3',
    orch: '#e11d48',
    left: '#38bdf8',
    right: '#f59e0b',
    balc: '#22c55e',
    gal: '#14b8a6',
  };
  const sections: SeatMapSection[] = [];
  const seatPitch = 28;
  const rowPitch = 26;
  const cx = 362;
  const frontY = 120;

  // Reparto del aforo: luneta 55 %, palcos 8 % cada uno, el resto arriba (balcón y galería).
  const boxEach = Math.max(12, Math.round(capacity * 0.08));
  const orchCap = Math.max(24, Math.round(capacity * 0.55));
  const upperCap = Math.max(24, capacity - orchCap - boxEach * 2);

  const orchGrid = gridForCapacity(orchCap, { aspect: 1.75, minCols: 10 });
  const orchCols = orchGrid.cols + 2; // dos columnas del pasillo central
  const aisle = [Math.floor(orchCols / 2) - 1, Math.floor(orchCols / 2)];
  const orchRows = Math.ceil(orchCap / orchGrid.cols);
  const orchWidth = (orchCols - 1) * seatPitch;

  const addSection = (
    slug: string,
    name: string,
    color: string,
    block: SeatMapBlock,
    seats: SeatMapSeat[]
  ) => {
    sections.push({
      id: `${prefix}-sec-${slug}`,
      name,
      slug,
      color,
      rake: block.rake,
      seatPitch: block.seatPitch,
      rowPitch: block.rowPitch,
      curvature: block.curvature,
      blocks: [block],
      seats,
    });
  };

  {
    const block: SeatMapBlock = {
      id: `${prefix}-orch`,
      label: 'Luneta',
      origin: { x: cx, y: frontY },
      rows: orchRows,
      seatsPerRow: orchCols,
      seatPitch,
      rowPitch,
      rake: 12,
      curvature: 8,
      yaw: 0,
      elevation: 0,
      startRowLabel: 'A',
      skipColumns: aisle,
    };
    const all = withIds(takeCentered(generateBlock(block), orchCap), prefix, 'orch');
    const prefRows = zones >= 6 ? Math.max(2, Math.round(orchRows * 0.3)) : 0;
    const rowIndex = (seat: SeatMapSeat) => (seat.row?.charCodeAt(0) ?? 65) - 65;
    const premiumRows = Math.max(2, Math.round(orchRows * 0.3));
    const tag = (seat: SeatMapSeat): SeatMapSeat => ({
      ...seat,
      tier: rowIndex(seat) < premiumRows ? 'premium' : 'standard',
    });
    if (prefRows) {
      addSection(
        'pref',
        'Preferente',
        colors.pref,
        { ...block, id: `${prefix}-pref`, label: 'Preferente' },
        all.filter((seat) => rowIndex(seat) < prefRows).map(tag)
      );
    }
    addSection(
      'orch',
      'Luneta',
      colors.orch,
      block,
      all.filter((seat) => rowIndex(seat) >= prefRows).map(tag)
    );
  }

  // Palcos a los lados de la luneta, de frente hacia el escenario.
  const boxCols = Math.max(3, Math.min(9, Math.round(Math.sqrt(boxEach / 2.5))));
  const boxRows = Math.ceil(boxEach / boxCols);
  const boxPitch = 26;
  const boxWidth = (boxCols - 1) * boxPitch;
  for (const side of [
    { slug: 'izq', name: 'Palco Izq', color: colors.left, sign: -1, yaw: 12 },
    { slug: 'der', name: 'Palco Der', color: colors.right, sign: 1, yaw: -12 },
  ] as const) {
    const block: SeatMapBlock = {
      id: `${prefix}-${side.slug}`,
      label: side.name,
      origin: { x: cx + side.sign * (orchWidth / 2 + 70 + boxWidth / 2), y: frontY + 20 },
      rows: boxRows,
      seatsPerRow: boxCols,
      seatPitch: boxPitch,
      rowPitch: 30,
      rake: 10,
      yaw: side.yaw,
      elevation: 80,
      tier: 'premium',
    };
    addSection(
      side.slug,
      side.name,
      side.color,
      block,
      withIds(generateBlock(block).slice(0, boxEach), prefix, side.slug)
    );
  }

  // Balcón (y galería) al fondo, más ancho que la luneta.
  const orchDepth = (orchRows - 1) * rowPitch;
  let upperY = frontY + orchDepth + 90;
  const upperParts =
    zones >= 5
      ? [
          { slug: 'balcon', name: 'Balcón', color: colors.balc, cap: Math.round(upperCap * 0.55) },
          {
            slug: 'galeria',
            name: 'Galería',
            color: colors.gal,
            cap: upperCap - Math.round(upperCap * 0.55),
          },
        ]
      : [{ slug: 'balcon', name: 'Balcón', color: colors.balc, cap: upperCap }];
  for (const part of upperParts) {
    const grid = gridForCapacity(part.cap, { aspect: 4.5, minCols: 12 });
    const cols = grid.cols + 2;
    const rows = Math.ceil(part.cap / grid.cols);
    const block: SeatMapBlock = {
      id: `${prefix}-${part.slug}`,
      label: part.name,
      origin: { x: cx, y: upperY },
      rows,
      seatsPerRow: cols,
      seatPitch: 28,
      rowPitch: 28,
      rake: 16,
      elevation: part.slug === 'galeria' ? 240 : 160,
      curvature: 4,
      tier: 'economy',
      skipColumns: [Math.floor(cols / 2) - 1, Math.floor(cols / 2)],
    };
    addSection(
      part.slug,
      part.name,
      part.color,
      block,
      withIds(takeCentered(generateBlock(block), part.cap), prefix, part.slug)
    );
    upperY += (rows - 1) * 28 + 70;
  }

  // Escenario proporcional a la sala: con 2,500 butacas el de 320 de ancho se veía diminuto.
  const topY = Math.min(...sections.flatMap((sec) => sec.seats.map((seat) => seat.y)));
  const stageWidth = Math.max(220, Math.min(orchWidth * 0.72, 900));
  const stageDepth = Math.round(Math.max(36, Math.min(90, stageWidth * 0.12)));
  return pack(sections, {
    x: cx - stageWidth / 2,
    y: topY - 34 - stageDepth,
    width: stageWidth,
    depth: stageDepth,
  });
}

/** Sports stadium — north/south/east/west tribunes */
export function generateStadiumTemplate(opts: TemplateOptions = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'stadium';
  const capacity = opts.capacity ?? 320;
  const numbering = opts.numbering;
  const rake = 18;
  const seatPitch = 26;
  const rowPitch = 24;

  // El aforo se reparte 30/30/20/20 entre las cuatro tribunas y cada una deriva
  // su parrilla del aforo que le toca, en lugar de tener filas fijas.
  const shares = [0.3, 0.3, 0.2, 0.2] as const;
  const grids = shares.map((share, i) =>
    gridForCapacity(Math.round(capacity * share), {
      // Las cuatro tribunas corren a lo largo de su lado de la cancha: anchas y poco profundas.
      aspect: i < 2 ? 4.5 : 2.4,
    })
  );

  const longWidth = (Math.max(grids[0].cols, grids[1].cols) - 1) * seatPitch;
  const endWidth = (Math.max(grids[2].cols, grids[3].cols) - 1) * seatPitch;
  // La cancha es más larga que la tribuna lateral más ancha, y más alta que la de cabecera.
  const fieldWidth = Math.max(longWidth + seatPitch * 2, 600);
  const fieldHeight = Math.max(endWidth + seatPitch * 2, 400);
  const gap = 56; // del borde de la cancha a la primera fila
  const cx = 200 + fieldWidth / 2;
  const fieldTop = 120 + Math.max(grids[0].rows, 1) * rowPitch + gap;
  const fieldBottom = fieldTop + fieldHeight;
  const cy = fieldTop + fieldHeight / 2;

  // La fila A siempre queda junto a la cancha y las demás se alejan (yaw gira el bloque).
  // Lados largos = preferente; detrás de las porterías = cabecera, más barata.
  const defs = [
    {
      slug: 'norte',
      name: 'Preferente Norte',
      color: '#22c55e',
      origin: { x: cx, y: fieldTop - gap },
      rows: grids[0].rows,
      cols: grids[0].cols,
      yaw: 180,
      elev: 0,
    },
    {
      slug: 'sur',
      name: 'Preferente Sur',
      color: '#e11d48',
      origin: { x: cx, y: fieldBottom + gap },
      rows: grids[1].rows,
      cols: grids[1].cols,
      yaw: 0,
      elev: 0,
    },
    {
      slug: 'este',
      name: 'Cabecera Este',
      color: '#38bdf8',
      origin: { x: cx + fieldWidth / 2 + gap, y: cy },
      rows: grids[2].rows,
      cols: grids[2].cols,
      yaw: -90,
      elev: 0,
    },
    {
      slug: 'oeste',
      name: 'Cabecera Oeste',
      color: '#f59e0b',
      origin: { x: cx - fieldWidth / 2 - gap, y: cy },
      rows: grids[3].rows,
      cols: grids[3].cols,
      yaw: 90,
      elev: 0,
    },
  ] as const;

  const sections: SeatMapSection[] = defs.map((d, di) => {
    // Pasillo cada 14 butacas: recorrido máximo razonable hasta salir de la fila.
    // Pasillos repartidos parejo (uno cada ~15 butacas), para que los bloques salgan simétricos.
    const aisles = Math.floor((d.cols - 1) / 15);
    const skip = Array.from({ length: aisles }, (_, k) =>
      Math.round(((k + 1) * (d.cols - 1)) / (aisles + 1))
    );
    const block: SeatMapBlock = {
      id: `${prefix}-${d.slug}`,
      label: d.name,
      origin: d.origin,
      rows: d.rows,
      seatsPerRow: d.cols,
      seatPitch,
      rowPitch,
      rake,
      yaw: d.yaw,
      elevation: d.elev,
      tier: di < 2 ? 'premium' : 'standard',
      skipColumns: skip,
    };
    const seats = generateBlock({
      ...block,
      idPrefix: `${prefix}-${d.slug}`,
      numbering,
    }).map((s) => ({
      ...s,
      tier: di < 2 ? 'premium' : 'standard',
    }));
    return {
      id: `${prefix}-sec-${d.slug}`,
      name: d.name,
      slug: d.slug,
      color: d.color,
      rake,
      seatPitch,
      rowPitch,
      blocks: [block],
      seats,
    };
  });

  // La cancha va al centro, entre las cuatro tribunas (antes se dibujaba un escenario encima
  // de la tribuna norte).
  return pack(sections, {
    x: cx - fieldWidth / 2,
    y: fieldTop,
    width: fieldWidth,
    depth: fieldHeight,
    kind: 'field',
  });
}

/**
 * Festival: GA pit + numbered side stands.
 */
export function generateFestivalTemplate(opts: TemplateOptions = {}): SeatMapData {
  const prefix = opts.idPrefix ?? 'fest';
  const sections: SeatMapSection[] = [];
  const cx = 450;
  // Reparto del aforo: VIP 10 %, pista 70 %, laterales 10 % cada uno. Sin aforo, el plano de siempre (156).
  const capacity = Math.max(60, opts.capacity ?? 156);
  const vipCount = opts.capacity ? Math.max(8, Math.round(capacity * 0.1)) : 16;
  const latEach = opts.capacity ? Math.max(20, Math.round(capacity * 0.1)) : 40;
  const gaCount = opts.capacity ? Math.max(30, capacity - vipCount - latEach * 2) : 60;
  const gaGrid = opts.capacity
    ? gridForCapacity(gaCount, { aspect: 1.6, minCols: 10 })
    : { rows: 6, cols: 10 };
  const gaCols = gaGrid.cols;
  const gaRows = Math.ceil(gaCount / gaCols);
  const gaPitch = 28;
  const gaHalf = ((gaCols - 1) * gaPitch) / 2;
  const latCols = Math.max(5, Math.min(12, Math.round(Math.sqrt(latEach / 1.6))));
  const latRows = Math.ceil(latEach / latCols);
  const latPitch = 26;
  const latSpan = (latCols - 1) * latPitch;
  const aisle = 90;
  const rake = 10;

  {
    const perRow = Math.max(16, Math.min(gaCols + 6, 40));
    const vipRows = Math.ceil(vipCount / perRow);
    const raw: SeatMapSeat[] = [];
    for (let r = 0; r < vipRows; r++) {
      raw.push(
        ...generateStraightRow({
          origin: { x: cx, y: 110 - (vipRows - 1 - r) * 28 },
          count: Math.min(perRow, vipCount - r * perRow),
          seatPitch: 26,
          yaw: 0,
          elevation: 0,
          rowLabel: vipRows > 1 ? `V${r + 1}` : 'V',
          idPrefix: `${prefix}-vip`,
          tier: 'premium',
        })
      );
    }
    const seats = withIds(raw, prefix, 'vip');
    sections.push({
      id: `${prefix}-sec-vip`,
      name: 'VIP Front',
      slug: 'vip',
      color: '#a67c52',
      seatPitch: 26,
      rowPitch: 28,
      rake: 0,
      seats,
    });
  }

  {
    const gaBlock: SeatMapBlock = {
      id: `${prefix}-ga`,
      label: 'Pista GA',
      origin: { x: cx, y: 160 },
      rows: gaRows,
      seatsPerRow: gaCols,
      seatPitch: gaPitch,
      rowPitch: 28,
      rake: 4,
      elevation: 0,
      startRowLabel: 'A',
      tier: 'standard',
    };
    const seats = withIds(takeCentered(generateBlock(gaBlock), gaCount), prefix, 'ga').map(
      (s, i) => ({
        ...s,
        row: 'GA',
        label: `GA-${i + 1}`,
        id: seatId(prefix, 'ga', 'P', i + 1),
      })
    );
    sections.push({
      id: `${prefix}-sec-ga`,
      name: 'Pista GA',
      slug: 'ga',
      color: '#9f4258',
      rake: 4,
      seatPitch: gaPitch,
      rowPitch: 28,
      blocks: [gaBlock],
      seats,
    });
  }

  const latLeftX0 = cx - gaHalf - aisle - latSpan;
  const latRightX0 = cx + gaHalf + aisle;
  for (const side of [
    { slug: 'lat-a', name: 'Lateral A', color: '#5b8fb8', x0: latLeftX0 },
    { slug: 'lat-b', name: 'Lateral B', color: '#5a8f72', x0: latRightX0 },
  ] as const) {
    const latBlock: SeatMapBlock = {
      id: `${prefix}-${side.slug}`,
      label: side.name,
      origin: { x: side.x0 + latSpan / 2, y: 140 },
      rows: latRows,
      seatsPerRow: latCols,
      seatPitch: latPitch,
      rowPitch: 28,
      rake,
      elevation: 20,
      tier: 'economy',
    };
    const seats = withIds(takeCentered(generateBlock(latBlock), latEach), prefix, side.slug);
    sections.push({
      id: `${prefix}-sec-${side.slug}`,
      name: side.name,
      slug: side.slug,
      color: side.color,
      rake,
      seatPitch: latPitch,
      rowPitch: 28,
      blocks: [latBlock],
      seats,
    });
  }

  if (!opts.capacity) return pack(sections, cx);
  // Escenario proporcional a la pista: con miles de personas el de 320 se veía diminuto.
  const topY = Math.min(...sections.flatMap((sec) => sec.seats.map((seat) => seat.y)));
  const stageWidth = Math.max(220, Math.min(gaHalf * 2 * 0.7, 900));
  const stageDepth = Math.round(Math.max(36, Math.min(90, stageWidth * 0.12)));
  return pack(sections, {
    x: cx - stageWidth / 2,
    y: topY - 34 - stageDepth,
    width: stageWidth,
    depth: stageDepth,
  });
}

export function generateLayoutTemplate(
  template: LayoutTemplateId,
  opts: TemplateOptions = {}
): SeatMapData {
  switch (template) {
    case 'theater':
      return generateTheaterTemplate(opts);
    case 'stadium':
      return generateStadiumTemplate(opts);
    case 'festival':
      return generateFestivalTemplate(opts);
    case 'arena':
    default:
      return generateArenaTemplate(opts);
  }
}

/** Heuristic: map free-text prompt → template + capacity */
export function suggestTemplateFromPrompt(prompt: string): {
  template: LayoutTemplateId;
  capacity: number;
  sectionCount?: number;
} {
  const p = prompt.toLowerCase();
  let template: LayoutTemplateId = 'arena';
  if (/teatro|obra|ballet|ópera|opera|auditorio/.test(p)) template = 'theater';
  else if (/estadio|fútbol|futbol|partido|deport/.test(p)) template = 'stadium';
  else if (/festival|open.?air|ga|pista|outdoor/.test(p)) template = 'festival';
  else if (/arena|concierto|música|musica|show/.test(p)) template = 'arena';

  // «18,000 asientos», «18 000 personas», «aforo de 1200»
  const num =
    prompt.match(/(\d{1,3}(?:[.,\s]\d{3})+|\d{2,6})\s*(asientos|butacas|personas|lugares|cap)/i) ??
    prompt.match(/(?:aforo|capacidad)\D{0,12}(\d{1,3}(?:[.,\s]\d{3})+|\d{2,6})/i);
  const capacity = num
    ? Math.min(60000, Math.max(40, parseInt(num[1].replace(/[.,\s]/g, ''), 10)))
    : undefined;
  const sec = prompt.match(/(\d{1,2})\s*(secciones|zonas|sectores)/i);
  const sectionCount = sec ? Math.min(24, Math.max(2, parseInt(sec[1], 10))) : undefined;
  const defaults: Record<LayoutTemplateId, number> = {
    arena: 240,
    theater: 180,
    stadium: 320,
    festival: 200,
  };
  return { template, capacity: capacity ?? defaults[template], sectionCount };
}
