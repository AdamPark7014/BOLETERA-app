import { SALE_STATE_LABELS, formatLocalDateTime } from '@boletera/shared';
import type { DatePatch, SeriesDate } from '@/lib/scheduling-api';

/** Instante → valor de un campo de día y hora, en la hora del recinto. */
export function toLocal(iso: string | null, timeZone: string): string {
  return iso ? formatLocalDateTime(new Date(iso), timeZone) : '';
}

export type DateForm = {
  title: string;
  start: string;
  doors: string;
  salesStart: string;
  salesEnd: string;
  venueId: string;
  mark: string;
  hidden: boolean;
  /** Fuera de la cartelera pero a la venta con su liga. */
  linkOnly: boolean;
  prices: Record<string, string>;
};

export function formOf(date: SeriesDate): DateForm {
  return {
    title: date.title,
    start: toLocal(date.startsAt, date.timezone),
    doors: toLocal(date.doorsAt, date.timezone),
    salesStart: toLocal(date.salesStartAt, date.timezone),
    salesEnd: toLocal(date.salesEndAt, date.timezone),
    venueId: date.venue.id,
    mark: date.mark ?? '',
    hidden: date.hidden,
    linkOnly: date.hidden && !!date.linkOnly,
    prices: Object.fromEntries(date.zones.map((z) => [z.id, String(z.basePrice)])),
  };
}

/**
 * Solo lo que cambió. Si se mueve el día y no se tocaron puertas ni venta, no se mandan: el API las
 * recorre lo mismo que el inicio.
 */
export function patchOf(date: SeriesDate, form: DateForm): DatePatch {
  const before = formOf(date);
  const patch: DatePatch = {};
  if (form.title.trim() !== before.title) patch.title = form.title.trim();
  if (form.start !== before.start) patch.startLocal = form.start;
  if (form.doors !== before.doors) patch.doorsLocal = form.doors || null;
  if (form.salesStart !== before.salesStart) patch.salesStartLocal = form.salesStart || null;
  if (form.salesEnd !== before.salesEnd) patch.salesEndLocal = form.salesEnd || null;
  if (form.venueId !== before.venueId) patch.venueId = form.venueId;
  if (form.mark !== before.mark) patch.mark = (form.mark || null) as DatePatch['mark'];
  const linkOnly = form.hidden && form.linkOnly;
  if (form.hidden !== before.hidden || linkOnly !== before.linkOnly) {
    patch.hidden = form.hidden;
    patch.linkOnly = linkOnly;
  }
  const zones = date.zones
    .filter((z) => form.prices[z.id] !== before.prices[z.id])
    .map((z) => ({ offerId: z.id, basePrice: Number(form.prices[z.id]) }));
  if (zones.length) patch.zones = zones;
  return patch;
}

export type PriceGroup = { key: string; label: string; ids: string[] };

/**
 * Un campo por precio, no por sección: «Gradería 1er nivel · 104…110» al mismo precio es un solo
 * campo. Con `split` sale cada sección por separado.
 */
export function priceGroups(
  zones: { id: string; name: string; basePrice: number }[],
  split: boolean
): PriceGroup[] {
  if (split) return zones.map((z) => ({ key: z.id, label: z.name, ids: [z.id] }));
  const groups = new Map<string, { family: string; zones: typeof zones }>();
  for (const zone of zones) {
    const family = zone.name.split(' · ')[0];
    const key = `${family}|${zone.basePrice}`;
    const group = groups.get(key) ?? { family, zones: [] };
    group.zones.push(zone);
    groups.set(key, group);
  }
  const families = [...groups.values()].map((group) => group.family);
  return [...groups.entries()].map(([key, { family, zones: members }]) => {
    const alone = families.filter((name) => name === family).length === 1;
    const sections = members.map((z) => z.name.split(' · ').slice(1).join(' · ') || z.name);
    return {
      key,
      label:
        members.length === 1
          ? members[0].name
          : alone
            ? `${family} (${members.length} secciones)`
            : `${family}: ${sections.join(', ')}`,
      ids: members.map((z) => z.id),
    };
  });
}

export function isPast(date: SeriesDate, now = Date.now()): boolean {
  return new Date(date.startsAt).getTime() < now;
}

export function isSoldOut(date: SeriesDate): boolean {
  return date.hasSeatMap && date.zones.length > 0 && date.zones.every((z) => z.remaining <= 0);
}

export type Tone = 'ok' | 'warn' | 'danger' | 'quiet';

/** Estado en una palabra, con su color. */
export function dateState(date: SeriesDate, now = Date.now()): { label: string; tone: Tone } {
  if (date.status === 'CANCELLED') return { label: 'Cancelada', tone: 'danger' };
  if (isPast(date, now)) return { label: 'Ya pasó', tone: 'quiet' };
  if (date.status === 'DRAFT') return { label: 'Borrador', tone: 'warn' };
  if (date.hidden && date.linkOnly) return { label: 'Solo con enlace', tone: 'warn' };
  if (date.hidden) return { label: 'Oculta', tone: 'warn' };
  if (isSoldOut(date)) return { label: 'Agotada', tone: 'danger' };
  return {
    label: SALE_STATE_LABELS[date.sale.state],
    tone: date.sale.canPurchase ? 'ok' : 'quiet',
  };
}

/** Siguiente semana, misma hora: lo más común al agregar otra fecha. */
export function nextWeek(local: string): string {
  const [day, time] = local.split('T');
  const next = new Date(`${day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 7);
  return `${next.toISOString().slice(0, 10)}T${time}`;
}
