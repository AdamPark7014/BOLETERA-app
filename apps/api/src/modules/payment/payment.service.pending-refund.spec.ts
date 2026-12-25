import { PaymentService } from './payment.service';

/**
 * `markOrderPendingRefund` (21-12-2026): la marca «por devolver» y su rastro van en UNA transacción bajo el candado de la
 * orden, y solo desde un estado que espera pago. Una orden ya completada/devuelta no se degrada; su cobro de más deja rastro.
 */
describe('PaymentService.markOrderPendingRefund', () => {
  function build(status: string, existingTrace = false, paymentExternalId: string | null = null) {
    const tx = {
      $queryRaw: jest.fn(async () => []),
      order: {
        findUnique: jest.fn(async () => ({
          id: 'o1',
          publicId: 'BT-1',
          organizationId: 'org',
          status,
          paymentId: null,
          totalAmount: 100,
          currency: 'MXN',
          paymentMethod: 'SPEI',
          payment: paymentExternalId ? { externalId: paymentExternalId } : null,
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      payment: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: 'pay-1' })),
      },
      auditEvent: {
        findFirst: jest.fn(async () => (existingTrace ? { id: 'a1' } : null)),
        create: jest.fn(async () => ({})),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      // Si el código escribiera FUERA de la transacción (como antes) caería aquí y la prueba lo vería.
      order: { update: jest.fn(), updateMany: jest.fn() },
      auditEvent: { create: jest.fn(), findFirst: jest.fn() },
    };
    const service = Object.create(PaymentService.prototype) as PaymentService;
    Object.assign(service, {
      prisma,
      logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
    });
    const mark = (action = 'payment.late_settlement') =>
      (
        service as unknown as {
          markOrderPendingRefund: (id: string, ext: string, e: unknown) => Promise<void>;
        }
      ).markOrderPendingRefund('o1', 'cobro-1', { action, message: 'm', metadata: {} });
    return { tx, prisma, mark };
  }

  it.each(['PENDING', 'FAILED', 'CANCELLED'])(
    'desde %s: marca PENDING_REFUND y deja el rastro, ambos dentro de la misma transacción',
    async (status) => {
      const { tx, prisma, mark } = build(status);
      await mark();
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      // El cobro queda asentado y ligado a la orden: sin él no se podría devolver.
      expect(tx.payment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ externalId: 'cobro-1', amount: 100, status: 'COMPLETED' }),
      });
      expect(tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'PENDING_REFUND', paymentId: 'pay-1' } })
      );
      expect(tx.auditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'payment.late_settlement' }),
        })
      );
      expect(prisma.order.update).not.toHaveBeenCalled();
      expect(prisma.auditEvent.create).not.toHaveBeenCalled();
    }
  );

  it.each(['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED'])(
    'desde %s: NO cambia la orden; anota el cobro de más una sola vez',
    async (status) => {
      const { tx, mark } = build(status);
      await mark('payment.settlement_mismatch');
      expect(tx.order.updateMany).not.toHaveBeenCalled();
      expect(tx.auditEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'payment.duplicate_settlement' }),
        })
      );
    }
  );

  it('si ESE MISMO cobro es el que completó la orden, no es un cobro de más: no se anota como duplicado', async () => {
    const { tx, mark } = build('COMPLETED', false, 'cobro-1');
    await mark('payment.settlement_mismatch');
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('un cobro DISTINTO al que completó la orden sigue anotándose como cobro de más', async () => {
    const { tx, mark } = build('COMPLETED', false, 'cobro-original');
    await mark('payment.settlement_mismatch');
    expect(tx.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'payment.duplicate_settlement' }),
      })
    );
  });

  it('si ese cobro ya tiene rastro, no lo anota otra vez', async () => {
    const { tx, mark } = build('PENDING_REFUND', true);
    await mark();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});

describe('PaymentService.listSettlementIncidents · acciones conocidas', () => {
  it('conoce order.capture_uncertain (el cobro lanzó un error y no se sabe si se hizo)', async () => {
    const findMany = jest.fn(async () => []);
    const service = Object.create(PaymentService.prototype) as PaymentService;
    Object.assign(service, { prisma: { auditEvent: { findMany } } });
    await expect(
      service.listSettlementIncidents({ action: 'order.capture_uncertain' })
    ).resolves.toMatchObject({ data: [] });
    // Sin filtro, también entra en la lista de incidentes.
    await service.listSettlementIncidents({});
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          action: { in: expect.arrayContaining(['order.capture_uncertain']) },
        }),
      })
    );
  });
});
