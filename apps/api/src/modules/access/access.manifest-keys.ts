/**
 * Claves de firma por boleto en el manifiesto de la puerta (validar el QR sin señal).
 *
 * Decisión de Adam (13-12-2026): el teléfono de la puerta puede comprobar la firma
 * rotativa del QR sin red SOLO con claves del evento del día, y las borra al terminar.
 * Las claves son por boleto (`HMAC(maestro, ticketId:eventId[:época])`): comprometer
 * un teléfono de puerta expone los boletos de esa función de ese día, nunca el
 * secreto maestro ni otros eventos.
 */

/** Zona por omisión si el evento no trae una válida. */
export const DEFAULT_EVENT_TIMEZONE = 'America/Mexico_City';

/** Roles de puerta que pueden recibir las claves (el resto recibe 403). */
export const MANIFEST_KEY_ROLES: ReadonlySet<string> = new Set([
  'SCANNER',
  'TAQUILLA',
  'ADMIN',
  'SUPER_ADMIN',
]);

const MINUTE_MS = 60_000;
const QUARTER_HOUR_MS = 15 * MINUTE_MS;
const HOUR_MS = 3_600_000;

/** Cuánto después del inicio sigue valiendo la función si no tiene hora de fin. */
export const EVENT_OPEN_AFTER_START_HOURS = 12;
/** Cuánto después del fin se pueden seguir usando las claves (salidas, reingresos). */
export const EVENT_OPEN_AFTER_END_HOURS = 3;

function validZone(timezone: string | null | undefined): string {
  if (!timezone) return DEFAULT_EVENT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_EVENT_TIMEZONE;
  }
}

/** Día calendario (AAAA-MM-DD) de un instante en una zona. */
function calendarDay(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

/**
 * Primer instante del día calendario de `ms` en la zona (su medianoche local) y
 * primer instante del día siguiente. Todos los husos horarios son múltiplos de 15
 * minutos, así que se camina en cuartos de hora alineados al reloj UTC: el cambio
 * de día cae justo en un cuarto de hora y no depende de horarios de verano.
 */
function localDayBounds(ms: number, timeZone: string): { start: number; end: number } {
  const day = calendarDay(ms, timeZone);
  const aligned = Math.floor(ms / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;

  let start = aligned;
  for (let i = 0; i < 100 && calendarDay(start - QUARTER_HOUR_MS, timeZone) === day; i += 1) {
    start -= QUARTER_HOUR_MS;
  }
  let end = aligned + QUARTER_HOUR_MS;
  for (let i = 0; i < 100 && calendarDay(end, timeZone) === day; i += 1) {
    end += QUARTER_HOUR_MS;
  }
  return { start, end };
}

/**
 * Instante en que el teléfono debe borrar la lista y las claves aunque nadie cierre
 * la función: lo que ocurra más tarde entre 3 h después del fin (12 h después del
 * inicio si el evento no tiene fin) y la medianoche local que cierra el día del
 * evento.
 */
export function keysExpireAt(event: {
  startsAt: Date;
  endsAt?: Date | null;
  timezone?: string | null;
}): Date {
  const zone = validZone(event.timezone);
  const closing = event.endsAt
    ? event.endsAt.getTime() + EVENT_OPEN_AFTER_END_HOURS * HOUR_MS
    : event.startsAt.getTime() + EVENT_OPEN_AFTER_START_HOURS * HOUR_MS;
  const midnight = localDayBounds(event.startsAt.getTime(), zone).end;
  return new Date(Math.max(closing, midnight));
}

/**
 * ¿Se pueden entregar las claves ahora? Solo desde la medianoche local del día del
 * evento (en la zona del evento, por omisión America/Mexico_City) y hasta el
 * vencimiento de `keysExpireAt`. NO hay margen antes de ese día: la víspera, aunque
 * falten pocas horas, no sale ninguna clave. Pasada la medianoche de una función
 * nocturna siguen saliendo hasta que vence la ventana.
 */
export function isEventDay(
  event: { startsAt: Date; endsAt?: Date | null; timezone?: string | null },
  now: Date = new Date()
): boolean {
  const zone = validZone(event.timezone);
  const dayStart = localDayBounds(event.startsAt.getTime(), zone).start;
  return now.getTime() >= dayStart && now.getTime() <= keysExpireAt(event).getTime();
}
