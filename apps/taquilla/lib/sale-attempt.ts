/**
 * El intento de cobro de la venta armada (21-12-2026, ronda 2 del revisor frío).
 *
 * Regla de dinero: una venta ya enviada con la clave K NUNCA se reenvía con otra clave mientras el servidor no haya dicho
 * que no existe. Si el cobro falla de forma incierta (red caída con `navigator.onLine` en verdadero, tiempo agotado, 5xx,
 * respuesta perdida) el servidor pudo haber creado la orden: repetir con otra clave vende dos veces y, con tarjeta o mixto,
 * vuelve a pedir la terminal. Por eso la pantalla de venta lleva UN intento por venta armada: la clave, si la terminal ya
 * cobró y, tras «El total cambió», el cobro CONFIRMADO con el total nuevo.
 *
 * Todo aquí es puro y sin imports de ejecución: se prueba con `node --test --experimental-strip-types`.
 */
import type { CheckoutConflict } from '@boletera/shared';
import type { IntentoCobro, VentaMetodo } from './sale-conflict.ts';

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** Lo que identifica a una venta armada: si cambia cualquiera de estos datos, es OTRA venta. */
export interface DatosDeFirma {
  eventId: string;
  offerId: string;
  /** Boletos sin asiento elegido (con asientos manda `seatIds`). */
  quantity?: number;
  seatIds?: string[];
  method: VentaMetodo;
  /** El total que el cajero tiene en pantalla (en mixto, el completo). */
  expectedTotal: number;
  /** Mixto: lo que va en efectivo y en tarjeta. */
  cashPart?: number;
  cardPart?: number;
  buyerTypes?: { buyerTypeId: string; quantity: number }[];
  discountCode?: string;
}

/**
 * La firma de la venta armada. No entran el nombre ni el correo del comprador ni el efectivo recibido: no cambian qué se
 * vende ni cuánto cuesta. El orden de los asientos y de los tipos de comprador tampoco importa.
 */
