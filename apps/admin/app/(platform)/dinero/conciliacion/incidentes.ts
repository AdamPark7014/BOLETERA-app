import type { RowGroup } from './data.ts';

/** Una clave técnica («payment.x_y», «order_z») no es un texto para quien revisa. */
export function pareceClaveTecnica(texto: string): boolean {
  const limpio = texto.trim();
  return limpio.length > 0 && !/\s/.test(limpio) && /^[a-z0-9_]+([.:/-][a-z0-9_]+)*$/i.test(limpio);
}

function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

/** Por qué la venta no se completó (`reasonCode` del servidor), en una frase. */
const MOTIVO_SIN_BOLETOS: Record<string, string> = {
  holds_lost: 'las reservas ya habían vencido',
  seat_unavailable: 'el lugar ya no estaba disponible',
  no_inventory: 'ya no había boletos',
  order_not_pending: 'la orden ya no estaba pendiente de pago',
  technical: 'hubo una falla técnica al emitirlos',
};

export type TextoIncidente = {
  title: string;
  detail: string;
  nextStep: string;
  group: Omit<RowGroup, 'key'>;
  /** Hay dinero del comprador de por medio y no puede esperar. */
  urgent: boolean;
  /** Cifras propias de este incidente; `null` si usa las que trae el metadato común. */
  cifras: { expected: number | null; settled: number | null; difference: number | null } | null;
};

/**
 * Textos de los incidentes de cobro que no son un descuadre de monto, un pago tardío ni falta de inventario.
 * Una acción que la pantalla no conoce se explica con un texto general: la clave técnica nunca llega a quien revisa.
 */
export function textoDeIncidente(
  action: string,
  meta: Record<string, unknown>,
  mensaje: string | null
): TextoIncidente {
  if (action === 'payment.duplicate_settlement') {
    // Dos cobros por la misma venta: los boletos ya salieron con uno, el otro se devuelve.
    const repetido = numero(meta.amount);
    return {
      title: 'Se cobró dos veces: devuelve uno',
      detail:
        'La orden ya estaba atendida y llegó otro cobro por la misma venta. Hay que devolver ese cobro de más.',
      nextStep:
        'Abre la orden y devuelve el cobro repetido; luego márcalo como hecho en «Reembolsos por completar».',
      group: {
        one: 'orden cobrada dos veces',
        many: 'órdenes cobradas dos veces',
        total: 'difference',
        totalNote: 'de más',
      },
      urgent: true,
      cifras: { expected: null, settled: repetido, difference: repetido },
    };
  }
  if (action === 'order.settlement_failed') {
    // El dinero entró y la venta no se completó: el comprador pagó y no tiene sus boletos.
    const total = numero(meta.totalAmount);
    const pasajero = meta.refundRequired === false;
    const motivo =
      typeof meta.reasonCode === 'string' ? MOTIVO_SIN_BOLETOS[meta.reasonCode] : undefined;
    return {
      title: 'Se cobró, pero faltan los boletos',
      detail: pasajero
        ? 'Falló un momento la base de datos al emitir los boletos. La pasarela vuelve a avisar y la conciliación lo recoge.'
        : `El cobro entró, pero la venta no se completó: ${motivo ?? 'no se pudieron emitir los boletos'}. El comprador no tiene sus boletos.`,
      nextStep: pasajero
        ? 'Espera unos minutos: se completa solo. Si sigue aquí, abre la orden.'
        : 'Abre la orden ahora: el comprador ya pagó. Devuelve el cobro; luego márcalo como hecho en «Reembolsos por completar».',
      group: {
        one: 'orden cobrada sin boletos',
        many: 'órdenes cobradas sin boletos',
        total: 'expected',
      },
      urgent: !pasajero,
      cifras: { expected: total, settled: null, difference: null },
    };
  }
  if (action === 'order.capture_uncertain') {
    // El cobro lanzó un error y no se sabe si se hizo: la orden sigue pendiente y nadie devuelve a ciegas.
    return {
      title: 'No sabemos si se cobró',
      detail:
        'El cobro dio un error y no hay forma de saber si el dinero salió. La orden sigue pendiente: no se canceló ni se marcó para devolver.',
      nextStep:
        'Revísalo en CentumPay antes de devolver o volver a cobrar. La decisión es tuya después de ver la pasarela.',
      group: {
        one: 'orden con cobro incierto',
        many: 'órdenes con cobro incierto',
        total: 'expected',
      },
      urgent: true,
      cifras: { expected: numero(meta.totalAmount), settled: null, difference: null },
    };
  }
  return {
    title: 'Cobro por revisar',
    detail:
      mensaje && !pareceClaveTecnica(mensaje)
        ? mensaje
        : 'Se registró un aviso del cobro que el sistema todavía no sabe explicar.',
    nextStep: 'Abre la orden y revisa qué pasó.',
    group: { one: 'aviso de cobro por revisar', many: 'avisos de cobro por revisar', total: null },
    urgent: false,
    cifras: null,
  };
}
