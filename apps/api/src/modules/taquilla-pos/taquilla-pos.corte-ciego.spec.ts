import { ForbiddenException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';
import { TaquillaPosController } from './taquilla-pos.controller';

/**
 * Corte ciego (24-12-2026): ajuste de la organización, apagado por omisión. Solo el administrador de la
 * organización y el superadministrador lo cambian; quien administra la taquilla o el recinto no apaga el control que
 * lo vigila. Cada cambio queda en la bitácora de auditoría con quién lo hizo.
 */
describe('POST taquilla/settings · quién cambia el corte ciego', () => {
  function controlador() {
    const updatePosSettings = jest.fn().mockResolvedValue({ blindCount: true });
    const controller = new TaquillaPosController({ updatePosSettings } as never);
    const llamar = (role: string, body: Record<string, unknown>) =>
      controller.updatePosSettings(
        { user: { sub: 'u1', role, organizationId: 'org-a' } } as never,
        body as never
      );
    return { llamar, updatePosSettings };
  }

  it.each(['TAQUILLA_ADMIN', 'VENUE_MANAGER', 'PROMOTER', 'TAQUILLA_SUPERVISOR'])(
    '%s no puede prender ni apagar el corte ciego',
    async (role) => {
      const { llamar, updatePosSettings } = controlador();
      await expect(llamar(role, { posBlindCount: false })).rejects.toBeInstanceOf(
        ForbiddenException
      );
      expect(updatePosSettings).not.toHaveBeenCalled();
    }
  );

  it.each(['ADMIN', 'SUPER_ADMIN'])(
    '%s sí lo cambia, y el servicio sabe quién fue',
    async (role) => {
      const { llamar, updatePosSettings } = controlador();
      await llamar(role, { posBlindCount: true });
      expect(updatePosSettings).toHaveBeenCalledWith('org-a', { posBlindCount: true }, 'u1');
    }
  );

  it('el administrador de taquilla sigue cambiando los demás ajustes de caja', async () => {
    const { llamar, updatePosSettings } = controlador();
    await llamar('TAQUILLA_ADMIN', { posCashVariancePinThreshold: 80 });
    expect(updatePosSettings).toHaveBeenCalled();
  });
});

describe('TaquillaPosService.updatePosSettings · bitácora del corte ciego', () => {
  function servicio(settings: Record<string, unknown>) {
    const prisma = {
      organization: {
        findUnique: jest.fn().mockResolvedValue({ id: 'org-a', settings }),
        update: jest.fn().mockResolvedValue({}),
      },
      auditEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { service, prisma };
  }

  it('prenderlo deja quién y cuándo en la auditoría', async () => {
    const { service, prisma } = servicio({});
    const r = await service.updatePosSettings('org-a', { posBlindCount: true }, 'u-admin');
    expect(r.blindCount).toBe(true);
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'POS_BLIND_COUNT_ON',
        entityType: 'Organization',
        entityId: 'org-a',
        organizationId: 'org-a',
        userId: 'u-admin',
      }),
    });
  });

  it('apagarlo también queda registrado', async () => {
    const { service, prisma } = servicio({ posBlindCount: true });
    await service.updatePosSettings('org-a', { posBlindCount: false }, 'u-admin');
    expect(prisma.auditEvent.create.mock.calls[0]![0].data.action).toBe('POS_BLIND_COUNT_OFF');
  });

  it('sin cambio real (ya estaba igual) o sin tocar el corte ciego, no escribe en la bitácora', async () => {
    const igual = servicio({ posBlindCount: true });
    await igual.service.updatePosSettings('org-a', { posBlindCount: true }, 'u-admin');
    expect(igual.prisma.auditEvent.create).not.toHaveBeenCalled();
    const otro = servicio({});
    await otro.service.updatePosSettings('org-a', { posCashVariancePinThreshold: 80 }, 'u-admin');
    expect(otro.prisma.auditEvent.create).not.toHaveBeenCalled();
  });
});
