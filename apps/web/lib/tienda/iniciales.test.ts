import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialsDistintas, initialsOf } from '../initials.ts';

test('las iniciales salen de lo que distingue al nombre', () => {
  assert.equal(initialsOf('Auditorio Metropolitano'), 'ME');
  assert.equal(initialsOf('Arena Monterrey'), 'MO');
});

test('dos recintos con las mismas iniciales se distinguen por su primera letra', () => {
  assert.deepEqual(
    initialsDistintas([
      'Teatro de prueba táctil',
      'Foro de prueba táctil',
      'Auditorio Metropolitano',
    ]),
    ['TP', 'FP', 'ME']
  );
});
