import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { runSafely, startScheduler } from './runner.ts';
import type { Job, JobOutcome, Logger, RunRecord, RunRecorder } from './ports.ts';

function fakeLogger(): Logger & { infos: string[]; errors: string[] } {
  const infos: string[] = [];
  const errors: string[] = [];
  return { infos, errors, info: (m) => infos.push(m), error: (m) => errors.push(m) };
}

function recorderDouble(options: { disabled?: string[]; failOnRecord?: boolean } = {}) {
  const records: RunRecord[] = [];
  const recorder: RunRecorder = {
    async record(run) {
      if (options.failOnRecord) throw new Error('base caída');
      records.push(run);
    },
    async disabledKeys() {
      return new Set(options.disabled ?? []);
    },
  };
  return { recorder, records };
}

function specJob(
  key: string,
  intervalSeconds: number,
  run: () => Promise<void | JobOutcome> = async () => undefined
): Job {
  return { name: key, spec: { key, description: `desc ${key}`, intervalSeconds }, run };
}

/** Reloj de mentira controlado a mano. */
function manualClock(startMs = Date.UTC(2026, 11, 16, 12, 0, 0)) {
  let current = startMs;
  let tick: (() => void) | undefined;
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
    timers: {
      setInterval: (fn: () => void) => {
        tick = fn;
        return 'handle' as unknown;
      },
      clearInterval: () => undefined,
    },
    fire: () => tick?.(),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('runSafely con registro', () => {
  it('registra el latido de un job que no tuvo trabajo', async () => {
    const { recorder, records } = recorderDouble();

    await runSafely(specJob('release-expired-holds', 30), fakeLogger(), recorder);

    assert.equal(records.length, 1);
    assert.equal(records[0].key, 'release-expired-holds');
    assert.equal(records[0].status, 'OK');
    assert.equal(records[0].processed, 0);
    assert.equal(records[0].forceRecord, false);
  });

  it('lleva al registro lo que el job cuenta (procesados, mensaje, detalle)', async () => {
    const { recorder, records } = recorderDouble();

    await runSafely(
      specJob('expire-pending-orders', 300, async () => ({
        processed: 3,
        message: '3 órdenes canceladas',
        detail: { cancelled: 3 },
      })),
      fakeLogger(),
      recorder
    );

    assert.equal(records[0].processed, 3);
    assert.equal(records[0].message, '3 órdenes canceladas');
    assert.deepEqual(records[0].detail, { cancelled: 3 });
  });

  it('un fallo se registra como ERROR con su mensaje y NO se propaga', async () => {
    const { recorder, records } = recorderDouble();
    const logger = fakeLogger();

    await runSafely(
      specJob('reconcile-spei', 30, async () => {
        throw new Error('socket hang up');
      }),
      logger,
      recorder
    );

    assert.equal(records[0].status, 'ERROR');
    assert.equal(records[0].message, 'socket hang up');
    assert.deepEqual(logger.errors, ['Worker task reconcile-spei failed: socket hang up']);
  });

  it('un ERROR devuelto (sin lanzar) se registra pero no ensucia el log', async () => {
    const { recorder, records } = recorderDouble();
    const logger = fakeLogger();

    await runSafely(
      specJob('drain-notification-outbox', 30, async () => ({
        status: 'ERROR',
        message: 'La API interna no respondió.',
      })),
      logger,
      recorder
    );

    assert.equal(records[0].status, 'ERROR');
    assert.deepEqual(logger.errors, [], 'la API arrancando no debe llenar el log cada 30 s');
  });

  it('si el registro falla, el job ya hizo su trabajo y el error solo queda en el log', async () => {
    const { recorder } = recorderDouble({ failOnRecord: true });
    const logger = fakeLogger();
    let ran = 0;

    await runSafely(
      specJob('a', 30, async () => {
        ran++;
      }),
      logger,
      recorder
    );

    assert.equal(ran, 1);
    assert.equal(logger.errors.length, 1);
    assert.match(logger.errors[0], /No se pudo registrar la corrida de a: base caída/);
  });

  it('un job sin spec no se registra (comportamiento de antes)', async () => {
    const { recorder, records } = recorderDouble();

    await runSafely({ name: 'viejo', run: async () => undefined }, fakeLogger(), recorder);

    assert.equal(records.length, 0);
  });

  it('marca el inicio y el fin con el reloj inyectado', async () => {
    const { recorder, records } = recorderDouble();
    const clock = manualClock();

    await runSafely(
      specJob('a', 30, async () => {
        clock.advance(2_500);
      }),
      fakeLogger(),
      recorder,
      clock.now
    );

    assert.equal(records[0].finishedAt.getTime() - records[0].startedAt.getTime(), 2_500);
  });

  it('forceRecord llega al registro cuando el job lo pide', async () => {
    const { recorder, records } = recorderDouble();

    await runSafely(
      specJob('reconciliation-checks', 900, async () => ({
        record: true,
        message: 'todo en orden',
      })),
      fakeLogger(),
      recorder
    );

    assert.equal(records[0].forceRecord, true);
  });
});

describe('startScheduler: intervalos por job', () => {
  it('un job de 15 min no corre en cada tick de 30 s', async () => {
    const clock = manualClock();
    let ran = 0;
    startScheduler({
      jobs: [specJob('reconciliation-checks', 900, async () => void ran++)],
      logger: fakeLogger(),
      intervalMs: 30_000,
      timers: clock.timers,
      now: clock.now,
    });

    clock.fire(); // primer tick: nunca corrió, le toca
    await settle();
    assert.equal(ran, 1);

    for (let i = 0; i < 29; i++) {
      clock.advance(30_000);
      clock.fire();
      await settle();
    }
    assert.equal(ran, 1, 'en 14.5 min no vuelve a correr');

    clock.advance(30_000); // 15 min desde la primera corrida
    clock.fire();
    await settle();
    assert.equal(ran, 2);
  });

  it('un job de 30 s corre en cada tick de 30 s aunque el reloj llegue unos ms antes', async () => {
    const clock = manualClock();
    let ran = 0;
    startScheduler({
      jobs: [specJob('release-expired-holds', 30, async () => void ran++)],
      logger: fakeLogger(),
      intervalMs: 30_000,
      timers: clock.timers,
      now: clock.now,
    });

    clock.fire();
    await settle();
    clock.advance(29_990); // setInterval real llega con jitter
    clock.fire();
    await settle();
    clock.advance(29_995);
    clock.fire();
    await settle();

    assert.equal(ran, 3);
  });

  it('un job apagado por operación (enabled = false) se salta', async () => {
    const clock = manualClock();
    const { recorder, records } = recorderDouble({ disabled: ['event-reminders'] });
    let ran = 0;
    startScheduler({
      jobs: [specJob('event-reminders', 600, async () => void ran++)],
      logger: fakeLogger(),
      intervalMs: 30_000,
      recorder,
      timers: clock.timers,
      now: clock.now,
    });

    clock.fire();
    await settle();

    assert.equal(ran, 0);
    assert.equal(records.length, 0);
  });

  it('si no puede leer el interruptor sigue corriendo', async () => {
    const clock = manualClock();
    let ran = 0;
    const recorder: RunRecorder = {
      record: async () => undefined,
      disabledKeys: async () => {
        throw new Error('sin base');
      },
    };
    startScheduler({
      jobs: [specJob('a', 30, async () => void ran++)],
      logger: fakeLogger(),
      intervalMs: 30_000,
      recorder,
      timers: clock.timers,
      now: clock.now,
    });

    clock.fire();
    await settle();

    assert.equal(ran, 1);
  });

  it('un job lento no se arranca otra vez mientras sigue en vuelo', async () => {
    const clock = manualClock();
    let running = 0;
    let maxConcurrent = 0;
    let release: (() => void) | undefined;
    startScheduler({
      jobs: [
        specJob('lento', 30, async () => {
          running++;
          maxConcurrent = Math.max(maxConcurrent, running);
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          running--;
        }),
      ],
      logger: fakeLogger(),
      intervalMs: 30_000,
      timers: clock.timers,
      now: clock.now,
    });

    clock.fire();
    await settle();
    clock.advance(30_000);
    clock.fire();
    await settle();

    assert.equal(running, 1);
    release?.();
    await settle();
    assert.equal(maxConcurrent, 1);
  });

  it('un job que falla no frena a los siguientes del mismo tick', async () => {
    const clock = manualClock();
    const order: string[] = [];
    startScheduler({
      jobs: [
        specJob('a', 30, async () => {
          throw new Error('x');
        }),
        specJob('b', 30, async () => void order.push('b')),
      ],
      logger: fakeLogger(),
      intervalMs: 30_000,
      timers: clock.timers,
      now: clock.now,
    });

    clock.fire();
    await settle();
    await settle();

    assert.deepEqual(order, ['b']);
  });
});
