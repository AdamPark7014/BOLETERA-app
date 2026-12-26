import { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgAccessGuard } from '../auth/org-access.guard';
import { RolesGuard } from '../auth/roles.guard';
import { PaidDeliveryController } from './paid-delivery.controller';
import { PaidDeliveryService } from './paid-delivery.service';

const guardia = new RolesGuard(new Reflector());

const peticion = (metodo: 'revisar' | 'entregar', role: string) =>
  ({
    getHandler: () => PaidDeliveryController.prototype[metodo],
    getClass: () => PaidDeliveryController,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  }) as unknown as ExecutionContext;

describe('quién puede entregar una compra cobrada sin boletos', () => {
  it('las dos rutas piden sesión, rol y organización', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, PaidDeliveryController)).toEqual([
      JwtAuthGuard,
      RolesGuard,
      OrgAccessGuard,
    ]);
  });

  it.each(['revisar', 'entregar'] as const)(
    '%s: solo ADMIN y SUPER_ADMIN (el gerente de recinto no)',
    (metodo) => {
      const entran = Object.values(UserRole).filter((r) =>
        guardia.canActivate(peticion(metodo, r))
      );
      expect(entran.sort()).toEqual(['ADMIN', 'SUPER_ADMIN']);
    }
  );
});

describe('una compra de otra organización', () => {
  // La orden es de `org-a`: la base solo la devuelve si se pide por ella (o sin filtro, como el super administrador).
  const base = {
    order: {
      findFirst: jest.fn(async ({ where }: { where: { organizationId?: string } }) =>
        where.organizationId && where.organizationId !== 'org-a' ? null : { id: 'o1' }
      ),
    },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(base),
  };
  const controlador = new PaidDeliveryController(
    new PaidDeliveryService(base as never, {} as never)
  );
  const de = (organizationId: string, scopedOrganizationId?: string) => ({
    user: { sub: 'u1', role: 'ADMIN', organizationId },
    scopedOrganizationId,
  });

  it.each([
    ['la de su sesión', de('org-b')],
    ['la que resolvió el guardia', de('org-a', 'org-b')],
  ])('404 al consultar y al entregar, filtrando por %s', async (_, peticionAjena) => {
    base.order.findFirst.mockClear();
    await expect(controlador.revisar(peticionAjena, 'o1')).rejects.toMatchObject({ status: 404 });
    await expect(controlador.entregar(peticionAjena, 'o1', {})).rejects.toMatchObject({
      status: 404,
    });
    for (const [args] of base.order.findFirst.mock.calls) {
      expect(args.where.organizationId).toBe('org-b');
    }
  });
});
