import { ConflictException } from '@nestjs/common';
import { OrdersService } from './orders.service';

/** Tarjeta rechazada: otro intento sobre la misma orden mientras los lugares sigan apartados. */
function build(opts: {
  status?: string;
  intents?: Array<Record<string, unknown>>;
  holds?: Array<{ id: string; status: string; expiresAt: Date }>;
  createIntent?: jest.Mock;
  /** Otra orden PENDING que tomó los lugares mientras esta estaba rechazada. */
  rivalOrder?: { id: string } | null;
  /** Desde cuándo están apartados (para el tope de 45 min). */
  apartadoEn?: Date;
}) {
  const inFive = new Date(Date.now() + 5 * 60_000);
  const order = {
    id: 'ord_1',
    publicId: 'pub-1',
    status: opts.status ?? 'FAILED',
    organizationId: 'org1',
    userId: 'u1',
    totalAmount: 1,
    currency: 'MXN',
    channel: 'WEB',
    buyerEmail: 'a@b.mx',
    buyerName: 'Ana',
    eventId: 'ev1',
    event: { title: 'Gala', organizationId: 'org1' },
  };
  const intents = opts.intents ?? [
    {
      id: 'pi_1',
      status: 'FAILED',
      channel: 'WEB',
      metadata: { holdIds: ['h1', 'h2'], items: [], redirectUrl: 'https://pay.centum.mx/v' },
    },
  ];
  const tx = {
    $queryRaw: jest.fn(),
    // Reclamo de los lugares (hold-claim.ts): los dos siguen ACTIVE; `rivalOrder` simula que otra orden los tomó.
    seatHold: {
      findMany: jest.fn(async () =>
        ['h1', 'h2'].map((id) => ({
          id,
          orderId: opts.rivalOrder ? opts.rivalOrder.id : null,
          createdAt: opts.apartadoEn ?? new Date(),
          expiresAt: inFive,
        }))
      ),
      updateMany: jest.fn(async () => ({ count: 2 })),
    },
    order: {
      updateMany: jest.fn(async (_args: { where: unknown; data: unknown }) => ({ count: 1 })),
      findMany: jest.fn(async () => (opts.rivalOrder ? [{ id: opts.rivalOrder.id }] : [])),
      update: jest.fn(async (_args: { where: unknown; data: unknown }) => ({})),
    },
    paymentIntent: {
      updateMany: jest.fn(),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'pi_new',
        ...data,
      })),
    },
  };
  const prisma = {
    order: { findUnique: jest.fn(async () => order), updateMany: jest.fn() },
    paymentIntent: { findMany: jest.fn(async () => intents), update: jest.fn() },
    seatHold: {
      findMany: jest.fn(
        async () =>
          opts.holds ?? [
            { id: 'h1', status: 'ACTIVE', expiresAt: inFive },
            { id: 'h2', status: 'ACTIVE', expiresAt: inFive },
          ]
      ),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(async (arg: unknown) =>
      typeof arg === 'function' ? (arg as (t: typeof tx) => unknown)(tx) : arg
    ),
  };
  const createIntent =
    opts.createIntent ??
    jest.fn(async () => ({
      intentId: 'tok2',
      externalId: 'tok2',
      redirectUrl: 'https://pay.centum.mx/v2',
      metadata: {},
    }));
  const gateways = {
    accountForSale: jest.fn(async () => ({ id: 'acc1' })),
    provider: { createIntent },
  };
  const service = Object.assign(Object.create(OrdersService.prototype), {
    prisma,
    gateways,
    audit: { log: jest.fn() },
  }) as OrdersService;
  jest
    .spyOn(service, 'authorizeBuyerAction')
    .mockResolvedValue({ id: 'ord_1', publicId: 'pub-1' } as never);
  return { service, prisma, tx, createIntent, inFive };
}

