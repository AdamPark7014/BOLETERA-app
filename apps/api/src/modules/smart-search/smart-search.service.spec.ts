import { HttpException, HttpStatus } from '@nestjs/common';
import { SmartSearchService } from './smart-search.service';
import { allInPrice, ratesFromSettings } from '../../common/pricing-rates';

describe('SmartSearchService', () => {
  function build(overrides?: { incrementWithTtl?: jest.Mock; isConfigured?: boolean }) {
    const prisma = {};
    const redis = {
      incrementWithTtl: overrides?.incrementWithTtl ?? jest.fn().mockResolvedValue(1),
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(true),
    };
    const claude = {
      isConfigured: jest.fn().mockReturnValue(overrides?.isConfigured ?? false),
      interpretFilters: jest.fn(),
    };
    const svc = new SmartSearchService(prisma as never, redis as never, claude as never);
    return { svc, prisma, redis, claude };
  }

  it('search con consulta corta no consulta datos y regresa vacío', async () => {
    const { svc, redis } = build();
    const empty = await svc.search({ q: '', orgId: 'org-1' });
    expect(empty.results).toEqual([]);
    expect(empty.chips).toEqual([]);
    expect(empty.source).toBe('deterministic');
    expect(empty.filters).toEqual({});
    expect(redis.incrementWithTtl).not.toHaveBeenCalled();

    const short = await svc.search({ q: 'a', orgId: 'org-1' });
    expect(short.results).toEqual([]);
    expect(short.source).toBe('deterministic');
  });

  it('suggest trae artistas reales con enlace a su página, filtrados por organización', async () => {
    const artistFind = jest
      .fn()
      .mockResolvedValue([{ name: 'Banda Uno', slug: 'banda-uno', image: null, genre: 'Rock' }]);
    const prisma = {
      event: { findMany: jest.fn().mockResolvedValue([]) },
      venue: { findMany: jest.fn().mockResolvedValue([]) },
      artist: { findMany: artistFind },
    };
    const svc = new SmartSearchService(prisma as never, {} as never, {} as never);
    const res = await svc.suggest({ orgId: 'org-1', q: 'banda' });
    expect(res.artists).toEqual([
      {
        type: 'artist',
        name: 'Banda Uno',
        slug: 'banda-uno',
        image: null,
        genre: 'Rock',
        href: '/artistas/banda-uno',
      },
    ]);
    expect(artistFind.mock.calls[0][0].where.organizationId).toBe('org-1');
  });

  it('recommend enseña el precio final con cargos, el mismo que la cartelera', async () => {
    const settings = { serviceFeeRate: 0.1, taxRate: 0.16 };
    const findMany = jest
      .fn()
      .mockResolvedValueOnce([{ id: 'ev-1', slug: 'uno', title: 'Uno', minPrice: 780 }])
      .mockResolvedValueOnce([
        {
          id: 'ev-1',
          organizationId: 'org-1',
          ticketVatTreatment: 'EXEMPT',
          organization: { settings },
          offers: [{ basePrice: 780 }, { basePrice: 900 }],
        },
      ]);
    const svc = new SmartSearchService({ event: { findMany } } as never, {} as never, {} as never);
    const res = await svc.recommend({ orgId: 'org-1' });
    const expected = allInPrice(780, ratesFromSettings(settings));
    expect(expected).toBeGreaterThan(780);
    expect(res.items[0]).toMatchObject({ minPrice: 780, minPriceAllIn: expected });
  });

  it('assistantAvailable refleja si Claude está configurado', () => {
    expect(build({ isConfigured: false }).svc.assistantAvailable()).toBe(false);
    expect(build({ isConfigured: true }).svc.assistantAvailable()).toBe(true);
  });

  it('search respeta el tope de búsquedas por IP', async () => {
    const { svc } = build({
      incrementWithTtl: jest.fn().mockResolvedValue(999),
    });
    await expect(
      svc.search({ q: 'rock cdmx', orgId: 'org-1', ip: '1.2.3.4' })
    ).rejects.toBeInstanceOf(HttpException);
    try {
      await svc.search({ q: 'rock cdmx', orgId: 'org-1', ip: '1.2.3.4' });
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }
  });
});
