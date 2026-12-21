/**
 * Los dos 409 de «crear orden» que se deciden por `code` (nunca por el texto):
 *
 *  · `HOLDS_IN_ANOTHER_ORDER`: los lugares ya están en otra compra en curso. Solo si el API comprobó que quien pide es
 *    el mismo comprador agrega `resume` (su orden, con un accessToken nuevo); sin prueba no trae nada de la orden
 *    ajena y se dice «Alguien más está comprando estos lugares».
 *  · `ORDER_TOTAL_CHANGED`: el total real es mayor que el que el comprador aprobó (`expectedTotal`). No se creó ni se
 *    canceló nada: se le enseña antes y ahora y se le pide confirmar. Nunca se cobra solo.
 */

export const HOLDS_IN_ANOTHER_ORDER = 'HOLDS_IN_ANOTHER_ORDER';
export const ORDER_TOTAL_CHANGED = 'ORDER_TOTAL_CHANGED';
/** La credencial de la orden la usa otro intento a la vez: se repite sola (`reintento-orden.ts`); si sigue, se avisa. */
export const ORDER_ACCESS_BUSY = 'ORDER_ACCESS_BUSY';

export type RetomarOrden = {
  publicId: string;
  status?: string;
  accessToken?: string;
  deviceToken?: string;
  expiresAt?: string;
  paymentAction?: {
    gateway?: string;
    redirectUrl?: string;
    reference?: string;
    metadata?: { clabe?: string; concept?: string };
  };
};

export type ConflictoOrden =
  | { codigo: typeof HOLDS_IN_ANOTHER_ORDER; retomar: RetomarOrden | null }
  | { codigo: typeof ORDER_TOTAL_CHANGED; esperado: number; total: number; moneda?: string }
  | { codigo: typeof ORDER_ACCESS_BUSY };

function objeto(valor: unknown): Record<string, unknown> | null {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.trim() ? valor : undefined;
}

function monto(valor: unknown): number | null {
  if (typeof valor === 'string' && !valor.trim()) return null;
  const n = typeof valor === 'number' || typeof valor === 'string' ? Number(valor) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Lee el cuerpo ya convertido de un 409. `null` = no es uno de estos dos casos (se sigue con el error genérico). */
export function interpretarConflictoOrden(cuerpo: unknown): ConflictoOrden | null {
  const body = objeto(cuerpo);
  if (!body) return null;

  if (body.code === HOLDS_IN_ANOTHER_ORDER) {
    const resume = objeto(body.resume);
    const publicId = texto(resume?.publicId);
    if (!resume || !publicId) return { codigo: HOLDS_IN_ANOTHER_ORDER, retomar: null };
    const accion = objeto(resume.paymentAction);
    const meta = objeto(accion?.metadata);
    return {
      codigo: HOLDS_IN_ANOTHER_ORDER,
      retomar: {
        publicId,
        status: texto(resume.status),
        accessToken: texto(resume.accessToken),
        deviceToken: texto(resume.deviceToken),
        expiresAt: texto(resume.expiresAt),
        ...(accion
          ? {
              paymentAction: {
                gateway: texto(accion.gateway),
                redirectUrl: texto(accion.redirectUrl),
                reference: texto(accion.reference),
                ...(meta
                  ? { metadata: { clabe: texto(meta.clabe), concept: texto(meta.concept) } }
                  : {}),
              },
            }
          : {}),
      },
    };
  }

  if (body.code === ORDER_TOTAL_CHANGED) {
    const esperado = monto(body.expectedTotal);
    const total = monto(body.total);
    // Sin los dos importes no se puede enseñar «antes y ahora»: se queda el error genérico, que tampoco cobra.
    if (esperado == null || total == null) return null;
    return { codigo: ORDER_TOTAL_CHANGED, esperado, total, moneda: texto(body.currency) };
  }

  if (body.code === ORDER_ACCESS_BUSY) return { codigo: ORDER_ACCESS_BUSY };

  return null;
}

/**
 * A dónde lleva «Continuar mi compra». Sigue el mismo criterio de cuando la orden se crea: pago incrustado de
 * CentumPay o referencia SPEI/OXXO → página de pago de la orden; pasarela externa → su dirección (solo http/https);
 * sin acción → la página de la orden.
 */
export function destinoDeCompra(
  orden: RetomarOrden,
  metodo: string,
  esIncrustable: (url: string | undefined) => boolean,
  ruta: (
    publicId: string,
    token: string | undefined,
    sufijo?: string,
    extra?: Record<string, string | undefined>
  ) => string
): { href: string; externo: boolean } {
  const accion = orden.paymentAction;
  if (accion?.gateway === 'CENTUMPAY' && esIncrustable(accion.redirectUrl)) {
    return {
      href: ruta(orden.publicId, orden.accessToken, '/pago', { method: metodo }),
      externo: false,
    };
  }
  if (accion?.redirectUrl && /^https?:\/\//i.test(accion.redirectUrl)) {
    return { href: accion.redirectUrl, externo: true };
  }
  if (accion) {
    return {
      href: ruta(orden.publicId, orden.accessToken, '/pago', {
        method: metodo,
        ref: accion.reference ?? '',
        clabe: accion.metadata?.clabe ?? '',
        concept: accion.metadata?.concept ?? '',
      }),
      externo: false,
    };
  }
  return { href: ruta(orden.publicId, orden.accessToken), externo: false };
}