describe('OrdersService.retryCardPayment', () => {
  it('abre otra venta y la orden vuelve a PENDING con los mismos lugares', async () => {
    const { service, tx, createIntent, inFive } = build({});
    const result = await service.retryCardPayment('pub-1', {} as never);
    expect(result).toMatchObject({
      status: 'PENDING',
      redirectUrl: 'https://pay.centum.mx/v2',
      retried: true,
    });
    expect(tx.order.updateMany.mock.calls[0][0].data).toEqual({
      status: 'PENDING',
      expiresAt: inFive,
    });
    const created = tx.paymentIntent.create.mock.calls[0][0].data as {
      metadata: { holdIds: string[] };
      idempotencyKey: string;
    };
    expect(created.metadata.holdIds).toEqual(['h1', 'h2']);
    expect(created.idempotencyKey).toBe('retry:ord_1:2');
    expect(createIntent.mock.calls[0][0].orderId).toBe('ord_1-r2');
  });

  it('la orden vuelve a reclamar sus lugares al reintentar', async () => {
    const { service, tx } = build({});
    await service.retryCardPayment('pub-1', {} as never);
    expect(tx.seatHold.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['h1', 'h2'] } },
      data: { orderId: 'ord_1' },
    });
  });

  it('si otra orden en curso tomó los lugares mientras estaba rechazada: 409 y no se abre venta', async () => {
    const { service, createIntent, tx } = build({ rivalOrder: { id: 'ord_2' } });
    const error = await service.retryCardPayment('pub-1', {} as never).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ statusCode: 409, code: 'HOLDS_IN_ANOTHER_ORDER' });
    expect(tx.paymentIntent.create).not.toHaveBeenCalled();
    expect(createIntent).not.toHaveBeenCalled();
  });

  it('si el apartado ya venció no abre nada', async () => {
    const { service, createIntent } = build({
      holds: [
        { id: 'h1', status: 'ACTIVE', expiresAt: new Date(Date.now() + 5 * 60_000) },
        { id: 'h2', status: 'EXPIRED', expiresAt: new Date(Date.now() - 1000) },
      ],
    });
    await expect(service.retryCardPayment('pub-1', {} as never)).rejects.toThrow('se liberaron');
    expect(createIntent).not.toHaveBeenCalled();
  });

  it('con menos de 3 minutos de apartado tampoco', async () => {
    const soon = new Date(Date.now() + 2 * 60_000);
    const { service } = build({
      holds: [
        { id: 'h1', status: 'ACTIVE', expiresAt: soon },
        { id: 'h2', status: 'ACTIVE', expiresAt: soon },
      ],
    });
    await expect(service.retryCardPayment('pub-1', {} as never)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it('con un pago todavía en curso no abre otra venta', async () => {
    const { service, createIntent } = build({
      status: 'PENDING',
      intents: [{ id: 'pi_1', status: 'FAILED', channel: 'WEB', metadata: { holdIds: ['h1'] } }],
    });
    await expect(service.retryCardPayment('pub-1', {} as never)).rejects.toThrow('en curso');
    expect(createIntent).not.toHaveBeenCalled();
  });

  it('solo la orden rechazada vuelve a PENDING y las ventas anteriores no se cierran', async () => {
    const { service, tx } = build({});
    await service.retryCardPayment('pub-1', {} as never);
    expect(tx.order.updateMany.mock.calls[0][0].where).toEqual({ id: 'ord_1', status: 'FAILED' });
    expect(tx.paymentIntent.updateMany).not.toHaveBeenCalled();
    expect(tx.$queryRaw).toHaveBeenCalled();
  });

  it('una orden pagada no se vuelve a cobrar', async () => {
    const { service } = build({ status: 'COMPLETED' });
    await expect(service.retryCardPayment('pub-1', {} as never)).rejects.toBeInstanceOf(
      ConflictException
    );
  });

  it('tope de intentos', async () => {
    const meta = { holdIds: ['h1', 'h2'] };
    const { service } = build({
      intents: [1, 2, 3, 4].map((n) => ({
        id: `pi_${n}`,
        status: 'FAILED',
        channel: 'WEB',
        metadata: meta,
      })),
    });
    await expect(service.retryCardPayment('pub-1', {} as never)).rejects.toThrow('varias veces');
  });

  it('doble clic: con una venta abierta la reusa', async () => {
    const { service, createIntent } = build({
      status: 'PENDING',
      intents: [
        {
          id: 'pi_2',
          status: 'PENDING',
          channel: 'WEB',
          metadata: { holdIds: ['h1'], redirectUrl: 'https://pay.centum.mx/abierta' },
        },
      ],
    });
    await expect(service.retryCardPayment('pub-1', {} as never)).resolves.toMatchObject({
      redirectUrl: 'https://pay.centum.mx/abierta',
      retried: false,
    });
    expect(createIntent).not.toHaveBeenCalled();
  });

  it('reintentar alarga el apartado para el cobro, sin pasar de 45 min desde que se apartó', async () => {
    const apartadoEn = new Date(Date.now() - 38 * 60_000);
    const { service, tx } = build({ apartadoEn });
    const tope = new Date(apartadoEn.getTime() + 45 * 60_000);
    const result = await service.retryCardPayment('pub-1', {} as never);
    expect(tx.seatHold.updateMany).toHaveBeenCalledWith({
      where: { id: 'h1', status: 'ACTIVE' },
      data: { expiresAt: tope },
    });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: 'ord_1' },
      data: { expiresAt: tope },
    });
    expect(result).toMatchObject({ holdsUntil: tope.toISOString() });
  });

  it('si CentumPay no responde, la orden queda como estaba (FAILED) y el intento fallido', async () => {
    const { service, prisma, inFive } = build({
      createIntent: jest.fn(async () => {
        throw new Error('sin red');
      }),
    });
    await expect(service.retryCardPayment('pub-1', {} as never)).rejects.toThrow('sin red');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    // El apartado regresa a lo que se veía antes de reintentar; solo si sigue siendo de esta orden.
    expect(prisma.seatHold.updateMany).toHaveBeenCalledWith({
      where: { id: 'h1', orderId: 'ord_1', status: 'ACTIVE', expiresAt: { gt: inFive } },
      data: { expiresAt: inFive },
    });
  });
});
