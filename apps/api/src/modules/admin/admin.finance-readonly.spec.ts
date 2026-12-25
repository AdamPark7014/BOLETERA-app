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
