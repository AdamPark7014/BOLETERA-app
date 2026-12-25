import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEVUELTA, fraseDevolucion } from './devolucion.ts';

test('una cancelada con el dinero devuelto lo dice con monto y fecha, sin nombrar al personal', () => {
  assert.equal(DEVUELTA, 'Cancelada · dinero devuelto');
  assert.equal(
    fraseDevolucion('$100.00', '25 de diciembre'),
    'Devueltos $100.00 el 25 de diciembre por el organizador.'
  );
});
