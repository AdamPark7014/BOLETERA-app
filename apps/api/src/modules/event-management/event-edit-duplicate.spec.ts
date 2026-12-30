import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EventCategory, EventStatus, SalePhaseStatus } from '@prisma/client';
import { hasDocumentedRefundTerms } from './event-publish-validation';
import { EventManagementService } from './event-management.service';

function makePrisma() {
  const event = {
    id: 'ev1',
    organizationId: 'org1',
    title: 'Concierto',
    description: 'Noche',
    image: 'https://img/a.jpg',
    bannerImage: null,
    startsAt: new Date('2026-12-20T02:00:00.000Z'),
    endsAt: null,
    doorsAt: new Date('2026-12-20T01:00:00.000Z'),
    venueId: 'v1',
    category: EventCategory.MUSIC,
    rating: 'PG',
    salesStartAt: new Date('2026-12-01T16:00:00.000Z'),
    salesEndAt: new Date('2026-12-20T01:30:00.000Z'),
    totalCapacity: 100,
    allowResale: true,
    transferAllowed: true,
    refundable: true,
    nonTransferable: false,
    holdExpiration: 900,
    enableDynamic: false,
    surgeThreshold: 0.8,
    surgePriceMultiplier: 1.25,
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    minPrice: 100,
    maxPrice: 100,
    genre: null,
    status: EventStatus.DRAFT,
    metadata: { eventKind: 'single', channels: { web: { enabled: true, allocation: 100 } } },
    offers: [
      {
        name: 'General',
        zone: 'GA',
        description: null,
        basePrice: 100,
        fees: 0,
        currency: 'MXN',
        totalQuantity: 100,
        remainingQuantity: 100,
        soldQuantity: 0,
        holdQuantity: 0,
        minPerOrder: 1,
        maxPerOrder: 8,
        minAge: null,
        restrictedCards: [] as string[],
        startDate: new Date('2026-12-20T02:00:00.000Z'),
        endDate: new Date('2026-12-20T02:00:00.000Z'),
        isAvailable: true,
      },
    ],
    salePhases: [
      {
        name: 'Público',
        kind: 'PUBLIC',
        code: null,
        startsAt: new Date('2026-12-01T16:00:00.000Z'),
        endsAt: new Date('2026-12-20T01:30:00.000Z'),
        status: SalePhaseStatus.SCHEDULED,
        channels: [],
        allocationPercent: null,
        maxPerOrder: null,
        discountPercent: null,
        priority: 100,
        notes: null,
      },
    ],
    artists: [{ eventId: 'ev1', artistId: 'a1', role: 'HEADLINER', sortOrder: 0 }],
    buyerTypes: [] as unknown[],
    venue: { id: 'v1', name: 'Foro' },
  };

  const prisma = {
    event: {
      findFirst: jest.fn().mockResolvedValue(event),
      update: jest
        .fn()
        .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({ ...event, ...data, id: 'ev1' })
        ),
      create: jest.fn(),
    },
    venue: {
      findFirst: jest.fn().mockResolvedValue({ id: 'v1' }),
    },
    venueLayout: {
      findFirst: jest.fn().mockResolvedValue({
        sections: [
          { id: 'z1', slug: 'mesas', name: 'Mesas', _count: { seats: 80 } },
          {
            id: 'z2',
            slug: 'pista',
            name: 'Pista',
            metadata: { capacity: 40 },
            _count: { seats: 0 },
          },
        ],
      }),
    },
    order: { count: jest.fn().mockResolvedValue(0) },
    ticket: { count: jest.fn().mockResolvedValue(0) },
    eventSeatMap: { count: jest.fn().mockResolvedValue(0) },
    offer: { create: jest.fn().mockResolvedValue({}) },
    salePhase: { create: jest.fn().mockResolvedValue({}) },
    auditEvent: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        auditEvent: prisma.auditEvent,
        event: {
          findUniqueOrThrow: prisma.event.findFirst,
          update: prisma.event.update,
          create: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({
              id: 'ev2',
              ...data,
              status: EventStatus.DRAFT,
              venue: { id: 'v1', name: 'Foro' },
            })
          ),
        },
        offer: { create: jest.fn().mockResolvedValue({}) },
        salePhase: { create: jest.fn().mockResolvedValue({}) },
        eventArtist: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      return fn(tx);
    }),
  };

  return { prisma, event };
}

