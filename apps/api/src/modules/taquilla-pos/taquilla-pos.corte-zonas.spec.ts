import { ForbiddenException } from '@nestjs/common';
import { TaquillaPosService } from './taquilla-pos.service';
import { TaquillaPosController } from './taquilla-pos.controller';
import { zonesOfSale } from './sale-zones';

/**
 * Corte de caja (21-12-2026): cada venta reciente trae la zona («2 × Platea baja»). Campo aditivo; el resto del
 * resumen no cambia. La caja que se lee sigue siendo la del turno: solo sus órdenes y, para un cajero de base, solo
 * su turno.
 */
describe('zonesOfSale', () => {
  it('una zona: su nombre', () => {
    expect(
      zonesOfSale([{ quantity: 2, offerId: 'o1', offer: { name: 'Platea baja', zone: 'PB' } }])
    ).toEqual({
      zoneName: 'Platea baja',
      zones: [{ offerId: 'o1', name: 'Platea baja', quantity: 2 }],
    });
  });

  it('partidas de la misma oferta (tipo de comprador) se juntan; la zona con más boletos va primero', () => {
    const r = zonesOfSale([
      { quantity: 1, offerId: 'luneta', offer: { name: 'Luneta', zone: 'L' } },
      { quantity: 2, offerId: 'pb', offer: { name: 'Platea baja', zone: 'PB' } },
      { quantity: 1, offerId: 'pb', offer: { name: 'Platea baja', zone: 'PB' } },
    ]);
    expect(r.zoneName).toBe('Platea baja + Luneta');
    expect(r.zones).toEqual([
      { offerId: 'pb', name: 'Platea baja', quantity: 3 },
      { offerId: 'luneta', name: 'Luneta', quantity: 1 },
    ]);
  });

  it('sin nombre de oferta usa su zona; sin ninguno, null (la app se queda como hoy)', () => {
    expect(
      zonesOfSale([{ quantity: 1, offerId: 'o', offer: { name: '', zone: 'BALCON' } }])
    ).toMatchObject({
      zoneName: 'BALCON',
    });
    expect(zonesOfSale([{ quantity: 1 }])).toEqual({ zoneName: null, zones: [] });
    expect(zonesOfSale([])).toEqual({ zoneName: null, zones: [] });
  });
});

