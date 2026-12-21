/**
 * Arte de respaldo para lo que no existe en internet (un evento de barrio, una obra sin fotos): un escenario
 * dibujado, sin fotos de nadie y sin letras. Luz de escenario (haces que bajan del techo), profundidad (fondo,
 * haces, piso con reflejo y destellos al frente) y color según el género; el ícono de la categoría va en dorado
 * champaña al centro, donde queda el punto focal.
 *
 * Siempre distinto entre dos eventos del mismo género: la semilla (id y título) decide cuántos haces hay, de dónde
 * caen, el matiz exacto y dónde están los destellos. La misma semilla da siempre la misma imagen.
 * Sale ya "nítido" (2400 px) y pasa por el mismo recorte que cualquier foto.
 */
import { iconForCategory, iconMarkup } from './art-icons';
import type { ArtAnalysis, ArtFocal, ArtIcon } from './art-types';
import { BRAND_CHAMPAGNE, normalizeSource, type SourceImage } from './image-io';

export type ArtGenre =
  | 'latino'
  | 'rock'
  | 'jazz'
  | 'electronica'
  | 'regional'
  | 'pop'
  | 'clasica'
  | 'teatro'
  | 'comedia'
  | 'deporte'
  | 'familiar'
  | 'conferencia'
  | 'cine'
  | 'musica'
  | 'otro';

type Look = {
  /** Matiz principal y de acompañamiento (0 a 359). */
  hues: [number, number];
  /** Cuántos haces de luz (mínimo, máximo). */
  beams: [number, number];
  /** Cuánta luz de ambiente (0 a 1). */
  glow: number;
};

const LOOKS: Record<ArtGenre, Look> = {
  latino: { hues: [335, 24], beams: [4, 5], glow: 0.9 },
  rock: { hues: [355, 214], beams: [3, 5], glow: 0.7 },
  jazz: { hues: [36, 188], beams: [2, 3], glow: 0.8 },
  electronica: { hues: [188, 272], beams: [5, 6], glow: 0.95 },
  regional: { hues: [42, 152], beams: [3, 4], glow: 0.8 },
  pop: { hues: [288, 330], beams: [4, 5], glow: 0.95 },
  clasica: { hues: [352, 40], beams: [2, 3], glow: 0.7 },
  teatro: { hues: [350, 38], beams: [2, 4], glow: 0.8 },
  comedia: { hues: [30, 8], beams: [2, 3], glow: 0.9 },
  deporte: { hues: [150, 208], beams: [4, 6], glow: 0.85 },
  familiar: { hues: [205, 318], beams: [3, 4], glow: 0.9 },
  conferencia: { hues: [216, 190], beams: [2, 3], glow: 0.65 },
  cine: { hues: [266, 355], beams: [2, 4], glow: 0.8 },
  musica: { hues: [258, 316], beams: [3, 5], glow: 0.85 },
  otro: { hues: [230, 38], beams: [2, 3], glow: 0.7 },
};

/** Palabras del título (o del género del artista) que dicen de qué género es el evento. */
const KEYWORDS: Array<[RegExp, ArtGenre]> = [
  [/salsa|cumbia|merengue|bachata|tropical|latin|reggaet|vallenato|son cubano|mambo/i, 'latino'],
  [/\brock\b|metal|punk|grunge|hardcore|rockero/i, 'rock'],
  [/jazz|blues|soul|bossa|swing/i, 'jazz'],
  [/electr[oó]nic|\bdj\b|techno|house|edm|trance|rave|club night/i, 'electronica'],
  [/regional|banda|norte[ñn]|mariachi|ranchera|corrido|duranguense|grupera|sierre/i, 'regional'],
  [/\bpop\b|urbano|hip.?hop|\brap\b|trap/i, 'pop'],
  [/cl[aá]sic|[oó]pera|orquesta|sinf[oó]nic|filarm[oó]nic|c[aá]mara|recital|coro\b/i, 'clasica'],
];

/** Género del arte: primero lo que dicen el título o el género del artista, luego la categoría del evento. */
export function genreOf(category: string | null | undefined, text = ''): ArtGenre {
  if (!category || category === 'MUSIC' || category === 'FESTIVAL') {
    for (const [re, genre] of KEYWORDS) if (re.test(text)) return genre;
  }
  switch (category) {
    case 'MUSIC':
    case 'FESTIVAL':
      return 'musica';
    case 'THEATER':
      return 'teatro';
    case 'COMEDY':
    case 'STANDUP':
      return 'comedia';
    case 'SPORTS':
      return 'deporte';
    case 'FAMILY':
      return 'familiar';
    case 'CONFERENCE':
    case 'WORKSHOP':
      return 'conferencia';
    case 'CINEMA':
      return 'cine';
    default:
      return 'otro';
  }
}

