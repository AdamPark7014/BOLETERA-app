import { roundMoney } from './buyer-types';

/**
 * Precio del boleto según la forma de pago (pedido de Adam, 25-12-2026).
 *
 * El precio normal de la zona (`Offer.basePrice`) es el de tarjeta y el que se anuncia. Transferencia y efectivo pueden
 * costar menos, nunca más: así el total no sube al pagar y sigue valiendo el tope de lo cotizado al apartar.
 * La regla del evento es un porcentaje para todas las zonas; una zona puede llevar su propio precio.
 */
export type PriceMethodGroup = 'CARD' | 'TRANSFER' | 'CASH';

export interface MethodPriceRule {
  /** Porcentaje menos que tarjeta para todas las zonas del evento (10 = 10 % menos). */
  percentOff?: number | null;
  /** Precio propio de la zona. Le gana al porcentaje. */
  zonePrice?: number | null;
}

export type MethodPriceRules = Partial<Record<'TRANSFER' | 'CASH', MethodPriceRule>>;

const GROUP_BY_METHOD: Record<string, PriceMethodGroup> = {
  SPEI: 'TRANSFER',
  BANK_TRANSFER: 'TRANSFER',
  CASH: 'CASH',
  OXXO: 'CASH',
};

/** Sin forma de pago, con una desconocida o con pago mixto se cobra el precio normal. */
export function priceMethodGroup(method?: string | null): PriceMethodGroup {
  return GROUP_BY_METHOD[(method ?? '').trim().toUpperCase()] ?? 'CARD';
}

type Money = { toString(): string } | number | null | undefined;
const num = (value: Money) => (value == null ? null : Number(value));

/**
 * Interruptor `PRICE_BY_METHOD_ENABLED=true`, apagado por omisión: sin él nadie puede guardar estos precios y, si ya
 * hubiera alguno en la base, el cálculo no lo mira. Todas las formas de pago cobran el precio normal.
 */
export function methodPricesEnabled(): boolean {
  return process.env.PRICE_BY_METHOD_ENABLED === 'true';
}

/** Reglas guardadas del evento y de la zona. Vacías con el interruptor apagado. */
export function methodPriceRules(
  event: { transferPercentOff?: Money; cashPercentOff?: Money },
  offer: { transferPrice?: Money; cashPrice?: Money }
): MethodPriceRules {
  if (!methodPricesEnabled()) return {};
  return {
    TRANSFER: { percentOff: num(event.transferPercentOff), zonePrice: num(offer.transferPrice) },
    CASH: { percentOff: num(event.cashPercentOff), zonePrice: num(offer.cashPrice) },
  };
}

/** Precio unitario de la zona, sin cargos. Una regla inválida no cambia el precio normal. */
export function methodUnitPrice(
  basePrice: number,
  method?: string | null,
  rules?: MethodPriceRules | null
): number {
  const group = priceMethodGroup(method);
  const rule = group === 'CARD' ? undefined : rules?.[group];
  if (!rule) return basePrice;
  const { zonePrice, percentOff } = rule;
  if (zonePrice != null) {
    return Number.isFinite(zonePrice) && zonePrice > 0 ? Math.min(zonePrice, basePrice) : basePrice;
  }
  if (percentOff == null || !(percentOff > 0 && percentOff < 100)) return basePrice;
  return roundMoney(basePrice * (1 - percentOff / 100));
}
