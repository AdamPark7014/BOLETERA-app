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
  const prisma = {
    organization: { findUnique: jest.fn().mockResolvedValue({ commissionRate: 0 }) },
    order: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    refund: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }) },
    event: { findMany: jest.fn().mockResolvedValue([]) },
    offer: { findMany: jest.fn().mockResolvedValue([]) },
    seatHold: { count: jest.fn().mockResolvedValue(0) },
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
    prisma.refund.aggregate
      .mockResolvedValueOnce({ _sum: { amount: '200' } }) // reembolsos, actual
      .mockResolvedValueOnce({ _sum: { amount: null } });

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
