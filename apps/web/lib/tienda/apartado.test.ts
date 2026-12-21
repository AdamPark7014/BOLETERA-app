import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cuerpoApartadoPorCantidad } from './apartado.ts';

const base = { eventId: 'e1', offerId: 'o1', quantity: 3 };

test('mejor lugar pide juntos y no manda `accessible` si no se pidió', () => {
  assert.deepEqual(cuerpoApartadoPorCantidad({ ...base, modo: 'best', accesible: false }), {
    ...base,
    contiguous: true,
  });
});

test('mejor lugar accesible manda `accessible: true`', () => {
  assert.deepEqual(cuerpoApartadoPorCantidad({ ...base, modo: 'best', accesible: true }), {
    ...base,
    contiguous: true,
    accessible: true,
  });
});

test('zona general solo manda la cantidad, aunque haya quedado marcado lo accesible', () => {
  assert.deepEqual(cuerpoApartadoPorCantidad({ ...base, modo: 'ga', accesible: true }), base);
});
