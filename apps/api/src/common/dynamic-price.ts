import { Decimal } from '@prisma/client/runtime/library';
import type { PrismaService } from '../modules/prisma/prisma.service';

/** Prefijo de `DynamicPrice.reason` cuando una recomendación ya quedó escrita en `Offer.basePrice`. */
export const APPLIED_REASON_PREFIX = 'applied_recommendation|';

type OfferRow = { id: string; basePrice: { toString(): string }; totalQuantity: number };

/**
 * Evita el doble ajuste de precio.
 *
 * Cuando una recomendación se aplica, el ajuste por demanda y por tiempo YA quedó escrito en `Offer.basePrice` y se deja
 * una fila `DynamicPrice` cuyo `reason` empieza con `applied_recommendation|`. Multiplicar otra vez cobraría el mismo
 * ajuste dos veces. Está vigente cuando es la última fila de la oferta, su `adjustedPrice` sigue siendo el precio de la
 * zona (si el promotor lo cambió a mano, deja de contar) y el momento cae dentro de `[activeFrom, activeTo]`.
 */
async function hasActiveAppliedRecommendation(prisma: PrismaService, offer: OfferRow, now: Date) {
  const last = await prisma.dynamicPrice.findFirst({
    where: { offerId: offer.id, reason: { startsWith: APPLIED_REASON_PREFIX } },
    orderBy: { createdAt: 'desc' },
    select: { adjustedPrice: true, activeFrom: true, activeTo: true },
  });
  if (!last) return false;
  if (!new Decimal(last.adjustedPrice.toString()).equals(offer.basePrice.toString())) return false;
  return last.activeFrom <= now && now <= last.activeTo;
}

function surge(occupancyRate: number) {
  if (occupancyRate >= 0.9) return { multiplier: 1.5, reason: 'Extreme demand (90%+ sold)' };
  if (occupancyRate >= 0.8) return { multiplier: 1.3, reason: 'High demand (80-90% sold)' };
  if (occupancyRate >= 0.7) return { multiplier: 1.15, reason: 'Moderate demand (70-80% sold)' };
  return { multiplier: 1, reason: 'No surge' };
}

function timeMultiplier(daysUntilEvent: number) {
  if (daysUntilEvent < 0) return 1.0; // Event passed
  if (daysUntilEvent <= 1) return 1.4; // Last minute
  if (daysUntilEvent <= 3) return 1.25; // Last few days
  if (daysUntilEvent <= 7) return 1.1; // Week before
  if (daysUntilEvent <= 30) return 1.05; // Month before
  if (daysUntilEvent <= 90) return 0.95; // 90 days: small discount
  return 0.9; // Early bird: 10% discount
}

/**
 * Precio dinámico de una zona en este momento: lo usan la cotización y la foto que se guarda al apartar.
 *
 * Todo va dentro de `enableDynamic`: con el dinámico apagado el precio no se mueve ni por demanda ni por la fecha, y el
 * «desde» del catálogo es lo que se cobra.
 */
export async function dynamicPrice(
  prisma: PrismaService,
  event: { id: string; enableDynamic: boolean; startsAt: Date },
  offer: OfferRow,
  now: Date
): Promise<{ multiplier: number; notes: string[] }> {
  const notes: string[] = [];
  const sold = await prisma.ticket.count({
    where: { eventId: event.id, offerId: offer.id, status: { in: ['SOLD', 'USED'] } },
  });
  const occupancyRate = sold / offer.totalQuantity;
  notes.push(`Occupancy: ${(occupancyRate * 100).toFixed(1)}%`);
  if (!event.enableDynamic) return { multiplier: 1, notes };
  if (await hasActiveAppliedRecommendation(prisma, offer, now)) {
    notes.push('Applied recommendation in force: base price charged as is');
    return { multiplier: 1, notes };
  }
  const demand = surge(occupancyRate);
  if (demand.multiplier !== 1) notes.push(`Surge pricing: ${demand.reason}`);
  const days = (event.startsAt.getTime() - now.getTime()) / 86_400_000;
  const time = timeMultiplier(days);
  if (time !== 1) notes.push(`Time-based pricing: ${days.toFixed(0)} days until event`);
  return { multiplier: demand.multiplier * time, notes };
}
