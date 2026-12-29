/**
 * La cartelera próxima de una tienda ya armada en memoria: de aquí salen la portada, la búsqueda y el
 * calendario sin volver a la base en cada visita. Solo datos públicos en `item`; lo demás sirve para
 * filtrar u ordenar y nunca se responde tal cual.
 */
import type { LowStock, PhaseWindow, SaleState } from './sale-state';

/** Lo que las secciones leen de cada evento de lista (la respuesta trae además el resto de la tarjeta). */
export type CardItem = {
  id: string;
  slug: string;
  title: string;
  startsAt: Date;
  timezone: string;
  category: string;
  genre: string | null;
  image: string | null;
  bannerImage: string | null;
  artwork: unknown;
  minPriceAllIn: number;
  offerCount: number;
  venue: {
    name: string;
    city: string;
    slug: string;
    latitude: number | null;
    longitude: number | null;
  };
  /** `venueCount`: en cuántos recintos están sus fechas próximas (una gira no es de un solo recinto). */
  series: { id: string; name: string; dateCount: number; venueCount?: number } | null;
  salesStartAt: Date | null;
  saleState: SaleState;
  presale: PhaseWindow | null;
  lowStock: LowStock | null;
  isSample: boolean;
};

export type CatalogArtist = {
  slug: string;
  name: string;
  image: string | null;
  genre: string | null;
  artwork: unknown;
};

export type CatalogEntry = {
  item: CardItem;
  /** Una tarjeta por espectáculo: la serie o, si no tiene, la función. */
  showKey: string;
  /** Día local del evento (AAAA-MM-DD, en su zona). */
  dayKey: string;
  searchText: string;
  artists: CatalogArtist[];
  venueId: string;
  /** Boletos vendidos en los últimos días. Cifra del organizador: solo ordena, no sale en ninguna respuesta. */
  sold: number;
  /** Fracción libre de boletos; `null` sin boletos cargados. */
  freeRatio: number | null;
};

export type CatalogVenue3d = {
  id: string;
  slug: string;
  name: string;
  city: string;
  image: string | null;
  totalCapacity: number;
  latitude: number | null;
  longitude: number | null;
};

export type Catalog = {
  /** Ordenadas por fecha. */
  entries: CatalogEntry[];
  /** Recintos con plano cargado y funciones próximas. */
  venues3d: CatalogVenue3d[];
};

/** Sin acentos ni mayúsculas: «Música» se encuentra con «musica». */
export function fold(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** AAAA-MM-DD del instante en la zona del evento. */
export function dayKeyOf(date: Date, timeZone: string): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormats.set(timeZone, format);
  }
  return format.format(date);
}

/** Un espectáculo: su primera función de la lista (la más próxima) y lo vendido entre todas. */
export type Show = { entry: CatalogEntry; sold: number };

export function showsOf(entries: CatalogEntry[]): Show[] {
  const shows = new Map<string, Show>();
  for (const entry of entries) {
    const show = shows.get(entry.showKey);
    if (show) show.sold += entry.sold;
    else shows.set(entry.showKey, { entry, sold: entry.sold });
  }
  return [...shows.values()];
}

export function countShows(entries: CatalogEntry[]): number {
  return new Set(entries.map((e) => e.showKey)).size;
}
