/**
 * Arte automático del evento: póster vertical (3:4, `Event.image`) y portada horizontal (12:5,
 * `Event.bannerImage`) que se generan solos al crear el evento con IA.
 *
 * - Si el promotor subió el cartel oficial, el arte ES el cartel: el póster lo recorta a 3:4 y la
 *   portada lo pone sobre el mismo cartel desenfocado.
 * - Si no, se compone con la tipografía del evento (artista, fecha, recinto) sobre el render 3D del
 *   recinto (las portadas de `apps/web/public/demo/portadas`) o sobre un fondo de escenario, en el color
 *   que la IA sacó del cartel o del texto.
 * - Nunca se genera la cara de un artista: su imagen tiene dueño. La foto oficial entra solo como cartel.
 *
 * La parte de dibujo es pura (`posterSvg`) para poder probarla; `renderEventArt` usa sharp.
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export type PosterInfo = {
  title: string;
  /** Artista principal; si falta se usa el título. */
  headliner?: string;
  /** Abridores o invitados. */
  support?: string[];
  startsAt: Date;
  timeZone: string;
  venueName: string;
  city?: string;
  /** #RRGGBB que eligió la IA; vacío = dorado de la marca. */
  color?: string;
  category?: string;
  brand?: string;
};

export type ArtFormat = 'poster' | 'banner';
export const ART_SIZE: Record<ArtFormat, { width: number; height: number }> = {
  poster: { width: 1200, height: 1600 },
  banner: { width: 2400, height: 1000 },
};

const FONT = "Inter, 'Helvetica Neue', 'DejaVu Sans', Arial, sans-serif";
const BRAND_ACCENT = '#facc15';

export function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (c) =>
    c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c === '"' ? '&quot;' : '&apos;'
  );
}

