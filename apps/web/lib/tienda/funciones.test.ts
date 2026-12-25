import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textoFechas } from './funciones.ts';

const ZONA = 'America/Mexico_City';

test('textoFechas: una, varias del mismo mes y rango entre meses', () => {
  assert.equal(textoFechas(['2027-02-13T03:00:00Z'], ZONA), '12 de febrero de 2027');
  assert.equal(
    textoFechas(['2027-02-15T03:00:00Z', '2027-02-13T03:00:00Z', '2027-02-14T03:00:00Z'], ZONA),
    '12, 13 y 14 de febrero de 2027'
  );
  assert.equal(
    textoFechas(['2027-01-31T03:00:00Z', '2027-02-03T03:00:00Z'], ZONA),
    'Del 30 de enero al 2 de febrero de 2027'
  );
  assert.equal(
    textoFechas(['2026-12-31T03:00:00Z', '2027-01-03T03:00:00Z'], ZONA),
    'Del 30 de diciembre de 2026 al 2 de enero de 2027'
  );
  assert.equal(textoFechas([], ZONA), '');
});
