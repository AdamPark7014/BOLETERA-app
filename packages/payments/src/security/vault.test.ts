import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openCredentials, sealCredentials } from './vault.ts';
import { maskCredential, normalizeGatewayCredentials } from '../gateway/catalog.ts';

const KEY = 'llave-maestra-de-prueba-no-es-real-0123456789';

test('las llaves se abren solo con la misma llave maestra y el mismo registro', () => {
  const sealed = sealCredentials({ apiKey: 'valor-de-prueba' }, 'cuenta-1', KEY);
  assert.ok(!sealed.includes('valor-de-prueba'));
  assert.deepEqual(openCredentials(sealed, 'cuenta-1', KEY), { apiKey: 'valor-de-prueba' });
  assert.throws(() => openCredentials(sealed, 'cuenta-2', KEY));
  assert.throws(() => openCredentials(sealed, 'cuenta-1', `${KEY}-otra`));
});

test('cada cifrado es distinto aunque el contenido sea igual', () => {
  const a = sealCredentials({ apiKey: 'x' }, 'c', KEY);
  const b = sealCredentials({ apiKey: 'x' }, 'c', KEY);
  assert.notEqual(a, b);
});

test('sin llave maestra no se cifra nada', () => {
  assert.throws(() => sealCredentials({ a: 'b' }, 'c', 'corta'));
});

test('campo vacío al editar conserva la llave guardada y lo que falta se reporta', () => {
  const kept = normalizeGatewayCredentials(
    'centumpay',
    { apiKey: '  nueva  ', apiSecret: '' },
    { apiSecret: 'guardada', apiTotp: 'semilla', apiHash: 'hash' }
  );
  assert.deepEqual(kept.credentials, {
    apiKey: 'nueva',
    apiSecret: 'guardada',
    apiTotp: 'semilla',
    apiHash: 'hash',
  });
  assert.deepEqual(kept.missing, []);
  const empty = normalizeGatewayCredentials('centumpay', {});
  assert.equal(empty.missing.length, 4);
});

test('el panel solo ve los últimos cuatro caracteres', () => {
  assert.equal(maskCredential('abcdefghijkl1234'), '••••1234');
  assert.equal(maskCredential('corta'), '••••');
});
