/**
 * Los tres 409 de `POST /taquilla/checkout` y lo que dice la pantalla de cada uno (21-12-2026).
 *
 * Contrato del API (commits 17d60f1f, 0227ace7 y ee35e63b):
 *  - `ORDER_TOTAL_CHANGED` { expectedTotal, total, currency }: el total real superó el que el cajero tenía en pantalla
 *    (`checkoutData.expectedTotal`). No se creó la orden. Se confirma y se reenvía con `expectedTotal` = el total nuevo.
 *  - `SETTLEMENT_REFUND_REQUIRED` { publicId, refundAmount, currency, paymentMethod, reason, message }: el dinero entró y
 *    los boletos no se pudieron emitir; la venta quedó «por devolver». Repetir la misma `clientSaleId` da este mismo 409.
 *  - `ORDER_FAILED` { publicId, message }: la venta falló sin cobro; repetir la misma `clientSaleId` ya no la «vende».
 *
 * Los textos viven aquí para que web, Android y iPhone digan lo mismo (cada plataforma pasa su formateador de dinero;
 * con el de las pruebas, `$1,250.00`, las tres coinciden letra por letra).
 */

export type SaleTender = 'CASH' | 'CARD' | 'MIXED';

export interface TotalChangedConflict {
  kind: 'TOTAL_CHANGED';
  expectedTotal: number;
  total: number;
  currency: string;
}

export interface RefundRequiredConflict {
  kind: 'REFUND_REQUIRED';
  publicId: string | null;
  refundAmount: number;
  currency: string;
  paymentMethod: string;
  reason: string | null;
  message: string | null;
}

export interface OrderFailedConflict {
  kind: 'ORDER_FAILED';
  publicId: string | null;
  message: string | null;
}

/** `ORDER_PENDING` (solo en `failures` de la cola sin señal): la venta sigue en proceso en el servidor; todavía puede completarse. */
export interface OrderPendingConflict {
  kind: 'ORDER_PENDING';
  publicId: string | null;
  message: string | null;
}

export type CheckoutConflict =
  | TotalChangedConflict
  | RefundRequiredConflict
  | OrderFailedConflict
  | OrderPendingConflict;

export const CHECKOUT_CODES = {
  totalChanged: 'ORDER_TOTAL_CHANGED',
  refundRequired: 'SETTLEMENT_REFUND_REQUIRED',
  orderFailed: 'ORDER_FAILED',
  orderPending: 'ORDER_PENDING',
} as const;

export type Money = (amount: number) => string;

