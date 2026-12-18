import type { Prisma } from '@prisma/client';

/**
 * Una fecha nueva de un evento con varias fechas hereda los accesos de promotor vigentes de las
 * demás fechas (y de la fecha de la que se copió). Sin esto el promotor deja de ver la fecha que
 * se acaba de agregar a su propio evento. Los accesos quitados (`revokedAt`) no se heredan.
 */
export async function inheritPromoterAccess(
  tx: Prisma.TransactionClient,
  seriesId: string,
  newEventIds: string[],
  sourceEventId?: string
): Promise<number> {
  if (!newEventIds.length) return 0;
  const rows = await tx.eventPromoterAccess.findMany({
    where: {
      revokedAt: null,
      eventId: { notIn: newEventIds },
      OR: [{ event: { seriesId } }, ...(sourceEventId ? [{ eventId: sourceEventId }] : [])],
    },
    select: { userId: true, createdById: true },
  });
  const byUser = new Map<string, string | null>();
  for (const row of rows) if (!byUser.has(row.userId)) byUser.set(row.userId, row.createdById);
  if (!byUser.size) return 0;
  const result = await tx.eventPromoterAccess.createMany({
    data: newEventIds.flatMap((eventId) =>
      [...byUser].map(([userId, createdById]) => ({ eventId, userId, createdById }))
    ),
    skipDuplicates: true,
  });
  return result.count;
}
