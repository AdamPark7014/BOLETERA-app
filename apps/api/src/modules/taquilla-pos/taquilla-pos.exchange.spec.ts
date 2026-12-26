import { BadRequestException, ConflictException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';

const OLD = {
  id: 'old',
  publicId: 'ORD-OLD',
  organizationId: 'org',
  eventId: 'ev',
  channel: 'TAQUILLA',
  cashierId: 'c1',
  status: 'COMPLETED',
  createdAt: new Date('2026-12-20T18:00:00Z'),
  totalAmount: 500,
  buyerName: 'QA',
  buyerEmail: 'qa@example.test',
  items: [{ offerId: 'of', quantity: 2, tickets: [] }],
};

function build(claimed = 1) {
  const tx = {
    order: {
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: claimed }),
    },
    ticket: {
      update: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    ticketTransfer: { updateMany: jest.fn() },
    resaleListing: { updateMany: jest.fn() },
    offer: { update: jest.fn() },
    refund: { create: jest.fn() },
  };
  const prisma = {
    order: { findUnique: jest.fn().mockResolvedValue(OLD) },
    posCashierSession: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ status: 'ACTIVE', startedAt: new Date('2026-12-20T17:00:00Z') }),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
  jest.spyOn(service as never, 'assertManagerPin' as never).mockResolvedValue(undefined as never);
  const sell = jest.spyOn(service, 'quickCheckout');
  const abort = jest
    .spyOn(service as never, 'abortFreshPosSale' as never)
    .mockResolvedValue(undefined as never);
  const run = () =>
    service.exchange({
      orderId: 'old',
      sessionId: 'ses',
      terminalId: 'term',
      cashierId: 'c1',
      newSeatIds: ['s1', 's2'],
      paymentMethod: 'CASH',
    });
  return { tx, prisma, service, sell, abort, run };
}

describe('TaquillaPosService · cambio de boletos', () => {
  it('si el lugar nuevo ya se vendió, la venta original queda intacta', async () => {
    const { sell, tx, run } = build();
    sell.mockRejectedValue(new BadRequestException('Seat taken'));
    await expect(run()).rejects.toThrow('Seat taken');
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.refund.create).not.toHaveBeenCalled();
  });

  it('lo que cobró otro, o quedó sin cajero, no se cambia ni se anula', async () => {
    for (const cashierId of ['c2', null]) {
      const { prisma, service, sell, tx, run } = build();
      prisma.order.findUnique.mockResolvedValue({ ...OLD, cashierId } as never);
      await expect(run()).rejects.toMatchObject({ status: 403 });
      await expect(
        service.voidOrder({ orderId: 'old', sessionId: 'ses', cashierId: 'c1' })
      ).rejects.toMatchObject({ status: 403 });
      expect(sell).not.toHaveBeenCalled();
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    }
  });

  it('vende lo nuevo, anula lo viejo y regresa la diferencia', async () => {
    const { sell, tx, run, abort } = build();
    sell.mockResolvedValue({ orderId: 'new', total: 800 } as never);
    await expect(run()).resolves.toMatchObject({ previousTotal: 500, delta: 300 });
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'old', status: 'COMPLETED' },
      data: { status: 'REFUNDED' },
    });
    expect(abort).not.toHaveBeenCalled();
  });

  it('la venta nueva queda marcada como cambio por el servidor, no por el texto de su llave', async () => {
    const { sell, run } = build();
    sell.mockResolvedValue({ orderId: 'new', total: 800 } as never);
    await run();
    expect(sell.mock.calls[0]?.[4]).toEqual({ exchangeOf: 'old' });
  });

  it('doble toque: si la original ya se anuló, deshace la venta nueva', async () => {
    const { sell, tx, run, abort } = build(0);
    sell.mockResolvedValue({ orderId: 'new', total: 800 } as never);
    await expect(run()).rejects.toBeInstanceOf(ConflictException);
    expect(abort).toHaveBeenCalledWith('new');
    expect(tx.offer.update).not.toHaveBeenCalled();
  });
});

describe('TaquillaPosService · entrega en ventanilla', () => {
  const pending = {
    ...OLD,
    updatedAt: new Date('2026-12-20T18:00:00Z'),
    posOps: { sessionId: 's' },
  };
  const delivered = { ...pending, posOps: { pickedUpAt: '2026-12-21T01:17:00.000Z' } };

  function buildPickup(rows: unknown[], count = 1) {
    const findUnique = jest.fn();
    rows.forEach((row) => findUnique.mockResolvedValueOnce(row));
    const prisma = {
      order: { findUnique, updateMany: jest.fn().mockResolvedValue({ count }) },
    };
    return {
      prisma,
      service: new TaquillaPosService(prisma as never, {} as never, {} as never),
    };
  }

  it('entrega una vez y conserva lo demás de la orden', async () => {
    const { service } = buildPickup([pending]);
    await expect(service.willcallFulfill('old', 'c1')).resolves.toMatchObject({
      sessionId: 's',
      pickedUpBy: 'c1',
    });
  });

  it('la segunda entrega se rechaza y dice cuándo fue la primera', async () => {
    const { service, prisma } = buildPickup([delivered]);
    await expect(service.willcallFulfill('old', 'c2')).rejects.toThrow(
      /ya se entregaron el 20.*19:17/
    );
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('dos ventanillas a la vez: la que llega tarde recibe el aviso', async () => {
    const { service } = buildPickup([pending, delivered], 0);
    await expect(service.willcallFulfill('old', 'c2')).rejects.toBeInstanceOf(ConflictException);
  });
});
