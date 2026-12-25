/** Calendario de la tienda: funciones próximas por día (en la zona de cada evento). */
import { BadRequestException } from '@nestjs/common';
import { CatalogEntry, fold } from './catalog';

/** Un trimestre como mucho por petición. */
export const CALENDAR_MAX_DAYS = 93;
/** Funciones que se detallan por día; `total` cuenta todas. */
export const CALENDAR_EVENTS_PER_DAY = 12;

export type CalendarQuery = {
  month?: string;
  from?: string;
  to?: string;
  city?: string;
  category?: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function dayMs(value: string, name: string): number {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== value)
    throw new BadRequestException(`Fecha inválida en «${name}»: usa AAAA-MM-DD`);
  return at;
}

/** `month=AAAA-MM` o `from`/`to`; sin nada, el mes en curso de México. */
export function calendarRange(query: CalendarQuery, now: Date): { from: string; to: string } {
  if (query.from || query.to) {
    const from = query.from ?? query.to!;
    const to = query.to ?? query.from!;
    const days = (dayMs(to, 'to') - dayMs(from, 'from')) / DAY_MS;
    if (days < 0 || days >= CALENDAR_MAX_DAYS)
      throw new BadRequestException(`El rango va de 1 a ${CALENDAR_MAX_DAYS} días`);
    return { from, to };
  }
  const month =
    query.month ??
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(now).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new BadRequestException('Mes inválido: usa AAAA-MM');
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${last}` };
}

export function buildCalendar(entries: CatalogEntry[], query: CalendarQuery, now: Date) {
  const { from, to } = calendarRange(query, now);
  const city = query.city && query.city !== 'ALL' ? fold(query.city) : '';
  const category = query.category && query.category !== 'ALL' ? query.category.toUpperCase() : '';
  const days = new Map<string, CatalogEntry[]>();
  for (const entry of entries) {
    if (entry.item.startsAt.getTime() < now.getTime()) continue;
    if (entry.dayKey < from || entry.dayKey > to) continue;
    if (city && fold(entry.item.venue.city) !== city) continue;
    if (category && entry.item.category !== category) continue;
    const day = days.get(entry.dayKey);
    if (day) day.push(entry);
    else days.set(entry.dayKey, [entry]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => {
      const porCategoria: Record<string, number> = {};
      for (const { item } of list)
        porCategoria[item.category] = (porCategoria[item.category] ?? 0) + 1;
      return {
        date,
        total: list.length,
        porCategoria,
        events: list.slice(0, CALENDAR_EVENTS_PER_DAY).map(({ item }) => ({
          id: item.id,
          slug: item.slug,
          title: item.title,
          startsAt: item.startsAt,
          timezone: item.timezone,
          category: item.category,
          image: item.image,
          venue: { name: item.venue.name, city: item.venue.city, slug: item.venue.slug },
          minPriceAllIn: item.minPriceAllIn,
          saleState: item.saleState,
          isSample: item.isSample,
        })),
      };
    });
}
