import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cortesDe, dentro, renglonesCaben } from './rotulo.ts';

const caja = [
  [0, 0],
  [100, 0],
  [100, 40],
  [0, 40],
] as const;

test('un punto está dentro o fuera de la figura', () => {
  assert.equal(dentro(50, 20, caja), true);
  assert.equal(dentro(120, 20, caja), false);
});

test('el nombre largo no cabe en un renglón, pero partido sí', () => {
  assert.equal(renglonesCaben([140], 50, 20, 13, caja), false);
  assert.equal(renglonesCaben([90, 60], 50, 20, 13, caja), true);
});

test('en una sección en diagonal cuentan las esquinas, no la caja que la envuelve', () => {
  const rombo = [
    [50, 0],
    [100, 50],
    [50, 100],
    [0, 50],
  ] as const;
  assert.equal(renglonesCaben([98], 50, 50, 13, rombo), false);
  assert.equal(renglonesCaben([60], 50, 50, 13, rombo), true);
});

test('los cortes van de menos a más renglones', () => {
  assert.deepEqual(cortesDe('VIP'), [['VIP']]);
  assert.deepEqual(cortesDe('Balcón Inferior Izquierdo'), [
    ['Balcón Inferior Izquierdo'],
    ['Balcón', 'Inferior Izquierdo'],
    ['Balcón Inferior', 'Izquierdo'],
    ['Balcón', 'Inferior', 'Izquierdo'],
  ]);
});
