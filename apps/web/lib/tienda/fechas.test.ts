import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fechaConAnio, horaCorta } from './fechas.ts';

test('fecha larga con año en hora de México', () => {
  // 03:00 UTC del 3 de enero = 21:00 del 2 de enero en la Ciudad de México.
  assert.equal(fechaConAnio('2027-01-03T03:00:00Z'), 'Sábado 2 de enero de 2027');
  assert.equal(horaCorta('2027-01-03T03:00:00Z'), '21:00');
});

test('fecha inválida no truena', () => {
  assert.equal(fechaConAnio('nada'), '');
  assert.equal(horaCorta('nada'), '');
});
