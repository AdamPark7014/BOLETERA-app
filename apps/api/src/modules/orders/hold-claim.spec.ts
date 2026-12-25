import { BadRequestException, ConflictException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import {
  HOLDS_IN_ANOTHER_ORDER,
  HoldsClaimedError,
  claimHolds,
  holdsInAnotherOrder,
  unchargedFailedOrders,
} from './hold-claim';

/**
 * El reclamo de apartados (hold-claim.ts) con una base falsa: aquí se fijan las reglas; la carrera real entre dos
 * conexiones se prueba en `orders.hold-claim.db.spec.ts` (Postgres desechable).
 */
type Hold = { id: string; orderId: string | null; status: string; expiresAt: Date };

function fakeTx(opts: {
  holds: Hold[];
  orders?: Array<{ id: string; status: string }>;
  /** Órdenes con un intento de pago abierto. */
  open?: string[];
}) {
  const holds = opts.holds;
  const orders = opts.orders ?? [];
  const tx = {
    $queryRaw: jest.fn(async () => []),
    seatHold: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: { id: { in: string[] }; status: string; expiresAt: { gt: Date } };
        }) =>
          holds
            .filter(
              (h) =>
                where.id.in.includes(h.id) &&
                h.status === where.status &&
                h.expiresAt > where.expiresAt.gt
            )
            .map((h) => ({ id: h.id, orderId: h.orderId }))
      ),
      updateMany: jest.fn(
        async ({ where, data }: { where: { id: { in: string[] } }; data: { orderId: string } }) => {
          let count = 0;
          for (const h of holds) {
            if (where.id.in.includes(h.id)) {
              h.orderId = data.orderId;
              count += 1;
            }
          }
          return { count };
        }
      ),
    },
    paymentIntent: {
      findMany: jest.fn(async ({ where }: { where: { orderId: { in: string[] } } }) =>
        (opts.open ?? [])
          .filter((id) => where.orderId.in.includes(id))
          .map((orderId) => ({ orderId, metadata: null }))
      ),
    },
    order: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: { id: { in: string[] }; OR: Array<{ status: string; id?: { in: string[] } }> };
        }) =>
          orders
            .filter(
              (o) =>
                where.id.in.includes(o.id) &&
                where.OR.some((c) => o.status === c.status && (!c.id || c.id.in.includes(o.id)))
            )
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((o) => ({ id: o.id }))
      ),
    },
  };
  return { tx, holds };
}

const soon = () => new Date(Date.now() + 10 * 60_000);
const hold = (id: string, over: Partial<Hold> = {}): Hold => ({
  id,
  orderId: null,
  status: 'ACTIVE',
  expiresAt: soon(),
  ...over,
});

describe('claimHolds', () => {
  const call = (tx: unknown, ids: string[], orderId = 'o2') =>
    claimHolds(tx as never, { orderId, eventId: 'e1', holdIds: ids });

  it('los lugares libres quedan a nombre de la orden, bloqueados en orden estable', async () => {
    const { tx, holds } = fakeTx({ holds: [hold('b'), hold('a')] });
    await call(tx, ['b', 'a']);
    expect(holds.map((h) => h.orderId)).toEqual(['o2', 'o2']);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.seatHold.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] } },
      data: { orderId: 'o2' },
    });
  });

  it('otra orden PENDING ya los tiene: HoldsClaimedError y nadie cambia', async () => {
    const { tx, holds } = fakeTx({
      holds: [hold('a', { orderId: 'o1' }), hold('b', { orderId: 'o1' })],
      orders: [{ id: 'o1', status: 'PENDING' }],
    });
    const error = await call(tx, ['a', 'b']).catch((e) => e);
    expect(error).toBeInstanceOf(HoldsClaimedError);
    expect(error.rivalOrderId).toBe('o1');
    expect(holds.map((h) => h.orderId)).toEqual(['o1', 'o1']);
    expect(tx.seatHold.updateMany).not.toHaveBeenCalled();
  });

  it('basta UN lugar en otra orden en curso para negar toda la compra', async () => {
    const { tx } = fakeTx({
      holds: [hold('a'), hold('b', { orderId: 'o1' })],
      orders: [{ id: 'o1', status: 'PENDING' }],
    });
    await expect(call(tx, ['a', 'b'])).rejects.toBeInstanceOf(HoldsClaimedError);
  });

  it('una FAILED con un intento de pago abierto sigue siendo rival', async () => {
    const { tx } = fakeTx({
      holds: [hold('a', { orderId: 'o1' })],
      orders: [{ id: 'o1', status: 'FAILED' }],
      open: ['o1'],
    });
    await expect(call(tx, ['a'])).rejects.toBeInstanceOf(HoldsClaimedError);
  });

  it('una FAILED con venta abierta que el banco confirmó sin cobro no retiene los lugares', async () => {
    const { tx, holds } = fakeTx({
      holds: [hold('a', { orderId: 'o1' })],
      orders: [{ id: 'o1', status: 'FAILED' }],
      open: ['o1'],
    });
    await claimHolds(tx as never, {
      orderId: 'o2',
      eventId: 'e1',
      holdIds: ['a'],
      uncharged: new Set(['o1']),
    });
    expect(holds[0].orderId).toBe('o2');
  });

  it.each([
    ['sin cobro: no retiene', true, ['o1']],
    ['pagada o sin respuesta: sigue siendo rival', false, [] as string[]],
  ])('antes de reclamar se pregunta por las FAILED rivales (%s)', async (_c, answer, expected) => {
    const notCharged = jest.fn(async () => answer);
    const db = {
      seatHold: { findMany: async () => [{ orderId: 'o1' }, { orderId: 'o2' }, { orderId: null }] },
      order: { findMany: async () => [{ id: 'o1' }] },
      paymentIntent: { findMany: async () => [] },
    };
    const uncharged = await unchargedFailedOrders(db, ['a', 'b'], notCharged, 'o2');
    expect([...uncharged]).toEqual(expected);
    expect(notCharged).toHaveBeenCalledTimes(1);
  });

  it.each(['FAILED', 'CANCELLED', 'COMPLETED', 'REFUNDED', 'PENDING_REFUND'])(
    'si la orden que los tenía quedó %s, el reclamo se suelta solo',
    async (status) => {
      const { tx, holds } = fakeTx({
        holds: [hold('a', { orderId: 'o1' })],
        orders: [{ id: 'o1', status }],
      });
      await call(tx, ['a']);
      expect(holds[0].orderId).toBe('o2');
    }
  );

  it('la misma orden los puede reclamar otra vez (reintento de tarjeta)', async () => {
    const { tx, holds } = fakeTx({
      holds: [hold('a', { orderId: 'o2' })],
      orders: [{ id: 'o2', status: 'PENDING' }],
    });
    await call(tx, ['a'], 'o2');
    expect(holds[0].orderId).toBe('o2');
    expect(tx.order.findMany).not.toHaveBeenCalled();
  });

  it('apartado vencido, liberado o convertido: no se reclama (hay que elegir de nuevo)', async () => {
    for (const bad of [
      hold('a', { expiresAt: new Date(Date.now() - 1000) }),
      hold('a', { status: 'RELEASED' }),
      hold('a', { status: 'CONVERTED' }),
      hold('a', { status: 'EXPIRED' }),
    ]) {
      const { tx } = fakeTx({ holds: [bad] });
      await expect(call(tx, ['a'])).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('un id repetido en la petición no cuenta dos veces', async () => {
    const { tx } = fakeTx({ holds: [hold('a')] });
    await call(tx, ['a', 'a']);
    expect(tx.seatHold.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a'] } },
      data: { orderId: 'o2' },
    });
  });
});

