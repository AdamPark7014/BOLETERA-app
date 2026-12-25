/**
 * Dibuja cada formato del juego de arte (icono, tarjeta, cartel, pantalla de teléfono, tablet, web,
 * portada) en su versión limpia y, donde aplica, con título, fecha y recinto.
 *
 * Reglas que esta pieza garantiza (y las pruebas comprueban):
 * - El recorte se hace por el punto focal: nunca se corta la cabeza.
 * - El texto nunca queda sobre la cara: si el recorte a pantalla completa no deja espacio, la foto se
 *   acomoda en la parte de arriba (o a la derecha) y el texto va sobre su propio fondo.
 * - Una foto chica no se agranda a pantalla completa: se compone nítida sobre su propio fondo.
 * - El texto va medido con la fuente real (art-text.ts), con el dorado champaña de la marca como acento.
 */
import type { ArtAnalysis, ArtFocal, ArtPalette, Box } from './art-types';
import {
  COMPOSE_UPSCALE,
  MAX_UPSCALE,
  boxToRect,
  cutsText,
  headsOf,
  intersects,
  isGroupShot,
  keepBox,
  planCover,
  planGroupCover,
  planMode,
  planIconCover,
  type Rect,
  type VariantSpec,
} from './art-crops';
import { compactPlace, posterTexts, type PosterInfo, type PosterTexts } from './art-copy';
import { skinness } from './art-enhance';
import { capHeight, fitBlock, measureText, textPath } from './art-text';
import {
  BRAND_CHAMPAGNE,
  luminance,
  mix,
  parseHex,
  shadeColor,
  textAccent,
  type SourceImage,
} from './image-io';

export type RenderContext = {
  src: SourceImage;
  focal: ArtFocal;
  palette: ArtPalette;
  analysis: ArtAnalysis;
};

