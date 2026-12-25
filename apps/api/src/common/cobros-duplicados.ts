import type { Prisma } from '@prisma/client';

export type CobroDuplicado = {
  orderId: string;
  publicId: string;
  moneda: string;
  /** Referencia del cobro de más en la pasarela. */
  externalId: string;
  /** Referencia del cobro que pagó la venta: antes de devolver hay que ver los dos en el banco. */
  cobroDeLaVenta: string | null;
  monto: number | null;
  fecha: Date;
  /** Aviso de Banorte sin número propio en una venta que ya pagó Banorte: puede ser el mismo cargo. */
  sinNumero: boolean;
  /** Quién apartó la devolución para hacerla en el banco. */
  autorizado: { por: string; fecha: Date } | null;
};

/** Devuelto, o era el mismo cobro con otra referencia: ya no hay nada que hacer. */
const CERRADO = ['payment.duplicate_refunded', 'payment.duplicate_dismissed'];
const AUTORIZADO = 'payment.duplicate_refund_authorized';

type Fila = { entityId: string | null; metadata: unknown };

const datos = (fila: Fila) => (fila.metadata ?? {}) as Record<string, unknown>;

/** `orden:referencia` del cobro de más que nombra una fila de la bitácora. */
export function claveDeCobro(fila: Fila): string | null {
  const m = datos(fila);
  const ref = m.duplicateExternalId ?? m.externalId;
  return fila.entityId && typeof ref === 'string' && ref ? `${fila.entityId}:${ref}` : null;
}

/**
 * Segundos cobros de una orden ya atendida (bitácora `payment.duplicate_settlement`) sin cerrar. La venta buena no
 * cambia: es dinero de más que se devuelve aparte.
 */
export async function cobrosDuplicadosPendientes(
  db: Pick<Prisma.TransactionClient, 'auditEvent' | 'order' | 'paymentIntent'>,
  donde: { organizationId?: string; orderId?: string; orderIds?: string[] }
): Promise<CobroDuplicado[]> {
  const rows = await db.auditEvent.findMany({
    where: {
      organizationId: donde.organizationId,
      entityType: 'Order',
      ...(donde.orderId ? { entityId: donde.orderId } : {}),
      ...(donde.orderIds ? { entityId: { in: donde.orderIds } } : {}),
      action: { in: ['payment.duplicate_settlement', AUTORIZADO, ...CERRADO] },
    },
    orderBy: { createdAt: 'asc' },
  });

  type Junto = Pick<CobroDuplicado, 'orderId' | 'externalId' | 'monto' | 'fecha' | 'autorizado'>;
  const cobros = new Map<string, Junto>();
  for (const row of rows) {
    const clave = claveDeCobro(row);
    if (row.action !== 'payment.duplicate_settlement' || !clave || !row.entityId) continue;
    const m = datos(row);
    const importe = Number(m.amount ?? m.settledAmount);
    const cobro = cobros.get(clave) ?? {
      orderId: row.entityId,
      externalId: clave.slice(row.entityId.length + 1),
      monto: null,
      fecha: row.createdAt,
      autorizado: null,
    };
    cobro.monto ??= importe > 0 ? importe : null;
    cobros.set(clave, cobro);
  }
  for (const row of rows) {
    const clave = claveDeCobro(row);
    if (!clave) continue;
    if (CERRADO.includes(row.action)) cobros.delete(clave);
    const cobro = cobros.get(clave);
    if (cobro && row.action === AUTORIZADO) {
      // La última manda: un administrador puede tomar la devolución que otra persona apartó.
      cobro.autorizado = { por: String(datos(row).processedBy), fecha: row.createdAt };
    }
  }
  if (cobros.size === 0) return [];

  const ordenes = await db.order.findMany({
    where: { id: { in: [...cobros.values()].map((c) => c.orderId) } },
    select: {
      id: true,
      publicId: true,
      currency: true,
      payment: { select: { externalId: true, gateway: true } },
    },
  });
  const porId = new Map(ordenes.map((o) => [o.id, o]));
  const pendientes: CobroDuplicado[] = [];
  for (const cobro of cobros.values()) {
    const orden = porId.get(cobro.orderId);
    if (!orden) continue;
    const cobroDeLaVenta = orden.payment?.externalId ?? null;
    // El mismo cobro que pagó la venta no es de más.
    if (cobro.externalId === cobroDeLaVenta) continue;
    const sinNumero =
      cobro.externalId === `banorte_${cobro.orderId}` && orden.payment?.gateway === 'BANORTE';
    pendientes.push({
      ...cobro,
      publicId: orden.publicId,
      moneda: orden.currency,
      cobroDeLaVenta,
      sinNumero,
    });
  }

  const sinMonto = pendientes.filter((c) => c.monto === null);
  if (sinMonto.length > 0) {
    const intents = await db.paymentIntent.findMany({
      where: { externalId: { in: sinMonto.map((c) => c.externalId) } },
      select: { externalId: true, orderId: true, amount: true },
    });
    for (const cobro of sinMonto) {
      const intent = intents.find(
        (i) => i.externalId === cobro.externalId && i.orderId === cobro.orderId
      );
      if (intent) cobro.monto = Number(intent.amount);
    }
  }
  return pendientes;
}
