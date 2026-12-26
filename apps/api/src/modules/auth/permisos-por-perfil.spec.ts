import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import type { ExecutionContext, Type } from '@nestjs/common';
import { BillingController } from '../billing/billing.controller';
import { MetricsController } from '../metrics/metrics.controller';
import { assertCanModifyMember, grantableRoles } from '../organization/team-role';
import { OrganizationController } from '../organization/organization.controller';
import { OrganizationService } from '../organization/organization.service';
import { ChargeRulesController } from '../pricing/charge-rules.controller';
import { PricingController } from '../pricing/pricing.controller';
import { INVITABLE_ROLES, InvitationsService } from './invitations.service';
import { RolesGuard } from './roles.guard';

const guardia = new RolesGuard(new Reflector());
function deja(rol: string, controlador: Type<unknown>, metodo: string): boolean {
  const handler = (controlador.prototype as Record<string, unknown>)[metodo];
  if (typeof handler !== 'function') throw new Error(`${controlador.name}.${metodo} no existe`);
  return guardia.canActivate({
    getHandler: () => handler,
    getClass: () => controlador,
    switchToHttp: () => ({ getRequest: () => ({ user: { role: rol } }) }),
  } as unknown as ExecutionContext);
}

describe('Finanzas · Facturación y Comisiones e IVA', () => {
  it.each([
    [BillingController, 'getProfile'],
    [BillingController, 'list'],
    [PricingController, 'readRates'],
    [ChargeRulesController, 'list'],
    [ChargeRulesController, 'preview'],
    [ChargeRulesController, 'fiscal'],
  ] as Array<[Type<unknown>, string]>)('consulta %p.%s', (controlador, metodo) => {
    expect(deja('FINANCE', controlador, metodo)).toBe(true);
    expect(deja('ADMIN', controlador, metodo)).toBe(true);
    for (const rol of ['MARKETING', 'AUDITOR', 'SUPPORT', 'TAQUILLA', 'ARTIST', 'CUSTOMER'])
      expect(deja(rol, controlador, metodo)).toBe(false);
  });

  it.each([
    [BillingController, 'upsertProfile'],
    [BillingController, 'stamp'],
    [PricingController, 'saveRates'],
    [ChargeRulesController, 'create'],
    [ChargeRulesController, 'update'],
    [ChargeRulesController, 'disable'],
    [ChargeRulesController, 'setFiscal'],
    [OrganizationController, 'update'],
    [OrganizationController, 'invite'],
    [OrganizationController, 'updateMember'],
  ] as Array<[Type<unknown>, string]>)('no cambia nada: %p.%s', (controlador, metodo) => {
    expect(deja('FINANCE', controlador, metodo)).toBe(false);
    expect(deja('ADMIN', controlador, metodo)).toBe(true);
  });

  it('de la organización solo recibe las comisiones', async () => {
    expect(deja('FINANCE', OrganizationController, 'get')).toBe(true);
    const findUnique = jest.fn().mockResolvedValue({ id: 'org-1' });
    const ctrl = new OrganizationController(
      new OrganizationService({ organization: { findUnique } } as never, {} as never)
    );
    await ctrl.get({ user: { role: 'FINANCE' } }, 'org-1');
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'org-1' },
      select: {
        id: true,
        name: true,
        commissionRate: true,
        resaleCommission: true,
        allowResale: true,
        feesInclusive: true,
      },
    });
  });

  it('no recibe la llave del PAC, solo si hay una', async () => {
    const perfil = (pacApiKey: string | null) =>
      new BillingController({
        getFiscalProfile: async () => ({ rfc: 'XAXX010101000', pacApiKey }),
      } as never);
    const pide = (rol: string, llave: string | null) =>
      perfil(llave).getProfile('org-1', { user: { role: rol } });
    expect(await pide('FINANCE', 'llave-de-prueba')).toEqual({
      rfc: 'XAXX010101000',
      pacApiKey: '••••',
    });
    expect((await pide('FINANCE', null))?.pacApiKey).toBeNull();
    expect((await pide('ADMIN', 'llave-de-prueba'))?.pacApiKey).toBe('llave-de-prueba');
  });
});

