import type { Job, JobOutcome, Logger, TaggedQuery } from '../ports';

/**
 * Órdenes PENDING abandonadas.
 *
 * Una orden OXXO/SPEI nace PENDING con `expiresAt` (12 o 24 h). El barrido de
 * holds devuelve los lugares a la venta cuando ese plazo vence, pero la ORDEN se
 * quedaba PENDING para siempre: la conciliación con Banorte la seguía sondeando y
 * 50 referencias abandonadas bastaban para ocupar todo su lote.
 *
 * Aquí se cierran. Con una GRACIA de 24 h después de `expiresAt` a propósito: un
 * pago que llega tarde (OXXO paga hasta el final del día) tiene que encontrar la
 * orden en PENDING para que `completeOrder` lo trate como lo que es —dinero que
 * entró fuera de plazo, a devolver— y no como un abono a una orden ya cancelada.
 * Pasada la gracia, `CANCELLED` es terminal y cualquier abono posterior también
 * cae en la rama «dinero a devolver».
 *
 * Reglas:
 *  - transición CONDICIONADA (`updateMany where status = PENDING`): dos réplicas
 *    del worker, o un pago que cae en ese instante, nunca cancelan dos veces ni
 *    pisan una orden recién cobrada;
 *  - IDEMPOTENTE: una orden ya cancelada no vuelve a salir de la consulta;
 *  - una transacción por orden: la que falle no frena a las demás;
 *  - el motivo `expired` queda en la auditoría y en el `metadata` del intent
 *    (la orden no tiene columna de motivo y el esquema no se toca).
 *
 * ESTADOS como literales, igual que `expire-holds.ts`: no se importa el enum de
 * Prisma para poder probar sin el cliente generado.
 */

const PENDING = 'PENDING';
const CANCELLED = 'CANCELLED';
const ACTIVE = 'ACTIVE';
const RELEASED = 'RELEASED';
const HELD = 'HELD';
const AVAILABLE = 'AVAILABLE';

/** Cuánto se espera después de `expiresAt` antes de cancelar. */
export const PENDING_ORDER_GRACE_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_PENDING_BATCH = 100;
export const DEFAULT_PENDING_MAX_ROUNDS = 10;
export const EXPIRE_PENDING_INTERVAL_SECONDS = 5 * 60;

export type StaleOrder = {
  id: string;
  publicId: string;
  organizationId: string;
  expiresAt: Date;
};

export type ActiveHold = {
  id: string;
  eventId: string;
  seatId: string | null;
  offerId: string | null;
  quantity: number;
};

type Count = Promise<{ count: number }>;

/** Cliente dentro de la transacción de UNA orden. */
export type ExpireOrderTx = {
  $executeRaw: TaggedQuery;
  order: {
    updateMany(args: { where: { id: string; status: string }; data: { status: string } }): Count;
  };
  paymentIntent: {
    findMany(args: {
      where: { orderId: string; status: string };
      select: { id: true; metadata: true };
    }): Promise<Array<{ id: string; metadata: unknown }>>;
    updateMany(args: {
      where: { id: string; status: string };
      data: { status: string; metadata: Record<string, unknown> };
    }): Count;
  };
  seatHold: {
    findMany(args: {
      where: { id: { in: string[] }; status: string };
      select: { id: true; eventId: true; seatId: true; offerId: true; quantity: true };
    }): Promise<ActiveHold[]>;
    updateMany(args: {
      where: { id: string; status: string };
      data: { status: string; releasedAt: Date };
    }): Count;
  };
  ticket: {
    updateMany(args: {
      where: { eventId: string; seatId: string; status: string };
      data: { status: string };
    }): Count;
  };
  auditEvent: {
    create(args: {
      data: {
        organizationId: string;
        action: string;
        entityType: string;
        entityId: string;
        metadata: Record<string, unknown>;
      };
    }): Promise<unknown>;
  };
};