export type RenderedVariant = {
  jpeg: Buffer;
  width: number;
  height: number;
  mode: 'recorte' | 'compuesto';
  /** Cómo quedó acomodada la foto; sirve a las pruebas y a la hoja de revisión. */
  layout: 'completa' | 'arriba' | 'derecha' | 'ajustada';
  /** Zona de la cara y zona del texto, en píxeles del archivo (para comprobar que no se tocan). */
  face?: Rect;
  /** La cabeza de cada persona que sale en la foto, en píxeles del archivo (las que quedaron fuera del recorte salen fuera del cuadro). */
  heads?: Rect[];
  text?: Rect;
  /** Dónde quedó la foto dentro del cuadro. */
  photo: Rect;
  /** Dónde quedó el punto focal dentro de este archivo (0 a 1): sirve de `object-position` si el hueco no tiene su proporción. */
  focal: { x: number; y: number };
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const WHITE = '#ffffff';

// ---------------------------------------------------------------------------------------------------------
// Texto

type TextBlock = {
  svg: string;
  rect: Rect;
  mast?: Rect;
  /** Renglones del nombre tal como se dibujaron (para comprobar que ninguna palabra se parte). */
  headlineLines: string[];
  headlineSize: number;
};

/** El bloque de texto del cartel (abajo en los verticales, a la izquierda en los anchos), ya medido. */
export function buildTextBlock(
  texts: PosterTexts,
  spec: VariantSpec,
  W: number,
  H: number,
  accent: string,
  compact: boolean
): TextBlock {
  const wide = spec.textSide === 'left';
  const u = wide ? H / 960 : W / (spec.name === 'phone' ? 1080 : 1200);
  const padX = Math.round(W * (wide ? 0.06 : 0.075));
  const contentW = Math.round(wide ? W * 0.44 : W - padX * 2);
  const parts: string[] = [];

  type Row = { h: number; gap: number; draw: (top: number) => string };
  const rows: Row[] = [];
  const lineRows = (
    lines: string[],
    style: { face: 'display' | 'titulo' | 'medium' | 'bold'; size: number; tracking?: number },
    lineHeight: number,
    fill: string,
    opacity = 1,
    descender = 0
  ): Row => ({
    h: capHeight(style.face, style.size) + (lines.length - 1) * lineHeight + descender,
    gap: 0,
    draw: (top) =>
      lines
        .map(
          (l, i) =>
            textPath(l, style, padX, top + capHeight(style.face, style.size) + i * lineHeight, {
              fill,
              opacity,
            }).svg
        )
        .join(''),
  });

  // Barra de la marca.
  const barH = Math.max(4, Math.round(6 * u));
  rows.push({
    h: barH,
    gap: Math.round(26 * u),
    draw: (top) =>
      `<rect x="${padX}" y="${top}" width="${Math.round(96 * u)}" height="${barH}" rx="${barH / 2}" fill="${accent}"/>`,
  });

  // Rótulo del tipo de evento.
  const kickerStyle = { face: 'bold' as const, size: Math.round(30 * u), tracking: 5 * u };
  const kicker = lineRows([texts.kicker], kickerStyle, 0, accent);
  kicker.gap = Math.round(22 * u);
  rows.push(kicker);

  // Nombre: el elemento más grande. Nunca se parte una palabra: baja el tamaño hasta que quepa la más larga; máximo 4
  // renglones y, si ni así cabe, «…» solo al final.
  let headlineLines: string[] = [];
  let headlineSize = 0;
  if (!compact && texts.headline) {
    const fit = fitBlock(texts.headline, 'display', contentW, {
      maxSize: Math.round((wide ? 150 : 158) * u),
      minSize: Math.round(78 * u),
      maxLines: 4,
      tracking: -1 * u,
      leading: 0.99,
    });
    const r = lineRows(
      fit.lines,
      { face: 'display', size: fit.size, tracking: -1 * u },
      fit.lineHeight,
      WHITE
    );
    r.gap = Math.round(26 * u);
    rows.push(r);
    headlineLines = fit.lines;
    headlineSize = fit.size;
    // Un nombre con mayúsculas acentuadas («MÉXICO», «AMÉRICA», «ÁFRICA») pega el rótulo de arriba si no se le da
    // el aire de un acento, en el renglón que sea: el mismo aire para todos.
    if (fit.lines.some((line) => /[ÁÀÂÄÉÈÊËÍÌÎÏÓÒÔÖÚÙÛÜÑ]/.test(line))) {
      kicker.gap += Math.round(fit.size * 0.24);
    }
  }

  // Gira o subtítulo.
  if (texts.subtitle) {
    const fit = fitBlock(texts.subtitle, 'titulo', contentW, {
      maxSize: Math.round((compact ? 96 : 50) * u),
      minSize: Math.round(28 * u),
      maxLines: 2,
      tracking: 2.5 * u,
      leading: 1.18,
    });
    const r = lineRows(
      fit.lines,
      { face: 'titulo', size: fit.size, tracking: 2.5 * u },
      fit.lineHeight,
      WHITE,
      0.92
    );
    r.gap = Math.round((texts.guests ? 14 : 30) * u);
    rows.push(r);
  }

  if (texts.guests) {
    const fit = fitBlock(texts.guests, 'medium', contentW, {
      maxSize: Math.round(32 * u),
      minSize: Math.round(24 * u),
      maxLines: 2,
      leading: 1.3,
    });
    const r = lineRows(
      fit.lines,
      { face: 'medium', size: fit.size },
      fit.lineHeight,
      WHITE,
      0.8,
      Math.round(fit.size * 0.26)
    );
    r.gap = Math.round(30 * u);
    rows.push(r);
  }

  // Línea fina que separa el nombre de los datos.
  rows.push({
    h: Math.max(2, Math.round(2 * u)),
    gap: Math.round(28 * u),
    draw: (top) =>
      `<rect x="${padX}" y="${top}" width="${contentW}" height="${Math.max(2, Math.round(2 * u))}" fill="#ffffff" fill-opacity="0.28"/>`,
  });

  // Fecha y hora.
  const dateText = `${texts.date}`;
  const dateFit = fitBlock(dateText, 'bold', contentW, {
    maxSize: Math.round(48 * u),
    minSize: Math.round(28 * u),
    maxLines: 1,
    tracking: 0.6 * u,
  });
  const dateRow = lineRows(
    dateFit.lines,
    { face: 'bold', size: dateFit.size, tracking: 0.6 * u },
    dateFit.lineHeight,
    WHITE
  );
  dateRow.gap = Math.round(14 * u);
  rows.push(dateRow);

  // Hora y recinto: en un renglón si caben; si no, la hora sola y el recinto debajo (sin cortar «·» a media línea).
  const placeStyle = { face: 'medium' as const, tracking: 1.6 * u };
  const joined = `${texts.time}  ·  ${texts.place}`;
  const minPlace = Math.round(23 * u);
  if (measureText(joined, { ...placeStyle, size: minPlace }) <= contentW) {
    const fit = fitBlock(joined, 'medium', contentW, {
      maxSize: Math.round(33 * u),
      minSize: minPlace,
      maxLines: 1,
      tracking: placeStyle.tracking,
      leading: 1.4,
    });
    const r = lineRows(fit.lines, { ...placeStyle, size: fit.size }, fit.lineHeight, WHITE, 0.82);
    r.gap = 0;
    rows.push(r);
  } else {
    // Hora en su renglón y el recinto debajo, con la ciudad abreviada («CDMX»); el lugar nunca se parte en tres líneas:
    // primero se intenta en un solo renglón (más chico) y solo si no cabe, en dos.
    const size = Math.round(30 * u);
    const timeRow = lineRows([texts.time], { ...placeStyle, size }, 0, WHITE, 0.82);
    timeRow.gap = Math.round(10 * u);
    rows.push(timeRow);
    const place = compactPlace(texts.place);
    const oneLine = measureText(place, { ...placeStyle, size: minPlace }) <= contentW;
    const fit = fitBlock(place, 'medium', contentW, {
      maxSize: size,
      minSize: minPlace,
      maxLines: oneLine ? 1 : 2,
      tracking: placeStyle.tracking,
      leading: 1.4,
    });
    const r = lineRows(fit.lines, { ...placeStyle, size: fit.size }, fit.lineHeight, WHITE, 0.82);
    r.gap = 0;
    rows.push(r);
  }

  const total = rows.reduce((sum, r, i) => sum + r.h + (i < rows.length - 1 ? r.gap : 0), 0);
  const padBottom = Math.round(H * (spec.name === 'phone' ? 0.075 : 0.058));
  let top = wide ? Math.round((H - total) / 2) : H - padBottom - total;
  const blockTop = top;
  for (const r of rows) {
    parts.push(r.draw(top));
    top += r.h + r.gap;
  }

  const rect: Rect = {
    left: padX,
    top: blockTop,
    width: contentW,
    height: total,
  };

  // Marca arriba a la izquierda (solo en los verticales).
  let mast: Rect | undefined;
  if (!wide && !compact) {
    const style = { face: 'titulo' as const, size: Math.round(25 * u), tracking: 7 * u };
    const y =
      Math.round(H * (spec.name === 'phone' ? 0.07 : 0.05)) + capHeight('titulo', style.size);
    const placed = textPath(texts.brand, style, padX, y, { fill: WHITE, opacity: 0.9 });
    parts.push(placed.svg);
    mast = {
      left: padX,
      top: y - capHeight('titulo', style.size),
      width: placed.width,
      height: capHeight('titulo', style.size),
    };
  }
  return { svg: parts.join(''), rect, mast, headlineLines, headlineSize };
}

export function gradientSvg(
  W: number,
  H: number,
  shade: string,
  spec: VariantSpec,
  text: Rect,
  withText: string,
  headTop?: number,
  headBottom?: number
): string {
  const wide = spec.textSide === 'left';
  // El velo de arriba (para la marca) nunca cae sobre una cabeza: llega a lo más hasta un poco antes de ella.
  const scrimH = Math.min(
    Math.round(H * 0.16),
    headTop === undefined ? Infinity : Math.round(headTop - H * 0.02)
  );
  // El degradado de abajo (bajo el título) arranca un poco antes para cubrir lo que asoma junto al texto (botellas,
  // instrumentos), pero nunca sube hasta una cabeza: empieza al menos 3 % de la altura por debajo de la más baja.
  const earliest = Math.max(0, text.top - Math.round(H * 0.34));
  const gradientStart =
    headBottom === undefined
      ? earliest
      : Math.min(
          Math.max(earliest, Math.round(headBottom + H * 0.03)),
          Math.max(earliest, text.top - Math.round(H * 0.1))
        );
  const defs = wide
    ? `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${Math.round(W * 0.8)}" y2="0">
         <stop offset="0" stop-color="${shade}" stop-opacity="0.94"/>
         <stop offset="0.35" stop-color="${shade}" stop-opacity="0.84"/>
         <stop offset="0.6" stop-color="${shade}" stop-opacity="0.55"/>
         <stop offset="0.82" stop-color="${shade}" stop-opacity="0.2"/>
         <stop offset="1" stop-color="${shade}" stop-opacity="0"/></linearGradient>`
    : `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="${gradientStart}" x2="0" y2="${H}">
         <stop offset="0" stop-color="${shade}" stop-opacity="0"/>
         <stop offset="0.2" stop-color="${shade}" stop-opacity="0.66"/>
         <stop offset="0.4" stop-color="${shade}" stop-opacity="0.92"/>
         <stop offset="0.7" stop-color="${shade}" stop-opacity="0.96"/>
         <stop offset="1" stop-color="${shade}" stop-opacity="0.98"/></linearGradient>
       <linearGradient id="t" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${Math.max(1, scrimH)}">
         <stop offset="0" stop-color="#000" stop-opacity="0.5"/>
         <stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>`;
  const top =
    wide || scrimH < H * 0.03
      ? ''
      : `<rect x="0" y="0" width="${W}" height="${scrimH}" fill="url(#t)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${top}<rect x="0" y="0" width="${W}" height="${H}" fill="url(#g)"/>${withText}</svg>`;
}

// ---------------------------------------------------------------------------------------------------------
// Foto

type Feather = { top: number; bottom: number; left: number; right: number };

/** Alfa de 0 a 255 por píxel: 1 al centro y baja suave en los bordes que quedan dentro del cuadro. */
export function featherAlpha(
  w: number,
  h: number,
  size: Feather,
  leftRows?: number[],
  topCols?: number[]
): Buffer {
  const ramp = (d: number, n: number) => {
    if (n <= 0) return 1;
    const t = clamp(d / n, 0, 1);
    return t * t * (3 - 2 * t);
  };
  const ay = new Float32Array(h);
  for (let y = 0; y < h; y++) ay[y] = ramp(h - 1 - y, size.bottom);
  const out = Buffer.alloc(w * h);
  const right = new Float32Array(w);
  for (let x = 0; x < w; x++) right[x] = ramp(w - 1 - x, size.right);
  for (let y = 0; y < h; y++) {
    // El borde izquierdo puede ser más largo en unas filas (el cuerpo, las flores) que en otras (la cara).
    const left = leftRows ? leftRows[y] : size.left;
    for (let x = 0; x < w; x++) {
      // El borde de arriba también varía por columna: bajo una cabeza pegada al borde no se desvanece.
      const top = ramp(y, topCols ? topCols[x] : size.top);
      out[y * w + x] = Math.round(255 * Math.min(ramp(x, left), right[x], top) * ay[y]);
    }
  }
  return out;
}

/**
 * Cuánto se difumina cada borde de la foto que queda dentro del cuadro. Los bordes pegados al cuadro no se
 * tocan, y las letras que trae la propia imagen nunca se desvanecen.
 */
function featherSizes(
  region: Rect,
  crop: Rect,
  W: number,
  H: number,
  src: { width: number; height: number },
  printed: Box | null
): Feather {
  const inner = {
    top: region.top > 2,
    bottom: region.top + region.height < H - 2,
    left: region.left > 2,
    right: region.left + region.width < W - 2,
  };
  const size: Feather = {
    top: inner.top ? Math.round(region.height * 0.14) : 0,
    bottom: inner.bottom ? Math.round(region.height * 0.2) : 0,
    left: inner.left ? Math.round(region.width * 0.14) : 0,
    right: inner.right ? Math.round(region.width * 0.14) : 0,
  };
  if (printed) {
    const t = boxToRect(printed, src);
    const sx = region.width / crop.width;
    const sy = region.height / crop.height;
    const tl = (t.left - crop.left) * sx;
    const tt = (t.top - crop.top) * sy;
    const tr = region.width - (t.left + t.width - crop.left) * sx;
    const tb = region.height - (t.top + t.height - crop.top) * sy;
    size.left = Math.min(size.left, Math.max(0, tl * 0.8));
    size.top = Math.min(size.top, Math.max(0, tt * 0.8));
    size.right = Math.min(size.right, Math.max(0, tr * 0.8));
    size.bottom = Math.min(size.bottom, Math.max(0, tb * 0.8));
  }
  return size;
}

type Placement = {
  /** Dónde va la foto en el cuadro. */
  region: Rect;
  /** Qué parte de la foto original (en sus píxeles). */
  crop: Rect;
  layout: RenderedVariant['layout'];
  /** La foto no llena el cuadro y el fondo se completa con su propio desenfoque. */
  needsBackground: boolean;
};

/** La foto completa, sin pasar de `COMPOSE_UPSCALE`, dentro de `box`, anclada según el formato. */
function fitPlacement(
  src: SourceImage,
  focal: ArtFocal,
  box: Rect,
  anchor: { x: number; y: number; vertical: 'top' | 'upper' | 'focus' }
): Placement {
  const s = Math.min(box.width / src.width, box.height / src.height, COMPOSE_UPSCALE);
  const pw = Math.round(src.width * s);
  const ph = Math.round(src.height * s);
  const left = Math.round(
    clamp(box.left + anchor.x * box.width - focal.x * pw, box.left, box.left + box.width - pw)
  );
  const top =
    anchor.vertical === 'top'
      ? box.top
      : anchor.vertical === 'upper'
        ? Math.round(box.top + Math.max(0, box.height - ph) * 0.4)
        : Math.round(
            clamp(
              box.top + anchor.y * box.height - focal.y * ph,
              box.top,
              box.top + box.height - ph
            )
          );
  return {
    region: { left, top, width: pw, height: ph },
    crop: { left: 0, top: 0, width: src.width, height: src.height },
    layout: 'ajustada',
    needsBackground: true,
  };
}

/**
 * El color del fondo REAL de un retrato: lo que hay arriba y a los lados (el telón azul de un estudio), sin piel
 * ni ropa clara. Es la mediana de esos píxeles, así una mancha suelta no la mueve. Si el fondo no es liso
 * (una foto de escenario, una calle) no hay un color que prolongar y devuelve null.
 */
export async function portraitBackdrop(
  buffer: Buffer
): Promise<{ r: number; g: number; b: number } | null> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(buffer)
    .flatten({ background: '#000000' })
    .resize(64, 64, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const top = y < info.height * 0.14;
      const side = (x < info.width * 0.09 || x > info.width * 0.91) && y < info.height * 0.6;
      if (!top && !side) continue;
      const i = (y * info.width + x) * 3;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (skinness(r, g, b) > 0.2 || lum > 0.85) continue;
      rs.push(r);
      gs.push(g);
      bs.push(b);
    }
  }
  if (rs.length < 40) return null;
  const median = (v: number[]) => [...v].sort((p, q) => p - q)[Math.floor(v.length / 2)];
  const c = { r: median(rs), g: median(gs), b: median(bs) };
  // ¿Liso? La desviación media de esos píxeles respecto a la mediana debe ser chica.
  let dev = 0;
  for (let i = 0; i < rs.length; i++)
    dev += (Math.abs(rs[i] - c.r) + Math.abs(gs[i] - c.g) + Math.abs(bs[i] - c.b)) / 3;
  return dev / rs.length <= 22 ? c : null;
}