/** `$1,250.00`: el formateador de las pruebas y el de respaldo. Cada pantalla pasa el suyo. */
export const defaultMoney: Money = (amount) =>
  `$${(Math.round((Number(amount) + Number.EPSILON) * 100) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function num(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : (value as number);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * El conflicto que trae un cuerpo de error o una entrada de `failures` de `offline/sync`. Sin `code` conocido = null.
 * Un cuerpo sin cifras válidas tampoco cuenta (no se puede enseñar «$0.00»): quien llama cae al mensaje del servidor.
 */
export function checkoutConflictFromBody(body: unknown): CheckoutConflict | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const code = text(b.code);
  if (code === CHECKOUT_CODES.totalChanged) {
    const expectedTotal = num(b.expectedTotal);
    const total = num(b.total);
    if (expectedTotal == null || total == null || total <= 0) return null;
    return {
      kind: 'TOTAL_CHANGED',
      expectedTotal: round2(expectedTotal),
      total: round2(total),
      currency: text(b.currency) ?? 'MXN',
    };
  }
  // Una venta que quedó por devolver llega con su propio código y lo que se debe: la misma pantalla «Devuelve».
  if (code === CHECKOUT_CODES.refundRequired || code === 'VENTA_POR_DEVOLVER') {
    const refundAmount = num(b.refundAmount);
    if (refundAmount == null || refundAmount <= 0) return null;
    return {
      kind: 'REFUND_REQUIRED',
      publicId: text(b.publicId),
      refundAmount: round2(refundAmount),
      currency: text(b.currency) ?? 'MXN',
      paymentMethod: (text(b.paymentMethod) ?? 'CASH').toUpperCase(),
      reason: text(b.reason),
      message: text(b.message),
    };
  }
  if (code === CHECKOUT_CODES.orderFailed) {
    return { kind: 'ORDER_FAILED', publicId: text(b.publicId), message: text(b.message) };
  }
  if (code === CHECKOUT_CODES.orderPending) {
    return { kind: 'ORDER_PENDING', publicId: text(b.publicId), message: text(b.message) };
  }
  return null;
}

/** Solo los 409 cuentan: otro código HTTP con el mismo `code` no es este contrato. */
export function checkoutConflictFrom(
  status: number | null | undefined,
  body: unknown
): CheckoutConflict | null {
  if (status !== 409) return null;
  return checkoutConflictFromBody(body);
}

// ---------------------------------------------------------------------------
// Total cambiado: antes y ahora, confirmar antes de cobrar
// ---------------------------------------------------------------------------

export interface TotalChangedPrompt {
  title: string;
  /** Renglones de la hoja, en orden. */
  lines: string[];
  confirmLabel: string;
  cancelLabel: string;
  /** Lo que ya cobró la terminal: si se cancela hay que devolverlo. Null = no se cobró nada que devolver. */
  refundOnCancel: number | null;
  /** Lo que sube (o, si bajó, lo que baja) el total nuevo; siempre mayor a 0. */
  difference: number;
}

/**
 * El total BAJÓ (solo pasa cuando la caja cotizó con el ensayo y mandó `totalEnsayado`): si la terminal cobró de más,
 * se devuelve en la terminal.
 */
function totalDroppedPrompt(
  p: { tender: SaleTender; before: number; now: number; cardAmount?: number },
  money: Money
): TotalChangedPrompt {
  const { before, now } = p;
  const difference = round2(before - now);
  const title = 'El total cambió';
  const cancel = `Cancelar y devolver ${money(before)}`;
  if (p.tender === 'CARD') {
    return {
      title,
      lines: [
        `La terminal ya cobró ${money(before)}. El total bajó a ${money(now)}: devuelve ${money(difference)} en la terminal.`,
      ],
      confirmLabel: `Ya devolví ${money(difference)}`,
      cancelLabel: cancel,
      refundOnCancel: before,
      difference,
    };
  }
  if (p.tender === 'MIXED') {
    const card = round2(p.cardAmount ?? 0);
    const extra = round2(Math.max(0, card - now));
    const cash = round2(Math.max(0, now - card));
    return {
      title,
      lines: [
        extra > 0
          ? `La tarjeta ya cobró ${money(card)}. El total bajó a ${money(now)}: devuelve ${money(extra)} en la terminal y no cobres efectivo.`
          : `La tarjeta ya cobró ${money(card)}. El total bajó a ${money(now)}: en efectivo son ${money(cash)}.`,
      ],
      confirmLabel: extra > 0 ? `Ya devolví ${money(extra)}` : `Cobrar ${money(cash)} en efectivo`,
      cancelLabel: cancel,
      refundOnCancel: before,
      difference,
    };
  }
  return {
    title,
    lines: [
      `Antes ${money(before)}`,
      `Ahora ${money(now)}`,
      'El total bajó: cobra el nuevo y devuelve lo que sobre.',
    ],
    confirmLabel: `Cobrar ${money(now)}`,
    cancelLabel: 'Cancelar',
    refundOnCancel: null,
    difference,
  };
}

/**
 * `expectedTotal` es lo que el cajero tenía en pantalla y `total` lo que ahora pide el servidor.
 * `cardAmount`: en tarjeta, el total que la terminal ya aprobó; en mixto, solo la parte de tarjeta.
 */
export function totalChangedPrompt(
  p: { tender: SaleTender; expectedTotal: number; total: number; cardAmount?: number },
  money: Money = defaultMoney
): TotalChangedPrompt {
  const before = round2(p.expectedTotal);
  const now = round2(p.total);
  if (now < before) {
    return totalDroppedPrompt({ tender: p.tender, before, now, cardAmount: p.cardAmount }, money);
  }
  const difference = round2(Math.max(0, now - before));
  if (p.tender === 'CARD') {
    return {
      title: 'El total cambió',
      lines: [
        `La terminal ya cobró ${money(before)}. El total ahora es ${money(now)}: faltan ${money(difference)}.`,
      ],
      confirmLabel: `Ya cobré los ${money(difference)}`,
      cancelLabel: `Cancelar y devolver ${money(before)}`,
      refundOnCancel: before,
      difference,
    };
  }
  if (p.tender === 'MIXED') {
    const card = round2(p.cardAmount ?? 0);
    return {
      title: 'El total cambió',
      lines: [
        `La tarjeta ya cobró ${money(card)}. El total ahora es ${money(now)}: faltan ${money(difference)} en efectivo.`,
      ],
      confirmLabel: `Ya recibí los ${money(difference)}`,
      cancelLabel: `Cancelar y devolver ${money(before)}`,
      refundOnCancel: before,
      difference,
    };
  }
  return {
    title: 'El total cambió',
    lines: [
      `Antes ${money(before)}`,
      `Ahora ${money(now)}`,
      'Confírmalo con el cliente antes de cobrar.',
    ],
    confirmLabel: `Cobrar ${money(now)}`,
    cancelLabel: 'Cancelar',
    refundOnCancel: null,
    difference,
  };
}

// ---------------------------------------------------------------------------
// «Devuelve $X al cliente»
// ---------------------------------------------------------------------------

/** Cuánto va por efectivo y cuánto por tarjeta. En mixto, la tarjeta es lo que ya había aprobado la terminal (sin pasar de lo devuelto). */
export function splitRefund(
  amount: number,
  tender: SaleTender,
  cardAmount?: number
): { cash: number; card: number } {
  const total = round2(Math.max(0, amount));
  if (tender === 'CARD') return { cash: 0, card: total };
  if (tender === 'MIXED') {
    const card = round2(Math.min(total, Math.max(0, cardAmount ?? 0)));
    return { cash: round2(total - card), card };
  }
  return { cash: total, card: 0 };
}

/** `CHARGED_NO_TICKET`: el total cambió con la terminal ya cobrada; no hay orden y la venta no se reintenta. */
export type RefundOrigin = 'SERVER' | 'TOTAL_CANCELLED' | 'CHARGED_NO_TICKET';

/** Una devolución que el cajero todavía debe hacer. Se guarda en el aparato hasta «Ya lo devolví». */
export interface PendingRefund {
  /** Folio de la venta (`publicId`) o un id local si no hay orden. */
  id: string;
  publicId: string | null;
  amount: number;
  cash: number;
  card: number;
  currency: string;
  origin: RefundOrigin;
  /** Con qué buscar el cobro cuando no hay folio: la referencia de la terminal o la clave de la venta. */
  reference?: string;
  /** ISO 8601, cuándo se detectó. */
  createdAt: string;
}

export interface RefundScreenTexts {
  title: string;
  lead: string;
  /** «Venta BT-12»; null si la devolución no tiene folio. */
  folio: string | null;
  lines: string[];
  /** La venta NO se vendió: ni boletos ni impresión. */
  warning: string;
  button: string;
}

export function refundScreenTexts(
  r: Pick<PendingRefund, 'amount' | 'cash' | 'card' | 'publicId' | 'origin' | 'reference'>,
  money: Money = defaultMoney
): RefundScreenTexts {
  const lines: string[] = [];
  if (r.cash > 0) lines.push(`Efectivo ${money(r.cash)}`);
  if (r.card > 0) lines.push(`Tarjeta ${money(r.card)}: anula el cobro en la terminal`);
  const sinBoleto = r.origin === 'CHARGED_NO_TICKET';
  return {
    title: sinBoleto
      ? 'Cobrado sin boleto: devuelve en la terminal'
      : `Devuelve ${money(r.amount)} al cliente`,
    lead: sinBoleto
      ? 'El total cambió después de cobrar en la terminal: no se emitieron boletos.'
      : r.origin === 'TOTAL_CANCELLED'
        ? 'Cancelaste la venta porque el total cambió.'
        : 'La venta no se completó: no se emitieron boletos.',
    folio: r.publicId
      ? `Venta ${r.publicId}`
      : sinBoleto && r.reference
        ? `Referencia ${r.reference}`
        : null,
    lines,
    warning: 'No entregues boletos ni imprimas nada.',
    button: 'Ya lo devolví',
  };
}

/** La devolución pendiente que sale de un 409 `SETTLEMENT_REFUND_REQUIRED`, repartida con la forma de pago de la venta. */
export function pendingRefundFromConflict(
  c: RefundRequiredConflict,
  tender: SaleTender,
  cardAmount: number | undefined,
  nowIso: string
): PendingRefund {
  const split = splitRefund(c.refundAmount, tender, cardAmount);
  return {
    id: c.publicId ?? `local-${nowIso}`,
    publicId: c.publicId,
    amount: c.refundAmount,
    ...split,
    currency: c.currency,
    origin: 'SERVER',
    createdAt: nowIso,
  };
}

/** La devolución pendiente de cancelar una venta cuyo total cambió con la terminal ya cobrada. */
export function pendingRefundFromCancel(
  amount: number,
  tender: SaleTender,
  cardAmount: number | undefined,
  currency: string,
  localId: string,
  nowIso: string
): PendingRefund {
  const split = splitRefund(amount, tender, cardAmount);
  return {
    id: localId,
    publicId: null,
    amount: round2(amount),
    ...split,
    currency,
    origin: 'TOTAL_CANCELLED',
    createdAt: nowIso,
  };
}

// ---------------------------------------------------------------------------
// Venta fallida con el cajero presente
// ---------------------------------------------------------------------------

/**
 * `ORDER_FAILED`: no hubo cobro en el servidor. La venta queda armada y se reenvía con una `clientSaleId` nueva.
 * Con tarjeta o mixto la terminal sí cobró: no se vuelve a cobrar, solo se registra.
 */
export function orderFailedNotice(tender: SaleTender): string {
  return tender === 'CASH'
    ? 'Esa venta no se completó y no hubo cobro. Vuelve a cobrar.'
    : 'Esa venta no se completó. La terminal ya cobró: no la cobres otra vez, solo vuelve a registrarla.';
}

// ---------------------------------------------------------------------------
// «Por revisar»: ventas sin señal que el servidor no aceptó
// ---------------------------------------------------------------------------

/** La venta sigue en proceso en el servidor: no es un rechazo, no se devuelve nada y se reenvía sola con la misma clave. */
export const ORDER_PENDING_ADVICE =
  'La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola.';

/**
 * Qué hacer con una venta guardada sin señal que el servidor no registró (el cliente ya pagó). `tender` es cómo pagó; sin
 * decirlo se entiende efectivo (la app de Android solo encola efectivo; la web también tarjeta y mixto).
 */
export function reviewAdvice(
  conflict: CheckoutConflict | null,
  amount: number,
  money: Money = defaultMoney,
  tender: SaleTender = 'CASH'
): string {
  if (conflict?.kind === 'ORDER_PENDING') return ORDER_PENDING_ADVICE;
  const cash = tender === 'CASH';
  if (conflict?.kind === 'REFUND_REQUIRED') {
    if (cash) {
      return `Devuelve ${money(conflict.refundAmount)} en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver».`;
    }
    return tender === 'CARD'
      ? `Anula el cobro de ${money(conflict.refundAmount)} en la terminal: no se pudieron emitir los boletos y la venta quedó «por devolver».`
      : `Devuelve ${money(conflict.refundAmount)} al cliente: anula en la terminal la parte de tarjeta y regresa el resto en efectivo. No se pudieron emitir los boletos y la venta quedó «por devolver».`;
  }
  if (conflict?.kind === 'ORDER_FAILED') {
    return cash
      ? `La venta de ${money(amount)} no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente.`
      : `La venta de ${money(amount)} no se completó y no se registró. La terminal ya cobró: véndela otra vez sin cobrar de nuevo o anula el cobro y devuelve lo cobrado.`;
  }
  if (conflict?.kind === 'TOTAL_CHANGED') {
    if (conflict.total < conflict.expectedTotal) {
      const back = money(round2(conflict.expectedTotal - conflict.total));
      const moved = `El total bajó de ${money(conflict.expectedTotal)} a ${money(conflict.total)}.`;
      if (cash) return `${moved} Devuelve ${back} al cliente y avisa a tu supervisor.`;
      return tender === 'CARD'
        ? `${moved} La terminal ya cobró ${money(conflict.expectedTotal)}: devuelve ${back} en la terminal y avisa a tu supervisor.`
        : `${moved} Devuelve ${back} al cliente (en la terminal si la tarjeta cobró de más) y avisa a tu supervisor.`;
    }
    const difference = round2(Math.max(0, conflict.total - conflict.expectedTotal));
    if (cash) {
      return `El total cambió de ${money(conflict.expectedTotal)} a ${money(conflict.total)}. Cobra ${money(difference)} más al cliente y avisa a tu supervisor.`;
    }
    return tender === 'CARD'
      ? `El total cambió de ${money(conflict.expectedTotal)} a ${money(conflict.total)}. La terminal ya cobró ${money(conflict.expectedTotal)}: cobra ${money(difference)} más en la terminal y avisa a tu supervisor.`
      : `El total cambió de ${money(conflict.expectedTotal)} a ${money(conflict.total)}. Cobra ${money(difference)} más en efectivo y avisa a tu supervisor.`;
  }
  return cash
    ? `No se registró la venta de ${money(amount)}. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero.`
    : `No se registró la venta de ${money(amount)}. El cliente ya pagó: avisa a tu supervisor antes de devolverle el dinero o anular el cobro en la terminal.`;
}

/** El botón de cada venta de «Por revisar»: lo que el cajero hizo con el cliente. */
export function reviewActionLabel(
  conflict: CheckoutConflict | null,
  money: Money = defaultMoney
): string {
  if (conflict?.kind === 'ORDER_PENDING') return 'Reintentar ahora';
  if (conflict?.kind === 'REFUND_REQUIRED') return 'Ya devolví';
  if (conflict?.kind === 'TOTAL_CHANGED') return `Confirmar ${money(conflict.total)} y enviar`;
  return 'Ya la resolví';
}

/** Una venta en proceso no se puede marcar como resuelta ni borrar: el servidor todavía puede completarla. */
export function canResolveByHand(conflict: CheckoutConflict | null): boolean {
  return conflict?.kind !== 'ORDER_PENDING';
}

// ---------------------------------------------------------------------------
// Qué hacer con cada conflicto
// ---------------------------------------------------------------------------

/** Lo que el cajero tenía armado al cobrar: con eso se reparte lo cobrado y se reenvía. */
export interface SaleSnapshot {
  tender: SaleTender;
  /** El total que veía en pantalla (en mixto, el completo). */
  expectedTotal: number;
  /** Solo en mixto: lo que ya cobró la terminal con tarjeta. En tarjeta es `expectedTotal`. */
  cardAmount?: number;
  /** El efectivo que recibió (efectivo y mixto). */
  cashReceived?: number;
}

export type ConflictPlan =
  /** Preguntar antes de cobrar: «Antes… Ahora…». */
  | { type: 'ASK_TOTAL'; prompt: TotalChangedPrompt; conflict: TotalChangedConflict }
  /** Pantalla completa «Devuelve $X al cliente»: sin vendido, sin boletos, sin impresión. */
  | { type: 'SHOW_REFUND'; refund: PendingRefund }
  /** La venta sigue armada; la siguiente vez va con una `clientSaleId` nueva. */
  | { type: 'RETRY_NEW_SALE'; notice: string; terminalAlreadyCharged: boolean }
  /** `ORDER_PENDING`: sigue en proceso; se repite con la MISMA clave y no se cobra ni se devuelve nada. */
  | { type: 'IN_PROGRESS'; notice: string };

export function planForConflict(
  conflict: CheckoutConflict,
  sale: SaleSnapshot,
  nowIso: string,
  money: Money = defaultMoney
): ConflictPlan {
  if (conflict.kind === 'TOTAL_CHANGED') {
    return {
      type: 'ASK_TOTAL',
      conflict,
      prompt: totalChangedPrompt(
        {
          tender: sale.tender,
          expectedTotal: conflict.expectedTotal,
          total: conflict.total,
          cardAmount: sale.cardAmount,
        },
        money
      ),
    };
  }
  if (conflict.kind === 'REFUND_REQUIRED') {
    return {
      type: 'SHOW_REFUND',
      refund: pendingRefundFromConflict(conflict, sale.tender, sale.cardAmount, nowIso),
    };
  }
  if (conflict.kind === 'ORDER_PENDING')
    return { type: 'IN_PROGRESS', notice: ORDER_PENDING_ADVICE };
  return {
    type: 'RETRY_NEW_SALE',
    notice: orderFailedNotice(sale.tender),
    terminalAlreadyCharged: sale.tender !== 'CASH',
  };
}

/**
 * El cajero confirmó el total nuevo: lo que se reenvía. La `clientSaleId` es la misma (la orden no se creó). En mixto la
 * tarjeta queda como estaba y el efectivo sube a `total − tarjeta`; el efectivo recibido sube lo que haga falta para cubrirlo.
 */
export function retryAfterTotalConfirmed(
  sale: SaleSnapshot,
  conflict: TotalChangedConflict
): {
  expectedTotal: number;
  cashDue: number | null;
  cashReceived: number | null;
  cardAmount: number | null;
} {
  const total = conflict.total;
  if (sale.tender === 'CARD') {
    return { expectedTotal: total, cashDue: null, cashReceived: null, cardAmount: total };
  }
  const card = sale.tender === 'MIXED' ? round2(Math.min(total, sale.cardAmount ?? 0)) : 0;
  const cashDue = round2(total - card);
  const cashReceived = round2(Math.max(sale.cashReceived ?? 0, cashDue));
  return {
    expectedTotal: total,
    cashDue,
    cashReceived,
    cardAmount: sale.tender === 'MIXED' ? card : null,
  };
}
