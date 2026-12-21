import { BadRequestException } from '@nestjs/common';
import { addMexicoDays, mexicoDayStart } from '../../common/mexico-time';

/**
 * Reglas de «Clientes» del panel (21-12-2026). Una sola definición de quién es cliente y de cada segmento, para que la
 * pantalla, el listado y las pruebas hablen de lo mismo.
 *
 *  - Cliente = comprador con correo propio (minúsculas) que tiene al menos una venta (regla de `common/sales.ts`).
 *    Las ventas de mostrador sin correo (`…@pos.boletera.local`, ver `isRealBuyerEmail`) no son un cliente: se cuentan como ventas, no como
 *    personas.
 *  - Segmento (excluyentes, en este orden): inactivo > sin comprar 3 a 6 meses > VIP > recurrente > nuevo.
 *  - Podrían no volver = quien ya había comprado dos veces o más y lleva de 3 a 6 meses sin comprar.
 */

/** Periodos del selector de la pantalla: 30 días, 90 días y 12 meses. */
export const CUSTOMER_PERIODS = [30, 90, 365] as const;
export type CustomerPeriod = (typeof CUSTOMER_PERIODS)[number];

/** Desde cuántos días sin comprar es «sin comprar 3 a 6 meses» y «inactivo». */
export const LAPSING_AFTER_DAYS = 90;
export const INACTIVE_AFTER_DAYS = 180;

/** Fin de los correos de mentira de la taquilla (venta sin correo); el mismo criterio de `isRealBuyerEmail`. */
export const ANONYMOUS_EMAIL_SUFFIX = '.local';

export type CustomerSegment = 'vip' | 'repeat' | 'new' | 'lapsing' | 'inactive';
export const CUSTOMER_SEGMENTS: readonly CustomerSegment[] = [
  'vip',
  'repeat',
  'new',
  'lapsing',
  'inactive',
];

export type CustomerRisk = 'high' | 'medium';

export type CustomerAgg = {
  email: string;
  name: string;
  phone: string | null;
  orders: number;
  spendCents: number;
  firstAt: Date;
  lastAt: Date;
  channels: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function isCustomerSegment(value: unknown): value is CustomerSegment {
  return typeof value === 'string' && (CUSTOMER_SEGMENTS as readonly string[]).includes(value);
}

/** Ventana de la pantalla: los últimos `days` días de México hasta ahora (igual que el selector de Reportes). */
export function resolveCustomersWindow(raw: string | undefined, now: Date) {
  const days = raw === undefined || raw === '' ? 30 : Number(raw);
  if (!(CUSTOMER_PERIODS as readonly number[]).includes(days)) {
    throw new BadRequestException('`days` solo puede ser 30, 90 o 365.');
  }
  const start = addMexicoDays(mexicoDayStart(now), -(days - 1));
  return { days: days as CustomerPeriod, start, end: now };
}

/** Gasto mínimo (en centavos) para ser VIP: el decil superior entre quienes compraron dos veces o más. */
export function vipThresholdCents(
  rows: readonly Pick<CustomerAgg, 'orders' | 'spendCents'>[]
): number {
  const spends = rows
    .filter((r) => r.orders >= 2)
    .map((r) => r.spendCents)
    .sort((a, b) => a - b);
  if (spends.length === 0) return 0;
  return spends[Math.max(0, Math.ceil(spends.length * 0.9) - 1)] ?? 0;
}

export function daysSince(date: Date, now: Date): number {
  return Math.floor((now.getTime() - date.getTime()) / DAY_MS);
}

export function segmentOf(
  row: Pick<CustomerAgg, 'orders' | 'spendCents' | 'lastAt'>,
  now: Date,
  vipCents: number
): CustomerSegment {
  const idle = daysSince(row.lastAt, now);
  if (idle >= INACTIVE_AFTER_DAYS) return 'inactive';
  if (idle >= LAPSING_AFTER_DAYS) return 'lapsing';
  if (row.orders >= 2 && vipCents > 0 && row.spendCents >= vipCents) return 'vip';
  if (row.orders >= 2) return 'repeat';
  return 'new';
}

/** Riesgo: solo quien ya era de la casa (2 o más compras) y se enfrió. Alto con 3 compras o más. */
export function riskOf(
  row: Pick<CustomerAgg, 'orders'>,
  segment: CustomerSegment
): CustomerRisk | null {
  if (segment !== 'lapsing' || row.orders < 2) return null;
  return row.orders >= 3 ? 'high' : 'medium';
}

export function cents(value: number): number {
  return Math.round(value) / 100;
}
