import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abreCajon } from './cajon.ts';

test('efectivo abre el cajón', () => {
  assert.equal(abreCajon({ paymentMethod: 'CASH' }), true);
});

test('tarjeta y cortesía no abren el cajón', () => {
  assert.equal(abreCajon({ paymentMethod: 'CARD' }), false);
  assert.equal(abreCajon({ paymentMethod: 'COMP' }), false);
});

test('mixto abre solo si trae parte en efectivo', () => {
  const conEfectivo = [
    { method: 'CASH', amount: 200 },
    { method: 'CARD', amount: 450 },
  ];
  assert.equal(abreCajon({ paymentMethod: 'MIXED', paymentParts: conEfectivo }), true);
  assert.equal(
    abreCajon({ paymentMethod: 'MIXED', paymentParts: [{ method: 'CARD', amount: 650 }] }),
    false
  );
  assert.equal(
    abreCajon({
      paymentMethod: 'MIXED',
      paymentParts: [
        { method: 'CASH', amount: 0 },
        { method: 'CARD', amount: 650 },
      ],
    }),
    false
  );
});

test('una reimpresión nunca abre el cajón', () => {
  assert.equal(abreCajon({ paymentMethod: 'CASH' }, { reimpresion: true }), false);
});
