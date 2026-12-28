import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupByFamily, juntarLados } from '../zone-family.ts';

const zonas = (lista: [string, number][]) =>
  juntarLados(
    groupByFamily(lista, ([n]) => n),
    ([, p]) => p
  ).map((g) => [g.family, g.items.length]);

test('los lados de una zona con el mismo precio son una sola fila', () => {
  assert.deepEqual(
    zonas([
      ['Balcón Superior Central', 770],
      ['Balcón Superior Derecho', 770],
      ['Balcón Superior Izquierdo', 770],
      ['Balcón Central', 1060],
      ['Luneta Derecha', 1506],
      ['Luneta Izquierda', 1506],
      ['VIP', 2734],
    ]),
    [
      ['Balcón Superior', 3],
      ['Balcón Central', 1],
      ['Luneta', 2],
      ['VIP', 1],
    ]
  );
});

test('si un lado cuesta distinto, ninguno se junta', () => {
  assert.deepEqual(
    zonas([
      ['Luneta Central', 1800],
      ['Luneta Derecha', 1500],
      ['Luneta Izquierda', 1500],
    ]),
    [
      ['Luneta Central', 1],
      ['Luneta Derecha', 1],
      ['Luneta Izquierda', 1],
    ]
  );
});
