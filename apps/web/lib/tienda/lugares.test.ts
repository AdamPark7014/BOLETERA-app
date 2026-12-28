import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decirLugares, zonasDelPrecio } from './lugares.ts';

const en = (row: string, n: number, sectionName = 'Nivel 300 · 303') => ({
  label: `${row}-${n}`,
  row,
  sectionName,
});

test('los lugares se dicen con zona, fila y número', () => {
  assert.deepEqual(decirLugares([en('A', 16), en('A', 15)]), [
    'Nivel 300 · 303 · Fila\u00a0A · 15 y 16',
  ]);
  assert.deepEqual(decirLugares([en('A', 1), en('A', 2), en('A', 3)]), [
    'Nivel 300 · 303 · Fila\u00a0A · 1 al 3',
  ]);
  assert.deepEqual(decirLugares([en('A', 1), en('A', 3), en('A', 5)]), [
    'Nivel 300 · 303 · Fila\u00a0A · 1, 3 y 5',
  ]);
});

test('en filas distintas van en renglones distintos', () => {
  assert.deepEqual(decirLugares([en('A', 1), en('B', 1)]), [
    'Nivel 300 · 303 · Fila\u00a0A · 1',
    'Nivel 300 · 303 · Fila\u00a0B · 1',
  ]);
});

test('sin fila ni número sale la etiqueta, y el aviso de vista va aparte', () => {
  assert.deepEqual(decirLugares([{ label: 'Mesa 4', sectionName: 'VIP · Visibilidad limitada' }]), [
    'VIP · Mesa 4',
  ]);
});

test('cada precio dice qué zonas lo cuestan', () => {
  assert.equal(
    zonasDelPrecio(['Platea 101', 'Platea 102', 'Nivel 300 · 310']),
    'Platea y Nivel 300'
  );
  assert.equal(
    zonasDelPrecio(['Nivel 300 · 301 · Visibilidad limitada']),
    'Nivel 300 · visibilidad limitada'
  );
});
