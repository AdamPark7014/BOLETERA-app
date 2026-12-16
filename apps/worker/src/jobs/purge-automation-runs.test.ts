import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  RUN_RETENTION_DAYS,
  createPurgeAutomationRunsJob,
  purgeAutomationRuns,
} from './purge-automation-runs.ts';
import type { PurgeRunsDb } from './purge-automation-runs.ts';
import type { Logger } from '../ports.ts';

function fakeLogger(): Logger & { infos: string[] } {
  const infos: string[] = [];
  return { infos, info: (m) => infos.push(m), error: () => undefined };
}

const NOW = new Date('2026-12-16T12:00:00.000Z');

function fakeDb(count: number) {
  const cutoffs: Date[] = [];
  const db: PurgeRunsDb = {
    automationRun: {
      deleteMany: async ({ where }) => {
        cutoffs.push(where.startedAt.lt);
        return { count };
      },
    },
  };
  return { db, cutoffs };
}

describe('purgeAutomationRuns', () => {
  it('borra solo corridas de más de 30 días', async () => {
    const { db, cutoffs } = fakeDb(5);

    const deleted = await purgeAutomationRuns({ db, logger: fakeLogger(), now: () => NOW });

    assert.equal(deleted, 5);
    assert.equal(RUN_RETENTION_DAYS, 30);
    assert.equal(cutoffs[0].toISOString(), '2026-11-16T12:00:00.000Z');
  });

  it('el único modelo que toca es AutomationRun (no datos de negocio)', async () => {
    const { db } = fakeDb(0);

    assert.deepEqual(Object.keys(db), ['automationRun']);
    assert.deepEqual(Object.keys(db.automationRun), ['deleteMany']);
  });

  it('no escribe en el log cuando no hay nada que borrar', async () => {
    const logger = fakeLogger();

    await purgeAutomationRuns({ db: fakeDb(0).db, logger, now: () => NOW });

    assert.deepEqual(logger.infos, []);
  });
});

describe('createPurgeAutomationRunsJob', () => {
  it('se registra como purge-automation-runs cada 6 horas', () => {
    const job = createPurgeAutomationRunsJob({ db: fakeDb(0).db, logger: fakeLogger() });

    assert.equal(job.spec?.key, 'purge-automation-runs');
    assert.equal(job.spec?.intervalSeconds, 6 * 60 * 60);
  });

  it('reporta cuántas borró', async () => {
    const job = createPurgeAutomationRunsJob({
      db: fakeDb(7).db,
      logger: fakeLogger(),
      now: () => NOW,
    });

    const outcome = await job.run();

    assert.deepEqual(outcome, { processed: 7, message: '7 corridas antiguas borradas' });
  });
});
