import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cantidadAlElegirZona,
  cantidadInicial,
  topeDeBoletos,
  haySeleccion,
  textoContinuar,
} from './seleccion.ts';

test('sin zona pedida no hay nada elegido', () => {
  assert.equal(cantidadInicial(null), 0);
  assert.equal(cantidadInicial(''), 0);
  assert.equal(cantidadInicial(undefined), 0);
  assert.equal(haySeleccion({ modo: 'best', asientos: 0, hayZona: false, cantidad: 0 }), false);
});

test('con la zona en el enlace o tocada en la ficha llegan dos boletos', () => {
  assert.equal(cantidadInicial('vip'), 2);
  assert.equal(haySeleccion({ modo: 'best', asientos: 0, hayZona: true, cantidad: 2 }), true);
});

test('elegir zona propone dos sin pisar la cantidad puesta', () => {
  assert.equal(cantidadAlElegirZona(0), 2);
  assert.equal(cantidadAlElegirZona(5), 5);
});

test('en el plano mandan los asientos', () => {
  assert.equal(haySeleccion({ modo: 'map', asientos: 0, hayZona: true, cantidad: 2 }), false);
  assert.equal(haySeleccion({ modo: 'map', asientos: 1, hayZona: false, cantidad: 0 }), true);
});

test('el botón dice lo que falta', () => {
  const base = {
    apartando: false,
    avisoSinJuntos: false,
    modo: 'best' as const,
    asientos: 0,
    hayZona: true,
    cantidad: 2,
    calculando: false,
  };
  assert.equal(textoContinuar(base), 'Continuar al pago');
  assert.equal(textoContinuar({ ...base, hayZona: false, calculando: true }), 'Elige una zona');
  assert.equal(textoContinuar({ ...base, cantidad: 0 }), 'Elige cuántos boletos');
  assert.equal(textoContinuar({ ...base, modo: 'map' }), 'Elige tus asientos');
  assert.equal(textoContinuar({ ...base, modo: 'map', asientos: 2 }), 'Continuar al pago');
  assert.equal(textoContinuar({ ...base, calculando: true }), 'Calculando…');
  assert.equal(textoContinuar({ ...base, apartando: true }), 'Apartando…');
  assert.equal(textoContinuar({ ...base, avisoSinJuntos: true }), 'Revisa el aviso');
});

test('el tope de boletos es el de la compra o lo que quede en la zona', () => {
  assert.equal(topeDeBoletos(null), 8);
  assert.equal(topeDeBoletos(373), 8);
  assert.equal(topeDeBoletos(2), 2);
  assert.equal(topeDeBoletos(1), 1);
});
