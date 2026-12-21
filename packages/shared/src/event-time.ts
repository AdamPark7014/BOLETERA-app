/**
 * Fechas de un evento: se leen, se muestran y se envían en la zona horaria del EVENTO (`Event.timezone`).
 *
 * Un evento NUEVO toma la zona de su recinto al crearse (o al cambiar de recinto). Después, la zona guardada manda en
 * todas partes (panel, tienda, correo, PDF, manifiesto): cambiarla en silencio por la del recinto movería la hora
 * impresa de boletos ya vendidos. Si la guardada difiere de la del recinto, `zoneMismatch` lo dice para que el panel
 * avise y quien edita decida.
 *
 * Un campo `datetime-local` entrega «AAAA-MM-DDTHH:mm» sin zona. Antes cada pantalla lo convertía con
 * `new Date(texto)`, que lo interpreta en la zona del navegador: un operador en Madrid que programaba un show
 * en Cancún a las 20:00 guardaba las 20:00 de Madrid. Este módulo es el único camino de ida y vuelta:
 *
 *   instante (ISO del API)  --instantToField-->  texto del campo (hora del recinto)
 *   texto del campo         --fieldToIso------>  instante (ISO que se manda al API)
 *
 * Reglas:
 * - El resultado nunca depende de la zona del navegador ni de la laptop (`TZ`).
 * - Abrir y guardar sin tocar nada no mueve la hora: `fieldToIsoKeeping` devuelve el instante original mientras el
 *   texto siga siendo el que se mostró (cubre la hora repetida del cambio de horario, que de otro modo se
 *   resolvería siempre a la primera).
 * - Los reportes y el «hoy» de la empresa NO usan esto: van en `PLATFORM_TIMEZONE`.
 */

import {
  formatLocalDateTime,
  getTimezoneOffsetMinutes,
  getZonedParts,
  isValidTimezone,
  parseLocalDateTime,
  zonedTimeToUtc,
} from './scheduling';
import { PLATFORM_TIMEZONE } from './locale';

const FIELD_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Zona del recinto, o la de la plataforma si falta o no es válida. */
export function resolveVenueZone(zone: string | null | undefined): string {
  const clean = typeof zone === 'string' ? zone.trim() : '';
  return clean && isValidTimezone(clean) ? clean : PLATFORM_TIMEZONE;
}

function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** El texto es un «AAAA-MM-DDTHH:mm» completo y con fecha real (no 31 de febrero ni 25:00). */
export function isFieldValue(value: string | null | undefined): value is string {
  if (typeof value !== 'string' || !FIELD_RE.test(value)) return false;
  const p = parseLocalDateTime(value);
  const civil = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute));
  return (
    civil.getUTCFullYear() === p.year &&
    civil.getUTCMonth() === p.month - 1 &&
    civil.getUTCDate() === p.day &&
    civil.getUTCHours() === p.hour &&
    civil.getUTCMinutes() === p.minute
  );
}

/** Instante → texto para un `datetime-local`, en la hora del recinto. Vacío si no hay fecha válida. */
export function instantToField(
  instant: Date | string | number | null | undefined,
  zone: string | null | undefined
): string {
  const date = toDate(instant);
  return date ? formatLocalDateTime(date, resolveVenueZone(zone)) : '';
}

/** Texto de un `datetime-local` (hora del recinto) → instante. `null` si está vacío o es inválido. */
export function fieldToInstant(
  field: string | null | undefined,
  zone: string | null | undefined
): Date | null {
  if (!isFieldValue(field)) return null;
  return zonedTimeToUtc(parseLocalDateTime(field), resolveVenueZone(zone));
}

/** Igual que `fieldToInstant`, como ISO listo para el API. */
export function fieldToIso(
  field: string | null | undefined,
  zone: string | null | undefined
): string | null {
  return fieldToInstant(field, zone)?.toISOString() ?? null;
}

/**
 * Para guardar lo que se abrió: si el campo sigue diciendo lo mismo que se mostró para `original`, se manda
 * `original` tal cual (no se mueve ni un minuto, aunque la hora sea la repetida de un cambio de horario);
 * si el operador lo cambió, se convierte lo escrito.
 */
