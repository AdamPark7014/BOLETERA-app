import assert from 'node:assert/strict';
import test from 'node:test';
import { buscarZona } from './zona-elegida.ts';

const zonas = [
  { zone: 'gran-vip', name: 'Gran VIP' },
  { zone: 'vip', name: 'VIP' },
  { zone: 'gran-vip-a', name: 'Gran VIP A' },
  { zone: 'vip-a', name: 'VIP A' },
];
const de = (p: string) => buscarZona(zonas, p, (z) => z.zone)?.zone;

test('«VIP» no elige «Gran VIP» aunque vaya antes', () => {
  assert.equal(de('vip'), 'vip');
  assert.equal(de('VIP A'), 'vip-a');
  assert.equal(de('vip-a'), 'vip-a');
  assert.equal(de('gran-vip'), 'gran-vip');
});

test('sin nombre exacto toma la parecida, y vacío no elige nada', () => {
  assert.equal(de('gran'), 'gran-vip');
  assert.equal(de('  '), undefined);
  assert.equal(de('balcon'), undefined);
});
