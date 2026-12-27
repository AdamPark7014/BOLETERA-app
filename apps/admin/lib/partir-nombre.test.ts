import assert from 'node:assert/strict';
import test from 'node:test';
import { partirNombre } from './partir-nombre.ts';

test('separa el nombre de la gira y no toca un guion pegado', () => {
  assert.deepEqual(partirNombre('Neón Jaguar · Gira Colmillo'), {
    nombre: 'Neón Jaguar',
    gira: 'Gira Colmillo',
  });
  assert.equal(partirNombre('Gran Festival — Noche de Gala 2027').gira, 'Noche de Gala 2027');
  assert.deepEqual(partirNombre('Ex-Convento Sinfónico'), {
    nombre: 'Ex-Convento Sinfónico',
    gira: '',
  });
});
