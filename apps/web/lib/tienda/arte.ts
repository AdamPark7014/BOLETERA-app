// Arte del evento (`artwork`) para las pantallas de compra: Evento, Elegir lugares y Pago.
// Contrato: docs/ARTE-DEL-EVENTO.md. Las rutas del arte llegan relativas a la API y la web las reescribe en
// next.config (`/media/art/:path*`). Sin `artwork` (evento viejo o aún generándose) cada pantalla usa su respaldo.
// Este archivo no importa nada: se prueba con `node --test` tal cual.

export type NombreVariante = 'icon' | 'card' | 'poster' | 'phone' | 'tablet' | 'web' | 'banner';

/** Una imagen del arte en sus tres formatos y los anchos menores que se pueden pedir con `?w=`. */
export type ArchivosArte = {
  name: string;
  width: number;
  height: number;
  /** Dónde cayó el punto focal DENTRO de esta imagen (0 a 1). */
  focal?: { x: number; y: number };
  jpg: string;
  webp: string;
  avif: string;
  widths: number[];
};

export type VarianteArte = {
  ratio: string;
  mode: 'recorte' | 'compuesto';
  clean: ArchivosArte;
  titled?: ArchivosArte;
};

/** `artwork` como llega en el detalle (completa) o en la cartelera (corta): aquí solo lo que se lee. */
export type ArteEvento = {
  version: 1;
  id: string;
  eventHue: number;
  focal?: { x: number; y: number };
  /** Forma corta. */
  kind?: string;
  credit?: string;
  /** Forma completa. */
  source?: {
    kind?: string;
    credit?: string;
    pageUrl?: string;
    author?: string;
    license?: string;
    attributionRequired?: boolean;
  };
  analysis?: { hasText?: boolean; subject?: string };
  hasText?: boolean;
  variants: Partial<Record<NombreVariante, VarianteArte>>;
};

const acotar = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Archivo de una variante. `clean` por omisión: la pantalla ya escribe el título; `titled` solo si la imagen va sola. */
export function archivosDe(
  arte: ArteEvento | null | undefined,
  variante: NombreVariante,
  conTitulo = false
): ArchivosArte | null {
  const v = arte?.variants?.[variante];
  if (!v) return null;
  if (conTitulo && v.titled) return v.titled;
  return v.clean ?? null;
}

/** `srcset` de un formato: los anchos menores con `?w=` y el archivo grande sin parámetro. */
export function srcsetDe(a: ArchivosArte, ext: 'avif' | 'webp' | 'jpg'): string {
  const base = a[ext];
  const menores = [...new Set(a.widths ?? [])]
    .filter((w) => w > 0 && w < a.width)
    .sort((x, y) => x - y)
    .map((w) => `${base}?w=${w} ${w}w`);
  return [...menores, `${base} ${a.width}w`].join(', ');
}

/** `src` de respaldo (JPG): el menor ancho publicado que cubra `ancho`, o el grande. */
export function srcJpg(a: ArchivosArte, ancho: number): string {
  const w = [...(a.widths ?? [])].sort((x, y) => x - y).find((n) => n >= ancho && n < a.width);
  return w ? `${a.jpg}?w=${w}` : a.jpg;
}

/** Punto focal de ESTA imagen; si no trae, el del evento; si no, un centro algo alto (donde suele estar la cara). */
export function focoDe(a: ArchivosArte | null, arte?: ArteEvento | null): { x: number; y: number } {
  const f = a?.focal ?? arte?.focal;
  const x = typeof f?.x === 'number' ? f.x : 0.5;
  const y = typeof f?.y === 'number' ? f.y : 0.4;
  return { x: acotar(x, 0, 1), y: acotar(y, 0, 1) };
}

/** `object-position` en porcentaje a partir de un foco. */
export const posicionDe = (f: { x: number; y: number }): string =>
  `${Math.round(f.x * 100)}% ${Math.round(f.y * 100)}%`;

export type Tono = { h: number; k: number };

/**
 * Matiz del evento y cuánta saturación lleva su fondo. Los cálidos (rojos, naranjas, dorados) se apagan para que
 * un evento sin color propio no quede «café»; los fríos van a todo color. Sin arte, el dorado de la marca (38).
 */
export function tonoDe(arte: ArteEvento | null | undefined): Tono {
  const raw = arte?.eventHue;
  const h =
    typeof raw === 'number' && Number.isFinite(raw) ? ((Math.round(raw) % 360) + 360) % 360 : 38;
  let k = 1;
  if (h >= 11 && h <= 65) k = 0.42;
  else if (h >= 330 || h <= 10) k = 0.5;
  else if (h >= 66 && h <= 160) k = 0.8;
  return { h, k };
}

/** Crédito de la foto que la licencia exige (CC BY…): vacío si no hace falta. */
export function creditoDe(arte: ArteEvento | null | undefined): {
  texto: string;
  url: string | null;
} {
  // La pantalla ya escribe «Foto:»; si el crédito llega con él, no se repite.
  const texto = (arte?.source?.credit ?? arte?.credit ?? '').trim().replace(/^foto:\s*/i, '');
  const url = arte?.source?.pageUrl?.trim() || null;
  return { texto, url: texto && url && /^https?:\/\//i.test(url) ? url : null };
}

/** El cartel ya trae título, fecha y lugar impresos: la pantalla no debe escribir nada encima. */
export const traeTextoImpreso = (arte: ArteEvento | null | undefined): boolean =>
  Boolean(arte?.analysis?.hasText ?? arte?.hasText);

/**
 * Lo que va en la pantalla grande del escenario 3D al elegir lugar: el arte apaisado del evento (banner, luego web), o
 * el banner o el póster sueltos; con su punto focal. null si el evento no trae ninguna imagen. Sin esto la pantalla del
 * visor queda apagada (negra), que fue lo que se vio en la tienda el 24-12-2026.
 */
/**
 * Lo que se ve en la pantalla del escenario mientras baja la foto: el nombre del evento sobre el tono del arte (nunca negro).
 */
export function pantallaEspera(
  arte: ArteEvento | null | undefined,
  titulo: string
): { espera: string; color: string } {
  const { h } = tonoDe(arte);
  return { espera: titulo, color: hslHex(h, 0.42, 0.3) };
}

function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function pantallaDe(
  arte: ArteEvento | null | undefined,
  bannerImage?: string | null,
  image?: string | null
): { url: string; foco: [number, number] } | null {
  for (const v of ['banner', 'web'] as const) {
    const a = archivosDe(arte, v);
    if (a?.jpg) {
      const f = focoDe(a, arte);
      return { url: srcJpg(a, 1536), foco: [f.x, f.y] };
    }
  }
  const suelta = bannerImage || image;
  if (!suelta) return null;
  const f = focoDe(null, arte);
  return { url: suelta, foco: [f.x, f.y] };
}
