// Los parámetros de /buscar (los mismos de `GET discovery/search`), sus etiquetas y sus direcciones.

import type { EventoApi } from './portada.ts';

export const CLAVES = [
  'q',
  'category',
  'genre',
  'city',
  'venueSlug',
  'artistSlug',
  'from',
  'to',
  'priceMax',
  'sale',
  'sort',
  'page',
  'vista',
] as const;

export type Clave = (typeof CLAVES)[number];
export type Filtros = Partial<Record<Clave, string>>;

export type Cuenta = { count: number };

export type RespuestaBusqueda = {
  items: EventoApi[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  sort: string;
  sortOptions: string[];
  facets?: {
    categories?: ({ key: string } & Cuenta)[];
    genres?: ({ name: string } & Cuenta)[];
    cities?: ({ name: string } & Cuenta)[];
    venues?: ({ slug: string; name: string } & Cuenta)[];
    sale?: ({ key: string } & Cuenta)[];
    priceMax?: ({ value: number } & Cuenta)[];
    /** Periodos con funciones («Cuándo»): hoy, finde, semana, mes y los once meses siguientes. */
    when?: ({ key: string; from: string; to: string } & Cuenta)[];
  };
};

export const VENTA: Record<string, string> = {
  onsale: 'En venta',
  presale: 'Preventa',
  lowstock: 'Últimos lugares',
  soldout: 'Agotado',
  closed: 'Venta cerrada',
};

export const ORDEN: Record<string, string> = {
  date: 'Fecha más cercana',
  popular: 'Más comprados',
  price: 'Precio menor',
  price_desc: 'Precio mayor',
  name: 'Nombre (A a Z)',
};

/** Formas de ver los resultados. No viaja al API: es solo de la pantalla. */
export const VISTAS = ['rejilla', 'lista', 'mapa'] as const;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Solo los parámetros conocidos y con forma válida: lo demás de la dirección no llega al API. */
export function leerFiltros(sp: Record<string, string | string[] | undefined>): Filtros {
  const f: Filtros = {};
  for (const k of CLAVES) {
    const v = sp[k];
    const t = (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 80);
    if (t) f[k] = t;
  }
  // Una fecha imposible («31 de febrero») haría fallar la búsqueda para siempre: se ignora.
  const existe = (v: string) =>
    FECHA.test(v) && Boolean(new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v));
  if (f.from && !existe(f.from)) delete f.from;
  if (f.to && !existe(f.to)) delete f.to;
  if (f.priceMax && !/^\d{1,7}$/.test(f.priceMax)) delete f.priceMax;
  if (f.page && !/^[1-9]\d{0,3}$/.test(f.page)) delete f.page;
  if (f.sale && !Object.hasOwn(VENTA, f.sale)) delete f.sale;
  if (f.sort && !Object.hasOwn(ORDEN, f.sort)) delete f.sort;
  if (f.vista && !VISTAS.some((v) => v === f.vista)) delete f.vista;
  if (f.category) f.category = f.category.toUpperCase();
  return f;
}

/** Buscar solo por texto, en la primera página: ahí caben los accesos directos al artista o al recinto. */
export const soloTexto = (f: Filtros): boolean =>
  Boolean(f.q) && CLAVES.every((k) => ['q', 'sort', 'vista'].includes(k) || !f[k]);

/** Los artistas que coinciden con lo escrito, en su orden, con la foto y las fechas del catálogo. */
export function artistasHallados<T extends { slug: string; upcomingCount?: number }>(
  sugeridos: { slug: string }[] | undefined,
  catalogo: T[] | null | undefined,
  max = 3
): T[] {
  const por = new Map((catalogo ?? []).map((a) => [a.slug, a]));
  return (sugeridos ?? [])
    .map((s) => por.get(s.slug))
    .filter((a): a is T => Boolean(a?.upcomingCount))
    .slice(0, max);
}

export function consulta(f: Filtros, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  for (const k of CLAVES) {
    const v = f[k];
    if (v) q.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

/** La dirección con un cambio de filtros; todo cambio que no sea de página vuelve a la primera. */
export function hrefCon(f: Filtros, cambio: Filtros): string {
  const nuevo: Filtros = { ...f, ...cambio };
  if (!('page' in cambio) && !('vista' in cambio)) delete nuevo.page;
  if (nuevo.page === '1') delete nuevo.page;
  const q = consulta(nuevo);
  return q ? `/buscar?${q}` : '/buscar';
}

/** Páginas que se enseñan: la primera, las vecinas y la última; `0` marca un salto. */
export function paginas(actual: number, total: number): number[] {
  const n = [...new Set([1, actual - 1, actual, actual + 1, total])]
    .filter((x) => x >= 1 && x <= total)
    .sort((a, b) => a - b);
  return n.flatMap((x, i) => (i && x - n[i - 1]! > 1 ? [0, x] : [x]));
}
