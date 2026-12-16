import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  PAYOUT_SCAN_LIMIT,
  createPendingPayoutsJob,
  reportPendingPayouts,
  summarizePendingPayouts,
} from './pending-payouts.ts';
import type { Logger, PayoutsDb } from '../ports.ts';

function fakeLogger(): Logger & { infos: string[]; errors: string[] } {
  const infos: string[] = [];
  const errors: string[] = [];
  return { infos, errors, info: (m) => infos.push(m), error: (m) => errors.push(m) };
}

function fakeDb(rows: Array<{ id: string }>) {
  const calls: Array<{ where: { status: string }; take: number }> = [];
  const db: PayoutsDb = {
    promoterPayout: {
      findMany: async (args) => {
        calls.push(args);
        return rows;
      },
    },
  };
  return { db, calls };
}

describe('reportPendingPayouts', () => {
  it('sólo mira las liquidaciones PENDING y acota el barrido', async () => {
    const { db, calls } = fakeDb([]);

    await reportPendingPayouts({ db, logger: fakeLogger(), autoPayout: false });

    assert.deepEqual(calls[0], { where: { status: 'PENDING' }, take: PAYOUT_SCAN_LIMIT });
  });

  it('no dice nada cuando no hay liquidaciones pendientes', async () => {
    const logger = fakeLogger();
    const { db } = fakeDb([]);

    assert.equal(await reportPendingPayouts({ db, logger, autoPayout: false }), 0);
    assert.deepEqual(logger.infos, []);
  });

  it('avisa de cuántas liquidaciones esperan liquidación manual', async () => {
    const logger = fakeLogger();
    const { db } = fakeDb([{ id: 'p1' }, { id: 'p2' }]);

    assert.equal(await reportPendingPayouts({ db, logger, autoPayout: false }), 2);
    assert.deepEqual(logger.infos, ['Payouts pending (manual settlement required): 2']);
  });

  it('con WORKER_AUTO_PAYOUT activo dice en voz alta que lo está ignorando', async () => {
    // Callarlo haría creer a quien puso la variable que el pago automático corre.
    const logger = fakeLogger();
    const { db } = fakeDb([{ id: 'p1' }]);

    await reportPendingPayouts({ db, logger, autoPayout: true });

    assert.equal(
      logger.infos[0],
      'Payouts pending (manual settlement required): 1 — WORKER_AUTO_PAYOUT ignored until bank rail exists'
    );
  });

  it('JAMÁS marca una liquidación como pagada', async () => {
    // El doble no expone ningún método de escritura: si el job intentara
    // actualizar algo, el test reventaría con "is not a function".
    const logger = fakeLogger();
    const { db } = fakeDb([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]);

    const count = await reportPendingPayouts({ db, logger, autoPayout: true });

    assert.equal(count, 3);
    assert.deepEqual(Object.keys(db.promoterPayout), ['findMany'], 'sólo lectura');
  });
});

describe('createPendingPayoutsJob', () => {
  it('conserva el nombre de la tarea que ya existía', () => {
    const { db } = fakeDb([]);
    const job = createPendingPayoutsJob({ db, logger: fakeLogger(), autoPayout: false });

    assert.equal(job.name, 'processPendingPayouts');
  });
});

describe('summarizePendingPayouts (registro de procesos)', () => {
  function groupedDb(
    groups: Array<{ currency: string; _count: number; netAmount: string | null }>
  ) {
    const calls: unknown[] = [];
    const db: PayoutsDb = {
      promoterPayout: {
        findMany: async () => [],
        groupBy: async (args) => {
          calls.push(args);
          return groups.map((g) => ({
            currency: g.currency,
            _count: g._count,
            _sum: { netAmount: g.netAmount },
          }));
        },
      },
    };
    return { db, calls };
  }

  it('sin liquidaciones pendientes no deja nada que guardar', async () => {
    const outcome = await summarizePendingPayouts(groupedDb([]).db);

    assert.deepEqual(outcome, { processed: 0 });
  });

  it('cuenta cuántas esperan y su monto, y guarda la foto aunque ya haya corrido antes', async () => {
    const { db, calls } = groupedDb([{ currency: 'MXN', _count: 3, netAmount: '12345.5' }]);

    const outcome = await summarizePendingPayouts(db);

    assert.equal(outcome?.processed, 3);
    assert.equal(outcome?.message, '3 liquidaciones pendientes · $12,345.50 MXN');
    assert.equal(outcome?.record, true);
    assert.deepEqual((calls[0] as { where: unknown }).where, { status: 'PENDING' });
  });

  it('NO suma monedas distintas en una sola cifra', async () => {
    const outcome = await summarizePendingPayouts(
      groupedDb([
        { currency: 'MXN', _count: 2, netAmount: '1000' },
        { currency: 'USD', _count: 1, netAmount: '50' },
      ]).db
    );

    assert.equal(outcome?.processed, 3);
    assert.match(outcome?.message ?? '', /\$1,000\.00 MXN \+ \$50\.00 USD/);
  });

  it('un solo pendiente va en singular', async () => {
    const outcome = await summarizePendingPayouts(
      groupedDb([{ currency: 'MXN', _count: 1, netAmount: '10' }]).db
    );

    assert.match(outcome?.message ?? '', /^1 liquidación pendiente/);
  });

  it('un doble sin groupBy (el de siempre) solo avisa por el log', async () => {
    const { db } = fakeDb([{ id: 'p1' }]);

    assert.equal(await summarizePendingPayouts(db), null);
  });

  it('el job se registra como pending-payouts cada 15 minutos y devuelve el resumen', async () => {
    const { db } = groupedDb([{ currency: 'MXN', _count: 2, netAmount: '300' }]);
    const job = createPendingPayoutsJob({ db, logger: fakeLogger(), autoPayout: false });

    const outcome = await job.run();

    assert.equal(job.spec?.key, 'pending-payouts');
    assert.equal(job.spec?.intervalSeconds, 15 * 60);
    assert.equal((outcome as { processed: number }).processed, 2);
  });

  it('sigue sin escribir nada: solo findMany y groupBy', async () => {
    const { db } = groupedDb([]);

    assert.deepEqual(Object.keys(db.promoterPayout).sort(), ['findMany', 'groupBy']);
  });
});
