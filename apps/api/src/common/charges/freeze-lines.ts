import { round2 } from './compute-charges';
import type { ChargeLine } from './charge-types';

export type FrozenChargeLine = Omit<ChargeLine, 'concept'> & {
  concept: ChargeLine['concept'] | 'ADJUSTMENT';
};

/**
 * Junta las líneas de todas las zonas de una orden por concepto y quién paga, y cuadra contra el total cobrado.
 * Si el total final difiere (descuento por tipo de comprador, tope de la cotización del apartado o cortesía), la
 * diferencia queda en una línea «Ajuste» visible: la suma de las líneas siempre es lo que se cobró.
 */
export function freezeChargeLines(
  lines: ChargeLine[],
  chargedTotal: number,
  courtesy = false
): FrozenChargeLine[] {
  const merged = new Map<string, FrozenChargeLine>();
  for (const l of lines) {
    const key = `${l.concept}|${l.payer}|${l.absorbed ? 1 : 0}|${l.vatRate}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, { ...l });
      continue;
    }
    prev.quantity += l.quantity;
    prev.amount = round2(prev.amount + l.amount);
    prev.vat = round2(prev.vat + l.vat);
    prev.rebate = round2(prev.rebate + l.rebate);
    prev.unitAmount = prev.quantity ? round2(prev.amount / prev.quantity) : prev.unitAmount;
  }
  const out = [...merged.values()];
  const buyerSum = round2(
    out
      .filter((l) => l.concept === 'TICKET' || (l.payer === 'BUYER' && !l.absorbed))
      .reduce((acc, l) => acc + l.amount + l.vat, 0)
  );
  const diff = round2(chargedTotal - buyerSum);
  if (Math.abs(diff) >= 0.01) {
    out.push({
      concept: 'ADJUSTMENT',
      label: courtesy ? 'Cortesía' : 'Ajuste (tipo de comprador o precio apartado)',
      unitAmount: diff,
      quantity: 1,
      amount: diff,
      vatRate: 0,
      vat: 0,
      payer: 'BUYER',
      beneficiary: 'PROMOTER',
      refundable: true,
      absorbed: false,
      rebate: 0,
    });
  }
  return out;
}

/**
 * Lo que se le descuenta al promotor por una orden: la comisión sobre el boleto (PROMOTER_COMMISSION) y los cargos
 * que absorbió, cada uno con su IVA. Sirve igual para líneas vivas y congeladas.
 */
export function promoterCharges(
  lines: ReadonlyArray<{ concept: string; amount: number; vat: number; absorbed?: boolean }>
): number {
  return round2(
    lines
      .filter((l) => l.concept === 'PROMOTER_COMMISSION' || l.absorbed)
      .reduce((acc, l) => acc + l.amount + l.vat, 0)
  );
}

/** Solo la comisión sobre el boleto (sin los cargos absorbidos), para el estado de cuenta. */
export function promoterCommission(
  lines: ReadonlyArray<{ concept: string; amount: number; vat: number }>
): number {
  return round2(
    lines
      .filter((l) => l.concept === 'PROMOTER_COMMISSION')
      .reduce((acc, l) => acc + l.amount + l.vat, 0)
  );
}
