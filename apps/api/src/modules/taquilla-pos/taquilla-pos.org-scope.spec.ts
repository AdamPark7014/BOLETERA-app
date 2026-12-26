import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { posOrgScope } from './taquilla-pos.controller';
import { TaquillaPosService } from './taquilla-pos.service';

/**
 * Búsquedas de taquilla acotadas a la organización del JWT. Antes
 * `willcall/lookup` tomaba la org del cuerpo y, sin ella, buscaba por nombre y
 * correo en TODAS las organizaciones; `/taquilla/scan` no filtraba nada.
 */
describe('posOrgScope', () => {
  it('usa la org del JWT aunque el cuerpo pida otra', () => {
    expect(posOrgScope({ sub: 'u', role: 'TAQUILLA', organizationId: 'org-a' }, 'org-b')).toBe(
      'org-a'
    );
  });

  it('403 para un usuario sin organización (nunca búsqueda global)', () => {
    expect(() => posOrgScope({ sub: 'u', role: 'TAQUILLA', organizationId: null })).toThrow(
      ForbiddenException
    );
    expect(() => posOrgScope(undefined)).toThrow(ForbiddenException);
  });

  it('SUPER_ADMIN puede pedir otra org', () => {
    expect(posOrgScope({ sub: 'u', role: 'SUPER_ADMIN', organizationId: 'org-a' }, 'org-b')).toBe(
      'org-b'
    );
  });
});

describe('TaquillaPosService · alcance por organización', () => {
  function build() {
    const prisma = {
      ticket: { findFirst: jest.fn().mockResolvedValue(null) },
      order: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({
          id: 'o1',
          publicId: 'ORD-1',
          status: 'COMPLETED',
          organizationId: 'org-b',
          posOps: {},
        }),
        update: jest.fn(),
      },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { service, prisma };
  }

  it('scan filtra boleto y orden por la organización', async () => {
    const { service, prisma } = build();
    await expect(service.scanBarcode('term', 'BLT-X', 'org-a')).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(prisma.ticket.findFirst.mock.calls[0][0].where).toMatchObject({
      event: { organizationId: 'org-a' },
    });
    expect(prisma.order.findFirst.mock.calls[0][0].where).toMatchObject({
      organizationId: 'org-a',
    });
  });

  it('will-call busca sólo en la organización dada', async () => {
    const { service, prisma } = build();
    await service.willcallLookup('ana', 'org-a');
    expect(prisma.order.findMany.mock.calls[0][0].where).toMatchObject({
      organizationId: 'org-a',
    });
  });

  it('sin texto lista lo pendiente de su organización, en el orden de las funciones', async () => {
    const { service, prisma } = build();
    const raw = jest.fn().mockResolvedValue([{ id: 'o2' }, { id: 'o1' }]);
    Object.assign(prisma, { $queryRaw: raw });
    const order = (id: string) => ({ id, publicId: id, totalAmount: 1, event: {}, items: [] });
    prisma.order.findMany.mockResolvedValue([order('o1'), order('o2')]);
    const list = await service.willcallLookup('  ', 'org-a');
    expect(raw.mock.calls[0]).toContain('org-a');
    expect(prisma.order.findMany.mock.calls[0][0].where).toMatchObject({
      organizationId: 'org-a',
      id: { in: ['o2', 'o1'] },
    });
    expect(list.map((o) => o.orderId)).toEqual(['o2', 'o1']);
  });

  it('sin texto ni organización no enumera nada', async () => {
    const { service, prisma } = build();
    await expect(service.willcallLookup('', undefined)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('no entrega una orden de otra organización', async () => {
    const { service, prisma } = build();
    await expect(service.willcallFulfill('o1', 'cajero', 'term', 'org-a')).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(prisma.order.update).not.toHaveBeenCalled();
  });
});

describe('TaquillaPosService · venta entre organizaciones', () => {
  function build(terminalOrg: string, eventOrg: string) {
    const prisma = {
      posTerminal: { findUnique: jest.fn().mockResolvedValue({ organizationId: terminalOrg }) },
      posCashierSession: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'ses', terminalId: 'term', cashierId: 'c1', status: 'ACTIVE' }),
      },
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: eventOrg }) },
    };
    const inventory = { createHold: jest.fn() };
    const orders = { createOrder: jest.fn() };
    const service = new TaquillaPosService(prisma as never, inventory as never, orders as never);
    const sell = (org?: string) =>
      service.quickCheckout(
        'term',
        'ses',
        { eventId: 'ev', offerId: 'of', quantity: 1, paymentMethod: 'CASH' },
        org
      );
    return { sell, inventory, orders };
  }

  it('404: la función de otra organización que la terminal se contesta como si no existiera', async () => {
    const { sell, inventory, orders } = build('org-arena', 'org-demo');
    await expect(sell('org-arena')).rejects.toBeInstanceOf(NotFoundException);
    expect(inventory.createHold).not.toHaveBeenCalled();
    expect(orders.createOrder).not.toHaveBeenCalled();
  });

  // 400 (no 404) mientras se usen las apps 1.1.0, que solo olvidan la terminal guardada con 400.
  it('400: la terminal de otra organización que el cajero se contesta como si no existiera', async () => {
    const { sell, inventory } = build('org-demo', 'org-demo');
    await expect(sell('org-arena')).rejects.toBeInstanceOf(BadRequestException);
    expect(inventory.createHold).not.toHaveBeenCalled();
  });

  it('deja seguir cuando cajero, terminal y función coinciden', async () => {
    const { sell, inventory } = build('org-demo', 'org-demo');
    inventory.createHold.mockRejectedValue(new Error('stop-after-scope'));
    await expect(sell('org-demo')).rejects.toThrow('stop-after-scope');
    expect(inventory.createHold).toHaveBeenCalled();
  });
});

