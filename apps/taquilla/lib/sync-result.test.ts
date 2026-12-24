import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clasificarEnvio,
  clasificarErrorDeEnvio,
  readSyncResult,
  SYNC_FALLBACK_MESSAGE,
} from './sync-result.ts';

test('subió: una venta mandada y una sincronizada, sin fallos', () => {
  const r = readSyncResult({ synced: 1, failed: 0, errors: [], failures: [] }, 1);
  assert.equal(r.ok, true);
  assert.equal(r.synced, 1);
  assert.deepEqual(r.failures, []);
});

test('un fallo con código no cuenta como subida y conserva las cifras del 409', () => {
  const r = readSyncResult(
    {
      synced: 0,
      failed: 1,
      errors: ['La venta BT-9 quedó por devolver'],
      failures: [
        {
          clientSaleId: 'venta-1',
          code: 'SETTLEMENT_REFUND_REQUIRED',
          message: 'La venta BT-9 quedó por devolver',
          publicId: 'BT-9',
          refundAmount: 450,
          currency: 'MXN',
          paymentMethod: 'CASH',
        },
      ],
    },
    1
  );
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.equal(r.failures[0]?.code, 'SETTLEMENT_REFUND_REQUIRED');
  assert.equal(r.failures[0]?.body.refundAmount, 450);
  assert.equal(r.failures[0]?.clientSaleId, 'venta-1');
});

test('API anterior: solo `errors` de texto también deja la venta en la cola', () => {
  const r = readSyncResult({ synced: 0, failed: 1, errors: ['Seat not available'] }, 1);
  assert.equal(r.ok, false);
  assert.equal(r.failures[0]?.message, 'Seat not available');
  assert.equal(r.failures[0]?.code, undefined);
});

test('`failed` sin detalle igual es un fallo', () => {
  const r = readSyncResult({ synced: 0, failed: 2 }, 2);
  assert.equal(r.ok, false);
  assert.equal(r.failures[0]?.message, SYNC_FALLBACK_MESSAGE);
});

test('si no subió nada y no hay fallo explícito (caja sin terminal), tampoco se descarta', () => {
  const r = readSyncResult({ synced: 0 }, 1);
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
});

test('una respuesta que no es un objeto no cuenta como subida', () => {
  assert.equal(readSyncResult(undefined, 1).ok, false);
  assert.equal(readSyncResult('ok', 1).ok, false);
  assert.equal(readSyncResult(null, 1).ok, false);
});

test('synced como texto numérico se lee igual', () => {
  assert.equal(readSyncResult({ synced: '1' }, 1).ok, true);
});

test('menos subidas que enviadas no es éxito aunque no haya fallos', () => {
  assert.equal(readSyncResult({ synced: 1, failed: 0 }, 2).ok, false);
});

test('clasifica el envío: subida, en proceso, rechazada o sin respuesta', () => {
  assert.deepEqual(clasificarEnvio(readSyncResult({ synced: 1 }, 1)), { kind: 'SUBIDA' });

  const proceso = clasificarEnvio(
    readSyncResult(
      {
        synced: 0,
        failed: 1,
        failures: [
          { clientSaleId: 'v1', code: 'ORDER_PENDING', message: 'En proceso', publicId: 'BT-1' },
        ],
      },
      1
    ),
    'v1'
  );
  assert.equal(proceso.kind, 'EN_PROCESO');
  if (proceso.kind === 'EN_PROCESO') assert.equal(proceso.body.publicId, 'BT-1');

  const rechazo = clasificarEnvio(
    readSyncResult(
      {
        synced: 0,
        failed: 1,
        failures: [
          {
            clientSaleId: 'v1',
            code: 'ORDER_TOTAL_CHANGED',
            message: 'El total cambió',
            expectedTotal: 500,
            total: 575,
            currency: 'MXN',
          },
        ],
      },
      1
    ),
    'v1'
  );
  assert.equal(rechazo.kind, 'RECHAZADA');
  if (rechazo.kind === 'RECHAZADA') {
    assert.equal(rechazo.body.code, 'ORDER_TOTAL_CHANGED');
    assert.equal(rechazo.body.total, 575);
  }

  // Un API anterior con solo texto también es un rechazo del servidor.
  assert.equal(
    clasificarEnvio(readSyncResult({ synced: 0, failed: 1, errors: ['Seat not available'] }, 1))
      .kind,
    'RECHAZADA'
  );
  // Sin terminal en la caja no se supo nada del servidor: se reintenta, no se marca por revisar.
  assert.equal(clasificarEnvio(readSyncResult({ synced: 0 }, 1)).kind, 'SIN_RESPUESTA');
  // Una respuesta ilegible (portal de red, proxy) tampoco es un rechazo.
  assert.equal(clasificarEnvio(readSyncResult('<html>', 1)).kind, 'SIN_RESPUESTA');
});

test('con varias fallas toma la de esa venta', () => {
  const r = clasificarEnvio(
    readSyncResult(
      {
        synced: 0,
        failed: 2,
        failures: [
          { clientSaleId: 'otra', code: 'ORDER_FAILED', message: 'Fallida' },
          { clientSaleId: 'mia', code: 'ORDER_PENDING', message: 'En proceso' },
        ],
      },
      1
    ),
    'mia'
  );
  assert.equal(r.kind, 'EN_PROCESO');
});

test('un error HTTP de la llamada: 4xx firme es rechazo, lo demás no se sabe', () => {
  const rechazo = clasificarErrorDeEnvio(403, 'Terminal no autorizada', { code: 'FORBIDDEN' });
  assert.equal(rechazo.kind, 'RECHAZADA');
  if (rechazo.kind === 'RECHAZADA') {
    assert.equal(rechazo.message, 'Terminal no autorizada');
    assert.equal(rechazo.body.message, 'Terminal no autorizada');
  }
  for (const status of [401, 408, 429, 500, 502, 503, undefined]) {
    assert.equal(clasificarErrorDeEnvio(status, 'x').kind, 'SIN_RESPUESTA', String(status));
  }
  assert.equal(clasificarErrorDeEnvio(undefined, '').kind, 'SIN_RESPUESTA');
});

test('una falla 5xx de la cola es pasajera: se reintenta sola, no va a revisión', () => {
  const r = (status?: number, code?: string) =>
    clasificarEnvio(
      readSyncResult(
        {
          synced: 0,
          failed: 1,
          failures: [
            {
              clientSaleId: 'k',
              message: 'x',
              ...(status ? { status } : {}),
              ...(code ? { code } : {}),
            },
          ],
        },
        1
      ),
      'k'
    ).kind;
  assert.equal(r(500), 'SIN_RESPUESTA');
  assert.equal(r(503), 'SIN_RESPUESTA');
  assert.equal(r(409), 'RECHAZADA');
  assert.equal(r(400), 'RECHAZADA');
  // API anterior, sin estado: como antes, rechazo.
  assert.equal(r(undefined), 'RECHAZADA');
  // Un 409 con código del cobro sigue su camino.
  assert.equal(r(409, 'ORDER_PENDING'), 'EN_PROCESO');
});
