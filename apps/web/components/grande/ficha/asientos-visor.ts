import type { Seat3D } from '@boletera/venue-3d';
import { flatSeats } from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';

/** Las butacas del mapa como las pide el visor 3D, con el color de su zona. Ninguna sale elegida ni vendida. */
export function asientosVisor(
  mapa: SeatMapData,
  colorDe: (seccionId: string) => string | undefined
): Seat3D[] {
  return flatSeats(mapa).map((s) => ({
    id: s.id,
    label: s.label,
    x: s.x,
    y: s.y,
    z: s.position?.y ?? s.elevation ?? 0,
    rotation: s.rotation ?? 0,
    row: s.row,
    elevation: s.elevation,
    position: s.position,
    rotation3d: s.rotation3d,
    coord3d: s.coord3d,
    visibility: s.visibility,
    metadata: s.metadata,
    section: s.sectionName,
    color: colorDe(s.sectionId) ?? s.sectionColor ?? '#17171A',
    levelId: s.levelId,
    status: 'available' as const,
  }));
}
