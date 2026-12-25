import { CatalogVersionService } from '../../common/catalog-version.service';
import { PUBLIC_READ_CACHE, ReadCacheService } from '../../common/read-cache.service';
import { SeatMapping3DController } from '../seat-mapping-3d/seat-mapping-3d.controller';
import { SeatMapping3DService } from '../seat-mapping-3d/seat-mapping-3d.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

/** Redis en memoria que sí guarda y vence, para que las cachés del plano estén puestas de verdad. */
function memoryRedis() {
  const store = new Map<string, { value: string; until: number }>();
  const read = (key: string) => {
    const hit = store.get(key);
    return hit && hit.until > Date.now() ? hit.value : null;
  };
  const write = (key: string, value: string, ttlSeconds: number) =>
    void store.set(key, { value, until: Date.now() + ttlSeconds * 1000 });
  return {
    get: async (key: string) => read(key),
    getJson: async (key: string) => JSON.parse(read(key) ?? 'null'),
    setJson: async (key: string, value: unknown, ttl: number) => {
      write(key, JSON.stringify(value), ttl);
      return true;
    },
    incrementWithTtl: async (key: string, amount: number, ttl: number) => {
      const next = Number(read(key) ?? 0) + amount;
      write(key, String(next), ttl);
      return next;
    },
    acquireLock: async () => 'ACQUIRED',
    releaseLock: async () => true,
    del: async (key: string) => void store.delete(key),
  };
}

const headerOf = (handler: object) =>
  (Reflect.getMetadata('__headers__', handler) as { name: string; value: string }[] | undefined)
    ?.filter((h) => h.name === 'Cache-Control')
    .map((h) => h.value);

describe('Plano público: nada de precio ni disponibilidad viejos', () => {
  afterEach(() => jest.useRealTimers());

  it('el plano, la disponibilidad, los asientos y la vista 3D salen sin stale-while-revalidate', () => {
    const routes = {
      map: InventoryController.prototype.getMap,
      availability: InventoryController.prototype.availability,
      seats: InventoryController.prototype.seats,
      mejorLugar: InventoryController.prototype.proposeBest,
      vista3d: SeatMapping3DController.prototype.getInteractiveSeatView,
    };
    for (const [name, handler] of Object.entries(routes)) {
      expect([name, headerOf(handler)]).toEqual([name, [PUBLIC_READ_CACHE]]);
    }
    expect(PUBLIC_READ_CACHE).toBe('public, max-age=0, s-maxage=3, must-revalidate');
  });

  function setup() {
    let sold = 0;
    let snapshot = { sections: [{ id: 'vip', priceRank: 1 }] };
    const prisma = {
      event: {
        findUnique: jest.fn(async ({ include }: { include?: unknown }) =>
          include ? { id: 'ev', seatMap: { snapshotData: snapshot } } : { organizationId: 'org' }
        ),
      },
      ticket: {
        groupBy: jest.fn(async () => [
          { offerId: 'of', status: 'AVAILABLE', _count: { _all: 10 - sold } },
          { offerId: 'of', status: 'SOLD', _count: { _all: sold } },
        ]),
      },
      seatHold: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []) },
    };
    const redis = memoryRedis();
    const versions = new CatalogVersionService(redis as never, prisma as never);
    const service = new InventoryService(
      prisma as never,
      redis as never,
      new ReadCacheService(redis as never),
      {} as never,
      {} as never,
      {} as never,
      undefined,
      versions
    );
    jest.spyOn(service, 'reclaimExpiredHolds').mockResolvedValue(0);
    const free = async () => (await service.getAvailability('ev')).totals.AVAILABLE;
    return {
      service,
      versions,
      free,
      sell: (n: number) => void (sold += n),
      redraw: (next: typeof snapshot) => void (snapshot = next),
    };
  }

  it('un cambio del organizador (precio, cupo, bloqueo) se ve de inmediato en la disponibilidad', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-25T12:00:00Z') });
    const { versions, free, sell } = setup();
    expect(await free()).toBe(10);

    sell(2);
    jest.advanceTimersByTime(1_100);
    // La caché sí está puesta: sin aviso, todavía sale lo guardado.
    expect(await free()).toBe(10);

    await versions.markEventChanged('ev');
    jest.advanceTimersByTime(1_100);
    expect(await free()).toBe(8);
  });

  it('una venta de caja (no mueve la versión) tarda 3 segundos como mucho', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-25T12:00:00Z') });
    const { free, sell } = setup();
    expect(await free()).toBe(10);
    sell(3);
    // Peor caso: se vuelve a leer justo antes de que venza Redis y esa copia se queda un segundo más en memoria.
    jest.advanceTimersByTime(1_900);
    await free();
    jest.advanceTimersByTime(1_100);
    expect(await free()).toBe(7);
  });

  it('el plano se lee de la base en cada petición', async () => {
    const { service, redraw } = setup();
    expect(await service.getMap('ev')).toEqual({ sections: [{ id: 'vip', priceRank: 1 }] });
    redraw({ sections: [{ id: 'vip', priceRank: 2 }] });
    expect(await service.getMap('ev')).toEqual({ sections: [{ id: 'vip', priceRank: 2 }] });
  });

  it('la vista 3D no inventa precios por sección', async () => {
    const prisma = {
      event: {
        findUnique: jest.fn(async () => ({
          id: 'ev',
          venueId: 've',
          venue: { name: 'Foro' },
          seatMap: {
            snapshotData: {
              sections: [
                { id: 's1', name: 'VIP', seats: [{ id: 'a1', label: 'A-1', x: 0, y: 0 }] },
              ],
            },
          },
        })),
      },
      ticket: { findMany: jest.fn(async () => []) },
    };
    const view = await new SeatMapping3DService(prisma as never).getInteractiveSeatView('ev');
    expect(view.venue.map((s) => s.price)).toEqual([0]);
  });
});
