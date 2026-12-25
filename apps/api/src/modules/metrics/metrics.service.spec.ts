import { MetricsService } from './metrics.service';

const NOW = new Date('2026-12-16T16:00:00Z'); // 10:00 en México
const DAY = 24 * 60 * 60 * 1000;

type Offer = { totalQuantity: number; soldQuantity: number; remainingQuantity?: number };

function event(id: string, title: string, startsAt: Date, offers: Offer[], createdAt?: Date) {
  return {
    id,
    title,
    status: 'SCHEDULED',
    startsAt,
    createdAt: createdAt ?? new Date(startsAt.getTime() - 60 * DAY),
    offers: offers.map((o) => ({ remainingQuantity: o.totalQuantity, ...o })),
    orders: [],
  };
}

function build(overrides: Record<string, unknown> = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const prisma: Record<string, any> = {
    organization: { findUnique: jest.fn().mockResolvedValue({ commissionRate: 0 }) },
    order: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    refund: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }) },
    event: { findMany: jest.fn().mockResolvedValue([]) },
    offer: { findMany: jest.fn().mockResolvedValue([]) },
    seatHold: { count: jest.fn().mockResolvedValue(0) },
    auditEvent: { findMany: jest.fn().mockResolvedValue([]) },
    ...overrides,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { prisma, service: new MetricsService(prisma as any) };
}

describe('MetricsService.executive', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('el neto resta la comisión de cada orden y los reembolsos, y el promedio es por orden', async () => {
    const completed = [
      {
        totalAmount: '1000',
        commissionAmount: '120',
        channel: 'WEB',
        completedAt: NOW,
        createdAt: NOW,
        items: [{ quantity: 2 }],
        refunds: [{ amount: '200' }],
      },
      {
        totalAmount: '3000',
        commissionAmount: '360',
        channel: 'TAQUILLA',
        completedAt: NOW,
        createdAt: NOW,
        items: [{ quantity: 4 }],
      },
    ];
    const { prisma, service } = build();
    prisma.order.findMany
      .mockResolvedValueOnce(completed) // periodo actual
      .mockResolvedValueOnce([]); // periodo previo
    prisma.order.count
      .mockResolvedValueOnce(2) // completadas, actual
      .mockResolvedValueOnce(0) // completadas, previo
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);

    const { kpis } = await service.executive({
      organizationId: 'org',
      from: new Date(NOW.getTime() - 7 * DAY).toISOString(),
      to: NOW.toISOString(),
    });

    expect(kpis.grossRevenue.value).toBe(4000);
    // 4,000 − 480 de comisión − 200 de reembolsos: ya no es idéntico al bruto con tasa de organización 0.
    expect(kpis.netRevenue.value).toBe(3320);
    expect(kpis.netRevenue.value).not.toBe(kpis.grossRevenue.value);
    // Promedio por orden (4,000 ÷ 2), la misma cuenta de «en promedio» de Reportes; no ÷ 6 boletos.
    expect(kpis.averageTicketPrice.value).toBe(2000);
    expect(kpis.averageTicketPrice.label).toBe('Promedio por orden');
    expect(kpis.ticketsSold.value).toBe(6);
    // Sin periodo previo no hay porcentaje que inventar.
    expect(kpis.grossRevenue.deltaPercent).toBeNull();
  });
});

