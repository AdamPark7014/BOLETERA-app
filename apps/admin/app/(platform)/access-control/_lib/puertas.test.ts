import assert from 'node:assert/strict';
import { test } from 'node:test';
import { borradorDe, hayCambios, nombreLibre, paraGuardar, queFalta } from './puertas.ts';

const zones = [
  { zone: 'vip', name: 'VIP' },
  { zone: 'general', name: 'General' },
];
const guardadas = {
  reentryAllowed: false,
  maxReentries: 0,
  zones,
  gates: [
    { id: 'a', name: 'Norte', allowedZones: ['VIP'] },
    { id: 'b', name: 'Sur', allowedZones: ['general'] },
  ],
};

test('lo guardado se edita y vuelve igual', () => {
  const b = borradorDe(guardadas);
  assert.deepEqual(paraGuardar(b).gates, [
    { id: 'a', name: 'Norte', allowedZones: ['vip'] },
    { id: 'b', name: 'Sur', allowedZones: ['general'] },
  ]);
  assert.equal(hayCambios(b, borradorDe(guardadas)), false);
  assert.equal(hayCambios(b, { ...b, reingreso: true }), true);
  assert.equal(queFalta(b, zones), null);
});

test('dice qué falta: zona sin puerta, nombre vacío o repetido y reingresos fuera de rango', () => {
  const b = borradorDe(guardadas);
  const [norte, sur] = b.puertas;
  assert.equal(queFalta({ ...b, puertas: [norte!] }, zones), 'Ninguna puerta recibe a «General».');
  // Sin zonas marcadas, la puerta recibe a todos; sin puertas, nadie se queda afuera.
  assert.equal(queFalta({ ...b, puertas: [{ ...norte!, zonas: [] }] }, zones), null);
  assert.equal(queFalta({ ...b, puertas: [] }, zones), null);
  assert.match(queFalta({ ...b, puertas: [{ ...sur!, nombre: ' ' }] }, zones) ?? '', /nombre/);
  assert.match(
    queFalta({ ...b, puertas: [norte!, { ...sur!, nombre: 'norte' }] }, zones) ?? '',
    /dos puertas/
  );
  assert.match(queFalta({ ...b, reingreso: true, veces: 0 }, zones) ?? '', /de 1 a 20/);
});

test('una puerta nueva toma el primer número libre', () => {
  const p = (nombre: string) => ({ clave: nombre, id: null, nombre, zonas: [] });
  assert.equal(nombreLibre([]), 'Puerta 1');
  assert.equal(nombreLibre([p('puerta 1'), p('Puerta 3')]), 'Puerta 2');
});
