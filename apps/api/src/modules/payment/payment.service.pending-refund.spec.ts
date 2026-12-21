import { PaymentService } from './payment.service';

/**
 * `markOrderPendingRefund` (21-12-2026): la marca «por devolver» y su rastro van en UNA transacción bajo el candado de la
 * orden, y solo desde un estado que espera pago. Una orden ya completada/devuelta no se degrada; su cobro de más deja rastro.
 */
describe('PaymentService.markOrderPendingRefund', () => {
  function build(status: string, existingTrace = false) {
    const tx = {
      $queryRaw: jest.fn(async () => []),
      order: {
        findUnique: jest.fn(async () => ({
          id: 'o1',
          publicId: 'BT-1',
          organizationId: 'org',
          status,
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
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
      expect(tx.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'PENDING_REFUND' } })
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

  it('si ese cobro ya tiene rastro, no lo anota otra vez', async () => {
    const { tx, mark } = build('PENDING_REFUND', true);
    await mark();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});
