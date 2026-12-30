import { BadRequestException, ConflictException } from '@nestjs/common';
import { EventArtistRole, EventStatus } from '@prisma/client';
import { castKey } from '../../common/event-dates';
import { EventDatesService } from './event-dates.service';

const TZ = 'America/Mexico_City';
const FUTURE = new Date('2099-05-10T02:30:00.000Z'); // 9 de mayo, 20:30 en México

function dateRow(over: Record<string, unknown> = {}) {
  return {
    id: 'ev1',
    title: 'Mijares',
    venueId: 'v1',
    status: EventStatus.SCHEDULED,
    startsAt: FUTURE,
    endsAt: null,
    doorsAt: new Date('2099-05-10T01:00:00.000Z'),
    announceAt: null,
    publishAt: null,
    salesStartAt: new Date('2099-03-01T16:00:00.000Z'),
    salesEndAt: null,
    durationMinutes: null,
    timezone: TZ,
    metadata: { channels: { web: true } },
    seatMap: { id: 'm1' },
    offers: [
      {
        id: 'o1',
        name: 'VIP',
        basePrice: 2000,
        isAvailable: true,
        startDate: FUTURE,
        endDate: FUTURE,
      },
      {
        id: 'o2',
        name: 'General',
        basePrice: 500,
        isAvailable: true,
        startDate: FUTURE,
        endDate: FUTURE,
      },
    ],
    salePhases: [],
    _count: { orders: 0 },
    ...over,
  };
}

