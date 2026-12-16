import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createPrismaRecorder, sanitizeText } from './automation-recorder.ts';
import type { AutomationRegistryDb } from './automation-recorder.ts';
import type { RunRecord } from './ports.ts';

type UpsertCall = Parameters<AutomationRegistryDb['automationJob']['upsert']>[0];
type CreateCall = Parameters<AutomationRegistryDb['automationRun']['create']>[0];

function fakeDb(disabled: string[] = []) {
  const upserts: UpsertCall[] = [];
  const runs: CreateCall[] = [];
  const db: AutomationRegistryDb = {
    automationJob: {
      upsert: async (args) => {
        upserts.push(args);
        return { id: `job-${args.where.name}` };
      },
      findMany: async () => disabled.map((name) => ({ name })),
    },
    automationRun: {
      create: async (args) => {
        runs.push(args);
        return {};
      },
      deleteMany: async () => ({ count: 0 }),
    },
  };
  return { db, upserts, runs };
}

const T0 = new Date('2026-12-16T12:00:00.000Z');

function run(partial: Partial<RunRecord> = {}): RunRecord {
  return {
    key: 'expire-pending-orders',
    description: 'Cancela órdenes sin pago.',
    intervalSeconds: 300,
    startedAt: T0,
    finishedAt: new Date(T0.getTime() + 1_000),
    status: 'OK',
    processed: 0,
    message: null,
    detail: null,
    forceRecord: false,
    ...partial,
  };
}

describe('sanitizeText', () => {
  it('quita correos y secuencias largas de dígitos', () => {
    const text = sanitizeText('Falló para ana@ejemplo.com tel 5512345678 tarjeta 4111111111111111');
    assert.equal(text, 'Falló para [correo] tel [n] tarjeta [n]');
  });

  it('deja los números cortos (conteos, puertos, códigos HTTP)', () => {
    assert.equal(
      sanitizeText('La API respondió 502 tras 3 intentos'),
      'La API respondió 502 tras 3 intentos'
    );
  });

  it('colapsa saltos de línea y recorta a 200 caracteres', () => {
    const text = sanitizeText(`línea uno\n\n${'x'.repeat(400)}`);
    assert.ok(text.length <= 200);
    assert.ok(!text.includes('\n'));
    assert.ok(text.endsWith('…'));
  });
});

describe('createPrismaRecorder', () => {
  it('una corrida vacía solo actualiza el latido y NO crea fila de historial', async () => {
    const { db, upserts, runs } = fakeDb();

    await createPrismaRecorder(db).record(run());

    assert.equal(upserts.length, 1);
    assert.equal(runs.length, 0, 'cada 30 s inflaría la tabla');
    assert.deepEqual(upserts[0].update.runs, { increment: 1 });
    assert.equal(
      (upserts[0].update.lastRunAt as Date).toISOString(),
      new Date(T0.getTime() + 1_000).toISOString()
    );
  });

  it('una corrida que procesó algo crea fila con estado y conteo', async () => {
    const { db, runs } = fakeDb();

    await createPrismaRecorder(db).record(run({ processed: 4, message: '4 órdenes canceladas' }));

    assert.equal(runs.length, 1);
    assert.equal(runs[0].data.jobId, 'job-expire-pending-orders');
    assert.equal(runs[0].data.status, 'OK');
    assert.equal(runs[0].data.processed, 4);
    assert.equal(runs[0].data.message, '4 órdenes canceladas');
  });

  it('un fallo suma a failures, guarda el error corto y crea fila', async () => {
    const { db, upserts, runs } = fakeDb();

    await createPrismaRecorder(db).record(
      run({ status: 'ERROR', message: 'ECONNREFUSED para ana@ejemplo.com' })
    );

    assert.deepEqual(upserts[0].update.failures, { increment: 1 });
    assert.equal(upserts[0].update.lastError, 'ECONNREFUSED para [correo]');
    assert.equal(upserts[0].update.lastOkAt, undefined, 'un fallo no cuenta como corrida sana');
    assert.equal(runs[0].data.status, 'ERROR');
    assert.equal(
      runs[0].data.message,
      'ECONNREFUSED para [correo]',
      'el historial tampoco guarda correos'
    );
  });

  it('el mismo error repetido no crea otra fila dentro de la ventana, pero sí cuenta la falla', async () => {
    const { db, upserts, runs } = fakeDb();
    const recorder = createPrismaRecorder(db, { errorRepeatMs: 10 * 60_000 });

    await recorder.record(run({ status: 'ERROR', message: 'La API interna no respondió.' }));
    await recorder.record(
      run({
        status: 'ERROR',
        message: 'La API interna no respondió.',
        finishedAt: new Date(T0.getTime() + 30_000),
      })
    );

    assert.equal(upserts.length, 2, 'el latido y el contador siempre se actualizan');
    assert.equal(runs.length, 1);
  });

  it('el error repetido vuelve a quedar escrito pasada la ventana', async () => {
    const { db, runs } = fakeDb();
    const recorder = createPrismaRecorder(db, { errorRepeatMs: 10 * 60_000 });

    await recorder.record(run({ status: 'ERROR', message: 'x' }));
    await recorder.record(
      run({ status: 'ERROR', message: 'x', finishedAt: new Date(T0.getTime() + 11 * 60_000) })
    );

    assert.equal(runs.length, 2);
  });

  it('un error distinto sí crea fila de inmediato', async () => {
    const { db, runs } = fakeDb();
    const recorder = createPrismaRecorder(db);

    await recorder.record(run({ status: 'ERROR', message: 'uno' }));
    await recorder.record(run({ status: 'ERROR', message: 'dos' }));

    assert.equal(runs.length, 2);
  });

  it('un chequeo con forceRecord guarda su fila aunque no haya incidentes', async () => {
    const { db, runs } = fakeDb();

    await createPrismaRecorder(db).record(
      run({
        key: 'reconciliation-checks',
        forceRecord: true,
        message: 'Los 11 chequeos están en orden',
        detail: { ok: 11, warn: 0, error: 0 },
      })
    );

    assert.equal(runs.length, 1);
    assert.deepEqual(runs[0].data.detail, { ok: 11, warn: 0, error: 0 });
  });

  it('un aviso (WARN) cuenta como corrida sana pero queda en el historial', async () => {
    const { db, upserts, runs } = fakeDb();

    await createPrismaRecorder(db).record(run({ status: 'WARN', message: '1 chequeo con aviso' }));

    assert.ok(upserts[0].update.lastOkAt, 'el proceso corrió bien');
    assert.equal(upserts[0].update.failures, undefined);
    assert.equal(runs[0].data.status, 'WARN');
  });

  it('crea el proceso en su primera corrida con descripción e intervalo', async () => {
    const { db, upserts } = fakeDb();

    await createPrismaRecorder(db).record(run({ processed: 2 }));

    assert.equal(upserts[0].create.name, 'expire-pending-orders');
    assert.equal(upserts[0].create.intervalSeconds, 300);
    assert.equal(upserts[0].create.runs, 1);
    assert.equal(upserts[0].create.failures, 0);
    assert.equal(upserts[0].create.lastProcessed, 2);
  });

  it('disabledKeys devuelve los procesos apagados por operación', async () => {
    const { db } = fakeDb(['event-reminders']);

    const disabled = await createPrismaRecorder(db).disabledKeys?.();

    assert.deepEqual([...(disabled ?? [])], ['event-reminders']);
  });
});
