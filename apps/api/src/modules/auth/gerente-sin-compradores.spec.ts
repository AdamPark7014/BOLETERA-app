import { Reflector } from '@nestjs/core';
import { ReportingController } from '../reporting-service/reporting.controller';
import { WaitlistController } from '../waitlist/waitlist.controller';
import { ROLES_KEY } from './roles.decorator';

/** Adam, 25-12-2026: el gerente de recinto no ve datos de compradores (correo, teléfono), tampoco en archivos. */
describe('gerente de recinto · rutas con datos de compradores', () => {
  const rolesOf = (controller: { prototype: object }, method: string): string[] =>
    new Reflector().getAllAndOverride<string[]>(ROLES_KEY, [
      (controller.prototype as Record<string, () => unknown>)[method]!,
      controller as never,
    ]) ?? [];

  it.each([
    [ReportingController, 'exportSales'],
    [WaitlistController, 'listEvent'],
    [WaitlistController, 'listOrg'],
  ])('%p.%s: solo administradores y promotor', (controller, method) => {
    expect([...rolesOf(controller, method)].sort()).toEqual(['ADMIN', 'PROMOTER', 'SUPER_ADMIN']);
  });

  it('conserva los totales', () => {
    expect(rolesOf(WaitlistController, 'stats')).toContain('VENUE_MANAGER');
    expect(rolesOf(ReportingController, 'getChannelPerformance')).toContain('VENUE_MANAGER');
  });
});
