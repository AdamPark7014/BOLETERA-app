import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { RolesGuard } from '../auth/roles.guard';
import { PaymentController } from '../payment/payment.controller';
import { ReportingController } from '../reporting-service/reporting.controller';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

/**
 * Finanzas ve las órdenes (25-12-2026): solo las de su organización, sin códigos de boletos (con ellos se arma un QR
 * válido) y sin exportar compradores. Devuelve dinero; no edita ni cancela. El panel ofrece eso mismo.
 */
type Handler = () => unknown;

function contextFor(
  controller: { prototype: unknown; name: string },
  handler: string,
  request: Record<string, unknown>
): ExecutionContext {
  const method = (controller.prototype as Record<string, Handler>)[handler];
  expect(typeof method).toBe('function');
  return {
    getHandler: () => method,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

const finanzas = { role: 'FINANCE', organizationId: 'org-a', email: 'finanzas@a.test' };

describe('Finanzas: ve las órdenes y devuelve, sin editarlas', () => {
  const roles = new RolesGuard(new Reflector());

  it('pedir las órdenes de otra organización es 403', () => {
    const organization = new OrgAccessGuard();
    const pide = (organizationId: string) =>
      organization.canActivate(
        contextFor(AdminController, 'orderDetail', {
          user: finanzas,
          params: { id: 'o1' },
          query: { organizationId },
        })
      );

    expect(() => pide('org-b')).toThrow(ForbiddenException);
    expect(pide('org-a')).toBe(true);
    // Y el panel sí lo pone: sin este guard, lo de arriba no probaría nada.
    expect(Reflect.getMetadata('__guards__', AdminController)).toContain(OrgAccessGuard);
  });

  it('una orden de otra organización no existe para ella (404: no se confirma que exista)', async () => {
    const findFirst = jest.fn(async () => null);
    const admin = new AdminService(
      { order: { findFirst } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    );

    await expect(admin.getOrderDetail('org-a', 'orden-de-b')).rejects.toBeInstanceOf(
      NotFoundException
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-a' }) })
    );
  });

  it('la ficha se busca en su organización y sale sin códigos ni la respuesta de la pasarela', async () => {
    const admin = {
      getOrderDetail: jest.fn(async () => ({
        id: 'o1',
        payment: { id: 'p1', metadata: { qrToken: 'QR-SECRETO' } },
        refunds: [],
        items: [{ id: 'i1', tickets: [{ id: 't1', code: 'BOL-SECRETO', status: 'SOLD' }] }],
      })),
    };
    const controller = new AdminController(admin as never, {} as never, {} as never);

    const order = await controller.orderDetail({ user: finanzas }, 'o1');

    expect(admin.getOrderDetail).toHaveBeenCalledWith('org-a', 'o1', 'finanzas@a.test');
    expect(order.items[0]!.tickets[0]!.code).toBeNull();
    expect(JSON.stringify(order)).not.toMatch(/SECRETO/);
  });

  it('entra a la lista y a la ficha', () => {
    for (const handler of ['orders', 'orderDetail']) {
      expect(roles.canActivate(contextFor(AdminController, handler, { user: finanzas }))).toBe(
        true
      );
    }
  });

  it('devuelve: pide el reembolso, lo cierra y atiende el cobro repetido', () => {
    const puede = (controller: { prototype: unknown; name: string }, handler: string) =>
      roles.canActivate(contextFor(controller, handler, { user: finanzas }));

    for (const handler of ['refundOrder', 'duplicateCharge']) {
      expect(puede(AdminController, handler)).toBe(true);
    }
    for (const handler of ['createRefund', 'completeManualRefund']) {
      expect(puede(PaymentController, handler)).toBe(true);
    }
  });

  it('no exporta ventas con compradores, ni reenvía el correo, ni cancela', () => {
    expect(
      roles.canActivate(contextFor(ReportingController, 'exportSales', { user: finanzas }))
    ).toBe(false);
    for (const handler of ['resendEmail', 'cancelOrder']) {
      expect(roles.canActivate(contextFor(AdminController, handler, { user: finanzas }))).toBe(
        false
      );
    }
  });
});

describe('«Por devolver» en el panel', () => {
  it('la ven quienes manejan las órdenes; el gerente de recinto no', () => {
    const roles = Reflect.getMetadata('roles', AdminController.prototype.porDevolver);
    expect(roles).toEqual(['ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'FINANCE']);
  });

  it('cuenta y suma, por moneda, solo lo que se debe y se puede cerrar', async () => {
    const orden = (o: Record<string, unknown>) => ({
      status: 'PENDING_REFUND',
      totalAmount: 100,
      currency: 'MXN',
      posOps: null,
      updatedAt: new Date('2026-12-20T00:00:00Z'),
      payment: null,
      refunds: [],
      ...o,
    });
    const pagada = (amount: number, currency: string, dia: string) => ({
      amount,
      currency,
      processedAt: new Date(`${dia}T00:00:00Z`),
    });
    const prisma = {
      order: {
        findMany: jest.fn().mockResolvedValue([
          orden({ id: 'a', payment: pagada(100.1, 'MXN', '2026-12-18') }),
          orden({
            id: 'b',
            payment: pagada(200.2, 'MXN', '2026-12-19'),
            refunds: [
              { amount: 0.3, status: 'COMPLETED' },
              { amount: 50, status: 'PENDING' },
            ],
          }),
          orden({ id: 'c', currency: 'USD', payment: pagada(25, 'USD', '2026-12-21') }),
          // Cobrada en la pasarela sin cobro asentado: al reembolsar se asienta.
          orden({ id: 'd', totalAmount: 10 }),
          // Sin cobro que devolver: nunca se podría cerrar.
          orden({ id: 'e', totalAmount: 999 }),
          orden({ id: 'f', totalAmount: 999, posOps: { exchangeOf: 'x' } }),
          // Ya devuelta entera: no suma ni marca desde cuándo se debe.
          orden({
            id: 'g',
            payment: pagada(50, 'MXN', '2026-12-01'),
            refunds: [{ amount: 50, status: 'COMPLETED' }],
          }),
          // Deshecha con su cobro y sin devolver: se debe.
          orden({ id: 'h', status: 'CANCELLED', payment: pagada(40, 'MXN', '2026-12-22') }),
          // Un cambio de boletos deshecho no cobró el total de la venta nueva.
          orden({
            id: 'i',
            status: 'CANCELLED',
            posOps: { exchangeOf: 'x' },
            payment: pagada(500, 'MXN', '2026-12-02'),
          }),
        ]),
      },
      paymentIntent: { findMany: jest.fn().mockResolvedValue([{ orderId: 'd' }]) },
      posVenta: { findMany: jest.fn().mockResolvedValue([]) },
      resaleCheckout: { findMany: jest.fn().mockResolvedValue([]) },
      seasonPassCheckout: { findMany: jest.fn().mockResolvedValue([]) },
      membershipCheckout: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const r = await AdminService.prototype.porDevolver.call({ prisma } as never, 'org');
    expect(r).toEqual({
      count: 5,
      amounts: [
        { currency: 'MXN', amount: 350 },
        { currency: 'USD', amount: 25 },
      ],
      since: '2026-12-18T00:00:00.000Z',
    });
    const where = {
      organizationId: 'org',
      OR: [
        { status: 'PENDING_REFUND' },
        { status: { in: ['CANCELLED', 'FAILED'] }, payment: { isNot: null } },
      ],
    };
    expect(prisma.order.findMany.mock.calls[0][0]).toMatchObject({ where, skip: 0, take: 500 });
    expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
  });

  it('con más de una tanda no deja nada fuera de la cuenta ni de la suma', async () => {
    const debe = (i: number) => ({
      id: `o${i}`,
      status: 'PENDING_REFUND',
      totalAmount: 1,
      currency: 'MXN',
      posOps: null,
      updatedAt: new Date('2026-12-20T00:00:00Z'),
      payment: { amount: 1, currency: 'MXN', processedAt: new Date('2026-12-19T00:00:00Z') },
      refunds: [],
    });
    const prisma = {
      order: {
        findMany: jest
          .fn()
          .mockImplementation(({ skip }: { skip: number }) =>
            Promise.resolve(Array.from({ length: skip === 0 ? 500 : 3 }, (_, i) => debe(skip + i)))
          ),
      },
      paymentIntent: { findMany: jest.fn().mockResolvedValue([]) },
      posVenta: { findMany: jest.fn().mockResolvedValue([]) },
      resaleCheckout: { findMany: jest.fn().mockResolvedValue([]) },
      seasonPassCheckout: { findMany: jest.fn().mockResolvedValue([]) },
      membershipCheckout: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const r = await AdminService.prototype.porDevolver.call({ prisma } as never, 'org');
    expect(r).toMatchObject({ count: 503, amounts: [{ currency: 'MXN', amount: 503 }] });
    expect(prisma.order.findMany).toHaveBeenCalledTimes(2);
  });
});
