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
