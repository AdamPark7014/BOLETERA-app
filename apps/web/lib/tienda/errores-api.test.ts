import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DIGEST_OCUPADO,
  ErrorApi,
  esFalloDeRed,
  esNoEncontrado,
  esSaturacion,
  esperaReintento,
} from './errores-api.ts';

test('solo un 404 es «no encontrado»', () => {
  assert.equal(esNoEncontrado(new ErrorApi(404, '')), true);
  for (const status of [0, 400, 401, 429, 500, 503]) {
    assert.equal(esNoEncontrado(new ErrorApi(status, '')), false, String(status));
  }
  assert.equal(esNoEncontrado(new Error('404')), false);
});

test('el límite de peticiones, los 5xx y la red caída se reintentan', () => {
  for (const status of [0, 429, 500, 502, 503]) {
    const e = new ErrorApi(status, 'x');
    assert.equal(esSaturacion(e), true, String(status));
    assert.equal(e.digest, DIGEST_OCUPADO);
  }
  assert.equal(esSaturacion(new ErrorApi(404, '')), false);
  assert.equal(esSaturacion(new ErrorApi(400, '')), false);
});

test('un error de Next (con digest) no se confunde con la red caída', () => {
  assert.equal(esFalloDeRed(new TypeError('fetch failed')), true);
  const deNext = Object.assign(new TypeError('dynamic'), { digest: 'DYNAMIC_SERVER_USAGE' });
  assert.equal(esFalloDeRed(deNext), false);
  assert.equal(esFalloDeRed(new Error('otra cosa')), false);
});

test('la espera crece y se acaba', () => {
  assert.equal(esperaReintento(0, 0), 3000);
  assert.equal(esperaReintento(3, 0), 24000);
  assert.equal(esperaReintento(4, 0), null);
  assert.ok(esperaReintento(0, 0.999)! < 3901);
});
