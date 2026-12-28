import { test } from 'node:test';
import assert from 'node:assert/strict';
import { precioCorto } from './precio.ts';

test('precioCorto: siempre con centavos, como el plano y el pago', () => {
  assert.equal(precioCorto(650), '$650.00');
  assert.equal(precioCorto(2050), '$2,050.00');
  assert.equal(precioCorto(582.44), '$582.44');
  assert.equal(precioCorto(100.5), '$100.50');
});
