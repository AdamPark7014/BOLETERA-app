import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventOrgAccessGuard } from './event-org-access.guard';

/**
 * La guardia tiene que validar el MISMO evento que usa el handler. Leía params → query → body y se quedaba con el
 * primero: con `?eventId=<mío>` en la URL y `eventId: <ajeno>` en el cuerpo aprobaba el mío y `POST
 * /inventory/staff/holds` apartaba en el ajeno (25-12-2026).
 */
const dueños: Record<string, string> = { mio: 'mia', otroMio: 'mia', ajeno: 'ajena' };
const prisma = {
  event: {
    findUnique: async ({ where: { id } }: { where: { id: string } }) =>
      dueños[id] ? { organizationId: dueños[id] } : null,
  },
} as unknown as PrismaService;

const contexto = (req: Record<string, unknown>) =>
  ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;
const admin = { role: 'ADMIN', organizationId: 'mia' };
const taquilla = { role: 'TAQUILLA', organizationId: 'mia' };

describe('EventOrgAccessGuard', () => {
  const guard = new EventOrgAccessGuard(prisma);
  const pasa = (req: Record<string, unknown>) => guard.canActivate(contexto(req));

  it('deja pasar el evento propio en la ruta, la query o el cuerpo y publica la organización', async () => {
    for (const donde of ['params', 'query', 'body']) {
      const req: Record<string, unknown> = { user: taquilla, [donde]: { eventId: 'mio' } };
      await expect(pasa(req)).resolves.toBe(true);
      expect(req.scopedOrganizationId).toBe('mia');
    }
  });

  it('niega el evento de otra organización en cualquiera de los tres', async () => {
    for (const donde of ['params', 'query', 'body']) {
      await expect(pasa({ user: admin, [donde]: { eventId: 'ajeno' } })).rejects.toThrow(
        ForbiddenException
      );
    }
  });

  it('niega el propio en la query con el ajeno en el cuerpo (el handler usa el del cuerpo)', async () => {
    await expect(
      pasa({ user: taquilla, query: { eventId: 'mio' }, body: { eventId: 'ajeno' } })
    ).rejects.toThrow(ForbiddenException);
  });

  it('niega el propio en la ruta con el ajeno en la query o en el cuerpo', async () => {
    await expect(
      pasa({ user: admin, params: { eventId: 'mio' }, body: { eventId: 'ajeno' } })
    ).rejects.toThrow(ForbiddenException);
    await expect(
      pasa({ user: admin, params: { eventId: 'mio' }, query: { eventId: 'ajeno' } })
    ).rejects.toThrow(ForbiddenException);
  });

  it('niega dos eventos distintos aunque ambos sean propios (no se sabe cuál usará el handler)', async () => {
    await expect(
      pasa({ user: admin, query: { eventId: 'mio' }, body: { eventId: 'otroMio' } })
    ).rejects.toThrow(ForbiddenException);
  });

  it('niega una forma rara: lista, objeto, vacío o nulo, aunque otro sitio traiga el propio', async () => {
    for (const raro of [['mio', 'ajeno'], ['ajeno'], { in: ['ajeno'] }, '', null, 7]) {
      await expect(
        pasa({ user: admin, query: { eventId: 'mio' }, body: { eventId: raro } })
      ).rejects.toThrow(ForbiddenException);
    }
  });

  it('deja pasar cuando todos los sitios dicen el mismo evento', async () => {
    await expect(
      pasa({
        user: admin,
        params: { eventId: 'mio' },
        query: { eventId: 'mio' },
        body: { eventId: 'mio' },
      })
    ).resolves.toBe(true);
  });

  it('el súper administrador cruza organizaciones, pero tampoco puede mezclar dos eventos', async () => {
    const jefe = { role: 'SUPER_ADMIN', organizationId: null };
    const req: Record<string, unknown> = { user: jefe, body: { eventId: 'ajeno' } };
    await expect(pasa(req)).resolves.toBe(true);
    expect(req.scopedOrganizationId).toBe('ajena');
    await expect(
      pasa({ user: jefe, query: { eventId: 'mio' }, body: { eventId: 'ajeno' } })
    ).rejects.toThrow(ForbiddenException);
  });

  it('sin evento o con uno que no existe, no pasa', async () => {
    await expect(pasa({ user: admin })).rejects.toThrow(ForbiddenException);
    await expect(pasa({ user: admin, body: { eventId: 'nadie' } })).rejects.toThrow(
      NotFoundException
    );
  });
});
