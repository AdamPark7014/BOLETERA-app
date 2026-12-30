import type { Prisma } from '@prisma/client';

/**
 * Apartados vencidos de UN evento, devueltos a la venta al leer y al apartar (24-12-2026).
 *
 * Antes la disponibilidad dependía de que el worker (`apps/worker`, `releaseExpiredHolds`) estuviera vivo: si se caía,
 * se atrasaba o no corría (en local no corre), un apartado vencido dejaba su boleto HELD y la caja y la tienda lo
 * veían ocupado, y apartarlo fallaba. Ahora la API hace el mismo barrido acotado al evento antes de leer
 * disponibilidad y antes de apartar; el worker queda como limpieza de fondo, no como condición para vender.
 *
 * Es el mismo SQL que `sweepBatch` del worker, con dos diferencias:
 *  - acotado a un evento (índice `SeatHold(eventId, status, expiresAt)`), sin advisory lock global;
 *  - compara contra `now() AT TIME ZONE 'UTC'`: las columnas son `timestamp` sin zona y Prisma las escribe en UTC.
 *    `now()` pelado se convierte con la zona de la sesión: con una base en `America/Mexico_City` (la de la laptop)
 *    un apartado vencido seguía «vivo» seis horas más.
 *
 * CAS + SKIP LOCKED: dos lecturas a la vez se llevan apartados distintos y solo los que siguen ACTIVE; reprocesar
 * nunca libera de más. Un boleto ya vendido (SOLD) no se toca: solo se pasa a AVAILABLE lo que sigue HELD.
 */
type ReclaimDb = {
  $transaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { timeout?: number; maxWait?: number }
  ): Promise<T>;
};

type Expired = {
  id: string;
  seatId: string | null;
  offerId: string | null;
  quantity: number | null;
};

/** Tope por llamada: una lectura no debe quedarse atorada barriendo un atraso enorme; lo que falte lo hace la siguiente. */
const RECLAIM_BATCH = 500;

/**
 * ¿Hay al menos un apartado vencido que barrer? Una lectura por el índice `SeatHold(eventId, status, expiresAt)`, sin
 * transacción. Usa la misma condición que el barrido (sin `SKIP LOCKED`, así que nunca dice «no» habiendo uno): si dice
 * que no hay, el barrido no habría devuelto nada. Evita abrir una transacción por cada apartado cuando no hay nada.
 */
export async function hayApartadosVencidos(
  db: { $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T> },
  eventId: string
): Promise<boolean> {
  const filas = await db.$queryRaw<Array<{ hay: number }>>`
    SELECT 1 AS hay FROM "SeatHold"
     WHERE "eventId" = ${eventId}
       AND status = 'ACTIVE'::"HoldStatus"
       AND "expiresAt" < (now() AT TIME ZONE 'UTC')
     LIMIT 1`;
  return filas.length > 0;
}

export async function reclaimExpiredHoldsForEvent(db: ReclaimDb, eventId: string): Promise<number> {
  return db.$transaction(
    async (tx) => {
      const expired = await tx.$queryRaw<Expired[]>`
        UPDATE "SeatHold" AS h
           SET status = 'EXPIRED'::"HoldStatus", "releasedAt" = (now() AT TIME ZONE 'UTC')
         WHERE h.id IN (
           SELECT id FROM "SeatHold"
            WHERE "eventId" = ${eventId}
              AND status = 'ACTIVE'::"HoldStatus"
              AND "expiresAt" < (now() AT TIME ZONE 'UTC')
            ORDER BY "expiresAt" ASC
              FOR UPDATE SKIP LOCKED
            LIMIT ${RECLAIM_BATCH}::int
         )
        RETURNING h.id, h."seatId", h."offerId", h.quantity`;
      if (!expired.length) return 0;

      const seatIds = expired.map((h) => h.seatId).filter((s): s is string => !!s);
      if (seatIds.length) {
        // `updatedAt` a mano: el SSE de disponibilidad lee por `Ticket(eventId, updatedAt)`; sin esto la caja abierta
        // no se entera de que el asiento volvió.
        await tx.$executeRaw`
          UPDATE "Ticket"
             SET status = 'AVAILABLE'::"TicketStatus", "updatedAt" = (now() AT TIME ZONE 'UTC')
           WHERE "eventId" = ${eventId}
             AND "seatId" = ANY(${seatIds}::text[])
             AND status = 'HELD'::"TicketStatus"`;
      }

      // Admisión general: el apartado no guarda qué boletos tomó, solo cuántos (igual que el worker). Solo boletos SIN
      // asiento: el HELD con asiento es de otro comprador que lo eligió en el mapa.
      const gaByOffer = new Map<string, number>();
      for (const h of expired) {
        if (h.seatId || !h.offerId) continue;
        gaByOffer.set(h.offerId, (gaByOffer.get(h.offerId) ?? 0) + (h.quantity || 1));
      }
      for (const [offerId, quantity] of gaByOffer) {
        await tx.$executeRaw`
          WITH elegidos AS MATERIALIZED (
            SELECT id FROM "Ticket"
             WHERE "eventId" = ${eventId}
               AND "offerId" = ${offerId}
               AND "seatId" IS NULL
               AND status = 'HELD'::"TicketStatus"
             ORDER BY "updatedAt" ASC
               FOR UPDATE SKIP LOCKED
             LIMIT ${quantity}::int
          )
          UPDATE "Ticket" AS t
             SET status = 'AVAILABLE'::"TicketStatus", "updatedAt" = (now() AT TIME ZONE 'UTC')
            FROM elegidos
           WHERE t.id = elegidos.id`;
      }
      return expired.length;
    },
    { timeout: 15_000, maxWait: 5_000 }
  );
}
