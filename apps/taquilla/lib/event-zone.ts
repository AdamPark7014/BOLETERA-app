import { eventWhen, type EventZoneSource } from '@boletera/shared';
import { formatEventDate } from '@boletera/ui';

/**
 * «Hoy · 20:00» o «Sáb 12 dic · 20:00» en la hora del RECINTO de la función (`timezone` del evento, luego `venue.timezone`),
 * no la del navegador ni siempre la de Ciudad de México. «hoy» también es el día del recinto. Solo cuando el reloj del
 * recinto no es el de Ciudad de México se agrega «· hora de Cancún». Un catálogo viejo (sin zona) se dice como siempre.
 */
export function eventWhenText(
  startsAt: string,
  source?: EventZoneSource | null,
  now: Date = new Date()
): { label: string; today: boolean } {
  const when = eventWhen(startsAt, source, now);
  if (!when) return { label: '', today: false };
  const day = when.today ? 'Hoy' : formatEventDate(startsAt, when.zone);
  return { label: [day, when.time, when.note].filter(Boolean).join(' · '), today: when.today };
}
