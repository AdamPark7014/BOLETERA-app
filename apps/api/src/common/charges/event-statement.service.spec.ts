import type { PrismaService } from '../../modules/prisma/prisma.service';
import { EventStatementService } from './event-statement.service';

const orden = (o: Record<string, unknown> = {}) => ({
  id: 'o1',
  channel: 'WEB',
  fees: 0,
  totalAmount: 1740.96,
  discountAmount: 0,
  commissionAmount: 0,
  chargeLines: [],
  payment: { status: 'COMPLETED' },
  refunds: [] as { amount: number }[],
  items: [{ quantity: 2, subtotal: 1500, offer: { zone: 'A', name: 'Nivel 300' } }],
  ...o,
});

function servicio(orders: unknown[]) {
  const findMany = jest.fn().mockResolvedValue(orders);
  const prisma = {
    event: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'e1',
        title: 'Concierto',
        startsAt: new Date('2027-01-08T02:00:00Z'),
        endsAt: null,
        currency: 'MXN',
        organizationId: 'org',
        municipalTaxRate: null,
      }),
    },
    order: { findMany },
  };
  return { s: new EventStatementService(prisma as unknown as PrismaService), findMany };
}

const renglon = (e: Awaited<ReturnType<EventStatementService['build']>>, key: string) =>
  e.rows.find((r) => r.key === key)?.amount;

describe('EventStatementService: el mismo criterio que la liquidación', () => {
  it('la venta sale de las partidas, no del subtotal que en órdenes viejas traía cargos', async () => {
    const e = await servicio([orden({ subtotal: 1740.96 })]).s.build('e1');
    expect(e.gross).toBe(1500);
    expect(e.zones.reduce((n, z) => n + z.amount, 0)).toBe(1500);
  });

  it('un reembolso total deja la venta en cero: al promotor no se le cobran los cargos devueltos', async () => {
    const e = await servicio([orden({ refunds: [{ amount: 1740.96 }] })]).s.build('e1');
    expect(renglon(e, 'REFUNDS')).toBe(-1500);
    expect(e.net).toBe(0);
  });

  it('el descuento ya viene restado de la venta', async () => {
    const e = await servicio([orden({ discountAmount: 150, totalAmount: 1590.96 })]).s.build('e1');
    expect(e.gross).toBe(1350);
    expect(e.net).toBe(1282.5);
  });

  it('la reventa no entra', async () => {
    const { s, findMany } = servicio([]);
    await s.build('e1');
    expect(findMany.mock.calls[0][0].where.channel).toEqual({ not: 'RESALE' });
  });
});
