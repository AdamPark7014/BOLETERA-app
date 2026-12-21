import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';
import { SeasonService } from '../season/season.service';

/** Ronda 4 de la auditoría (19-12-2026). */
describe('Ronda 4 · sesión opcional y abonos', () => {
  const ctx = (authorization?: string) => {
    const req: { headers: { authorization?: string }; user?: unknown } = {
      headers: { authorization },
    };
    return {
      req,
      context: { switchToHttp: () => ({ getRequest: () => req }) } as never,
    };
  };

  it('un ticket de SSE no identifica al comprador', async () => {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'u1', purpose: 'sse' }) };
    const guard = new OptionalJwtAuthGuard(jwt as never, { resolveUser: jest.fn() } as never);
    const { req, context } = ctx('Bearer x');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toBeUndefined();
  });

  it('una cuenta revocada entra como invitado, no como su dueño', async () => {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'u1', iat: 1 }) };
    const strategy = { resolveUser: jest.fn().mockRejectedValue(new Error('revocada')) };
    const guard = new OptionalJwtAuthGuard(jwt as never, strategy as never);
    const { req, context } = ctx('Bearer x');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toBeUndefined();
  });

  it('una sesión viva sí identifica', async () => {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'u1', email: 'a@b.mx' }) };
    const strategy = { resolveUser: jest.fn().mockResolvedValue({ sub: 'u1', email: 'a@b.mx' }) };
    const guard = new OptionalJwtAuthGuard(jwt as never, strategy as never);
    const { req, context } = ctx('Bearer x');
    await guard.canActivate(context);
    expect(req.user).toEqual({ sub: 'u1', email: 'a@b.mx' });
  });

  it('crear un abono con funciones de otra organización se rechaza', async () => {
    const prisma = {
      // La consulta va por organización: la función ajena no vuelve, aunque su fecha sí esté dentro de la vigencia.
      event: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'ev-a', title: 'Propia', startsAt: new Date('2027-03-01T02:00:00Z') },
          ]),
      },
      venue: { findFirst: jest.fn() },
      seasonPass: { create: jest.fn() },
    };
    const service = new SeasonService(prisma as never, { log: jest.fn() } as never);
    await expect(
      service.create('org-a', {
        name: 'Abono',
        slug: 'abono',
        seasonLabel: '2027',
        startsAt: '2027-01-01',
        endsAt: '2027-12-31',
        price: 100,
        eventIds: ['ev-a', 'ev-de-otra'],
      })
    ).rejects.toThrow(/no es de esta organización/);
    expect(prisma.event.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-a', id: { in: ['ev-a', 'ev-de-otra'] } },
      })
    );
    expect(prisma.seasonPass.create).not.toHaveBeenCalled();
  });

  it('crear un abono con un recinto ajeno se rechaza', async () => {
    const prisma = {
      event: { count: jest.fn() },
      venue: { findFirst: jest.fn().mockResolvedValue(null) },
      seasonPass: { create: jest.fn() },
    };
    const service = new SeasonService(prisma as never, { log: jest.fn() } as never);
    await expect(
      service.create('org-a', {
        name: 'Abono',
        slug: 'abono',
        seasonLabel: '2027',
        startsAt: '2027-01-01',
        endsAt: '2027-12-31',
        price: 100,
        venueId: 'venue-ajeno',
      })
    ).rejects.toThrow(/recinto no es de esta organización/);
  });
});
