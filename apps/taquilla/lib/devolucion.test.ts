import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEVUELTA, fraseDevolucion } from './devolucion.ts';

test('una orden cancelada con el dinero devuelto dice cuánto, cuándo y quién', () => {
  assert.equal(DEVUELTA, 'Cancelada · dinero devuelto');
  assert.equal(
    fraseDevolucion('$100.00', '25 dic, 12:30', 'finanzas@correo.test'),
    'Devueltos $100.00 el 25 dic, 12:30 por finanzas@correo.test.'
  );
  assert.equal(
    fraseDevolucion('$100.00', '25 dic, 12:30', null),
    'Devueltos $100.00 el 25 dic, 12:30.'
  );
});
