import { EventArtistRole, EventSeriesKind } from '@prisma/client';

/** Marcas que el promotor le pone a una fecha; se guardan en `Event.metadata.dateMark`. */
export const EVENT_DATE_MARKS = {
  NUEVA: 'Nueva fecha',
  ULTIMA: 'Última fecha',
  ESPECIAL: 'Función especial',
} as const;

export type EventDateMark = keyof typeof EVENT_DATE_MARKS;

export function isEventDateMark(value: unknown): value is EventDateMark {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EVENT_DATE_MARKS, value);
}

/** Marca guardada en la metadata, o null. */
export function eventDateMark(metadata: unknown): EventDateMark | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const value = (metadata as Record<string, unknown>).dateMark;
  return isEventDateMark(value) ? value : null;
}

/** En un festival o una temporada cada día lleva su propio cartel. */
export const FREE_CAST_KINDS = new Set<EventSeriesKind>([
  EventSeriesKind.FESTIVAL,
  EventSeriesKind.SEASON,
]);

/** Estelares del cartel como llave: «Mijares» y «Lucero y Mijares» son eventos distintos. */
export function castKey(artists: { artistId: string; role: EventArtistRole }[]): string {
  return artists
    .filter((a) => a.role === EventArtistRole.HEADLINER)
    .map((a) => a.artistId)
    .sort()
    .join('|');
}
