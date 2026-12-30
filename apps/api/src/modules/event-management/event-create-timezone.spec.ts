import { EventManagementService } from './event-management.service';

type Args = { data: Record<string, unknown> };

/** El evento nace con la zona de su recinto: ahí se leen y se muestran todas sus fechas. */
describe('EventManagementService.createEvent: zona horaria del evento', () => {
  function make(venueZone: string | null) {
    const events: Args['data'][] = [];
    const db = {
      event: {
        create: jest.fn(async ({ data }: Args) => {
          events.push(data);
          return { id: 'e1', title: data.title, ...data };
        }),
      },
      offer: { create: jest.fn(async ({ data }: Args) => data) },
    };
    const prisma = {
      ...db,
      venue: {
        findUnique: jest.fn(async () => (venueZone ? { timezone: venueZone } : null)),
      },
      $transaction: jest.fn(async (fn: (tx: typeof db) => unknown) => fn(db)),
    };
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    return { service, events };
  }

  const base = {
    title: 'Concierto',
    description: '',
    type: 'single' as const,
    startDate: new Date('2027-03-02T02:30:00.000Z'),
    venueId: 'v1',
    capacity: 100,
    basePrice: 200,
  };

  it('toma la zona del recinto', async () => {
    const { service, events } = make('America/Cancun');
    await service.createEvent('org1', base);
    expect(events[0].timezone).toBe('America/Cancun');
  });

  it('una zona explícita del panel manda sobre la del recinto', async () => {
    const { service, events } = make('America/Cancun');
    await service.createEvent('org1', { ...base, timezone: 'America/Tijuana' });
    expect(events[0].timezone).toBe('America/Tijuana');
  });

  it('sin recinto con zona, o con una zona rota, cae en la de la plataforma', async () => {
    const a = make(null);
    await a.service.createEvent('org1', base);
    expect(a.events[0].timezone).toBe('America/Mexico_City');
    const b = make('Mars/Olympus');
    await b.service.createEvent('org1', base);
    expect(b.events[0].timezone).toBe('America/Mexico_City');
  });
});

/** Un precio por sección del plano: es el que se vende al publicar. */
describe('EventManagementService.createEvent: precio por zona del plano', () => {
  type Zona = { slug: string; name: string; _count: { seats: number }; metadata?: unknown };
  function make(sections: Zona[] | null) {
    const db = {
      event: { create: jest.fn(async ({ data }: Args) => ({ id: 'e1', ...data })) },
      offer: {
        create: jest.fn(),
        createMany: jest.fn(async (_: { data: unknown[] }) => undefined),
      },
    };
    const prisma = {
      ...db,
      venue: { findUnique: jest.fn(async () => ({ timezone: 'America/Mexico_City' })) },
      venueLayout: { findFirst: jest.fn(async () => (sections ? { sections } : null)) },
      $transaction: jest.fn(async (fn: (tx: typeof db) => unknown) => fn(db)),
    };
    return { service: new EventManagementService(prisma as never, {} as never, {} as never), db };
  }
  const plano = [
    { slug: 'vip', name: 'VIP', _count: { seats: 40 } },
    { slug: 'balcon', name: 'Balcón', _count: { seats: 160 } },
  ];
  const base = {
    title: 'Concierto',
    description: '',
    type: 'single' as const,
    startDate: new Date('2027-03-02T02:30:00.000Z'),
    venueId: 'v1',
    capacity: 1,
    basePrice: 1,
  };

  it('guarda cada zona con su precio y saca cupo, desde y hasta del plano', async () => {
    const { service, db } = make(plano);
    await service.createEvent('org1', {
      ...base,
      zones: [
        { zone: 'balcon', basePrice: 450 },
        { zone: 'vip', basePrice: 1200 },
      ],
    });
    const evento = db.event.create.mock.calls[0][0].data;
    expect([evento.totalCapacity, Number(evento.minPrice), Number(evento.maxPrice)]).toEqual([
      200, 450, 1200,
    ]);
    const ofertas = db.offer.createMany.mock.calls[0][0].data as Array<Record<string, unknown>>;
    expect(ofertas.map((o) => [o.zone, o.name, Number(o.basePrice), o.totalQuantity])).toEqual([
      ['vip', 'VIP', 1200, 40],
      ['balcon', 'Balcón', 450, 160],
    ]);
  });

  it('una zona de pie nace con su cupo y suma al aforo (Foro Central: 154 butacas y 40 de pie)', async () => {
    const { service, db } = make([
      { slug: 'mesas', name: 'Mesas', _count: { seats: 154 } },
      { slug: 'pista', name: 'Pista', _count: { seats: 0 }, metadata: { capacity: 40 } },
    ]);
    await service.createEvent('org1', {
      ...base,
      zones: [
        { zone: 'mesas', basePrice: 500 },
        { zone: 'pista', basePrice: 300 },
      ],
    });
    expect(db.event.create.mock.calls[0][0].data.totalCapacity).toBe(194);
    const ofertas = db.offer.createMany.mock.calls[0][0].data as Array<Record<string, unknown>>;
    expect(ofertas.map((o) => [o.zone, o.totalQuantity, o.remainingQuantity])).toEqual([
      ['mesas', 154, 154],
      ['pista', 40, 40],
    ]);
  });

  it('una zona sin butacas ni cupo no se crea en 0: dice cuál es', async () => {
    const { service, db } = make([{ slug: 'pista', name: 'Pista', _count: { seats: 0 } }]);
    await expect(
      service.createEvent('org1', { ...base, zones: [{ zone: 'pista', basePrice: 300 }] })
    ).rejects.toThrow('«Pista» no tiene butacas ni cupo');
    expect(db.event.create).not.toHaveBeenCalled();
  });

  it('no crea nada si falta un precio, sobra una zona o el recinto no tiene plano', async () => {
    const { service, db } = make(plano);
    const crear = (zones: Array<{ zone: string; basePrice: number }>) =>
      service.createEvent('org1', { ...base, zones });
    await expect(crear([{ zone: 'vip', basePrice: 1200 }])).rejects.toThrow('Balcón');
    await expect(crear([{ zone: 'otra', basePrice: 10 }])).rejects.toThrow('El plano del recinto');
    await expect(
      make(null).service.createEvent('org1', { ...base, zones: [{ zone: 'vip', basePrice: 5 }] })
    ).rejects.toThrow('no tiene plano');
    expect(db.event.create).not.toHaveBeenCalled();
  });
});
