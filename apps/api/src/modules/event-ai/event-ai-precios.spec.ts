import { EventAiService, pricesByPlan } from './event-ai.service';

/** Las apps mandan un precio por sección del plano: al crear no se cortan ni se cambian. */
describe('events/ai/create · precio por sección del plano', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  const base = {
    title: 'Concierto',
    startDate: '2027-03-14T20:00',
    venueId: 'v1',
    minAge: 18,
  };
  const zona = (n: number) => ({
    name: `Sección ${n}`,
    zone: `sec-${n}`,
    price: 100 + n,
    capacity: 10,
  });

  function make() {
    const tx = {
      offer: { update: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
      event: { update: jest.fn(async (_: { data: Record<string, unknown> }) => undefined) },
    };
    const prisma = {
      venue: {
        count: jest.fn(async (q: { where: { id: { in: string[] } } }) => q.where.id.in.length),
        findFirst: jest.fn(async () => ({
          id: 'v1',
          name: 'Foro',
          totalCapacity: 50,
          timezone: 'America/Mexico_City',
        })),
      },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const events = {
      createEvent: jest.fn(async (..._: unknown[]) => ({ id: 'e1', totalCapacity: 1200 })),
    };
    const service = new EventAiService(
      prisma as never,
      {} as never,
      events as never,
      {} as never,
      { log: jest.fn() } as never,
      { queueEvent: jest.fn() } as never
    );
    return { service, events, tx };
  }

  it('manda las 120 secciones con su precio y no toca sus ofertas una por una', async () => {
    const { service, events, tx } = make();
    const zones = Array.from({ length: 120 }, (_, i) => zona(i + 1));
    const r = await service.create('org1', 'u1', { ...base, zones }, now);
    const alta = events.createEvent.mock.calls[0][1] as Record<string, unknown>;
    expect(alta.zones).toHaveLength(120);
    expect((alta.zones as unknown[])[119]).toEqual({ zone: 'sec-120', basePrice: 220 });
    expect(alta.zoneName).toBeUndefined();
    expect(tx.offer.create).not.toHaveBeenCalled();
    expect(tx.offer.update).not.toHaveBeenCalled();
    expect(tx.offer.updateMany).toHaveBeenCalledWith({
      where: { eventId: 'e1' },
      data: { minAge: 18 },
    });
    const evento = tx.event.update.mock.calls[0][0].data;
    expect([Number(evento.minPrice), Number(evento.maxPrice)]).toEqual([101, 220]);
    expect(r).toMatchObject({ zones: 120, capacity: 1200 });
  });

  it('otra función en otro recinto no hereda los precios de este plano', async () => {
    const { service, events } = make();
    await expect(
      service.create(
        'org1',
        'u1',
        {
          ...base,
          zones: [zona(1)],
          extraDates: [
            { startDate: '2027-03-15T20:00', doorsAt: '', venueText: '', city: '', venueId: 'v2' },
          ],
        },
        now
      )
    ).rejects.toThrow('en otro recinto');
    expect(events.createEvent).not.toHaveBeenCalled();
  });

  it('las zonas escritas a mano siguen igual', () => {
    expect(pricesByPlan([{ name: 'General', price: 650, capacity: 500 }])).toBeNull();
    expect(pricesByPlan([zona(1), { name: 'VIP', price: 1, capacity: 1 }])).toBeNull();
  });
});