export type ExpirePendingDb = {
  order: {
    findMany(args: {
      where: { status: string; expiresAt: { lt: Date } };
      orderBy: { expiresAt: 'asc' };
      take: number;
      select: { id: true; publicId: true; organizationId: true; expiresAt: true };
    }): Promise<StaleOrder[]>;
  };
  $transaction<T>(
    fn: (tx: ExpireOrderTx) => Promise<T>,
    options?: { timeout?: number; maxWait?: number }
  ): Promise<T>;
};

export type ExpirePendingDeps = {
  db: ExpirePendingDb;
  logger: Logger;
  batchSize?: number;
  maxRounds?: number;
  graceMs?: number;
  now?: () => Date;
};

export type ExpireOrderResult = { cancelled: boolean; releasedHolds: number };

/** Ids de hold que el intent guardó al abrir la orden (`metadata.holdIds`). */
function holdIdsOf(metadata: unknown): string[] {
  if (!metadata || typeof metadata !== 'object') return [];
  const ids = (metadata as { holdIds?: unknown }).holdIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/**
 * Cancela UNA orden dentro de su transacción. `cancelled: false` significa que
 * alguien más ya la movió (otra réplica, o se pagó): no se toca nada más.
 */
export async function cancelExpiredOrder(
  tx: ExpireOrderTx,
  order: StaleOrder,
  now: Date
): Promise<ExpireOrderResult> {
  const claimed = await tx.order.updateMany({
    where: { id: order.id, status: PENDING },
    data: { status: CANCELLED },
  });
  if (claimed.count !== 1) return { cancelled: false, releasedHolds: 0 };

  const intents = await tx.paymentIntent.findMany({
    where: { orderId: order.id, status: PENDING },
    select: { id: true, metadata: true },
  });

  const holdIds = new Set<string>();
  for (const intent of intents) {
    for (const id of holdIdsOf(intent.metadata)) holdIds.add(id);
    const previous =
      intent.metadata && typeof intent.metadata === 'object'
        ? (intent.metadata as Record<string, unknown>)
        : {};
    await tx.paymentIntent.updateMany({
      where: { id: intent.id, status: PENDING },
      data: {
        status: CANCELLED,
        metadata: { ...previous, cancelledReason: 'expired', cancelledAt: now.toISOString() },
      },
    });
  }

  // Red de seguridad: en operación normal estos holds ya vencieron hace más de
  // 24 h y `release-expired-holds` los soltó. Solo se tocan los que SIGUEN
  // activos (transición condicionada), así nunca se libera de más.
  let releasedHolds = 0;
  if (holdIds.size) {
    const holds = await tx.seatHold.findMany({
      where: { id: { in: [...holdIds] }, status: ACTIVE },
      select: { id: true, eventId: true, seatId: true, offerId: true, quantity: true },
    });
    for (const hold of holds) {
      const released = await tx.seatHold.updateMany({
        where: { id: hold.id, status: ACTIVE },
        data: { status: RELEASED, releasedAt: now },
      });
      if (released.count !== 1) continue;
      releasedHolds++;

      if (hold.seatId) {
        await tx.ticket.updateMany({
          where: { eventId: hold.eventId, seatId: hold.seatId, status: HELD },
          data: { status: AVAILABLE },
        });
      } else if (hold.offerId) {
        // Admisión general: el hold no sabe qué boletos reclamó, solo cuántos.
        // Mismo criterio que el barrido de holds: se sueltan los retenidos hace más, y solo los que no tienen asiento (en
        // una zona mixta el HELD con asiento es de otro comprador).
        await tx.$executeRaw`
          WITH elegidos AS MATERIALIZED (
            SELECT id FROM "Ticket"
             WHERE "eventId" = ${hold.eventId}
               AND "offerId" = ${hold.offerId}
               AND "seatId" IS NULL
               AND status = 'HELD'::"TicketStatus"
             ORDER BY "updatedAt" ASC
               FOR UPDATE SKIP LOCKED
             LIMIT ${hold.quantity || 1}::int
          )
          UPDATE "Ticket" AS t
             SET status = 'AVAILABLE'::"TicketStatus", "updatedAt" = (now() AT TIME ZONE 'UTC')
            FROM elegidos
           WHERE t.id = elegidos.id`;
      }
    }
  }

  await tx.auditEvent.create({
    data: {
      organizationId: order.organizationId,
      action: 'ORDER_EXPIRED',
      entityType: 'Order',
      entityId: order.id,
      metadata: {
        reason: 'expired',
        publicId: order.publicId,
        expiredAt: order.expiresAt.toISOString(),
        cancelledAt: now.toISOString(),
        intentsCancelled: intents.length,
        holdsReleased: releasedHolds,
      },
    },
  });

  return { cancelled: true, releasedHolds };
}

export type ExpirePendingResult = { cancelled: number; releasedHolds: number; failed: number };

/** Bucle de lotes de un tick. Devuelve lo que hizo, para afirmar sobre el resultado. */
export async function expirePendingOrders(deps: ExpirePendingDeps): Promise<ExpirePendingResult> {
  const now = deps.now ?? (() => new Date());
  const batchSize = deps.batchSize ?? DEFAULT_PENDING_BATCH;
  const maxRounds = deps.maxRounds ?? DEFAULT_PENDING_MAX_ROUNDS;
  const graceMs = deps.graceMs ?? PENDING_ORDER_GRACE_MS;

  const result: ExpirePendingResult = { cancelled: 0, releasedHolds: 0, failed: 0 };

  /** Órdenes ya intentadas en este tick: una que falló no se reintenta en cada ronda. */
  const attempted = new Set<string>();

  for (let round = 0; round < maxRounds; round++) {
    const cutoff = new Date(now().getTime() - graceMs);
    const fetched = await deps.db.order.findMany({
      where: { status: PENDING, expiresAt: { lt: cutoff } },
      orderBy: { expiresAt: 'asc' },
      take: batchSize,
      select: { id: true, publicId: true, organizationId: true, expiresAt: true },
    });
    const stale = fetched.filter((order) => !attempted.has(order.id));
    if (!stale.length) break;

    let progressed = 0;
    for (const order of stale) {
      attempted.add(order.id);
      try {
        const done = await deps.db.$transaction((tx) => cancelExpiredOrder(tx, order, now()), {
          timeout: 30_000,
          maxWait: 10_000,
        });
        if (done.cancelled) {
          result.cancelled++;
          result.releasedHolds += done.releasedHolds;
          progressed++;
        }
      } catch (error) {
        result.failed++;
        deps.logger.error(
          `Pending order expiry failed for ${order.publicId}: ${(error as Error).message}`
        );
      }
    }

    // Lote incompleto = ya no queda backlog. Lote sin una sola orden movida =
    // todas fallaron o las ganó otra réplica: repetir la misma consulta no sirve.
    if (fetched.length < batchSize || progressed === 0) break;
  }

  if (result.cancelled) {
    deps.logger.info(
      `Cancelled ${result.cancelled} expired pending orders (${result.releasedHolds} holds released)`
    );
  }
  return result;
}

export function createExpirePendingOrdersJob(deps: ExpirePendingDeps): Job {
  return {
    name: 'expirePendingOrders',
    spec: {
      key: 'expire-pending-orders',
      description:
        'Cancela las órdenes sin pago cuando pasan 24 horas de su vencimiento y cierra su cobro pendiente.',
      intervalSeconds: EXPIRE_PENDING_INTERVAL_SECONDS,
    },
    async run(): Promise<JobOutcome> {
      const result = await expirePendingOrders(deps);
      if (result.failed) {
        return {
          processed: result.cancelled,
          status: 'ERROR',
          message: `${result.failed} órdenes no se pudieron cancelar; se reintentan en la siguiente pasada`,
        };
      }
      return {
        processed: result.cancelled,
        ...(result.cancelled
          ? {
              message: `${result.cancelled} ${result.cancelled === 1 ? 'orden cancelada' : 'órdenes canceladas'} por falta de pago`,
              detail: { cancelled: result.cancelled, releasedHolds: result.releasedHolds },
            }
          : {}),
      };
    },
  };
}
