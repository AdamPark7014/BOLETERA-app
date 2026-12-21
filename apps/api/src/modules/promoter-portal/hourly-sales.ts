import { MEXICO_OFFSET_MS, addMexicoDays, mexicoDayStart } from '../../common/mexico-time';

/**
 * Ventas por hora del día para «Ritmo de venta» del promotor (21-12-2026).
 *
 * La serie lleva HOY y los {@link HOURLY_DAYS_BACK} días anteriores, hora de México, para que la app dibuje la curva
 * de hoy contra el promedio de esos días sin depender del reloj ni de la zona del teléfono. Solo trae las horas con
 * venta (una fila por día y hora). Las cuentas son las mismas que `daily` del resumen: órdenes vendidas
 * (`SOLD_ORDER_STATUS_SQL`), sin cortesías ni reventa, boletos y dinero de las partidas.
 */
export const HOURLY_DAYS_BACK = 7;

export type HourlyDbRow = {
  /** `date_trunc('hour', …)` en hora de México; Prisma lo entrega como Date cuyo ISO es la hora de pared. */
  hour: Date;
  orders: bigint | number;
  tickets: bigint | number;
  revenue: unknown;
};

export type HourlyWindow = {
  /** Inicio (00:00 de México) del primer día de la serie. */
  start: Date;
  /** Día de México de «ahora», `YYYY-MM-DD`. */
  today: string;
  /** Hora de México de «ahora», 0 a 23. */
  hour: number;
};

export function hourlyWindow(now: Date): HourlyWindow {
  const local = new Date(now.getTime() - MEXICO_OFFSET_MS);
  return {
    start: addMexicoDays(mexicoDayStart(now), -HOURLY_DAYS_BACK),
    today: local.toISOString().slice(0, 10),
    hour: local.getUTCHours(),
  };
}

const money = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;

export function assembleHourly(rows: HourlyDbRow[], window: HourlyWindow) {
  return {
    timezone: 'America/Mexico_City',
    today: window.today,
    hour: window.hour,
    rows: rows
      .filter((r) => r.hour instanceof Date && !Number.isNaN(r.hour.getTime()))
      .map((r) => {
        const iso = r.hour.toISOString();
        return {
          day: iso.slice(0, 10),
          hour: Number(iso.slice(11, 13)),
          orders: Number(r.orders ?? 0),
          tickets: Number(r.tickets ?? 0),
          revenue: money(r.revenue),
        };
      })
      .sort((a, b) => (a.day === b.day ? a.hour - b.hour : a.day < b.day ? -1 : 1)),
  };
}
