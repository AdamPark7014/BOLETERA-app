import { TaquillaPosService } from './taquilla-pos.service';

/**
 * Una caja solo cobra lo que apartó ella (Adam, 25-12-2026): mismo cajero y mismo turno. Antes bastaba con saber el id
 * de un apartado vivo para cobrarlo desde otra caja. Si otra caja debe cobrar esos lugares, quien los apartó los suelta
 * y se vuelven a apartar.
 */
describe('TaquillaPosService.quickCheckout · de quién es el apartado', () => {
  function build(hold: { cashierId: string | null; sessionId: string | null }) {
    const prisma = {
      posTerminal: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org' }) },
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'turno',
          terminalId: 'term',
          cashierId: 'c1',
          status: 'ACTIVE',
        }),
      },
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org' }) },
      seatHold: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            {
              id: 'h1',
              eventId: 'ev',
              offerId: 'of',
              expiresAt: new Date(Date.now() + 60_000),
              ...hold,
            },
          ]),
      },
      order: { update: jest.fn().mockResolvedValue({}) },
    };
    const createOrder = jest.fn().mockResolvedValue({
      id: 'ord-1',
      publicId: 'ORD-1',
      totalAmount: 100,
      subtotal: 100,
      fees: 0,
      taxAmount: 0,
      status: 'COMPLETED',
    });
    const inventory = { createHold: jest.fn(), releaseHold: jest.fn() };
    const service = new TaquillaPosService(
      prisma as never,
      inventory as never,
      { createOrder } as never
    );
    const cobrar = () =>
      service.quickCheckout(
        'term',
        'turno',
        { eventId: 'ev', offerId: 'of', holdIds: ['h1'], paymentMethod: 'CASH' },
        'org',
        { actorId: 'c1' }
      );
    return { cobrar, createOrder };
  }

  it.each([
    ['de otra caja', { cashierId: 'c2', sessionId: 'turno' }],
    ['de otro turno', { cashierId: 'c1', sessionId: 'turno-de-ayer' }],
    ['de un comprador en línea', { cashierId: null, sessionId: 'invitado' }],
  ])('no cobra un apartado %s', async (_caso, hold) => {
    const { cobrar, createOrder } = build(hold);
    await expect(cobrar()).rejects.toMatchObject({ status: 403 });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('cobra el suyo, de este turno', async () => {
    const { cobrar, createOrder } = build({ cashierId: 'c1', sessionId: 'turno' });
    await cobrar();
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({ holdIds: ['h1'] }));
  });
});
