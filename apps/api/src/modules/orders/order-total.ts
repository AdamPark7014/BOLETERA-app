import { ConflictException } from '@nestjs/common';

/**
 * «El total cambió» (21-12-2026).
 *
 * El comprador aprueba un total en pantalla (`expectedTotal`) y la orden calcula el suyo en el servidor. Si el de la
 * orden es MAYOR, no se cobra más de lo que vio: 409 con el total nuevo para que lo confirme (y reenvíe con
 * `expectedTotal` igual al nuevo). Uno menor o igual no pide confirmación: nunca paga más de lo aprobado.
 *
 * Cuándo puede pagar más de lo que vio (por eso existe la guarda):
 *  1. la pantalla cotizó sin los meses (`installments`) y una regla con `minInstallments` a cargo del comprador los suma
 *     en la orden mientras el total real no supera la cotización del apartado;
 *  2. apartados sin cotización (viejos o parciales): no hay tope y el cálculo en vivo puede subir;
 *  3. cambio de fase de precio dinámico, o de una regla con horario, entre la pantalla y la orden;
 *  4. otro canal (AFFILIATE con `?ref=`) con reglas propias que la pantalla no cotizó.
 */
export const ORDER_TOTAL_CHANGED = 'ORDER_TOTAL_CHANGED';

/** Tolerancia de un centavo: los totales viajan redondeados a 2 decimales. */
const CENT = 0.009;

export function totalExceedsExpected(total: number, expectedTotal: number | undefined | null) {
  if (expectedTotal == null || !Number.isFinite(Number(expectedTotal))) return false;
  return total > Number(expectedTotal) + CENT;
}

const money = new Intl.NumberFormat('es-MX', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 409 con el código estable y los dos totales. */
export function orderTotalChanged(expectedTotal: number, total: number, currency: string) {
  return new ConflictException({
    statusCode: 409,
    code: ORDER_TOTAL_CHANGED,
    message: `El total cambió de $${money.format(expectedTotal)} a $${money.format(total)}. Confírmalo para continuar.`,
    expectedTotal,
    total,
    currency,
  });
}
