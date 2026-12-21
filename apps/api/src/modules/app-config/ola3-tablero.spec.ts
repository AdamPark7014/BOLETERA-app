import { TodayBoardService, hourlyCurve, mexicoDayStart } from '../metrics/today-board.service';

/** Ola 3 de la app premium (Adam, 20-12-2026): tablero «Hoy» y «Por atender». */

describe('Tablero Hoy', () => {
  it('el día de México empieza a las 06:00 UTC', () => {
    expect(mexicoDayStart(new Date('2026-12-20T05:59:00Z')).toISOString()).toBe(
      '2026-12-19T06:00:00.000Z'
    );
    expect(mexicoDayStart(new Date('2026-12-20T06:00:00Z')).toISOString()).toBe(
      '2026-12-20T06:00:00.000Z'
    );
  });

  it('reparte por hora de México', () => {
    const start = new Date('2026-12-20T06:00:00Z');
    const c = hourlyCurve(
      [
        { at: new Date('2026-12-20T06:30:00Z'), amount: 100, tickets: 2 },
        { at: new Date('2026-12-20T20:10:00Z'), amount: 50.5, tickets: 1 },
      ],
      start
    );
    expect(c.amount[0]).toBe(100);
    expect(c.amount[14]).toBe(50.5);
    expect(c.tickets[14]).toBe(1);
  });

  it('compara con ayer a la misma hora y cuenta lo pendiente', async () => {
    const now = new Date('2026-12-20T18:00:00Z'); // 12:00 en México
    const order = (iso: string, amount: number, refunded = 0, channel = 'WEB') => ({
      completedAt: new Date(iso),
      totalAmount: amount,
      commissionAmount: 0,
      channel,
      items: [{ quantity: 1 }],
      refunds: refunded ? [{ amount: refunded }] : [],
    });
    const prisma = {
      order: {
        findMany: jest.fn().mockResolvedValue([
          order('2026-12-20T07:00:00Z', 300, 20), // hoy, con 20 devueltos (reembolso parcial)
          order('2026-12-19T08:00:00Z', 200, 80), // ayer antes de la misma hora
          order('2026-12-19T23:00:00Z', 999), // ayer después: no entra a la comparación
        ]),
        count: jest.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(1),
      },
      refund: {
        count: jest.fn().mockResolvedValue(3),
        // Un reembolso de otra orden procesado hoy: ya no se resta de las ventas de hoy.
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 5000 } }),
      },
      payment: { count: jest.fn().mockResolvedValue(0) },
    };
    const b = await new TodayBoardService(prisma as never).board('org1', undefined, now);
    expect(b.today.amount).toBe(300);
    // 300 − 0 de comisión guardada (manda lo guardado, no la tasa de hoy) − 20 devueltos de ESA orden (no los 80 de
    // ayer ni los 5,000 de otra orden)
    expect(b.today.refunds).toBe(20);
    expect(b.today.net).toBe(280);
    expect(b.today.byChannel.web).toEqual({ amount: 300, tickets: 1, orders: 1 });
    expect(b.today.byChannel.taquilla.orders).toBe(0);
    expect(b.yesterday.amountSoFar).toBe(200);
    expect(b.yesterday.amountFullDay).toBe(1199);
    expect(b.vsYesterdayPct).toBe(50);
    expect(b.currentHour).toBe(12);
    expect(b.pending).toEqual({
      refundRequests: 3,
      paidNotIssued: 2,
      disputes: 0,
      stuckPayments: 1,
      total: 6,
    });
    expect(prisma.order.findMany.mock.calls[0][0].where.organizationId).toBe('org1');
    // Cuentan las COMPLETED y las PARTIALLY_REFUNDED, con los reembolsos ya procesados de cada una.
    expect(prisma.order.findMany.mock.calls[0][0].where.status).toEqual({
      in: ['COMPLETED', 'PARTIALLY_REFUNDED'],
    });
    expect(prisma.order.findMany.mock.calls[0][0].select.refunds).toEqual({
      where: { status: 'COMPLETED' },
      select: { amount: true },
    });
    expect(prisma.refund.aggregate).not.toHaveBeenCalled();
    // Una sola fecha de venta: el pago; la creación solo si la orden no tiene pago registrado.
    const where = prisma.order.findMany.mock.calls[0][0].where;
    expect(where.completedAt).toBeUndefined();
    expect(where.OR).toHaveLength(2);
    expect(where.OR[1].completedAt).toBeNull();
  });
});
