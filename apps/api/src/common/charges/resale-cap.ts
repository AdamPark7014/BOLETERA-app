import { ruleAmount, round2, type ResolvedRules } from './compute-charges';

/**
 * Reventa oficial al precio original (Ticketmaster Face Value Exchange; borrador de ley del Reino Unido; la
 * iniciativa del PRI llama abusiva la reventa a más de 20 % sobre el precio). El tope es lo que pagó por el boleto
 * el comprador original, sin cargos.
 */
export function resaleCapExceeded(askingPrice: number, originalTicketPrice: number): boolean {
  if (!(originalTicketPrice > 0)) return false;
  return round2(askingPrice) > round2(originalTicketPrice);
}

/** Comisión al vendedor con su tope (regla RESALE_SELLER_FEE; por omisión 5 % con tope de $100). */
export function resaleSellerFee(askingPrice: number, rules: ResolvedRules): number {
  const rule = rules.RESALE_SELLER_FEE;
  if (!rule) return 0;
  return ruleAmount(rule, askingPrice);
}
