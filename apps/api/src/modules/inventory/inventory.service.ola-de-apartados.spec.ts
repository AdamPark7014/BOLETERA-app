import { SalesChannel } from '@prisma/client';
import { InventoryService } from './inventory.service';

/**
 * Lo que cuesta apartar cuando miles lo hacen a la vez (prueba de 5,000 compradores, 20-12-2026).
 * Estas pruebas cuentan consultas, no tiempo: cada ida y vuelta de más a la base es una conexión del pool
 * ocupada. Que nadie se lleve dos veces el mismo boleto lo prueban las `.db.spec` contra una base real.
 */
describe('InventoryService · apartar en plena ola', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Privado = any;

  function build(prisma: object) {
    const service = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(service, {
      prisma,
      availabilityCache: new Map(),
      readCache: { invalidate: jest.fn().mockResolvedValue(undefined), availabilityKey: () => 'k' },
      logger: { warn: jest.fn() },
    });
    return service as Privado;
  }

  describe('barrido de apartados vencidos', () => {
    it('sin nada vencido no abre transacción: una sola lectura', async () => {
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        $transaction: jest.fn(),
      };
      const service = build(prisma);
      expect(await service.reclaimExpiredHolds('e1', { force: true })).toBe(0);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('con algo vencido sí barre y avisa que cambió la disponibilidad', async () => {
      const tx = {
        $queryRaw: jest
          .fn()
          .mockResolvedValue([{ id: 'h1', seatId: 's1', offerId: 'o1', quantity: 1 }]),
        $executeRaw: jest.fn().mockResolvedValue(1),
      };
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ hay: 1 }]),
        $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
      };
      const service = build(prisma);
      service.availabilityCacheKey = async () => 'k';
      expect(await service.reclaimExpiredHolds('e1', { force: true })).toBe(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(service.readCache.invalidate).toHaveBeenCalledWith('k');
    });

    it('los que llegan mientras un barrido corre lo comparten; el siguiente vuelve a mirar', async () => {
      const soltar: Array<(filas: unknown[]) => void> = [];
      const prisma = {
        $queryRaw: jest.fn(() => new Promise<unknown[]>((resolve) => soltar.push(resolve))),
        $transaction: jest.fn(),
      };
      const service = build(prisma);
      const ola = Array.from({ length: 500 }, () =>
        service.reclaimExpiredHolds('e1', { force: true })
      );
      // Otro evento no espera al primero.
      const otro = service.reclaimExpiredHolds('e2', { force: true });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
      soltar.forEach((resolver) => resolver([]));
      expect(await Promise.all([...ola, otro])).toEqual(Array(501).fill(0));

      prisma.$queryRaw.mockResolvedValue([]);
      await service.reclaimExpiredHolds('e1', { force: true });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    });

    it('si la base falla, apartar sigue: devuelve 0 y deja libre el siguiente barrido', async () => {
      const prisma = {
        $queryRaw: jest.fn().mockRejectedValueOnce(new Error('sin base')).mockResolvedValue([]),
        $transaction: jest.fn(),
      };
      const service = build(prisma);
      expect(await service.reclaimExpiredHolds('e1', { force: true })).toBe(0);
      expect(await service.reclaimExpiredHolds('e1', { force: true })).toBe(0);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });
  });

  describe('plazo de apartado del evento', () => {
    it('se lee una vez y vale unos segundos; después se vuelve a leer', async () => {
      const prisma = {
        event: { findUnique: jest.fn().mockResolvedValue({ holdExpiration: 600 }) },
      };
      const service = build(prisma);
      const ahora = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      try {
        expect(await service.holdTtlForEvent('e1', SalesChannel.WEB)).toBe(600);
        expect(await service.holdTtlForEvent('e1', SalesChannel.TAQUILLA)).toBe(600);
        expect(prisma.event.findUnique).toHaveBeenCalledTimes(1);

        ahora.mockReturnValue(1_000_000 + 5_001);
        prisma.event.findUnique.mockResolvedValue({ holdExpiration: null });
        expect(await service.holdTtlForEvent('e1', SalesChannel.WEB)).toBe(900);
        expect(await service.holdTtlForEvent('e1', SalesChannel.TAQUILLA)).toBe(300);
        expect(prisma.event.findUnique).toHaveBeenCalledTimes(2);
      } finally {
        ahora.mockRestore();
      }
    });

    it('un evento que no existe no se guarda', async () => {
      const prisma = { event: { findUnique: jest.fn().mockResolvedValue(null) } };
      const service = build(prisma);
      await service.holdTtlForEvent('nada', SalesChannel.WEB);
      await service.holdTtlForEvent('nada', SalesChannel.WEB);
      expect(prisma.event.findUnique).toHaveBeenCalledTimes(2);
    });
  });

  describe('precio congelado al apartar', () => {
    it('una escritura por oferta, no una por boleto, con el mismo precio para todos', async () => {
      const prisma = {
        event: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'e1',
            enableDynamic: false,
            metadata: null,
            organization: { settings: null, commissionRate: 0 },
          }),
        },
        offer: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'o1', basePrice: 100, totalQuantity: 10, transferPrice: null, cashPrice: null },
            { id: 'o2', basePrice: 250, totalQuantity: 10, transferPrice: null, cashPrice: null },
          ]),
        },
        seatHold: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      const service = build(prisma);
      await service.attachHoldQuotes([
        { id: 'h1', eventId: 'e1', offerId: 'o1' },
        { id: 'h2', eventId: 'e1', offerId: 'o1' },
        { id: 'h3', eventId: 'e1', offerId: 'o1' },
        { id: 'h4', eventId: 'e1', offerId: 'o2' },
        { id: 'h5', eventId: 'e1', offerId: null },
      ]);

      expect(prisma.seatHold.updateMany).toHaveBeenCalledTimes(2);
      const llamadas = prisma.seatHold.updateMany.mock.calls.map(
        ([arg]: [
          { where: { id: { in: string[] } }; data: { quotedSubtotal: number; quote?: unknown } },
        ]) => arg
      );
      const deO1 = llamadas.find((l: Privado) => l.where.id.in.includes('h1'));
      const deO2 = llamadas.find((l: Privado) => l.where.id.in.includes('h4'));
      expect(deO1.where.id.in).toEqual(['h1', 'h2', 'h3']);
      expect(deO2.where.id.in).toEqual(['h4']);
      expect(Number(deO1.data.quotedSubtotal)).toBe(100);
      expect(Number(deO2.data.quotedSubtotal)).toBe(250);
      expect(deO1.data.quote).toBeDefined();
    });
  });
});
