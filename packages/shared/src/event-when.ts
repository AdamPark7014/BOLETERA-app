/**
 * «Cuándo» de una función en las pantallas de operación (taquilla, puerta, promotor; 21-12-2026).
 *
 * La hora de un evento se dice en la hora de SU recinto (`Event.timezone`, luego la del recinto): ni la del navegador ni, siempre,
 * la de Ciudad de México. Y «hoy» es el día del recinto: a las 23:00 en Tijuana ya es mañana en Ciudad de México.
 *
 * «hora de Cancún» solo se escribe cuando el reloj del recinto NO es el de Ciudad de México. Se compara el desfase del reloj
 * (ese día y medio año antes y después), no el nombre de la zona: Monterrey y Mérida llevan la misma hora que Ciudad de México y
 * no necesitan etiqueta; Cancún (una hora más) y Tijuana (dos menos) sí.
 */

import { getTimezoneOffsetMinutes } from './scheduling';
import { PLATFORM_TIMEZONE } from './locale';
import {
  clockInZone,
  dayKeyInZone,
  eventTimeZone,
  zoneCity,
  type EventZoneSource,
} from './event-time';

const DAY_MS = 86_400_000;

function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** ¿El reloj de esa zona marca lo mismo que el de Ciudad de México en ese instante y medio año antes y después? */
export function sameClockAsPlatform(
  zone: string | null | undefined,
  instant: Date | string | number | null | undefined = new Date()
): boolean {
  const date = toDate(instant) ?? new Date();
  const tz = eventTimeZone({ timezone: zone });
  if (tz === PLATFORM_TIMEZONE) return true;
  return [0, 182 * DAY_MS, -182 * DAY_MS].every((shift) => {
    const at = new Date(date.getTime() + shift);
    return getTimezoneOffsetMinutes(at, tz) === getTimezoneOffsetMinutes(at, PLATFORM_TIMEZONE);
  });
}

/** «hora de Cancún» si el reloj del recinto no es el de Ciudad de México; `null` si lo es (no hace falta decir nada). */
export function eventZoneNote(
  zone: string | null | undefined,
  instant: Date | string | number | null | undefined = new Date()
): string | null {
  return sameClockAsPlatform(zone, instant)
    ? null
    : `hora de ${zoneCity(eventTimeZone({ timezone: zone }))}`;
}

export type EventWhen = {
  /** Zona en que se dice la hora (IANA). */
  zone: string;
  /** El evento es de hoy en el día DEL RECINTO. */
  today: boolean;
  /** «20:00»: la hora del recinto, reloj de 24 h. */
  time: string;
  /** «hora de Cancún» solo fuera de la hora de Ciudad de México; si no, `null`. */
  note: string | null;
};

/** Lo que una pantalla necesita para escribir «Hoy · 20:00 · hora de Cancún»; `null` si no hay fecha válida. */
export function eventWhen(
  startsAt: Date | string | number | null | undefined,
  source: EventZoneSource | null | undefined,
  now: Date | string | number = new Date()
): EventWhen | null {
  const start = toDate(startsAt);
  if (!start) return null;
  const zone = eventTimeZone(source);
  const today = dayKeyInZone(start, zone) === dayKeyInZone(toDate(now) ?? new Date(), zone);
  return { zone, today, time: clockInZone(start, zone), note: eventZoneNote(zone, start) };
}
