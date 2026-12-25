/**
 * Estado de venta y «últimos lugares» de una función, calculados solo con datos reales (fechas de venta,
 * fases de preventa y conteo de boletos). Contrato de la tienda en grande, 25-12-2026.
 */

/** «Últimos lugares»: quedan boletos, pero no más del 15 % de los que tiene la función. */
export const LOW_STOCK_RATIO = 0.15;

export type SaleState = 'onsale' | 'presale' | 'soldout' | 'closed';

export type PhaseWindow = { startsAt: Date; endsAt: Date };

/** Boletos de una zona: `available` = AVAILABLE, `held` = apartados, `total` = todos. */
export type ZoneCount = { available: number; held: number; total: number };

/** Zona (`Offer.id`) → conteo. */
export type ZoneStock = Map<string, ZoneCount>;

export type SaleInput = {
  metadata?: unknown;
  status?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  salesStartAt?: Date | null;
  salesEndAt?: Date | null;
  /** Solo las zonas a la venta (`isAvailable`). */
  offers: { id: string; remainingQuantity: number }[];
  /** Fases PRESALE vigentes o por venir, ordenadas por inicio. */
  salePhases?: PhaseWindow[] | null;
};

export type LowStock = { zonas: number; disponibles: number };

function metaRecord(metadata: unknown): Record<string, unknown> {
  return metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
}

/** El organizador cerró la venta: la misma marca con la que se rechaza un apartado. */
export function saleClosedByOrganizer(metadata: unknown): boolean {
  const room = metaRecord(metadata).waitingRoom as { saleClosed?: unknown } | undefined;
  return room?.saleClosed === true;
}

/** La preventa abierta o, si no, la siguiente. Sin código ni nombre: solo cuándo. */
export function presaleOf(phases: PhaseWindow[] | null | undefined, now: Date): PhaseWindow | null {
  const next = (phases ?? [])
    .filter((p) => p.endsAt.getTime() > now.getTime())
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return next ? { startsAt: next.startsAt, endsAt: next.endsAt } : null;
}

/** Conteo de las zonas a la venta de una función. */
export function stockTotals(offers: { id: string }[], stock: ZoneStock | undefined) {
  let available = 0;
  let held = 0;
  let total = 0;
  let zonas = 0;
  for (const offer of offers) {
    const zone = stock?.get(offer.id);
    if (!zone) continue;
    available += zone.available;
    held += zone.held;
    total += zone.total;
    if (zone.available > 0) zonas += 1;
  }
  return { available, held, total, zonas };
}

export function saleStateOf(input: SaleInput, stock: ZoneStock | undefined, now: Date): SaleState {
  const at = now.getTime();
  const over = input.endsAt ?? input.startsAt;
  if (input.status === 'CANCELLED' || input.status === 'COMPLETED') return 'closed';
  if (over && over.getTime() < at) return 'closed';
  if (saleClosedByOrganizer(input.metadata)) return 'closed';
  if (input.salesEndAt && input.salesEndAt.getTime() <= at) return 'closed';
  if (input.offers.length === 0) return 'closed';
  if (input.salesStartAt && input.salesStartAt.getTime() > at) return 'presale';
  const { available, held, total } = stockTotals(input.offers, stock);
  if (input.offers.every((o) => o.remainingQuantity <= 0) || (total > 0 && available + held === 0))
    return 'soldout';
  const phase = presaleOf(input.salePhases, now);
  if (phase && phase.startsAt.getTime() <= at) return 'presale';
  return 'onsale';
}

/** Fracción libre de los boletos de la función; `null` si no tiene boletos cargados. */
export function freeRatio(offers: { id: string }[], stock: ZoneStock | undefined): number | null {
  const { available, total } = stockTotals(offers, stock);
  return total > 0 ? available / total : null;
}

/** Solo en funciones en venta y con conteo real de boletos; nunca se estima. */
export function lowStockOf(
  offers: { id: string }[],
  stock: ZoneStock | undefined,
  state: SaleState
): LowStock | null {
  if (state !== 'onsale') return null;
  const { available, total, zonas } = stockTotals(offers, stock);
  if (total <= 0 || available <= 0 || available / total > LOW_STOCK_RATIO) return null;
  return { zonas, disponibles: available };
}
