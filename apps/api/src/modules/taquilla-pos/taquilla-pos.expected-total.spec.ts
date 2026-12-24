import { BadRequestException, ConflictException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';

/**
 * `expectedTotal` opcional en POST /taquilla/checkout (21-12-2026): el total que el cajero confirmó en pantalla viaja a la
 * creación de la orden, que responde 409 ORDER_TOTAL_CHANGED si el real es mayor. Nunca es obligatorio.
 */
describe('TaquillaPosService.quickCheckout · expectedTotal', () => {
  function build(createOrder: jest.Mock) {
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
      releaseHold: jest.fn().mockResolvedValue({ released: true }),
    };
    const service = new TaquillaPosService(
      prisma as never,
      inventory as never,
      { createOrder } as never
    );
    return { service, inventory };
  }

  const ok = () =>
    jest.fn().mockResolvedValue({
      id: 'ord-1',
      publicId: 'ORD-1',
      totalAmount: 100,
      subtotal: 100,
      fees: 0,
      taxAmount: 0,
      status: 'COMPLETED',
    });
  const sale = { eventId: 'ev', offerId: 'of', quantity: 1, paymentMethod: 'CASH' as const };
  const changed = () =>
    new ConflictException({
      statusCode: 409,
      code: 'ORDER_TOTAL_CHANGED',
      message: 'El total cambió',
      expectedTotal: 100,
      total: 117.4,
      currency: 'MXN',
    });

  it('pasa expectedTotal a la creación de la orden', async () => {
    const createOrder = ok();
    const { service } = build(createOrder);
    await service.quickCheckout('term', 'ses', { ...sale, expectedTotal: 117.4 }, 'org-demo');
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({ expectedTotal: 117.4 }));
  });

  it('sin expectedTotal (clientes viejos) no manda nada: no es obligatorio', async () => {
    const createOrder = ok();
    const { service } = build(createOrder);
    await service.quickCheckout('term', 'ses', sale, 'org-demo');
    expect(createOrder.mock.calls[0][0]).not.toHaveProperty('expectedTotal');
  });

  it('un valor no numérico se ignora en lugar de romper la venta', async () => {
    const createOrder = ok();
    const { service } = build(createOrder);
    await service.quickCheckout(
      'term',
      'ses',
      { ...sale, expectedTotal: 'abc' as unknown as number },
      'org-demo'
    );
    expect(createOrder.mock.calls[0][0]).not.toHaveProperty('expectedTotal');
  });

  it('si el total cambió (409 ORDER_TOTAL_CHANGED) llega tal cual al cajero y se sueltan los apartados que esta llamada creó', async () => {
    const createOrder = jest.fn().mockRejectedValue(changed());
    const { service, inventory } = build(createOrder);
    const err = await service
      .quickCheckout('term', 'ses', { ...sale, expectedTotal: 100 }, 'org-demo')
      .catch((e) => e);
    expect(err.getResponse()).toMatchObject({
      code: 'ORDER_TOTAL_CHANGED',
      expectedTotal: 100,
      total: 117.4,
    });
    expect(inventory.releaseHold).toHaveBeenCalledWith('h1');
  });

  it('con apartados que el cajero ya traía, no los suelta (reenviará con ellos)', async () => {
    const createOrder = jest.fn().mockRejectedValue(changed());
    const { service, inventory } = build(createOrder);
    (
      service as unknown as { prisma: { seatHold: { findMany: jest.Mock } } }
    ).prisma.seatHold.findMany.mockResolvedValue([
      { id: 'h9', expiresAt: new Date(Date.now() + 60_000) },
    ]);
    await service
      .quickCheckout('term', 'ses', { ...sale, holdIds: ['h9'], expectedTotal: 100 }, 'org-demo')
      .catch(() => undefined);
    expect(inventory.releaseHold).not.toHaveBeenCalled();
  });

  it('un rechazo definitivo (400 tope por correo) suelta los apartados que creó: la caja no ve «lugar ocupado» después', async () => {
    const createOrder = jest
      .fn()
      .mockRejectedValue(
        new BadRequestException('Alcanzaste el máximo de 50 boletos por correo en este evento.')
      );
    const { service, inventory } = build(createOrder);
    await service.quickCheckout('term', 'ses', sale, 'org-demo').catch(() => undefined);
    expect(inventory.releaseHold).toHaveBeenCalledWith('h1');
  });

  it('un error sin estado HTTP (no se sabe si la orden se creó) no suelta apartados', async () => {
    const createOrder = jest.fn().mockRejectedValue(new Error('boom'));
    const { service, inventory } = build(createOrder);
    await service.quickCheckout('term', 'ses', sale, 'org-demo').catch(() => undefined);
    expect(inventory.releaseHold).not.toHaveBeenCalled();
  });
});
