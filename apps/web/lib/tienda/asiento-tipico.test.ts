import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asientoTipico } from './asiento-tipico.ts';

test('asientoTipico: fila de en medio y butaca centrada', () => {
  const asientos = [];
  for (const [fila, y] of [
    ['A', 100],
    ['B', 200],
    ['C', 300],
  ] as const) {
    for (const x of [-200, -100, 0, 100, 200]) asientos.push({ id: `${fila}${x}`, x, y });
  }
  assert.equal(asientoTipico(asientos, { x: -50, y: 0, width: 100 }), 'B0');
  assert.equal(asientoTipico([], null), null);
});
