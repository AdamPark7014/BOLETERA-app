import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  automationHealth,
  checkTitle,
  intervalLabel,
  jobTitle,
  relativeTime,
  sortJobs,
} from '../format.ts';

const proceso = (extra: Record<string, unknown> = {}) => ({
  name: 'expire-pending-orders',
  description: '',
  intervalSeconds: 60,
  enabled: true,
  status: 'ok',
  lastRunAt: '2026-12-21T12:00:00.000Z',
  lastOkAt: null,
  lastErrorAt: null,
  lastError: null,
  lastProcessed: 3,
  runs: 10,
  failures: 0,
  failures24h: 0,
  recentRuns: [],
  ...extra,
});

const resumen = (extra: Record<string, unknown> = {}) => ({
  generatedAt: '2026-12-21T12:00:10.000Z',
  scope: 'organization',
  detailVisible: false,
  summary: { total: 2, upToDate: 2, late: 0, failing: 0, never: 0, paused: 0, attention: 0 },
  jobs: [proceso(), proceso({ name: 'release-expired-holds' })],
  notifications: {
    scope: 'organization',
    queue: null,
    outbox: { pending: 0, failed: 0, sent24h: 0 },
  },
  reconciliation: null,
  ...extra,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const salud = (d: any) => automationHealth(d);

test('sin problemas la salud es verde y dice cuántos corren bien', () => {
  const h = salud(resumen());
  assert.equal(h.tone, 'ok');
  assert.equal(h.title, 'Todo al día');
  assert.match(h.detail, /2 de 2 procesos/);
});

test('un proceso atrasado y avisos sin entregar suman cosas por atender y pintan rojo', () => {
  const h = salud(
    resumen({
      jobs: [proceso({ status: 'late' }), proceso({ name: 'release-expired-holds' })],
      notifications: {
        scope: 'organization',
        queue: null,
        outbox: { pending: 0, failed: 3, sent24h: 1 },
      },
    })
  );
  assert.equal(h.tone, 'danger');
  assert.equal(h.title, '2 cosas necesitan tu atención');
  assert.match(h.detail, /• 1 proceso atrasado/);
  assert.match(h.detail, /• 3 avisos sin entregar/);
});

test('lo que falló hoy y ya corre bien no cuenta como urgente', () => {
  const h = salud(resumen({ jobs: [proceso({ failures24h: 1 }), proceso({ name: 'x' })] }));
  assert.equal(h.tone, 'ok');
  assert.match(h.detail, /ya se recuperó solo/);
});

test('los que fallan van primero y la frecuencia y el tiempo se dicen en español', () => {
  const orden = sortJobs([
    proceso({ name: 'a', status: 'ok' }),
    proceso({ name: 'b', status: 'error' }),
    proceso({ name: 'c', status: 'late' }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ] as any).map((j) => j.name);
  assert.deepEqual(orden, ['b', 'c', 'a']);
  assert.equal(intervalLabel(30), 'cada 30 s');
  assert.equal(intervalLabel(300), 'cada 5 min');
  assert.equal(intervalLabel(21600), 'cada 6 h');
  const ahora = Date.parse('2026-12-21T12:10:00.000Z');
  assert.equal(relativeTime('2026-12-21T12:07:00.000Z', ahora), 'hace 3 min');
  assert.equal(relativeTime(null, ahora), 'Nunca');
});

test('un proceso o chequeo que no se conoce usa un texto general, nunca su clave técnica', () => {
  assert.equal(jobTitle('release-expired-holds'), 'Liberar apartados vencidos');
  assert.equal(jobTitle('sync-ct-catalog'), 'Proceso automático');
  assert.equal(checkTitle('orphan_tickets'), 'Boletos huérfanos');
  assert.equal(checkTitle('duplicate_settlements'), 'Revisión de conciliación');
  assert.equal(checkTitle('duplicate_settlements', 'Cobros dobles'), 'Cobros dobles');
});
