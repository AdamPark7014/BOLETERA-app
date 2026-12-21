import { BadRequestException } from '@nestjs/common';

/**
 * Días y meses en hora de México. México no tiene horario de verano desde 2022: el día va de 06:00 a 06:00 UTC,
 * siempre. Antes cada servicio cortaba el día con la hora del servidor (`setHours(0,0,0,0)`), que en el contenedor
 * es UTC: «hoy» empezaba a las 18:00 del día anterior en México y el último día de un mes quedaba fuera.
 */
export const MEXICO_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Inicio (00:00 de México) del día en que cae `now`. */
export function mexicoDayStart(now: Date): Date {
  const local = new Date(now.getTime() - MEXICO_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + MEXICO_OFFSET_MS
  );
}

/** Suma `days` días completos a un inicio de día de México. */
export function addMexicoDays(dayStart: Date, days: number): Date {
  return new Date(dayStart.getTime() + days * DAY_MS);
}

/** Inicio del domingo de la semana en que cae `now`, hora de México. */
export function mexicoWeekStart(now: Date): Date {
  const dayStart = mexicoDayStart(now);
  const weekday = new Date(dayStart.getTime() - MEXICO_OFFSET_MS).getUTCDay();
  return addMexicoDays(dayStart, -weekday);
}

/** Inicio del día 1 del mes en que cae `now`, hora de México. */
export function mexicoMonthStart(now: Date): Date {
  const local = new Date(now.getTime() - MEXICO_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + MEXICO_OFFSET_MS);
}

/** El mes calendario de México (ver `mexicoMonthBounds`) en que cae `now`. */
export function mexicoMonthBoundsOf(now: Date) {
  const local = new Date(now.getTime() - MEXICO_OFFSET_MS);
  return mexicoMonthBounds(local.getUTCFullYear(), local.getUTCMonth() + 1);
}

/**
 * Un mes calendario de México: `start` es el 1 a las 00:00, `nextStart` el 1 del mes siguiente y `end` el último
 * milisegundo del último día (para consultas con `lte`). `month` va de 1 a 12.
 */
export function mexicoMonthBounds(year: number, month: number) {
  const start = new Date(Date.UTC(year, month - 1, 1) + MEXICO_OFFSET_MS);
  const nextStart = new Date(Date.UTC(year, month, 1) + MEXICO_OFFSET_MS);
  return { start, nextStart, end: new Date(nextStart.getTime() - 1) };
}

/**
 * Límite de un periodo escrito por una persona o una URL. «2026-12-31» es el día completo de México (`start` = 00:00,
 * `end` = último milisegundo); con hora («2026-12-31T12:00:00Z») se respeta tal cual. Una fecha que no existe es 400.
 */
export function mexicoBound(value: string, edge: 'start' | 'end'): Date {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const utc = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    // `Date.UTC` corre un día imposible al siguiente mes (31 de febrero → 3 de marzo): se compara de vuelta.
    if (
      Number.isNaN(utc.getTime()) ||
      utc.getUTCFullYear() !== Number(y) ||
      utc.getUTCMonth() !== Number(m) - 1 ||
      utc.getUTCDate() !== Number(d)
    ) {
      throw new BadRequestException('Fecha no válida');
    }
    const start = new Date(utc.getTime() + MEXICO_OFFSET_MS);
    return edge === 'start' ? start : new Date(addMexicoDays(start, 1).getTime() - 1);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException('Fecha no válida');
  return date;
}
