import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AutomationController, AutomationInternalController } from './automation.controller';
import { InternalSecretGuard } from './internal-secret.guard';

const STRONG_SECRET = 'a3f9c2e8b1d44f6a9c0e7b25d8f1a6c3e4b9d2f7a8c1e5b0d3f6a9c2e7b4d1f8';

function contextWith(headers: Record<string, unknown>) {
  return { switchToHttp: () => ({ getRequest: () => ({ headers }) }) } as never;
}

describe('InternalSecretGuard', () => {
  const original = {
    INTERNAL_API_SECRET: process.env.INTERNAL_API_SECRET,
    JWT_SECRET: process.env.JWT_SECRET,
  };
  afterEach(() => {
    process.env.INTERNAL_API_SECRET = original.INTERNAL_API_SECRET;
    process.env.JWT_SECRET = original.JWT_SECRET;
    if (original.INTERNAL_API_SECRET === undefined) delete process.env.INTERNAL_API_SECRET;
    if (original.JWT_SECRET === undefined) delete process.env.JWT_SECRET;
  });

  it('acepta el secreto correcto', () => {
    process.env.INTERNAL_API_SECRET = STRONG_SECRET;

    expect(
      new InternalSecretGuard().canActivate(contextWith({ 'x-internal-secret': STRONG_SECRET }))
    ).toBe(true);
  });

  it('rechaza sin cabecera, con secreto equivocado o con un arreglo', () => {
    process.env.INTERNAL_API_SECRET = STRONG_SECRET;
    const guard = new InternalSecretGuard();

    expect(() => guard.canActivate(contextWith({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(contextWith({ 'x-internal-secret': 'otro' }))).toThrow(
      UnauthorizedException
    );
    expect(() => guard.canActivate(contextWith({ 'x-internal-secret': [STRONG_SECRET] }))).toThrow(
      UnauthorizedException
    );
  });

  it('falla cerrado si el servidor no tiene un secreto utilizable (débil o ausente)', () => {
    delete process.env.INTERNAL_API_SECRET;
    delete process.env.JWT_SECRET;
    expect(() =>
      new InternalSecretGuard().canActivate(contextWith({ 'x-internal-secret': 'cualquiera' }))
    ).toThrow(UnauthorizedException);

    process.env.INTERNAL_API_SECRET = 'corto';
    expect(() =>
      new InternalSecretGuard().canActivate(contextWith({ 'x-internal-secret': 'corto' }))
    ).toThrow(UnauthorizedException);
  });
});

function routes(controller: { prototype: object }) {
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor' && typeof proto[name] === 'function')
    .map((name) => {
      const handler = proto[name] as object;
      return {
        name,
        method: Reflect.getMetadata(METHOD_METADATA, handler) as number,
        path: Reflect.getMetadata(PATH_METADATA, handler) as string,
        roles: Reflect.getMetadata('roles', handler) as string[] | undefined,
      };
    });
}

describe('AutomationController (pantalla del panel)', () => {
  it('exige sesión, rol y organización resuelta', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AutomationController) as unknown[];

    expect(guards).toEqual([JwtAuthGuard, RolesGuard, OrgAccessGuard]);
    expect(Reflect.getMetadata(PATH_METADATA, AutomationController)).toBe('admin/automations');
  });

  it('solo ADMIN y SUPER_ADMIN, en las dos rutas', () => {
    const list = routes(AutomationController);

    expect(list.map((r) => `${r.method}:${r.path}`).sort()).toEqual([
      '0:/',
      '1:notifications/retry',
    ]);
    for (const route of list) expect(route.roles).toEqual(['ADMIN', 'SUPER_ADMIN']);
  });

  it('no expone ninguna ruta que vacíe la cola de avisos', () => {
    const names = routes(AutomationController).map((r) => r.name.toLowerCase());
    const paths = routes(AutomationController).map((r) => String(r.path).toLowerCase());

    expect(
      names.some((n) => n.includes('clear') || n.includes('empty') || n.includes('purge'))
    ).toBe(false);
    expect(paths.some((p) => p.includes('clear') || p.includes('empty'))).toBe(false);
  });

  it('el actor sale del token (no del cuerpo ni de la URL)', () => {
    const service = { overview: jest.fn(), retryNotifications: jest.fn() };
    const controller = new AutomationController(service as never);
    const user = { role: 'ADMIN', organizationId: 'org1' };

    controller.overview({ user });
    controller.retryNotifications({ user });

    expect(service.overview).toHaveBeenCalledWith(user);
    expect(service.retryNotifications).toHaveBeenCalledWith(user);
  });
});

describe('AutomationInternalController (worker -> API)', () => {
  it('va detrás del secreto interno y NO usa sesión de usuario', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AutomationInternalController) as unknown[];

    expect(guards).toEqual([InternalSecretGuard]);
    expect(Reflect.getMetadata(PATH_METADATA, AutomationInternalController)).toBe(
      'internal/automation'
    );
  });

  it('expone exactamente las cuatro rutas que llama el worker', () => {
    const paths = routes(AutomationInternalController)
      .map((r) => r.path)
      .sort();

    expect(paths).toEqual([
      'drain-outbox',
      'event-reminders',
      'expire-waitlist-claims',
      'reconciliation-checks',
    ]);
  });
});
