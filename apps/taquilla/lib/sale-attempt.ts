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

/**
 * Lo que identifica a una venta armada: si cambia cualquiera de estos datos, es OTRA venta.
 * El total y el reparto del mixto NO entran (24-12, revisor frío): salen de la cotización, que llega sola y puede cambiar
 * entre dos toques sin que el cajero toque nada; si entraran, un reintento tras un error incierto armaría otra clave y
 * volvería a pedir la terminal. Con la misma clave el servidor repite lo que ya hizo, con el total que sea.
 */
export interface DatosDeFirma {
  eventId: string;
  offerId: string;
  /** Boletos sin asiento elegido (con asientos manda `seatIds`). */
  quantity?: number;
  seatIds?: string[];
  method: VentaMetodo;
  buyerTypes?: { buyerTypeId: string; quantity: number }[];
  discountCode?: string;
}

/**
 * La firma de la venta armada. No entran el nombre ni el correo del comprador, el efectivo recibido ni el total: no cambian
 * qué se vende. El orden de los asientos y de los tipos de comprador tampoco importa.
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
  /** Lo que cobró la terminal (la parte de tarjeta); 0 si no cobró. Es lo que se devuelve si la venta se abandona. */
  montoTerminal: number;
  /**
   * La venta se mandó con esta clave y no se supo en qué quedó (incierto o en proceso): el servidor pudo crear la orden.
   * Mientras esté así la venta no se puede cambiar: solo repetir el mismo cobro hasta que el servidor conteste.
   */
  sinRespuesta: boolean;
  /** El cobro con el total nuevo ya confirmado en «El total cambió»; null si no hubo. Lleva la misma clave del intento. */
  confirmado: IntentoCobro | null;
  /**
   * Lo que se mandó la última vez con esta clave (montos, partes del mixto, efectivo). Mientras el envío esté sin respuesta
   * o la terminal ya haya cobrado, el reintento manda ESTO y no lo que diga la pantalla: la cotización o el reparto del
   * mixto pueden cambiar y el corte quedaría descuadrado con lo que cobró la terminal.
   */
  enviado: IntentoCobro | null;
}

/** Un intento nuevo, sin nada cobrado ni mandado. */
export function intentoNuevo(firma: string, nuevaClave: () => string): IntentoDeVenta {
  return {
    firma,
    clientSaleId: nuevaClave(),
    terminalCobrada: false,
    montoTerminal: 0,
    sinRespuesta: false,
    confirmado: null,
    enviado: null,
  };
}

/**
 * Se va a mandar este cobro con la clave del intento: queda anotado para los reintentos y queda «sin respuesta» desde
 * ANTES de mandarlo (24-12, tercera revisión): si la página se recarga con el cobro en camino, el servidor pudo crear la
 * orden y la venta no debe salir con otra clave. La respuesta del servidor lo aclara (`siguienteIntento`).
 */
export function conEnviado(intento: IntentoDeVenta, cobro: IntentoCobro): IntentoDeVenta {
  return {
    ...intento,
    sinRespuesta: true,
    enviado: { ...cobro, clientSaleId: intento.clientSaleId },
  };
}

/**
 * El cobro que se manda en este toque: el confirmado en «El total cambió» si lo hay; si no, lo ya enviado cuando hay algo
 * comprometido (envío sin respuesta o terminal cobrada); si no, null (se arma de la pantalla).
 */
export function cobroGuardado(intento: IntentoDeVenta): IntentoCobro | null {
  if (intento.confirmado) return intento.confirmado;
  if (intento.enviado && (intento.sinRespuesta || intento.terminalCobrada)) return intento.enviado;
  return null;
}

function esCobro(v: unknown): v is IntentoCobro {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  const sale = c.sale as Record<string, unknown> | undefined;
  return (
    typeof c.clientSaleId === 'string' &&
    !!sale &&
    typeof sale.tender === 'string' &&
    typeof sale.expectedTotal === 'number'
  );
}

/**
 * El intento guardado en el aparato (sobrevive a recargar la página o salir de la venta). Si el texto no es un intento
 * válido devuelve null. Solo se guardan intentos con algo comprometido.
 */
export function leerIntentoGuardado(raw: string | null | undefined): IntentoDeVenta | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.firma !== 'string' || typeof v.clientSaleId !== 'string') return null;
    const i: IntentoDeVenta = {
      firma: v.firma,
      clientSaleId: v.clientSaleId,
      terminalCobrada: v.terminalCobrada === true,
      montoTerminal: Number.isFinite(Number(v.montoTerminal)) ? round2(Number(v.montoTerminal)) : 0,
      sinRespuesta: v.sinRespuesta === true,
      confirmado: esCobro(v.confirmado) ? v.confirmado : null,
      enviado: esCobro(v.enviado) ? v.enviado : null,
    };
    return intentoComprometido(i) || i.confirmado ? i : null;
  } catch {
    return null;
  }
}

/** Qué pasa con el intento en este toque a «Cobrar». */
export type Arranque =
  /** La misma venta (o ninguna antes): se cobra con este intento. `devolver` > 0 si la venta anterior dejó tarjeta cobrada. */
  | { kind: 'COBRAR'; intento: IntentoDeVenta; devolver: number; claveAnterior: string | null }
  /** La venta cambió con un cobro anterior sin respuesta: no se cobra nada hasta repetir aquel con los mismos datos. */
  | { kind: 'BLOQUEADA'; actual: IntentoDeVenta };

