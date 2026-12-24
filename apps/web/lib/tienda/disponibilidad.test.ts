import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detallePendiente, estadoZona, ocupacionZona } from './disponibilidad.ts';

test('el detalle falta mientras se pide, si no llegan los agregados o si llegó a medias', () => {
  assert.equal(detallePendiente({ cargando: true, recibidos: 0, total: null }), true);
  assert.equal(detallePendiente({ cargando: false, recibidos: 0, total: null }), true);
  assert.equal(detallePendiente({ cargando: false, recibidos: 5000, total: 5634 }), true);
  assert.equal(detallePendiente({ cargando: false, recibidos: 5634, total: 5634 }), false);
  // Un evento sin boletos no se queda «cargando».
  assert.equal(detallePendiente({ cargando: false, recibidos: 0, total: 0 }), false);
});

test('sin dato no es agotada: solo lo es cuando los datos lo dicen', () => {
  assert.equal(estadoZona({ libres: 0, sinConfirmar: 100, pendiente: true }), 'pendiente');
  assert.equal(estadoZona({ libres: 3, sinConfirmar: 97, pendiente: true }), 'libre');
  assert.equal(estadoZona({ libres: 0, sinConfirmar: 0, pendiente: true }), 'agotada');
  assert.equal(estadoZona({ libres: 0, sinConfirmar: 100, pendiente: false }), 'agotada');
});

test('la ocupación no cuenta como llenas las butacas que faltan por confirmar', () => {
  assert.equal(ocupacionZona({ libres: 50, total: 100, sinConfirmar: 50, pendiente: true }), 0);
  assert.equal(ocupacionZona({ libres: 50, total: 100, sinConfirmar: 50, pendiente: false }), 0.5);
  assert.equal(ocupacionZona({ libres: 0, total: 100, sinConfirmar: 100, pendiente: true }), 0);
  assert.equal(ocupacionZona({ libres: 0, total: 10, sinConfirmar: 0, pendiente: false }), 1);
});
