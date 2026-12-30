import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formasDe } from './mosaico.ts';

const CASILLAS = { '': 1, h: 2, f: 2, g: 4 } as const;

test('de 6 eventos en adelante, el mosaico de seis columnas cierra completo', () => {
  for (let n = 6; n <= 120; n++) {
    const formas = formasDe(n);
    const casillas = formas.reduce((s, f) => s + CASILLAS[f], 0);
    assert.equal(formas.length, n);
    assert.equal(casillas % 6, 0, `${n} eventos dejan un hueco al final`);
  }
});

test('con pocos eventos, todos iguales', () => {
  for (let n = 0; n < 6; n++) assert.ok(formasDe(n).every((f) => f === ''));
});
