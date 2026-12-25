/**
 * ¿Se abre el cajón de dinero al imprimir este recibo?
 *
 * Solo cuando entró dinero en efectivo en esta venta: pago en efectivo o mixto con parte en efectivo. Con tarjeta,
 * cortesía o una reimpresión el cajón se queda cerrado (antes se abría en toda impresión, también con tarjeta).
 */
export type ReciboParaCajon = {
  paymentMethod: string;
  paymentParts?: { method: string; amount: number }[];
};

export function abreCajon(
  recibo: ReciboParaCajon,
  opciones: { reimpresion?: boolean } = {}
): boolean {
  if (opciones.reimpresion) return false;
  if (recibo.paymentParts?.length) {
    return recibo.paymentParts.some((p) => p.method === 'CASH' && p.amount > 0);
  }
  return recibo.paymentMethod === 'CASH';
}
