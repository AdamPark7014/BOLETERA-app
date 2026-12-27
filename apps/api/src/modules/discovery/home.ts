/**
 * Portada de la tienda: cada sección sale solo si los datos reales llegan a su umbral; si no, va vacía o
 * `null` y la pantalla la esconde. Nunca se rellena con otra cosa. Contrato: SPEC-DELTA, 25-12-2026.
 */
import {
  Catalog,
  CatalogArtist,
  CatalogEntry,
  CardItem,
  Show,
  dayKeyOf,
  fold,
  showsOf,
} from './catalog';

export const HOME = {
  HERO_MAX: 5,
  CATEGORIES_MIN: 2,
  WEEK_DAYS: 7,
  WEEK_MIN: 3,
  WEEK_MAX: 30,
  PRESALES_MAX: 4,
  CALENDAR_DAYS: 90,
  CALENDAR_MIN: 10,
  CITY_MIN: 3,
  CITIES_MIN: 2,
  VENUES3D_MIN: 3,
  VENUES3D_MAX: 12,
  ARTISTS_MIN: 6,
  ARTIST_DATES_MIN: 2,
  ARTISTS_MAX: 12,
  TOURS_MIN: 3,
  TOUR_DATES_MIN: 2,
  TOURS_MAX: 12,
  THEATER_MIN: 4,
  FAMILY_MIN: 3,
  ROW_MAX: 12,
  LOW_STOCK_MIN: 3,
  /** «Lo más comprado»: ventana, boletos mínimos por espectáculo y espectáculos mínimos. */
  DEMAND_DAYS: 30,
  DEMAND_MIN_TICKETS: 10,
  DEMAND_MIN_SHOWS: 5,
  TOP_MAX: 10,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Los espectáculos con ventas suficientes, del más al menos comprado; vacío si no son bastantes. */
export function topSellingShows(entries: CatalogEntry[]): Show[] {
  const sellers = showsOf(entries)
    .filter((s) => s.sold >= HOME.DEMAND_MIN_TICKETS)
    .sort((a, b) => b.sold - a.sold || a.entry.item.title.localeCompare(b.entry.item.title, 'es'));
  return sellers.length >= HOME.DEMAND_MIN_SHOWS ? sellers : [];
}

function atLeast<T>(list: T[], min: number, max: number): T[] {
  return list.length >= min ? list.slice(0, max) : [];
}

function countBy<T>(list: T[], keyOf: (item: T) => string | null | undefined) {
  const counts = new Map<string, number>();
  for (const item of list) {
    const key = keyOf(item)?.trim();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
}

function hero(entries: CatalogEntry[]): CardItem[] {
  const shows = showsOf(entries);
  const buyable = shows.filter(
    (s) => s.entry.item.saleState === 'onsale' || s.entry.item.saleState === 'presale'
  );
  const art = (s: Show) => (s.entry.item.artwork || s.entry.item.bannerImage ? 1 : 0);
  return (buyable.length ? buyable : shows)
    .sort(
      (a, b) =>
        art(b) - art(a) ||
        b.sold - a.sold ||
        a.entry.item.startsAt.getTime() - b.entry.item.startsAt.getTime()
    )
    .slice(0, HOME.HERO_MAX)
    .map((s) => s.entry.item);
}

function categories(entries: CatalogEntry[]) {
  const list = countBy(entries, (e) => e.item.category).map(([key, count]) => {
    const genres = countBy(
      entries.filter((e) => e.item.category === key),
      (e) => e.item.genre
    ).map(([name, total]) => ({ name, count: total }));
    // Subcategorías solo cuando hay de dónde escoger.
    return { key, count, genres: genres.length >= 2 ? genres : [] };
  });
  return atLeast(list, HOME.CATEGORIES_MIN, list.length);
}

function thisWeek(entries: CatalogEntry[], requested: string | undefined, now: Date) {
  const until = now.getTime() + HOME.WEEK_DAYS * DAY_MS;
  const week = entries.filter((e) => e.item.startsAt.getTime() <= until);
  const byCity = countBy(week, (e) => e.item.venue.city).filter(([, n]) => n >= HOME.WEEK_MIN);
  const city = byCity.find(([name]) => fold(name) === fold(requested))?.[0] ?? byCity[0]?.[0];
  if (!city) return null;
  return {
    city,
    requestedCity: requested?.trim() || null,
    items: week
      .filter((e) => fold(e.item.venue.city) === fold(city))
      .slice(0, HOME.WEEK_MAX)
      .map((e) => e.item),
  };
}

function presales(entries: CatalogEntry[], now: Date): CardItem[] {
  // El momento que sigue: cuándo abre o, si ya abrió la preventa, cuándo termina.
  const next = (item: CardItem) => {
    const at = now.getTime();
    const opens = item.salesStartAt?.getTime();
    if (opens && opens > at) return opens;
    const phase = item.presale;
    if (!phase) return Number.MAX_SAFE_INTEGER;
    return phase.startsAt.getTime() > at ? phase.startsAt.getTime() : phase.endsAt.getTime();
  };
  return showsOf(entries.filter((e) => e.item.saleState === 'presale'))
    .map((s) => s.entry.item)
    .sort((a, b) => next(a) - next(b))
    .slice(0, HOME.PRESALES_MAX);
}

function calendar(entries: CatalogEntry[], now: Date) {
  const until = new Date(now.getTime() + HOME.CALENDAR_DAYS * DAY_MS);
  const total = entries.filter((e) => e.item.startsAt.getTime() <= until.getTime()).length;
  if (total < HOME.CALENDAR_MIN) return null;
  return {
    from: dayKeyOf(now, 'America/Mexico_City'),
    to: dayKeyOf(until, 'America/Mexico_City'),
    total,
  };
}

function cities(entries: CatalogEntry[]) {
  const list = countBy(entries, (e) => e.item.venue.city)
    .filter(([, n]) => n >= HOME.CITY_MIN)
    .map(([name, count]) => ({ name, count }));
  return atLeast(list, HOME.CITIES_MIN, list.length);
}

function venues3d(catalog: Catalog) {
  const counts = new Map(countBy(catalog.entries, (e) => e.venueId));
  const list = catalog.venues3d
    .map((venue) => ({ ...venue, eventCount: counts.get(venue.id) ?? 0 }))
    .filter((venue) => venue.eventCount > 0)
    .sort((a, b) => b.eventCount - a.eventCount || a.name.localeCompare(b.name, 'es'));
  return atLeast(list, HOME.VENUES3D_MIN, HOME.VENUES3D_MAX);
}

type ArtistDates = { artist: CatalogArtist; dates: CatalogEntry[]; sold: number };

function artistDates(entries: CatalogEntry[]): ArtistDates[] {
  const artists = new Map<string, ArtistDates>();
  for (const entry of entries) {
    for (const artist of entry.artists) {
      const row = artists.get(artist.slug) ?? { artist, dates: [], sold: 0 };
      row.dates.push(entry);
      row.sold += entry.sold;
      artists.set(artist.slug, row);
    }
  }
  return [...artists.values()].sort(
    (a, b) =>
      b.sold - a.sold ||
      b.dates.length - a.dates.length ||
      a.artist.name.localeCompare(b.artist.name, 'es')
  );
}

const citiesOf = (dates: CatalogEntry[]) => [...new Set(dates.map((e) => e.item.venue.city))];

function touringArtists(rows: ArtistDates[]) {
  const list = rows
    .filter((r) => r.dates.length >= HOME.ARTIST_DATES_MIN)
    .map(({ artist, dates }) => ({
      ...artist,
      upcomingCount: dates.length,
      nextDate: dates[0].item.startsAt,
      nextDateTimezone: dates[0].item.timezone,
      cities: citiesOf(dates).slice(0, 4),
      cityCount: citiesOf(dates).length,
    }));
  return atLeast(list, HOME.ARTISTS_MIN, HOME.ARTISTS_MAX);
}

/** Series con varias fechas y, además, artistas cuyas fechas no sean una sola de esas series. */
function tours(entries: CatalogEntry[], rows: ArtistDates[]) {
  const bySeries = new Map<string, CatalogEntry[]>();
  for (const entry of entries) {
    if (!entry.item.series) continue;
    const dates = bySeries.get(entry.item.series.id) ?? [];
    dates.push(entry);
    bySeries.set(entry.item.series.id, dates);
  }
  const card = (
    type: 'series' | 'artist',
    name: string,
    slug: string | null,
    dates: CatalogEntry[]
  ) => ({
    type,
    name,
    slug,
    dates: dates.length,
    cities: citiesOf(dates),
    item: dates[0].item,
  });
  const series = [...bySeries.values()]
    .filter((dates) => dates.length >= HOME.TOUR_DATES_MIN)
    .map((dates) => card('series', dates[0].item.series!.name, null, dates));
  const artists = rows
    .filter((r) => r.dates.length >= HOME.TOUR_DATES_MIN)
    .filter((r) => !(r.dates[0].item.series && new Set(r.dates.map((e) => e.showKey)).size === 1))
    .map((r) => card('artist', r.artist.name, r.artist.slug, r.dates));
  const list = [...series, ...artists].sort(
    (a, b) => b.dates - a.dates || a.name.localeCompare(b.name, 'es')
  );
  return atLeast(list, HOME.TOURS_MIN, HOME.TOURS_MAX);
}

function categoryRow(entries: CatalogEntry[], category: string, min: number): CardItem[] {
  const items = showsOf(entries.filter((e) => e.item.category === category)).map(
    (s) => s.entry.item
  );
  return atLeast(items, min, HOME.ROW_MAX);
}

function lowStock(entries: CatalogEntry[]): CardItem[] {
  const scarce = showsOf(entries.filter((e) => e.item.lowStock))
    .sort((a, b) => (a.entry.freeRatio ?? 1) - (b.entry.freeRatio ?? 1))
    .map((s) => s.entry.item);
  return atLeast(scarce, HOME.LOW_STOCK_MIN, HOME.ROW_MAX);
}

export function buildHome(catalog: Catalog, options: { city?: string; now: Date }) {
  const { now } = options;
  // La caché puede tener segundos: lo que ya empezó no se anuncia.
  const entries = catalog.entries.filter((e) => e.item.startsAt.getTime() >= now.getTime());
  const artists = artistDates(entries);
  return {
    hero: hero(entries),
    categories: categories(entries),
    thisWeek: thisWeek(entries, options.city, now),
    topSelling: topSellingShows(entries)
      .slice(0, HOME.TOP_MAX)
      .map((s) => s.entry.item),
    presales: presales(entries, now),
    calendar: calendar(entries, now),
    cities: cities(entries),
    venues3d: venues3d({ ...catalog, entries }),
    artists: touringArtists(artists),
    tours: tours(entries, artists),
    theater: categoryRow(entries, 'THEATER', HOME.THEATER_MIN),
    family: categoryRow(entries, 'FAMILY', HOME.FAMILY_MIN),
    lowStock: lowStock(entries),
  };
}
