import assert from 'node:assert/strict';
import test from 'node:test';
import { mismaRegion } from './region.ts';

test('el estado que repite la ciudad no se escribe dos veces', () => {
  assert.equal(mismaRegion('Ciudad de México', 'CDMX'), true);
  assert.equal(mismaRegion('Puebla', 'puebla'), true);
  assert.equal(mismaRegion('Zapopan', 'Jalisco'), false);
});
