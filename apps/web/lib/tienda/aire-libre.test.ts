import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esAireLibre } from './aire-libre.ts';

test('esAireLibre: estadios, explanadas y plazas van sin techo; teatros y arenas no', () => {
  for (const n of ['Estadio Cumbre', 'Explanada Arrecife', 'Plaza Copal', 'Foro Los Fuertes'])
    assert.equal(esAireLibre(n), true, n);
  for (const n of ['Teatro del Parque', 'Arena Volcanes', 'Domo Frontera', 'Foro Pacífico', null])
    assert.equal(esAireLibre(n), false, String(n));
});
