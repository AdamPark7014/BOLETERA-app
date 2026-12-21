import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSyncResult, SYNC_FALLBACK_MESSAGE } from './sync-result.ts';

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
