import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { clasesComunes, clasesFicha, HOJAS_GRANDE } from './hojas-grande.ts';

const web = path.join(import.meta.dirname, '..', '..');
const hoja = (n: string) =>
  readFileSync(path.join(web, 'public', 'tienda-grande', `${n}.css`), 'utf8');

test('cada clase de la ficha y de las tarjetas tiene su regla en la hoja', () => {
  const css = hoja('ficha');
  for (const clase of [...Object.values(clasesComunes), ...Object.values(clasesFicha)]) {
    assert.match(css, new RegExp(`\\.${clase}(?![\\w-])`), clase);
  }
});

test('las hojas que se enlazan existen', () => {
  for (const n of HOJAS_GRANDE) assert.ok(hoja(n).length > 0, n);
});

// Importar una hoja desde la tienda en grande la mete en el CSS de /, /events y /buscar aunque esté apagada.
test('la tienda en grande no importa hojas propias desde el código', () => {
  const carpeta = path.join(web, 'components', 'grande');
  const archivos = readdirSync(carpeta, { recursive: true, encoding: 'utf8' });
  assert.deepEqual(
    archivos.filter((f) => /\.s?css$/.test(f)),
    []
  );
});