describe('MetricsService.salesPace', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('vendidos sale del contador de ventas, no de aforo − disponibles', async () => {
    const { prisma, service } = build();
    // Datos sembrados: 344 «no disponibles» pero ninguna venta real.
    prisma.event.findMany.mockResolvedValue([
      event('e1', 'Stand-up', new Date(NOW.getTime() + 2 * DAY), [
        { totalQuantity: 1027, soldQuantity: 0, remainingQuantity: 683 },
      ]),
    ]);

    const pace = await service.salesPace({ organizationId: 'org' });

    expect(pace.events[0].ticketsSold).toBe(0);
    expect(pace.events[0].totalCapacity).toBe(1027);
    expect(pace.events[0].remainingCapacity).toBe(1027);
  });

  it('pide solo eventos por venir: uno que ya pasó no tiene ritmo que corregir', async () => {
    const { prisma, service } = build();
    await service.salesPace({
      organizationId: 'org',
      from: new Date(NOW.getTime() - 7 * DAY).toISOString(),
    });
    const where = prisma.event.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ in: ['SCHEDULED', 'LIVE'] });
    // Con 7 días de periodo el corte es «hace 6 h», no «hace 7 días».
    expect(where.startsAt.gte.getTime()).toBe(NOW.getTime() - 6 * 60 * 60 * 1000);
  });

  it('los días hasta el evento son de calendario en México', async () => {
    const { prisma, service } = build();
    prisma.event.findMany.mockResolvedValue([
      // 02:00 UTC del 17 = 20:00 del 16 en México → hoy.
      event('e1', 'Hoy por la noche', new Date('2026-12-17T02:00:00Z'), [
        { totalQuantity: 100, soldQuantity: 90 },
      ]),
      event('e2', 'Pasado mañana', new Date('2026-12-18T20:00:00Z'), [
        { totalQuantity: 100, soldQuantity: 90 },
      ]),
    ]);
    const pace = await service.salesPace({ organizationId: 'org' });
    expect(pace.events.map((e) => e.daysUntilEvent)).toEqual([0, 2]);
  });
});

describe('MetricsService.alerts', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('cuenta TODAS las críticas del ritmo, con el mismo criterio que la fila (sin tope de 5)', async () => {
    const { prisma, service } = build();
    const starts = new Date(NOW.getTime() + 3 * DAY);
    // Siete eventos sin una sola venta a tres días de empezar: todos críticos.
    prisma.event.findMany.mockResolvedValue(
      Array.from({ length: 7 }, (_, i) =>
        event(`e${i}`, `Evento ${i}`, starts, [{ totalQuantity: 500, soldQuantity: 0 }])
      )
    );

    const pace = await service.salesPace({ organizationId: 'org' });
    const alerts = await service.alerts({ organizationId: 'org' });

    const critical = pace.events.filter((e) => e.riskLevel === 'critical').length;
    expect(critical).toBe(7);
    expect(alerts.countsBySeverity.critical).toBe(critical);
    expect(alerts.alerts.filter((a) => a.severity === 'critical')).toHaveLength(critical);
  });
});

/**
 * Regla única de ventas (20-12-2026): venta = orden COMPLETED o PARTIALLY_REFUNDED; sus reembolsos COMPLETED
 * (sin importar el día en que se procesaron) son lo único que se resta; neto = bruto − comisión − esos reembolsos.
 */
const SOLD = { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] };

function sale(over: Record<string, unknown> = {}) {
  return {
    totalAmount: '1000',
    commissionAmount: '0',
    channel: 'WEB',
    completedAt: NOW,
    createdAt: NOW,
    items: [{ quantity: 1 }],
    refunds: [],
    ...over,
  };
}

const WEEK = {
  organizationId: 'org',
  from: new Date(NOW.getTime() - 7 * DAY).toISOString(),
  to: NOW.toISOString(),
};