/**
 * El fondo de una composición (la foto no llena el cuadro): prolonga el fondo real del retrato con un
 * degradado limpio que se oscurece hacia las orillas. Solo lleva el color del telón: nunca la ropa ni la piel,
 * ni rasgos de la foto. Si el fondo no es liso, queda un degradado neutro del color oscuro del arte.
 */
async function backgroundLayer(
  ctx: RenderContext,
  W: number,
  H: number,
  placement: Placement,
  shade: string
): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  const { region } = placement;
  const bd = await portraitBackdrop(ctx.src.buffer);
  // Fondo que no es liso (ventana, escenario, calle): no hay un color que prolongar, y un gris plano a los lados de
  // una foto angosta deja un cuadro vacío. Se usa la misma foto, ampliada, muy desenfocada y oscurecida.
  if (!bd) return blurredBackdrop(ctx.src.buffer, W, H, shade);
  const cx = Math.round(region.left + region.width / 2);
  const cy = Math.round(region.top + region.height * 0.4);
  const r = Math.round(Math.max(W, H) * 0.9);
  const color = bd ? `rgb(${bd.r},${bd.g},${bd.b})` : mix(shade, '#ffffff', 0.08);
  const edge = bd ? 0.4 : 0.0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>
    <radialGradient id="r" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">
      <stop offset="0" stop-color="${color}" stop-opacity="1"/>
      <stop offset="0.55" stop-color="${color}" stop-opacity="${bd ? 0.9 : 0.7}"/>
      <stop offset="1" stop-color="${color}" stop-opacity="${edge}"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="${shade}"/><rect width="${W}" height="${H}" fill="url(#r)"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toBuffer();
}

