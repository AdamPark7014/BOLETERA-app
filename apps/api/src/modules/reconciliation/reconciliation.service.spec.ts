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