describe('MetricsService.executive · regla única de ventas', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('pide COMPLETED y PARTIALLY_REFUNDED, no solo COMPLETED', async () => {
    const { prisma, service } = build();
    await service.executive(WEEK);
    const [findCur, findPrev] = prisma.order.findMany.mock.calls.map((c) => c[0].where.status);
    expect(findCur).toEqual(SOLD);
    expect(findPrev).toEqual(SOLD);
    const counts = prisma.order.count.mock.calls.map((c) => c[0].where.status);
    // Las dos primeras cuentas son de órdenes vendidas; las otras dos, de fallidas.
    expect(counts).toEqual([SOLD, SOLD, 'FAILED', 'FAILED']);
  });

  it('orden con reembolso parcial: el bruto es la orden completa y el reembolso se resta una sola vez', async () => {
    const { prisma, service } = build();
    prisma.order.findMany
      .mockResolvedValueOnce([sale({ totalAmount: '1740.96', refunds: [{ amount: '500' }] })])
      .mockResolvedValueOnce([]);
    prisma.order.count.mockResolvedValueOnce(1).mockResolvedValue(0);

    const { kpis } = await service.executive(WEEK);

    expect(kpis.grossRevenue.value).toBe(1740.96);
    expect(kpis.netRevenue.value).toBe(1240.96);
    expect(kpis.ordersCompleted.value).toBe(1);
    expect(kpis.averageTicketPrice.value).toBe(1740.96);
  });

  it('un reembolso que no es de las órdenes del periodo no se resta (aunque se procesara en él)', async () => {
    const { prisma, service } = build();
    // Un reembolso de $9,999 procesado en el periodo sobre una orden de otro mes: ya no hay consulta por fecha de proceso.
    prisma.refund.aggregate.mockResolvedValue({ _sum: { amount: '9999' } });
    prisma.order.findMany.mockResolvedValueOnce([sale()]).mockResolvedValueOnce([]);
    prisma.order.count.mockResolvedValueOnce(1).mockResolvedValue(0);

    const { kpis } = await service.executive(WEEK);

    expect(prisma.refund.aggregate).not.toHaveBeenCalled();
    expect(kpis.netRevenue.value).toBe(1000);
  });

  it('trae los reembolsos COMPLETED de cada orden vendida', async () => {
    const { prisma, service } = build();
    await service.executive(WEEK);
    const select = prisma.order.findMany.mock.calls[0][0].select;
    expect(select.refunds).toEqual({ where: { status: 'COMPLETED' }, select: { amount: true } });
  });

  it('manda la comisión guardada en cada orden, también el 0: la tasa de hoy de la organización no entra', async () => {
    const { prisma, service } = build({
      organization: { findUnique: jest.fn().mockResolvedValue({ commissionRate: 0.1 }) },
    });
    prisma.order.findMany
      .mockResolvedValueOnce([
        sale({ totalAmount: '1000', commissionAmount: '150' }),
        sale({ totalAmount: '2000', commissionAmount: '0' }),
      ])
      .mockResolvedValueOnce([sale({ totalAmount: '500', commissionAmount: '0' })]);
    prisma.order.count.mockResolvedValue(0);

    const { kpis } = await service.executive(WEEK);

    // 3,000 − 150 (guardada); la orden con 0 guardado no paga el 10 % de hoy.
    expect(kpis.netRevenue.value).toBe(2850);
    // Periodo previo: 500 − 0 = 500.
    expect(kpis.netRevenue.previousValue).toBe(500);
  });
});

describe('MetricsService · las demás consultas de cifras usan la misma regla', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('serie de ingresos y de boletos: vendidas; la de órdenes sigue contando todas', async () => {
    const { prisma, service } = build();
    for (const metric of ['revenue', 'tickets'] as const) {
      await service.timeseries({ ...WEEK, granularity: 'day', metric });
    }
    await service.timeseries({ ...WEEK, granularity: 'day', metric: 'orders' });
    const where = prisma.order.findMany.mock.calls.map((c) => c[0].where);
    expect(where[0].status).toEqual(SOLD);
    expect(where[1].status).toEqual(SOLD);
    expect(where[2].status).toBeUndefined();
  });

  it('ritmo de venta: el ingreso por evento incluye las órdenes con reembolso parcial', async () => {
    const { prisma, service } = build();
    await service.salesPace({ organizationId: 'org' });
    expect(prisma.event.findMany.mock.calls[0][0].include.orders.where.status).toEqual(SOLD);
  });

  it('órdenes y pagos: completadas, ingresos y métodos de pago cuentan las vendidas', async () => {
    const { prisma, service } = build({
      order: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      refund: { count: jest.fn().mockResolvedValue(0) },
    });
    await service.orders(WEEK);
    const countStatuses = prisma.order.count.mock.calls.map((c) => c[0].where.status);
    expect(countStatuses).toEqual([SOLD, SOLD]);
    const findStatuses = prisma.order.findMany.mock.calls.map((c) => c[0].where.status);
    expect(findStatuses).toEqual([SOLD, SOLD, SOLD]);
  });

  it('campañas: el ingreso atribuido cuenta las órdenes vendidas', async () => {
    const { prisma, service } = build({
      promotion: { findMany: jest.fn().mockResolvedValue([]) },
    });
    await service.campaigns(WEEK);
    expect(prisma.promotion.findMany.mock.calls[0][0].include.orders.where.status).toEqual(SOLD);
  });
});

