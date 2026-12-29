import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pasePara, paseVale } from './vista-previa.ts';

const CLAVE = 'clave-de-prueba-solo-para-tests';

test('sin clave en el servidor, o con una corta, la vista previa está apagada', () => {
  assert.equal(pasePara('', undefined), null);
  assert.equal(pasePara('corta', 'corta'), null);
  assert.equal(paseVale('loquesea', undefined), false);
  assert.equal(paseVale(undefined, CLAVE), false);
});

test('la liga con la clave correcta da un pase que vale y no enseña la clave', () => {
  const pase = pasePara(CLAVE, CLAVE);
  assert.ok(pase);
  assert.ok(!pase.includes(CLAVE));
  assert.equal(paseVale(pase, CLAVE), true);
});

test('otra clave no entra, y cambiar la del servidor apaga los pases dados', () => {
  assert.equal(pasePara(`${CLAVE}x`, CLAVE), null);
  assert.equal(paseVale(pasePara(CLAVE, CLAVE), `${CLAVE}-nueva`), false);
  assert.equal(paseVale(CLAVE, CLAVE), false);
});