function setup(row = dateRow()) {
  const tx = {
    event: {
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    order: { count: jest.fn().mockResolvedValue(0) },
    ticket: { count: jest.fn().mockResolvedValue(0), deleteMany: jest.fn() },
    eventSeatMap: { deleteMany: jest.fn() },
    offer: { update: jest.fn() },
    salePhase: { update: jest.fn() },
    eventSeries: { create: jest.fn().mockResolvedValue({ id: 's9' }), update: jest.fn() },
    eventPromoterAccess: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const prisma = {
    eventSeries: {
      findFirst: jest.fn().mockResolvedValue({ id: 's1', name: 'Mijares', kind: 'SERIES' }),
    },
    event: {
      findFirst: jest.fn().mockResolvedValue(row),
      findMany: jest.fn().mockResolvedValue([]),
    },
    venue: {
      findMany: jest.fn(({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(
          [
            { id: 'v1', name: 'Auditorio', timezone: TZ, totalCapacity: 5000 },
            { id: 'v2', name: 'Arena Tijuana', timezone: 'America/Tijuana', totalCapacity: 900 },
          ].filter((v) => where.id.in.includes(v.id))
        )
      ),
    },
    venueLayout: { findFirst: jest.fn().mockResolvedValue(null) },
    ticket: { count: jest.fn().mockResolvedValue(0) },
    $transaction: jest.fn((fn: (db: typeof tx) => unknown) => fn(tx)),
  };
  let n = 0;
  const events = { cloneEvent: jest.fn(() => Promise.resolve({ id: `new${++n}` })) };
  const series = {
    getSeries: jest.fn().mockResolvedValue({ id: 's1' }),
    loadVenueCalendar: jest.fn().mockResolvedValue({ booked: [], blackouts: [] }),
  };
  const audit = { log: jest.fn() };
  const service = new EventDatesService(
    prisma as never,
    events as never,
    series as never,
    audit as never
  );
  return { service, prisma, tx, events, series, audit };
}

describe('addDates', () => {
  it('las fechas nuevas heredan los accesos de promotor vigentes del evento', async () => {
    const { service, tx } = setup();
    tx.eventPromoterAccess.findMany.mockResolvedValue([
      { userId: 'p1', createdById: 'adm' },
      { userId: 'p1', createdById: 'adm' },
      { userId: 'p2', createdById: null },
    ]);
    await service.addDates('org', 's1', {
      dates: [{ startLocal: '2099-06-01T20:30' }, { startLocal: '2099-06-02T20:30' }],
    });
    const where = tx.eventPromoterAccess.findMany.mock.calls[0][0].where;
    expect(where.revokedAt).toBeNull();
    expect(where.eventId).toEqual({ notIn: ['new1', 'new2'] });
    const data = tx.eventPromoterAccess.createMany.mock.calls[0][0].data;
    expect(data).toEqual([
      { eventId: 'new1', userId: 'p1', createdById: 'adm' },
      { eventId: 'new1', userId: 'p2', createdById: null },
      { eventId: 'new2', userId: 'p1', createdById: 'adm' },
      { eventId: 'new2', userId: 'p2', createdById: null },
    ]);
    expect(tx.eventPromoterAccess.createMany.mock.calls[0][0].skipDuplicates).toBe(true);
  });

  it('sin promotores con acceso no crea nada', async () => {
    const { service, tx } = setup();
    await service.addDates('org', 's1', { dates: [{ startLocal: '2099-06-01T20:30' }] });
    expect(tx.eventPromoterAccess.createMany).not.toHaveBeenCalled();
  });

  it('traer una fecha nueva a un evento archivado lo reactiva', async () => {
    const { service, prisma, tx } = setup();
    await service.addDates('org', 's1', { dates: [{ startLocal: '2099-06-01T20:30' }] });
    expect(tx.eventSeries.update).not.toHaveBeenCalled();
    prisma.eventSeries.findFirst.mockResolvedValue({
      id: 's1',
      name: 'Mijares',
      status: 'ARCHIVED',
    });
    await service.addDates('org', 's1', { dates: [{ startLocal: '2099-06-01T20:30' }] });
    expect(tx.eventSeries.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { status: 'ACTIVE' },
    });
  });

  it('copia la fecha de origen a cada día y recinto, en la hora local de cada uno', async () => {
    const { service, events } = setup();
    const result = await service.addDates('org', 's1', {
      dates: [
        { startLocal: '2099-06-01T20:30' },
        { startLocal: '2099-06-08T20:30', venueId: 'v2' },
      ],
    });
    expect(result.eventIds).toEqual(['new1', 'new2']);
    const calls = events.cloneEvent.mock.calls as unknown as [
      unknown,
      string,
      string,
      Record<string, unknown>,
    ][];
    expect(calls[0][3]).toMatchObject({
      startsAt: new Date('2099-06-02T02:30:00.000Z'),
      title: 'Mijares',
      seriesId: 's1',
    });
    expect(calls[0][3]).not.toHaveProperty('venueId');
    expect(calls[1][3]).toMatchObject({
      venueId: 'v2',
      totalCapacity: 900,
      timezone: 'America/Tijuana',
      startsAt: new Date('2099-06-09T03:30:00.000Z'),
    });
  });

  it('rechaza fechas pasadas, repetidas, imposibles o de un recinto ajeno', async () => {
    const { service, events } = setup();
    const add = (...dates: { startLocal?: string; venueId?: string }[]) =>
      service.addDates('org', 's1', { dates });
    await expect(add()).rejects.toThrow('al menos una');
    await expect(add({ startLocal: '2020-01-01T20:00' })).rejects.toThrow('ya pasó');
    await expect(add({ startLocal: '2099-02-30T20:00' })).rejects.toThrow('no existe');
    await expect(add({ startLocal: '2099-06-01T20:00', venueId: 'ajeno' })).rejects.toThrow(
      'recintos'
    );
    await expect(
      add({ startLocal: '2099-06-01T20:00' }, { startLocal: '2099-06-01T20:00' })
    ).rejects.toThrow('repetida');
    expect(events.cloneEvent).not.toHaveBeenCalled();
  });

  it('avisa si el recinto está ocupado y deja forzarlo', async () => {
    const { service, series, events } = setup();
    series.loadVenueCalendar.mockResolvedValue({
      booked: [
        {
          id: 'otro',
          title: 'Emmanuel',
          startsAt: new Date('2099-06-02T02:00:00.000Z'),
          endsAt: null,
          durationMinutes: 180,
        },
      ],
      blackouts: [],
    });
    const dates = [{ startLocal: '2099-06-01T20:30' }];
    await expect(service.addDates('org', 's1', { dates })).rejects.toThrow('Emmanuel');
    expect(events.cloneEvent).not.toHaveBeenCalled();
    await expect(service.addDates('org', 's1', { dates, force: true })).resolves.toMatchObject({
      added: 1,
    });
  });
});

describe('updateDate', () => {
  it('mover el día recorre puertas y venta, y solo toca esa fecha', async () => {
    const { service, tx } = setup();
    await service.updateDate('org', 's1', 'ev1', { startLocal: '2099-05-16T20:30' });
    const { where, data } = tx.event.update.mock.calls[0][0];
    expect(where).toEqual({ id: 'ev1' });
    expect(data.startsAt).toEqual(new Date('2099-05-17T02:30:00.000Z'));
    expect(data.doorsAt).toEqual(new Date('2099-05-17T01:00:00.000Z'));
    expect(data.salesStartAt).toEqual(new Date('2099-03-08T16:00:00.000Z'));
    expect(tx.ticket.deleteMany).not.toHaveBeenCalled();
  });

  it('con compras no mueve día ni recinto, pero sí precios y marca', async () => {
    const { service, prisma, tx } = setup(dateRow({ _count: { orders: 3 } }));
    prisma.ticket.count.mockResolvedValue(3);
    await expect(
      service.updateDate('org', 's1', 'ev1', { startLocal: '2099-05-16T20:30' })
    ).rejects.toThrow('Reprogramar');
    await expect(service.updateDate('org', 's1', 'ev1', { venueId: 'v2' })).rejects.toThrow(
      'recinto'
    );

    await service.updateDate('org', 's1', 'ev1', {
      zones: [{ offerId: 'o1', basePrice: 2500 }],
      mark: 'ULTIMA',
      hidden: true,
    });
    const { data } = tx.event.update.mock.calls[0][0];
    expect(Number(data.maxPrice)).toBe(2500);
    expect(Number(data.minPrice)).toBe(500);
    expect(data.startsAt).toEqual(FUTURE);
    expect(data.metadata).toEqual({
      channels: { web: true },
      dateMark: 'ULTIMA',
      visibility: 'hidden',
    });
    expect(tx.offer.update).toHaveBeenCalledTimes(1);
  });

  it('solo con enlace: fuera de la cartelera pero a la venta con su liga, y de vuelta', async () => {
    const { service, tx } = setup();
    await service.updateDate('org', 's1', 'ev1', { hidden: true, linkOnly: true });
    expect(tx.event.update.mock.calls[0][0].data.metadata).toMatchObject({
      visibility: 'unlisted',
    });

    // Apagar «solo con enlace» sin tocar la cartelera la deja oculta del todo.
    const oculta = setup(dateRow({ metadata: { visibility: 'unlisted' } }));
    await oculta.service.updateDate('org', 's1', 'ev1', { linkOnly: false });
    expect(oculta.tx.event.update.mock.calls[0][0].data.metadata).toMatchObject({
      visibility: 'hidden',
    });

    // Volver a la cartelera quita la marca aunque llegue `linkOnly`.
    const publica = setup(dateRow({ metadata: { visibility: 'unlisted' } }));
    await publica.service.updateDate('org', 's1', 'ev1', { hidden: false, linkOnly: true });
    expect(publica.tx.event.update.mock.calls[0][0].data.metadata).not.toHaveProperty('visibility');
  });

  it('cambiar de recinto conserva la hora de pared y regresa a borrador sin el plano viejo', async () => {
    const { service, tx } = setup();
    await service.updateDate('org', 's1', 'ev1', { venueId: 'v2' });
    const { data } = tx.event.update.mock.calls[0][0];
    expect(data).toMatchObject({
      venueId: 'v2',
      totalCapacity: 900,
      timezone: 'America/Tijuana',
      status: EventStatus.DRAFT,
      startsAt: new Date('2099-05-10T03:30:00.000Z'),
    });
    // Sus zonas son nuevas: no se vende hasta que alguien revise los precios.
    expect(data.metadata).toMatchObject({ visibility: 'hidden' });
    expect(tx.eventSeatMap.deleteMany).toHaveBeenCalledWith({ where: { eventId: 'ev1' } });
  });

  it('si alguien aparta durante el cambio de recinto, no borra nada', async () => {
    const { service, tx } = setup();
    tx.ticket.count.mockResolvedValue(1);
    await expect(service.updateDate('org', 's1', 'ev1', { venueId: 'v2' })).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(tx.ticket.deleteMany).not.toHaveBeenCalled();
  });

  it('valida precios, marcas y horas', async () => {
    const { service } = setup();
    const edit = (patch: object) => service.updateDate('org', 's1', 'ev1', patch);
    await expect(edit({ zones: [{ offerId: 'o1', basePrice: 0 }] })).rejects.toThrow('VIP');
    await expect(edit({ zones: [{ offerId: 'x', basePrice: 10 }] })).rejects.toThrow('zonas');
    await expect(edit({ mark: 'AGOTADO' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(edit({ doorsLocal: '2099-05-09T21:00' })).rejects.toThrow('puertas');
  });
});

describe('cartel: otra combinación de artistas es otro evento', () => {
  const cast = (...ids: string[]) =>
    ids.map((artistId) => ({
      artistId,
      role: EventArtistRole.HEADLINER,
      artist: { name: artistId },
    }));

  it('el orden no importa y los abridores no cuentan', () => {
    expect(castKey(cast('lucero', 'mijares'))).toBe(castKey(cast('mijares', 'lucero')));
    expect(castKey([...cast('mijares'), { artistId: 'x', role: EventArtistRole.SUPPORT }])).toBe(
      castKey(cast('mijares'))
    );
    expect(castKey(cast('lucero', 'mijares'))).not.toBe(castKey(cast('mijares')));
  });

  it('attach no mezcla «Lucero y Mijares» con «Mijares»', async () => {
    const { service, prisma, tx } = setup();
    prisma.event.findMany
      .mockResolvedValueOnce([
        { id: 'e2', title: 'Lucero y Mijares', seriesId: null, artists: cast('Lucero', 'Mijares') },
      ])
      .mockResolvedValueOnce([
        { id: 'ev1', title: 'Mijares', seriesId: 's1', artists: cast('Mijares') },
      ]);
    await expect(service.attach('org', 's1', ['e2'])).rejects.toThrow('Lucero y Mijares');
    expect(tx.event.updateMany).not.toHaveBeenCalled();
  });

  it('attach junta el mismo cartel', async () => {
    const { service, prisma, tx } = setup();
    prisma.event.findMany
      .mockResolvedValueOnce([
        { id: 'e2', title: 'Mijares en vivo', seriesId: null, artists: cast('Mijares') },
      ])
      .mockResolvedValueOnce([
        { id: 'ev1', title: 'Mijares', seriesId: 's1', artists: cast('Mijares') },
      ]);
    await service.attach('org', 's1', ['e2']);
    expect(tx.event.updateMany).toHaveBeenCalled();
  });

  it('candidates propone solo el mismo cartel', async () => {
    const { service, prisma } = setup();
    const loose = (id: string, title: string, artists: ReturnType<typeof cast>) => ({
      id,
      title,
      artists,
      startsAt: FUTURE,
    });
    prisma.event.findMany
      .mockResolvedValueOnce([{ artists: cast('Mijares') }])
      .mockResolvedValueOnce([
        loose('a', 'Mijares sinfónico', cast('Mijares')),
        loose('b', 'Lucero y Mijares', cast('Lucero', 'Mijares')),
        loose('c', 'MIJARES', []),
      ]);
    const rows = await service.candidates('org', 's1');
    expect(rows.map((r) => r.id)).toEqual(['a', 'c']);
  });
});

describe('removeDraft y fromEvent', () => {
  it('solo quita borradores sin compras', async () => {
    const published = setup();
    await expect(published.service.removeDraft('org', 's1', 'ev1')).rejects.toThrow('se cancela');
    const draft = setup(dateRow({ status: EventStatus.DRAFT }));
    await draft.service.removeDraft('org', 's1', 'ev1');
    expect(draft.tx.event.deleteMany).toHaveBeenCalled();
    const sold = setup(dateRow({ status: EventStatus.DRAFT, _count: { orders: 1 } }));
    await expect(sold.service.removeDraft('org', 's1', 'ev1')).rejects.toThrow('se cancela');
  });

  it('fromEvent regresa el mismo evento si ya tiene fechas', async () => {
    const { service, prisma } = setup(dateRow({ seriesId: 's1' }));
    await expect(service.fromEvent('org', 'ev1')).resolves.toEqual({
      seriesId: 's1',
      created: false,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
