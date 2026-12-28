import { ConflictException, BadRequestException } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';

/**
 * Regla única de ventas (20-12-2026): venta = COMPLETED o PARTIALLY_REFUNDED; neto = bruto − comisión (la guardada
 * en cada orden, también si es 0) − reembolsos de ESAS órdenes. Antes «Neto al promotor» salía igual al bruto con
 * comisión $0 porque solo se multiplicaba por la tasa de la organización.
 */
const SOLD = { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] };

function order(over: Record<string, unknown> = {}) {
  return {
    totalAmount: '1000',
    commissionAmount: '0',
    items: [{ quantity: 2 }],
    refunds: [],
    event: { id: 'e1', title: 'Concierto' },
    ...over,
  };
}

function build(orders: unknown[], commissionRate = 0) {
  const prisma = {
    organization: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'org',
        name: 'Demo',
        currency: 'MXN',
        commissionRate,
        events: [],
      }),
    },
    event: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'e1',
        title: 'Concierto',
        status: 'SCHEDULED',
        startsAt: new Date('2027-01-10T02:00:00Z'),
        currency: 'MXN',
        venue: null,
        offers: [],
        organization: { commissionRate },
      }),
    },
    order: {
      findMany: jest.fn().mockResolvedValue(orders),
      count: jest.fn().mockResolvedValue(orders.length),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    ticket: { count: jest.fn().mockResolvedValue(10) },
    fraudFlag: { count: jest.fn().mockResolvedValue(0) },
    refund: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    user: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    promoterPayout: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest
        .fn()
        .mockImplementation(({ where }) => Promise.resolve({ count: where.id.in.length })),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data })),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma, service: new AnalyticsService(prisma as never) };
}

describe('AnalyticsService.getPromoterDashboard', () => {
  it('con comisión guardada el neto ya no es igual al bruto aunque la tasa de la organización sea 0', async () => {
    const { prisma, service } = build([order({ totalAmount: '1000', commissionAmount: '150' })]);

    const { metrics } = await service.getPromoterDashboard('org', 'MONTH');

    expect(metrics.totalRevenue).toBe(1000);
    expect(metrics.commission).toBe(150);
    expect(metrics.netRevenue).toBe(850);
    expect(metrics.netRevenue).not.toBe(metrics.totalRevenue);
    for (const call of prisma.order.findMany.mock.calls) {
      expect(call[0].where.status).toEqual(SOLD);
    }
  });

  it('una comisión guardada de 0 es 0: la tasa actual de la organización no la reemplaza', async () => {
    const { service } = build([order({ totalAmount: '1000', commissionAmount: '0' })], 0.12);
    const { metrics } = await service.getPromoterDashboard('org', 'MONTH');
    expect(metrics.commission).toBe(0);
    expect(metrics.netRevenue).toBe(1000);
  });

  it('orden con reembolso parcial: entra completa al bruto y el reembolso se resta una vez', async () => {
    const { service } = build([
      order({ totalAmount: '1740.96', commissionAmount: '0', refunds: [{ amount: '500' }] }),
    ]);
    const { metrics } = await service.getPromoterDashboard('org', 'MONTH');
    expect(metrics.totalOrders).toBe(1);
    expect(metrics.totalRevenue).toBe(1740.96);
    expect(metrics.refunds).toBe(500);
    expect(metrics.netRevenue).toBe(1240.96);
  });
});

describe('AnalyticsService.getEventDashboard', () => {
  it('neto del evento = bruto − comisión guardada − reembolsos de sus órdenes vendidas', async () => {
    const { prisma, service } = build([
      order({ totalAmount: '1000', commissionAmount: '100', refunds: [{ amount: '200' }] }),
      order({ totalAmount: '500', commissionAmount: '0' }),
    ]);

    const result = await service.getEventDashboard('e1');

    expect(result.revenue).toMatchObject({
      gross: 1500,
      commission: 100,
      refunds: 200,
      net: 1200,
    });
    expect(prisma.order.count.mock.calls[0][0].where.status).toEqual(SOLD);
    expect(prisma.order.findMany.mock.calls[0][0].where.status).toEqual(SOLD);
  });
});

