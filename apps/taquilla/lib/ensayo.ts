import { ApiError, apiJson } from './auth';
import type { PaymentPart } from './cash';
import { NoShiftError, requirePosSession } from './pos';
import { esRutaQueFalta } from './sin-ruta';

export { formaQueQueda, formaReal, pagoDelEnsayo, totalVigente } from './forma-de-cobro';

/** Lo que cobraría la orden según el servidor (`POST /taquilla/checkout/ensayo`): no crea nada. */
export interface Ensayo {
  total: number;
  subtotal: number;
  fees: number;
  taxes: number;
  discount: number;
  currency: string;
  partsSum: number | null;
  partsMatch: boolean;
  cashDue: number;
  /** Solo con precios por forma de pago: el total de cada una, como lo da `/pricing/calculate-cart`. */
  methodTotals?: Partial<Record<'CASH' | 'CARD', string>>;
}

export interface PedidoDeEnsayo {
  eventId: string;
  offerId: string;
  holdIds: string[];
  /** Las butacas que la pantalla dice vender: el servidor las compara con las apartadas, no solo cuántas son. */
  seatIds?: string[];
  quantity?: number;
  paymentMethod: 'CASH' | 'CARD';
  /** Venta mixta: se marca así, también antes de repartirla (con precio por forma de pago, paga el de tarjeta). */
  mixed?: true;
  paymentParts?: PaymentPart[];
  discountCode?: string;
  buyerTypes?: { buyerTypeId: string; quantity: number }[];
  buyerEmail?: string;
}

/** La ruta existe pero no contestó (429, 5xx o la red falló estando en línea): no se sabe el total. */
export class EnsayoSinRespuesta extends Error {
  constructor() {
    super('No se pudo confirmar el total. No se cobró: vuelve a intentarlo.');
    this.name = 'EnsayoSinRespuesta';
  }
}

/**
 * `null` = no hay a quién preguntar (API sin la ruta, sin red o sin turno): se sigue como antes.
 * Un 400/403/409, o un 404 con `code`, se lanza: el servidor no va a vender esto así. Sin respuesta:
 * `EnsayoSinRespuesta`.
 */
export async function ensayarCobro(
  pedido: PedidoDeEnsayo,
  opciones: { reauth?: boolean; signal?: AbortSignal } = {}
): Promise<Ensayo | null> {
  try {
    const { terminalId, sessionId } = requirePosSession();
    const { buyerTypes, ...resto } = pedido;
    return await apiJson<Ensayo>(
      '/taquilla/checkout/ensayo',
      {
        method: 'POST',
        signal: opciones.signal,
        body: JSON.stringify({
          terminalId,
          sessionId,
          checkoutData: { ...resto, ...(buyerTypes?.length ? { buyerTypes } : {}) },
        }),
      },
      opciones
    );
  } catch (e) {
    if (e instanceof ApiError) {
      if (esRutaQueFalta(e)) return null;
      if (e.status < 500 && e.status !== 429) throw e;
    } else if (e instanceof NoShiftError || !navigator.onLine) {
      return null;
    }
    throw new EnsayoSinRespuesta();
  }
}
