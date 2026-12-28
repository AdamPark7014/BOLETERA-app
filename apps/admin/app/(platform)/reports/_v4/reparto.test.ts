import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formaDePago, leerReparto } from './reparto.ts';

test('lee el reparto por evento, recinto y forma de pago', () => {
  const r = leerReparto({
    events: [{ id: 'e1', name: 'Gala', venueName: 'Foro', orders: 2, totalCents: 12050 }],
    venues: [{ id: null, name: 'Sin recinto', orders: 2, totalCents: 12050 }],
    methods: [{ method: 'CASH', orders: 2, totalCents: 12050 }],
  });
  assert.deepEqual(r?.evento[0], {
    clave: 'e1',
    nombre: 'Gala',
    detalle: 'Foro',
    href: '/events/e1',
    orders: 2,
    total: 12050,
  });
  assert.equal(r?.recinto[0].clave, 'recinto-0');
  assert.equal(r?.pago[0].nombre, 'Efectivo');
});

test('una API sin esta ruta no rompe la pantalla', () => {
  assert.equal(leerReparto(null), null);
  assert.equal(leerReparto({ events: [] }), null);
});

test('una forma de pago desconocida no enseña su clave interna', () => {
  assert.equal(formaDePago('NUEVA_COSA'), 'Otra forma de pago');
});
