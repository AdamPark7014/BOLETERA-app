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
