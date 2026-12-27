import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  PENDING_ORDER_GRACE_MS,
  cancelExpiredOrder,
  createExpirePendingOrdersJob,
  expirePendingOrders,
} from './expire-pending-orders.ts';
import type { ActiveHold, ExpireOrderTx, ExpirePendingDb } from './expire-pending-orders.ts';
import type { Logger } from '../ports.ts';

function fakeLogger(): Logger & { infos: string[]; errors: string[] } {
  const infos: string[] = [];
  const errors: string[] = [];
  return { infos, errors, info: (m) => infos.push(m), error: (m) => errors.push(m) };
}

const NOW = new Date('2026-12-16T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

type OrderRow = {
  id: string;
  publicId: string;
  organizationId: string;
  expiresAt: Date;
  status: string;
};
type IntentRow = { id: string; orderId: string; status: string; metadata: unknown };
type HoldRow = ActiveHold & { status: string };

/**
 * Base en memoria con la semántica que importa: las transiciones condicionadas
 * (`updateMany where status = …`) solo afectan filas que siguen en ese estado.
 */
function memoryDb(seed: { orders: OrderRow[]; intents?: IntentRow[]; holds?: HoldRow[] }) {
  const orders = seed.orders.map((o) => ({ ...o }));
  const intents = (seed.intents ?? []).map((i) => ({ ...i }));
  const holds = (seed.holds ?? []).map((h) => ({ ...h }));
  const audits: Array<Record<string, unknown>> = [];
  const ticketReleases: Array<{ eventId: string; seatId: string }> = [];
  const gaReleases: Array<{ values: unknown[]; sql: string }> = [];
  const txCalls: string[] = [];
  let failOrderId: string | null = null;

  const tx: ExpireOrderTx = {
    $executeRaw: (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      gaReleases.push({ values, sql: strings.join('?') });
      return 1;
    }) as ExpireOrderTx['$executeRaw'],
    order: {
      updateMany: async ({ where, data }) => {
        txCalls.push(`order.updateMany:${where.id}`);
        if (failOrderId === where.id) throw new Error('deadlock detected');
        const row = orders.find((o) => o.id === where.id && o.status === where.status);
        if (!row) return { count: 0 };
        row.status = data.status;
        return { count: 1 };
      },
    },
    paymentIntent: {
      findMany: async ({ where }) =>
        intents
          .filter((i) => i.orderId === where.orderId && i.status === where.status)
          .map((i) => ({ id: i.id, metadata: i.metadata })),
      updateMany: async ({ where, data }) => {
        const row = intents.find((i) => i.id === where.id && i.status === where.status);
        if (!row) return { count: 0 };
        row.status = data.status;
        row.metadata = data.metadata;
        return { count: 1 };
      },
    },
    seatHold: {
      findMany: async ({ where }) =>
        holds
          .filter((h) => where.id.in.includes(h.id) && h.status === where.status)
          .map(({ status: _status, ...rest }) => rest),
      updateMany: async ({ where, data }) => {
        const row = holds.find((h) => h.id === where.id && h.status === where.status);
        if (!row) return { count: 0 };
        row.status = data.status;
        return { count: 1 };
      },
    },
    ticket: {
      updateMany: async ({ where }) => {
        ticketReleases.push({ eventId: where.eventId, seatId: where.seatId });
        return { count: 1 };
      },
    },
    auditEvent: {
      create: async ({ data }) => {
        audits.push(data);
        return {};
      },
    },
  };

  const db: ExpirePendingDb = {
    order: {
      findMany: async ({ where, take }) =>
        orders
          .filter((o) => o.status === where.status && o.expiresAt < where.expiresAt.lt)
          .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
          .slice(0, take)
          .map(({ status: _status, ...rest }) => rest),
    },
    $transaction: async (fn) => fn(tx),
  };

  return {
    db,
    orders,
    intents,
    holds,
    audits,
    ticketReleases,
    gaReleases,
    txCalls,
    failOn: (id: string) => {
      failOrderId = id;
    },
  };
}

function order(id: string, hoursOverdue: number, status = 'PENDING'): OrderRow {
  return {
    id,
    publicId: `BT-${id}`,
    organizationId: 'org1',
    expiresAt: new Date(NOW.getTime() - hoursOverdue * HOUR),
    status,
  };
}