export function fieldToIsoKeeping(
  field: string | null | undefined,
  original: Date | string | number | null | undefined,
  zone: string | null | undefined
): string | null {
  const before = toDate(original);
  if (before && field === instantToField(before, zone)) return before.toISOString();
  return fieldToIso(field, zone);
}

export type FieldIssue = 'gap' | 'ambiguous' | null;

/**
 * Horas que el reloj del recinto no tiene o tiene dos veces (cambio de horario, p. ej. Tijuana):
 * - `gap`: esa hora no existe (2:30 en la madrugada que se adelanta); se resuelve a la siguiente que sí existe.
 * - `ambiguous`: esa hora ocurre dos veces; se toma la primera.
 */
export function fieldIssue(
  field: string | null | undefined,
  zone: string | null | undefined
): FieldIssue {
  if (!isFieldValue(field)) return null;
  const tz = resolveVenueZone(zone);
  const parts = parseLocalDateTime(field);
  const instant = zonedTimeToUtc(parts, tz);
  if (formatLocalDateTime(instant, tz) !== field) return 'gap';
  const later = new Date(instant.getTime() + 3_600_000);
  if (formatLocalDateTime(later, tz) === field) return 'ambiguous';
  return null;
}

/**
 * Suma días de calendario al texto del campo, conservando la hora del reloj («20:00» sigue siendo 20:00 aunque
 * en medio haya un cambio de horario). Es aritmética civil: no pasa por ninguna zona.
 */
export function addFieldDays(field: string, days: number): string {
  if (!isFieldValue(field)) return field;
  const p = parseLocalDateTime(field);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days, p.hour, p.minute));
  const pad = (n: number, size = 2) => String(n).padStart(size, '0');
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * Suma meses de calendario al texto del campo, conservando la hora del reloj. Si el día no existe en el mes
 * destino (31 de enero + 1 mes) cae en el último día de ese mes, en vez de saltarse a marzo.
 */
