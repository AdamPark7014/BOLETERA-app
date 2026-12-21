import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  avisoSobreprecio,
  detalleAnuncio,
  esAlto,
  estadoTexto,
  eventoDeAlertas,
  leerAnuncio,
  leerReventa,
  ofertasTexto,
  pestanas,
  sobreprecioTexto,
  tonoEstado,
  type Anuncio,
} from './reventa.ts';

const fila = (extra: Record<string, unknown> = {}) => ({
  id: 'l1',
  status: 'ACTIVE',
  askingPrice: 1650,
  originalPrice: 1060.2,
  markupPercent: 55.6,
  currency: 'MXN',
  offers: 3,
  listedAt: '2026-12-19T03:14:00.000Z',
  event: { id: 'e1', title: 'Daniel Boaventura' },
  zone: 'Balcón',
  section: 'Balcón',
  row: 'C',
  seat: '12',
  ...extra,
});

const anuncio = (extra: Partial<Anuncio> = {}): Anuncio => ({
  ...(leerAnuncio(fila()) as Anuncio),
  ...extra,
});

test('se lee la respuesta de la API tal cual: cifras de la API y filas válidas', () => {
  const r = leerReventa({
    thresholdPercent: 20,
    totals: {
      listed: 38,
      active: 21,
      sold: 9,
      cancelled: 5,
      expired: 3,
      delisted: 0,
      highMarkup: 5,
      offersReceived: 17,
    },
    matching: 38,
    truncated: false,
    rows: [fila(), { id: 'sin-precio' }, null],
  });
  assert.equal(r.totales.listados, 38);
  assert.equal(r.totales.sobreprecioAlto, 5);
  assert.equal(r.totales.ofertasRecibidas, 17);
  assert.equal(r.anuncios.length, 1);
  assert.equal(r.anuncios[0]!.original, 1060.2);
  assert.equal(r.recortado, false);
});

test('una respuesta vacía o rota no revienta: ceros y umbral de 20', () => {
  const r = leerReventa(null);
  assert.equal(r.umbral, 20);
  assert.equal(r.totales.listados, 0);
  assert.deepEqual(r.anuncios, []);
});

test('las pestañas son «Todos» y solo los estados que existen, de mayor a menor', () => {
  const r = leerReventa({
    totals: { listed: 38, active: 21, sold: 9, cancelled: 5, expired: 3, delisted: 0 },
  });
  assert.deepEqual(
    pestanas(r.totales).map((p) => p.label),
    ['Todos', 'Activo · 21', 'Vendido · 9', 'Cancelado · 5', 'Expirado · 3']
  );
});

test('solo un anuncio activo que pasa del umbral pide revisión', () => {
  assert.equal(esAlto({ estado: 'ACTIVE', sobreprecio: 21 }, 20), true);
  assert.equal(esAlto({ estado: 'ACTIVE', sobreprecio: 20 }, 20), false);
  assert.equal(esAlto({ estado: 'SOLD', sobreprecio: 90 }, 20), false);
  assert.equal(esAlto({ estado: 'ACTIVE', sobreprecio: null }, 20), false);
});

test('los textos: sobreprecio, ofertas, estado y aviso', () => {
  assert.equal(sobreprecioTexto(55.6), '+56 %');
  assert.equal(sobreprecioTexto(0), '0 %');
  assert.equal(sobreprecioTexto(-6.9), '-7 %');
  assert.equal(sobreprecioTexto(null), '—');
  assert.equal(ofertasTexto(0), '—');
  assert.equal(ofertasTexto(1), '1 oferta');
  assert.equal(ofertasTexto(3), '3 ofertas');
  assert.equal(estadoTexto('DELISTED'), 'Retirado');
  assert.equal(tonoEstado('ACTIVE'), 'ok');
  assert.equal(tonoEstado('EXPIRED'), 'neutral');
  assert.equal(avisoSobreprecio(1, 20), 'Un anuncio pide más de 20 % sobre el original.');
  assert.equal(avisoSobreprecio(5, 20), '5 anuncios piden más de 20 % sobre el original.');
});

test('el detalle dice dónde está el boleto y nunca incluye su código', () => {
  const d = detalleAnuncio(anuncio());
  assert.match(d, /^Balcón · Fila C · Asiento 12 · /);
  assert.doesNotMatch(d, /BT-/);
  assert.equal(detalleAnuncio(anuncio({ publicadoEn: null, fila: null, asiento: null })), 'Balcón');
});

test('el aviso apunta a un evento solo si todas las alertas son del mismo', () => {
  const a = anuncio({ sobreprecio: 40 });
  const b = anuncio({ id: 'l2', sobreprecio: 30 });
  assert.equal(eventoDeAlertas([a, b], 20), 'e1');
  const c = anuncio({ id: 'l3', sobreprecio: 50, evento: { id: 'e2', titulo: 'Otro' } });
  assert.equal(eventoDeAlertas([a, c], 20), null);
  assert.equal(eventoDeAlertas([anuncio({ sobreprecio: 5 })], 20), null);
});
