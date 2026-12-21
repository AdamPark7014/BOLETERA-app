// Arte del evento (`artwork`) listo para pintar en las listas del panel: qué archivo, en qué formatos y a qué
// anchos, con qué punto focal y qué matiz. Contrato: docs/ARTE-DEL-EVENTO.md.
// Las rutas del arte llegan relativas a la base de la API (la que ya incluye `/api/v1`); el panel no reescribe
// `/media/art`, así que se les antepone esa base. Módulo puro y sin imports, para probarlo con `node --test`.

export type NombreVariante = 'icon' | 'card' | 'poster' | 'phone' | 'tablet' | 'web' | 'banner';

export type ArchivosArte = {
  name?: string;
  width: number;
  height?: number;
  /** Dónde cayó el punto focal DENTRO de esta imagen (0 a 1). */
  focal?: { x: number; y: number };
  jpg: string;
  webp?: string;
  avif?: string;
  widths?: number[];
};

export type VarianteArte = {
  ratio?: string;
  mode?: string;
  clean?: ArchivosArte;
  titled?: ArchivosArte;
};

/** Lo que el panel necesita del arte; sirve tanto la forma corta como la guardada en el evento. */
export type ArteEvento = {
  id?: string;
  eventHue?: number;
  focal?: { x: number; y: number };
  palette?: { hue?: number };
  variants?: Partial<Record<NombreVariante, VarianteArte>>;
};

export const MATIZ_MARCA = 38;

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Acepta lo que llegue en `artwork` y devuelve solo lo que tiene la forma mínima; si no, `null` (usar el respaldo). */
export function arteDe(raw: unknown): ArteEvento | null {
  if (!esObjeto(raw) || !esObjeto(raw.variants)) return null;
  return raw as ArteEvento;
}

export function archivosDe(
  arte: ArteEvento | null | undefined,
  variante: NombreVariante,
  conTitulo = false
): ArchivosArte | null {
  const v = arte?.variants?.[variante];
  if (!v) return null;
  const a = conTitulo && v.titled ? v.titled : v.clean;
  return a && typeof a.jpg === 'string' && a.jpg !== '' && Number.isFinite(a.width) ? a : null;
}

/** `/media/art/…` (relativa a la API) a una URL absoluta; las que ya son absolutas se dejan. */
export function rutaArte(base: string, ruta: string): string {
  if (/^https?:\/\//i.test(ruta) || ruta.startsWith('data:')) return ruta;
  const b = base.replace(/\/+$/, '');
  return `${b}${ruta.startsWith('/') ? '' : '/'}${ruta}`;
}

/** `srcset` de un formato: los anchos menores con `?w=` y el archivo grande sin parámetro. */
export function srcsetDe(
  a: ArchivosArte,
  ext: 'avif' | 'webp' | 'jpg',
  base: string
): string | null {
  const ruta = a[ext];
  if (!ruta) return null;
  const url = rutaArte(base, ruta);
  const menores = [...new Set(a.widths ?? [])]
    .filter((w) => w > 0 && w < a.width)
    .sort((x, y) => x - y)
    .map((w) => `${url}?w=${w} ${w}w`);
  return [...menores, `${url} ${a.width}w`].join(', ');
}

/** `src` de respaldo (JPG): el ancho menor que cubra `ancho`, o el grande. */
export function srcJpg(a: ArchivosArte, ancho: number, base: string): string {
  const url = rutaArte(base, a.jpg);
  const w = [...(a.widths ?? [])].sort((x, y) => x - y).find((n) => n >= ancho && n < a.width);
  return w ? `${url}?w=${w}` : url;
}

const acotar = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** `object-position` de esta imagen: su foco; si no trae, el del evento; si no, un centro algo alto (donde suele estar la cara). */
export function posicionDe(a: ArchivosArte | null, arte: ArteEvento | null | undefined): string {
  const f = a?.focal ?? arte?.focal;
  const x = typeof f?.x === 'number' && Number.isFinite(f.x) ? acotar(f.x, 0, 1) : 0.5;
  const y = typeof f?.y === 'number' && Number.isFinite(f.y) ? acotar(f.y, 0, 1) : 0.4;
  return `${Math.round(x * 100)}% ${Math.round(y * 100)}%`;
}

/** Matiz del tema del evento (0 a 359); sin arte o sin color, el dorado de la marca (38). */
export function matizDe(arte: ArteEvento | null | undefined): number {
  const crudo = arte?.eventHue ?? arte?.palette?.hue;
  return typeof crudo === 'number' && Number.isFinite(crudo)
    ? ((Math.round(crudo) % 360) + 360) % 360
    : MATIZ_MARCA;
}