export function addFieldMonths(field: string, months: number): string {
  if (!isFieldValue(field)) return field;
  const p = parseLocalDateTime(field);
  const total = p.year * 12 + (p.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12; // 0 a 11
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const pad = (n: number, size = 2) => String(n).padStart(size, '0');
  return `${pad(year, 4)}-${pad(month + 1)}-${pad(Math.min(p.day, last))}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Al cambiar un evento de recinto se conserva la hora que se leía («20:00») y cambia el instante: lo que decía
 * 20:00 en `from` pasa a decir 20:00 en `to`. Mismo recinto o misma zona: el instante no se toca.
 */
export function moveInstantKeepingClock(
  instant: Date | string | number | null | undefined,
  from: string | null | undefined,
  to: string | null | undefined
): string | null {
  const date = toDate(instant);
  if (!date) return null;
  if (resolveVenueZone(from) === resolveVenueZone(to)) return date.toISOString();
  return fieldToIso(instantToField(date, from), to) ?? date.toISOString();
}

/** Día de calendario (AAAA-MM-DD) de un instante en la hora del recinto. */
export function dayKeyInZone(
  instant: Date | string | number | null | undefined,
  zone: string | null | undefined
): string {
  return instantToField(instant, zone).slice(0, 10);
}

/**
 * Instante en que empezó la medianoche de hace `days` días en la zona dada (por omisión, la de la plataforma).
 * Es lo que usan los rangos «últimos 30/90/365 días» de los reportes: no dependen de la zona del navegador.
 */
export function dayStartDaysAgo(
  days: number,
  zone: string | null | undefined = PLATFORM_TIMEZONE,
  now: Date = new Date()
): Date {
  const today = dayKeyInZone(now, zone);
  const field = addFieldDays(`${today}T00:00`, -Math.trunc(days));
  return fieldToInstant(field, zone) ?? now;
}

const CITY_NAMES: Record<string, string> = {
  Mexico_City: 'Ciudad de México',
  Cancun: 'Cancún',
  Merida: 'Mérida',
  Mazatlan: 'Mazatlán',
  Bogota: 'Bogotá',
  Asuncion: 'Asunción',
  Sao_Paulo: 'São Paulo',
  Tijuana: 'Tijuana',
  Monterrey: 'Monterrey',
  Chihuahua: 'Chihuahua',
  Hermosillo: 'Hermosillo',
  Matamoros: 'Matamoros',
  Ojinaga: 'Ojinaga',
  Bahia_Banderas: 'Bahía de Banderas',
  Ciudad_Juarez: 'Ciudad Juárez',
  Los_Angeles: 'Los Ángeles',
  New_York: 'Nueva York',
  Havana: 'La Habana',
  Panama: 'Panamá',
  Lima: 'Lima',
};

/** Ciudad (o último tramo) de un identificador IANA: «America/Cancun» → «Cancún». */
export function zoneCity(zone: string | null | undefined): string {
  const tz = resolveVenueZone(zone);
  const last = tz.split('/').pop() ?? tz;
  return CITY_NAMES[last] ?? last.replace(/_/g, ' ');
}

/**
 * Aviso junto a una hora cuando el recinto NO es de Ciudad de México: «hora de Cancún».
 * Con la zona de la plataforma (o sin zona) devuelve `null`: no hace falta decir nada.
 */
export function zoneNote(zone: string | null | undefined): string | null {
  const tz = resolveVenueZone(zone);
  return tz === PLATFORM_TIMEZONE ? null : `hora de ${zoneCity(tz)}`;
}

/** Hora de reloj (HH:mm) de un instante en la zona dada; útil para mostrar sin armar un `Intl` a mano. */
export function clockInZone(
  instant: Date | string | number | null | undefined,
  zone: string | null | undefined
): string {
  const date = toDate(instant);
  if (!date) return '';
  const p = getZonedParts(date, resolveVenueZone(zone));
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Zona del evento: un solo lugar para saber en qué hora se imprime y se muestra
// ---------------------------------------------------------------------------------------------------------------

export type EventZoneSource = {
  timezone?: string | null;
  venue?: { timezone?: string | null } | null;
};

function validZone(zone: string | null | undefined): string | null {
  const clean = typeof zone === 'string' ? zone.trim() : '';
  return clean && isValidTimezone(clean) ? clean : null;
}

/**
 * Zona en la que se muestra y se imprime la hora de un evento: la guardada en el evento (`Event.timezone`). Solo si
 * falta o no es válida se usa la del recinto y, al final, la de la plataforma. Correo, PDF, manifiesto de puerta,
 * calendario, tienda y panel salen de aquí.
 */
export function eventTimeZone(event: EventZoneSource | null | undefined): string {
  return validZone(event?.timezone) ?? validZone(event?.venue?.timezone) ?? PLATFORM_TIMEZONE;
}

/** «México» para la zona de la plataforma; para las demás, su ciudad («Cancún»). */
export function zoneLabel(zone: string | null | undefined): string {
  const tz = resolveVenueZone(zone);
  return tz === PLATFORM_TIMEZONE ? 'México' : zoneCity(tz);
}

export type ZoneMismatch = {
  eventZone: string;
  venueZone: string;
  /** Texto para el panel. */
  message: string;
};

/**
 * Avisa cuando la zona guardada en el evento NO equivale a la de su recinto (dos nombres distintos que dan la misma
 * hora, como Ciudad de México y Monterrey, no cuentan). Se compara el desfase en el día del evento y medio año
 * después, para no confundirse con el cambio de horario.
 */
export function zoneMismatch(
  event: EventZoneSource & { startsAt?: Date | string | number | null }
): ZoneMismatch | null {
  const eventZone = validZone(event.timezone);
  const venueZone = validZone(event.venue?.timezone);
  if (!eventZone || !venueZone || eventZone === venueZone) return null;
  const start = toDate(event.startsAt) ?? new Date();
  const later = new Date(start.getTime() + 183 * 86_400_000);
  const same =
    getTimezoneOffsetMinutes(start, eventZone) === getTimezoneOffsetMinutes(start, venueZone) &&
    getTimezoneOffsetMinutes(later, eventZone) === getTimezoneOffsetMinutes(later, venueZone);
  if (same) return null;
  return {
    eventZone,
    venueZone,
    message: `La hora está en zona de ${zoneLabel(eventZone)} y el recinto es de ${zoneLabel(venueZone)}. Revísala.`,
  };
}
