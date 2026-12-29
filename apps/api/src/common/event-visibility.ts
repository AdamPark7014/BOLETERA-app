import { Prisma } from '@prisma/client';

type EventMetadata = {
  visibility?: string;
} | null;

/**
 * Valores de `Event.metadata.visibility`:
 *  - sin llave: público, sale en la cartelera.
 *  - `unlisted`: solo con enlace. No sale en cartelera, buscador ni mapa del sitio, pero quien tiene la liga lo abre y
 *    lo compra. Sirve para una venta privada o de prueba.
 *  - `hidden` / `private`: fuera de la cartelera y la liga responde 404.
 */
const FUERA_DE_CARTELERA = ['private', 'hidden', 'unlisted'] as const;
type FueraDeCartelera = (typeof FUERA_DE_CARTELERA)[number];

/** Event catalog visibility stored in `Event.metadata.visibility`. */
export function eventVisibility(metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== 'object') return undefined;
  const value = (metadata as EventMetadata)?.visibility;
  return typeof value === 'string' ? value.trim().toLowerCase() : undefined;
}

/** Se puede abrir por su liga (incluye los de «solo con enlace»). */
export function isPublicCatalogEvent(metadata: unknown): boolean {
  const visibility = eventVisibility(metadata);
  return visibility !== 'private' && visibility !== 'hidden';
}

/** Solo con enlace: se abre y se compra por su liga, pero no se anuncia. */
export function isUnlistedEvent(metadata: unknown): boolean {
  return eventVisibility(metadata) === 'unlisted';
}

/** Sale en listados (cartelera, buscador, «para ti»). */
export function isListedEvent(metadata: unknown): boolean {
  return isPublicCatalogEvent(metadata) && !isUnlistedEvent(metadata);
}

/**
 * Un valor de `visibility` que no excluye al evento.
 *
 * La rama `AnyNull` sobre la ruta no es redundante: cuando `metadata` existe
 * pero no trae la llave, Postgres evalúa `NOT (NULL = 'private')` como NULL y
 * el `NOT` solo dejaba fuera a casi toda la cartelera (todo evento con canales
 * guardados en metadata y sin `visibility`).
 */
function visibilityIsNot(value: FueraDeCartelera): Prisma.EventWhereInput {
  return {
    OR: [
      { metadata: { equals: Prisma.DbNull } },
      { metadata: { equals: Prisma.JsonNull } },
      { metadata: { path: ['visibility'], equals: Prisma.AnyNull } },
      { NOT: { metadata: { path: ['visibility'], equals: value } } },
    ],
  };
}

/** Filtro de Prisma para listados: deja fuera lo privado, lo oculto y lo de «solo con enlace». */
export function publicCatalogEventWhere(): Prisma.EventWhereInput {
  return {
    AND: FUERA_DE_CARTELERA.map(visibilityIsNot),
  };
}
