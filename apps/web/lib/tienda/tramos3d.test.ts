import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tramosDe } from '../../../../packages/venue-3d/src/tramos.ts';

const de = (...codigos: string[]) => tramosDe(codigos.map((codigo) => ({ codigo })));

test('cada tramo de secciones seguidas lleva su propio letrero', () => {
  assert.deepEqual(
    de('316', '303', '305', '304', '317')?.map((t) => t.texto),
    ['303 a 305', '316 a 317']
  );
});

test('una sección sola dice su número y las secciones quedan en orden', () => {
  assert.deepEqual(
    de('108')?.map((t) => t.texto),
    ['108']
  );
  assert.deepEqual(
    de('110', '108', '109')?.[0]?.secciones.map((s) => s.codigo),
    ['108', '109', '110']
  );
});

test('sin número en alguna sección no hay tramos: se queda el nombre del nivel', () => {
  assert.equal(de('101', 'Palco A'), null);
  assert.equal(de(), null);
});
