import { ExecutionContext, NotFoundException, ConflictException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { AdminController } from '../admin/admin.controller';
import { EventPromotersController, PromoterPortalController } from './promoter-portal.controller';
import { PromoterPortalService, generatePassword } from './promoter-portal.service';

/**
 * Regla de Adam (12-12-2026): el admin crea al promotor desde el evento y el promotor solo ve ESE evento,
 * sin el margen interno (cargo por servicio y comisión).
 */
function ctx(cls: object, handler: string, role: string): ExecutionContext {
  const fn = (cls as { prototype: Record<string, unknown> }).prototype[handler];
  return {
    getHandler: () => fn,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  } as unknown as ExecutionContext;
}

describe('Promotor por evento · guardia', () => {
  const guard = new RolesGuard(new Reflector());

  it('el promotor entra a su portal', () => {
    expect(guard.canActivate(ctx(PromoterPortalController, 'events', 'PROMOTER'))).toBe(true);
    expect(guard.canActivate(ctx(PromoterPortalController, 'summary', 'PROMOTER'))).toBe(true);
    expect(guard.canActivate(ctx(PromoterPortalController, 'salesCsv', 'PROMOTER'))).toBe(true);
    expect(guard.canActivate(ctx(PromoterPortalController, 'buyerTypes', 'PROMOTER'))).toBe(true);
    expect(guard.canActivate(ctx(PromoterPortalController, 'salesMatrix', 'PROMOTER'))).toBe(true);
  });

  it('el promotor ya no entra a rutas del admin aunque las listen para PROMOTER', () => {
    expect(guard.canActivate(ctx(AdminController, 'dashboard', 'PROMOTER'))).toBe(false);
  });

  it('solo el equipo de la boletera da de alta promotores', () => {
    expect(guard.canActivate(ctx(EventPromotersController, 'create', 'PROMOTER'))).toBe(false);
    expect(guard.canActivate(ctx(EventPromotersController, 'create', 'ADMIN'))).toBe(true);
    expect(guard.canActivate(ctx(EventPromotersController, 'revoke', 'SUPER_ADMIN'))).toBe(true);
  });
});

describe('Promotor por evento · servicio', () => {
  const event = {
    id: 'ev1',
    title: 'Concierto',
    slug: 'concierto',
    image: null,
    status: 'PUBLISHED',
    startsAt: new Date('2027-01-08T02:00:00Z'),
    organizationId: 'org1',
    venue: { name: 'Arena', city: 'CDMX' },
  };

  function prismaMock(access: { revokedAt: Date | null } | null) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = {
      event: { findUnique: jest.fn().mockResolvedValue(event), findMany: jest.fn() },
      eventPromoterAccess: {
        findUnique: jest.fn().mockResolvedValue(access),
        upsert: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      offer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'o1',
            name: 'Platea',
            zone: 'PLATEA',
            basePrice: 1000,
            totalQuantity: 10,
            soldQuantity: 4,
            remainingQuantity: 6,
            holdQuantity: 0,
          },
        ]),
      },
      ticket: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(2) },
      orderItem: {
        groupBy: jest
          .fn()
          .mockResolvedValue([{ offerId: 'o1', _sum: { subtotal: 4000, quantity: 4 } }]),
      },
      order: {
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 2 },
          _sum: {
            subtotal: 4000,
            discountAmount: 0,
            fees: 480,
            commissionAmount: 300,
            taxAmount: 0,
            totalAmount: 4480,
          },
        }),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      user: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    } as Record<string, any>;
    m.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(m));
    return m;
  }
  const audit = { log: jest.fn() };

  it('un promotor sin acceso no ve el evento (404)', async () => {
    const svc = new PromoterPortalService(prismaMock(null) as never, audit as never);
    await expect(
      svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('ventas por tipo de comprador: General primero, cortesías fuera y 404 sin acceso', async () => {
    const m = prismaMock({ revokedAt: null });
    m.orderItem.groupBy.mockResolvedValue([
      { buyerTypeName: null, offerId: 'o1', _sum: { quantity: 3, subtotal: 3000 } },
      { buyerTypeName: 'Niño', offerId: 'o1', _sum: { quantity: 1, subtotal: 500 } },
    ]);
    const svc = new PromoterPortalService(m as never, audit as never);
    const res = await svc.buyerTypes(
      { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' },
      'ev1'
    );
    expect(res.totalTickets).toBe(4);
    expect(res.totalRevenue).toBe(3500);
    expect(res.types.map((t) => [t.type, t.tickets, t.share])).toEqual([
      ['General', 3, 75],
      ['Niño', 1, 25],
    ]);
    expect(res.types[1].zones).toEqual([{ zone: 'Platea', tickets: 1, revenue: 500 }]);
    expect(m.orderItem.groupBy.mock.calls[0][0].where.order.channel).toEqual({ not: 'COURTESY' });

    const sinAcceso = new PromoterPortalService(prismaMock(null) as never, audit as never);
    await expect(
      sinAcceso.buyerTypes({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('ventas cruzadas: una celda por zona, día, canal y tipo; sin cargo ni comisión y 404 sin acceso', async () => {
    const m = prismaMock({ revokedAt: null });
    m.$queryRaw.mockResolvedValue([
      {
        offerId: 'o1',
        day: new Date('2026-12-13T00:00:00Z'),
        channel: 'WEB',
        buyerType: null,
        tickets: 3n,
        revenue: 3000,
        orders: 2n,
      },
      {
        offerId: 'o1',
        day: new Date('2026-12-14T00:00:00Z'),
        channel: 'TAQUILLA',
        buyerType: 'Niño',
        tickets: 1n,
        revenue: 500,
        orders: 1n,
      },
    ]);
    const svc = new PromoterPortalService(m as never, audit as never);
    const res = await svc.salesMatrix(
      { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' },
      'ev1'
    );
    expect(res.zones).toEqual([{ offerId: 'o1', name: 'Platea', price: 1000, capacity: 10 }]);
    expect(res.cells).toEqual([
      {
        offerId: 'o1',
        day: '2026-12-13',
        channel: 'WEB',
        buyerType: 'General',
        tickets: 3,
        revenue: 3000,
        orders: 2,
      },
      {
        offerId: 'o1',
        day: '2026-12-14',
        channel: 'TAQUILLA',
        buyerType: 'Niño',
        tickets: 1,
        revenue: 500,
        orders: 1,
      },
    ]);
    expect(JSON.stringify(res)).not.toMatch(/fee|commission|margin/i);

    const sinAcceso = new PromoterPortalService(prismaMock(null) as never, audit as never);
    await expect(
      sinAcceso.salesMatrix({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('un promotor con acceso quitado no ve el evento', async () => {
    const svc = new PromoterPortalService(
      prismaMock({ revokedAt: new Date() }) as never,
      audit as never
    );
    await expect(
      svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('el promotor ve ventas y aforo pero nunca el margen interno', async () => {
    const svc = new PromoterPortalService(prismaMock({ revokedAt: null }) as never, audit as never);
    const r = await svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1');
    expect(r.totals).toMatchObject({ capacity: 10, sold: 4, ticketRevenue: 4000, checkedIn: 2 });
    expect('internal' in r).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/commission|serviceFees|ourMargin|collected/);
  });

  it('Resumen, Zonas y Días salen de las mismas partidas (Concierto Demo: $18,620 contra $11,700)', async () => {
    const m = prismaMock({ revokedAt: null });
    m.orderItem.groupBy.mockResolvedValue([
      { offerId: 'o1', _sum: { subtotal: 11700, quantity: 6 } },
    ]);
    m.order.aggregate.mockResolvedValue({
      _count: { _all: 7 },
      _sum: {
        subtotal: 18620,
        discountAmount: 0,
        fees: 0,
        commissionAmount: 0,
        taxAmount: 0,
        totalAmount: 18620,
      },
    });
    m.$queryRaw.mockResolvedValueOnce([
      { day: new Date('2026-12-01T00:00:00Z'), orders: 6n, tickets: 6n, revenue: 11700 },
    ]);
    const svc = new PromoterPortalService(m as never, audit as never);
    const r = await svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1');
    const zonas = r.zones.reduce((n, z) => n + z.revenue, 0);
    const dias = r.daily.reduce((n, d) => n + d.revenue, 0);
    expect(r.totals.ticketRevenue).toBe(11700);
    expect(zonas).toBe(11700);
    expect(dias).toBe(11700);
  });

  it('el admin de la boletera ve además el margen', async () => {
    const svc = new PromoterPortalService(prismaMock(null) as never, audit as never);
    const r = await svc.summary({ sub: 'a1', role: 'ADMIN', organizationId: 'org1' }, 'ev1');
    expect(r).toMatchObject({
      internal: { collected: 4480, serviceFees: 480, commission: 300, ourMargin: 780 },
    });
  });

  it('un admin de otra organización no ve el evento', async () => {
    const svc = new PromoterPortalService(prismaMock(null) as never, audit as never);
    await expect(
      svc.summary({ sub: 'a2', role: 'ADMIN', organizationId: 'otra' }, 'ev1')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('no convierte en promotor una cuenta de cliente existente', async () => {
    const prisma = prismaMock(null);
    prisma.user.findUnique.mockResolvedValue({ id: 'c1', role: 'CUSTOMER', organizationId: null });
    const svc = new PromoterPortalService(prisma as never, audit as never);
    await expect(
      svc.createPromoter({ sub: 'a1', role: 'ADMIN', organizationId: 'org1' }, 'ev1', {
        email: 'cliente@example.com',
        firstName: 'Ana',
      })
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.eventPromoterAccess.upsert).not.toHaveBeenCalled();
  });

  it('crea la cuenta con contraseña generada y le da solo este evento', async () => {
    const prisma = prismaMock(null);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'p1' });
    const svc = new PromoterPortalService(prisma as never, audit as never);
    const r = await svc.createPromoter(
      { sub: 'a1', role: 'ADMIN', organizationId: 'org1' },
      'ev1',
      {
        email: 'Promotor@Example.com',
        firstName: 'Luis',
      }
    );
    expect(r.email).toBe('promotor@example.com');
    expect(r.password).toHaveLength(12);
    const data = prisma.user.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ role: 'PROMOTER', organizationId: 'org1' });
    expect(data.password).not.toBe(r.password);
    expect(prisma.eventPromoterAccess.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: { eventId: 'ev1', userId: 'p1', createdById: 'a1' } })
    );
  });

  it('no toma una cuenta que se volvió PROMOTER por otra vía (sin eventos dados aquí)', async () => {
    const prisma = prismaMock(null);
    prisma.user.findUnique.mockResolvedValue({
      id: 'x1',
      role: 'PROMOTER',
      organizationId: 'org1',
    });
    prisma.eventPromoterAccess.count.mockResolvedValue(0);
    const svc = new PromoterPortalService(prisma as never, audit as never);
    await expect(
      svc.createPromoter({ sub: 'a1', role: 'ADMIN', organizationId: 'org1' }, 'ev1', {
        email: 'x@example.com',
        firstName: 'Equis',
      })
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('una cortesía no cuenta como venta en el dinero', async () => {
    const prisma = prismaMock({ revokedAt: null });
    const svc = new PromoterPortalService(prisma as never, audit as never);
    await svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1');
    expect(prisma.order.aggregate.mock.calls[0][0].where).toMatchObject({
      channel: { not: 'COURTESY' },
    });
    expect(prisma.orderItem.groupBy.mock.calls[0][0].where.order).toMatchObject({
      channel: { not: 'COURTESY' },
    });
  });

  it('la contraseña generada no trae letras que se confunden', () => {
    expect(generatePassword(200)).not.toMatch(/[0O1lI]/);
  });
});
