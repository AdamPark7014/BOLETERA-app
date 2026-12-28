import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcionesContadas } from './cuando.ts';

test('opcionesContadas: nombres, meses y sin repetir fechas', () => {
  const r = opcionesContadas([
    { key: 'finde', from: '2026-12-26', to: '2026-12-27', count: 7 },
    { key: 'semana', from: '2026-12-25', to: '2026-12-31', count: 16 },
    { key: 'mes', from: '2026-12-25', to: '2026-12-31', count: 16 },
    { key: 'mes', from: '2026-12-26', to: '2026-12-31', count: 10 },
    { key: '2027-01', from: '2027-01-01', to: '2027-01-31', count: 33 },
    { key: '2027-02', from: '2027-02-01', to: '2027-02-28', count: 0 },
  ]);
  assert.deepEqual(
    r.map((o) => [o.texto, o.cuantos]),
    [
      ['Este fin de semana', 7],
      ['Esta semana', 16],
      ['Resto de diciembre', 10],
      ['Enero 2027', 33],
    ]
  );
});
