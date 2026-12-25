import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { loteDeSincronizacion } from './puerta-lote.ts';

const at = '2026-12-25T20:00:00.000Z';

test('cada escaneo sube con la función de la puerta que lo leyó', () => {
  const [qr, codigo] = loteDeSincronizacion([
    { raw: '{"v":2,"t":"t1","e":"ev1","s":"v2.ab"}', at, ticketId: 't1', eventId: 'ev2' },
    { raw: ' BT-0001 ', at, eventId: 'ev2' },
  ]);
  assert.deepEqual(
    [qr.ticketId, qr.ticketCode, qr.eventId, qr.signature],
    ['t1', undefined, 'ev2', 'v2.ab']
  );
  assert.deepEqual(
    [codigo.ticketId, codigo.ticketCode, codigo.eventId],
    [undefined, 'BT-0001', 'ev2']
  );
});
