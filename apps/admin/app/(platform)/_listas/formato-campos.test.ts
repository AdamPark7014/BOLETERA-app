// Pruebas de los formatos de los campos del kit (importe en pesos y fecha en español).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fechaTexto, importeLimpio, importeTexto } from './formato-campos.ts';

test('el importe se lee como dinero y se escribe como número', () => {
  assert.equal(importeTexto('3499'), '3,499.00');
  assert.equal(importeTexto('3499.5'), '3,499.50');
  assert.equal(importeTexto(''), '');
  assert.equal(importeTexto('abc'), 'abc');
  assert.equal(importeLimpio('$3,499.00'), '3499.00');
  assert.equal(importeLimpio('1.2.3'), '1.23');
  assert.equal(importeLimpio('12a'), '12');
});

test('la fecha sale con el formato del panel y no inventa nada si falta', () => {
  assert.equal(fechaTexto('2026-12-21T18:00', true), '21 dic 2026, 18:00 h');
  assert.equal(fechaTexto('2026-12-21', false), '21 dic 2026');
  assert.equal(fechaTexto('2026-12-21T18:00', false), '21 dic 2026');
  assert.equal(fechaTexto('', true), 'Elegir fecha');
  assert.equal(fechaTexto('2026-13-40', true), 'Elegir fecha');
});