/**
 * Liquidación = dinero que se paga: regla de flujo de caja (`common/sales.ts`). Cuenta lo COBRADO en el mes aunque hoy
 * la orden esté reembolsada y resta los reembolsos PROCESADOS en el mes, de cualquier orden. Parte del boleto, no del
 * total con cargos e IVA; no incluye reventa; no se genera dos veces ni antes de que acabe el mes.
 */
describe('AnalyticsService.generateSettlementReport', () => {
  const DEC_2026_CLOSED = new Date('2027-01-05T18:00:00Z');

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(DEC_2026_CLOSED);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** Orden con boleto de 1,000, cargos e IVA por 160 y comisión de 100. */
  const paid = (over: Record<string, unknown> = {}) => ({
    status: 'COMPLETED',
    channel: 'WEB',
    totalAmount: '1160',
    discountAmount: '0',
    commissionAmount: '100',
    items: [{ quantity: 2, subtotal: '1000' }],
    event: { id: 'e1', title: 'Concierto' },
    refunds: [],
    ...over,
  });

  it('cuenta lo cobrado en el mes aunque hoy esté reembolsado y resta los reembolsos procesados en el mes, de cualquier orden', async () => {
    const refundedNow = paid({
      status: 'REFUNDED',
      totalAmount: '580',
      commissionAmount: '50',
      items: [{ quantity: 1, subtotal: '500' }],
    });
    const { prisma, service } = build([paid(), refundedNow]);
    prisma.refund.findMany.mockResolvedValue([
      // Reembolso total de una orden cobrada este mes.
      { amount: '580', order: refundedNow },
      // Reembolso parcial de una orden de noviembre, procesado en diciembre.
      { amount: '232', order: paid() },
    ]);

    const report = await service.generateSettlementReport('org', 12, 2026);

    const orderWhere = prisma.order.findMany.mock.calls[0][0].where;
    // Cobradas con boletos emitidos, aunque hoy estén reembolsadas; PENDING_REFUND nunca emitió boletos.
    expect(orderWhere.status).toEqual({ in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] });
    expect(report.summary).toMatchObject({
      grossRevenue: 1500,
      refunds: 700,
      commission: 150,
      netAmount: 650,
    });
    const created = prisma.promoterPayout.create.mock.calls[0][0].data;
    expect(Number(created.grossRevenue)).toBe(1500);
    expect(Number(created.commission)).toBe(150);
    expect(Number(created.netAmount)).toBe(650);
  });

  it('los reembolsos se buscan por el día en que se procesaron, sin mirar la edad de su orden ni los de órdenes que nunca se liquidaron', async () => {
    const { prisma, service } = build([paid()]);

    await service.generateSettlementReport('org', 12, 2026);

    const where = prisma.refund.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('COMPLETED');
    expect(where.OR).toEqual([
      { processedAt: { gte: expect.any(Date), lte: expect.any(Date) } },
      { processedAt: null, requestedAt: { gte: expect.any(Date), lte: expect.any(Date) } },
    ]);
    expect(where.order.organizationId).toBe('org');
    // Solo órdenes que pudieron entrar a una liquidación: el reembolso de una PENDING_REFUND no se resta.
    expect(where.order.status).toEqual({ in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] });
    expect(where.order.completedAt).toBeUndefined();
    expect(where.order.createdAt).toBeUndefined();
  });

  it('el pago del promotor parte del boleto: sin cargos de servicio ni IVA del comprador', async () => {
    const { service } = build([paid({ commissionAmount: '100' })], 0.1);
    const report = await service.generateSettlementReport('org', 12, 2026);
    expect(report.summary).toMatchObject({
      grossRevenue: 1000,
      commission: 100,
      refunds: 0,
      netAmount: 900,
    });
  });

  it('manda la comisión guardada en la orden, también si es 0: la tasa de hoy de la organización no entra', async () => {
    const { service } = build([paid({ commissionAmount: '0' })], 0.1);
    const report = await service.generateSettlementReport('org', 12, 2026);
    expect(report.summary).toMatchObject({ commission: 0, netAmount: 1000 });
  });

  it('de un reembolso con cargos solo resta la parte del boleto', async () => {
    const order = paid();
    const { prisma, service } = build([order]);
    prisma.refund.findMany.mockResolvedValue([{ amount: '580', order }]);
    const report = await service.generateSettlementReport('org', 12, 2026);
    expect(report.summary.refunds).toBe(500);
    expect(report.summary.netAmount).toBe(1000 - 100 - 500);
  });

  it('la reventa y las cortesías no entran: ese dinero ya se pagó al vendedor o no hubo cobro', async () => {
    const { prisma, service } = build([paid()]);
    await service.generateSettlementReport('org', 12, 2026);
    expect(prisma.order.findMany.mock.calls[0][0].where.channel).toEqual({
      notIn: ['RESALE', 'COURTESY'],
    });
    expect(prisma.refund.findMany.mock.calls[0][0].where.order.channel).toEqual({
      notIn: ['RESALE', 'COURTESY'],
    });
  });

  it('el mes es de México y su último día entra completo', async () => {
    const { prisma, service } = build([paid()]);
    const report = await service.generateSettlementReport('org', 12, 2026);
    const range = prisma.order.findMany.mock.calls[0][0].where.OR[0].completedAt;
    expect(range.gte.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(range.lte.toISOString()).toBe('2027-01-01T05:59:59.999Z');
    const created = prisma.promoterPayout.create.mock.calls[0][0].data;
    expect(created.periodStart.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(created.periodEnd.toISOString()).toBe('2027-01-01T05:59:59.999Z');
    expect(report.period).toBe('12/2026');
  });

  it('no liquida un mes que todavía no termina', async () => {
    jest.setSystemTime(new Date('2026-12-20T18:00:00Z'));
    const { prisma, service } = build([paid()]);
    await expect(service.generateSettlementReport('org', 12, 2026)).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(prisma.promoterPayout.create).not.toHaveBeenCalled();
  });

  it('rechaza mes o año imposibles', async () => {
    const { prisma, service } = build([paid()]);
    await expect(service.generateSettlementReport('org', 13, 2026)).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(
      service.generateSettlementReport('org', 'x' as unknown as number, 2026)
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.promoterPayout.create).not.toHaveBeenCalled();
  });

  it('con una liquidación vigente que se traslapa con el periodo responde 409 y no crea otra', async () => {
    const { prisma, service } = build([paid()]);
    prisma.promoterPayout.findFirst.mockResolvedValue({ id: 'p0', status: 'PENDING' });

    await expect(service.generateSettlementReport('org', 12, 2026)).rejects.toBeInstanceOf(
      ConflictException
    );

    expect(prisma.promoterPayout.create).not.toHaveBeenCalled();
    const where = prisma.promoterPayout.findFirst.mock.calls[0][0].where;
    expect(where.organizationId).toBe('org');
    // Una liquidación cancelada o fallida (no se pagó) no bloquea el mes.
    expect(where.status).toEqual({ notIn: ['CANCELLED', 'FAILED'] });
    expect(where.periodStart.lte.toISOString()).toBe('2027-01-01T05:59:59.999Z');
    expect(where.periodEnd.gte.toISOString()).toBe('2026-12-01T06:00:00.000Z');
  });

  it('corre en una transacción serializable y un choque entre dos llamadas simultáneas también es 409', async () => {
    const { prisma, service } = build([paid()]);
    await service.generateSettlementReport('org', 12, 2026);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable',
      // Lee todo un mes de órdenes: con el tope de 5 s de Prisma se caía a mitad de camino.
      timeout: 60_000,
    });

    prisma.$transaction.mockRejectedValueOnce(
      Object.assign(new Error('write conflict'), { code: 'P2034' })
    );
    await expect(service.generateSettlementReport('org', 12, 2026)).rejects.toBeInstanceOf(
      ConflictException
    );
  });
});

