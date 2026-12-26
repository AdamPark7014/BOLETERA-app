import { ConflictException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';
import { checkoutReplayProblem, checkoutReplayResponse } from './checkout-replay';

/**
 * Repetir `POST /taquilla/checkout` con la misma `clientSaleId` (respuesta perdida, doble toque, dos peticiones a la vez)
 * contesta LA MISMA venta. Antes apartaba primero: con `seatIds` el reintento recibía 409 «Seat … held by another user»,
 * con `holdIds` 400 «Some holds expired or missing» y con `quantity` apartaba de nuevo y dejaba un apartado huérfano.
 */
const NOW = new Date('2026-12-21T12:00:00.000Z');

const row = (over: Record<string, unknown> = {}) => ({
  id: 'ord-1',
  publicId: 'ORD-1',
  status: 'COMPLETED',
  totalAmount: 500,
  subtotal: 400,
  fees: 60,
  taxAmount: 40,
  currency: 'MXN',
  paymentMethod: 'CASH',
  posOps: { clientSaleId: 'sale-1', cashReceived: 600, changeGiven: 100 },
  createdAt: new Date(NOW.getTime() - 60_000),
  items: [{ quantity: 2 }],
  ...over,
});

const heldBy = () => new ConflictException('Seat s1 held by another user');

function build(opts: { existing?: Array<Record<string, unknown> | null>; claimed?: number } = {}) {
  // `findUnique` de la orden: cada llamada toma el siguiente valor (el último se repite).
  const seq = [...(opts.existing ?? [null])];
  const findUnique = jest.fn(async () => (seq.length > 1 ? seq.shift() : seq[0]) ?? null);
  const prisma = {
    posTerminal: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-demo' }) },
    posCashierSession: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 'ses', terminalId: 'term', cashierId: 'c1', status: 'ACTIVE' }),
    },
    event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-demo' }) },
    seatHold: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'h1', expiresAt: new Date(Date.now() + 60_000) }]),
      count: jest.fn().mockResolvedValue(opts.claimed ?? 1),
    },
    order: { findUnique, update: jest.fn().mockResolvedValue({}) },
    // Sin venta anotada: la caja no llamó a `anotar`.
    posVenta: { findUnique: jest.fn().mockResolvedValue(null) },
    organization: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
  };
  const inventory = {
    createHold: jest.fn().mockResolvedValue({
      holds: [{ id: 'h-new' }],
      expiresAt: new Date(Date.now() + 60_000),
    }),
    releaseHold: jest.fn().mockResolvedValue(undefined),
  };
  const orders = {
    createOrder: jest.fn().mockResolvedValue({
      id: 'ord-new',
      publicId: 'ORD-NEW',
      totalAmount: 500,
      subtotal: 400,
      fees: 60,
      taxAmount: 40,
      status: 'COMPLETED',
      posOps: {},
    }),
  };
  const service = new TaquillaPosService(prisma as never, inventory as never, orders as never);
  return { service, prisma, inventory, orders };
}

const sale = (extra: Record<string, unknown> = {}) => ({
  eventId: 'ev',
  offerId: 'of',
  paymentMethod: 'CASH' as const,
  clientSaleId: 'sale-1',
  ...extra,
});

