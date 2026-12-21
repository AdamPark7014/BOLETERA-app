import { HoldStatus, OrderStatus } from '@prisma/client';

/**
 * Rellena `SeatHold.orderId` de las órdenes que ya estaban abiertas cuando se desplegó el reclamo por orden
 * (21-12-2026). Sin esto, esas órdenes PENDING (SPEI/OXXO con el lugar apartado 12-24 h, o creadas por el código viejo
 * durante un despliegue gradual) tienen sus lugares ACTIVE y SIN reclamar, y una segunda orden los toma y cobra.
 *
 * Es un script explícito, no una migración: corre con `--dry-run` por omisión y solo cambia con `--apply`. Se vuelve a
 * correr después de que el último contenedor viejo deje de recibir tráfico. Es idempotente (solo toca `orderId` nulo).
 *
 * Qué lugares: los `metadata.holdIds` del intent de la orden (ahí los guarda `createOrder`), siempre que sigan ACTIVE,
 * sean del mismo evento y nadie los haya reclamado. Un lugar que dos órdenes PENDING distintas listan (el mismo bug que
 * esto cierra) NO se asigna: se reporta como conflicto para que una persona decida cuál orden se queda con él.
 */
export type BackfillPrisma = {
  order: {
    findMany: (args: unknown) => Promise<
      Array<{
        id: string;
        publicId: string;
        eventId: string;
        createdAt: Date;
      }>
    >;
  };
  paymentIntent: {
    findMany: (args: unknown) => Promise<Array<{ orderId: string | null; metadata: unknown }>>;
  };
  seatHold: {
    findMany: (
      args: unknown
    ) => Promise<Array<{ id: string; eventId: string; orderId: string | null; status: string }>>;
    updateMany: (args: unknown) => Promise<{ count: number }>;
  };
};

export type BackfillOptions = { apply: boolean };

export type BackfillReport = {
  dryRun: boolean;
  openOrders: number;
  /** Lugares que se asignan (o se asignarían) a su orden. */
  assigned: number;
  /** Lugares ya reclamados (por esa u otra orden): no se tocan. */
  alreadyClaimed: number;
  /** Lugares que el intent nombra pero ya no están ACTIVE o son de otro evento: no se tocan. */
  notActive: number;
  /** Lugares que listan dos o más órdenes PENDING: no se asignan, hay que decidir a mano. */
  conflicts: Array<{ holdId: string; orderPublicIds: string[] }>;
  rows: Array<{ orderPublicId: string; holdIds: string[] }>;
};

export function holdIdsOfMetadata(metadata: unknown): string[] {
  const ids = (metadata as { holdIds?: unknown } | null)?.holdIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

export async function runHoldClaimBackfill(
  prisma: BackfillPrisma,
  options: BackfillOptions
): Promise<BackfillReport> {
  const orders = await prisma.order.findMany({
    where: { status: OrderStatus.PENDING },
    select: { id: true, publicId: true, eventId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const intents = orders.length
    ? await prisma.paymentIntent.findMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
        select: { orderId: true, metadata: true },
      })
    : [];

  const holdsOfOrder = new Map<string, Set<string>>();
  for (const intent of intents) {
    if (!intent.orderId) continue;
    const set = holdsOfOrder.get(intent.orderId) ?? new Set<string>();
    for (const id of holdIdsOfMetadata(intent.metadata)) set.add(id);
    holdsOfOrder.set(intent.orderId, set);
  }

  const orderPublicIdsOfHold = new Map<string, string[]>();
  for (const order of orders) {
    for (const holdId of holdsOfOrder.get(order.id) ?? []) {
      const list = orderPublicIdsOfHold.get(holdId) ?? [];
      list.push(order.publicId);
      orderPublicIdsOfHold.set(holdId, list);
    }
  }

  const allHoldIds = [...orderPublicIdsOfHold.keys()];
  const holds = allHoldIds.length
    ? await prisma.seatHold.findMany({
        where: { id: { in: allHoldIds } },
        select: { id: true, eventId: true, orderId: true, status: true },
      })
    : [];
  const holdById = new Map(holds.map((h) => [h.id, h]));

  const report: BackfillReport = {
    dryRun: !options.apply,
    openOrders: orders.length,
    assigned: 0,
    alreadyClaimed: 0,
    notActive: 0,
    conflicts: [],
    rows: [],
  };
  const conflicted = new Set<string>();
  for (const [holdId, publicIds] of orderPublicIdsOfHold) {
    if (publicIds.length > 1) {
      conflicted.add(holdId);
      report.conflicts.push({ holdId, orderPublicIds: publicIds });
    }
  }

  for (const order of orders) {
    const toClaim: string[] = [];
    for (const holdId of holdsOfOrder.get(order.id) ?? []) {
      const hold = holdById.get(holdId);
      if (conflicted.has(holdId)) continue;
      if (!hold || hold.status !== HoldStatus.ACTIVE || hold.eventId !== order.eventId) {
        report.notActive += 1;
        continue;
      }
      if (hold.orderId) {
        report.alreadyClaimed += 1;
        continue;
      }
      toClaim.push(holdId);
    }
    if (!toClaim.length) continue;
    if (options.apply) {
      // Condicionado a `orderId` nulo y ACTIVE: si entre la lectura y aquí otro proceso reclamó el lugar, no se pisa.
      const done = await prisma.seatHold.updateMany({
        where: { id: { in: toClaim }, orderId: null, status: HoldStatus.ACTIVE },
        data: { orderId: order.id },
      });
      report.assigned += done.count;
    } else {
      report.assigned += toClaim.length;
    }
    report.rows.push({ orderPublicId: order.publicId, holdIds: toClaim });
  }
  return report;
}