describe('EventManagementService.updateEvent / duplicateEvent', () => {
  it('repetir un evento del historial importado no arrastra su cierre ni sus zonas apagadas', async () => {
    const { prisma, event } = makePrisma();
    prisma.event.findFirst.mockResolvedValue({
      ...event,
      status: EventStatus.COMPLETED,
      metadata: { visibility: 'hidden', posterAspect: '3/4', historial: { vendidos: 80 } },
      offers: [{ ...event.offers[0], id: 'o1', isAvailable: false, soldQuantity: 80 }],
    });
    const tx = {
      event: { create: jest.fn().mockResolvedValue({ id: 'ev2' }) },
      offer: { create: jest.fn().mockResolvedValue({ id: 'o2' }) },
      salePhase: { create: jest.fn() },
      eventArtist: { createMany: jest.fn() },
    };
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await service.cloneEvent(tx as never, 'org1', 'ev1', {
      startsAt: new Date('2099-01-01T02:00:00.000Z'),
      title: 'Concierto',
    });
    const meta = tx.event.create.mock.calls[0][0].data.metadata;
    expect(meta).not.toHaveProperty('historial');
    expect(meta).not.toHaveProperty('visibility');
    expect(meta.posterAspect).toBe('3/4');
    expect(tx.offer.create.mock.calls[0][0].data).toMatchObject({
      isAvailable: true,
      soldQuantity: 0,
    });
  });

  // 25-12-2026: cambiar de recinto desde /edit dejaba la fecha a la venta con el plano y las butacas del recinto viejo.
  describe('updateEvent no cambia el recinto de una fecha que ya tiene plano o lugares tomados', () => {
    /** `lugares` es el estado de los boletos que ya no están libres. */
    const intenta = async (lugares: string[], planos = 0, venueId = 'v2') => {
      const { prisma } = makePrisma();
      prisma.venue.findFirst.mockResolvedValue({ id: venueId });
      prisma.eventSeatMap.count.mockResolvedValue(planos);
      prisma.ticket.count.mockImplementation(
        ({ where }: { where: { status: string | { notIn?: string[]; not?: string } } }) => {
          const pide = where.status;
          const cuenta = (status: string) =>
            typeof pide === 'string'
              ? status === pide
              : !(pide.notIn ?? []).includes(status) && status !== pide.not;
          return Promise.resolve(lugares.filter(cuenta).length);
        }
      );
      const service = new EventManagementService(prisma as never, {} as never, {} as never);
      const result = service.updateEvent('org1', 'ev1', { venueId });
      return { prisma, result };
    };

    // El panel cambia por «Alguien más cambió esto» cualquier mensaje de más de 160 (admin/lib/errors.ts).
    it.each([
      ['con plano publicado', [], 1, /«Administrar fechas».*«Editar»/],
      ['con un lugar bloqueado', ['BLOCKED'], 0, /«Administrar fechas».*«Editar»/],
      ['con un lugar vendido', ['SOLD'], 0, /en las fechas/],
      ['con un lugar apartado', ['HELD'], 0, /apartados, suéltalos o espera/],
    ])('%s: 409 que se lee y dice qué hacer', async (_caso, lugares, planos, dice) => {
      const { prisma, result } = await intenta(lugares as string[], planos as number);
      const error = (await result.catch((e: unknown) => e)) as ConflictException;
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toMatch(dice as RegExp);
      expect(error.message.length).toBeLessThanOrEqual(160);
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it('sin plano y con todo libre sí se cambia', async () => {
      const { prisma, result } = await intenta([], 0);
      await result;
      expect(prisma.event.update).toHaveBeenCalled();
    });

    it('guardar con el mismo recinto no se estorba', async () => {
      const { prisma, result } = await intenta(['SOLD', 'BLOCKED'], 1, 'v1');
      await result;
      expect(prisma.event.update).toHaveBeenCalled();
    });
  });

  it('updateEvent exige organización y evento', async () => {
    const { prisma } = makePrisma();
    prisma.event.findFirst.mockResolvedValue(null);
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await expect(service.updateEvent('org1', 'missing', { title: 'X' })).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it('updateEvent guarda título y políticas en metadata', async () => {
    const { prisma } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await service.updateEvent('org1', 'ev1', {
      title: 'Concierto remix',
      allowResale: false,
      policies: { resaleMaxPercent: 1.2, resaleDeadline: '2026-12-15' },
    });
    expect(prisma.event.update).toHaveBeenCalled();
    const data = prisma.event.update.mock.calls[0][0].data as {
      title: string;
      allowResale: boolean;
      metadata: { eventPolicies: { resaleMaxPercent: number } };
    };
    expect(data.title).toBe('Concierto remix');
    expect(data.allowResale).toBe(false);
    expect(data.metadata.eventPolicies.resaleMaxPercent).toBe(1.2);
  });

  it('updateEvent guarda, valida y quita las condiciones de reembolso', async () => {
    const { prisma } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    const guardado = (i: number) =>
      prisma.event.update.mock.calls[i][0].data.metadata as Record<string, unknown>;
    const texto = 'Se devuelve el boleto hasta 48 horas antes de la función.';
    await service.updateEvent('org1', 'ev1', { policies: { refundTerms: `  ${texto} ` } });
    expect(guardado(0).cancellationPolicy).toBe(texto);
    expect(guardado(0).eventPolicies).not.toHaveProperty('refundTerms');
    expect(hasDocumentedRefundTerms(guardado(0))).toBe(true);

    await service.updateEvent('org1', 'ev1', { policies: { refundTerms: '' } });
    expect(guardado(1)).not.toHaveProperty('cancellationPolicy');
    await expect(
      service.updateEvent('org1', 'ev1', { policies: { refundTerms: 'corto' } })
    ).rejects.toThrow('20 a 1,500');
    for (const malo of [0, false, {}, [texto]])
      await expect(
        service.updateEvent('org1', 'ev1', { policies: { refundTerms: malo as never } })
      ).rejects.toThrow('deben ser texto');
    expect(prisma.event.update).toHaveBeenCalledTimes(2);

    // Se guarda tal cual, como texto: quien lo pinta lo escapa.
    const etiquetas = '<b>Sin reembolso</b>,\nsalvo cancelación.';
    await service.updateEvent('org1', 'ev1', { policies: { refundTerms: `${etiquetas}\u0000` } });
    expect(guardado(2).cancellationPolicy).toBe(etiquetas);
  });

  it('cambiar las condiciones de reembolso deja quién, el antes y el después', async () => {
    const { prisma, event } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    const refundTerms = 'Se devuelve el boleto hasta 48 horas antes de la función.';
    await service.updateEvent(
      'org1',
      'ev1',
      { refundable: false, policies: { refundTerms } },
      'u1'
    );
    expect(prisma.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(prisma.auditEvent.create.mock.calls[0][0].data).toEqual({
      organizationId: 'org1',
      userId: 'u1',
      action: 'EVENT_REFUND_TERMS_CHANGE',
      entityType: 'Event',
      entityId: 'ev1',
      metadata: {
        before: { refundable: true, refundDeadline: null, refundTerms: null },
        after: { refundable: false, refundDeadline: null, refundTerms },
      },
    });

    // Guardar lo mismo, o cambiar otra cosa, no ensucia la bitácora.
    prisma.event.findFirst.mockResolvedValue({
      ...event,
      metadata: { ...event.metadata, cancellationPolicy: refundTerms },
    });
    await service.updateEvent('org1', 'ev1', { policies: { refundTerms } }, 'u1');
    await service.updateEvent('org1', 'ev1', { title: 'Otro nombre' }, 'u1');
    expect(prisma.auditEvent.create).toHaveBeenCalledTimes(1);

    // Quitarlas también queda, con el texto que había.
    await service.updateEvent('org1', 'ev1', { policies: { refundTerms: null } }, 'u1');
    expect(prisma.auditEvent.create.mock.calls[1][0].data.metadata).toMatchObject({
      before: { refundTerms },
      after: { refundTerms: null },
    });
  });

  it('updateEvent guarda las edades validadas y permite quitarlas', async () => {
    const { prisma } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await service.updateEvent('org1', 'ev1', { policies: { minAge: '18', ticketFromAge: 3 } });
    const saved = prisma.event.update.mock.calls[0][0].data as {
      metadata: { eventPolicies: { minAge: number | null; ticketFromAge: number | null } };
    };
    expect(saved.metadata.eventPolicies.minAge).toBe(18);
    expect(saved.metadata.eventPolicies.ticketFromAge).toBe(3);

    prisma.event.update.mockClear();
    await service.updateEvent('org1', 'ev1', { policies: { minAge: '' } });
    const cleared = prisma.event.update.mock.calls[0][0].data as {
      metadata: { eventPolicies: { minAge: number | null } };
    };
    expect(cleared.metadata.eventPolicies.minAge).toBeNull();

    await expect(
      service.updateEvent('org1', 'ev1', { policies: { ticketFromAge: 120 } })
    ).rejects.toThrow('0 a 99');
  });

  it('duplicateEvent crea borrador con fecha nueva', async () => {
    const { prisma } = makePrisma();
    prisma.event.findFirst
      .mockResolvedValueOnce(makePrisma().event)
      .mockResolvedValueOnce({ id: 'ev2', status: EventStatus.DRAFT });
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    const cloned = await service.duplicateEvent('org1', 'ev1', {
      startDate: '2027-01-10T02:00:00.000Z',
      title: 'Concierto (copia)',
    });
    expect(cloned?.id).toBe('ev2');
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('updateEvent rechaza ventana inválida', async () => {
    const { prisma } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await expect(
      service.updateEvent('org1', 'ev1', {
        salesStartAt: '2026-12-20T02:00:00.000Z',
        salesEndAt: '2026-12-01T16:00:00.000Z',
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('updateEvent no mueve el día ni el recinto si ya hay compras', async () => {
    const { prisma } = makePrisma();
    prisma.order.count.mockResolvedValue(2);
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await expect(
      service.updateEvent('org1', 'ev1', { startDate: '2026-12-21T02:00:00.000Z' })
    ).rejects.toThrow('Reprogramar');
    prisma.venue.findFirst.mockResolvedValue({ id: 'v2' });
    await expect(service.updateEvent('org1', 'ev1', { venueId: 'v2' })).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(prisma.event.update).not.toHaveBeenCalled();

    // Apartados vivos también cuentan, aunque no haya orden pagada.
    prisma.order.count.mockResolvedValue(0);
    prisma.ticket.count.mockResolvedValue(1);
    await expect(
      service.updateEvent('org1', 'ev1', { startDate: '2026-12-21T02:00:00.000Z' })
    ).rejects.toBeInstanceOf(ConflictException);

    // Mandar la misma fecha y el mismo recinto (el formulario completo) sí se guarda.
    prisma.venue.findFirst.mockResolvedValue({ id: 'v1' });
    await service.updateEvent('org1', 'ev1', {
      title: 'Concierto',
      startDate: '2026-12-20T02:00:00.000Z',
      venueId: 'v1',
    });
    expect(prisma.event.update).toHaveBeenCalled();
  });

  it('updateEvent sí mueve el día de un evento sin compras', async () => {
    const { prisma } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    await service.updateEvent('org1', 'ev1', {
      startDate: '2026-12-21T02:00:00.000Z',
      salesEndAt: '2026-12-21T01:30:00.000Z',
    });
    const data = prisma.event.update.mock.calls[0][0].data as { startsAt: Date };
    expect(data.startsAt.toISOString()).toBe('2026-12-21T02:00:00.000Z');
  });

  it('syncCapacityFromMap iguala el cupo a las butacas más los lugares de pie', async () => {
    const { prisma } = makePrisma();
    const service = new EventManagementService(prisma as never, {} as never, {} as never);
    const result = await service.syncCapacityFromMap('org1', 'ev1');
    expect(result.totalCapacity).toBe(120);
    expect(result.mapSeats).toBe(120);
    expect(prisma.event.update).toHaveBeenCalled();
  });
});