/**
 * Un neto negativo (reembolsos mayores que las ventas del mes) no se paga ni se pierde: la siguiente liquidación lo
 * arrastra y lo resta, una sola vez. `PromoterPayout` no tiene notas ni metadatos: el saldo aplicado queda COMPLETED
 * (sigue ocupando su periodo, a diferencia de CANCELLED), con `referenceId` que apunta a la liquidación que lo absorbió.
 */
describe('AnalyticsService.generateSettlementReport · saldo en contra', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2027-02-05T18:00:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const paid = (over: Record<string, unknown> = {}) => ({
    status: 'COMPLETED',
    channel: 'WEB',
    totalAmount: '1160',
    discountAmount: '0',
    commissionAmount: '100',
    items: [{ quantity: 2, subtotal: '1000' }],
    event: { id: 'e1', title: 'Concierto' },
    ...over,
  });
  const debt = (id: string, net: string) => ({
    id,
    netAmount: net,
    periodStart: new Date('2026-12-01T06:00:00Z'),
    periodEnd: new Date('2027-01-01T05:59:59.999Z'),
  });

  it('suma al neto nuevo los saldos en contra pendientes de periodos anteriores, en la misma transacción', async () => {
    const { prisma, service } = build([paid()]);
    prisma.promoterPayout.findMany.mockResolvedValue([
      debt('old1', '-250.50'),
      debt('old2', '-49.50'),
    ]);

    const report = await service.generateSettlementReport('org', 1, 2027);

    const find = prisma.promoterPayout.findMany.mock.calls[0][0];
    expect(find.where).toMatchObject({
      organizationId: 'org',
      status: 'PENDING',
      netAmount: { lt: 0 },
    });
    expect(find.where.periodEnd.lt.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    // 1,000 − 100 de comisión = 900 del mes, menos 300 que se debían.
    expect(report.summary).toMatchObject({ netAmount: 600, periodNet: 900, carriedBalance: -300 });
    const created = prisma.promoterPayout.create.mock.calls[0][0].data;
    expect(Number(created.netAmount)).toBe(600);
    expect(created.lines.create).toEqual([
      expect.objectContaining({ concept: 'CARRYOVER', amount: expect.anything() }),
      expect.objectContaining({ concept: 'CARRYOVER', amount: expect.anything() }),
    ]);
    expect(
      created.lines.create.map((l: { amount: { toString(): string } }) => Number(l.amount))
    ).toEqual([-250.5, -49.5]);
  });

  it('marca cada saldo como aplicado una sola vez: COMPLETED con referencia a la liquidación nueva', async () => {
    const { prisma, service } = build([paid()]);
    prisma.promoterPayout.findMany.mockResolvedValue([debt('old1', '-250.50')]);

    await service.generateSettlementReport('org', 1, 2027);

    const call = prisma.promoterPayout.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: { in: ['old1'] }, status: 'PENDING' });
    expect(call.data).toMatchObject({ status: 'COMPLETED', referenceId: 'ARRASTRADO:p1' });
    expect(call.data.processedAt).toBeInstanceOf(Date);
  });

  it('si otro proceso ya aplicó el saldo, 409 y no queda liquidación a medias', async () => {
    const { prisma, service } = build([paid()]);
    prisma.promoterPayout.findMany.mockResolvedValue([debt('old1', '-250.50')]);
    prisma.promoterPayout.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.generateSettlementReport('org', 1, 2027)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it('sin saldos en contra no toca ninguna otra liquidación', async () => {
    const { prisma, service } = build([paid()]);
    const report = await service.generateSettlementReport('org', 1, 2027);
    expect(prisma.promoterPayout.updateMany).not.toHaveBeenCalled();
    expect(report.summary).toMatchObject({ netAmount: 900, carriedBalance: 0 });
  });

  it('un neto negativo se guarda tal cual (PENDING) para arrastrarse; no se oculta ni se vuelve cero', async () => {
    const order = paid({ commissionAmount: '0' });
    const { prisma, service } = build([
      paid({
        items: [{ quantity: 1, subtotal: '100' }],
        totalAmount: '116',
        commissionAmount: '0',
      }),
    ]);
    prisma.refund.findMany.mockResolvedValue([{ amount: '1160', order }]);

    const report = await service.generateSettlementReport('org', 1, 2027);

    expect(report.summary.netAmount).toBe(-900);
    const created = prisma.promoterPayout.create.mock.calls[0][0].data;
    expect(Number(created.netAmount)).toBe(-900);
    expect(created.status).toBe('PENDING');
  });
});

