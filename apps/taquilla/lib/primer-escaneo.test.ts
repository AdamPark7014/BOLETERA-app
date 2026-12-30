import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detallePrimerPaso, enPuerta, quienEscaneo } from './primer-escaneo.ts';

test('dice la puerta y la persona por su nombre', () => {
  const e = { firstScanZoneName: 'Norte', firstScanByName: 'Luis Mora' };
  assert.equal(enPuerta(e), ' en «Norte»');
  assert.equal(quienEscaneo(e), 'Lo escaneó Luis Mora. ');
  assert.equal(detallePrimerPaso(e), ' · en «Norte» · lo escaneó Luis Mora');
});

test('sin nombre no enseña la clave interna', () => {
  const e = { firstScanZoneId: 'cmy1zona', firstScanBy: 'cmy1user', firstScanZoneName: null };
  assert.equal(enPuerta(e), '');
  assert.equal(quienEscaneo(e), '');
  assert.equal(detallePrimerPaso(e), '');
});
