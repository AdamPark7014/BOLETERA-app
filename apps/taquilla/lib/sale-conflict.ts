/**
 * Piezas puras del cobro cuando el servidor contesta uno de los tres 409 (total cambiado, por devolver, venta fallida).
 * Los textos y el reparto de dinero viven en `@boletera/shared` (`checkout-conflict`); aquí solo se arma lo que la venta
 * tenía a la vista y lo que se reenvía. Sin imports de ejecución: se prueba con `node --test --experimental-strip-types`.
 */
import type { PaymentPart } from './cash';
import type { SaleSnapshot, SaleTender } from '@boletera/shared';

export type VentaMetodo = 'CASH' | 'CARD' | 'COMP' | 'MIXED';

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** La forma de pago que entiende `@boletera/shared`; la cortesía no cobra nada y no tiene devolución. */
export function tenderOf(method: VentaMetodo): SaleTender | null {
  return method === 'COMP' ? null : method;
}

/** Un cobro armado: lo que se manda al servidor y lo que hace falta para repartir una devolución. */
export interface IntentoCobro {
  /** La del intento de la venta (`lib/sale-attempt`): la misma mientras el servidor no haya dicho que la orden no existe. */
  clientSaleId: string;
  sale: SaleSnapshot;
  /** Partes del pago mixto, tal como se mandan. */
  paymentParts?: PaymentPart[];
  /** Efectivo recibido y cambio a dar (efectivo y mixto). */
  cash: { received: number; change: number } | null;
}

/** Lo que dice `retryAfterTotalConfirmed` de `@boletera/shared`. */
export interface TotalConfirmado {
  expectedTotal: number;
  cashDue: number | null;
  cashReceived: number | null;
  cardAmount: number | null;
}

/**
 * El cajero confirmó el total nuevo: el mismo cobro, con el total nuevo como `expectedTotal`. En mixto la tarjeta queda
 * como estaba y el efectivo sube a `cashDue`; el efectivo recibido sube lo que haga falta. Si la terminal ya aprobó es cosa del
 * intento de la venta (`terminalCobrada`), no de este cobro.
 */
export function reenvioConTotalNuevo(prev: IntentoCobro, retry: TotalConfirmado): IntentoCobro {
  const tender = prev.sale.tender;
  const card = retry.cardAmount != null ? round2(retry.cardAmount) : null;
  const sale: SaleSnapshot = {
    tender,
    expectedTotal: retry.expectedTotal,
    ...(tender === 'MIXED' && card != null ? { cardAmount: card } : {}),
    ...(retry.cashReceived != null ? { cashReceived: retry.cashReceived } : {}),
  };

  let paymentParts: PaymentPart[] | undefined;
  if (tender === 'MIXED') {
    paymentParts = [];
    if (retry.cashDue != null && retry.cashDue > 0) {
      paymentParts.push({ method: 'CASH', amount: round2(retry.cashDue) });
    }
    if (card != null && card > 0) paymentParts.push({ method: 'CARD', amount: card });
  }

  const cash =
    tender === 'CARD' || retry.cashReceived == null
      ? null
      : {
          received: round2(retry.cashReceived),
          change: round2(Math.max(0, retry.cashReceived - (retry.cashDue ?? retry.expectedTotal))),
        };

  return { clientSaleId: prev.clientSaleId, sale, paymentParts, cash };
}
