import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAMPANA_ZONA, hslAHex, relleno, tonoDeRampa, tonosEvento } from './tonos.ts';

const o = (id: string, p: number) => ({ id, basePrice: String(p), allInPrice: p });

test('lo más caro va en champaña y el resto baja por la rampa del matiz', () => {
  const t = tonosEvento([o('lun', 3090), o('baja', 1674), o('alta', 1116), o('bal', 669.6)], 212);
  assert.equal(t.get('lun'), CHAMPANA_ZONA);
  assert.equal(t.get('baja'), tonoDeRampa(212, 0));
  assert.equal(t.get('bal'), tonoDeRampa(212, 1));
  assert.notEqual(t.get('alta'), t.get('baja'));
});

test('mismo precio, mismo color', () => {
  const t = tonosEvento([o('a', 500), o('b', 900), o('c', 500)], 40);
  assert.equal(t.get('a'), t.get('c'));
  assert.equal(t.get('b'), CHAMPANA_ZONA);
});

test('todas al mismo precio: se alternan para que las vecinas se distingan', () => {
  const t = tonosEvento([o('a', 500), o('b', 500), o('c', 500)], 40);
  assert.equal(new Set(t.values()).size, 3);
});

test('un solo escalón de precio: champaña', () => {
  const t = tonosEvento([o('a', 500)], 40);
  assert.equal(t.get('a'), tonoDeRampa(40, 0));
});

test('relleno: un tono tal cual, varios en cónico, ninguno undefined', () => {
  assert.equal(relleno([]), undefined);
  assert.equal(relleno(['#111', '#111']), '#111');
  assert.match(relleno(['#111', '#222']) ?? '', /^conic-gradient\(#111 0% 50%, #222 50% 100%\)$/);
});

test('hslAHex y la rampa dan hex válido', () => {
  assert.equal(hslAHex(0, 100, 50), '#ff0000');
  assert.equal(hslAHex(240, 100, 50), '#0000ff');
  assert.match(tonoDeRampa(212, 0.5), /^#[0-9a-f]{6}$/);
  assert.match(tonoDeRampa(38, 1, 0.42), /^#[0-9a-f]{6}$/);
});