describe('expirePendingOrders', () => {
  it('cancela las PENDING con más de 24 h de gracia y deja las recientes', async () => {
    const mem = memoryDb({
      orders: [
        order('viejo', 30),
        order('justo', 25),
        order('en-gracia', 10),
        order('vigente', -2),
      ],
    });

    const result = await expirePendingOrders({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    assert.equal(result.cancelled, 2);
    const byId = Object.fromEntries(mem.orders.map((o) => [o.id, o.status]));
    assert.deepEqual(byId, {
      viejo: 'CANCELLED',
      justo: 'CANCELLED',
      'en-gracia': 'PENDING',
      vigente: 'PENDING',
    });
  });

  it('la gracia es de 24 horas exactas por omisión', () => {
    assert.equal(PENDING_ORDER_GRACE_MS, 24 * HOUR);
  });

  it('es idempotente: la segunda pasada no encuentra nada que hacer', async () => {
    const mem = memoryDb({ orders: [order('a', 30), order('b', 40)] });
    const deps = { db: mem.db, logger: fakeLogger(), now: () => NOW };

    const first = await expirePendingOrders(deps);
    const second = await expirePendingOrders(deps);

    assert.equal(first.cancelled, 2);
    assert.equal(second.cancelled, 0);
    assert.equal(mem.audits.length, 2, 'una sola auditoría por orden');
  });

  it('nunca pisa una orden que se pagó entre la consulta y la transición', async () => {
    const mem = memoryDb({ orders: [order('pagada', 30)] });
    // La consulta la vio PENDING, pero el pago entró justo antes de la transición.
    const stale = mem.db.order.findMany;
    mem.db.order.findMany = async (args) => {
      const rows = await stale(args);
      mem.orders[0].status = 'COMPLETED';
      return rows;
    };

    const result = await expirePendingOrders({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    assert.equal(result.cancelled, 0);
    assert.equal(mem.orders[0].status, 'COMPLETED');
    assert.equal(mem.audits.length, 0, 'ni intents ni auditoría de una orden que no se cancela');
  });

  it('cierra el intent pendiente con el motivo expired y conserva su metadata', async () => {
    const mem = memoryDb({
      orders: [order('a', 30)],
      intents: [
        { id: 'i1', orderId: 'a', status: 'PENDING', metadata: { reference: 'REF1', holdIds: [] } },
        { id: 'i2', orderId: 'a', status: 'COMPLETED', metadata: { reference: 'OTRA' } },
      ],
    });

    await expirePendingOrders({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    const pending = mem.intents.find((i) => i.id === 'i1');
    assert.equal(pending?.status, 'CANCELLED');
    assert.deepEqual(pending?.metadata, {
      reference: 'REF1',
      holdIds: [],
      cancelledReason: 'expired',
      cancelledAt: NOW.toISOString(),
    });
    const done = mem.intents.find((i) => i.id === 'i2');
    assert.equal(done?.status, 'COMPLETED', 'un intent ya cobrado no se toca');
  });

  it('deja auditoría ORDER_EXPIRED con el motivo', async () => {
    const mem = memoryDb({ orders: [order('a', 30)] });

    await expirePendingOrders({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    assert.equal(mem.audits[0].action, 'ORDER_EXPIRED');
    assert.equal(mem.audits[0].entityId, 'a');
    assert.equal((mem.audits[0].metadata as { reason: string }).reason, 'expired');
  });

  it('libera los holds que siguen activos (asiento y admisión general) y solo esos', async () => {
    const mem = memoryDb({
      orders: [order('a', 30)],
      intents: [
        {
          id: 'i1',
          orderId: 'a',
          status: 'PENDING',
          metadata: { holdIds: ['h-asiento', 'h-ga', 'h-ya-liberado'] },
        },
      ],
      holds: [
        {
          id: 'h-asiento',
          eventId: 'e1',
          seatId: 's1',
          offerId: 'o1',
          quantity: 1,
          status: 'ACTIVE',
        },
        { id: 'h-ga', eventId: 'e1', seatId: null, offerId: 'o2', quantity: 3, status: 'ACTIVE' },
        {
          id: 'h-ya-liberado',
          eventId: 'e1',
          seatId: 's9',
          offerId: 'o1',
          quantity: 1,
          status: 'EXPIRED',
        },
      ],
    });

    const result = await expirePendingOrders({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    assert.equal(result.releasedHolds, 2);
    assert.deepEqual(mem.ticketReleases, [{ eventId: 'e1', seatId: 's1' }]);
    assert.equal(mem.gaReleases.length, 1);
    assert.ok(mem.gaReleases[0].values.includes(3), 'suelta tantos boletos como cantidad apartada');
    assert.match(
      mem.gaReleases[0].sql,
      /"seatId" IS NULL/,
      'en una zona mixta solo se sueltan boletos SIN asiento: el HELD con asiento es de otro comprador'
    );
    assert.equal(mem.holds.find((h) => h.id === 'h-ya-liberado')?.status, 'EXPIRED');
    assert.equal(
      mem.holds.find((h) => h.id === 'h-asiento')?.status,
      'RELEASED',
      'el asiento queda RELEASED, no vuelve a venderse dos veces'
    );
  });

  it('un fallo en una orden no frena a las demás y se reporta', async () => {
    const mem = memoryDb({ orders: [order('mala', 40), order('buena', 30)] });
    mem.failOn('mala');
    const logger = fakeLogger();

    const result = await expirePendingOrders({ db: mem.db, logger, now: () => NOW });

    assert.equal(result.cancelled, 1);
    assert.equal(result.failed, 1);
    assert.equal(logger.errors.length, 1);
    assert.match(logger.errors[0], /BT-mala/);
    assert.equal(mem.orders.find((o) => o.id === 'buena')?.status, 'CANCELLED');
  });

  it('una orden que falla no se reintenta en cada ronda del mismo tick', async () => {
    const mem = memoryDb({ orders: [order('mala', 40)] });
    mem.failOn('mala');

    await expirePendingOrders({
      db: mem.db,
      logger: fakeLogger(),
      now: () => NOW,
      batchSize: 1,
      maxRounds: 10,
    });

    const attempts = mem.txCalls.filter((c) => c === 'order.updateMany:mala').length;
    assert.equal(attempts, 1);
  });

  it('procesa el backlog por lotes hasta vaciarlo', async () => {
    const mem = memoryDb({
      orders: Array.from({ length: 25 }, (_, i) => order(`o${i}`, 30 + i)),
    });

    const result = await expirePendingOrders({
      db: mem.db,
      logger: fakeLogger(),
      now: () => NOW,
      batchSize: 10,
      maxRounds: 10,
    });

    assert.equal(result.cancelled, 25);
  });

  it('tope de rondas: un backlog enorme no monopoliza el tick', async () => {
    const mem = memoryDb({
      orders: Array.from({ length: 50 }, (_, i) => order(`o${i}`, 30 + i)),
    });

    const result = await expirePendingOrders({
      db: mem.db,
      logger: fakeLogger(),
      now: () => NOW,
      batchSize: 10,
      maxRounds: 2,
    });

    assert.equal(result.cancelled, 20);
  });

  it('avisa por el log solo cuando canceló algo', async () => {
    const empty = fakeLogger();
    await expirePendingOrders({ db: memoryDb({ orders: [] }).db, logger: empty, now: () => NOW });
    assert.deepEqual(empty.infos, []);

    const busy = fakeLogger();
    await expirePendingOrders({
      db: memoryDb({ orders: [order('a', 30)] }).db,
      logger: busy,
      now: () => NOW,
    });
    assert.equal(busy.infos.length, 1);
  });
});

describe('cancelExpiredOrder', () => {
  it('si otra réplica ya la movió, no toca intents, holds ni auditoría', async () => {
    const mem = memoryDb({
      orders: [order('a', 30, 'CANCELLED')],
      intents: [{ id: 'i1', orderId: 'a', status: 'PENDING', metadata: {} }],
    });
    // Usa el tx interno a través de la transacción del doble.
    const outcome = await mem.db.$transaction((tx) =>
      cancelExpiredOrder(tx, { ...mem.orders[0] }, NOW)
    );

    assert.deepEqual(outcome, { cancelled: false, releasedHolds: 0 });
    assert.equal(mem.intents[0].status, 'PENDING');
    assert.equal(mem.audits.length, 0);
  });
});

describe('createExpirePendingOrdersJob', () => {
  it('se registra como expire-pending-orders cada 5 minutos', () => {
    const job = createExpirePendingOrdersJob({
      db: memoryDb({ orders: [] }).db,
      logger: fakeLogger(),
    });

    assert.equal(job.spec?.key, 'expire-pending-orders');
    assert.equal(job.spec?.intervalSeconds, 300);
  });

  it('reporta cuántas canceló', async () => {
    const mem = memoryDb({ orders: [order('a', 30), order('b', 31)] });
    const job = createExpirePendingOrdersJob({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    const outcome = await job.run();

    assert.equal((outcome as { processed: number }).processed, 2);
    assert.match((outcome as { message: string }).message, /2 órdenes canceladas/);
  });

  it('con fallos devuelve ERROR para que se vea en la pantalla', async () => {
    const mem = memoryDb({ orders: [order('mala', 30)] });
    mem.failOn('mala');
    const job = createExpirePendingOrdersJob({ db: mem.db, logger: fakeLogger(), now: () => NOW });

    const outcome = await job.run();

    assert.equal((outcome as { status: string }).status, 'ERROR');
  });
});