export function accentColor(color?: string): string {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return BRAND_ACCENT;
  // Un color muy oscuro no se lee sobre el fondo negro del póster: se aclara.
  const n = parseInt(color.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma >= 90) return color.toLowerCase();
  const lift = (c: number) => Math.round(c + (255 - c) * 0.55);
  return `#${[lift(r), lift(g), lift(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** «SÁBADO 27 DE FEBRERO 2027 · 21:00» en la hora del recinto. */
export function posterDate(startsAt: Date, timeZone: string): { day: string; time: string } {
  const tz = safeZone(timeZone);
  const day = new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: tz,
  })
    .format(startsAt)
    .replace(',', '')
    .replace(/ de (\d{4})$/, ' $1');
  const time = new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  }).format(startsAt);
  return { day: day.toUpperCase(), time };
}

function safeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone: tz });
    return tz;
  } catch {
    return 'America/Mexico_City';
  }
}

/** Parte el nombre en líneas que quepan, sin cortar palabras ni poner puntos suspensivos. */
export function wrapWords(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= maxChars)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= maxLines) return lines;
  // Más líneas de las que caben: se juntan las últimas (el tamaño de letra se ajusta después).
  return [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(' ')];
}

/** Tamaño de letra para que la línea más larga quepa en el ancho (0.74 em por carácter: mayúsculas en negrita, y la letra del servidor es más ancha que Inter). */
function fitSize(lines: string[], width: number, max: number, min: number): number {
  const longest = Math.max(...lines.map((l) => l.length), 1);
  return Math.max(min, Math.min(max, Math.floor(width / (longest * 0.74))));
}

/** El subtítulo va en minúsculas: más angosto que el nombre, pero tampoco se puede salir del póster. */
function fitSubtitle(text: string, width: number, max: number): number {
  return fitSize([text.slice(0, Math.ceil(text.length * 0.8))], width, max, 22);
}

/** El título sin el artista y sin «(función de prueba)», como subtítulo («En Casa Tour»). */
export function subtitleOf(info: PosterInfo): string {
  const head = (info.headliner || '').trim();
  // Sin artista principal el título completo ya va como nombre: repetirlo como subtítulo lo duplicaba en el póster.
  if (!head) return '';
  let rest = info.title;
  if (head && rest.toLowerCase().startsWith(head.toLowerCase())) rest = rest.slice(head.length);
  return rest
    .replace(/^[\s·:\-–—|]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * La capa de texto y luces del arte, en SVG. Va encima del fondo (render del recinto o cartel); si
 * no hay fondo, `withStage` dibuja un escenario con haces de luz.
 */
export function posterSvg(info: PosterInfo, format: ArtFormat, withStage: boolean): string {
  const { width: W, height: H } = ART_SIZE[format];
  const accent = accentColor(info.color);
  const headliner = (info.headliner || info.title).toUpperCase();
  const subtitle = subtitleOf(info);
  const { day, time } = posterDate(info.startsAt, info.timeZone);
  const place = [info.venueName, info.city].filter(Boolean).join(' · ').toUpperCase();
  const support = (info.support ?? []).filter(Boolean).slice(0, 3);
  const brand = (info.brand || 'BLACK TICKET').toUpperCase();

  const stage = withStage
    ? `
  <rect width="${W}" height="${H}" fill="#07070a"/>
  <g opacity="0.55">
    <polygon points="${W * 0.18},0 ${W * 0.26},0 ${W * 0.62},${H} ${W * 0.3},${H}" fill="url(#beam)"/>
    <polygon points="${W * 0.74},0 ${W * 0.82},0 ${W * 0.7},${H} ${W * 0.38},${H}" fill="url(#beam)"/>
    <polygon points="${W * 0.47},0 ${W * 0.53},0 ${W * 0.66},${H} ${W * 0.34},${H}" fill="url(#beam)" opacity="0.7"/>
  </g>
  <ellipse cx="${W / 2}" cy="${H * 0.98}" rx="${W * 0.7}" ry="${H * 0.16}" fill="${accent}" opacity="0.18"/>`
    : '';

  const shade = `
  <rect width="${W}" height="${H}" fill="url(#shade)"/>`;

  if (format === 'poster') {
    const nameLines = wrapWords(headliner, 14, 3);
    const nameSize = fitSize(nameLines, W - 160, 150, 64);
    const nameTop = H * 0.56 - (nameLines.length - 1) * nameSize * 0.95;
    const name = nameLines
      .map(
        (l, i) =>
          `<text x="80" y="${Math.round(nameTop + i * nameSize * 0.95)}" font-size="${nameSize}" font-weight="800" letter-spacing="-1" fill="#ffffff">${escapeXml(l)}</text>`
      )
      .join('\n  ');
    const afterName = nameTop + (nameLines.length - 1) * nameSize * 0.95;
    const sub = subtitle
      ? `<text x="80" y="${Math.round(afterName + 74)}" font-size="${fitSubtitle(subtitle, W - 160, 46)}" font-weight="600" fill="${accent}">${escapeXml(subtitle)}</text>`
      : '';
    const guests = support.length
      ? `<text x="80" y="${Math.round(afterName + (subtitle ? 136 : 74))}" font-size="32" font-weight="500" fill="#d4d4d8">${escapeXml(`Invitados: ${support.join(', ')}`)}</text>`
      : '';
    return svgDoc(
      W,
      H,
      accent,
      `${stage}${shade}
  <rect x="80" y="96" width="120" height="8" rx="4" fill="${accent}"/>
  <text x="80" y="170" font-size="34" font-weight="700" letter-spacing="6" fill="#ffffff">${escapeXml(brand)}</text>
  ${name}
  ${sub}
  ${guests}
  <rect x="80" y="${H - 300}" width="${W - 160}" height="2" fill="#ffffff" opacity="0.25"/>
  <text x="80" y="${H - 220}" font-size="44" font-weight="800" fill="#ffffff">${escapeXml(day)}</text>
  <text x="80" y="${H - 160}" font-size="38" font-weight="600" fill="${accent}">${escapeXml(time)} H</text>
  <text x="80" y="${H - 100}" font-size="30" font-weight="500" letter-spacing="2" fill="#e4e4e7">${escapeXml(place)}</text>`
    );
  }

  // Portada 12:5: el texto a la izquierda, el recinto respira a la derecha.
  const nameLines = wrapWords(headliner, 16, 2);
  const nameSize = fitSize(nameLines, W * 0.55, 170, 80);
  const nameTop = H * 0.5 - ((nameLines.length - 1) * nameSize * 0.95) / 2;
  const name = nameLines
    .map(
      (l, i) =>
        `<text x="140" y="${Math.round(nameTop + i * nameSize * 0.95)}" font-size="${nameSize}" font-weight="800" letter-spacing="-1" fill="#ffffff">${escapeXml(l)}</text>`
    )
    .join('\n  ');
  const afterName = nameTop + (nameLines.length - 1) * nameSize * 0.95;
  return svgDoc(
    W,
    H,
    accent,
    `${stage}
  <rect width="${W}" height="${H}" fill="url(#side)"/>
  <rect x="140" y="140" width="140" height="10" rx="5" fill="${accent}"/>
  <text x="140" y="222" font-size="40" font-weight="700" letter-spacing="8" fill="#ffffff">${escapeXml(brand)}</text>
  ${name}
  ${subtitle ? `<text x="140" y="${Math.round(afterName + 90)}" font-size="${fitSubtitle(subtitle, W * 0.55, 56)}" font-weight="600" fill="${accent}">${escapeXml(subtitle)}</text>` : ''}
  <text x="140" y="${H - 170}" font-size="48" font-weight="800" fill="#ffffff">${escapeXml(`${day} · ${time} H`)}</text>
  <text x="140" y="${H - 105}" font-size="36" font-weight="500" letter-spacing="2" fill="#e4e4e7">${escapeXml(place)}</text>`
  );
}

function svgDoc(W: number, H: number, accent: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
  <defs>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0.55"/>
      <stop offset="0.35" stop-color="#000" stop-opacity="0.1"/>
      <stop offset="0.6" stop-color="#000" stop-opacity="0.65"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.92"/>
    </linearGradient>
    <linearGradient id="side" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#000" stop-opacity="0.9"/>
      <stop offset="0.5" stop-color="#000" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.75"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </linearGradient>
  </defs>${body}
</svg>`;
}

