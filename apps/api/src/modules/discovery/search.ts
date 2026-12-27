/**
 * Búsqueda de la tienda sobre la cartelera en memoria: filtros, orden, páginas y conteo por opción.
 * Cada conteo aplica los demás filtros pero no el suyo, para poder cambiar de opción.
 */
import { BadRequestException } from '@nestjs/common';
import { CatalogEntry, countShows, dayKeyOf, fold, showsOf, Show } from './catalog';
import { topSellingShows } from './home';

export const PRICE_STEPS = [300, 500, 800, 1300] as const;
export const SALE_FILTERS = ['onsale', 'presale', 'lowstock', 'soldout', 'closed'] as const;
export const SEARCH_SORTS = ['date', 'price', 'price_desc', 'name', 'popular'] as const;
export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 60;
/** El mapa solo se ofrece si casi todos los resultados tienen coordenadas. */
export const MAP_MIN_COVERAGE = 0.8;

export type SearchSort = (typeof SEARCH_SORTS)[number];

export type SearchQuery = {
  q?: string;
  category?: string;
  genre?: string;
  city?: string;
  venueSlug?: string;
  artistSlug?: string;
  from?: string;
  to?: string;
  priceMax?: string;
  sale?: string;
  sort?: string;
  page?: string;
  limit?: string;
  /** `0` = una fila por función en vez de una por espectáculo. */
  grouped?: string;
};

type Dimension = 'category' | 'genre' | 'city' | 'venue' | 'price' | 'sale' | 'date';
type Test = (entry: CatalogEntry) => boolean;

const given = (value: string | undefined): string | undefined => {
  const text = value?.trim();
  return text && text.toUpperCase() !== 'ALL' ? text : undefined;
};

/** «AAAA-MM-DD» = el día del evento en su zona; con hora, el instante exacto. */
export function dateBound(value: string, edge: 'from' | 'to'): Test {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const at = Date.parse(day ? `${value}T00:00:00Z` : value);
  if (!Number.isFinite(at) || (day && new Date(at).toISOString().slice(0, 10) !== value))
    throw new BadRequestException(`Fecha inválida en «${edge}»: usa AAAA-MM-DD`);
  if (day) return edge === 'from' ? (e) => e.dayKey >= value : (e) => e.dayKey <= value;
  return edge === 'from'
    ? (e) => e.item.startsAt.getTime() >= at
    : (e) => e.item.startsAt.getTime() <= at;
}

function matchesSale(entry: CatalogEntry, sale: string): boolean {
  return sale === 'lowstock' ? !!entry.item.lowStock : entry.item.saleState === sale;
}

/** Sin zonas a la venta no hay precio que comparar. */
const priceOf = (entry: CatalogEntry) =>
  entry.item.offerCount > 0 ? entry.item.minPriceAllIn : null;

function underPrice(entry: CatalogEntry, max: number): boolean {
  const price = priceOf(entry);
  return price != null && price <= max;
}

function filtersOf(query: SearchQuery): Partial<Record<Dimension, Test>> {
  const tests: Partial<Record<Dimension, Test>> = {};
  const category = given(query.category)?.toUpperCase();
  const genre = fold(given(query.genre));
  const city = fold(given(query.city));
  const venue = given(query.venueSlug);
  const sale = given(query.sale);
  const priceMax = Number(given(query.priceMax));
  const from = given(query.from);
  const to = given(query.to);
  const bounds = [...(from ? [dateBound(from, 'from')] : []), ...(to ? [dateBound(to, 'to')] : [])];
  if (bounds.length) tests.date = (e) => bounds.every((test) => test(e));
  if (category) tests.category = (e) => e.item.category === category;
  if (genre) tests.genre = (e) => fold(e.item.genre) === genre;
  if (city) tests.city = (e) => fold(e.item.venue.city) === city;
  if (venue) tests.venue = (e) => e.item.venue.slug === venue;
  if (sale && (SALE_FILTERS as readonly string[]).includes(sale))
    tests.sale = (e) => matchesSale(e, sale);
  if (given(query.priceMax) && Number.isFinite(priceMax) && priceMax >= 0)
    tests.price = (e) => underPrice(e, priceMax);
  return tests;
}

function sorter(sort: SearchSort): (a: Show, b: Show) => number {
  const date = (a: Show, b: Show) =>
    a.entry.item.startsAt.getTime() - b.entry.item.startsAt.getTime() ||
    a.entry.item.title.localeCompare(b.entry.item.title, 'es');
  // Sin precio, al final en los dos sentidos.
  const price = (direction: 1 | -1) => (a: Show, b: Show) => {
    const x = priceOf(a.entry);
    const y = priceOf(b.entry);
    if (x === y) return date(a, b);
    if (x == null) return 1;
    if (y == null) return -1;
    return (x - y) * direction;
  };
  if (sort === 'price') return price(1);
  if (sort === 'price_desc') return price(-1);
  if (sort === 'popular') return (a, b) => b.sold - a.sold || date(a, b);
  if (sort === 'name')
    return (a, b) => a.entry.item.title.localeCompare(b.entry.item.title, 'es') || date(a, b);
  return date;
}