/**
 * «Liquidaciones» del tablero = la misma cuenta de la liquidación que se paga (`settlementFigures`, flujo de caja):
 * lo cobrado en el periodo (aunque hoy esté reembolsado), sobre el boleto, con la comisión guardada en cada orden,
 * menos los reembolsos procesados en el periodo (parte de boleto). Sin reventa ni cortesías.
 */
describe('MetricsService.settlements · misma cuenta que la liquidación', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function buildSettlements(
    orders: unknown[],
    refunds: unknown[] = [],
    extra: Record<string, unknown> = {}
  ) {
    // Como la base: respeta el filtro de canal de la consulta de órdenes.
    const findMany = jest.fn(async ({ where }: { where: { channel?: { notIn?: string[] } } }) =>
      (orders as { channel: string }[]).filter((r) => !where.channel?.notIn?.includes(r.channel))
    );
    return build({
      order: { findMany, count: jest.fn() },
      refund: { aggregate: jest.fn(), findMany: jest.fn().mockResolvedValue(refunds) },
      promoterPayout: { findMany: jest.fn().mockResolvedValue([]) },
      resaleCheckout: { findMany: jest.fn().mockResolvedValue([]) },
      membershipCheckout: { findMany: jest.fn().mockResolvedValue([]) },
      ...extra,
    });
  }

  /** Boleto de 1,000; total 1,160 con cargos e IVA del comprador; comisión guardada de 100. */
  const row = (over: Record<string, unknown> = {}) => ({
    channel: 'WEB',
    status: 'COMPLETED',
    totalAmount: '1160',
    discountAmount: '0',
    fees: '160',
    commissionAmount: '100',
    items: [{ subtotal: '1000' }],
    event: { id: 'e1', title: 'Concierto' },
    ...over,
  });

  it('bruto, comisión y reembolsos salen de la cuenta de liquidación: cobradas, sobre el boleto, parte de boleto', async () => {
    const refundedNow = row({
      status: 'REFUNDED',
      totalAmount: '580',
      fees: '80',
      commissionAmount: '50',
      items: [{ subtotal: '500' }],
    });
    const { prisma, service } = buildSettlements(
      [row(), refundedNow],
      [
        { amount: '580', order: { ...refundedNow, event: { id: 'e1', title: 'Concierto' } } },
        // Reembolso procesado en el periodo de una orden de otro mes: se resta una vez, su parte de boleto.
        { amount: '232', order: { ...row(), event: { id: 'e1', title: 'Concierto' } } },
      ]
    );

    const result = await service.settlements(WEEK);

    const where = prisma.order.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] });
    expect(where.OR).toBeDefined();
    const refundWhere = prisma.refund.findMany.mock.calls[0][0].where;
    expect(refundWhere.status).toBe('COMPLETED');
    expect(refundWhere.order.status).toEqual({
      in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'],
    });
    expect(refundWhere.order.organizationId).toBe('org');
    expect(result.summary).toMatchObject({
      grossRevenue: 1500,
      refunds: 700,
      commission: 150,
      netPayable: 650,
    });
    const event = result.byEvent[0] as unknown as {
      value: number;
      meta: { sold: number; refunds: number; commissions: number; net: number };
    };
    expect(event.value).toBe(650);
    expect(event.meta).toMatchObject({ sold: 1500, refunds: 700, commissions: 150, net: 650 });
  });

  it('manda la comisión guardada, también el 0: la tasa de hoy de la organización no entra', async () => {
    const { service } = buildSettlements([row({ commissionAmount: '0' })], [], {
      organization: { findUnique: jest.fn().mockResolvedValue({ commissionRate: 0.2 }) },
    });
    const result = await service.settlements(WEEK);
    expect(result.summary.commission).toBe(0);
    expect(result.summary.netPayable).toBe(1000);
  });

  it('el neto del resumen y la suma por evento coinciden', async () => {
    const o2 = row({
      items: [{ subtotal: '2000' }],
      totalAmount: '2320',
      commissionAmount: '0',
      event: { id: 'e2', title: 'Obra' },
    });
    const { service } = buildSettlements(
      [row(), o2],
      [{ amount: '116', order: { ...row(), event: { id: 'e1', title: 'Concierto' } } }]
    );
    const result = await service.settlements(WEEK);
    const byEvent = (result.byEvent as unknown as { value: number }[]).reduce(
      (sum, e) => sum + e.value,
      0
    );
    expect(Math.round(byEvent * 100) / 100).toBe(result.summary.netPayable);
  });

  it('los pagos pendientes y completados cuentan solo liquidaciones con saldo a favor', async () => {
    const payout = (status: string, net: string) => ({
      id: status + net,
      periodStart: new Date('2026-12-01T06:00:00Z'),
      periodEnd: new Date('2026-12-31T06:00:00Z'),
      grossRevenue: '0',
      commission: '0',
      netAmount: net,
      status,
      referenceId: null,
      processedAt: null,
    });
    const { service } = buildSettlements([], [], {
      promoterPayout: {
        findMany: jest.fn().mockResolvedValue([
          payout('PENDING', '500'),
          // Saldo en contra: no se paga, se arrastra.
          payout('PENDING', '-300'),
          payout('COMPLETED', '800'),
          // Saldo en contra ya absorbido por otra liquidación: no es un pago hecho.
          payout('COMPLETED', '-300'),
        ]),
      },
    });
    const result = await service.settlements(WEEK);
    expect(result.summary.pendingPayouts).toBe(1);
    expect(result.summary.completedPayouts).toBe(1);
  });
});

