import assert from 'node:assert/strict';
import { test } from 'node:test';
import { esRafagaDeLector, leerCodigo } from './codigo-escaneado.ts';

test('el QR firmado del boleto da su id para resolverlo en el API', () => {
  const qr = JSON.stringify({ v: 1, t: 'cmtk123', e: 'cmev9', s: 'firma' });
  assert.deepEqual(leerCodigo(qr), { texto: 'cmtk123', ticketId: 'cmtk123' });
});

test('código de barras y folio pasan tal cual, sin saltos de línea del lector', () => {
  assert.deepEqual(leerCodigo('BLT-6F072BF6E4E25FB2\r\n'), {
    texto: 'BLT-6F072BF6E4E25FB2',
    ticketId: null,
  });
  assert.deepEqual(leerCodigo('  RCP-ORD-ZG7R-NCZT-MECJ '), {
    texto: 'RCP-ORD-ZG7R-NCZT-MECJ',
    ticketId: null,
  });
});

test('vacío o JSON ajeno no busca nada', () => {
  assert.equal(leerCodigo('   '), null);
  assert.equal(leerCodigo('{"hola":1}'), null);
  assert.equal(leerCodigo('{roto'), null);
});

test('una persona tecleando no es ráfaga del lector; el lector sí', () => {
  assert.equal(esRafagaDeLector(1000, 1012), true);
  assert.equal(esRafagaDeLector(1000, 1180), false);
});
