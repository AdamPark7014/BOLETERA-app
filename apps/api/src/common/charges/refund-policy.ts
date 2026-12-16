import { round2 } from './compute-charges';
import type { ChargeLine } from './charge-types';

/**
 * Qué se devuelve según la causa del reembolso (`docs/CONCEPTOS-DE-COBRO.md`, tabla de reembolsos):
 *
 * - PROVIDER_CANCELLATION (culpa del promotor o la plataforma): boleto + cargos reembolsables + bonificación mínima
 *   del 20 % (art. 92 TER LFPC, práctica de Profeco).
 * - FORCE_MAJEURE (clima, enfermedad del artista, autoridad) y RESCHEDULE: boleto + cargos reembolsables.
 * - VOLUNTARY (el comprador no puede ir): solo el boleto, y solo si el evento lo permite. Los cargos no regresan.
 */
export type RefundCause = 'PROVIDER_CANCELLATION' | 'FORCE_MAJEURE' | 'RESCHEDULE' | 'VOLUNTARY';

export const PROVIDER_BONUS_RATE = 0.2;

export interface RefundLine {
  concept: ChargeLine['concept'] | 'BONUS';
  label: string;
  amount: number;
  vat: number;
  total: number;
  /** Quién pone el dinero: el boleto sale del promotor; los cargos, de quien los cobró. */
  fundedBy: 'PROMOTER' | 'PLATFORM' | 'VENUE';
}

export interface RefundPlan {
  cause: RefundCause;
  lines: RefundLine[];
  total: number;
}

export function refundPolicyFor(
  cause: RefundCause,
  lines: ChargeLine[],
  options: { eventAllowsVoluntary?: boolean; bonusRate?: number } = {}
): RefundPlan {
  const buyerPaid = lines.filter(
    (l) => l.concept === 'TICKET' || (l.payer === 'BUYER' && !l.absorbed)
  );
  const out: RefundLine[] = [];
  const push = (l: ChargeLine) =>
    out.push({
      concept: l.concept,
      label: l.label,
      amount: l.amount,
      vat: l.vat,
      total: round2(l.amount + l.vat),
      fundedBy:
        l.concept === 'TICKET' ? 'PROMOTER' : l.beneficiary === 'VENUE' ? 'VENUE' : 'PLATFORM',
    });

  if (cause === 'VOLUNTARY') {
    if (options.eventAllowsVoluntary) {
      for (const l of buyerPaid) if (l.concept === 'TICKET') push(l);
    }
  } else {
    for (const l of buyerPaid) if (l.concept === 'TICKET' || l.refundable) push(l);
  }

  if (cause === 'PROVIDER_CANCELLATION') {
    const paid = round2(buyerPaid.reduce((acc, l) => acc + l.amount + l.vat, 0));
    const bonus = round2(paid * (options.bonusRate ?? PROVIDER_BONUS_RATE));
    if (bonus > 0) {
      out.push({
        concept: 'BONUS',
        label: 'Bonificación (20 %)',
        amount: bonus,
        vat: 0,
        total: bonus,
        fundedBy: 'PROMOTER',
      });
    }
  }

  return { cause, lines: out, total: round2(out.reduce((acc, l) => acc + l.total, 0)) };
}