describe('AnalyticsService · días en hora de México y una sola fecha de venta', () => {
  // 20:30 del sábado 19 de diciembre en México (ya es domingo 20 en UTC).
  const NOW = new Date('2026-12-20T02:30:00Z');
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const startOf = (call: { where: { OR: { completedAt: { gte: Date } }[] } }) =>
    call.where.OR[0].completedAt.gte.toISOString();

  it('«hoy» empieza a las 00:00 de México y la fecha de venta es el pago (la creación solo si falta)', async () => {
    const { prisma, service } = build([order()]);
    await service.getPromoterDashboard('org', 'DAY');
    const call = prisma.order.findMany.mock.calls[0][0];
    expect(startOf(call)).toBe('2026-12-19T06:00:00.000Z');
    expect(call.where.OR[1]).toEqual({
      completedAt: null,
      createdAt: { gte: new Date('2026-12-19T06:00:00.000Z') },
    });
    expect(call.where.createdAt).toBeUndefined();
  });

  it('la semana empieza el domingo y el mes el día 1, ambos a las 00:00 de México', async () => {
    const week = build([order()]);
    await week.service.getPromoterDashboard('org', 'WEEK');
    expect(startOf(week.prisma.order.findMany.mock.calls[0][0])).toBe('2026-12-13T06:00:00.000Z');
    const month = build([order()]);
    await month.service.getPromoterDashboard('org', 'MONTH');
    expect(startOf(month.prisma.order.findMany.mock.calls[0][0])).toBe('2026-12-01T06:00:00.000Z');
  });

  it.each([
    ['7d', '2026-12-13T06:00:00.000Z'],
    ['30d', '2026-11-20T06:00:00.000Z'],
    ['90d', '2026-09-21T06:00:00.000Z'],
  ] as const)(
    'los últimos %s cuentan hoy y empiezan a las 00:00 de México',
    async (periodo, desde) => {
      const { prisma, service } = build([order()]);
      const r = await service.getPromoterDashboard('org', periodo);
      expect(startOf(prisma.order.findMany.mock.calls[0][0])).toBe(desde);
      expect(r.period).toBe(periodo);
    }
  );

  it('los mejores eventos usan la misma fecha de venta', async () => {
    const { prisma, service } = build([order()]);
    await service.getPromoterDashboard('org', 'MONTH');
    const topEventsCall = prisma.order.findMany.mock.calls[1][0];
    expect(topEventsCall.where.OR).toBeDefined();
    expect(topEventsCall.where.createdAt).toBeUndefined();
  });
});

describe('AnalyticsService · clientes y mejores eventos', () => {
  it('cuentan las órdenes vendidas', async () => {
    const { prisma, service } = build([order()]);
    await service.getCustomerAnalytics('org');
    expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual(SOLD);
    expect(prisma.user.count.mock.calls[0][0].where.orders.some.status).toEqual(SOLD);
    expect(prisma.user.findMany.mock.calls[0][0].where.orders.some.status).toEqual(SOLD);
    expect(prisma.user.findMany.mock.calls[0][0].select.orders.where.status).toEqual(SOLD);
  });
});