describe('TaquillaPosService · zona en las ventas del corte', () => {
  const started = new Date('2026-12-21T00:00:00Z');

  function build(opts: { cashierId?: string; terminalOrg?: string } = {}) {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ses',
          cashierId: opts.cashierId ?? 'c1',
          startedAt: started,
          metadata: { openingCash: 1000 },
          terminal: { organizationId: opts.terminalOrg ?? 'org-a' },
        }),
        findFirst: jest.fn(),
      },
      organization: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      posVenta: { findMany: jest.fn().mockResolvedValue([]) },
      posDevolucion: { findMany: jest.fn().mockResolvedValue([]) },
      order: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ord1',
            publicId: 'ORD-1',
            totalAmount: 3000,
            paymentMethod: 'CASH',
            createdAt: new Date('2026-12-21T03:36:00Z'),
            event: { title: 'Daniel Boaventura' },
            items: [{ quantity: 2, offerId: 'pb', offer: { name: 'Platea baja', zone: 'PB' } }],
          },
          {
            id: 'ord2',
            publicId: 'ORD-2',
            totalAmount: 1800,
            paymentMethod: 'CARD',
            createdAt: new Date('2026-12-21T03:40:00Z'),
            event: { title: 'Daniel Boaventura' },
            items: [
              { quantity: 1, offerId: 'pb', offer: { name: 'Platea baja', zone: 'PB' } },
              { quantity: 1, offerId: 'lu', offer: { name: 'Luneta', zone: 'L' } },
            ],
          },
        ]),
      },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { prisma, service };
  }

  it('cada venta reciente trae zoneName y zones, y lo demás del resumen no cambia', async () => {
    const { service } = build();
    const s = await service.getSessionSummary('ses', 'org-a', 'c1', true);
    expect(s.recentSales.map((v) => v.zoneName)).toEqual(['Platea baja', 'Platea baja + Luneta']);
    expect(s.recentSales[1]!.zones).toEqual([
      { offerId: 'pb', name: 'Platea baja', quantity: 1 },
      { offerId: 'lu', name: 'Luneta', quantity: 1 },
    ]);
    // Lo que ya existía: mismos campos y mismas cuentas.
    expect(s.recentSales[0]).toMatchObject({
      orderId: 'ord1',
      publicId: 'ORD-1',
      eventTitle: 'Daniel Boaventura',
      total: 3000,
      paymentMethod: 'CASH',
      quantity: 2,
    });
    expect(s).toMatchObject({
      totalTransactions: 2,
      totalRevenue: 4800,
      cashSales: 3000,
      cardSales: 1800,
      expectedCash: 4000,
    });
  });

  it('las ventas leídas son solo las de esa caja: del cajero del turno y desde que abrió', async () => {
    const { prisma, service } = build({ cashierId: 'c1' });
    await service.getSessionSummary('ses', 'org-a', 'c1', true);
    const q = prisma.order.findMany.mock.calls[0]![0];
    expect(q.where.cashierId).toBe('c1');
    expect(q.where.createdAt).toEqual({ gte: started });
    expect(q.include.items.select.offer).toEqual({ select: { name: true, zone: true } });
  });

  it('permisos: un cajero de base no lee el turno de un compañero aunque tenga su id', async () => {
    const { prisma, service } = build({ cashierId: 'otro-cajero' });
    await expect(service.getSessionSummary('ses', 'org-a', 'c1', true)).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('permisos: un supervisor o administrador sí lee la caja de un cajero de su organización', async () => {
    const { service } = build({ cashierId: 'otro-cajero' });
    const s = await service.getSessionSummary('ses', 'org-a', 'sup1', false);
    expect(s.recentSales).toHaveLength(2);
  });

  it('permisos: ningún rol lee el turno de otra organización', async () => {
    for (const onlyOwn of [true, false]) {
      const { prisma, service } = build({ terminalOrg: 'org-b' });
      await expect(service.getSessionSummary('ses', 'org-a', 'c1', onlyOwn)).rejects.toBeInstanceOf(
        ForbiddenException
      );
      expect(prisma.order.findMany).not.toHaveBeenCalled();
    }
  });
});

describe('GET taquilla/session/summary · quién queda limitado a su caja', () => {
  async function call(role: string) {
    const getSessionSummary = jest.fn().mockResolvedValue({ recentSales: [] });
    const getPosSettings = jest.fn().mockResolvedValue({ blindCount: false });
    const controller = new TaquillaPosController({ getSessionSummary, getPosSettings } as never);
    await controller.sessionSummary(
      { user: { sub: 'u1', role, organizationId: 'org-a' } } as never,
      'ses'
    );
    return getSessionSummary.mock.calls[0]!;
  }

  it('el cajero de base (TAQUILLA) va limitado a su turno', async () => {
    expect(await call('TAQUILLA')).toEqual(['ses', 'org-a', 'u1', true]);
  });

  it('supervisor, administrador de taquilla, gerente y admin leen las cajas de su organización', async () => {
    for (const role of ['TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN', 'VENUE_MANAGER', 'ADMIN']) {
      expect((await call(role))[3]).toBe(false);
    }
  });
});

describe('GET taquilla/session/summary · corte ciego', () => {
  const resumen = {
    expectedCash: 1500,
    cashSales: 1000,
    totalRevenue: 2400,
    byMethod: { CASH: 1000 },
  };
  async function leer(blindCount: boolean) {
    const controller = new TaquillaPosController({
      getSessionSummary: jest.fn().mockResolvedValue(resumen),
      getPosSettings: jest.fn().mockResolvedValue({ blindCount }),
    } as never);
    return (await controller.sessionSummary(
      { user: { sub: 'u1', role: 'TAQUILLA', organizationId: 'org-a' } } as never,
      'ses'
    )) as Record<string, unknown>;
  }

  it('apagado (como siempre): la caja ve el esperado', async () => {
    expect((await leer(false)).expectedCash).toBe(1500);
  });

  it('prendido: el esperado no sale del servidor', async () => {
    const r = await leer(true);
    expect(r.expectedCash).toBeNull();
    expect(r.cashSales).toBeNull();
    expect(r.blindCount).toBe(true);
  });
});