describe('TaquillaPosService · checkout repetido con la misma clientSaleId', () => {
  const body = (e: unknown) =>
    (e as { getResponse?: () => Record<string, unknown> }).getResponse?.();

  describe.each([
    ['seatIds', { seatIds: ['s1', 's2'] }],
    ['holdIds', { holdIds: ['h1'] }],
    ['quantity', { quantity: 2 }],
  ])('venta COMPLETED, repetida con %s', (_name, shape) => {
    it('devuelve la misma venta: sin apartar, sin crear ni tocar la orden', async () => {
      const { service, prisma, inventory, orders } = build({ existing: [row()] });
      const again = await service.quickCheckout('term', 'ses', sale(shape), 'org-demo');

      expect(again).toMatchObject({
        orderId: 'ord-1',
        publicId: 'ORD-1',
        total: 500,
        subtotal: 400,
        fees: 60,
        taxes: 40,
        quantity: 2,
        status: 'COMPLETED',
        paymentMethod: 'CASH',
        cashDue: 500,
        cashReceived: 600,
        changeGiven: 100,
        isComp: false,
        shareUrl: null,
      });
      expect(prisma.seatHold.findMany).not.toHaveBeenCalled();
      expect(inventory.createHold).not.toHaveBeenCalled();
      expect(inventory.releaseHold).not.toHaveBeenCalled();
      expect(orders.createOrder).not.toHaveBeenCalled();
      expect(prisma.order.update).not.toHaveBeenCalled();
      // La búsqueda es por (organización de la terminal, clientSaleId).
      expect(prisma.order.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            organizationId_clientSaleId: { organizationId: 'org-demo', clientSaleId: 'sale-1' },
          },
        })
      );
    });
  });

  it('pago mixto: las partes, el efectivo a cobrar y MIXED salen igual que la primera vez', async () => {
    const mixed = row({
      posOps: {
        clientSaleId: 'sale-1',
        mixed: true,
        paymentParts: [
          { method: 'CASH', amount: 300 },
          { method: 'CARD', amount: 200 },
        ],
        cashReceived: 500,
        changeGiven: 200,
      },
    });
    const { service, orders } = build({ existing: [mixed] });
    const again = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');
    expect(again).toMatchObject({
      paymentMethod: 'MIXED',
      paymentParts: [
        { method: 'CASH', amount: 300 },
        { method: 'CARD', amount: 200 },
      ],
      cashDue: 300,
      changeGiven: 200,
    });
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  it('cortesía repetida: no pide el PIN de gerente ni vuelve a regalar', async () => {
    const comp = row({
      totalAmount: 0,
      subtotal: 0,
      fees: 0,
      taxAmount: 0,
      posOps: { isComp: true },
    });
    const { service, prisma, orders } = build({ existing: [comp] });
    const again = await service.quickCheckout(
      'term',
      'ses',
      sale({ quantity: 2, isComp: true, paymentMethod: 'COMP' as never }),
      'org-demo'
    );
    expect(again).toMatchObject({ isComp: true, paymentMethod: 'COMP', cashDue: 0, total: 0 });
    expect(prisma.organization.findUnique).not.toHaveBeenCalled();
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  describe.each([
    ['FAILED', 'ORDER_FAILED'],
    ['CANCELLED', 'ORDER_FAILED'],
    ['PENDING_REFUND', 'SETTLEMENT_REFUND_REQUIRED'],
    ['PENDING', 'ORDER_PENDING'],
  ])('orden %s', (status, code) => {
    it(`409 ${code}, sin apartar`, async () => {
      // Una «en proceso» de hace una hora: no hay nadie a quien esperar, se contesta ya.
      const old = row({ status, createdAt: new Date(NOW.getTime() - 3_600_000) });
      const { service, inventory, orders } = build({ existing: [old] });
      const error = await service
        .quickCheckout('term', 'ses', sale({ seatIds: ['s1'] }), 'org-demo')
        .catch((e: unknown) => e);
      expect(error).toMatchObject({ status: 409 });
      expect(body(error)).toMatchObject({ code, publicId: 'ORD-1' });
      expect(inventory.createHold).not.toHaveBeenCalled();
      expect(orders.createOrder).not.toHaveBeenCalled();
    });
  });

  it('REFUNDED / PARTIALLY_REFUNDED: la venta salió, se contesta con ella y su estado', async () => {
    const { service } = build({ existing: [row({ status: 'PARTIALLY_REFUNDED' })] });
    const again = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');
    expect(again).toMatchObject({ publicId: 'ORD-1', status: 'PARTIALLY_REFUNDED' });
  });

  describe('dos peticiones a la vez con la misma llave', () => {
    it('la que pierde el apartado espera la orden de la ganadora y contesta con esa venta, no «ocupado»', async () => {
      // 1.ª lectura (antes de apartar): nada. Tras perder el apartado: aún nada, luego «en proceso» recién creada, luego lista.
      const justNow = new Date();
      const { service, orders } = build({
        existing: [
          null,
          null,
          row({ status: 'PENDING', createdAt: justNow }),
          row({ createdAt: justNow }),
        ],
      });
      const inv = (service as unknown as { inventory: { createHold: jest.Mock } }).inventory;
      inv.createHold.mockRejectedValue(heldBy());

      const again = await service.quickCheckout(
        'term',
        'ses',
        sale({ seatIds: ['s1'] }),
        'org-demo'
      );
      expect(again).toMatchObject({ publicId: 'ORD-1', status: 'COMPLETED' });
      expect(orders.createOrder).not.toHaveBeenCalled();
    });

    it('si la ganadora sigue «en proceso» pasado el límite, ORDER_PENDING (se reintenta), no «ocupado»', async () => {
      jest.useFakeTimers({ now: NOW });
      try {
        const pending = row({ status: 'PENDING', createdAt: NOW });
        const { service } = build({ existing: [null, pending] });
        const inv = (service as unknown as { inventory: { createHold: jest.Mock } }).inventory;
        inv.createHold.mockRejectedValue(heldBy());

        const promise = service
          .quickCheckout('term', 'ses', sale({ seatIds: ['s1'] }), 'org-demo')
          .catch((e: unknown) => e);
        await jest.advanceTimersByTimeAsync(10_000);
        const error = await promise;
        expect(body(error)).toMatchObject({ code: 'ORDER_PENDING', publicId: 'ORD-1' });
      } finally {
        jest.useRealTimers();
      }
    });

    it('sin ninguna orden con esa llave, el error de siempre sigue siendo el de siempre', async () => {
      jest.useFakeTimers({ now: NOW });
      try {
        const { service } = build({ existing: [null] });
        const inv = (service as unknown as { inventory: { createHold: jest.Mock } }).inventory;
        const original = heldBy();
        inv.createHold.mockRejectedValue(original);

        const promise = service
          .quickCheckout('term', 'ses', sale({ seatIds: ['s1'] }), 'org-demo')
          .catch((e: unknown) => e);
        await jest.advanceTimersByTimeAsync(10_000);
        expect(await promise).toBe(original);
      } finally {
        jest.useRealTimers();
      }
    });

    it('por cantidad: `createOrder` devolvió la venta de la otra petición: se suelta lo apartado aquí y se contesta con ella', async () => {
      // Nada al principio; al terminar `createOrder` (que devolvió la orden de la ganadora) ya existe y está completa.
      const { service, inventory, prisma } = build({ existing: [null, row()], claimed: 0 });
      const again = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');

      expect(again).toMatchObject({ orderId: 'ord-1', publicId: 'ORD-1' });
      expect(inventory.releaseHold).toHaveBeenCalledWith('h-new');
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('`createOrder` falla porque los apartados ya son de la orden ganadora: se contesta con esa venta y se suelta lo nuevo', async () => {
      const { service, inventory, orders } = build({ existing: [null, row()] });
      orders.createOrder.mockRejectedValue(
        new ConflictException({ statusCode: 409, code: 'HOLDS_IN_ANOTHER_ORDER' })
      );
      const again = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');
      expect(again).toMatchObject({ publicId: 'ORD-1' });
      expect(inventory.releaseHold).toHaveBeenCalledWith('h-new');
    });

    it('con apartados propios (`holdIds`) NO se sueltan: son del cajero', async () => {
      const { service, inventory, orders } = build({ existing: [null, row()] });
      orders.createOrder.mockRejectedValue(
        new ConflictException({ statusCode: 409, code: 'HOLDS_IN_ANOTHER_ORDER' })
      );
      const again = await service.quickCheckout(
        'term',
        'ses',
        sale({ holdIds: ['h1'] }),
        'org-demo'
      );
      expect(again).toMatchObject({ publicId: 'ORD-1' });
      expect(inventory.releaseHold).not.toHaveBeenCalled();
    });
  });

  describe('lo que NO cambia', () => {
    it('una venta nueva con clientSaleId: aparta una vez, crea la orden y no suelta nada', async () => {
      const { service, inventory, orders } = build({ existing: [null] });
      const first = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');
      expect(first).toMatchObject({ orderId: 'ord-new', publicId: 'ORD-NEW' });
      expect(inventory.createHold).toHaveBeenCalledTimes(1);
      expect(orders.createOrder).toHaveBeenCalledTimes(1);
      expect(inventory.releaseHold).not.toHaveBeenCalled();
    });

    it('sin clientSaleId no se busca ninguna orden', async () => {
      const { service, prisma } = build();
      await service.quickCheckout(
        'term',
        'ses',
        { ...sale({ quantity: 1 }), clientSaleId: undefined },
        'org-demo'
      );
      expect(prisma.order.findUnique).not.toHaveBeenCalled();
    });

    it('la cola sin señal (turno cerrado permitido) no espera a una gemela: el error del apartado sale sin demora', async () => {
      const { service } = build({ existing: [null] });
      const inv = (service as unknown as { inventory: { createHold: jest.Mock } }).inventory;
      const original = heldBy();
      inv.createHold.mockRejectedValue(original);
      const t0 = Date.now();
      const error = await service
        .quickCheckout('term', 'ses', sale({ seatIds: ['s1'] }), 'org-demo', {
          allowClosedSession: true,
        })
        .catch((e: unknown) => e);
      expect(error).toBe(original);
      expect(Date.now() - t0).toBeLessThan(500);
    });
  });
});

describe('TaquillaPosService · repetir con el turno ya cerrado', () => {
  it('la venta que ya existe se contesta aunque el turno se haya cerrado (no 400, no clave nueva)', async () => {
    const { service, prisma, orders } = build({ existing: [row()] });
    prisma.posCashierSession.findUnique.mockResolvedValue({
      id: 'ses',
      terminalId: 'term',
      cashierId: 'c1',
      status: 'CLOSED',
    });
    const again = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');
    expect(again).toMatchObject({ orderId: 'ord-1', publicId: 'ORD-1' });
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  it('la venta que ya existe se contesta aunque el turno ya no exista (borrado o de otra terminal)', async () => {
    const { service, prisma, orders } = build({ existing: [row()] });
    prisma.posCashierSession.findUnique.mockResolvedValue(null);
    const again = await service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo');
    expect(again).toMatchObject({ orderId: 'ord-1', publicId: 'ORD-1' });
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  it('una venta nueva sin turno en esta terminal sigue rechazada', async () => {
    const { service, prisma, orders } = build({ existing: [null] });
    prisma.posCashierSession.findUnique.mockResolvedValue(null);
    await expect(
      service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo')
    ).rejects.toThrow('Abre tu turno');
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  it('una venta nueva con el turno cerrado sigue rechazada', async () => {
    const { service, prisma, orders } = build({ existing: [null] });
    prisma.posCashierSession.findUnique.mockResolvedValue({
      id: 'ses',
      terminalId: 'term',
      cashierId: 'c1',
      status: 'CLOSED',
    });
    await expect(
      service.quickCheckout('term', 'ses', sale({ quantity: 2 }), 'org-demo')
    ).rejects.toThrow('El turno está cerrado');
    expect(orders.createOrder).not.toHaveBeenCalled();
  });
});

describe('checkout-replay (puras)', () => {
  it('COMPLETED, REFUNDED y PARTIALLY_REFUNDED no son problema; el resto sí', () => {
    for (const status of ['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED']) {
      expect(checkoutReplayProblem(row({ status }))).toBeNull();
    }
    for (const status of ['FAILED', 'CANCELLED', 'PENDING', 'PENDING_REFUND']) {
      expect(checkoutReplayProblem(row({ status }))).not.toBeNull();
    }
  });

  it('la respuesta no inventa dinero cuando la orden no trae partes ni efectivo', () => {
    const r = checkoutReplayResponse(row({ paymentMethod: 'CARD', posOps: null }));
    expect(r).toMatchObject({
      paymentMethod: 'CARD',
      cashDue: 500,
      paymentParts: undefined,
      cashReceived: undefined,
      changeGiven: undefined,
      holdExpiresAt: undefined,
    });
  });
});
