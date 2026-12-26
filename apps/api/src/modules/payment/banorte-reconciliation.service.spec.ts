const mockGetPaymentStatus = jest.fn();
let mockIsDemo = false;

jest.mock('@boletera/payments', () => ({
  getBanorteConfig: () => ({ isDemo: mockIsDemo }),
  getProvider: () => ({ getPaymentStatus: (...args: unknown[]) => mockGetPaymentStatus(...args) }),
}));
jest.mock('./payment.service', () => ({ PaymentService: class PaymentService {} }));

import { BanorteReconciliationService } from './banorte-reconciliation.service';

const HOUR = 60 * 60 * 1000;

type OrderRow = {
  id: string;
  publicId: string;
  status: string;
  channel: string;
  paymentMethod: string;
  expiresAt: Date;
  createdAt: Date;
};
type IntentRow = {
  id: string;
  orderId: string;
  status: string;
  externalId: string | null;
  createdAt: Date;
  metadata: Record<string, unknown> | null;
};

/** Base en memoria con los filtros que usa el servicio (el resto de Prisma no se necesita). */
function fakePrisma(orders: OrderRow[], intents: IntentRow[]) {
  const findManyArgs: Array<Record<string, unknown>> = [];
  const prisma = {
    order: {
      findMany: jest.fn(async (args: any) => {
        findManyArgs.push(args);
        const w = args.where;
        const rows = orders
          .filter(
            (o) =>
              w.status.in.includes(o.status) &&
              o.channel === w.channel &&
              w.paymentMethod.in.includes(o.paymentMethod) &&
              o.expiresAt > w.expiresAt.gt
          )
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, args.take);
        return rows.map((o) => ({ id: o.id, publicId: o.publicId, status: o.status }));
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = orders.find((o) => o.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = orders.find(
          (o) => o.id === where.id && (where.status === undefined || o.status === where.status)
        );
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    paymentIntent: {
      findMany: jest.fn(async (args: any) => {
        const w = args.where;
        return intents
          .filter((i) => w.orderId.in.includes(i.orderId) && i.status === w.status)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = intents.find((i) => i.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => intents.find((i) => i.id === where.id) ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const estados: string[] = where.status.in ?? [where.status];
        const row = intents.find((i) => i.id === where.id && estados.includes(i.status));
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(async (work: (tx: any) => Promise<unknown>) => work(prisma)),
  };
  Object.assign(prisma.paymentIntent, {
    findFirst: jest.fn(
      async ({ where }: any) =>
        intents
          .filter((i) => i.orderId === where.orderId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null
    ),
  });
  return { prisma, findManyArgs };
}

function seed(count: number, opts: { hoursOverdue?: (i: number) => number } = {}) {
  const now = Date.now();
  const orders: OrderRow[] = [];
  const intents: IntentRow[] = [];
  for (let i = 0; i < count; i++) {
    const overdue = opts.hoursOverdue ? opts.hoursOverdue(i) : -1;
    orders.push({
      id: `o${i}`,
      publicId: `BT-${i}`,
      status: 'PENDING',
      channel: 'WEB',
      paymentMethod: 'SPEI',
      expiresAt: new Date(now - overdue * HOUR),
      createdAt: new Date(now - (count - i) * 60_000),
    });
    intents.push({
      id: `i${i}`,
      orderId: `o${i}`,
      status: 'PENDING',
      externalId: `ref-${i}`,
      createdAt: new Date(now - (count - i) * 60_000),
      metadata: null,
    });
  }
  return { orders, intents };
}

function build(orders: OrderRow[], intents: IntentRow[]) {
  const { prisma, findManyArgs } = fakePrisma(orders, intents);
  const payments = { completeOrder: jest.fn(async () => ({})) };
  const service = new BanorteReconciliationService(prisma as never, payments as never);
  return { service, prisma, payments, findManyArgs };
}

describe('BanorteReconciliationService.reconcilePendingSpei', () => {
  beforeEach(() => {
    mockGetPaymentStatus.mockReset();
    mockGetPaymentStatus.mockResolvedValue({ status: 'pending' });
    mockIsDemo = false;
    delete process.env.BANORTE_RECONCILE_MAX_ATTEMPTS;
  });

  it('en modo demo no consulta nada', async () => {
    mockIsDemo = true;
    const { orders, intents } = seed(2);
    const { service, prisma } = build(orders, intents);

    const result = await service.reconcilePendingSpei();

    expect(result).toEqual({ checked: 0, completed: 0, demo: true });
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('las referencias abandonadas (vencidas hace más de 24 h) ya no ocupan el lote', async () => {
    // 60 abandonadas viejas (las primeras por antigüedad) + 3 pagos nuevos vigentes.
    const { orders, intents } = seed(63, { hoursOverdue: (i) => (i < 60 ? 30 : -1) });
    const { service } = build(orders, intents);

    const result = await service.reconcilePendingSpei(50);

    expect(result.checked).toBe(3);
    const asked = mockGetPaymentStatus.mock.calls.map((c) => c[0]);
    expect(asked.sort()).toEqual(['ref-60', 'ref-61', 'ref-62']);
  });

  it('una orden recién vencida (dentro de la gracia de 24 h) todavía se revisa', async () => {
    const { orders, intents } = seed(1, { hoursOverdue: () => 5 });
    const { service } = build(orders, intents);

    const result = await service.reconcilePendingSpei();

    expect(result.checked).toBe(1);
  });

  it('turnos parejos: lo nunca revisado va primero y lo revisado hace más va antes que lo reciente', async () => {
    const { orders, intents } = seed(4);
    intents[0].metadata = { lastReconcileAt: new Date(Date.now() - 5_000).toISOString() };
    intents[1].metadata = { lastReconcileAt: new Date(Date.now() - 60_000).toISOString() };
    // intents[2] y [3] nunca se han revisado.
    const { service } = build(orders, intents);

    await service.reconcilePendingSpei(3);

    const asked = mockGetPaymentStatus.mock.calls.map((c) => c[0]);
    expect(asked).toEqual(['ref-2', 'ref-3', 'ref-1']);
  });

  it('tras revisar una referencia pendiente deja la marca de revisión sin pisar su estado', async () => {
    const { orders, intents } = seed(1);
    intents[0].metadata = { reference: 'ABC' };
    const { service, prisma } = build(orders, intents);

    await service.reconcilePendingSpei();

    expect(intents[0].status).toBe('PENDING');
    expect(typeof intents[0].metadata?.lastReconcileAt).toBe('string');
    expect(intents[0].metadata?.reference).toBe('ABC');
    expect(intents[0].metadata?.reconcileAttempts).toBeUndefined();
    // La marca es condicional al estado PENDING: no pisa un pago que entró entre tanto.
    expect(prisma.paymentIntent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'i0', status: 'PENDING' } })
    );
  });

  it('las rondas siguientes ya no se quedan siempre con las mismas 50', async () => {
    const { orders, intents } = seed(120);
    const { service } = build(orders, intents);

    await service.reconcilePendingSpei(50);
    await service.reconcilePendingSpei(50);
    await service.reconcilePendingSpei(50);

    const seen = new Set(mockGetPaymentStatus.mock.calls.map((c) => c[0]));
    expect(seen.size).toBe(120);
  });

  it('completa la orden cuando Banorte confirma el pago', async () => {
    const { orders, intents } = seed(1);
    mockGetPaymentStatus.mockResolvedValue({
      status: 'completed',
      amount: 500,
      currency: 'MXN',
      rawCode: '00',
    });
    const { service, payments } = build(orders, intents);

    const result = await service.reconcilePendingSpei();

    expect(result.completed).toBe(1);
    expect(payments.completeOrder).toHaveBeenCalledWith('o0', 'ref-0', {
      amount: 500,
      currency: 'MXN',
      rawCode: '00',
      source: 'banorte_reconcile',
    });
  });

  it('un rechazo explícito cierra la orden como FAILED', async () => {
    const { orders, intents } = seed(1);
    mockGetPaymentStatus.mockResolvedValue({ status: 'failed', rawCode: '51' });
    const { service } = build(orders, intents);

    const result = await service.reconcilePendingSpei();

    expect(result.failed).toBe(1);
    expect(orders[0].status).toBe('FAILED');
    expect(intents[0].status).toBe('FAILED');
    expect(intents[0].metadata?.reconcileAttempts).toBe(1);
  });

  it('un rechazo que llega tarde no pisa una orden que el IPN ya completó', async () => {
    const { orders, intents } = seed(1);
    mockGetPaymentStatus.mockImplementation(async () => {
      // Mientras se consultaba a Banorte, el IPN completó la orden.
      orders[0].status = 'COMPLETED';
      return { status: 'failed', rawCode: '51' };
    });
    const { service } = build(orders, intents);

    await service.reconcilePendingSpei();

    expect(orders[0].status).toBe('COMPLETED');
  });

  it('un pago que no se puede asentar suma un intento y al llegar al tope la orden se salta', async () => {
    process.env.BANORTE_RECONCILE_MAX_ATTEMPTS = '2';
    const { orders, intents } = seed(1);
    mockGetPaymentStatus.mockResolvedValue({ status: 'completed', amount: 1, currency: 'MXN' });
    const { service, payments } = build(orders, intents);
    payments.completeOrder.mockRejectedValue(new Error('descuadre'));

    await service.reconcilePendingSpei();
    await service.reconcilePendingSpei();
    const third = await service.reconcilePendingSpei();

    expect(mockGetPaymentStatus).toHaveBeenCalledTimes(2);
    expect(third).toMatchObject({ checked: 0, skipped: 1, maxAttempts: 2 });
  });

  it('un corte del banco no gasta intentos: al volver, el pago se asienta', async () => {
    process.env.BANORTE_RECONCILE_MAX_ATTEMPTS = '2';
    const { orders, intents } = seed(1);
    const { service, payments } = build(orders, intents);
    mockGetPaymentStatus.mockRejectedValue(new Error('timeout'));
    for (let i = 0; i < 6; i++) await service.reconcilePendingSpei();
    expect(intents[0].metadata?.reconcileAttempts).toBeUndefined();
    expect(intents[0].metadata?.lastReconcileError).toBe('timeout');

    mockGetPaymentStatus.mockResolvedValue({ status: 'completed', amount: 500, currency: 'MXN' });
    await expect(service.reconcilePendingSpei()).resolves.toMatchObject({ completed: 1 });
    expect(payments.completeOrder).toHaveBeenCalledTimes(1);
  });

  it('una orden cancelada o fallida con referencia entregada se sigue preguntando; sin referencia no', async () => {
    const { orders, intents } = seed(4);
    orders[0].status = 'CANCELLED';
    orders[1].status = 'FAILED';
    orders[2].status = 'FAILED';
    intents[2].externalId = 'pending_x';
    orders[3].status = 'PENDING_REFUND';
    const { service } = build(orders, intents);

    await service.reconcilePendingSpei();

    const asked = mockGetPaymentStatus.mock.calls.map((c) => c[0]);
    expect(asked.sort()).toEqual(['ref-0', 'ref-1']);
  });

  it('una orden sin referencia (sin intent) no rompe la pasada', async () => {
    const { orders, intents } = seed(2);
    intents.splice(0, 1);
    const { service } = build(orders, intents);

    const result = await service.reconcilePendingSpei();

    expect(result.checked).toBe(1);
  });

  it('solo mira órdenes WEB pendientes con SPEI u OXXO', async () => {
    const { orders, intents } = seed(3);
    orders[0].paymentMethod = 'CARD';
    orders[1].channel = 'POS';
    const { service } = build(orders, intents);

    const result = await service.reconcilePendingSpei();

    expect(result.checked).toBe(1);
    expect(mockGetPaymentStatus).toHaveBeenCalledWith('ref-2');
  });
});
