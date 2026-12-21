import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conteoDeSeccion, resumenDeSeccion } from './plano-seccion.ts';

const butaca = (row: string | undefined, accesible = false) => ({
  row,
  metadata: accesible ? { accessible: true } : undefined,
});

test('cuenta butacas, filas distintas y rango de filas', () => {
  const r = resumenDeSeccion({
    seats: [butaca('A'), butaca('A'), butaca('B'), butaca('P'), butaca('C')],
  });
  assert.equal(r.butacas, 5);
  assert.equal(r.filas, 4);
  assert.equal(r.rangoFilas, 'A–P');
});

test('las filas se ordenan como A, B … Z, AA y los números como números', () => {
  assert.equal(
    resumenDeSeccion({ seats: [butaca('AA'), butaca('Z'), butaca('B')] }).rangoFilas,
    'B–AA'
  );
  assert.equal(
    resumenDeSeccion({ seats: [butaca('10'), butaca('2'), butaca('1')] }).rangoFilas,
    '1–10'
  );
});

test('una sola fila no repite el rango y sin filas no hay rango', () => {
  assert.equal(resumenDeSeccion({ seats: [butaca('C'), butaca('C')] }).rangoFilas, 'C');
  assert.equal(resumenDeSeccion({ seats: [butaca(undefined), butaca('  ')] }).rangoFilas, null);
});

test('las accesibles se cuentan por la marca de la butaca', () => {
  const r = resumenDeSeccion({ seats: [butaca('A', true), butaca('A'), butaca('B', true)] });
  assert.equal(r.accesibles, 2);
});

test('una zona de entrada general se anuncia como «General» y una vacía como 0', () => {
  assert.equal(conteoDeSeccion({ seats: [], shape: { points: [] } }), 'General');
  assert.equal(conteoDeSeccion({ seats: [] }), '0');
  assert.equal(
    conteoDeSeccion({ seats: Array.from({ length: 1234 }, () => butaca('A')) }),
    '1,234'
  );
});

test('las secciones nuevas toman colores distintos que se reparten en ciclo', async () => {
  const { colorParaSeccion, COLORES_DE_ZONA } = await import('./plano-seccion.ts');
  const vistos = new Set(COLORES_DE_ZONA.map((_, i) => colorParaSeccion(i)));
  assert.equal(vistos.size, COLORES_DE_ZONA.length);
  assert.equal(colorParaSeccion(COLORES_DE_ZONA.length), colorParaSeccion(0));
  assert.equal(colorParaSeccion(-1), colorParaSeccion(COLORES_DE_ZONA.length - 1));
  assert.ok(COLORES_DE_ZONA.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
});

test('el selector de color nunca recibe una variable CSS', async () => {
  const { colorParaSelector } = await import('./plano-seccion.ts');
  assert.equal(colorParaSelector('#AABBCC'), '#AABBCC');
  assert.equal(colorParaSelector('var(--bl-accent)'), '#c9a96e');
  assert.equal(colorParaSelector(undefined, '#112233'), '#112233');
  assert.equal(colorParaSelector('#abc'), '#c9a96e');
});
