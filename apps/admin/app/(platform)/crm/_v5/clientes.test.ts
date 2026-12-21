import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canalesTexto,
  haceTiempo,
  leerCartera,
  leerCliente,
  leerResumen,
  tareasDe,
} from './clientes.ts';

const cliente = (extra: Record<string, unknown> = {}) => ({
  email: 'ana@correo.mx',
  name: 'Ana Pérez',
  phone: null,
  segment: 'repeat',
  risk: null,
  orders: 3,
  spend: 1500.5,
  firstAt: '2026-10-01T18:00:00.000Z',
  lastAt: '2026-12-01T18:00:00.000Z',
  channels: ['WEB', 'POS'],
  ...extra,
});

const resumen = (totales: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  window: { days: 30 },
  truncated: false,
  totals: {
    customers: 47,
    active: 47,
    avgSpend: 100,
    repeatRate: 12.5,
    atRisk: 0,
    frequent: 0,
    orders: 84,
    spend: 4700,
    anonymousOrders: 21,
    ...totales,
  },
  segments: [
    { key: 'new', count: 40, amount: 3000 },
    { key: 'repeat', count: 7, amount: 1700 },
    { key: 'desconocido', count: 9, amount: 1 },
  ],
  atRisk: [],
  topBuyers: [cliente()],
  waitlist: 0,
  ...extra,
});

test('un cliente sin correo o con segmento desconocido no se lee', () => {
  assert.equal(leerCliente(cliente({ email: null })), null);
  assert.equal(leerCliente(cliente({ segment: 'raro' })), null);
  assert.equal(leerCliente(cliente({ firstAt: null })), null);
});

test('un cliente sin nombre se llama por su correo y el riesgo solo es alto o medio', () => {
  const c = leerCliente(cliente({ name: null, risk: 'low' }));
  assert.equal(c?.nombre, 'ana@correo.mx');
  assert.equal(c?.riesgo, null);
  assert.equal(leerCliente(cliente({ risk: 'high' }))?.riesgo, 'high');
});

test('el resumen lee las cifras y descarta segmentos que no conoce', () => {
  const r = leerResumen(resumen());
  assert.ok(r);
  assert.equal(r.clientes, 47);
  assert.equal(r.ordenes, 84);
  assert.equal(r.ordenesDeMostrador, 21);
  assert.deepEqual(
    r.segmentos.map((s) => s.clave),
    ['new', 'repeat']
  );
  assert.equal(r.mejores.length, 1);
});

test('un resumen sin periodo válido o sin clientes se rechaza', () => {
  assert.equal(leerResumen({ ...resumen(), window: { days: 7 } }), null);
  assert.equal(leerResumen({ window: { days: 30 }, totals: {} }), null);
  assert.equal(leerResumen(null), null);
});

test('la cartera trae filas, total y si hay más', () => {
  const c = leerCartera({ data: [cliente(), { email: 'roto' }], total: 30, hasMore: true });
  assert.equal(c?.filas.length, 1);
  assert.equal(c?.total, 30);
  assert.equal(c?.hayMas, true);
  assert.equal(leerCartera({ nada: 1 }), null);
});

test('haceTiempo dice hoy, ayer, días, meses y años en hora de México', () => {
  const ahora = new Date('2026-12-21T18:00:00.000Z');
  assert.equal(haceTiempo('2026-12-21T15:00:00.000Z', ahora), 'Hoy');
  assert.equal(haceTiempo('2026-12-20T15:00:00.000Z', ahora), 'Ayer');
  assert.equal(haceTiempo('2026-12-11T15:00:00.000Z', ahora), 'Hace 10 días');
  assert.equal(haceTiempo('2026-10-01T15:00:00.000Z', ahora), 'Hace 2 meses');
  assert.equal(haceTiempo('2025-06-01T15:00:00.000Z', ahora), 'Hace 1 año');
  assert.equal(haceTiempo('no es fecha', ahora), '—');
});

test('qué hacer: solo aparece lo que tiene gente y «Podrían no volver» lleva ese texto', () => {
  const vacio = leerResumen(resumen())!;
  assert.deepEqual(tareasDe(vacio), []);
  const con = leerResumen(
    resumen(
      { atRisk: 2, frequent: 5 },
      { waitlist: 1, segments: [{ key: 'lapsing', count: 3, amount: 900 }] }
    )
  )!;
  const claves = tareasDe(con).map((t) => t.clave);
  assert.deepEqual(claves, ['reactivar', 'riesgo', 'espera', 'frecuentes']);
  const riesgo = tareasDe(con).find((t) => t.clave === 'riesgo')!;
  assert.match(riesgo.titulo, /podrían no volver/);
  assert.doesNotMatch(riesgo.titulo, /riesgo/i);
});

test('los canales se dicen en español', () => {
  assert.equal(canalesTexto([]), '—');
  assert.match(canalesTexto(['WEB', 'POS']), /Web/);
});
