import { Decimal } from '@prisma/client/runtime/library';
import { PaymentService } from '../payment/payment.service';

/** Auditoría de dinero en reembolsos (20-12-2026). */
describe('Reembolsos: sin devolver de más', () => {
  const build = (opts: {
    refunds?: { id: string; amount: number; status: string }[];
    seenKey?: string | null;
    completedSum?: number;
    banorteOk?: boolean;
    twin?: Record<string, unknown> | null;
    becameFull?: boolean;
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
        findFirst: jest.fn().mockResolvedValue(opts.twin ?? null),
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
    const applyRefundInventory = jest
      .fn()
      .mockResolvedValue({ full: opts.becameFull ?? false, becameFull: opts.becameFull ?? false });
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
      becameFull: true,
    });
    await t.svc.createRefund({ orderId: 'o1', reason: 'x', organizationId: 'org' });
    expect(t.banorte.refund).toHaveBeenCalledWith('ext', 70);
    expect(t.applyRefundInventory).toHaveBeenCalledWith('o1');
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

  it('doble clic sin llave (mismo importe, misma persona) devuelve el primero', async () => {
    const t = build({ twin: { id: 'r-twin', status: 'PENDING', amount: new Decimal(50) } });
    const r = await t.svc.createRefund({
      orderId: 'o1',
      reason: 'x',
      amount: 50,
      requestedBy: 'u1',
    });
    expect(r).toEqual(expect.objectContaining({ replayed: true }));
    expect(t.banorte.refund).not.toHaveBeenCalled();
  });

  it('rechaza importes con más de 2 decimales', async () => {
    const t = build({});
    await expect(t.svc.createRefund({ orderId: 'o1', reason: 'x', amount: 0.001 })).rejects.toThrow(
      '2 decimales'
    );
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

  it('el estado final se calcula bajo candado y nunca baja de REFUNDED', async () => {
    const t = build({ completedSum: 50 });
    const svc = Object.create(PaymentService.prototype) as PaymentService;
    const order = {
      eventId: 'e1',
      status: 'REFUNDED',
      totalAmount: new Decimal(100),
      payment: { amount: new Decimal(100) },
    };
    (t.prisma.order as { findUnique: jest.Mock }).findUnique.mockResolvedValue(order);
    const update = jest.fn();
    (t.prisma.order as Record<string, unknown>).update = update;
    Object.assign(svc, { prisma: t.prisma });
    const r = await (
      svc as unknown as { applyRefundInventory: (id: string) => Promise<{ becameFull: boolean }> }
    ).applyRefundInventory('o1');
    expect(r.becameFull).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(t.prisma.$queryRaw).toHaveBeenCalled();
  });
});
