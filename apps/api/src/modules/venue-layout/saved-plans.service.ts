import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { SeatMapData } from '@boletera/shared';
import { PrismaService } from '../prisma/prisma.service';

/** Miniatura guardada con el plano: una muestra de butacas `[x, y, color]` en una caja `w` × `h`. */
export type SavedPlanPreview = {
  w: number;
  h: number;
  colores: string[];
  puntos: [number, number, number][];
};

type SavedPlanMetadata = {
  plantilla?: boolean;
  /** `true`: la versión vigente del recinto. `false`: una anterior, que solo conservan sus eventos. */
  catalogo?: boolean;
  aforo?: number;
  vista?: SavedPlanPreview;
} | null;

/**
 * Planos predeterminados de la organización: `VenueLayout` inactivos con `metadata.plantilla`.
 * Nadie los edita; quien los elige se lleva una copia a su recinto.
 */
@Injectable()
export class SavedPlansService {
  constructor(private prisma: PrismaService) {}

  /** La lista va sin el mapa: cada uno pesa cientos de KB y solo se abre el elegido. */
  async list(organizationId: string) {
    const rows = await this.prisma.venueLayout.findMany({
      where: {
        venue: { organizationId },
        archivedAt: null,
        metadata: { path: ['plantilla'], equals: true },
      },
      select: {
        id: true,
        name: true,
        metadata: true,
        venue: { select: { id: true, name: true, city: true } },
      },
      orderBy: [{ venue: { name: 'asc' } }, { name: 'asc' }],
    });
    const vigentes = rows.filter((r) => (r.metadata as SavedPlanMetadata)?.catalogo !== false);
    return vigentes.map((row) => {
      const meta = row.metadata as SavedPlanMetadata;
      return {
        id: row.id,
        name: meta?.catalogo ? row.venue.name : row.name,
        capacity: meta?.aforo ?? 0,
        preview: meta?.vista ?? null,
        venue: row.venue,
      };
    });
  }

  /**
   * El mapa del plano elegido, con identificadores nuevos: los de sección y butaca son únicos en toda la
   * base, y con los originales el segundo recinto que use el mismo plano no se podría guardar.
   */
  async copy(organizationId: string, planId: string): Promise<{ mapData: SeatMapData }> {
    const plan = await this.prisma.venueLayout.findFirst({
      where: {
        id: planId,
        venue: { organizationId },
        metadata: { path: ['plantilla'], equals: true },
      },
      select: { mapData: true },
    });
    if (!plan) throw new NotFoundException('Plano no encontrado');
    const map = plan.mapData as unknown as SeatMapData;
    const prefix = `c${randomBytes(4).toString('hex')}-`;
    return {
      mapData: {
        ...map,
        sections: map.sections.map((section) => ({
          ...section,
          id: `${prefix}${section.id}`,
          seats: section.seats.map((seat) => ({ ...seat, id: `${prefix}${seat.id}` })),
        })),
      },
    };
  }
}
