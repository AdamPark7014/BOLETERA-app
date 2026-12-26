import { ReconciliationService } from './reconciliation.service';

/**
 * El id de sesión de un comprador identifica sus apartados (`x-session-id`). Las muestras de conciliación lo entregaban
 * al personal y la pantalla de salud las pinta tal cual.
 */
describe('ReconciliationService · las muestras no llevan el id de sesión del comprador', () => {
  const SESION = 'sesion-del-comprador-9f2c';
  const apartado = {
    id: 'h1',
    eventId: 'e1',
    seatId: 's1',
    expiresAt: new Date('2026-01-01T00:00:00.000Z'),
    sessionId: SESION,
  };

  const tabla = (filas: unknown[]) => ({
    count: jest.fn().mockResolvedValue(filas.length),
    findMany: jest.fn().mockResolvedValue(filas),
  });

  it('ni las reservas vencidas ni las que caen sobre butaca vendida', async () => {
    const prisma = {
      order: tabla([]),
      payment: tabla([]),
      refund: tabla([]),
      seatHold: tabla([apartado]),
      ticket: {
        count: jest.fn().mockResolvedValue(0),
        // La butaca del apartado ya está vendida: así sale la muestra de «reservas sobre butaca vendida».
        findMany: jest.fn(async ({ select }: { select: Record<string, unknown> }) =>
          select.seatId ? [{ eventId: 'e1', seatId: 's1' }] : []
        ),
      },
    };

    const report = await new ReconciliationService(prisma as never).runHealthChecks({
      organizationId: 'org1',
    });

    const muestra = (id: string) => report.checks.find((c) => c.id === id)!.samples;
    expect(muestra('expired_active_holds')).toEqual([expect.objectContaining({ holdId: 'h1' })]);
    expect(muestra('hold_on_sold_seat')).toEqual([expect.objectContaining({ holdId: 'h1' })]);
    expect(JSON.stringify(report)).not.toContain(SESION);
    expect(JSON.stringify(report)).not.toContain('sessionId');
  });
});

describe('ReconciliationService · orden cerrada con dinero sin devolver', () => {
  const orden = (extra: Record<string, unknown>) => ({
    id: 'o',
    publicId: 'BT-1',
    status: 'CANCELLED',
    channel: 'WEB',
    clientSaleId: null,
    posOps: null,
    totalAmount: '500',
    payment: { amount: '500', status: 'COMPLETED' },
    refunds: [],
    ...extra,
  });
  const revisa = async (filas: unknown[]) => {
    const vacia = { count: jest.fn(async () => 0), findMany: jest.fn(async () => []) };
    const findMany = jest.fn(async ({ where }: { where: { status?: { in?: string[] } } }) =>
      where.status?.in ? filas : []
    );
    const prisma = {
      order: { count: jest.fn(async () => 0), findMany },
      payment: vacia,
      refund: vacia,
      seatHold: vacia,
      ticket: vacia,
    };
    const report = await new ReconciliationService(prisma as never).runHealthChecks({
      organizationId: 'org1',
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org1',
          status: { in: ['CANCELLED', 'FAILED'] },
          payment: { status: 'COMPLETED' },
        },
      })
    );
    return report.checks.find((c) => c.id === 'closed_order_with_money')!;
  };

  it('avisa de la cobrada sin devolver y de la devuelta a medias, con lo que falta', async () => {
    const check = await revisa([
      orden({ id: 'a' }),
      orden({ id: 'b', status: 'FAILED', refunds: [{ amount: '200', status: 'COMPLETED' }] }),
    ]);
    expect(check).toMatchObject({ status: 'error', count: 2 });
    expect(check.samples.map((s) => s.pendingAmount)).toEqual(['500.00', '300.00']);
  });

  it('la devuelta entera no avisa, y la de caja la cuenta «por devolver»', async () => {
    const check = await revisa([
      orden({ refunds: [{ amount: '500', status: 'COMPLETED' }] }),
      orden({ channel: 'TAQUILLA', clientSaleId: 'venta-1' }),
    ]);
    expect(check).toMatchObject({ status: 'ok', count: 0 });
  });
});
