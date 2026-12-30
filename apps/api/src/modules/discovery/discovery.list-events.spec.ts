import { DiscoveryService } from './discovery.service';

describe('DiscoveryService.listEvents · eventos pasados', () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = { event: { findMany } } as any;
  const service = new DiscoveryService(prisma, {
    getOrSet: async (_k: string, _t: number, loader: () => Promise<unknown>) => loader(),
    invalidate: async () => undefined,
    catalogListKey: (_o: string, fp: string) => 'list:' + fp,
    catalogSlugKey: (o: string, slug: string) => o + ':' + slug,
    facetsKey: (o: string) => 'facets:' + o,
    etagFor: () => 'etag',
  } as never);

  beforeEach(() => {
    findMany.mockClear().mockResolvedValue([]);
  });

  it('sin includePast fuerza startsAt >= ahora', async () => {
    const before = Date.now();
    await service.listEvents({ orgId: 'org-1' });
    const after = Date.now();
    expect(findMany).toHaveBeenCalled();
    const arg = findMany.mock.calls[0][0];
    const gte = arg.where.startsAt?.gte as Date | undefined;
    expect(gte).toBeInstanceOf(Date);
    expect(gte!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(gte!.getTime()).toBeLessThanOrEqual(after + 1000);
  });

  it('con includePast=true no fuerza startsAt.gte por omisión', async () => {
    await service.listEvents({ orgId: 'org-1', includePast: true });
    const arg = findMany.mock.calls[0][0];
    expect(arg.where.startsAt?.gte).toBeUndefined();
  });

  it('un evento con varias fechas cuenta una sola vez en ciudades y categorías', async () => {
    const e = (seriesId: string | null, city: string) => ({
      seriesId,
      category: 'MUSIC',
      genre: 'Rock',
      venue: { city },
    });
    findMany.mockResolvedValue([
      e('gira', 'Puebla'),
      e('gira', 'Puebla'),
      e('gira', 'Mérida'),
      e(null, 'Puebla'),
    ]);
    const body = await service.facets('org-1');
    expect(body.cities).toEqual([
      { name: 'Puebla', count: 2 },
      { name: 'Mérida', count: 1 },
    ]);
    expect(body.categories).toEqual([{ key: 'MUSIC', count: 2 }]);
    expect(body.genres).toEqual([{ category: 'MUSIC', name: 'Rock', count: 2 }]);
  });

  it('el recinto cuenta una gira de varias fechas como un solo evento', async () => {
    const venue = { slug: 'x', name: 'X', city: 'Puebla', layouts: [] };
    prisma.venue = {
      findMany: jest.fn().mockResolvedValue([
        { ...venue, id: 'v1', _count: { events: 4 } },
        { ...venue, id: 'v2', _count: { events: 1 } },
      ]),
    };
    prisma.event.groupBy = jest
      .fn()
      .mockResolvedValue([{ venueId: 'v1', seriesId: 'gira', _count: { _all: 3 } }]);
    const list = await service.listVenues({ orgId: 'org-1' });
    expect(list.map((v) => v.eventCount)).toEqual([2, 1]);
  });
});
