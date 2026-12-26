import { TaquillaPosService } from './taquilla-pos.service';

/**
 * Venta mixta (parte en efectivo, parte con tarjeta), vista desde las lecturas (21-12-2026).
 *
 * La orden se guarda con `paymentMethod` CASH (el enum no tiene «mixto») y sus partes en `posOps.paymentParts`.
 * Antes, las ventas recientes del corte solo mandaban `CASH` y cada aparato tapaba el «Mixto» con una marca local.
 * Ahora todo lo que muestra o suma por método reparte la mixta. Aquí se fija cada ruta de taquilla que lo hace.
 */
describe('TaquillaPosService · lecturas de una venta mixta', () => {
  const started = new Date('2026-12-21T00:00:00Z');
  const mixta = {
    id: 'ord-mixta',
    publicId: 'ORD-MIXTA',
    paymentMethod: 'CASH',
    totalAmount: 500,
    createdAt: new Date('2026-12-21T03:50:00Z'),
    event: { title: 'Daniel Boaventura' },
    items: [{ quantity: 2, offerId: 'pb', offer: { name: 'Platea baja', zone: 'PB' } }],
    posOps: {
      mixed: true,
      paymentParts: [
        { method: 'CASH', amount: 50 },
        { method: 'CARD', amount: 450 },
      ],
      cashPart: 50,
      cardPart: 450,
    },
  };
  const efectivo = {
    id: 'ord-efectivo',
    publicId: 'ORD-EFECTIVO',
    paymentMethod: 'CASH',
    totalAmount: 200,
    createdAt: new Date('2026-12-21T03:40:00Z'),
    event: { title: 'Daniel Boaventura' },
    items: [{ quantity: 1, offerId: 'pb', offer: { name: 'Platea baja', zone: 'PB' } }],
    posOps: null,
  };
  const tarjeta = {
    id: 'ord-tarjeta',
    publicId: 'ORD-TARJETA',
    paymentMethod: 'CARD',
    totalAmount: 300,
    createdAt: new Date('2026-12-21T03:30:00Z'),
    event: { title: 'Daniel Boaventura' },
    items: [{ quantity: 1, offerId: 'lu', offer: { name: 'Luneta', zone: 'L' } }],
    posOps: { paymentParts: [{ method: 'CARD', amount: 300 }] },
  };
  const cortesia = {
    id: 'ord-cortesia',
    publicId: 'ORD-CORTESIA',
    paymentMethod: 'CASH',
    totalAmount: 0,
    createdAt: new Date('2026-12-21T03:20:00Z'),
    event: { title: 'Daniel Boaventura' },
    items: [{ quantity: 1, offerId: 'lu', offer: { name: 'Luneta', zone: 'L' } }],
    posOps: { isComp: true },
  };

  function buildSummary(orders: unknown[]) {
    const prisma = {
      posCashierSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ses',
          cashierId: 'c1',
          status: 'ACTIVE',
          startedAt: started,
          metadata: { openingCash: 1000 },
          terminal: { organizationId: 'org-a' },
        }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
      organization: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      order: { findMany: jest.fn().mockResolvedValue(orders) },
      cashierShift: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
      // El corte anota lo que el servidor tenga sin cerrar; aquí, nada.
      posVenta: { findMany: jest.fn().mockResolvedValue([]) },
      posDevolucion: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
    return { prisma, service };
  }

  describe('GET taquilla/session/summary · recentSales[].paymentParts', () => {
    it('la mixta trae sus dos partes aunque paymentMethod siga diciendo CASH', async () => {
      const { service } = buildSummary([mixta]);
      const s = await service.getSessionSummary('ses', 'org-a', 'c1', true);
      expect(s.recentSales[0]).toMatchObject({
        orderId: 'ord-mixta',
        total: 500,
        paymentMethod: 'CASH',
        paymentParts: [
          { method: 'CASH', amount: 50 },
          { method: 'CARD', amount: 450 },
        ],
      });
    });

    it('una venta normal trae una sola parte con todo el total, y la cortesía, ninguna', async () => {
      const { service } = buildSummary([efectivo, tarjeta, cortesia]);
      const s = await service.getSessionSummary('ses', 'org-a', 'c1', true);
      expect(s.recentSales.map((v) => v.paymentParts)).toEqual([
        [{ method: 'CASH', amount: 200 }],
        [{ method: 'CARD', amount: 300 }],
        [],
      ]);
    });

    it('una orden con la parte guardada en minúsculas o repetida sale limpia', async () => {
      const sucia = {
        ...mixta,
        posOps: {
          paymentParts: [
            { method: 'cash', amount: 20 },
            { method: 'CASH', amount: 30 },
            { method: 'card', amount: 450 },
            { method: 'CARD', amount: 0 },
            { amount: 'x' },
            null,
          ],
        },
      };
      const { service } = buildSummary([sucia]);
      const s = await service.getSessionSummary('ses', 'org-a', 'c1', true);
      expect(s.recentSales[0]!.paymentParts).toEqual([
        { method: 'CASH', amount: 50 },
        { method: 'CARD', amount: 450 },
      ]);
    });

    it('los totales del corte no cambian: la mixta ya se repartía y la suma sigue cuadrando', async () => {
      const { service } = buildSummary([mixta, efectivo, tarjeta, cortesia]);
      const s = await service.getSessionSummary('ses', 'org-a', 'c1', true);
      expect(s.cashSales).toBe(250);
      expect(s.cardSales).toBe(750);
      expect(s.byMethod).toEqual({ CASH: 250, CARD: 750 });
      expect(s.compCount).toBe(1);
      expect(s.expectedCash).toBe(1250);
      // Lo que se vendió por método es lo mismo que suman las partes de las ventas recientes.
      const porMetodo: Record<string, number> = {};
      for (const v of s.recentSales)
        for (const p of v.paymentParts) porMetodo[p.method] = (porMetodo[p.method] ?? 0) + p.amount;
      expect(porMetodo).toEqual(s.byMethod);
    });
  });

  describe('corte Z e historial de turnos', () => {
    it('cerrar el turno guarda el corte con la mixta repartida y el historial lo devuelve igual', async () => {
      const { prisma, service } = buildSummary([mixta, efectivo]);
      const report = await service.endCashierSession('ses', 'c1', 1250);
      expect(report).toMatchObject({
        byMethod: { CASH: 250, CARD: 450 },
        cashSales: 250,
        cardSales: 450,
        expectedCash: 1250,
        variance: 0,
      });
      const guardado = prisma.posCashierSession.update.mock.calls[0]![0].data.metadata;
      expect(guardado.byMethod).toEqual({ CASH: 250, CARD: 450 });

      // `GET taquilla/z-reports` lee ese mismo corte: no vuelve a calcular nada por método.
      const prismaHist = {
        // Lo que pasa con el corte ya cerrado (ventas sin red que suben o se resuelven después): aquí nada.
        order: { findMany: jest.fn().mockResolvedValue([]) },
        auditEvent: { findMany: jest.fn().mockResolvedValue([]) },
        posTerminal: { findMany: jest.fn().mockResolvedValue([{ id: 'term', name: 'Caja 1' }]) },
        user: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ id: 'c1', firstName: 'Ana', lastName: 'López' }]),
        },
        posCashierSession: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'ses',
              terminalId: 'term',
              cashierId: 'c1',
              endedAt: new Date(),
              metadata: guardado,
            },
          ]),
        },
      };
      const historial = new TaquillaPosService(prismaHist as never, {} as never, {} as never);
      const filas = await historial.listZReports('org-a');
      expect((filas[0]!.report as { byMethod: unknown }).byMethod).toEqual({
        CASH: 250,
        CARD: 450,
      });
      // Quién cerró el turno, para el panel.
      expect(filas[0]!.cashierName).toBe('Ana López');
    });
  });

  describe('POST taquilla/scan (buscar orden)', () => {
    function buildScan(found: { ticket?: unknown; order?: unknown }) {
      const prisma = {
        ticket: { findFirst: jest.fn().mockResolvedValue(found.ticket ?? null) },
        order: { findFirst: jest.fn().mockResolvedValue(found.order ?? null) },
      };
      return {
        prisma,
        service: new TaquillaPosService(prisma as never, {} as never, {} as never),
      };
    }

    it('por folio de la orden: MIXED y las dos partes', async () => {
      const { service } = buildScan({
        order: { ...mixta, status: 'COMPLETED', eventId: 'ev', items: [{ tickets: [] }] },
      });
      const r = await service.scanBarcode('term', 'ORD-MIXTA', 'org-a');
      expect(r).toMatchObject({
        paymentMethod: 'MIXED',
        total: 500,
        paymentParts: [
          { method: 'CASH', amount: 50 },
          { method: 'CARD', amount: 450 },
        ],
      });
    });

    it('por código de boleto: lee las partes de su orden (pide posOps)', async () => {
      const { prisma, service } = buildScan({
        ticket: {
          id: 't1',
          status: 'SOLD',
          eventId: 'ev',
          event: { title: 'Daniel Boaventura' },
          section: 'PB',
          row: '1',
          seatNumber: '2',
          orderItem: {
            order: {
              id: mixta.id,
              publicId: mixta.publicId,
              paymentMethod: 'CASH',
              totalAmount: 500,
              status: 'COMPLETED',
              cashierId: 'c1',
              posOps: mixta.posOps,
            },
          },
        },
      });
      const r = await service.scanBarcode('term', 'TKT-1', 'org-a');
      expect(r).toMatchObject({
        paymentMethod: 'MIXED',
        paymentParts: [
          { method: 'CASH', amount: 50 },
          { method: 'CARD', amount: 450 },
        ],
      });
      const select =
        prisma.ticket.findFirst.mock.calls[0]![0].include.orderItem.include.order.select;
      expect(select.posOps).toBe(true);
    });

    it('una orden de tarjeta o de efectivo sigue diciendo su método, con una sola parte', async () => {
      const { service } = buildScan({
        order: { ...efectivo, status: 'COMPLETED', eventId: 'ev', items: [{ tickets: [] }] },
      });
      const r = await service.scanBarcode('term', 'ORD-EFECTIVO', 'org-a');
      expect(r).toMatchObject({
        paymentMethod: 'CASH',
        paymentParts: [{ method: 'CASH', amount: 200 }],
      });
    });
  });

  describe('POST taquilla/void (anular)', () => {
    it('la respuesta dice de qué se devuelve cada parte; el reembolso sigue siendo por el total', async () => {
      const tx = {
        order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        ticket: {
          update: jest.fn(),
          findMany: jest.fn().mockResolvedValue([{ id: 't1' }, { id: 't2' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        ticketTransfer: { updateMany: jest.fn() },
        resaleListing: { updateMany: jest.fn() },
        offer: { update: jest.fn() },
        refund: { create: jest.fn() },
      };
      const prisma = {
        order: {
          findUnique: jest.fn().mockResolvedValue({
            ...mixta,
            status: 'COMPLETED',
            items: [{ offerId: 'pb', quantity: 2, tickets: [{ id: 't1' }, { id: 't2' }] }],
          }),
        },
        $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      };
      const service = new TaquillaPosService(prisma as never, {} as never, {} as never);
      jest.spyOn(service as never, 'assertVoidable').mockResolvedValue(undefined as never);

      const r = await service.voidOrder({ orderId: 'ord-mixta', cashierId: 'c1' });
      expect(r).toMatchObject({
        orderId: 'ord-mixta',
        status: 'REFUNDED',
        paymentParts: [
          { method: 'CASH', amount: 50 },
          { method: 'CARD', amount: 450 },
        ],
      });
      expect(tx.refund.create.mock.calls[0]![0].data.amount).toBe(500);
    });
  });
});
