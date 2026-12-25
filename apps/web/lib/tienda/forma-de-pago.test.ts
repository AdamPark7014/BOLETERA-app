import assert from 'node:assert/strict';
import { test } from 'node:test';
import { methodPrice } from './forma-de-pago.ts';

const cotizacion = {
  // Tarjeta a meses: el ahorro no es la resta con este total, es el que manda el servidor.
  methodTotals: { CARD: '700.00', SPEI: '558.00', OXXO: '502.20' },
  methodSavings: { OXXO: '55.80' },
};

test('da el total de cada forma de pago y el ahorro que dice el servidor', () => {
  assert.deepEqual(methodPrice(cotizacion, 'OXXO'), { total: 502.2, saves: 55.8 });
  assert.deepEqual(methodPrice(cotizacion, 'SPEI'), { total: 558, saves: 0 });
  assert.deepEqual(methodPrice(cotizacion, 'CARD'), { total: 700, saves: 0 });
});

test('sin precios distintos, o con una forma que no viene, no enseña nada', () => {
  assert.equal(methodPrice({}, 'CARD'), null);
  assert.equal(methodPrice(null, 'CARD'), null);
  assert.equal(methodPrice(cotizacion, 'PAYPAL'), null);
});

test('una API anterior sin ahorros enseña el total sin presumir ahorro', () => {
  assert.deepEqual(methodPrice({ methodTotals: { OXXO: '502.20' } }, 'OXXO'), {
    total: 502.2,
    saves: 0,
  });
});