export function firmaDeVenta(d: DatosDeFirma): string {
  const seats = [...(d.seatIds ?? [])].sort();
  const types = (d.buyerTypes ?? [])
    .filter((t) => t.quantity > 0)
    .map((t) => [t.buyerTypeId, t.quantity] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return JSON.stringify([
    d.eventId,
    d.offerId,
    seats.length ? 0 : (d.quantity ?? 0),
    seats,
    d.method,
    round2(d.expectedTotal),
    round2(d.cashPart ?? 0),
    round2(d.cardPart ?? 0),
    types,
    (d.discountCode ?? '').trim(),
  ]);
}

/** El intento vivo de una venta armada. Vive en memoria mientras la pestaña viva. */
export interface IntentoDeVenta {
  firma: string;
  /** La clave de esta venta ante el servidor. */
  clientSaleId: string;
  /** La terminal ya aprobó el cobro (tarjeta o mixto): no se vuelve a pedir ni a simular. */
  terminalCobrada: boolean;
  /** El cobro con el total nuevo ya confirmado en «El total cambió»; null si no hubo. Lleva la misma clave del intento. */
  confirmado: IntentoCobro | null;
}

/**
 * El intento para este toque a «Cobrar»: el mismo si la venta es la misma (misma firma); si no hay intento o la venta
 * cambió, uno nuevo con clave nueva.
 */
export function intentoParaCobrar(
  actual: IntentoDeVenta | null,
  firma: string,
  nuevaClave: () => string
): IntentoDeVenta {
  if (actual && actual.firma === firma) return actual;
  return { firma, clientSaleId: nuevaClave(), terminalCobrada: false, confirmado: null };
}

/** La terminal respondió: se marca justo antes de mandar la venta, para que un reintento solo la registre. */
export function conTerminalCobrada(intento: IntentoDeVenta): IntentoDeVenta {
  return intento.terminalCobrada ? intento : { ...intento, terminalCobrada: true };
}

/** El cajero confirmó el total nuevo: ese cobro es el que se reenvía mientras la venta no salga. */
export function conTotalConfirmado(intento: IntentoDeVenta, cobro: IntentoCobro): IntentoDeVenta {
  return { ...intento, confirmado: { ...cobro, clientSaleId: intento.clientSaleId } };
}

/** En qué terminó el envío de la venta. */
export type Desenlace =
  /** Salió bien. */
  | 'VENDIDA'
  /** `SETTLEMENT_REFUND_REQUIRED`: el dinero entró y los boletos no; sale la pantalla «Devuelve». */
  | 'POR_DEVOLVER'
  /** Quedó guardada en la cola sin red con esta misma clave. */
  | 'GUARDADA_SIN_RED'
  /** `ORDER_TOTAL_CHANGED`: no se creó nada; el cajero decide. El intento sigue igual. */
  | 'TOTAL_CAMBIO'
  /** `ORDER_PENDING` (o un 200 con la orden sin completar): sigue en proceso; se repite con la MISMA clave. */
  | 'EN_PROCESO'
  /** Red, tiempo agotado, 408/429/5xx, respuesta ilegible: no se sabe; se repite con la MISMA clave. */
  | 'INCIERTO'
  /** `ORDER_FAILED`: fallida sin cobro del servidor; la siguiente vez, clave NUEVA. */
  | 'FALLIDA'
  /** 400/403/404/409/410/422: el servidor dijo que no; la siguiente vez, clave NUEVA. */
  | 'RECHAZO_DEFINITIVO';

/**
 * El intento que queda tras ese desenlace (null = se descarta).
 *  - Se acabó la venta (vendida, por devolver, guardada sin red): se descarta.
 *  - El servidor no sabe o la tiene en proceso (total cambiado, en proceso, incierto): el mismo intento.
 *  - El servidor dijo que la orden no existe (fallida, rechazo): clave nueva. Con la terminal ya cobrada se conserva eso y
 *    el cobro confirmado (re-firmado con la clave nueva): la siguiente vez solo se registra, con el total que ya se cobró.
 *    Sin terminal no hay dinero que proteger y el siguiente cobro arma todo de la pantalla.
 */
export function siguienteIntento(
  actual: IntentoDeVenta,
  desenlace: Desenlace,
  nuevaClave: () => string
): IntentoDeVenta | null {
  switch (desenlace) {
    case 'VENDIDA':
    case 'POR_DEVOLVER':
    case 'GUARDADA_SIN_RED':
      return null;
    case 'TOTAL_CAMBIO':
    case 'EN_PROCESO':
    case 'INCIERTO':
      return actual;
    case 'FALLIDA':
    case 'RECHAZO_DEFINITIVO': {
      if (!actual.terminalCobrada) return null;
      const clientSaleId = nuevaClave();
      return {
        ...actual,
        clientSaleId,
        confirmado: actual.confirmado ? { ...actual.confirmado, clientSaleId } : null,
      };
    }
  }
}

/** Estados HTTP con los que el servidor dice «no» y no creó la orden. Todo lo demás es incierto. */
const RECHAZOS_DEFINITIVOS = new Set([400, 403, 404, 409, 410, 422]);

/**
 * Un error que NO trae uno de los tres 409 del cobro: ¿el servidor dijo que no, o no se sabe? Sin `status` (sin red, tiempo
 * agotado) o con 408/429/5xx (y 401 a medias de reautenticar) no se sabe: es incierto y la clave se conserva.
 */
export function desenlaceDeError(
  status: number | null | undefined
): 'RECHAZO_DEFINITIVO' | 'INCIERTO' {
  return typeof status === 'number' && RECHAZOS_DEFINITIVOS.has(status)
    ? 'RECHAZO_DEFINITIVO'
    : 'INCIERTO';
}

/** Lo que el cobro devuelve con un 200. */
export interface RespuestaDeCobro {
  status?: unknown;
  publicId?: unknown;
  total?: unknown;
  paymentMethod?: unknown;
}

/**
 * Un 200 NO siempre es una venta hecha: el API repite la respuesta de una orden que ya existe aunque siga PENDING (o esté
 * CANCELLED). Solo COMPLETED es «vendido». Devuelve null si la venta salió; si no, el conflicto equivalente para que lo
 * trate el mismo camino que un 409 (en proceso, por devolver, fallida). Sin `status` (API anterior) se da por completada.
 */
export function conflictoDeRespuesta(r: RespuestaDeCobro): CheckoutConflict | null {
  if (typeof r.status !== 'string' || !r.status.trim()) return null;
  const status = r.status.trim().toUpperCase();
  if (status === 'COMPLETED' || status === 'PAID') return null;
  const publicId = typeof r.publicId === 'string' && r.publicId.trim() ? r.publicId.trim() : null;
  if (status === 'PENDING') return { kind: 'ORDER_PENDING', publicId, message: null };
  const total = Number(r.total);
  if (status === 'PENDING_REFUND' && Number.isFinite(total) && total > 0) {
    return {
      kind: 'REFUND_REQUIRED',
      publicId,
      refundAmount: round2(total),
      currency: 'MXN',
      paymentMethod:
        typeof r.paymentMethod === 'string' && r.paymentMethod.trim()
          ? r.paymentMethod.trim().toUpperCase()
          : 'CASH',
      reason: null,
      message: null,
    };
  }
  return { kind: 'ORDER_FAILED', publicId, message: null };
}