describe('MetricsService.settlements · la comisión de reventa se cuenta una sola vez', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('la orden de reventa y su cargo no suman la comisión dos veces ni entran al bruto del promotor', async () => {
    const rows = [
      {
        channel: 'WEB',
        totalAmount: '1160',
        discountAmount: '0',
        fees: '160',
        commissionAmount: '100',
        items: [{ subtotal: '1000' }],
        event: { id: 'e1', title: 'C' },
      },
      // Orden que crea la reventa: total = precio pedido + cargo, comisión guardada = el cargo.
      {
        channel: 'RESALE',
        totalAmount: '650',
        discountAmount: '0',
        fees: '50',
        commissionAmount: '50',
        items: [{ subtotal: '650' }],
        event: { id: 'e1', title: 'C' },
      },
    ];
    const findMany = jest.fn(async ({ where }: { where: { channel?: { notIn?: string[] } } }) =>
      rows.filter((r) => !where.channel?.notIn?.includes(r.channel))
    );
    const { service } = build({
      order: { findMany, count: jest.fn() },
      refund: { aggregate: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      promoterPayout: { findMany: jest.fn().mockResolvedValue([]) },
      resaleCheckout: {
        findMany: jest.fn().mockResolvedValue([
          {
            fee: '50',
            amount: '650',
            sellerPayout: '600',
            listing: { ticket: { eventId: 'e1' } },
          },
        ]),
      },
      membershipCheckout: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const result = await service.settlements(WEEK);

    // 100 de la venta + 50 del cargo de reventa, una sola vez.
    expect(result.summary.commission).toBe(150);
    expect(result.summary.grossRevenue).toBe(1000);
    expect(result.summary.netPayable).toBe(900);
    const event = result.byEvent[0] as unknown as {
      meta: { commissions: number; resaleFees: number };
    };
    expect(event.meta).toMatchObject({ commissions: 100, resaleFees: 50 });
  });
});

describe('MetricsService · una sola fecha de venta', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('el periodo de las ventas es el del pago; la creación solo si la orden no tiene pago', async () => {
    const { prisma, service } = build();
    await service.executive(WEEK);
    const where = prisma.order.findMany.mock.calls[0][0].where;
    const range = { gte: new Date(WEEK.from), lte: new Date(WEEK.to) };
    expect(where.OR).toEqual([{ completedAt: range }, { completedAt: null, createdAt: range }]);
    expect(where.createdAt).toBeUndefined();
  });

  it('la serie de órdenes también cuenta por la fecha de venta', async () => {
    const { prisma, service } = build();
    await service.timeseries({ ...WEEK, granularity: 'day', metric: 'orders' });
    const where = prisma.order.findMany.mock.calls[0][0].where;
    expect(where.OR).toBeDefined();
    expect(where.createdAt).toBeUndefined();
  });
});
