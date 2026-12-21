import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { OrgAccessGuard } from './org-access.guard';

const contexto = (req: Record<string, unknown>) =>
  ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;
const admin = { role: 'ADMIN', organizationId: 'mia' };

describe('OrgAccessGuard', () => {
  const guard = new OrgAccessGuard();

  it('deja pasar a quien pide su organización o no pide ninguna, y publica la suya', () => {
    const req: Record<string, unknown> = { user: admin, body: { organizationId: 'mia' } };
    expect(guard.canActivate(contexto(req))).toBe(true);
    expect(req.scopedOrganizationId).toBe('mia');
    expect(guard.canActivate(contexto({ user: admin }))).toBe(true);
  });

  it('niega otra organización en params, query o body', () => {
    for (const donde of ['params', 'query', 'body'])
      expect(() =>
        guard.canActivate(contexto({ user: admin, [donde]: { organizationId: 'ajena' } }))
      ).toThrow(ForbiddenException);
  });

  it('niega la propia en la URL con otra en el cuerpo (el servicio usaba la del cuerpo)', () => {
    expect(() =>
      guard.canActivate(
        contexto({
          user: admin,
          query: { organizationId: 'mia' },
          body: { organizationId: 'ajena' },
        })
      )
    ).toThrow(ForbiddenException);
  });

  it('niega una lista que lleve otra organización', () => {
    expect(() =>
      guard.canActivate(contexto({ user: admin, query: { orgId: ['mia', 'ajena'] } }))
    ).toThrow(ForbiddenException);
  });

  it('el súper administrador entra a la que pida', () => {
    const req: Record<string, unknown> = {
      user: { role: 'SUPER_ADMIN', organizationId: null },
      params: { orgId: 'otra' },
    };
    expect(guard.canActivate(contexto(req))).toBe(true);
    expect(req.scopedOrganizationId).toBe('otra');
  });
});
