import { Decimal } from '@prisma/client/runtime/library';
import { PaymentService } from '../payment/payment.service';

/** Auditoría de dinero en reembolsos (20-12-2026). */
describe('Reembolsos: sin devolver de más', () => {
  const build = (opts: {
    refunds?: { id: string; amount: number; status: string }[];
    seenKey?: string | null;
    completedSum?: number;
    banorteOk?: boolean;
  }) => {
    const refunds = (opts.refunds ?? []).map((r) => ({ ...r, amount: new Decimal(r.amount) }));
    const prisma: Record<string, unknown> = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'o1',
          publicId: 'BT-1',
          organizationId: 'org',
          status: 'PARTIALLY_REFUNDED',
          buyerEmail: 'a@b.mx',
          payment: { amount: new Decimal(100), externalId: 'ext' },
          refunds,
        }),
      },
      auditEvent: {
        findFirst: jest.fn().mockResolvedValue(opts.seenKey ? { entityId: opts.seenKey } : null),
        create: jest.fn(),
      },
      refund: {
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'r-new', ...data })),
        findUnique: jest
          .fn()
          .mockImplementation(({ where }) =>
            where.id === 'r-old'
              ? { id: 'r-old', orderId: 'o1', status: 'COMPLETED', amount: new Decimal(70) }
              : { id: where.id, status: 'COMPLETED' }
          ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockImplementation(({ where, data }) => ({ id: where.id, ...data })),
        aggregate: jest
          .fn()
          .mockResolvedValue({ _sum: { amount: new Decimal(opts.completedSum ?? 0) } }),
      },
    };
    prisma.$transaction = jest
      .fn()
      .mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    const svc = Object.create(PaymentService.prototype) as PaymentService;
    const banorte = { refund: jest.fn().mockResolvedValue({ success: opts.banorteOk ?? true }) };
    const applyRefundInventory = jest.fn();
    const notifyRefund = jest.fn();
    Object.assign(svc, {
      prisma,
      banorte,
      applyRefundInventory,
      notifyRefund,
      logger: { log: jest.fn() },
    });
    return { svc, prisma, banorte, applyRefundInventory, notifyRefund };
  };

  it('sin importe devuelve solo lo que queda y, si cubre el cobro, libera y no dice «parcial»', async () => {
    const t = build({
      refunds: [{ id: 'r1', amount: 30, status: 'COMPLETED' }],
      completedSum: 100,
    });
    await t.svc.createRefund({ orderId: 'o1', reason: 'x', organizationId: 'org' });
    expect(t.banorte.refund).toHaveBeenCalledWith('ext', 70);
    expect(t.applyRefundInventory).toHaveBeenCalledWith('o1', true);
    expect(t.notifyRefund).toHaveBeenCalledWith(
      'o1',
      'a@b.mx',
      70,
      expect.objectContaining({ partial: false })
    );
  });

  it('no acepta más de lo que queda por devolver', async () => {
    const t = build({ refunds: [{ id: 'r1', amount: 30, status: 'COMPLETED' }] });
    await expect(t.svc.createRefund({ orderId: 'o1', reason: 'x', amount: 80 })).rejects.toThrow(
      'excede'
    );
    expect(t.banorte.refund).not.toHaveBeenCalled();
  });

  it('un reembolso pendiente cuenta como comprometido (el segundo clic no devuelve otra vez)', async () => {
    const t = build({ refunds: [{ id: 'r1', amount: 100, status: 'PENDING' }] });
    await expect(t.svc.createRefund({ orderId: 'o1', reason: 'x' })).rejects.toThrow(
      'comprometido'
    );
  });

  it('la misma Idempotency-Key devuelve el primer reembolso sin llamar al banco', async () => {
    const t = build({ seenKey: 'r-old' });
    const r = await t.svc.createRefund({ orderId: 'o1', reason: 'x', idempotencyKey: 'k1' });
    expect(r).toEqual(expect.objectContaining({ replayed: true }));
    expect(t.banorte.refund).not.toHaveBeenCalled();
  });

  it('cerrar a mano dos veces a la vez: el segundo no repite aviso ni inventario', async () => {
    const t = build({});
    (t.prisma.refund as { findUnique: jest.Mock }).findUnique.mockResolvedValueOnce({
      id: 'r9',
      orderId: 'o1',
      status: 'PENDING',
      amount: new Decimal(50),
      notes: null,
      order: { organizationId: 'org', buyerEmail: 'a@b.mx', payment: { amount: new Decimal(100) } },
    });
    (t.prisma.refund as { updateMany: jest.Mock }).updateMany.mockResolvedValueOnce({ count: 0 });
    const r = await t.svc.completeManualRefund('r9', 'u1');
    expect(r).toEqual(expect.objectContaining({ alreadyCompleted: true }));
    expect(t.notifyRefund).not.toHaveBeenCalled();
    expect(t.applyRefundInventory).not.toHaveBeenCalled();
  });
});