function options(
  entries: CatalogEntry[],
  keyOf: (entry: CatalogEntry) => string | null | undefined,
  count: (list: CatalogEntry[]) => number
) {
  const groups = new Map<string, CatalogEntry[]>();
  for (const entry of entries) {
    const key = keyOf(entry)?.trim();
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.entries()]
    .map(([key, list]) => ({ key, count: count(list), sample: list[0] }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, 'es'));
}

/**
 * «Cuándo»: las mismas fechas que ofrece la tienda, contadas con los días de México. Cada una se aplica con `from` y
 * `to`; los meses siguientes llevan de llave `AAAA-MM`.
 */
export function whenOptions(now: Date): { key: string; from: string; to: string }[] {
  const today = dayKeyOf(now, 'America/Mexico_City');
  const [year, month, date] = today.split('-').map(Number);
  const iso = (m: number, d: number) =>
    new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
  const day = (plus: number) => iso(month, date + plus);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  // En domingo, el fin de semana es hoy.
  const saturday = weekday === 0 ? -1 : 6 - weekday;
  return [
    { key: 'hoy', from: today, to: today },
    { key: 'finde', from: day(Math.max(0, saturday)), to: day(saturday + 1) },
    { key: 'semana', from: today, to: day(6) },
    { key: 'mes', from: today, to: iso(month + 1, 0) },
    // Un año completo: la tienda solo enseña los meses con funciones.
    ...Array.from({ length: 11 }, (_, i) => i + 1).map((k) => {
      const from = iso(month + k, 1);
      return { key: from.slice(0, 7), from, to: iso(month + k + 1, 0) };
    }),
  ];
}

export function searchCatalog(all: CatalogEntry[], query: SearchQuery, now: Date) {
  const words = fold(given(query.q)?.slice(0, 80)).split(/\s+/).filter(Boolean);
  const artist = given(query.artistSlug);
  const always: Test[] = [(e) => e.item.startsAt.getTime() >= now.getTime()];
  if (words.length) always.push((e) => words.every((w) => e.searchText.includes(w)));
  if (artist) always.push((e) => e.artists.some((a) => a.slug === artist));

  const upcoming = all.filter((e) => e.item.startsAt.getTime() >= now.getTime());
  const base = upcoming.filter((e) => always.every((test) => test(e)));
  const tests = filtersOf(query);
  const matching = (...skip: Dimension[]) =>
    base.filter((e) =>
      (Object.keys(tests) as Dimension[]).every((d) => skip.includes(d) || tests[d]!(e))
    );

  const grouped = query.grouped !== '0' && query.grouped !== 'false';
  const count = (list: CatalogEntry[]) => (grouped ? countShows(list) : list.length);
  const results = matching();
  const rows: Show[] = grouped
    ? showsOf(results)
    : results.map((entry) => ({ entry, sold: entry.sold }));

  // «Popular» solo se ofrece si hay ventas reales suficientes en la tienda.
  const demand = topSellingShows(upcoming).length > 0;
  const sortOptions = SEARCH_SORTS.filter((s) => s !== 'popular' || demand);
  const sort = sortOptions.find((s) => s === query.sort) ?? 'date';
  rows.sort(sorter(sort));

  const limit = Math.min(
    Math.max(parseInt(query.limit ?? '', 10) || DEFAULT_PAGE_SIZE, 1),
    MAX_PAGE_SIZE
  );
  const page = Math.max(parseInt(query.page ?? '', 10) || 1, 1);
  const located = rows.filter(
    (r) => r.entry.item.venue.latitude != null && r.entry.item.venue.longitude != null
  ).length;

  const saleBase = matching('sale');
  const priceBase = matching('price');
  const dateBase = matching('date');

  return {
    items: rows.slice((page - 1) * limit, page * limit).map((r) => r.entry.item),
    total: rows.length,
    page,
    limit,
    pages: Math.ceil(rows.length / limit),
    sort,
    sortOptions,
    map: rows.length > 0 && located / rows.length >= MAP_MIN_COVERAGE,
    facets: {
      categories: options(matching('category', 'genre'), (e) => e.item.category, count).map(
        ({ key, count: n }) => ({ key, count: n })
      ),
      genres: options(matching('genre'), (e) => e.item.genre, count).map(({ key, count: n }) => ({
        name: key,
        count: n,
      })),
      cities: options(matching('city', 'venue'), (e) => e.item.venue.city, count).map(
        ({ key, count: n }) => ({ name: key, count: n })
      ),
      venues: options(matching('venue'), (e) => e.item.venue.slug, count).map(
        ({ key, count: n, sample }) => ({ slug: key, name: sample.item.venue.name, count: n })
      ),
      sale: SALE_FILTERS.map((key) => ({
        key,
        count: count(saleBase.filter((e) => matchesSale(e, key))),
      })).filter((o) => o.count > 0),
      priceMax: PRICE_STEPS.map((value) => ({
        value,
        count: count(priceBase.filter((e) => underPrice(e, value))),
      })).filter((o) => o.count > 0),
      when: whenOptions(now)
        .map((o) => ({
          ...o,
          count: count(dateBase.filter((e) => e.dayKey >= o.from && e.dayKey <= o.to)),
        }))
        .filter((o) => o.count > 0),
    },
  };
}
