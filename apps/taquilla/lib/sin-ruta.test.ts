import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esRutaQueFalta } from './sin-ruta.ts';

test('solo un 404 sin code es «API anterior»', () => {
  const nest = { statusCode: 404, message: 'Cannot POST /api/v1/taquilla/session/count' };
  assert.equal(esRutaQueFalta({ status: 404, body: nest }), true);
  assert.equal(esRutaQueFalta({ status: 404, body: undefined }), true);
  assert.equal(esRutaQueFalta({ status: 404, body: { code: 'TERMINAL_NOT_FOUND' } }), false);
  assert.equal(esRutaQueFalta({ status: 403, body: {} }), false);
  assert.equal(esRutaQueFalta(new TypeError('sin red')), false);
  assert.equal(esRutaQueFalta(null), false);
});