/** Sombra de la portada: oscurece la izquierda, donde la ficha pone el título y el botón. */
export function bannerShadeSvg(width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="s" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.85"/><stop offset="0.55" stop-color="#000" stop-opacity="0.35"/><stop offset="1" stop-color="#000" stop-opacity="0.1"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/></svg>`;
}

/** Render 3D del recinto que sirve de fondo, por nombre del recinto (o por categoría si no hay). */
export function backdropFor(venueName: string, category?: string): string | null {
  const v = venueName.toLowerCase();
  const byVenue: Array<[RegExp, string]> = [
    [/metropolitano/, 'metropolitano-gala'],
    [/gnp/, 'gnp-concierto'],
    [/arena (cdmx|ciudad de m)/, 'arena-cdmx'],
    [/arena monterrey/, 'arena-monterrey'],
    [/citibanamex/, 'citibanamex'],
    [/metropolitan/, 'teatro-metropolitan'],
    [/degollado/, 'teatro-degollado'],
  ];
  const hit = byVenue.find(([re]) => re.test(v));
  if (hit) return hit[1];
  if (category === 'COMEDY') return 'comedia-abierta';
  return null;
}

function backdropsDir(): string {
  return resolve(
    process.env.POSTER_BACKDROPS_DIR ||
      join(process.cwd(), '..', 'web', 'public', 'demo', 'portadas')
  );
}

export function postersDir(): string {
  return resolve(process.env.POSTERS_DIR || join(process.cwd(), 'storage', 'posters'));
}

/** Nombre de archivo seguro para un evento y formato. */
export function artFileName(eventId: string, format: ArtFormat, stamp: number): string {
  return `${eventId.replace(/[^a-z0-9]/gi, '')}-${format}-${stamp.toString(36)}.jpg`;
}

/**
 * Dibuja y guarda el póster y la portada. Devuelve las rutas públicas (`/media/posters/…`), que la web
 * sirve con su propia dirección (rewrite al API) para que el optimizador de imágenes las encuentre.
 */
export async function renderEventArt(
  eventId: string,
  info: PosterInfo,
  cartel?: Buffer | null,
  now = Date.now(),
  /** Foto real del artista: va de fondo con la tipografía del evento encima (en vez del recinto). */
  photo?: Buffer | null
): Promise<{ image: string; bannerImage: string }> {
  // sharp se carga aquí: si falta el binario, crear el evento sigue funcionando sin arte.
  const sharp = (await import('sharp')).default;
  const dir = postersDir();
  await mkdir(dir, { recursive: true });

  const backdropName = cartel ? null : backdropFor(info.venueName, info.category);
  const backdropPath = backdropName ? join(backdropsDir(), `${backdropName}.jpg`) : null;
  const backdrop = backdropPath && existsSync(backdropPath) ? backdropPath : null;

  const out: Record<ArtFormat, string> = { poster: '', banner: '' };
  for (const format of ['poster', 'banner'] as const) {
    const { width, height } = ART_SIZE[format];
    let img: Buffer;
    if (cartel && format === 'poster') {
      // El cartel oficial es el póster tal cual: solo se ajusta a 3:4 sin deformarlo.
      img = await sharp(cartel)
        .rotate()
        .resize(width, height, { fit: 'cover', position: 'attention' })
        .jpeg({ quality: 86 })
        .toBuffer();
    } else if (cartel) {
      const bg = await sharp(cartel)
        .rotate()
        .resize(width, height, { fit: 'cover' })
        .blur(40)
        .modulate({ brightness: 0.55 })
        .toBuffer();
      const fg = await sharp(cartel)
        .rotate()
        .resize({ height: height - 120, width: width - 240, fit: 'inside' })
        .toBuffer();
      img = await sharp(bg)
        .composite([{ input: fg, gravity: 'east' }])
        .jpeg({ quality: 86 })
        .toBuffer();
    } else {
      const base = photo
        ? sharp(photo).rotate().resize(width, height, { fit: 'cover', position: 'attention' })
        : backdrop
          ? sharp(backdrop).resize(width, height, {
              fit: 'cover',
              position: format === 'poster' ? 'centre' : 'right',
            })
          : sharp({ create: { width, height, channels: 3, background: '#07070a' } });
      // La portada va detrás del título que ya escribe la ficha: sin texto propio, o se lee doble.
      const layer = Buffer.from(
        format === 'banner'
          ? bannerShadeSvg(width, height)
          : posterSvg(info, format, !backdrop && !photo)
      );
      img = await base
        .composite([{ input: layer, top: 0, left: 0 }])
        .jpeg({ quality: 86 })
        .toBuffer();
    }
    const file = artFileName(eventId, format, now);
    await writeFile(join(dir, file), img);
    out[format] = `/media/posters/${file}`;
  }
  return { image: out.poster, bannerImage: out.banner };
}