/**
 * El intento para este toque a «Cobrar»:
 *  - Misma firma: el mismo intento (misma clave).
 *  - Venta distinta con un envío anterior sin respuesta: BLOQUEADA. Cambiarla mandaría otra clave y el servidor pudo
 *    haber vendido ya la anterior (venta doble).
 *  - Venta distinta con la terminal ya cobrada (el servidor dijo que no): intento nuevo y `devolver` con lo cobrado, para
 *    que la pantalla lo deje en «Devoluciones pendientes». Nunca se descarta un cobro en silencio.
 *  - Si no, intento nuevo.
 */
export function arrancarCobro(
  actual: IntentoDeVenta | null,
  firma: string,
  nuevaClave: () => string
): Arranque {
  if (actual && actual.firma === firma)
    return { kind: 'COBRAR', intento: actual, devolver: 0, claveAnterior: null };
  if (actual?.sinRespuesta) return { kind: 'BLOQUEADA', actual };
  const devolver = actual?.terminalCobrada ? round2(actual.montoTerminal) : 0;
  return {
    kind: 'COBRAR',
    intento: intentoNuevo(firma, nuevaClave),
    devolver,
    claveAnterior: devolver > 0 && actual ? actual.clientSaleId : null,
  };
}

/** Compatibilidad: el intento para este toque sin bloqueo (las pruebas viejas). */
export function intentoParaCobrar(
  actual: IntentoDeVenta | null,
  firma: string,
  nuevaClave: () => string
): IntentoDeVenta {
  if (actual && actual.firma === firma) return actual;
  return intentoNuevo(firma, nuevaClave);
}

/** ¿Hay algo que no se puede tirar sin avisar? (envío sin respuesta o terminal cobrada). */
export function intentoComprometido(intento: IntentoDeVenta | null): boolean {
  return Boolean(intento && (intento.sinRespuesta || intento.terminalCobrada));
}

/** La terminal respondió: se marca justo antes de mandar la venta, para que un reintento solo la registre. */
export function conTerminalCobrada(intento: IntentoDeVenta, monto?: number): IntentoDeVenta {
  if (intento.terminalCobrada) return intento;
  return {
    ...intento,
    terminalCobrada: true,
    montoTerminal: round2(Number(monto ?? intento.montoTerminal) || 0),
  };
}

/** Una respuesta de una orden ya devuelta: el dinero regresó, la terminal ya no cuenta como cobrada. */
export function sinTerminalCobrada(intento: IntentoDeVenta): IntentoDeVenta {
  return { ...intento, terminalCobrada: false, montoTerminal: 0 };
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
      // El servidor contestó que no creó nada con esta clave: ya no está «sin respuesta».
      return actual.sinRespuesta ? { ...actual, sinRespuesta: false } : actual;
    case 'EN_PROCESO':
    case 'INCIERTO':
      return actual.sinRespuesta ? actual : { ...actual, sinRespuesta: true };
    case 'FALLIDA':
    case 'RECHAZO_DEFINITIVO': {
      if (!actual.terminalCobrada) return null;
      const clientSaleId = nuevaClave();
      return {
        ...actual,
        clientSaleId,
        sinRespuesta: false,
        confirmado: actual.confirmado ? { ...actual.confirmado, clientSaleId } : null,
        enviado: actual.enviado ? { ...actual.enviado, clientSaleId } : null,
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

/** Un 200 de una orden ya devuelta (el dinero regresó al cliente). */
export function respuestaDevuelta(r: RespuestaDeCobro): boolean {
  const status = typeof r.status === 'string' ? r.status.trim().toUpperCase() : '';
  // Solo la devolución total suelta la terminal: una parcial deja boletos vigentes.
  return status === 'REFUNDED';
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

/** Lo que la caja tendría que devolver si el cobro sin cerrar no quedó como venta: la terminal y el efectivo enviado. */
export function montosPorDevolver(intento: IntentoDeVenta | null): { cash: number; card: number } {
  if (!intento) return { cash: 0, card: 0 };
  const card = intento.terminalCobrada ? round2(intento.montoTerminal) : 0;
  const cobro = intento.confirmado ?? intento.enviado;
  let cash = 0;
  if (intento.sinRespuesta && cobro) {
    const { tender, expectedTotal, cardAmount } = cobro.sale;
    if (tender === 'CASH') cash = round2(expectedTotal);
    else if (tender === 'MIXED') cash = round2(Math.max(0, expectedTotal - (cardAmount ?? 0)));
  }
  return { cash, card };
}

/** Lo que contesta el servidor a la revisión con supervisor (`POST /taquilla/sale-review`). */
export interface RespuestaRevision {
  decision: 'SOLD' | 'PENDING' | 'RELEASE';
  publicId: string | null;
}

export type DesenlaceRevision =
  /** La venta sí quedó: no se cobra otra vez y el intento se cierra. */
  | { kind: 'VENDIDA'; publicId: string | null }
  /** El servidor aún la tiene en proceso: la caja sigue bloqueada. */
  | { kind: 'EN_PROCESO'; publicId: string | null }
  /** No hay venta vigente: se libera, y lo cobrado va a devoluciones pendientes (si hay algo). */
  | { kind: 'LIBERADA'; devolver: { cash: number; card: number } };

/**
 * Revisión con supervisor (24-12-2026): qué hace la caja con lo que encontró el servidor con la clave del intento.
 * Solo libera si no hay venta vigente, y entonces lo cobrado queda como devolución pendiente.
 */
export function desenlaceDeRevision(
  intento: IntentoDeVenta | null,
  r: RespuestaRevision
): DesenlaceRevision {
  if (r.decision === 'SOLD') return { kind: 'VENDIDA', publicId: r.publicId };
  if (r.decision === 'PENDING') return { kind: 'EN_PROCESO', publicId: r.publicId };
  return { kind: 'LIBERADA', devolver: montosPorDevolver(intento) };
}
