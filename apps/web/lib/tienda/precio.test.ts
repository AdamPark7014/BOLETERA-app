import { test } from 'node:test';
import assert from 'node:assert/strict';
import { precioCorto } from './precio.ts';

test('precioCorto: sin «.00» si es redondo, con centavos si los hay', () => {
  assert.equal(precioCorto(650), '$650');
  assert.equal(precioCorto(2050), '$2,050');
  assert.equal(precioCorto(582.44), '$582.44');
  assert.equal(precioCorto(100.5), '$100.50');
});
