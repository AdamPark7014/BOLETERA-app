import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialsDistintas, initialsOf } from '../initials.ts';

test('las iniciales salen de lo que distingue al nombre', () => {
  assert.equal(initialsOf('Auditorio Metropolitano'), 'ME');
  assert.equal(initialsOf('Arena Monterrey'), 'MO');
});

test('en una lista, cada recinto lleva las iniciales de su nombre', () => {
  assert.deepEqual(
    initialsDistintas(['Teatro de prueba', 'Foro de prueba', 'Auditorio Metropolitano']),
    ['TP', 'FP', 'AM']
  );
});

test('dos recintos con las mismas iniciales se distinguen', () => {
  assert.deepEqual(initialsDistintas(['Arena Monterrey', 'Auditorio Metropolitano', 'Foro Sol']), [
    'MO',
    'ME',
    'FS',
  ]);
});
