import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';
import { saleReviewDecision } from './checkout-replay';

/**
 * Revisión con supervisor (24-12-2026): un cobro que la caja no pudo cerrar se busca por su clave con el PIN del
 * gerente. Solo se libera si no hay venta vigente; nunca aparta, cobra ni cancela; siempre queda registrado quién fue.
 */
function build(order: Record<string, unknown> | null, terminalOrg = 'org-demo') {
  const prisma = {
    posTerminal: {
      findUnique: jest.fn().mockResolvedValue({ id: 'term', organizationId: terminalOrg }),
    },
    order: {
      findUnique: jest.fn().mockResolvedValue(order),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
    },
    auditEvent: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(),
  };
  // Con RELEASE la revisión toma el candado de la venta y la deja anulada, dentro de una transacción.
  const filas: Record<string, unknown>[] = [];
  const candado = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    $queryRaw: jest.fn().mockResolvedValue([]),
    order: prisma.order,
    posVenta: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        filas.push(data);
        return Promise.resolve(data);
      }),
      update: jest.fn(),
      findMany: jest.fn(() => Promise.resolve(filas)),
    },
    posDevolucion: { findMany: jest.fn().mockResolvedValue([]) },
    posCashierSession: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(candado));
  const inventory = { createHold: jest.fn(), releaseHold: jest.fn() };
  const orders = { createOrder: jest.fn() };
  const service = new TaquillaPosService(prisma as never, inventory as never, orders as never);
  const pin = jest
    .spyOn(service as unknown as { assertManagerPin: () => Promise<void> }, 'assertManagerPin')
    .mockResolvedValue(undefined);
  return { service, prisma, inventory, orders, pin, candado };
}

const datos = { terminalId: 'term', clientSaleId: 'sale-1', managerPin: '1234', cardToRefund: 600 };

describe('TaquillaPosService · revisión con supervisor', () => {
  it('sin orden con esa clave: se libera y queda registrado quién, qué y cuánto pasa a devolución', async () => {
    const { service, prisma, inventory, orders, candado } = build(null);
    const r = await service.reviewSale(datos, 'org-demo', 'sup-1');
    expect(r).toMatchObject({ decision: 'RELEASE', publicId: null });
    expect(prisma.order.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_clientSaleId: { organizationId: 'org-demo', clientSaleId: 'sale-1' },
        },
      })
    );
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'POS_SALE_REVIEW',
        entityId: 'sale-1',
        userId: 'sup-1',
        organizationId: 'org-demo',
        metadata: expect.objectContaining({
          decision: 'RELEASE',
          cardToRefund: 600,
          cashToRefund: 0,
        }),
      }),
    });
    expect(inventory.createHold).not.toHaveBeenCalled();
    expect(orders.createOrder).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
    // La venta queda anulada con lo declarado: después ya no se puede registrar.
    expect(candado.posVenta.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ cerradaPor: 'GERENTE', monto: 600, forma: 'CARD' }),
    });
  });

  it('la venta sí quedó: no se libera ni se registra devolución', async () => {
    const { service, prisma } = build({
      publicId: 'ORD-9',
      status: 'COMPLETED',
      totalAmount: 600,
      currency: 'MXN',
    });
    const r = await service.reviewSale(datos, 'org-demo', 'sup-1');
    expect(r).toMatchObject({ decision: 'SOLD', publicId: 'ORD-9', totalAmount: 600 });
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: expect.objectContaining({ decision: 'SOLD', cardToRefund: 0 }),
      }),
    });
  });

  it('en proceso en el servidor: no se libera', async () => {
    const { service } = build({
      publicId: 'ORD-2',
      status: 'PENDING',
      totalAmount: 1,
      currency: 'MXN',
      createdAt: new Date(Date.now() - 60_000),
    });
    expect((await service.reviewSale(datos, 'org-demo', 'sup-1')).decision).toBe('PENDING');
  });

  /** La transacción de `closeStalePosOrder` con lo que la orden tiene cuando toma el candado. */
  function txCon(statusAlTomarCandado: string, movidas = 1) {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({ status: statusAlTomarCandado }),
        updateMany: jest.fn().mockResolvedValue({ count: movidas }),
      },
      paymentIntent: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    return tx;
  }
  const vieja = () => ({
    id: 'o-1',
    publicId: 'ORD-3',
    status: 'PENDING',
    totalAmount: 900,
    currency: 'MXN',
    createdAt: new Date(Date.now() - 11 * 60_000),
  });

  it('PENDING abandonada (más de 10 min): se cierra con candado y se libera, con registro', async () => {
    const { service, prisma } = build(vieja());
    const tx = txCon('PENDING');
    // La primera transacción cierra la orden; la segunda (la del candado de la venta) es la de siempre.
    prisma.$transaction.mockImplementationOnce((fn: (t: unknown) => unknown) => fn(tx));
    const r = await service.reviewSale(datos, 'org-demo', 'sup-1');
    expect(r).toMatchObject({ decision: 'RELEASE', status: 'CANCELLED', publicId: 'ORD-3' });
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'o-1', status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    expect(tx.paymentIntent.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'o-1', status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: expect.objectContaining({
          decision: 'RELEASE',
          closedStalePending: true,
          cardToRefund: 600,
        }),
      }),
    });
  });

  it('carrera: la liquidación ganó el candado → la venta quedó, no se cancela ni se libera', async () => {
    const { service, prisma } = build(vieja());
    const tx = txCon('COMPLETED');
    prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx));
    const r = await service.reviewSale(datos, 'org-demo', 'sup-1');
    expect(r).toMatchObject({ decision: 'SOLD', status: 'COMPLETED' });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.paymentIntent.updateMany).not.toHaveBeenCalled();
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: expect.objectContaining({ decision: 'SOLD', cardToRefund: 0 }),
      }),
    });
  });

  it('PENDING reciente: no se toca (puede estar cobrándose)', async () => {
    const { service, prisma } = build({ ...vieja(), createdAt: new Date(Date.now() - 9 * 60_000) });
    expect((await service.reviewSale(datos, 'org-demo', 'sup-1')).decision).toBe('PENDING');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('sin PIN válido no se busca ni se registra nada', async () => {
    const { service, prisma, pin } = build(null);
    pin.mockRejectedValue(new UnauthorizedException('PIN inválido'));
    await expect(service.reviewSale(datos, 'org-demo', 'sup-1')).rejects.toThrow('PIN');
    expect(prisma.order.findUnique).not.toHaveBeenCalled();
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  });

  it('una terminal de otra organización no se revisa', async () => {
    const { service, prisma } = build(null, 'org-otra');
    // 400 como «no existe» mientras se usen las apps 1.1.0 (ver assertTerminalInOrg).
    await expect(service.reviewSale(datos, 'org-demo', 'sup-1')).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(prisma.order.findUnique).not.toHaveBeenCalled();
  });

  it('sin clave no se revisa', async () => {
    const { service } = build(null);
    await expect(
      service.reviewSale({ ...datos, clientSaleId: '  ' }, 'org-demo', 'sup-1')
    ).rejects.toThrow('Falta la clave');
  });
});

describe('saleReviewDecision', () => {
  it('libera solo sin venta vigente', () => {
    expect(saleReviewDecision(null)).toBe('RELEASE');
    for (const status of ['FAILED', 'CANCELLED', 'PENDING_REFUND']) {
      expect(saleReviewDecision({ status })).toBe('RELEASE');
    }
    expect(saleReviewDecision({ status: 'PENDING' })).toBe('PENDING');
    for (const status of ['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED']) {
      expect(saleReviewDecision({ status })).toBe('SOLD');
    }
  });
});
