import assert from 'node:assert/strict';
import { test } from 'node:test';
import { motivoDelPrecio } from './motivo-precio.ts';

const f = (code: string, contribution: number) => ({ code, contribution });

test('el motivo es el factor que más empuja en la dirección del cambio', () => {
  assert.equal(
    motivoDelPrecio('increase', [f('sales_pace', 1.05), f('inventory', 1.1), f('time', 1)]),
    'Quedan pocos lugares'
  );
  assert.equal(
    motivoDelPrecio('decrease', [f('sales_pace', 0.9), f('time', 0.95), f('inventory', 1.05)]),
    'Se vende más lento de lo esperado'
  );
});

test('sin cambio o sin factor que lo explique, no se inventa', () => {
  assert.equal(motivoDelPrecio('hold', [f('sales_pace', 1.1)]), null);
  assert.equal(motivoDelPrecio('decrease', [f('price_band', 0.8), f('inventory', 1.1)]), null);
  assert.equal(motivoDelPrecio('increase', []), null);
});
