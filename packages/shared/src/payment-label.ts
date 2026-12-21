/**
 * Cómo se rotula el pago de una venta (21-12-2026).
 *
 * Una venta mixta de taquilla (parte en efectivo, parte con tarjeta) se guarda con `paymentMethod` CASH y sus partes
 * aparte (`paymentParts`, que el API manda en las ventas del corte, en buscar orden, en anular y en el detalle de la
 * orden del panel). Aquí vive el texto único: «Mixto · $50 efectivo + $450 tarjeta».
 */

export interface PaymentPartLike {
  method?: string | null;
  amount?: number | string | null;
}

export interface PaymentPartClean {
  method: string;
  amount: number;
}

/** Nombres de la parte dentro del detalle del mixto («$50 efectivo»). */
const DETAIL_NAME: Record<string, string> = {
  CASH: 'efectivo',
  CARD: 'tarjeta',
  COMP: 'cortesía',
};

/** Nombres del método solo (`Efectivo`); una pantalla puede cambiar alguno (la terminal dice «Terminal»). */
const METHOD_NAME: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  COMP: 'Cortesía',
  COURTESY: 'Cortesía',
  MIXED: 'Mixto',
};

/** «$50», «$1,250» o «$450.50»: el monto sin ceros de más. */
export function shortAmount(amount: number): string {
  const n = Math.round((Number(amount) + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(n)) return '$0';
  return Number.isInteger(n)
    ? `$${n.toLocaleString('es-MX')}`
    : `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Partes limpias: método en mayúsculas (sin método = efectivo, como el corte), monto mayor a 0, las del mismo método juntas. */
export function cleanPaymentParts(
  parts: readonly PaymentPartLike[] | null | undefined
): PaymentPartClean[] {
  if (!Array.isArray(parts)) return [];
  const byMethod = new Map<string, number>();
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const amount = Number(part.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const method = String(part.method ?? '')
      .trim()
      .toUpperCase();
    const key = method || 'CASH';
    byMethod.set(key, Math.round(((byMethod.get(key) ?? 0) + amount) * 100) / 100);
  }
  return [...byMethod].map(([method, amount]) => ({ method, amount }));
}

/** ¿Se pagó con dos o más métodos distintos? La cortesía no cuenta como método. */
export function isMixedPaymentParts(parts: readonly PaymentPartLike[] | null | undefined): boolean {
  const methods = cleanPaymentParts(parts)
    .filter((p) => p.method !== 'COMP')
    .map((p) => p.method);
  return new Set(methods).size >= 2;
}

/** «$50 efectivo + $450 tarjeta» (el efectivo primero); vacío si no hay partes. */
export function paymentPartsDetail(parts: readonly PaymentPartLike[] | null | undefined): string {
  const rank = (m: string) => (m === 'CASH' ? 0 : m === 'CARD' ? 1 : 2);
  return cleanPaymentParts(parts)
    .sort((a, b) => rank(a.method) - rank(b.method))
    .map((p) => `${shortAmount(p.amount)} ${DETAIL_NAME[p.method] ?? p.method.toLowerCase()}`)
    .join(' + ');
}

/** «Mixto · $50 efectivo + $450 tarjeta» si la venta es mixta; null si no. */
export function mixedPaymentLabel(
  parts: readonly PaymentPartLike[] | null | undefined
): string | null {
  return isMixedPaymentParts(parts) ? `Mixto · ${paymentPartsDetail(parts)}` : null;
}

export interface SalePaymentSource {
  paymentMethod?: string | null;
  paymentParts?: readonly PaymentPartLike[] | null;
  isComp?: boolean | null;
}

/**
 * Rótulo del pago de una venta: «Cortesía», «Mixto · $50 efectivo + $450 tarjeta», «Mixto» (si dice MIXED y no trae
 * las partes) o el nombre del método. `names` cambia el nombre de algún método en una pantalla concreta.
 */
export function salePaymentLabel(
  sale: SalePaymentSource,
  names: Record<string, string> = {}
): string {
  if (sale.isComp) return names.COMP ?? METHOD_NAME.COMP!;
  const mixed = mixedPaymentLabel(sale.paymentParts);
  if (mixed) return mixed;
  const method = String(sale.paymentMethod ?? '')
    .trim()
    .toUpperCase();
  if (!method) return '';
  return names[method] ?? METHOD_NAME[method] ?? String(sale.paymentMethod);
}
