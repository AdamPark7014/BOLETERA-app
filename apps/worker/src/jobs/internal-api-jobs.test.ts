import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  INTERNAL_PATHS,
  createDrainOutboxJob,
  createEventRemindersJob,
  createExpireWaitlistClaimsJob,
  createReconciliationChecksJob,
  describeDrain,
  describeReconciliation,
  postInternal,
} from './internal-api-jobs.ts';
import type { InternalFetch } from './internal-api-jobs.ts';
import type { JobOutcome, Logger } from '../ports.ts';

function fakeLogger(): Logger {
  return { info: () => undefined, error: () => undefined };
}

type Call = { url: string; method?: string; headers?: Record<string, string>; hasSignal: boolean };

function recordingFetch(response: {
  ok: boolean;
  status?: number;
  body?: unknown;
  throws?: Error;
  jsonThrows?: boolean;
}): InternalFetch & { calls: Call[] } {
  const calls: Call[] = [];
  const fn = (async (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }
  ) => {
    calls.push({
      url,
      method: init?.method,
      headers: init?.headers,
      hasSignal: Boolean(init?.signal),
    });
    if (response.throws) throw response.throws;
    return {
      ok: response.ok,
      status: response.status,
      json: async () => {
        if (response.jsonThrows) throw new Error('Unexpected token <');
        return response.body;
      },
    };
  }) as InternalFetch & { calls: Call[] };
  fn.calls = calls;
  return fn;
}

const base = {
  apiInternalUrl: 'http://api:4000/api/v1',
  internalSecret: 's3cr3t',
  logger: fakeLogger(),
};

describe('postInternal', () => {
  it('hace POST con el secreto interno y un tope de tiempo', async () => {
    const fetchFn = recordingFetch({ ok: true, body: { sent: 1 } });

    const result = await postInternal({ ...base, fetchFn }, INTERNAL_PATHS.drainOutbox);

    assert.deepEqual(result, { ok: true, data: { sent: 1 } });
    assert.equal(fetchFn.calls[0].url, 'http://api:4000/api/v1/internal/automation/drain-outbox');
    assert.equal(fetchFn.calls[0].method, 'POST');
    assert.deepEqual(fetchFn.calls[0].headers, { 'X-Internal-Secret': 's3cr3t' });
    assert.equal(fetchFn.calls[0].hasSignal, true, 'un API colgado no puede dejar el job en vuelo');
  });

  it('el API caído devuelve el motivo sin lanzar', async () => {
    const result = await postInternal(
      { ...base, fetchFn: recordingFetch({ ok: false, throws: new Error('ECONNREFUSED') }) },
      INTERNAL_PATHS.drainOutbox
    );

    assert.deepEqual(result, { ok: false, message: 'La API interna no respondió.' });
  });

  it('un 401 se reporta con su código (secreto mal configurado)', async () => {
    const result = await postInternal(
      { ...base, fetchFn: recordingFetch({ ok: false, status: 401 }) },
      INTERNAL_PATHS.drainOutbox
    );

    assert.deepEqual(result, { ok: false, message: 'La API interna respondió 401.' });
  });

  it('un 200 con cuerpo ilegible no revienta', async () => {
    const result = await postInternal(
      { ...base, fetchFn: recordingFetch({ ok: true, jsonThrows: true }) },
      INTERNAL_PATHS.drainOutbox
    );

    assert.equal(result.ok, false);
  });
});

describe('describeDrain', () => {
  it('cuenta reenviados y marca aviso si algo falló', () => {
    const outcome = describeDrain({ sent: 3, retry: 1, failed: 0 });

    assert.equal(outcome.processed, 4);
    assert.equal(outcome.status, 'WARN');
    assert.match(outcome.message ?? '', /3 avisos reenviados/);
  });

  it('sin trabajo no deja mensaje ni estado de aviso', () => {
    const outcome = describeDrain({});

    assert.equal(outcome.processed, 0);
    assert.equal(outcome.status, 'OK');
    assert.equal(outcome.message, undefined);
  });
});

