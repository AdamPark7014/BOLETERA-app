import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consultarApartado, leerEstadoApartado } from './apartado-servidor.ts';

const AHORA = Date.parse('2026-12-25T18:00:00.000Z');

test('el apartado vivo pone el reloj con lo que dice el servidor', () => {
  assert.deepEqual(leerEstadoApartado(200, { ttlSeconds: 90 }, AHORA), {
    tipo: 'vivo',
    expiresAt: '2026-12-25T18:01:30.000Z',
  });
});

test('vencido solo si el servidor lo dice; un API anterior (404) deja el reloj como iba', () => {
  assert.equal(leerEstadoApartado(409, { code: 'HOLD_EXPIRED' }, AHORA).tipo, 'vencido');
  for (const [status, body] of [
    [404, { message: 'Cannot GET /api/v1/inventory/holds/status' }],
    [409, { code: 'HOLD_CONVERTED' }],
    [409, { code: 'HOLD_NOT_YOURS' }],
    [500, null],
    [200, { otra: 'cosa' }],
  ] as const) {
    assert.equal(leerEstadoApartado(status, body, AHORA).tipo, 'sin-respuesta', `${status}`);
  }
});

test('sin señal no vence nada', async () => {
  const sinRed = (async () => {
    throw new TypeError('fetch failed');
  }) as unknown as typeof fetch;
  assert.deepEqual(await consultarApartado('http://api/x', {}, sinRed), { tipo: 'sin-respuesta' });
});
