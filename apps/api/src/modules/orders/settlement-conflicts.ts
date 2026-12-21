import { ConflictException } from '@nestjs/common';

/**
 * Respuestas 409 de una venta que YA no se puede dar por buena (21-12-2026). Las usan la creación de la orden (orders.service),
 * la repetición de la misma llave y la sincronización sin señal de la taquilla, para que digan lo mismo en los tres sitios.
 */
export const SETTLEMENT_REFUND_REQUIRED = 'SETTLEMENT_REFUND_REQUIRED';
export const ORDER_FAILED = 'ORDER_FAILED';

/**
 * 409 «por devolver»: el cobro entró y los boletos no se pudieron emitir. El texto es lo que debe ver quien cobró (en
 * efectivo, que devuelva el dinero); `code` y `refundAmount` son para que la pantalla lo destaque.
 */
export function refundRequiredConflict(p: {
  publicId: string;
  totalAmount: number;
  currency: string;
  paymentMethod: string;
  reason: string;
}) {
  const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: p.currency }).format(
    p.totalAmount
  );
  const cash = p.paymentMethod.toUpperCase() === 'CASH';
  return new ConflictException({
    statusCode: 409,
    code: SETTLEMENT_REFUND_REQUIRED,
    message: cash
      ? `No se pudieron emitir los boletos. Devuelve ${money} en efectivo al cliente: la venta ${p.publicId} quedó marcada «por devolver».`
      : `No se pudieron emitir los boletos. El cobro de ${money} quedó marcado «por devolver» (${p.publicId}).`,
    publicId: p.publicId,
    refundAmount: p.totalAmount,
    currency: p.currency,
    paymentMethod: p.paymentMethod,
    reason: p.reason,
  });
}

/** 409: esa venta no se completó. Repetir la llave no la «vende»: hay que empezar de nuevo (llave nueva). */
export function orderFailedConflict(publicId: string) {
  return new ConflictException({
    statusCode: 409,
    code: ORDER_FAILED,
    message: `La venta ${publicId} no se completó. Vuelve a intentarlo desde el inicio.`,
    publicId,
  });
}
