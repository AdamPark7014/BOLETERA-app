import { AdminService } from './admin.service';

/**
 * Regla única de ventas (20-12-2026): las cifras de venta del panel cuentan las órdenes COMPLETED y
 * PARTIALLY_REFUNDED. Antes una orden de $1,740.96 con $500 devueltos desaparecía completa de las ventas.
 */
const SOLD = { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] };

function build() {
  const prisma = {
    order: {
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _sum: { totalAmount: null } }),
      groupBy: jest.fn().mockResolvedValue([]),
      findMany: jest.fn().mockResolvedValue([]),
    },
    event: { count: jest.fn().mockResolvedValue(0) },
    ticket: { count: jest.fn().mockResolvedValue(0) },
    fraudFlag: { count: jest.fn().mockResolvedValue(0) },
    user: { count: jest.fn().mockResolvedValue(0) },
    posTerminal: { count: jest.fn().mockResolvedValue(0) },
    promoterPayout: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new AdminService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  );
  return { prisma, service };
}

describe('AdminService · cifras de venta', () => {
  it('el tablero del admin cuenta las órdenes vendidas de hoy (total, órdenes y canales)', async () => {
    const { prisma, service } = build();
    await service.dashboard('org');
    expect(prisma.order.count.mock.calls[0][0].where.status).toEqual(SOLD);
    expect(prisma.order.aggregate.mock.calls[0][0].where.status).toEqual(SOLD);
    expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual(SOLD);
  });

  it('el reporte de ventas por canal cuenta las órdenes vendidas', async () => {
    const { prisma, service } = build();
    await service.salesReport('org');
    expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual(SOLD);
  });

  it('las liquidaciones por canal cuentan las órdenes vendidas', async () => {
    const { prisma, service } = build();
    await service.listPayouts('org');
    expect(prisma.order.groupBy.mock.calls[0][0].where.status).toEqual(SOLD);
  });

  it('cada liquidación conserva su moneda aunque la organización no tenga ventas', async () => {
    const { prisma, service } = build();
    (prisma as any).order.groupBy = jest.fn(async () => []);
    (prisma as any).promoterPayout.findMany = jest.fn(async () => [{ id: 'p1', currency: 'MXN' }]);
    const { payouts } = await service.listPayouts('org');
    expect(payouts[0]).toMatchObject({ currency: 'MXN', currencyAmbiguous: false });
  });
});

/**
 * Días en hora de México y una sola fecha de venta (el pago; la creación solo si falta). El servidor corre en UTC:
 * `setHours(0,0,0,0)` hacía empezar «hoy» a las 18:00 del día anterior en México.
 */
describe('AdminService · hoy en hora de México y fecha de venta única', () => {
  beforeEach(() => {
    // 20:30 del 20 de diciembre en México (ya es 21 en UTC).
    jest.useFakeTimers().setSystemTime(new Date('2026-12-21T02:30:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('el tablero cuenta desde las 00:00 de México, por la fecha del pago', async () => {
    const { prisma, service } = build();
    await service.dashboard('org');
    const start = new Date('2026-12-20T06:00:00.000Z');
    for (const call of [
      prisma.order.count.mock.calls[0][0],
      prisma.order.aggregate.mock.calls[0][0],
      prisma.order.groupBy.mock.calls[0][0],
    ]) {
      expect(call.where.OR).toEqual([
        { completedAt: { gte: start } },
        { completedAt: null, createdAt: { gte: start } },
      ]);
      expect(call.where.createdAt).toBeUndefined();
    }
  });

  it('el reporte de ventas toma fechas «AAAA-MM-DD» como días completos de México', async () => {
    const { prisma, service } = build();
    await service.salesReport('org', '2026-12-01', '2026-12-31');
    const where = prisma.order.groupBy.mock.calls[0][0].where;
    const range = {
      gte: new Date('2026-12-01T06:00:00.000Z'),
      lte: new Date('2027-01-01T05:59:59.999Z'),
    };
    expect(where.OR).toEqual([{ completedAt: range }, { completedAt: null, createdAt: range }]);
  });
});
