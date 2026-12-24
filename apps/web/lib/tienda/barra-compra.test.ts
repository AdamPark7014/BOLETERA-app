import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARGEN_BOTON, barraDeCompraVisible, botonQuedoArriba } from './barra-compra.ts';

test('el botón que se ve, o que todavía está más abajo, no saca la barra', () => {
  assert.equal(botonQuedoArriba({ isIntersecting: true, intersectionRatio: 1 }), false);
  assert.equal(botonQuedoArriba({ isIntersecting: true, intersectionRatio: 0.6 }), false);
  // El margen hacia abajo hace que «aún no llego» cuente como presente.
  assert.match(MARGEN_BOTON, /^-72px 0px \d{5,}px 0px$/);
});

test('el botón que ya quedó arriba sí', () => {
  assert.equal(botonQuedoArriba({ isIntersecting: false, intersectionRatio: 0 }), true);
  assert.equal(botonQuedoArriba({ isIntersecting: true, intersectionRatio: 0.2 }), true);
});

test('otro botón a la vista o el pie de página la esconden', () => {
  const base = { botonAtras: true, otroBotonALaVista: false, pieALaVista: false };
  assert.equal(barraDeCompraVisible(base), true);
  assert.equal(barraDeCompraVisible({ ...base, botonAtras: false }), false);
  assert.equal(barraDeCompraVisible({ ...base, otroBotonALaVista: true }), false);
  assert.equal(barraDeCompraVisible({ ...base, pieALaVista: true }), false);
});
