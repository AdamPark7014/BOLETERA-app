import { OrderStatus, RefundStatus } from '@prisma/client';

/**
 * «Cancelada · dinero devuelto» (25-12-2026). Una orden cobrada sin boletos y devuelta entera queda CANCELLED para no
 * contar como venta; en pantalla hay que decir que el dinero ya volvió, cuánto, cuándo y quién lo cerró. Las pantallas
 * leen `devolucion`: si viene, pintan ese texto; si es null, la etiqueta de siempre.
 */
export type Devolucion = { monto: number; moneda: string; fecha: string; por?: string | null };

type Reembolso = {
  amount: unknown;
  status: string;
  processedAt?: Date | null;
  requestedAt?: Date | null;
  processedBy?: string | null;
  requestedBy?: string | null;
};

/** `conQuien` solo para pantallas del personal: al comprador nunca se le enseña quién del equipo la devolvió. */
export function devolucionDe(
  orden: {
    status: string;
    currency: string;
    /** Se devuelve lo que se cobró: la moneda es la del pago, que puede no ser la de la orden. */
    payment?: { currency: string } | null;
    refunds?: Reembolso[];
  },
  { conQuien }: { conQuien: boolean }
): Devolucion | null {
  if (orden.status !== OrderStatus.CANCELLED) return null;
  const cuando = (r: Reembolso) => (r.processedAt ?? r.requestedAt ?? new Date(0)).getTime();
  const hechas = (orden.refunds ?? [])
    .filter((r) => r.status === RefundStatus.COMPLETED)
    .sort((a, b) => cuando(a) - cuando(b));
  const ultima = hechas[hechas.length - 1];
  if (!ultima) return null;
  const quienes = [...new Set(hechas.map((r) => r.processedBy ?? r.requestedBy).filter(Boolean))];
  return {
    monto: Math.round(hechas.reduce((suma, r) => suma + Number(r.amount), 0) * 100) / 100,
    moneda: orden.payment?.currency ?? orden.currency,
    fecha: new Date(cuando(ultima)).toISOString(),
    ...(conQuien ? { por: quienes.join(', ') || null } : {}),
  };
}