describe('holdsInAnotherOrder', () => {
  it('409 con código estable y texto, sin nada de la orden ajena', () => {
    const e = holdsInAnotherOrder();
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getStatus()).toBe(409);
    expect(e.getResponse()).toEqual({
      statusCode: 409,
      code: HOLDS_IN_ANOTHER_ORDER,
      message: expect.stringContaining('Elige otros lugares'),
    });
  });
});

describe('createOrder · apartados ya tomados', () => {
  it('la transacción que pierde el reclamo sale como 409 con código y no llega a la pasarela', async () => {
    const event = {
      id: 'e1',
      organizationId: 'org-b',
      currency: 'MXN',
      title: 'Concierto',
      metadata: null,
      offers: [{ id: 'off1', isAvailable: true }],
      organization: { id: 'org-b', commissionRate: 0, settings: {} },
    };
    const prisma = {
      event: { findUnique: jest.fn(async () => event) },
      seatHold: {
        findMany: jest.fn(async () => [
          { id: 'h1', seatId: null, offerId: 'off1', eventId: 'e1', quantity: 1 },
        ]),
      },
      user: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async () => ({ id: 'buyer', email: 'ana@x.mx' })),
        create: jest.fn(),
      },
      promotion: { findUnique: jest.fn(async () => null) },
      paymentIntent: { findUnique: jest.fn(async () => null) },
      $transaction: jest.fn(async () => {
        throw new HoldsClaimedError('o1');
      }),
    };
    const createIntent = jest.fn();
    const gateways = {
      accountForSale: jest.fn(async () => ({ id: 'acc' })),
      provider: { createIntent },
    };
    const service = new OrdersService(
      prisma as never,
      {
        calculatePrice: jest.fn(async () => ({
          subtotal: 100,
          fees: 10,
          taxes: 0,
          total: 110,
          discount: 0,
          lines: [],
          breakdown: { appliedRules: [] },
        })),
      } as never,
      {
        analyzeFraud: jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 })),
      } as never,
      {} as never,
      { log: jest.fn() } as never,
      { loyaltyChargeCode: jest.fn(async () => null) } as never,
      { assertAvailable: jest.fn(async () => undefined), consume: jest.fn() } as never,
      {} as never,
      {} as never,
      { assertCanBuy: jest.fn(async () => undefined) } as never,
      { holdsHaveQueuePass: jest.fn(async () => true) } as never,
      { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never,
      gateways as never
    );

    const error = await service
      .createOrder({
        eventId: 'e1',
        offerId: 'off1',
        holdIds: ['h1'],
        buyerName: 'Ana Pérez',
        buyerEmail: 'ana@x.mx',
        paymentMethod: 'CARD',
        untrustedRequest: true,
        idempotencyKey: 'k-otra',
      })
      .catch((e) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ statusCode: 409, code: HOLDS_IN_ANOTHER_ORDER });
    expect(createIntent).not.toHaveBeenCalled();
  });
});
