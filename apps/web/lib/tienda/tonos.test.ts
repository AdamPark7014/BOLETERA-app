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

function matizDe(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

test('las zonas se distinguen por matiz y no solo por brillo', () => {
  const t = tonosEvento([o('a', 3090), o('b', 1674), o('c', 1116), o('d', 669.6)], 38);
  const matices = ['b', 'c', 'd'].map((id) => matizDe(t.get(id)!));
  for (let i = 1; i < matices.length; i++) {
    const salto = Math.abs(matices[i]! - matices[i - 1]!);
    assert.ok(Math.min(salto, 360 - salto) >= 15, `salto de matiz ${salto}`);
  }
});

test('con tres precios en un evento dorado, el segundo no se confunde con el champaña', () => {
  const t = tonosEvento([o('vip', 1339), o('platea', 892), o('balcon', 502)], 38);
  const salto = Math.abs(matizDe(t.get('vip')!) - matizDe(t.get('platea')!));
  assert.ok(salto >= 25, `salto de matiz ${salto}`);
  assert.notEqual(t.get('platea'), t.get('balcon'));
});

test('la zona más barata sigue siendo clara sobre fondo oscuro', () => {
  const luz = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return (Math.max(r!, g!, b!) + Math.min(r!, g!, b!)) / 2 / 255;
  };
  assert.ok(luz(tonoDeRampa(38, 1)) >= 0.45);
});
