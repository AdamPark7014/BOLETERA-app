import type { Prisma } from '@prisma/client';
import type { SeatMapData } from '@boletera/shared';

/**
 * Aforo de una zona de pie (sin butacas dibujadas): entero mayor que 0, o `undefined`. Una zona con butacas no lleva este dato:
 * manda el número de butacas. Aceptar solo lo que se puede vender evita que un 0 o un texto raro se cuele al plano.
 */
export function standingCapacity(value: unknown): number | undefined {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) return undefined;
  const whole = Math.floor(n);
  return whole > 0 ? whole : undefined;
}

/** Cupo escrito de cada zona de pie: el de su fila o, en planos viejos, el del mapa guardado. */
export function cuposGuardados(
  sections: Array<{ id: string; slug: string; metadata: unknown }>,
  mapa: SeatMapData | null
) {
  const cupos = new Map<string, number>();
  for (const s of sections) {
    const fila = (s.metadata as { capacity?: unknown } | null)?.capacity;
    const guardada = mapa?.sections?.find((x) => x.id === s.id || (!!x.slug && x.slug === s.slug));
    const cupo = standingCapacity(fila) ?? standingCapacity(guardada?.capacity);
    if (cupo != null) cupos.set(s.slug, cupo);
  }
  return cupos;
}

export type ZonaConAforo = { slug: string; name: string; lugares: number };

/**
 * Las zonas del plano vigente de un recinto con lo que se puede vender en cada una: sus butacas o, en una zona de pie, su
 * cupo. Es la única cuenta de aforo: crear el evento, igualar su cupo y cambiarlo de recinto salen de aquí. Contar solo
 * butacas dejaba las zonas de pie en 0 (30-12-2026).
 */
export async function zonasConAforo(
  db: Pick<Prisma.TransactionClient, 'venueLayout'>,
  venue: { venueId: string; organizationId?: string }
): Promise<ZonaConAforo[]> {
  const plano = await db.venueLayout.findFirst({
    where: {
      venueId: venue.venueId,
      isActive: true,
      ...(venue.organizationId ? { venue: { organizationId: venue.organizationId } } : {}),
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      mapData: true,
      sections: {
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          slug: true,
          name: true,
          metadata: true,
          _count: { select: { seats: true } },
        },
      },
    },
  });
  if (!plano) return [];
  const cupos = cuposGuardados(plano.sections, plano.mapData as unknown as SeatMapData | null);
  return plano.sections.map((s) => ({
    slug: s.slug,
    name: s.name,
    lugares: s._count.seats || (cupos.get(s.slug) ?? 0),
  }));
}

export const aforoTotal = (zonas: ZonaConAforo[]) => zonas.reduce((n, z) => n + z.lugares, 0);
