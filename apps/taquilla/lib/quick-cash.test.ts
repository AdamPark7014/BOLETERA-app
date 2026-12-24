import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quickCashOptions } from './quick-cash.ts';

test('montos rápidos que un cliente da de verdad', () => {
  assert.deepEqual(quickCashOptions(4900), [4900, 5000]);
  assert.deepEqual(quickCashOptions(2450), [2450, 2460, 2500, 2600, 3000]);
  assert.deepEqual(quickCashOptions(380), [380, 400, 500, 1000]);
  assert.deepEqual(quickCashOptions(0), []);
  // Nunca un monto que no se arme con billetes ni uno por debajo del total.
  for (const t of [1, 99.5, 735, 1250, 3333, 12_480]) {
    for (const m of quickCashOptions(t).slice(1)) {
      assert.ok(m > t);
      assert.equal(m % 20 === 0 || m % 50 === 0, true);
    }
  }
});
