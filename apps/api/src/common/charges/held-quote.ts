import type { MethodPriceRules, PriceMethodGroup } from '../method-price';
import { methodUnitPrice, priceMethodGroup } from '../method-price';
import { chargesFor, type OrgPricingRates } from '../pricing-rates';
import type { ChargeLine } from './charge-types';
import { matchesScope, round2 } from './compute-charges';

/**
 * Foto del precio al apartar (`SeatHold.quote`).
 *
 * Al apartar todavía no se sabe cómo se va a pagar, y la pantalla enseña un total distinto por forma de pago. Se guarda
 * el precio de cada una y las reglas de cobro de ese momento; al pagar, el tope se calcula con esto y no se adivina qué
 * cambió después. Congela el precio, no el canal: se guardan las reglas de todos los canales y se aplican las del canal
 * donde se vende, tanto lo que paga el comprador como lo que absorbe el promotor. Los apartados sin foto siguen con el tope de siempre (`quotedTotal`).
 */
export interface HoldQuote {
  v: 1;
  /** Como texto: al guardar un número con muchos decimales, la base puede cambiarle el último y mover un centavo. */
  units: Record<PriceMethodGroup, string>;
  rates: OrgPricingRates;
}

/** Un apartado listo para calcular su tope. */
export interface HeldQuote {
  createdAt: Date;
  quote: HoldQuote;
}

export interface HeldCeiling {
  subtotal: number;
  fees: number;
  taxes: number;
  total: number;
  discount: number;
  lines: ChargeLine[];
}

export function holdQuote(
  basePrice: number,
  multiplier: number,
  methodRules: MethodPriceRules,
  rates: OrgPricingRates
): HoldQuote {
  // Sin redondear: es el mismo producto que usa la cotización en vivo, y así los dos cierran al mismo centavo.
  const unit = (method: string) =>
    String(methodUnitPrice(basePrice, method, methodRules) * multiplier);
  return {
    v: 1,
    units: { CARD: unit('CARD'), TRANSFER: unit('SPEI'), CASH: unit('CASH') },
    rates,
  };
}

/** Las tasas con solo las reglas que pueden tocar a esta zona: la foto no carga las de otras zonas del evento. */
export function ratesForOffer(rates: OrgPricingRates, offerId: string): OrgPricingRates {
  const env = rates.env;
  if (!env?.rules) return rates;
  const { organizationId, eventId } = env;
  const rules = env.rules.filter((r) => matchesScope(r, { organizationId, eventId, offerId }));
  return { ...rates, env: { ...env, rules } };
}

function isHoldQuote(raw: unknown): raw is HoldQuote {
  const q = raw as HoldQuote | null | undefined;
  return (
    q?.v === 1 &&
    !!q.rates &&
    [q.units?.CARD, q.units?.TRANSFER, q.units?.CASH].every((n) => n && Number.isFinite(Number(n)))
  );
}

/** Las fotos de unos apartados. Si a uno le falta, no hay tope que calcular con ellas. */
export function heldQuotes(holds: { createdAt: Date; quote?: unknown }[]): HeldQuote[] | undefined {
  const out: HeldQuote[] = [];
  for (const { createdAt, quote } of holds) {
    if (!isHoldQuote(quote)) return undefined;
    out.push({ createdAt, quote });
  }
  return out.length ? out : undefined;
}

/** Lo más que se cobra por unos boletos ya apartados, con la forma de pago elegida y el mismo descuento. */
export function heldCeiling(
  holds: HeldQuote[],
  scope: { offerId: string; channel: string; paymentMethod?: string; installments?: number },
  discountFor: (gross: number) => number
): HeldCeiling {
  const method = priceMethodGroup(scope.paymentMethod);
  // Los iguales van juntos: el redondeo por línea es el mismo que el de la cotización.
  const groups = new Map<string, { hold: HeldQuote; quantity: number }>();
  for (const hold of holds) {
    const key = JSON.stringify([hold.quote.units[method], hold.quote.rates]);
    const same = groups.get(key);
    if (same) same.quantity += 1;
    else groups.set(key, { hold, quantity: 1 });
  }
  const list = [...groups.values()];
  const grossOf = (g: (typeof list)[number]) => Number(g.hold.quote.units[method]) * g.quantity;
  const gross = list.reduce((acc, g) => acc + grossOf(g), 0);
  const discount = discountFor(gross);
  const out: HeldCeiling = { subtotal: 0, fees: 0, taxes: 0, total: 0, discount, lines: [] };
  let pending = discount;
  list.forEach((g, i) => {
    const share =
      i === list.length - 1 ? pending : round2(gross > 0 ? (discount * grossOf(g)) / gross : 0);
    pending = round2(pending - share);
    const { units, rates } = g.hold.quote;
    const parts = chargesFor(Number(units[method]), rates, {
      ...scope,
      quantity: g.quantity,
      discount: share,
      at: g.hold.createdAt,
    });
    out.subtotal = round2(out.subtotal + parts.subtotal);
    out.fees = round2(out.fees + parts.fees);
    out.taxes = round2(out.taxes + parts.taxes);
    out.total = round2(out.total + parts.total);
    out.lines.push(...parts.lines);
  });
  return out;
}