/** Generador pseudoaleatorio con semilla (mulberry32): la misma semilla repite la misma imagen. */
export function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hsl(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + hh / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

export type FallbackOptions = {
  /** Ícono de la categoría; si falta, el de la categoría del evento. */
  hint?: ArtIcon;
  /** Título (y género del artista): decide el género. */
  text?: string;
  /** Id y título del evento: decide los detalles para que dos eventos del mismo género no salgan iguales. */
  seed?: string;
};

/** El escenario sin ícono, de 4:3 (`size` px de alto). Separado para poder probarlo y verlo. */
export function stageSvg(genre: ArtGenre, seed: string, size: number): string {
  const H = size;
  const W = Math.round((size * 4) / 3);
  const m = size;
  const look = LOOKS[genre];
  const rnd = seeded(`${genre}|${seed}`);
  const between = (a: number, b: number) => a + (b - a) * rnd();
  const h1 = look.hues[0] + between(-14, 14);
  const h2 = look.hues[1] + between(-14, 14);
  const cx = W * 0.5;
  const horizon = H * between(0.7, 0.76);
  const n = Math.round(between(look.beams[0], look.beams[1] + 0.99));

  const beams: string[] = [];
  const gradients: string[] = [];
  for (let i = 0; i < n; i++) {
    // Los haces salen del techo repartidos y apuntan cerca del centro del escenario.
    const slot = n === 1 ? 0.5 : i / (n - 1);
    const ox = W * (0.08 + slot * 0.84 + between(-0.04, 0.04));
    const oy = -H * 0.05;
    const tx = cx + between(-0.18, 0.18) * W;
    const ty = horizon + between(-0.06, 0.1) * H;
    const dx = tx - ox;
    const dy = ty - oy;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const a = m * between(0.006, 0.014);
    const b = m * between(0.07, 0.15);
    const reach = 1.12;
    const ex = ox + ux * len * reach;
    const ey = oy + uy * len * reach;
    const hue = i % 2 === 0 ? h1 : h2;
    const id = `b${i}`;
    gradients.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${ox.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}">
        <stop offset="0" stop-color="${hsl(hue, 85, 72)}" stop-opacity="${(0.62 * look.glow).toFixed(2)}"/>
        <stop offset="0.55" stop-color="${hsl(hue, 90, 58)}" stop-opacity="${(0.22 * look.glow).toFixed(2)}"/>
        <stop offset="1" stop-color="${hsl(hue, 90, 50)}" stop-opacity="0"/></linearGradient>`
    );
    const pts = [
      [ox + nx * a, oy + ny * a],
      [ox - nx * a, oy - ny * a],
      [ex - nx * b, ey - ny * b],
      [ex + nx * b, ey + ny * b],
    ]
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
    beams.push(`<polygon points="${pts}" fill="url(#${id})" filter="url(#soft)"/>`);
  }

  // Destellos al frente: círculos desenfocados de distintos tamaños (profundidad).
  const bokeh: string[] = [];
  const dots = Math.round(between(14, 24));
  for (let i = 0; i < dots; i++) {
    const r = m * between(0.01, 0.05);
    const hue = rnd() < 0.5 ? h1 : h2;
    bokeh.push(
      `<circle cx="${(rnd() * W).toFixed(1)}" cy="${(H * between(0.12, 0.95)).toFixed(1)}" r="${r.toFixed(1)}" fill="${hsl(hue + between(-10, 10), 80, 66)}" fill-opacity="${between(0.05, 0.2).toFixed(2)}" filter="url(#bokeh)"/>`
    );
  }

  const poolX = cx + between(-0.06, 0.06) * W;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${hsl(h1, 55, 5)}"/>
        <stop offset="0.5" stop-color="${hsl(h1, 62, 12)}"/>
        <stop offset="1" stop-color="${hsl(h2, 45, 4)}"/>
      </linearGradient>
      <radialGradient id="g1" cx="${between(0.2, 0.4).toFixed(2)}" cy="0.3" r="0.65"><stop offset="0" stop-color="${hsl(h1, 85, 36)}" stop-opacity="${(0.6 * look.glow).toFixed(2)}"/><stop offset="1" stop-color="${hsl(h1, 85, 36)}" stop-opacity="0"/></radialGradient>
      <radialGradient id="g2" cx="${between(0.6, 0.8).toFixed(2)}" cy="0.5" r="0.6"><stop offset="0" stop-color="${hsl(h2, 85, 34)}" stop-opacity="${(0.5 * look.glow).toFixed(2)}"/><stop offset="1" stop-color="${hsl(h2, 85, 34)}" stop-opacity="0"/></radialGradient>
      <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${hsl(h2, 45, 13)}"/>
        <stop offset="0.25" stop-color="${hsl(h1, 40, 7)}"/>
        <stop offset="1" stop-color="#020203"/>
      </linearGradient>
      <radialGradient id="pool" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${hsl(h1, 90, 70)}" stop-opacity="${(0.55 * look.glow).toFixed(2)}"/><stop offset="0.6" stop-color="${hsl(h1, 90, 55)}" stop-opacity="${(0.2 * look.glow).toFixed(2)}"/><stop offset="1" stop-color="${hsl(h1, 90, 55)}" stop-opacity="0"/></radialGradient>
      <radialGradient id="vig" cx="0.5" cy="0.45" r="0.75"><stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.72"/></radialGradient>
      <linearGradient id="horizonLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0"/><stop offset="0.5" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0.22"/><stop offset="1" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0"/></linearGradient>
      ${gradients.join('')}
      <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(m * 0.012).toFixed(1)}"/></filter>
      <filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(m * 0.02).toFixed(1)}"/></filter>
      <filter id="bokeh" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${(m * 0.0035).toFixed(1)}"/></filter>
      <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${Math.floor(rnd() * 1000)}"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.05 0"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <rect width="${W}" height="${H}" fill="url(#g1)"/>
    <rect width="${W}" height="${H}" fill="url(#g2)"/>
    ${beams.join('')}
    <rect y="${horizon.toFixed(1)}" width="${W}" height="${(H - horizon).toFixed(1)}" fill="url(#floor)"/>
    <rect y="${(horizon - 1).toFixed(1)}" width="${W}" height="2" fill="url(#horizonLine)"/>
    <ellipse cx="${poolX.toFixed(1)}" cy="${(horizon + H * 0.07).toFixed(1)}" rx="${(W * 0.34).toFixed(1)}" ry="${(H * 0.075).toFixed(1)}" fill="url(#pool)" filter="url(#blur)"/>
    ${bokeh.join('')}
    <rect width="${W}" height="${H}" fill="url(#vig)"/>
    <rect width="${W}" height="${H}" filter="url(#grain)"/>
  </svg>`;
}

export async function fallbackArt(
  category: string | null | undefined,
  options: FallbackOptions = {}
): Promise<{ source: SourceImage; analysis: ArtAnalysis; focal: ArtFocal }> {
  const sharp = (await import('sharp')).default;
  const genre = genreOf(category, options.text ?? '');
  const icon = options.hint ?? iconForCategory(category);
  const W = 2400;
  const H = 1800;
  const cx = W / 2;
  const cy = Math.round(H * 0.42);
  // El escenario se dibuja a 1800 px (es luz difusa) y se amplía; el ícono, con líneas finas, a 2400 nítido.
  const stage = await sharp(
    Buffer.from(stageSvg(genre, options.seed ?? category ?? 'sin-semilla', 1800))
  )
    .resize(W, H, { kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const scale = (H * 0.15) / 24;
  const iconLayer = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <radialGradient id="plate" cx="50%" cy="42%" r="15%"><stop offset="0" stop-color="#000" stop-opacity="0.42"/><stop offset="0.7" stop-color="#000" stop-opacity="0.2"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="halo" cx="50%" cy="42%" r="16%"><stop offset="0" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0.16"/><stop offset="1" stop-color="${BRAND_CHAMPAGNE}" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#plate)"/>
    <rect width="${W}" height="${H}" fill="url(#halo)"/>
    <circle cx="${cx}" cy="${cy}" r="${Math.round(H * 0.14)}" fill="none" stroke="${BRAND_CHAMPAGNE}" stroke-opacity="0.28" stroke-width="3"/>
    <g transform="translate(${cx - 12 * scale} ${cy - 12 * scale}) scale(${scale})" fill="none" stroke="${BRAND_CHAMPAGNE}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round">${iconMarkup(icon)}</g>
  </svg>`;
  const jpeg = await sharp(stage)
    .composite([{ input: Buffer.from(iconLayer), left: 0, top: 0 }])
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
  const source = await normalizeSource(jpeg, { minSide: 300 });
  const box = { x: 0.38, y: 0.26, w: 0.24, h: 0.32 };
  return {
    source,
    analysis: {
      subject: 'otro',
      people: 0,
      hasText: false,
      textBox: null,
      freeZone: 'bottom',
      icon,
      eventKind: 'sin imagen',
      usable: true,
      by: 'reglas',
    },
    // Sin cara: el punto focal es el ícono, y la caja del sujeto lo abarca para que ningún recorte lo corte.
    focal: { x: 0.5, y: 0.42, face: null, subject: box, by: 'atencion' },
  };
}
