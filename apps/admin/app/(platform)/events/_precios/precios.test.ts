import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  borradorDe,
  cambiosDe,
  cuerpoDePrecios,
  errorDeZona,
  leerMonto,
  preciosDe,
  type PreciosGuardados,
} from './precios.ts';

const zona = (id: string, basePrice: number, cashPrice: number | null = null) => ({
  id,
  name: id,
  zone: id,
  basePrice,
  transferPrice: null,
  cashPrice,
  total: 100,
  remaining: 80,
  isAvailable: true,
});
const guardado: PreciosGuardados = {
  transferPercentOff: 4,
  cashPercentOff: 10,
  byMethod: true,
  online: { SPEI: true, OXXO: true },
  zones: [zona('vip', 1500, 1400), zona('general', 500)],
};

test('lee montos como los escribe una persona', () => {
  assert.equal(leerMonto('$1,500.50'), 1500.5);
  assert.equal(leerMonto(' 500 '), 500);
  for (const mal of ['', 'abc', '-5', '1.234', '1e3', '.']) assert.equal(leerMonto(mal), null, mal);
});

test('el descuento del evento aplica a todas las zonas menos a la que tiene precio propio', () => {
  const b = borradorDe(guardado);
  assert.deepEqual(preciosDe(b.zonas.general!, b.descuento), {
    CARD: 500,
    TRANSFER: 480,
    CASH: 450,
  });
  assert.deepEqual(preciosDe(b.zonas.vip!, b.descuento), {
    CARD: 1500,
    TRANSFER: 1440,
    CASH: 1400,
  });
});

test('sin tocar nada no hay cambios ni nada que mandar', () => {
  const b = borradorDe(guardado);
  assert.deepEqual(cambiosDe(guardado, b), []);
  assert.equal(cuerpoDePrecios(guardado, b), null);
});

test('subir el precio de una zona cambia sus tres precios y manda solo esa zona', () => {
  const b = borradorDe(guardado);
  b.zonas.general!.CARD = '600';
  assert.deepEqual(
    cambiosDe(guardado, b).map((c) => [c.id, c.filas.map((f) => f.despues)]),
    [['general', [600, 576, 540]]]
  );
  assert.deepEqual(cuerpoDePrecios(guardado, b), {
    zones: [{ offerId: 'general', basePrice: 600, transferPrice: null, cashPrice: null }],
  });
});

test('escribir lo mismo que da el descuento no crea un precio propio; quitarlo lo borra', () => {
  const b = borradorDe(guardado);
  b.zonas.general!.CASH = '450';
  assert.equal(cuerpoDePrecios(guardado, b), null);
  b.zonas.vip!.CASH = null;
  assert.deepEqual(cuerpoDePrecios(guardado, b)?.zones?.[0]?.cashPrice, null);
});

test('quitar el descuento manda null', () => {
  const b = borradorDe(guardado);
  b.descuento.CASH = 0;
  assert.deepEqual(cuerpoDePrecios(guardado, b), { cashPercentOff: null });
});

test('avisa del precio que no se puede guardar', () => {
  const b = borradorDe(guardado);
  const z = b.zonas.general!;
  assert.equal(errorDeZona(z, b.descuento, false), null);
  assert.equal(errorDeZona({ ...z, CARD: '' }, b.descuento, false)?.campo, 'CARD');
  assert.equal(errorDeZona({ ...z, CARD: '0' }, b.descuento, false)?.campo, 'CARD');
  assert.equal(errorDeZona({ ...z, CARD: '0' }, b.descuento, true), null);
  assert.equal(errorDeZona({ ...z, CASH: '501' }, b.descuento, false)?.campo, 'CASH');
  assert.equal(errorDeZona({ ...z, nombre: ' ' }, b.descuento, false)?.campo, 'nombre');
});