describe('Invitaciones por perfil', () => {
  const servicio = new InvitationsService({
    organization: { findUnique: jest.fn().mockResolvedValue(null) },
  } as never);
  const invita = (role: UserRole, inviterRole: string) =>
    servicio.createInvitation({
      organizationId: 'org-1',
      inviterOrganizationId: 'org-1',
      email: 'nuevo@example.test',
      role,
      inviterRole,
    });

  it('a Finanzas la invita un administrador y nadie más', async () => {
    // Pasa los permisos y llega a buscar la organización (que aquí no existe).
    await expect(invita(UserRole.FINANCE, 'ADMIN')).rejects.toMatchObject({ status: 404 });
    await expect(invita(UserRole.FINANCE, 'SUPER_ADMIN')).rejects.toMatchObject({ status: 404 });
    for (const rol of ['PROMOTER', 'FINANCE', 'VENUE_MANAGER', 'TAQUILLA_ADMIN'])
      await expect(invita(UserRole.FINANCE, rol)).rejects.toMatchObject({ status: 403 });
  });

  it('el alta directa del equipo sigue la misma regla y no crea nada si no toca', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'u9' });
    const equipo = new OrganizationService(
      { user: { findFirst: jest.fn().mockResolvedValue(null), create } } as never,
      { log: jest.fn() } as never
    );
    const alta = (role: UserRole, actor: string) =>
      equipo.inviteTeamMember(
        'org-1',
        { email: 'fin@example.test', firstName: 'Ana', lastName: 'Paz', role, password: 'x' },
        { sub: 'u1', role: actor, organizationId: 'org-1' }
      );
    await expect(alta(UserRole.FINANCE, 'PROMOTER')).rejects.toMatchObject({ status: 403 });
    await expect(alta(UserRole.ARTIST, 'ADMIN')).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
    await expect(alta(UserRole.FINANCE, 'ADMIN')).resolves.toEqual({ id: 'u9' });
  });

  it('tampoco se llega a Finanzas cambiando el rol de alguien', () => {
    const persona = { id: 'u2', role: UserRole.SCANNER, organizationId: 'org-1' };
    const cambia = (role: string) => () =>
      assertCanModifyMember({ sub: 'u1', role, organizationId: 'org-1' }, persona, {
        role: UserRole.FINANCE,
      });
    expect(cambia('PROMOTER')).toThrow(/rol por encima/);
    expect(cambia('ADMIN')).not.toThrow();
  });

  it('a un artista ya no se le invita; el rol sigue existiendo', async () => {
    expect(INVITABLE_ROLES).not.toContain(UserRole.ARTIST);
    await expect(invita(UserRole.ARTIST, 'ADMIN')).rejects.toMatchObject({ status: 400 });
    expect(grantableRoles('ADMIN')).toContain(UserRole.ARTIST);
  });
});

describe('Mercadotecnia, Auditoría y Atención a clientes', () => {
  it.each(['MARKETING', 'AUDITOR'])('%s consulta Hoy y Reportes', (rol) => {
    expect(deja(rol, MetricsController, 'today')).toBe(true);
    expect(deja(rol, MetricsController, 'executive')).toBe(true);
  });

  it('Liquidaciones: Auditoría y Finanzas sí; Mercadotecnia y gerente de recinto no', () => {
    const ve = (rol: string) => deja(rol, MetricsController, 'settlements');
    expect(['ADMIN', 'FINANCE', 'AUDITOR'].map(ve)).toEqual([true, true, true]);
    expect(['MARKETING', 'VENUE_MANAGER', 'SUPPORT'].map(ve)).toEqual([false, false, false]);
  });

  it('Atención a clientes todavía no entra', () => {
    expect(deja('SUPPORT', MetricsController, 'today')).toBe(false);
    expect(deja('SUPPORT', MetricsController, 'executive')).toBe(false);
  });
});
