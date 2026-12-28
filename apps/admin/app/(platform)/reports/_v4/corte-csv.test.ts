import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLUMNAS_CORTE, filasDelCorte } from './corte-csv.ts';

test('pone los días y cada corte en pesos con centavos', () => {
  const filas = filasDelCorte({
    dias: [{ fecha: '2026-12-11', ordenes: 2, monto: 123450, neto: 104933 }],
    secciones: [
      { corte: 'Canal', filas: [{ nombre: 'Web', orders: 2, total: 123450 }] },
      {
        corte: 'Evento',
        filas: [{ nombre: 'Gala', detalle: 'Auditorio', orders: 2, total: 123450 }],
      },
    ],
  });
  assert.deepEqual(filas, [
    ['Día', '2026-12-11', 2, '1234.50', '1049.33'],
    ['Canal', 'Web', 2, '1234.50', ''],
    ['Evento', 'Gala · Auditorio', 2, '1234.50', ''],
  ]);
  for (const fila of filas) assert.equal(fila.length, COLUMNAS_CORTE.length);
});

test('un nombre que parece fórmula no se ejecuta en Excel', () => {
  const [fila] = filasDelCorte({
    dias: [],
    secciones: [{ corte: 'Evento', filas: [{ nombre: '=HYPERLINK("x")', orders: 1, total: 100 }] }],
  });
  assert.equal(fila?.[1], '\'=HYPERLINK("x")');
});
