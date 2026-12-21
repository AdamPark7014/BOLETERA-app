import { InventoryService } from '../inventory/inventory.service';
import { FollowsService, parseFollowKind } from '../follows/follows.service';

/** Ola 2 de la app premium (Adam, 20-12-2026): mejor lugar como propuesta y seguir. */

describe('Mejor lugar: propuesta sin apartar', () => {
  const seat = (row: string, n: number, over: Record<string, unknown> = {}) => ({
    id: `t-${row}${n}`,
    seatId: `s-${row}${n}`,
    section: 'Platea',
    row,
    seatNumber: String(n),
    status: 'AVAILABLE',
    seat: { x: n * 10, y: row === 'A' ? 10 : 20, viewQuality: null, accessible: false },
    ...over,
  });
  function build(tickets: unknown[], offer: unknown = { id: 'o1' }, locked: string[] = []) {
    const prisma = {
      offer: { findFirst: jest.fn().mockResolvedValue(offer) },
      ticket: { findMany: jest.fn().mockResolvedValue(tickets) },
    };
    const svc = Object.create(InventoryService.prototype) as InventoryService;
    const redis = {
      existingKeys: async (keys: string[]) =>
        new Set(keys.filter((k) => locked.some((id) => k.endsWith(`:${id}`)))),
    };
    Object.assign(svc, { prisma, redis });
    (svc as unknown as { stageOf: () => Promise<null> }).stageOf = async () => null;
    return { svc, prisma };
  }

  it('da varias opciones distintas sin apartar nada', async () => {
    const tickets = [1, 2, 3, 4].flatMap((n) => [seat('A', n), seat('B', n)]);
    const { svc, prisma } = build(tickets);
    const r = await svc.proposeBestSeats({ eventId: 'e', offerId: 'o1', quantity: 2 });
    expect(r.mode).toBe('RESERVED');
    expect(r.options.length).toBe(3);
    const all = r.options.flatMap((o) => o.seatIds);
    expect(new Set(all).size).toBe(all.length);
    expect(r.options[0].together).toBe(true);
    expect(r.options[0].label).toContain('Fila');
    expect(Object.keys(prisma)).not.toContain('seatHold');
  });

  it('no propone un asiento que otra compra tiene con candado', async () => {
    const tickets = [1, 2, 3, 4].map((n) => seat('A', n));
    const r = await build(tickets, { id: 'o1' }, ['s-A2']).svc.proposeBestSeats({
      eventId: 'e',
      offerId: 'o1',
      quantity: 1,
    });
    expect(r.options.flatMap((o) => o.seatIds)).not.toContain('s-A2');
  });

  it('con «accesible» solo propone butacas accesibles', async () => {
    const tickets = [
      seat('A', 1),
      seat('A', 2),
      seat('B', 1, { seat: { x: 10, y: 20, viewQuality: null, accessible: true } }),
      seat('B', 2, { seat: { x: 20, y: 20, viewQuality: null, accessible: true } }),
    ];
    const r = await build(tickets).svc.proposeBestSeats({
      eventId: 'e',
      offerId: 'o1',
      quantity: 2,
      accessible: true,
    });
    expect(r.options).toHaveLength(1);
    expect(r.options[0].seats.every((s) => s.accessible)).toBe(true);
  });

  it('zona general no propone butacas; oferta inexistente es 404', async () => {
    expect(
      (await build([]).svc.proposeBestSeats({ eventId: 'e', offerId: 'o1', quantity: 2 })).mode
    ).toBe('GENERAL');
    await expect(
      build([], null).svc.proposeBestSeats({ eventId: 'e', offerId: 'x', quantity: 2 })
    ).rejects.toThrow('Offer not found');
  });
});

describe('Seguir artistas y recintos', () => {
  it('acepta los nombres en español e inglés', () => {
    expect(parseFollowKind('artista')).toBe('ARTIST');
    expect(parseFollowKind('venue')).toBe('VENUE');
    expect(() => parseFollowKind('evento')).toThrow();
  });

  function build() {
    const prisma = {
      artist: { findUnique: jest.fn().mockResolvedValue({ id: 'a1' }) },
      venue: { findUnique: jest.fn().mockResolvedValue(null) },
      follow: {
        count: jest.fn().mockResolvedValue(3),
        findUnique: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
        findMany: jest.fn(),
      },
      event: { findMany: jest.fn() },
    };
    return { svc: new FollowsService(prisma as never), prisma };
  }

  it('sigue un artista que existe y no uno inventado', async () => {
    const { svc, prisma } = build();
    await expect(svc.follow('u1', 'artist', 'a1')).resolves.toMatchObject({ following: true });
    expect(prisma.follow.upsert).toHaveBeenCalled();
    await expect(svc.follow('u1', 'venue', 'v9')).rejects.toThrow('No encontrado');
  });

  it('próximas fechas solo públicas y dice por quién', async () => {
    const { svc, prisma } = build();
    prisma.follow.findMany.mockResolvedValue([{ kind: 'ARTIST', targetId: 'a1' }]);
    prisma.event.findMany.mockResolvedValue([
      {
        id: 'e1',
        slug: 'e1',
        title: 'Show',
        image: null,
        startsAt: new Date(),
        status: 'PUBLISHED',
        metadata: null,
        venueId: 'v1',
        organizationId: 'o1',
        venue: { name: 'Foro', city: 'Puebla' },
        artists: [{ artistId: 'a1', artist: { name: 'Banda' } }],
      },
      {
        id: 'e2',
        slug: 'e2',
        title: 'Privado',
        image: null,
        startsAt: new Date(),
        status: 'PUBLISHED',
        metadata: { visibility: 'PRIVATE' },
        venueId: 'v1',
        organizationId: 'o1',
        venue: null,
        artists: [],
      },
    ]);
    const r = await svc.upcoming('u1');
    expect(r.items.map((i) => i.id)).toEqual(['e1']);
    expect(r.items[0].because).toBe('Banda');
  });
});