describe('TaquillaPosService · traspaso de turno', () => {
  function build(found: { id: string } | null) {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ses',
          terminalId: 'term',
          terminal: { organizationId: 'org-a' },
        }),
      },
      organization: { findUnique: jest.fn().mockResolvedValue({ id: 'org-a', settings: {} }) },
      user: { findFirst: jest.fn().mockResolvedValue(found) },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    const end = jest.spyOn(service, 'endCashierSession').mockResolvedValue({
      expectedCash: 100,
    } as never);
    const start = jest
      .spyOn(service, 'startCashierSession')
      .mockResolvedValue({ sessionId: 'nueva' } as never);
    return { service, end, start, prisma };
  }

  it('no cierra el turno si el cajero entrante no existe', async () => {
    const { service, end } = build(null);
    await expect(
      service.handoff({
        sessionId: 'ses',
        fromCashierId: 'u1',
        toCashierId: 'nadie@x.mx',
        managerPin: '2468',
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(end).not.toHaveBeenCalled();
  });

  it('abre el turno nuevo con el id del usuario aunque se escriba el correo', async () => {
    const { service, start, prisma } = build({ id: 'u2' });
    await service.handoff({
      sessionId: 'ses',
      fromCashierId: 'u1',
      toCashierId: 'Supervisor@Demo.mx',
      managerPin: '2468',
    });
    expect(prisma.user.findFirst.mock.calls[0][0].where.organizationId).toBe('org-a');
    expect(start).toHaveBeenCalledWith('term', 'u2', 100);
  });
});

describe('TaquillaPosService · cortesías en el corte', () => {
  it('cuenta las órdenes COURTESY del turno', async () => {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ses',
          cashierId: 'u1',
          startedAt: new Date('2026-11-14T10:00:00Z'),
          metadata: { openingCash: 0 },
        }),
      },
      posVenta: { findMany: jest.fn().mockResolvedValue([]) },
      posDevolucion: { findMany: jest.fn().mockResolvedValue([]) },
      order: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'o1',
            publicId: 'ORD-1',
            totalAmount: 0,
            paymentMethod: 'CASH',
            posOps: { isComp: true },
            createdAt: new Date(),
            event: { title: 'X' },
            items: [{ quantity: 1 }],
          },
        ]),
      },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    const summary = await service.getSessionSummary('ses');
    expect(prisma.order.findMany.mock.calls[0][0].where.channel).toEqual({
      in: ['TAQUILLA', 'COURTESY'],
    });
    expect(summary.compCount).toBe(1);
    expect(summary.cashVariancePinThreshold).toBe(50);
    expect(summary.cashSales).toBe(0);
  });
});

