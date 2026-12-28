import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../auth/roles.decorator';
import { TaquillaPosController } from './taquilla-pos.controller';

/**
 * SCANNER (personal de puerta) solo lista funciones y escanea. Con el rol en
 * la clase abría turno, veía cortes Z y llegaba al cobro.
 */
describe('TaquillaPosController · rol SCANNER', () => {
  const reflector = new Reflector();
  const proto = TaquillaPosController.prototype as unknown as Record<string, () => unknown>;
  const rolesOf = (method: string): string[] =>
    reflector.getAllAndOverride<string[]>(ROLES_KEY, [proto[method], TaquillaPosController]) ?? [];

  it('la clase no admite SCANNER', () => {
    expect(reflector.get<string[]>(ROLES_KEY, TaquillaPosController)).not.toContain('SCANNER');
  });

  it('SCANNER sí lista funciones y escanea', () => {
    expect(rolesOf('events')).toContain('SCANNER');
    expect(rolesOf('scanBarcode')).toContain('SCANNER');
  });

  it('SCANNER no abre turno, no cobra ni ve cortes', () => {
    const otros = Object.getOwnPropertyNames(TaquillaPosController.prototype).filter(
      (m) => m !== 'constructor' && m !== 'events' && m !== 'scanBarcode'
    );
    expect(otros.length).toBeGreaterThan(5);
    for (const m of otros) expect(rolesOf(m)).not.toContain('SCANNER');
  });
});

describe('TaquillaPosController · cerrar desde el panel una caja abierta', () => {
  const cierra = (user: Record<string, unknown>, body: Record<string, unknown> = {}) => {
    const closeOpenSession = jest.fn().mockResolvedValue({ status: 'CLOSED' });
    const assertSessionInOrg = jest.fn();
    const c = new TaquillaPosController({ closeOpenSession, assertSessionInOrg } as never);
    const datos = { closingCashCounted: 100, motivo: 'Se fue sin cerrar', ...body };
    const sale = c.closeOpenSession({ user } as never, 's1', datos);
    return { sale, closeOpenSession, assertSessionInOrg, datos };
  };

  it('solo quien ya puede ver las cajas abiertas; ni el cajero ni el promotor', () => {
    const proto = TaquillaPosController.prototype as unknown as Record<string, () => unknown>;
    const roles = new Reflector().get<string[]>(ROLES_KEY, proto.closeOpenSession!);
    expect(roles).toEqual(new Reflector().get<string[]>(ROLES_KEY, proto.openSessions!));
    for (const rol of ['TAQUILLA', 'PROMOTER', 'SCANNER']) expect(roles).not.toContain(rol);
  });

  it('la organización y quién cierra salen de la sesión, no del cuerpo', async () => {
    const { sale, closeOpenSession, assertSessionInOrg, datos } = cierra(
      { sub: 'super-1', role: 'TAQUILLA_SUPERVISOR', organizationId: 'org1' },
      { organizationId: 'otra' }
    );
    await sale;
    expect(assertSessionInOrg).toHaveBeenCalledWith('s1', 'org1');
    expect(closeOpenSession).toHaveBeenCalledWith('s1', 'super-1', datos);
  });

  it('un superadministrador sin organización elegida no cierra nada', async () => {
    const { sale, closeOpenSession } = cierra({ sub: 'sa', role: 'SUPER_ADMIN' });
    await expect(sale).rejects.toMatchObject({ status: 403 });
    expect(closeOpenSession).not.toHaveBeenCalled();
  });
});

describe('TaquillaPosController · gerente de recinto (Adam, 25-12-2026)', () => {
  const reflector = new Reflector();
  const proto = TaquillaPosController.prototype as unknown as Record<string, () => unknown>;
  const rolesOf = (method: string): string[] =>
    reflector.getAllAndOverride<string[]>(ROLES_KEY, [proto[method], TaquillaPosController]) ?? [];

  it('no busca ni entrega órdenes; vende y hace su corte', () => {
    for (const m of ['willcallLookup', 'willcallFulfill']) {
      expect(rolesOf(m)).not.toContain('VENUE_MANAGER');
      for (const rol of ['TAQUILLA', 'TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'ADMIN'])
        expect(rolesOf(m)).toContain(rol);
    }
    for (const m of ['startSession', 'createHold', 'quickCheckout', 'sessionSummary', 'endSession'])
      expect(rolesOf(m)).toContain('VENUE_MANAGER');
  });

  it('las ventas pendientes le llegan sin el nombre del cliente', async () => {
    const venta = { clientSaleId: 'v1', total: 100, cliente: 'Persona de prueba' };
    const c = new TaquillaPosController({
      listPendingSales: jest.fn().mockResolvedValue([venta]),
    } as never);
    const pide = (role: string) =>
      c.pendingSales({ user: { sub: 'u1', role, organizationId: 'org1' } } as never);
    expect(await pide('VENUE_MANAGER')).toEqual([{ clientSaleId: 'v1', total: 100 }]);
    expect(await pide('ADMIN')).toEqual([venta]);
  });

  it('anula solo ventas suyas; el supervisor, las de su organización', async () => {
    const voidOrder = jest.fn();
    const c = new TaquillaPosController({ voidOrder, assertOrderInOrg: jest.fn() } as never);
    for (const role of ['TAQUILLA', 'VENUE_MANAGER', 'TAQUILLA_SUPERVISOR', 'ADMIN'])
      await c.voidOrder(
        { user: { sub: 'u1', role, organizationId: 'org1' } } as never,
        { orderId: 'o1', cashierId: 'otro' } as never
      );
    expect(voidOrder.mock.calls.map((a) => a[0].cashierId)).toEqual([
      'u1',
      'u1',
      undefined,
      undefined,
    ]);
  });

  it('comparte y corrige solo ventas suyas; los demás, las de su organización', async () => {
    const updateBuyer = jest.fn();
    const shareLink = jest.fn();
    const c = new TaquillaPosController({ updateBuyer, shareLink } as never);
    for (const role of ['VENUE_MANAGER', 'TAQUILLA_SUPERVISOR'])
      await c.shareLink({ user: { sub: 'u1', role, organizationId: 'org1' } } as never, 'o1');
    expect(shareLink.mock.calls.map((a) => a[3])).toEqual(['u1', undefined]);
    for (const role of ['VENUE_MANAGER', 'TAQUILLA_SUPERVISOR'])
      await c.updateBuyer({ user: { sub: 'u1', role, organizationId: 'org1' } } as never, 'o1', {});
    expect(updateBuyer.mock.calls.map((a) => a[4])).toEqual(['u1', undefined]);
  });

  it('su corte trae sus ventas y montos, sin el correo del comprador', async () => {
    const c = new TaquillaPosController({
      getSessionSummary: jest.fn(async () => ({
        totalSales: 500,
        recentSales: [{ orderId: 'o1', total: 500, buyerEmail: 'comprador@example.com' }],
      })),
      getPosSettings: jest.fn().mockResolvedValue({ blindCount: false }),
    } as never);
    const pide = (role: string) =>
      c.sessionSummary({ user: { sub: 'u1', role, organizationId: 'org1' } } as never, 's1');
    expect(await pide('VENUE_MANAGER')).toEqual({
      totalSales: 500,
      recentSales: [{ orderId: 'o1', total: 500 }],
    });
    expect((await pide('TAQUILLA')).recentSales[0]).toMatchObject({
      buyerEmail: 'comprador@example.com',
    });
  });
});
