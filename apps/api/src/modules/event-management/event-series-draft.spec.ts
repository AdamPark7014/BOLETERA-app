import { EventStatus } from '@prisma/client';
import { EventManagementService } from './event-management.service';

type Args = { data: Record<string, unknown> };

/** Una serie recién creada no se vende sola: cada fecha nace en borrador, con su zona si la plantilla la trae. */
describe('EventManagementService: series y residencias nacen en borrador', () => {
  function make() {
    const events: Args['data'][] = [];
    const offers: Args['data'][] = [];
    const db = {
      eventSeries: { create: jest.fn(async () => ({ id: 's1' })) },
      event: {
        create: jest.fn(async ({ data }: Args) => {
          events.push(data);
          return { id: `e${events.length}`, ...data };
        }),
      },
      offer: {
        create: jest.fn(async ({ data }: Args) => {
          offers.push(data);
          return data;
        }),
      },
    };
    const prisma = {
      ...db,
      venue: { findUnique: jest.fn(async () => ({ timezone: 'America/Tijuana' })) },
      $transaction: jest.fn(async (fn: (tx: typeof db) => unknown) => fn(db)),
    };
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    return { service, events, offers, prisma };
  }

  const dates = [{ date: '2027-03-01T02:00:00.000Z' }, { date: '2027-03-08T02:00:00.000Z' }];

  it('cada fecha queda en DRAFT, con el precio y el aforo de la plantilla y su zona', async () => {
    const { service, events, offers } = make();
    await service.createEventSeries('org1', {
      seriesName: 'Gira',
      description: '',
      venueId: 'v1',
      occurrences: dates,
      template: { capacity: 300, basePrice: 450, zoneName: ' General ' },
    });
    expect(events.map((e) => e.status)).toEqual([EventStatus.DRAFT, EventStatus.DRAFT]);
    expect(events.map((e) => [e.totalCapacity, String(e.minPrice), String(e.maxPrice)])).toEqual([
      [300, '450', '450'],
      [300, '450', '450'],
    ]);
    expect(offers.map((o) => [o.eventId, o.zone, o.totalQuantity, String(o.basePrice)])).toEqual([
      ['e1', 'General', 300, '450'],
      ['e2', 'General', 300, '450'],
    ]);
  });

  it('sin zona en la plantilla no inventa una', async () => {
    const { service, events, offers } = make();
    await service.createEventSeries('org1', {
      seriesName: 'Gira',
      description: '',
      venueId: 'v1',
      occurrences: [{ ...dates[0], capacity: 80, basePrice: 200 }],
    });
    expect(events[0].status).toBe(EventStatus.DRAFT);
    expect(offers).toHaveLength(0);
  });

  it('la residencia también nace en borrador', async () => {
    const { service, events } = make();
    await service.createResidency('org1', {
      name: 'Residencia',
      venueId: 'v1',
      startDate: new Date(dates[0].date),
      frequency: 'weekly',
      occurrenceCount: 2,
      capacity: 100,
      basePrice: 300,
    });
    expect(events.map((e) => [e.status, String(e.maxPrice)])).toEqual([
      [EventStatus.DRAFT, '300'],
      [EventStatus.DRAFT, '300'],
    ]);
  });

  it('sin regla de recurrencia, la serie y sus fechas toman la zona del recinto', async () => {
    const { service, events, prisma } = make();
    await service.createEventSeries('org1', {
      seriesName: 'Gira',
      description: '',
      venueId: 'v1',
      occurrences: dates,
    });
    expect(prisma.venue.findUnique).toHaveBeenCalledWith({
      where: { id: 'v1' },
      select: { timezone: true },
    });
    expect(events.map((e) => e.timezone)).toEqual(['America/Tijuana', 'America/Tijuana']);
  });

  it('la residencia usa la zona del recinto y conserva el reloj al cambiar el horario', async () => {
    const { service, events } = make();
    await service.createResidency('org1', {
      name: 'Residencia',
      venueId: 'v1',
      startDate: new Date('2026-03-08T04:00:00.000Z'), // 7-mar 20:00 en Tijuana
      frequency: 'weekly',
      occurrenceCount: 2,
      capacity: 100,
      basePrice: 300,
    });
    expect(events.map((e) => e.timezone)).toEqual(['America/Tijuana', 'America/Tijuana']);
    expect(events.map((e) => (e.startsAt as Date).toISOString())).toEqual([
      '2026-03-08T04:00:00.000Z',
      '2026-03-15T03:00:00.000Z',
    ]);
  });
});
