import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inicialesDe, lineasDeCotizacion, precioPorBoleto } from './cotizacion.ts';

test('sin cotización no hay renglones', () => {
  assert.deepEqual(lineasDeCotizacion(null, '2 boletos'), []);
  assert.deepEqual(lineasDeCotizacion(undefined, '2 boletos'), []);
});

test('precio base, cargo por servicio e IVA tal como los manda el API', () => {
  const lineas = lineasDeCotizacion(
    { subtotal: '3000.00', fees: '300.00', taxes: '48.00', discount: '0.00' },
    '2 boletos · Platea baja'
  );
  assert.deepEqual(
    lineas.map((l) => [l.clave, l.texto, l.valor, l.informativa]),
    [
      ['base', '2 boletos · Platea baja', 3000, false],
      ['cargo', 'Cargo por servicio', 300, false],
      ['iva', 'IVA del cargo', 48, false],
    ]
  );
});

test('cargo e IVA en cero no se pintan; el descuento es informativo (ya va dentro del subtotal) y lleva su texto', () => {
  const lineas = lineasDeCotizacion(
    { subtotal: 1500, fees: 0, taxes: '0', discount: '150' },
    '1 boleto',
    'Descuento incluido · FANS'
  );
  assert.deepEqual(
    lineas.map((l) => [l.clave, l.texto, l.valor, l.informativa]),
    [
      ['base', '1 boleto', 1500, false],
      ['desc', 'Descuento incluido · FANS', 150, true],
    ]
  );
});

test('los renglones no informativos suman el total que manda el API (el descuento no se resta dos veces)', () => {
  // Lista 1,000 con 100 de descuento: el API manda subtotal 900, cargo 90 y IVA 14.40 → total 1,004.40.
  const lineas = lineasDeCotizacion(
    { subtotal: '900', fees: '90', taxes: '14.40', discount: '100' },
    '1 boleto'
  );
  const suma = lineas.filter((l) => !l.informativa).reduce((acc, l) => acc + l.valor, 0);
  assert.equal(Math.round(suma * 100) / 100, 1004.4);
});

test('un importe que no es número cuenta como cero, no como NaN', () => {
  const lineas = lineasDeCotizacion({ subtotal: 'x', fees: undefined, taxes: null }, '1 boleto');
  assert.equal(lineas.length, 1);
  assert.equal(lineas[0]!.valor, 0);
});

test('el precio por boleto sale del total y solo cuando todos cuestan lo mismo', () => {
  const parejos = { parejos: true, descuento: '0.00' };
  assert.equal(precioPorBoleto(9420, 3, parejos), 3140);
  assert.equal(precioPorBoleto(1740.96, 2, parejos), 870.48);
  assert.equal(precioPorBoleto(3140, 1, parejos), null);
  assert.equal(precioPorBoleto(100, 3, parejos), null);
  assert.equal(precioPorBoleto(9420, 3, { parejos: false, descuento: 0 }), null);
  assert.equal(precioPorBoleto(9420, 3, { parejos: true, descuento: '150' }), null);
});

test('iniciales del comprador', () => {
  assert.equal(inicialesDe('Ana López Pérez'), 'AL');
  assert.equal(inicialesDe('  ángel  '), 'Á');
  assert.equal(inicialesDe(''), '');
});
