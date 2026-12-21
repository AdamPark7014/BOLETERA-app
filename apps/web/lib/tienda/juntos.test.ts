import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AVISO_SIN_JUNTOS, pedirAvisoSinJuntos } from './juntos.ts';

test('together false con varios boletos en «mejor lugar» pide el aviso', () => {
  assert.equal(pedirAvisoSinJuntos(false, 2, 'best'), true);
  assert.equal(pedirAvisoSinJuntos(false, 8, 'best'), true);
});

test('together true o ausente no avisa: no se inventa el aviso', () => {
  assert.equal(pedirAvisoSinJuntos(true, 4, 'best'), false);
  assert.equal(pedirAvisoSinJuntos(undefined, 4, 'best'), false);
});

test('un solo boleto no avisa', () => {
  assert.equal(pedirAvisoSinJuntos(false, 1, 'best'), false);
});

test('en el mapa y en zona general nunca avisa', () => {
  assert.equal(pedirAvisoSinJuntos(false, 3, 'map'), false);
  assert.equal(pedirAvisoSinJuntos(false, 3, 'ga'), false);
});

test('el texto es el pedido por Adam', () => {
  assert.equal(AVISO_SIN_JUNTOS, 'No hay lugares juntos. Estos son los más cercanos.');
});