/** Auditoría 19-12-2026: sin turno abierto o con turno ajeno no se vende. */
describe('TaquillaPosService · turno obligatorio para vender', () => {
  function build(session: Record<string, unknown> | null) {
    const prisma = {
      posTerminal: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-demo' }) },
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-demo' }) },
      posCashierSession: { findUnique: jest.fn().mockResolvedValue(session) },
    };
    const inventory = { createHold: jest.fn().mockRejectedValue(new Error('stop-after-session')) };
    const service = new TaquillaPosService(prisma as never, inventory as never, {} as never);
    const sell = (opts?: { actorId?: string; allowClosedSession?: boolean }) =>
      service.quickCheckout(
        'term',
        'ses',
        { eventId: 'ev', offerId: 'of', quantity: 1, paymentMethod: 'CASH', cashierId: 'otro' },
        'org-demo',
        opts
      );
    return { sell, inventory };
  }

  it('sin turno: 400 y no aparta lugares', async () => {
    const { sell, inventory } = build(null);
    await expect(sell({ actorId: 'c1' })).rejects.toThrow(/Abre tu turno/);
    expect(inventory.createHold).not.toHaveBeenCalled();
  });

  it('turno de otra terminal: 400', async () => {
    const { sell } = build({ id: 'ses', terminalId: 'otra', cashierId: 'c1', status: 'ACTIVE' });
    await expect(sell({ actorId: 'c1' })).rejects.toThrow(/Abre tu turno/);
  });

  it('turno cerrado: 400, salvo al sincronizar ventas sin red', async () => {
    const closed = { id: 'ses', terminalId: 'term', cashierId: 'c1', status: 'CLOSED' };
    await expect(build(closed).sell({ actorId: 'c1' })).rejects.toThrow(/cerrado/);
    await expect(build(closed).sell({ actorId: 'c1', allowClosedSession: true })).rejects.toThrow(
      'stop-after-session'
    );
  });

  it('turno de otro cajero: 403', async () => {
    const { sell } = build({ id: 'ses', terminalId: 'term', cashierId: 'c2', status: 'ACTIVE' });
    await expect(sell({ actorId: 'c1' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('el cajero de la venta es el del turno, no el del cuerpo', async () => {
    const { sell, inventory } = build({
      id: 'ses',
      terminalId: 'term',
      cashierId: 'c1',
      status: 'ACTIVE',
    });
    await expect(sell({ actorId: 'c1' })).rejects.toThrow('stop-after-session');
    expect(inventory.createHold.mock.calls[0][0].cashierId).toBe('c1');
  });
});

describe('TaquillaPosService · corte Z y operaciones por organización', () => {
  it('cerrar turno sin conteo de efectivo: 400', async () => {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ses',
          status: 'ACTIVE',
          cashierId: 'c1',
          terminal: { organizationId: 'org-demo' },
        }),
      },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    await expect(service.endCashierSession('ses', 'c1', undefined)).rejects.toThrow(
      /Cuenta el efectivo/
    );
  });

  it('turno, terminal u orden de otra organización: no se encuentra', async () => {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({ id: 's', terminal: { organizationId: 'org-b' } }),
      },
      posTerminal: {
        findUnique: jest.fn().mockResolvedValue({ id: 't', organizationId: 'org-b' }),
      },
      order: { findUnique: jest.fn().mockResolvedValue({ id: 'o', organizationId: 'org-b' }) },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    await expect(service.assertSessionInOrg('s', 'org-a')).rejects.toThrow(/no encontrado/);
    await expect(service.assertTerminalInOrg('t', 'org-a')).rejects.toThrow(/no encontrada/);
    await expect(service.assertOrderInOrg('o', 'org-a')).rejects.toThrow(/not found/);
    // 404, no 400: lo de otra organización se ve igual que lo que no existe.
    await expect(service.assertSessionInOrg('s', 'org-a')).rejects.toBeInstanceOf(
      NotFoundException
    );
    // La terminal sigue en 400 mientras se usen las apps 1.1.0 (ver assertTerminalInOrg).
    await expect(service.assertTerminalInOrg('t', 'org-a')).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(service.assertOrderInOrg('o', 'org-a')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.assertOrderInOrg('o', 'org-b')).resolves.toMatchObject({ id: 'o' });
    await expect(service.assertOrderInOrg('o', undefined)).resolves.toMatchObject({ id: 'o' });
  });
});

describe('getTerminalAnalytics · aislamiento por organización', () => {
  function build(sesiones: { cashierId: string }[]) {
    const prisma = {
      posTerminal: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 't', name: 'Caja 1', organizationId: 'org-a' }),
      },
      posCashierSession: { findMany: jest.fn().mockResolvedValue(sesiones) },
      order: { findMany: jest.fn().mockResolvedValue([{ totalAmount: 100 }, { totalAmount: 50 }]) },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { service, prisma };
  }

  it('solo suma ventas de la organización de la terminal y de sus cajeros', async () => {
    const { service, prisma } = build([
      { cashierId: 'c1' },
      { cashierId: 'c1' },
      { cashierId: 'c2' },
    ]);
    const r = await service.getTerminalAnalytics('t', 'TODAY');
    expect(prisma.order.findMany.mock.calls[0][0].where).toMatchObject({
      organizationId: 'org-a',
      cashierId: { in: ['c1', 'c2'] },
    });
    expect(r).toMatchObject({ transactions: 2, totalRevenue: 150 });
  });

  it('terminal sin turnos: cero, sin consultar ventas de nadie (antes sumaba todas las organizaciones)', async () => {
    const { service, prisma } = build([]);
    const r = await service.getTerminalAnalytics('t', 'TODAY');
    expect(prisma.order.findMany).not.toHaveBeenCalled();
    expect(r).toMatchObject({ transactions: 0, totalRevenue: 0, averageTransactionValue: 0 });
  });
});
