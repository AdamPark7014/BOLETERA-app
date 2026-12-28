import assert from 'node:assert/strict';
import { test } from 'node:test';
import { falloDeCierre, leerConteo, motivoListo } from './cierre.ts';

test('el conteo vacío o ilegible no vale cero', () => {
  assert.equal(leerConteo(''), null);
  assert.equal(leerConteo('  '), null);
  assert.equal(leerConteo('12,50'), null);
  assert.equal(leerConteo('-5'), null);
  assert.equal(leerConteo('0'), 0);
  assert.equal(leerConteo('$1,250.50'), 1250.5);
});

test('el motivo pide ocho letras sin contar espacios de orilla', () => {
  assert.equal(motivoListo('   corto   '), false);
  assert.equal(motivoListo('Se fue sin cerrar'), true);
});

test('cada fallo dice qué sigue', () => {
  const pin = falloDeCierre({
    message: 'Pide PIN',
    status: 403,
    details: { code: 'PIN_REQUERIDO' },
  });
  assert.deepEqual(pin, { texto: 'Pide PIN', pidePin: true, recontar: false });
  assert.equal(
    falloDeCierre({ status: 400, details: { code: 'PIN_GERENTE_REQUERIDO' } }).pidePin,
    true
  );
  assert.equal(falloDeCierre({ status: 400, details: { code: 'CORTE_CAMBIO' } }).recontar, true);
  assert.match(falloDeCierre({ status: null, message: 'x' }).texto, /sigue en la lista/);
  assert.equal(
    falloDeCierre({ status: 403, message: 'PIN incorrecto', details: {} }).texto,
    'PIN incorrecto'
  );
});
