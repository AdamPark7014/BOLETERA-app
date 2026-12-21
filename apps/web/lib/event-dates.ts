/** Una fecha del evento, como la manda `GET /discovery/events/:slug`. */
export type EventDateOption = {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  venue: { name: string; city: string; timezone?: string | null };
  /** Zona IANA de esta fecha (la manda la API): su hora se lee en la del recinto. */
  timezone?: string | null;
  /** «Nueva fecha», «Última fecha»… */
  mark: string | null;
  soldOut: boolean;
};

type Grouped = {
  series?: { id: string; dateCount?: number } | null;
  dateCount?: number;
  offers?: { remainingQuantity?: number | null; isAvailable?: boolean | null }[];
};

function soldOut(event: Grouped): boolean {
  return !!event.offers?.length && event.offers.every((o) => o.remainingQuantity === 0);
}

/**
 * Un evento con varias fechas sale una sola vez, en el lugar de la primera y con cuántas fechas
 * tiene. Si la primera se agotó, se enseña la siguiente con boletos.
 */
export function onePerEvent<T extends Grouped>(events: T[]): T[] {
  const place = new Map<string, number>();
  const sizes = new Map<string, number>();
  const out: T[] = [];
  for (const event of events) {
    const id = event.series?.id;
    if (!id) {
      out.push(event);
      continue;
    }
    sizes.set(id, (sizes.get(id) ?? 0) + 1);
    const at = place.get(id);
    if (at === undefined) {
      place.set(id, out.length);
      out.push(event);
    } else if (soldOut(out[at]) && !soldOut(event)) {
      out[at] = event;
    }
  }
  return out.map((event) => {
    const id = event.series?.id;
    return id ? { ...event, dateCount: event.series?.dateCount ?? sizes.get(id) } : event;
  });
}
