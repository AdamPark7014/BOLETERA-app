import { ExecutionContext, NotFoundException, ConflictException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { AdminController } from '../admin/admin.controller';
import { EventPromotersController, PromoterPortalController } from './promoter-portal.controller';
import { PromoterPortalService, generatePassword } from './promoter-portal.service';
import { SOLD_ORDER_STATUS_SQL } from '../../common/sales';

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

  it('el gerente de recinto lee la lista y el resumen, y nada más del portal (Adam, 25-12-2026)', () => {
    const entra = (h: string) =>
      guard.canActivate(ctx(PromoterPortalController, h, 'VENUE_MANAGER'));
    expect(['events', 'summary'].map(entra)).toEqual([true, true]);
    for (const h of ['buyerTypes', 'salesMatrix', 'salesCsv', 'statement', 'statementCsv'])
      expect(entra(h)).toBe(false);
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
      // Un reembolso de $580 sobre una orden de $1,160 con boletos por $1,000 (el resto, cargo e IVA del comprador).
      refund: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: 580,
            order: { totalAmount: 1160, discountAmount: 0, items: [{ subtotal: 1000 }] },
          },
        ]),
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
    expect(m.orderItem.groupBy.mock.calls[0][0].where.order.channel).toEqual({
      notIn: ['COURTESY', 'RESALE'],
    });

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

  /**
   * Regla única de ventas (20-12-2026): venta = COMPLETED o PARTIALLY_REFUNDED, sin cortesías; el neto resta la
   * comisión y los reembolsos de ESAS órdenes. Una orden con reembolso parcial ya no desaparece del portal.
   */
  const SOLD = { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] };

  it('el resumen cuenta las órdenes con reembolso parcial en partidas, totales y días', async () => {
    const m = prismaMock(null);
    const svc = new PromoterPortalService(m as never, audit as never);
    await svc.summary({ sub: 'a1', role: 'ADMIN', organizationId: 'org1' }, 'ev1');
    expect(m.orderItem.groupBy.mock.calls[0][0].where.order.status).toEqual(SOLD);
    expect(m.order.aggregate.mock.calls[0][0].where.status).toEqual(SOLD);
    // La serie por día es SQL crudo: lleva la misma lista de estados.
    const daily = m.$queryRaw.mock.calls[0];
    expect(daily.slice(1)).toContain(SOLD_ORDER_STATUS_SQL);
    expect(daily[0].join('?')).toContain('o.status IN (');
  });

  /**
   * Ritmo de venta (21-12-2026): `hourly` abre las ventas por hora de México (hoy y los 7 días anteriores) con la
   * misma cuenta que `daily`: mismos estados de orden, sin cortesías ni reventa, y solo del evento pedido.
   */
  describe('ventas por hora (Ritmo de venta)', () => {
    const promoter = { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' };

    it('trae la serie por hora de México con día, hora, órdenes, boletos e importe', async () => {
      const m = prismaMock({ revokedAt: null });
      // 1.ª lectura SQL = por día; 2.ª = por hora.
      m.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([
        { hour: new Date('2026-12-20T09:00:00Z'), orders: 2n, tickets: 5n, revenue: 4000 },
        { hour: new Date('2026-12-19T21:00:00Z'), orders: 1n, tickets: 2n, revenue: '1500.5' },
        { hour: new Date('2026-12-20T14:00:00Z'), orders: 3n, tickets: 3n, revenue: 2100 },
      ]);
      const svc = new PromoterPortalService(m as never, audit as never);
      const r = await svc.summary(promoter, 'ev1');
      expect(r.hourly.timezone).toBe('America/Mexico_City');
      expect(r.hourly.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.hourly.hour).toBeGreaterThanOrEqual(0);
      expect(r.hourly.hour).toBeLessThanOrEqual(23);
      // Ordenada por día y hora, sin importar cómo la devuelva la base.
      expect(r.hourly.rows).toEqual([
        { day: '2026-12-19', hour: 21, orders: 1, tickets: 2, revenue: 1500.5 },
        { day: '2026-12-20', hour: 9, orders: 2, tickets: 5, revenue: 4000 },
        { day: '2026-12-20', hour: 14, orders: 3, tickets: 3, revenue: 2100 },
      ]);
      // Es un campo nuevo: lo anterior sigue igual y el promotor no recibe nada interno.
      expect(r.totals).toMatchObject({ sold: 4, ticketRevenue: 4000 });
      expect('internal' in r).toBe(false);
    });

    it('sin ventas la serie viene vacía (la app se queda con lo de siempre)', async () => {
      const svc = new PromoterPortalService(
        prismaMock({ revokedAt: null }) as never,
        audit as never
      );
      const r = await svc.summary(promoter, 'ev1');
      expect(r.hourly.rows).toEqual([]);
    });

    it('mismos filtros que la serie por día: estados vendidos, sin cortesías ni reventa, de este evento', async () => {
      const m = prismaMock({ revokedAt: null });
      const svc = new PromoterPortalService(m as never, audit as never);
      await svc.summary(promoter, 'ev1');
      const [daily, hourly] = m.$queryRaw.mock.calls;
      const sql = hourly[0].join('?');
      expect(sql).toContain("date_trunc('hour'");
      expect(sql).toContain('o.status IN (');
      expect(sql).toContain("o.channel NOT IN ('COURTESY', 'RESALE')");
      expect(sql).toContain('o."eventId" =');
      // Mismos valores enlazados que la serie por día: evento y lista de estados.
      expect(hourly.slice(1)).toContain('ev1');
      expect(hourly.slice(1)).toContain(SOLD_ORDER_STATUS_SQL);
      expect(daily.slice(1)).toContain(SOLD_ORDER_STATUS_SQL);
      // La ventana arranca a las 00:00 de México (06:00 UTC) de hace 7 días.
      const since = hourly.slice(1).find((v: unknown) => v instanceof Date) as Date;
      expect(since.getUTCHours()).toBe(6);
      expect(since.getUTCMinutes()).toBe(0);
    });

    it('permisos: un promotor sin acceso (o con el acceso quitado) no llega ni a consultar por hora', async () => {
      for (const access of [null, { revokedAt: new Date() }]) {
        const m = prismaMock(access);
        const svc = new PromoterPortalService(m as never, audit as never);
        await expect(svc.summary(promoter, 'ev1')).rejects.toBeInstanceOf(NotFoundException);
        expect(m.$queryRaw).not.toHaveBeenCalled();
        expect(m.order.aggregate).not.toHaveBeenCalled();
      }
    });

    it('permisos: el admin de otra organización tampoco lo ve', async () => {
      const m = prismaMock(null);
      const svc = new PromoterPortalService(m as never, audit as never);
      await expect(
        svc.summary({ sub: 'a9', role: 'ADMIN', organizationId: 'otra-org' }, 'ev1')
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(m.$queryRaw).not.toHaveBeenCalled();
    });
  });

  it('el equipo ve el neto del promotor = boletos − comisión − la parte de boleto de los reembolsos de esas órdenes', async () => {
    const m = prismaMock(null);
    const svc = new PromoterPortalService(m as never, audit as never);
    const r = await svc.summary({ sub: 'a1', role: 'ADMIN', organizationId: 'org1' }, 'ev1');
    expect(m.refund.findMany.mock.calls[0][0].where).toEqual({
      status: 'COMPLETED',
      order: {
        status: SOLD,
        channel: { notIn: ['COURTESY', 'RESALE'] },
        event: { esMuestra: false },
        eventId: 'ev1',
      },
    });
    // Se devolvieron $580 al público, de los cuales $500 eran boleto: el cargo y el IVA nunca fueron del promotor.
    expect(r).toMatchObject({
      internal: {
        ticketRevenue: 4000,
        commission: 300,
        refunds: 580,
        refundedTickets: 500,
        promoterNet: 3200,
      },
    });
  });

  it('el gerente de recinto ve ventas y aforo de su organización, sin margen ni compradores', async () => {
    const m = prismaMock(null);
    const svc = new PromoterPortalService(m as never, audit as never);
    const r = await svc.summary(
      { sub: 'g1', role: 'VENUE_MANAGER', organizationId: 'org1' },
      'ev1'
    );
    expect(r).toMatchObject({ totals: { orders: 2, ticketRevenue: 4000 } });
    expect(m.refund.findMany).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toMatch(/internal|commission|serviceFees|buyer/i);
    await expect(
      svc.summary({ sub: 'g1', role: 'VENUE_MANAGER', organizationId: 'otra' }, 'ev1')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('el gerente de recinto solo lista los eventos de su organización', async () => {
    const m = prismaMock(null);
    m.event.findMany.mockResolvedValue([]);
    const svc = new PromoterPortalService(m as never, audit as never);
    await svc.listEvents({ sub: 'g1', role: 'VENUE_MANAGER', organizationId: 'org1' });
    // Las dos consultas (próximos y pasados) van con el mismo candado de organización.
    expect(m.event.findMany).toHaveBeenCalledTimes(2);
    for (const [q] of m.event.findMany.mock.calls)
      expect(q.where.AND[0]).toEqual({ organizationId: 'org1' });
  });

  it('con cientos de eventos viejos, los próximos entran primero y los pasados llenan lo que sobra', async () => {
    const m = prismaMock(null);
    const ev = (id: string, startsAt: string) => ({ id, startsAt, timezone: 'UTC', offers: [] });
    m.event.findMany.mockImplementation(({ where, take }: any) =>
      Promise.resolve(
        where.AND[1].startsAt.gte
          ? Array.from({ length: 150 }, (_, i) => ev(`prox${i}`, '2030-01-01'))
          : Array.from({ length: 400 }, (_, i) => ev(`pas${i}`, '2020-01-01')).slice(0, take)
      )
    );
    const svc = new PromoterPortalService(m as never, audit as never);
    const lista = await svc.listEvents({
      sub: 'u1',
      role: 'VENUE_MANAGER',
      organizationId: 'org1',
    });
    expect(lista).toHaveLength(200);
    expect(lista[0].id).toBe('pas49');
    expect(lista[50].id).toBe('prox0');
    expect(m.event.findMany.mock.calls[1][0].orderBy).toEqual({ startsAt: 'desc' });
  });

  it('el promotor no recibe reembolsos ni comisión: ni siquiera se consultan', async () => {
    const m = prismaMock({ revokedAt: null });
    const svc = new PromoterPortalService(m as never, audit as never);
    const r = await svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1');
    expect(m.refund.findMany).not.toHaveBeenCalled();
    expect('internal' in r).toBe(false);
  });

  it('tipos de comprador, matriz y CSV de ventas cuentan las mismas órdenes', async () => {
    const m = prismaMock({ revokedAt: null });
    m.order.findMany = jest.fn().mockResolvedValue([]);
    const svc = new PromoterPortalService(m as never, audit as never);
    const actor = { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' };
    await svc.buyerTypes(actor, 'ev1');
    expect(m.orderItem.groupBy.mock.calls[0][0].where.order.status).toEqual(SOLD);
    await svc.salesMatrix(actor, 'ev1');
    expect(m.$queryRaw.mock.calls[0].slice(1)).toContain(SOLD_ORDER_STATUS_SQL);
    await svc.salesCsv(actor, 'ev1');
    expect(m.order.findMany.mock.calls[0][0].where.status).toEqual(SOLD);
  });

  describe('CSV de ventas del promotor', () => {
    const at = new Date('2026-12-21T02:30:15Z'); // 20:30 del 20 de diciembre en México
    const row = (over: Record<string, unknown> = {}) => ({
      id: 'o1',
      publicId: 'ORD-1',
      status: 'PARTIALLY_REFUNDED',
      channel: 'WEB',
      completedAt: at,
      createdAt: at,
      totalAmount: 1160,
      discountAmount: 0,
      items: [{ quantity: 2, subtotal: 1000, offer: { name: 'Platea', zone: 'PLATEA' } }],
      refunds: [{ amount: 580 }],
      ...over,
    });
    const run = async (rows: unknown[]) => {
      const m = prismaMock({ revokedAt: null });
      m.order.findMany = jest.fn().mockResolvedValue(rows);
      const svc = new PromoterPortalService(m as never, audit as never);
      const csv = await svc.salesCsv(
        { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' },
        'ev1'
      );
      return { m, csv };
    };

    it('abre bien en Excel y trae estado y lo reembolsado de boletos', async () => {
      const { csv } = await run([row()]);
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      const [header, line] = csv.slice(1).split('\r\n');
      expect(header).toBe(
        'Orden,Fecha y hora (México),Estado,Zona,Boletos,Importe de boletos,Reembolsado (boletos)'
      );
      expect(line).toBe('ORD-1,2026-12-20 20:30:15,Reembolso parcial,Platea,2,1000,500');
      expect(csv.endsWith('\r\n')).toBe(true);
    });

    it('neutraliza fórmulas, marca cortesías y no repite el reembolso en cada partida', async () => {
      const { csv } = await run([
        row({
          channel: 'COURTESY',
          totalAmount: 0,
          refunds: [],
          items: [
            { quantity: 1, subtotal: 500, offer: { name: '=Platea', zone: 'P' } },
            { quantity: 1, subtotal: 500, offer: { name: 'VIP', zone: 'V' } },
          ],
        }),
        row({
          id: 'o2',
          publicId: 'ORD-2',
          items: [
            { quantity: 1, subtotal: 500, offer: { name: 'A', zone: 'A' } },
            { quantity: 1, subtotal: 500, offer: { name: 'B', zone: 'B' } },
          ],
        }),
      ]);
      const lines = csv.slice(1).trimEnd().split('\r\n');
      expect(lines[1]).toBe(
        "ORD-1,2026-12-20 20:30:15,Reembolso parcial,'=Platea (cortesía),1,0,0"
      );
      expect(lines[3]).toBe('ORD-2,2026-12-20 20:30:15,Reembolso parcial,A,1,500,500');
      expect(lines[4]).toBe('ORD-2,2026-12-20 20:30:15,Reembolso parcial,B,1,500,0');
    });

    it('lee por lotes con orden estable, no con un tope fijo que corta sin avisar', async () => {
      const { m } = await run([row()]);
      const args = m.order.findMany.mock.calls[0][0];
      expect(args.take).toBeLessThanOrEqual(1000);
      expect(args.orderBy).toEqual([
        { completedAt: { sort: 'asc', nulls: 'last' } },
        { id: 'asc' },
      ]);
      expect(args.select.refunds).toEqual({
        where: { status: 'COMPLETED' },
        select: { amount: true },
      });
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

  it('la reventa tampoco es venta del promotor: ese dinero ya se pagó al vendedor (consultas y SQL)', async () => {
    const prisma = prismaMock({ revokedAt: null });
    const svc = new PromoterPortalService(prisma as never, audit as never);
    const actor = { sub: 'u1', role: 'PROMOTER', organizationId: 'org1' };
    await svc.summary(actor, 'ev1');
    await svc.salesMatrix(actor, 'ev1');
    // Las lecturas de ventas por SQL (serie por día, serie por hora y matriz); la de la puerta no toca órdenes.
    const sales = prisma.$queryRaw.mock.calls
      .map((call: unknown[][]) => call[0].join('?'))
      .filter((sql: string) => sql.includes('"Order" o'));
    expect(sales).toHaveLength(3);
    for (const sql of sales) expect(sql).toContain("o.channel NOT IN ('COURTESY', 'RESALE')");
    expect(prisma.order.aggregate.mock.calls[0][0].where.channel).toEqual({
      notIn: ['COURTESY', 'RESALE'],
    });
  });

  it('una cortesía no cuenta como venta en el dinero', async () => {
    const prisma = prismaMock({ revokedAt: null });
    const svc = new PromoterPortalService(prisma as never, audit as never);
    await svc.summary({ sub: 'u1', role: 'PROMOTER', organizationId: 'org1' }, 'ev1');
    expect(prisma.order.aggregate.mock.calls[0][0].where).toMatchObject({
      channel: { notIn: ['COURTESY', 'RESALE'] },
    });
    expect(prisma.orderItem.groupBy.mock.calls[0][0].where.order).toMatchObject({
      channel: { notIn: ['COURTESY', 'RESALE'] },
    });
  });

  it('la contraseña generada no trae letras que se confunden', () => {
    expect(generatePassword(200)).not.toMatch(/[0O1lI]/);
  });
});