/** La propia foto como fondo: cubre todo el cuadro, desenfocada y oscurecida, con las orillas hacia el color base. */
export async function blurredBackdrop(
  source: Buffer,
  W: number,
  H: number,
  shade: string
): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  // Se reduce primero (rápido y sin bordes duros) y se amplía después: dos pasadas, una operación de tamaño cada una.
  const small = await sharp(source)
    .flatten({ background: shade })
    .resize(Math.max(8, Math.round(W / 10)), Math.max(8, Math.round(H / 10)), { fit: 'cover' })
    .blur(7)
    .linear(0.45, 0)
    .modulate({ saturation: 0.85 })
    .jpeg({ quality: 92 })
    .toBuffer();
  const vignette = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>
    <radialGradient id="v" gradientUnits="userSpaceOnUse" cx="${W / 2}" cy="${H * 0.45}" r="${Math.round(Math.max(W, H) * 0.75)}">
      <stop offset="0.35" stop-color="${shade}" stop-opacity="0"/>
      <stop offset="1" stop-color="${shade}" stop-opacity="0.72"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#v)"/></svg>`;
  return sharp(small)
    .resize(W, H, { fit: 'fill' })
    .composite([{ input: Buffer.from(vignette), left: 0, top: 0 }])
    .jpeg({ quality: 94, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

/**
 * Lo que queda a la izquierda de una foto que va a la derecha del título: el borde izquierdo de la propia foto
 * prolongado hacia la izquierda (cada fila con su color, desenfocado) que se oscurece hacia el borde del cuadro.
 * Así la luz y el color de la escena siguen por debajo del texto y no queda un bloque oscuro pegado.
 */
export async function edgeSmear(
  photoRaw: Buffer,
  region: Rect,
  W: number,
  H: number,
  shade: string,
  width: number
): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  const strip = Math.max(3, Math.round(region.width * 0.05));
  const rows = new Float32Array(H * 3);
  for (let y = 0; y < H; y++) {
    const sy = clamp(y - region.top, 0, region.height - 1);
    let r = 0;
    let g = 0;
    let b = 0;
    for (let x = 0; x < strip; x++) {
      const i = (sy * region.width + x) * 3;
      r += photoRaw[i];
      g += photoRaw[i + 1];
      b += photoRaw[i + 2];
    }
    r /= strip;
    g /= strip;
    b /= strip;
    // Con el tono de la escena pero nunca más claro que un fondo: una prenda blanca en el borde no debe dejar una mancha gris.
    const y255 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const cap = 0.3 * 255;
    const f = y255 > cap ? cap / y255 : 1;
    rows[y * 3] = r * f;
    rows[y * 3 + 1] = g * f;
    rows[y * 3 + 2] = b * f;
  }
  const [sr, sg, sb] = parseHex(shade);
  const out = Buffer.alloc(width * H * 3);
  for (let x = 0; x < width; x++) {
    const t = x / Math.max(1, width - 1);
    const k = 0.3 + 0.7 * (t * t * (3 - 2 * t));
    for (let y = 0; y < H; y++) {
      const i = (y * width + x) * 3;
      out[i] = Math.round(sr + (rows[y * 3] - sr) * k);
      out[i + 1] = Math.round(sg + (rows[y * 3 + 1] - sg) * k);
      out[i + 2] = Math.round(sb + (rows[y * 3 + 2] - sb) * k);
    }
  }
  void W;
  return sharp(out, { raw: { width, height: H, channels: 3 } })
    .blur(Math.max(2, H * 0.05))
    .jpeg({ quality: 94, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

async function photoLayer(
  ctx: RenderContext,
  placement: Placement
): Promise<{ input: Buffer; left: number; top: number; raw?: boolean }> {
  const sharp = (await import('sharp')).default;
  const { region, crop } = placement;
  const rgb = await sharp(ctx.src.buffer)
    .flatten({ background: '#000000' })
    .extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
    .resize(region.width, region.height, { fit: 'fill', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer();
  return { input: rgb, left: region.left, top: region.top, raw: true };
}

// ---------------------------------------------------------------------------------------------------------
// Logos (PNG con transparencia): sobre un fondo liso, nunca recortados.

async function renderLogo(
  ctx: RenderContext,
  spec: VariantSpec,
  W: number,
  H: number,
  info: PosterInfo | undefined,
  kind: 'clean' | 'titled'
): Promise<RenderedVariant> {
  const sharp = (await import('sharp')).default;
  const { data } = await sharp(ctx.src.buffer)
    .resize(48, 48, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 128) {
      sum += luminance([data[i], data[i + 1], data[i + 2]]);
      n++;
    }
  }
  const darkLogo = n > 0 && sum / n < 0.25;
  const shade = shadeColor(ctx.palette);
  const bg = darkLogo ? '#EFEBE4' : shade;
  const text =
    info && kind === 'titled'
      ? buildTextBlock(posterTexts(info), spec, W, H, BRAND_CHAMPAGNE, true)
      : null;
  const wide = spec.textSide === 'left';
  const area: Rect = text
    ? wide
      ? { left: Math.round(W * 0.5), top: 0, width: Math.round(W * 0.5), height: H }
      : { left: 0, top: 0, width: W, height: Math.max(120, text.rect.top - Math.round(H * 0.04)) }
    : { left: 0, top: 0, width: W, height: H };
  const maxW = Math.round(area.width * 0.62);
  const maxH = Math.round(area.height * 0.6);
  const logo = await sharp(ctx.src.buffer)
    .resize(maxW, maxH, { fit: 'inside', withoutEnlargement: false })
    .toBuffer({ resolveWithObject: true });
  const left = Math.round(area.left + (area.width - logo.info.width) / 2);
  const top = Math.round(area.top + (area.height - logo.info.height) / 2);
  const layers: Array<{ input: Buffer; left: number; top: number }> = [
    { input: logo.data, left, top },
  ];
  if (text) {
    const accent = darkLogo ? '#7A6247' : BRAND_CHAMPAGNE;
    const block = buildTextBlock(posterTexts(info!), spec, W, H, accent, true);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${block.svg.replaceAll(WHITE, darkLogo ? '#1a1612' : WHITE)}</svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
  }
  const jpeg = await sharp({ create: { width: W, height: H, channels: 3, background: bg } })
    .composite(layers)
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return {
    jpeg,
    width: W,
    height: H,
    mode: 'compuesto',
    layout: 'ajustada',
    photo: { left, top, width: logo.info.width, height: logo.info.height },
    // El logo va entero y centrado en su zona: ahí está lo que no se debe cortar.
    focal: {
      x: Math.round(((left + logo.info.width / 2) / W) * 1000) / 1000,
      y: Math.round(((top + logo.info.height / 2) / H) * 1000) / 1000,
    },
  };
}

/** Rectángulo reducido `by` (0 a 0.5) por cada lado. */
function shrunk(r: Rect, by: number): Rect {
  return {
    left: r.left + r.width * by,
    top: r.top + r.height * by,
    width: r.width * (1 - 2 * by),
    height: r.height * (1 - 2 * by),
  };
}

/**
 * Rectángulo agrandado por cada lado (fracción del ancho y del alto). La caja de la cabeza que da la IA suele
 * quedar corta de los lados (cabello, orejas) y corrida hasta ~0.04: contra el texto se usa con holgura.
 */
function grown(r: Rect, fx: number, fy: number): Rect {
  return {
    left: r.left - r.width * fx,
    top: r.top - r.height * fy,
    width: r.width * (1 + 2 * fx),
    height: r.height * (1 + 2 * fy),
  };
}

/** Holgura con que una cabeza se compara contra el texto. */
const HEAD_FX = 0.35;
const HEAD_FY = 0.12;
/** Con el título a un lado (web) hay que dejar aire de una cabeza: ahí suelen estar la mano y el micrófono. */
const HEAD_FX_SIDE = 0.9;

// ---------------------------------------------------------------------------------------------------------
// Variante completa

export async function renderVariant(
  ctx: RenderContext,
  spec: VariantSpec,
  kind: 'clean' | 'titled',
  info?: PosterInfo
): Promise<RenderedVariant> {
  const sharp = (await import('sharp')).default;
  const { src, focal } = ctx;
  const titled = kind === 'titled' && Boolean(info);
  const focus = titled ? spec.titledFocus : spec.focus;
  const faceFraction = titled ? spec.titledFaceFraction : spec.faceFraction;

  const printed = ctx.analysis.hasText ? ctx.analysis.textBox : null;
  const heads = headsOf(focal);
  // Foto de grupo: no se encoge al grupo ni se corta a nadie; se recortan a las personas principales.
  const isGroup = isGroupShot(focal) && !printed;
  // Ícono: al protagonista se le deja aire hacia donde mira; en un grupo, dos caras completas.
  const coverOf = (ratio: number, at: { x: number; y: number }, useFraction: boolean): Rect => {
    const how = useFraction
      ? { faceFraction, text: printed, minWidth: spec.nominalW }
      : { text: printed };
    if (spec.name === 'icon') {
      return planIconCover(src, focal, ratio, at, {
        ...how,
        groupFaceFraction: useFraction && !spec.groupCrop ? faceFraction : undefined,
        group: isGroup,
      });
    }
    if (isGroup) {
      const fraction = useFraction && !spec.groupCrop ? faceFraction : undefined;
      return planGroupCover(src, focal, ratio, at, { text: printed, faceFraction: fraction });
    }
    return planCover(src, focal, ratio, at, how);
  };
  const fullCover = coverOf(spec.ratio, focus, true);
  // Un retrato cuya cabeza ya toca el borde de arriba de la propia foto no da aire arriba en un cuadro de cartel
  // (el cabello pegado o cortado): se compone, con la foto un poco más abajo sobre su fondo.
  const thinHead =
    spec.name !== 'icon' && !isGroup && Boolean(focal.face) && focal.face!.y < 0.12 * focal.face!.h;
  // En los cuadros altos se fuerza la composición solo si el recorte ya no puede subir más; en los anchos la foto
  // compuesta (la que lleva texto a un lado) baja por su cuenta, sin forzar la composición.
  const noHeadroom = thinHead && spec.textSide === 'bottom' && fullCover.top <= 1;
  const plan = planMode(src, fullCover, spec, {
    cutsText: cutsText(src, fullCover, printed) || noHeadroom,
  });
  const W = plan.width;
  const H = plan.height;

  if (ctx.src.hasAlpha) return renderLogo(ctx, spec, W, H, info, kind);

  const shade = shadeColor(ctx.palette);
  const accent = textAccent(ctx.palette, shade);
  const keep = keepBox(focal);

  const texts = titled ? posterTexts(info!) : null;
  const block = titled ? buildTextBlock(texts!, spec, W, H, accent, ctx.analysis.hasText) : null;
  const textRect: Rect | undefined = block
    ? {
        left: block.rect.left - Math.round(W * 0.01),
        top: block.rect.top - Math.round(H * 0.015),
        width: block.rect.width + Math.round(W * 0.02),
        height: block.rect.height + Math.round(H * 0.03),
      }
    : undefined;

  /** Zona de la cara en el archivo final, para una colocación dada. */
  const faceIn = (p: Placement, box: Box | null = keep): Rect | undefined => {
    if (!box) return undefined;
    const k = boxToRect(box, src);
    const sx = p.region.width / p.crop.width;
    const sy = p.region.height / p.crop.height;
    return {
      left: p.region.left + (k.left - p.crop.left) * sx,
      top: p.region.top + (k.top - p.crop.top) * sy,
      width: k.width * sx,
      height: k.height * sy,
    };
  };
  /** El punto focal en el archivo final, entre 0 y 1 (si el recorte lo dejó fuera, se pega al borde). */
  const focalIn = (p: Placement): { x: number; y: number } => {
    const at = faceIn(p, { x: focal.x, y: focal.y, w: 0, h: 0 });
    if (!at) return { x: 0.5, y: 0.5 };
    const r = (v: number) => Math.round(clamp(v, 0, 1) * 1000) / 1000;
    return { x: r(at.left / W), y: r(at.top / H) };
  };
  const headFx = spec.textSide === 'left' ? HEAD_FX_SIDE : HEAD_FX;
  const blocked = (p: Placement): boolean => {
    const f = faceIn(p);
    if (!f || !textRect) return false;
    // Contra el texto choca la cabeza (cabello a barbilla); la zona amplia solo sirve para no cortarla.
    const head = grown(faceIn(p, focal.face ?? keep) ?? f, headFx, HEAD_FY);
    // En un grupo, ninguna cabeza visible puede quedar bajo el texto o la etiqueta de la marca.
    const others = heads
      .map((h) => faceIn(p, h))
      .filter((r): r is Rect => Boolean(r))
      .filter((r) => intersects(r, { left: 0, top: 0, width: W, height: H }))
      .map((r) => grown(r, headFx, HEAD_FY));
    return (
      intersects(head, textRect) ||
      others.some((r) => intersects(r, textRect)) ||
      others.some((r) => Boolean(block?.mast && intersects(shrunk(r, 0.2), block.mast))) ||
      // La etiqueta de la marca es chica: solo importa si cae sobre el núcleo de la cara, no sobre el margen.
      Boolean(block?.mast && intersects(shrunk(head, 0.2), block.mast)) ||
      // La cara tampoco puede quedar cortada por el borde del cuadro.
      f.left < -1 ||
      f.top < -1 ||
      f.left + f.width > W + 1
    );
  };

  const full: Placement = {
    region: { left: 0, top: 0, width: W, height: H },
    crop: fullCover,
    layout: 'completa',
    needsBackground: false,
  };

  let placement: Placement;
  if (plan.mode === 'recorte') {
    placement = full;
    if (titled && blocked(full)) {
      // Primero se sube la cara dentro del mismo recorte; si no alcanza, se acomoda arriba o a la derecha.
      const lifted = [0.24, 0.19, 0.15]
        .map(
          (y): Placement => ({
            ...full,
            crop: coverOf(spec.ratio, { x: focus.x, y }, true),
          })
        )
        .filter((p) => !cutsText(src, p.crop, printed))
        .find((p) => !blocked(p));
      placement = lifted ?? splitPlacement();
    }
  } else {
    placement = splitPlacement();
  }

  function splitPlacement(): Placement {
    if (spec.textSide === 'left') {
      /** Foto a la derecha del texto (y el fondo prolongado a la izquierda), con la región que empieza en `from`. */
      const rightOf = (from: number): Placement => {
        // Con la cabeza pegada al borde de arriba de la foto, la foto baja un poco y el fondo llena el hueco.
        const region: Rect = titled
          ? { left: from, top: 0, width: W - from, height: H }
          : { left: 0, top: 0, width: W, height: H };
        const padTop = thinHead ? Math.round(H * 0.05) : 0;
        const box: Rect = { ...region, top: padTop, height: H - padTop };
        const cover = isGroup
          ? planGroupCover(
              src,
              focal,
              region.width / region.height,
              { x: 0.5, y: focus.y },
              {
                text: printed,
              }
            )
          : planCover(
              src,
              focal,
              region.width / region.height,
              { x: 0.5, y: focus.y },
              {
                text: printed,
              }
            );
        const fill = cover.width * MAX_UPSCALE >= region.width && !cutsText(src, cover, printed);
        return fill && plan.mode === 'recorte'
          ? { region, crop: cover, layout: 'derecha', needsBackground: titled }
          : fitPlacement(src, focal, box, {
              // Sin título la foto va al centro del cuadro: ahí no hay texto a un lado que le quite el lugar.
              x: 0.5,
              y: 0,
              vertical: 'top',
            });
      };
      if (!titled || !textRect) return rightOf(Math.round(W * 0.4));
      // La foto empieza donde termina el texto; si aun así una cabeza cae bajo las letras, se corre más a la derecha.
      const start = Math.max(
        Math.round(W * 0.4),
        textRect.left + textRect.width + Math.round(W * 0.02)
      );
      let tried = rightOf(start);
      for (const extra of [0, 0.05, 0.1]) {
        tried = rightOf(Math.min(Math.round(W * 0.62), start + Math.round(W * extra)));
        if (!blocked(tried)) break;
      }
      return tried;
    }
    const regionH = titled
      ? clamp(Math.round((textRect?.top ?? H * 0.62) + H * 0.1), Math.round(H * 0.4), H)
      : H;
    // Cabeza pegada al borde de arriba de la propia foto: la foto baja un poco y el hueco de arriba lo llena el fondo.
    const topPad = noHeadroom ? Math.round(H * 0.06) : 0;
    const region: Rect = { left: 0, top: topPad, width: W, height: regionH - topPad };
    const cover = (isGroup ? planGroupCover : planCover)(
      src,
      focal,
      W / region.height,
      { x: 0.5, y: Math.max(0.3, focus.y) },
      { text: printed }
    );
    const fill = cover.width * MAX_UPSCALE >= W && !cutsText(src, cover, printed);
    return fill && plan.mode === 'recorte'
      ? { region, crop: cover, layout: 'arriba', needsBackground: region.height < H }
      : fitPlacement(
          src,
          focal,
          // Foto compuesta: se acomoda arriba del texto, ni pegada al borde ni perdida en el fondo.
          { ...region, height: titled ? region.height : Math.round(H * 0.8) - topPad },
          { x: 0.5, y: 0, vertical: 'upper' }
        );
  }

  // --- dibujar
  const layers: Array<{
    input: Buffer;
    left: number;
    top: number;
    raw?: { width: number; height: number; channels: 3 | 4 };
  }> = [];
  const photo = await photoLayer(ctx, placement);
  const { region } = placement;
  const feather = featherSizes(region, placement.crop, W, H, src, printed);
  let leftRows: number[] | undefined;
  // Ninguna cabeza se oscurece por el degradado de los bordes: abajo y a los lados el degradado se acorta hasta
  // donde llega la cabeza y arriba (donde suele quedar) se acorta solo en las columnas de esa cabeza.
  let topCols: number[] | undefined;
  {
    const guard = Math.round(H * 0.015);
    const faces = [focal.face, ...heads]
      .map((h) => faceIn(placement, h))
      .filter((r): r is Rect => Boolean(r))
      .filter((r) => intersects(r, region));
    for (const r of faces) {
      feather.bottom = Math.min(
        feather.bottom,
        Math.max(0, region.top + region.height - (r.top + r.height) - guard)
      );
      if (placement.layout !== 'derecha') {
        feather.left = Math.min(feather.left, Math.max(0, r.left - region.left - guard));
        feather.right = Math.min(
          feather.right,
          Math.max(0, region.left + region.width - (r.left + r.width) - guard)
        );
      }
      const room = Math.max(0, r.top - region.top - guard);
      if (feather.top > room) {
        topCols ??= new Array<number>(region.width).fill(feather.top);
        const x0 = clamp(Math.round(r.left - region.left - r.width * 0.5), 0, region.width);
        const x1 = clamp(Math.round(r.left - region.left + r.width * 1.5), 0, region.width);
        for (let x = x0; x < x1; x++) topCols[x] = Math.min(topCols[x], room);
      }
    }
    if (topCols) {
      // Sin escalones: promedio móvil horizontal, sin subir lo que está bajo la cabeza.
      const raw = topCols;
      const span = Math.max(2, Math.round(region.width * 0.03));
      topCols = raw.map((v, x) => {
        let sum = 0;
        let n = 0;
        for (let k = Math.max(0, x - span); k <= Math.min(region.width - 1, x + span); k++) {
          sum += raw[k];
          n++;
        }
        return Math.min(v, sum / n);
      });
    }
  }
  let base: Buffer;
  if (placement.needsBackground) {
    base = await backgroundLayer(ctx, W, H, placement, shade);
  } else {
    base = await sharp({ create: { width: W, height: H, channels: 3, background: shade } })
      .jpeg()
      .toBuffer();
  }
  if (placement.layout === 'derecha' && titled && placement.needsBackground && photo.raw) {
    // Degradado largo: la foto entra poco a poco (sin pasar por una cabeza) y por debajo sigue su propio borde.
    const visible = heads
      .map((h) => faceIn(placement, h))
      .filter((r): r is Rect => Boolean(r))
      .filter((r) => intersects(r, { left: 0, top: 0, width: W, height: H }));
    const firstHead = visible.length ? Math.min(...visible.map((r) => r.left)) : Infinity;
    const longest = Math.round(region.width * 0.42);
    const room = firstHead - region.left - Math.round(W * 0.03);
    feather.left = Math.round(clamp(Math.min(longest, room), feather.left, region.width));
    // Por fila: donde hay una cabeza el degradado no la pasa; en el cuerpo y el fondo llega hasta su largo completo.
    const rowRoom = new Array<number>(region.height).fill(longest);
    const margin = Math.round(H * 0.05);
    for (const r of visible) {
      const space = clamp(r.left - region.left - Math.round(W * 0.03), feather.left, longest);
      const y0 = clamp(r.top - region.top - margin, 0, region.height);
      const y1 = clamp(r.top + r.height - region.top + margin, 0, region.height);
      for (let y = y0; y < y1; y++) rowRoom[y] = Math.min(rowRoom[y], space);
    }
    // Sin escalones: promedio móvil vertical.
    const span = Math.max(1, Math.round(H * 0.04));
    leftRows = rowRoom.map((_, y) => {
      let sum = 0;
      let n = 0;
      for (let k = Math.max(0, y - span); k <= Math.min(region.height - 1, y + span); k++) {
        sum += rowRoom[k];
        n++;
      }
      return sum / n;
    });
    // Donde la cabeza lo permite, la cola larga; nunca menos que el degradado base.
    leftRows = leftRows.map((v) => Math.max(feather.left, v));
    feather.left = Math.round(Math.max(...leftRows));
    const smearWidth = Math.min(W, region.left + feather.left);
    const smear = await edgeSmear(photo.input, region, W, H, shade, Math.max(8, smearWidth));
    base = await sharp(base)
      .composite([{ input: smear, left: 0, top: 0 }])
      .jpeg({ quality: 94, chromaSubsampling: '4:4:4' })
      .toBuffer();
  }
  const anyEdge =
    feather.top > 0 ||
    Boolean(topCols) ||
    feather.bottom > 0 ||
    feather.left > 0 ||
    feather.right > 0;
  if (anyEdge) {
    const alpha = featherAlpha(region.width, region.height, feather, leftRows, topCols);
    const rgba = await sharp(photo.input, {
      raw: { width: region.width, height: region.height, channels: 3 },
    })
      .joinChannel(alpha, { raw: { width: region.width, height: region.height, channels: 1 } })
      .png({ compressionLevel: 1 })
      .toBuffer();
    layers.push({ input: rgba, left: region.left, top: region.top });
  } else {
    const rgb = await sharp(photo.input, {
      raw: { width: region.width, height: region.height, channels: 3 },
    })
      .jpeg({ quality: 94 })
      .toBuffer();
    layers.push({ input: rgb, left: region.left, top: region.top });
  }
  // Lo más alto de cualquier cabeza visible, para que el velo de arriba no la oscurezca.
  const headTops = [focal.face, ...heads]
    .map((h) => faceIn(placement, h))
    .filter((r): r is Rect => Boolean(r))
    .filter((r) => r.top < H && r.top + r.height > 0 && r.left < W && r.left + r.width > 0)
    .map((r) => r.top);
  const headTop = headTops.length ? Math.min(...headTops) : undefined;
  const headBottoms = [focal.face, ...heads]
    .map((h) => faceIn(placement, h))
    .filter((r): r is Rect => Boolean(r))
    .filter((r) => r.top < H && r.top + r.height > 0 && r.left < W && r.left + r.width > 0)
    .map((r) => r.top + r.height);
  const headBottom = headBottoms.length ? Math.max(...headBottoms) : undefined;
  if (block) {
    layers.push({
      input: Buffer.from(
        gradientSvg(W, H, shade, spec, block.rect, block.svg, headTop, headBottom)
      ),
      left: 0,
      top: 0,
    });
  }
  const out = await sharp(base)
    .composite(layers)
    .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: block ? '4:4:4' : '4:2:0' })
    .toBuffer();

  return {
    jpeg: out,
    width: W,
    height: H,
    mode: plan.mode,
    layout: placement.layout,
    // La cara en sí (la zona de cuidado, con aire alrededor, es la que decide el acomodo).
    face: faceIn(placement, focal.face),
    heads: heads.map((h) => faceIn(placement, h)).filter((r): r is Rect => Boolean(r)),
    text: textRect,
    photo: placement.region,
    focal: focalIn(placement),
  };
}
