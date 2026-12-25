import { TaquillaPosService } from './taquilla-pos.service';

/**
 * El cambio lo calcula el servidor con el total real de la orden: antes se guardaba el que mandaba
 * la pantalla, calculado sobre una cotización con cargos de la web ($600 − $558 = $42 en vez de $100).
 */
describe('TaquillaPosService · cambio en efectivo', () => {
  function build(totalAmount: number) {
    const prisma = {
      posTerminal: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-demo' }) },
      posCashierSession: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'ses', terminalId: 'term', cashierId: 'c1', status: 'ACTIVE' }),
      },
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-demo' }) },
      seatHold: { findMany: jest.fn() },
      order: { update: jest.fn().mockResolvedValue({}) },
    };
    const inventory = {
      createHold: jest.fn().mockResolvedValue({
        holds: [{ id: 'h1' }],
        expiresAt: new Date(Date.now() + 60_000),
      }),
    };
    const orders = {
      createOrder: jest.fn().mockResolvedValue({
        id: 'ord-1',
        publicId: 'ORD-1',
        totalAmount,
        subtotal: totalAmount,
        fees: 0,
        taxAmount: 0,
        status: 'COMPLETED',
        posOps: { cashReceived: 600, changeGiven: 42 },
      }),
    };
    const service = new TaquillaPosService(prisma as never, inventory as never, orders as never);
    return { service, prisma, orders };
  }

  it('la marca de cambio la pone el servidor: lo que mande la pantalla no la crea', async () => {
    const { service, orders } = build(500);
    const venta = { eventId: 'ev', offerId: 'of', quantity: 1, paymentMethod: 'CARD' as const };
    await service.quickCheckout('term', 'ses', { ...venta, exchangeOf: 'x' } as never, 'org-demo');
    expect(orders.createOrder.mock.calls[0][0].posOps).not.toHaveProperty('exchangeOf');

    await service.quickCheckout('term', 'ses', venta, 'org-demo', { exchangeOf: 'old' } as never);
    expect(orders.createOrder.mock.calls[1][0].posOps).toMatchObject({ exchangeOf: 'old' });
  });

  it('efectivo: cambio = recibido − total real, no lo que mandó la pantalla', async () => {
    const { service, prisma } = build(500);
    const result = await service.quickCheckout(
      'term',
      'ses',
      {
        eventId: 'ev',
        offerId: 'of',
        quantity: 1,
        paymentMethod: 'CASH',
        cashReceived: 600,
        changeGiven: 42,
      },
      'org-demo'
    );
    expect(result.changeGiven).toBe(100);
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { posOps: expect.objectContaining({ cashReceived: 600, changeGiven: 100 }) },
      })
    );
  });

  it('mixto: el cambio sale de la parte en efectivo', async () => {
    const { service } = build(500);
    const result = await service.quickCheckout(
      'term',
      'ses',
      {
        eventId: 'ev',
        offerId: 'of',
        quantity: 1,
        paymentMethod: 'CASH',
        paymentParts: [
          { method: 'CASH', amount: 300 },
          { method: 'CARD', amount: 200 },
        ],
        cashReceived: 500,
        changeGiven: 0,
      },
      'org-demo'
    );
    expect(result.changeGiven).toBe(200);
  });

  it('tarjeta sin efectivo recibido: no inventa cambio', async () => {
    const { service, prisma } = build(500);
    const result = await service.quickCheckout(
      'term',
      'ses',
      { eventId: 'ev', offerId: 'of', quantity: 1, paymentMethod: 'CARD' },
      'org-demo'
    );
    expect(result.changeGiven).toBeUndefined();
    expect(prisma.order.update).not.toHaveBeenCalled();
  });
});
