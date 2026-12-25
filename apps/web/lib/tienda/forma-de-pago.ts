/** Lo que trae `POST /pricing/calculate-cart` cuando el evento cobra distinto según cómo se paga. */
type PreciosPorForma = {
  methodTotals?: Record<string, string>;
  methodSavings?: Record<string, string>;
};

/** Lo que cuesta la compra con esa forma de pago y cuánto se ahorra según el servidor. Sin precios distintos, `null`. */
export function methodPrice(
  pricing: PreciosPorForma | null | undefined,
  method: string
): { total: number; saves: number } | null {
  const total = Number(pricing?.methodTotals?.[method]);
  if (!Number.isFinite(total)) return null;
  return { total, saves: Number(pricing?.methodSavings?.[method]) || 0 };
}
