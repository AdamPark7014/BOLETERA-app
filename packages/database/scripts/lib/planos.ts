import type { Prisma } from '@prisma/client';
import type { SeatMapData } from '@boletera/shared';

const LOTE = 2000;

/** Copia del mapa con otros identificadores: `Section.id` y `Seat.id` son únicos en toda la base. */
export function conPrefijo(mapa: SeatMapData, prefijo: string): SeatMapData {
  return {
    ...mapa,
    sections: mapa.sections.map((section) => ({
      ...section,
      id: `${prefijo}${section.id}`,
      seats: section.seats.map((seat) => ({ ...seat, id: `${prefijo}${seat.id}` })),
    })),
  };
}

export async function guardaButacas(
  tx: Prisma.TransactionClient,
  layoutId: string,
  mapa: SeatMapData
) {
  for (const [i, sec] of mapa.sections.entries()) {
    const metadata = {
      ...(sec.shape ? { shape: sec.shape } : {}),
      ...(sec.blocks ? { blocks: sec.blocks } : {}),
      ...(sec.levelId ? { levelId: sec.levelId } : {}),
      ...(sec.capacity ? { capacity: sec.capacity } : {}),
    };
    await tx.section.create({
      data: {
        id: sec.id,
        layoutId,
        name: sec.name,
        slug: sec.slug,
        color: sec.color,
        sortOrder: i,
        metadata: metadata as object,
      },
    });
    if (!sec.seats.length) continue;
    const filas = [...new Set(sec.seats.map((s) => s.row ?? 'A'))];
    const rows = await tx.seatRow.createManyAndReturn({
      data: filas.map((label, n) => ({ sectionId: sec.id, label, sortOrder: n })),
      select: { id: true, label: true },
    });
    const rowId = new Map(rows.map((r) => [r.label, r.id]));
    for (let n = 0; n < sec.seats.length; n += LOTE) {
      await tx.seat.createMany({
        data: sec.seats.slice(n, n + LOTE).map((seat) => ({
          id: seat.id,
          sectionId: sec.id,
          rowId: rowId.get(seat.row ?? 'A'),
          label: seat.label,
          x: seat.x,
          y: seat.y,
          rotation: seat.rotation ?? 0,
          tier: seat.tier ?? 'standard',
          coord3d: {
            x: seat.x,
            y: seat.elevation ?? 0,
            z: seat.y,
            ...((seat.levelId ?? sec.levelId) ? { levelId: seat.levelId ?? sec.levelId } : {}),
          },
        })),
      });
    }
  }
}
