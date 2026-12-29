import { Prisma } from '@prisma/client';
import {
  isListedEvent,
  isPublicCatalogEvent,
  isUnlistedEvent,
  publicCatalogEventWhere,
} from './event-visibility';

describe('event visibility', () => {
  it('trata como público el evento sin llave visibility', () => {
    expect(isPublicCatalogEvent(null)).toBe(true);
    expect(isPublicCatalogEvent({ channels: { web: { enabled: true } } })).toBe(true);
    expect(isPublicCatalogEvent({ visibility: 'private' })).toBe(false);
    expect(isPublicCatalogEvent({ visibility: ' Hidden ' })).toBe(false);
  });

  it('solo con enlace: se abre por su liga pero no sale en listados', () => {
    const meta = { visibility: 'unlisted' };
    expect(isPublicCatalogEvent(meta)).toBe(true);
    expect(isUnlistedEvent(meta)).toBe(true);
    expect(isListedEvent(meta)).toBe(false);
    expect(isListedEvent(null)).toBe(true);
    expect(isListedEvent({ visibility: 'hidden' })).toBe(false);
    expect(isUnlistedEvent({ visibility: 'hidden' })).toBe(false);
  });

  it('el filtro de Prisma admite metadata sin la llave visibility', () => {
    const where = publicCatalogEventWhere();
    const clauses = where.AND as Prisma.EventWhereInput[];
    expect(clauses).toHaveLength(3);
    for (const clause of clauses) {
      const options = clause.OR as Prisma.EventWhereInput[];
      // Sin esta rama, NOT (NULL = 'private') es NULL en Postgres y el evento desaparece.
      expect(options).toContainEqual({
        metadata: { path: ['visibility'], equals: Prisma.AnyNull },
      });
    }
  });

  it('el filtro de listados excluye privado, oculto y solo con enlace', () => {
    const texto = JSON.stringify(publicCatalogEventWhere());
    for (const valor of ['private', 'hidden', 'unlisted']) {
      expect(texto).toContain(`"equals":"${valor}"`);
    }
  });
});
