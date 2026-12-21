import { BadRequestException } from '@nestjs/common';
import { addMexicoDays, mexicoBound, mexicoDayStart, MEXICO_OFFSET_MS } from './mexico-time';

/**
 * Venta por día (21-12-2026) para las barras de Reportes del panel.
 *
 * Es la MISMA cuenta que `GET admin/reports/sales` (el total del corte por canal), repartida en días de México:
 *  - Venta = orden COMPLETED o PARTIALLY_REFUNDED (`SOLD_ORDERS`), por la fecha del pago (`soldAtWhere`).
 *  - `amount` = suma de `totalAmount` de esas órdenes: la suma de los días da EXACTAMENTE el total del corte por canal
 *    de la misma ventana.
 *  - `net` = `amount` − comisión guardada en cada orden − reembolsos COMPLETED de ESAS órdenes (regla de `sales.ts`;
 *    el reembolso cae en el día de la venta, no en el día en que se procesó, igual que en el tablero y el ejecutivo).
 *  - Todo se suma en centavos enteros: ningún día ni el total arrastran errores de coma flotante.
 *  - Los días sin venta salen en cero.
 */

/** Días que se pueden pedir con `?days=`. Son los tres periodos del selector de Reportes. */
export const SALES_DAILY_PERIODS = [7, 30, 90] as const;

/** Tope de la ventana con `from`/`to` (90 días y un margen): la consulta nunca recorre más. */
export const SALES_DAILY_MAX_DAYS = 92;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nada se vendió antes de esto: protege la consulta de fechas imposibles. */
const SALES_DAILY_EARLIEST = new Date('2000-01-01T00:00:00.000Z');

export type SalesDailyQuery = { days?: string; from?: string; to?: string };

export type SalesDailyWindow = {
  /** Inicio del rango (instante, incluido). */
  start: Date;
  /** Fin del rango (instante, incluido). */
  end: Date;
  /** 00:00 de México del primer día de la serie. */
  firstDayStart: Date;
  /** Cuántos días de México toca la ventana. */
  dayCount: number;
};

/** `AAAA-MM-DD` del día de México en que cae un instante. */
export function mexicoDateKey(instant: Date): string {
  return new Date(instant.getTime() - MEXICO_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Ventana de la consulta. Con `days` (7, 30 o 90): hoy y los días anteriores desde las 00:00 de México, hasta ahora
 * (la misma ventana que el selector de Reportes). Con `from` y `to`: el mismo rango que `reports/sales`
 * («AAAA-MM-DD» son días completos de México). Sin nada: 30 días. Cualquier otra cosa es 400.
 */
export function resolveSalesDailyWindow(query: SalesDailyQuery, now: Date): SalesDailyWindow {
  const hasRange = query.from !== undefined || query.to !== undefined;
  let start: Date;
  let end: Date;
  if (hasRange) {
    if (!query.from || !query.to) {
      throw new BadRequestException('Indica `from` y `to` juntos, o usa `days`.');
    }
    if (query.days !== undefined) {
      throw new BadRequestException('Usa `days` o `from` y `to`, no los dos.');
    }
    start = mexicoBound(query.from, 'start');
    end = mexicoBound(query.to, 'end');
  } else {
    const days = query.days === undefined || query.days === '' ? 30 : Number(query.days);
    if (!(SALES_DAILY_PERIODS as readonly number[]).includes(days)) {
      throw new BadRequestException('`days` solo puede ser 7, 30 o 90.');
    }
    start = addMexicoDays(mexicoDayStart(now), -(days - 1));
    end = now;
  }
  if (end.getTime() < start.getTime()) {
    throw new BadRequestException('`to` no puede ser anterior a `from`.');
  }
  // Fechas absurdas («0000-01-01», el año 275760) no son un periodo de venta: 400 y no un 500 de Postgres.
  if (
    start.getTime() < SALES_DAILY_EARLIEST.getTime() ||
    end.getTime() > now.getTime() + 366 * DAY_MS
  ) {
    throw new BadRequestException('Fecha fuera de rango.');
  }
  const firstDayStart = mexicoDayStart(start);
  const dayCount =
    Math.round((mexicoDayStart(end).getTime() - firstDayStart.getTime()) / DAY_MS) + 1;
  if (!Number.isFinite(dayCount) || dayCount > SALES_DAILY_MAX_DAYS) {
    throw new BadRequestException(`El rango no puede pasar de ${SALES_DAILY_MAX_DAYS} días.`);
  }
  return { start, end, firstDayStart, dayCount };
}

/** Una fila de la consulta agrupada por día de México (centavos enteros, como llegan de Postgres). */
export type SalesDailyDbRow = {
  day: string;
  orders: bigint | number;
  gross_cents: bigint | number;
  commission_cents: bigint | number;
  refund_cents: bigint | number;
};

export type SalesDailyPoint = {
  /** Día de México, `AAAA-MM-DD`. */
  date: string;
  /** Órdenes vendidas ese día. */
  orders: number;
  /** Venta del día (suma de `totalAmount`), pesos con dos decimales. Es lo que suma el corte por canal. */
  amount: string;
  /** Neto del día: venta − comisión − reembolsos de esas órdenes. */
  net: string;
};

export type SalesDailyReport = {
  timezone: 'America/Mexico_City';
  /** Primer y último día de la serie (México). */
  from: string;
  to: string;
  days: number;
  series: SalesDailyPoint[];
  totals: {
    orders: number;
    amount: string;
    commission: string;
    refunds: string;
    net: string;
  };
};

function cents(value: bigint | number | null | undefined): number {
  return Number(value ?? 0);
}

/** Centavos enteros a «1234.50». */
export function centsToPesos(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(Math.round(value));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Arma la serie completa: un punto por día de México de la ventana, con cero donde no hubo venta. */
export function assembleSalesDaily(
  rows: SalesDailyDbRow[],
  window: Pick<SalesDailyWindow, 'firstDayStart' | 'dayCount'>
): SalesDailyReport {
  const byDay = new Map(rows.map((row) => [String(row.day).slice(0, 10), row]));
  const series: SalesDailyPoint[] = [];
  let orders = 0;
  let gross = 0;
  let commission = 0;
  let refunds = 0;
  for (let i = 0; i < window.dayCount; i += 1) {
    const date = mexicoDateKey(addMexicoDays(window.firstDayStart, i));
    const row = byDay.get(date);
    const dayGross = cents(row?.gross_cents);
    const dayNet = dayGross - cents(row?.commission_cents) - cents(row?.refund_cents);
    const dayOrders = cents(row?.orders);
    orders += dayOrders;
    gross += dayGross;
    commission += cents(row?.commission_cents);
    refunds += cents(row?.refund_cents);
    series.push({
      date,
      orders: dayOrders,
      amount: centsToPesos(dayGross),
      net: centsToPesos(dayNet),
    });
  }
  return {
    timezone: 'America/Mexico_City',
    from: series[0]!.date,
    to: series[series.length - 1]!.date,
    days: window.dayCount,
    series,
    totals: {
      orders,
      amount: centsToPesos(gross),
      commission: centsToPesos(commission),
      refunds: centsToPesos(refunds),
      net: centsToPesos(gross - commission - refunds),
    },
  };
}
