import type { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, 'offer' | 'event'>;

/**
 * El «desde» y el «hasta» guardados en el evento salen de sus zonas a la venta (los leen el filtro de precio del
 * buscador, las series y la revisión para publicar). Se llama cada vez que cambia el precio de una zona o se abre o
 * cierra. Sin zonas a la venta se queda como estaba.
 */
export async function syncEventPriceRange(db: Db, eventId: string): Promise<void> {
  const range = await db.offer.aggregate({
    where: { eventId, isAvailable: true },
    _min: { basePrice: true },
    _max: { basePrice: true },
  });
  if (range._min.basePrice == null || range._max.basePrice == null) return;
  await db.event.update({
    where: { id: eventId },
    data: { minPrice: range._min.basePrice, maxPrice: range._max.basePrice },
  });
}