describe('describeReconciliation', () => {
  it('todo en orden: guarda la corrida igual y no deja muestras', () => {
    const outcome = describeReconciliation({
      summary: { ok: 11, warn: 0, error: 0 },
      checks: [{ id: 'orphan_tickets', status: 'ok', count: 0 }],
    });

    assert.equal(outcome.status, 'OK');
    assert.equal(outcome.record, true);
    assert.equal(outcome.processed, 0);
    assert.equal(outcome.message, 'Los 11 chequeos están en orden');
  });

  it('con hallazgos de error marca WARN (el proceso sí corrió) y suma las incidencias de los chequeos que fallan', () => {
    const outcome = describeReconciliation({
      summary: { ok: 8, warn: 1, error: 2 },
      checks: [
        { id: 'orders_without_payment', status: 'error', count: 3 },
        { id: 'orphan_tickets', status: 'error', count: 2 },
        { id: 'expired_active_holds', status: 'warn', count: 5 },
        { id: 'otro', status: 'ok', count: 0 },
      ],
    });

    assert.equal(outcome.status, 'WARN');
    assert.equal(outcome.processed, 10);
    assert.match(outcome.message ?? '', /2 chequeos con error/);
    assert.match(outcome.message ?? '', /1 chequeo con aviso/);
  });

  it('el detalle no arrastra las muestras (traen folios y correos)', () => {
    const outcome = describeReconciliation({
      summary: { ok: 0, warn: 0, error: 1 },
      checks: [
        {
          id: 'orders_without_payment',
          status: 'error',
          count: 1,
          // @ts-expect-error: el API manda muestras; no deben llegar al detalle guardado.
          samples: [{ publicId: 'BT-1', email: 'ana@ejemplo.com' }],
        },
      ],
    });

    assert.ok(!JSON.stringify(outcome.detail).includes('ana@ejemplo.com'));
    assert.ok(!JSON.stringify(outcome.detail).includes('samples'));
  });
});

describe('jobs que llaman al API interno', () => {
  const cases: Array<
    [
      string,
      (deps: typeof base & { fetchFn: InternalFetch }) => ReturnType<typeof createDrainOutboxJob>,
      string,
      number,
      string,
      unknown,
    ]
  > = [
    [
      'drain-notification-outbox',
      createDrainOutboxJob,
      INTERNAL_PATHS.drainOutbox,
      30,
      'drainNotificationOutbox',
      { sent: 2 },
    ],
    [
      'expire-waitlist-claims',
      createExpireWaitlistClaimsJob,
      INTERNAL_PATHS.expireWaitlistClaims,
      60,
      'expireWaitlistClaims',
      { expired: 1, offered: 1 },
    ],
    [
      'event-reminders',
      createEventRemindersJob,
      INTERNAL_PATHS.eventReminders,
      600,
      'eventReminders',
      { queued: 4 },
    ],
    [
      'reconciliation-checks',
      createReconciliationChecksJob,
      INTERNAL_PATHS.reconciliationChecks,
      900,
      'reconciliationChecks',
      { summary: { ok: 11 }, checks: [] },
    ],
  ];

  for (const [key, create, path, interval, name, body] of cases) {
    it(`${key}: llama a su endpoint, corre cada ${interval} s y devuelve un resultado`, async () => {
      const fetchFn = recordingFetch({ ok: true, body });
      const job = create({ ...base, fetchFn });

      const outcome = (await job.run()) as JobOutcome;

      assert.equal(job.name, name);
      assert.equal(job.spec?.key, key);
      assert.equal(job.spec?.intervalSeconds, interval);
      assert.ok((job.spec?.description ?? '').length > 10, 'lleva descripción en español');
      assert.equal(fetchFn.calls[0].url, `${base.apiInternalUrl}${path}`);
      assert.notEqual(outcome.status, 'ERROR');
    });

    it(`${key}: con el API caído devuelve ERROR sin lanzar`, async () => {
      const job = create({
        ...base,
        fetchFn: recordingFetch({ ok: false, throws: new Error('x') }),
      });

      const outcome = (await job.run()) as JobOutcome;

      assert.equal(outcome.status, 'ERROR');
      assert.equal(outcome.message, 'La API interna no respondió.');
    });
  }
});
