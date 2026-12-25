/**
 * Cómo se pagó una orden (21-12-2026).
 *
 * En una venta mixta de taquilla (parte en efectivo, parte con tarjeta) la orden y su `Payment` quedan con un solo
 * método (`CASH` si hay efectivo, `CARD` si no): el enum no tiene «mixto». Las partes reales viven en
 * `Order.posOps.paymentParts`. Quien lea el método de la orden para rotular o sumar por método debe pasar por aquí,
 * o la mixta se ve y se suma entera como «Efectivo».
 *
 * Este módulo solo LEE: no cambia cómo se guarda la orden.
 */

export type PaymentPart = { method: string; amount: number };

/** Lo mínimo de una orden para saber cómo se pagó. `posOps` es el JSON de la orden (puede faltar). */
export type OrderPaymentSource = {
  paymentMethod?: string | null;
  totalAmount?: unknown;
  posOps?: unknown;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function opsOf(posOps: unknown): Record<string, unknown> {
  return posOps && typeof posOps === 'object' && !Array.isArray(posOps)
    ? (posOps as Record<string, unknown>)
    : {};
}

/**
 * Partes guardadas en `posOps.paymentParts`, limpias: método en mayúsculas (sin método = efectivo, igual que el corte),
 * monto mayor a 0 y las del mismo método juntas. Vacío si la orden no las trae.
 */
export function readPaymentParts(posOps: unknown): PaymentPart[] {
  const raw = opsOf(posOps).paymentParts;
  if (!Array.isArray(raw)) return [];
  const byMethod = new Map<string, number>();
  for (const part of raw) {
    if (!part || typeof part !== 'object') continue;
    const { method, amount } = part as { method?: unknown; amount?: unknown };
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) continue;
    const key = String(method ?? '')
      .trim()
      .toUpperCase();
    const name = key || 'CASH';
    byMethod.set(name, round2((byMethod.get(name) ?? 0) + value));
  }
  return [...byMethod].map(([method, amount]) => ({ method, amount }));
}

/**
 * Cambio de boletos (`exchange` de taquilla): la caja solo cobra o devuelve la diferencia, así que el total de la venta
 * nueva nunca entra como cobro. La marca `exchangeOf` la pone el servidor, no la pantalla.
 */
export function esCambioDeBoletos(posOps: unknown): boolean {
  return typeof opsOf(posOps).exchangeOf === 'string';
}

/** Las órdenes anteriores a la marca (25-12-2026) solo lo dicen en su `clientSaleId`: sirve para no asentarles un cobro. */
export function fueCambioDeBoletos(posOps: unknown): boolean {
  return esCambioDeBoletos(posOps) || String(opsOf(posOps).clientSaleId ?? '').startsWith('exch-');
}

/** ¿Se pagó con dos o más métodos distintos (la cortesía no cuenta como método)? */
export function isMixedPayment(parts: PaymentPart[]): boolean {
  return new Set(parts.filter((p) => p.method !== 'COMP').map((p) => p.method)).size >= 2;
}

/**
 * Cómo se repartió lo cobrado de la orden por método. Las partes guardadas; sin ellas, todo el total con el método
 * de la orden (una venta normal es una sola parte). Cortesía o total en cero: vacío.
 */
export function paymentSplit(order: OrderPaymentSource): PaymentPart[] {
  const total = Number(order.totalAmount);
  if (opsOf(order.posOps).isComp === true || !Number.isFinite(total) || total <= 0) return [];
  const parts = readPaymentParts(order.posOps);
  if (parts.length) return parts;
  const method = String(order.paymentMethod ?? '')
    .trim()
    .toUpperCase();
  return method ? [{ method, amount: round2(total) }] : [];
}

/** `MIXED` si la orden se pagó con dos métodos; si no, el método guardado en la orden. */
export function paymentMethodOfOrder(order: OrderPaymentSource): string {
  return isMixedPayment(readPaymentParts(order.posOps))
    ? 'MIXED'
    : String(order.paymentMethod ?? '');
}
