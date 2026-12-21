import {
  EventAnalyticsService,
  aggregateBuckets,
  bucketKeyMinute,
  channelLabel,
  paymentLabel,
  readAnalyticsMeta,
} from './event-analytics.service';

describe('event-analytics helpers', () => {
  it('lee meta vacía sin romperse', () => {
    expect(readAnalyticsMeta(null)).toEqual({});
    expect(readAnalyticsMeta({ analytics: { salesGoal: { tickets: 100 } } }).salesGoal).toEqual({
      tickets: 100,
    });
  });

  it('agrupa por minuto/hora/día', () => {
    const at = new Date('2026-11-21T18:30:00.000Z');
    const entries = [
      { at, revenue: 100, tickets: 2 },
      { at, revenue: 50, tickets: 1 },
    ];
    const minute = aggregateBuckets(entries, 'minute');
    expect(minute).toHaveLength(1);
    expect(minute[0].revenue).toBe(150);
    expect(minute[0].tickets).toBe(3);
    expect(aggregateBuckets(entries, 'hour')[0].bucket).toMatch(/T\d{2}:00$/);
    expect(aggregateBuckets(entries, 'day')[0].bucket).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('bucketKeyMinute usa formato fijo', () => {
    const key = bucketKeyMinute(new Date('2026-11-21T18:30:00.000Z'));
    expect(key).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it('etiquetas en español', () => {
    expect(channelLabel('WEB')).toBe('Web');
    expect(channelLabel('TAQUILLA')).toBe('Taquilla');
    expect(channelLabel('RESALE')).toBe('Reventa');
    expect(paymentLabel('CARD')).toBe('Tarjeta');
    expect(paymentLabel('BANK_TRANSFER')).toBe('SPEI');
  });
});

describe('EventAnalyticsService · regla única de ventas', () => {
  it('una orden con reembolso parcial sigue siendo venta; una reembolsada por completo no', async () => {
    const at = new Date('2026-12-20T18:00:00Z');
    const row = (status: string, totalAmount: number) => ({
      status,
      channel: 'WEB',
      paymentMethod: 'CARD',
      totalAmount,
      createdAt: at,
      completedAt: at,
      items: [{ quantity: 2, offer: { zone: 'A', name: 'General' } }],
    });
    const prisma = {
      event: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'e1', title: 'Show', metadata: null, organizationId: 'org' }),
      },
      order: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            row('COMPLETED', 1000),
            row('PARTIALLY_REFUNDED', 1740.96),
            row('REFUNDED', 2500),
            row('CANCELLED', 300),
          ]),
      },
      seatHold: { count: jest.fn().mockResolvedValue(0) },
    };
    const redis = { get: jest.fn().mockResolvedValue(null) };
    const service = new EventAnalyticsService(prisma as never, redis as never);

    const data = await service.getEventAnalytics({ organizationId: 'org', eventId: 'e1' });

    expect(data.funnel).toMatchObject({ orders: 4, paid: 2 });
    expect(data.goal.revenue).toBe(2740.96);
    expect(data.goal.ticketsSold).toBe(4);
    // Una sola fecha de venta: el pago; la creación solo si la orden no tiene pago registrado.
    const where = prisma.order.findMany.mock.calls[0][0].where;
    expect(where.createdAt).toBeUndefined();
    expect(where.OR).toHaveLength(2);
  });
});

describe('EventAnalyticsService · por método de pago con venta mixta', () => {
  const at = new Date('2026-12-21T18:00:00Z');
  const orden = (
    paymentMethod: string,
    totalAmount: number,
    quantity: number,
    posOps?: unknown,
    channel = 'TAQUILLA'
  ) => ({
    status: 'COMPLETED',
    channel,
    paymentMethod,
    totalAmount,
    posOps: posOps ?? null,
    createdAt: at,
    completedAt: at,
    items: [{ quantity, offer: { zone: 'A', name: 'General' } }],
  });

  function build(rows: unknown[]) {
    const prisma = {
      event: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'e1', title: 'Show', metadata: null, organizationId: 'org' }),
      },
      order: { findMany: jest.fn().mockResolvedValue(rows) },
      seatHold: { count: jest.fn().mockResolvedValue(0) },
    };
    const redis = { get: jest.fn().mockResolvedValue(null) };
    return { prisma, service: new EventAnalyticsService(prisma as never, redis as never) };
  }

  const mixta = orden('CASH', 500, 2, {
    paymentParts: [
      { method: 'CASH', amount: 50 },
      { method: 'CARD', amount: 450 },
    ],
  });

  it('la venta mixta reparte su ingreso entre efectivo y tarjeta (no todo a CASH)', async () => {
    const { prisma, service } = build([mixta, orden('CASH', 200, 1), orden('CARD', 300, 1)]);
    const data = await service.getEventAnalytics({ organizationId: 'org', eventId: 'e1' });
    const porClave = Object.fromEntries(data.byPaymentMethod.map((r) => [r.key, r]));
    expect(porClave.CASH).toMatchObject({ label: 'Efectivo', revenue: 250 });
    expect(porClave.CARD).toMatchObject({ label: 'Tarjeta', revenue: 750 });
    // La suma por método es la venta total de la pantalla: nada se pierde ni se cuenta dos veces.
    expect(data.byPaymentMethod.reduce((s, r) => s + r.revenue, 0)).toBe(data.goal.revenue);
    // Lee posOps de la orden para poder repartirla.
    expect(prisma.order.findMany.mock.calls[0]![0].select.posOps).toBe(true);
  });

  it('las órdenes y los boletos de la mixta cuentan en cada método que usó', async () => {
    const { service } = build([mixta, orden('CASH', 200, 1)]);
    const data = await service.getEventAnalytics({ organizationId: 'org', eventId: 'e1' });
    const porClave = Object.fromEntries(data.byPaymentMethod.map((r) => [r.key, r]));
    expect(porClave.CASH).toMatchObject({ orders: 2, tickets: 3 });
    expect(porClave.CARD).toMatchObject({ orders: 1, tickets: 2 });
  });

  it('sin partes (web, taquilla de una sola forma de pago) todo sigue como antes', async () => {
    const { service } = build([
      orden('CARD', 1000, 2, null, 'WEB'),
      orden('OXXO', 400, 1, null, 'WEB'),
      orden('CASH', 0, 1, { isComp: true }, 'COURTESY'),
    ]);
    const data = await service.getEventAnalytics({ organizationId: 'org', eventId: 'e1' });
    expect(data.byPaymentMethod).toEqual([
      { key: 'CARD', label: 'Tarjeta', orders: 1, tickets: 2, revenue: 1000 },
      { key: 'OXXO', label: 'OXXO', orders: 1, tickets: 1, revenue: 400 },
      // La cortesía (total 0) cuenta como orden en su método, sin ingreso, como siempre.
      { key: 'CASH', label: 'Efectivo', orders: 1, tickets: 1, revenue: 0 },
    ]);
  });

  it('el CSV del evento trae la mixta repartida en las filas «pago»', async () => {
    const { service } = build([mixta]);
    const csv = await service.exportCsv('org', 'e1');
    expect(csv).toContain('pago,CARD,Tarjeta,1,2,450');
    expect(csv).toContain('pago,CASH,Efectivo,1,2,50');
  });
});
