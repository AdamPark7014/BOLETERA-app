import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_PAGINAS,
  POR_PAGINA,
  cargarCartera,
  churnRiskCustomers,
  filasDeCartera,
  kpisDeResumen,
  segmentosDeResumen,
} from './avanzada.ts';
import { leerResumen } from './clientes.ts';

const AHORA = Date.parse('2026-12-25T18:00:00.000Z');

const cliente = (i: number, extra: Record<string, unknown> = {}) => ({
  email: `c${i}@correo.mx`,
  name: `Cliente ${i}`,
  phone: null,
  segment: 'new',
  risk: null,
  orders: 1,
  spend: 100 + i,
  firstAt: '2026-12-20T18:00:00.000Z',
  lastAt: '2026-12-20T18:00:00.000Z',
  channels: ['WEB'],
  ...extra,
});

/** El API de mentira: `cuantos` clientes repartidos en páginas de 100, como `GET admin/customers`. */
const api = (cuantos: number) => (pagina: number) =>
  Promise.resolve({
    data: Array.from(
      { length: Math.max(0, Math.min(POR_PAGINA, cuantos - (pagina - 1) * POR_PAGINA)) },
      (_, i) => cliente((pagina - 1) * POR_PAGINA + i)
    ),
    total: cuantos,
    hasMore: pagina * POR_PAGINA < cuantos,
  });

test('la cartera junta todas las páginas: los 387 compradores, no los de las últimas 200 órdenes', async () => {
  const cartera = await cargarCartera(api(387));
  assert.equal(cartera.filas.length, 387);
  assert.equal(cartera.total, 387);
  assert.equal(cartera.hayMas, false);
});

test('con más clientes que el tope se queda en el tope y lo dice', async () => {
  const cartera = await cargarCartera(api(MAX_PAGINAS * POR_PAGINA + 5));
  assert.equal(cartera.filas.length, MAX_PAGINAS * POR_PAGINA);
  assert.equal(cartera.hayMas, true);
});

test('las cifras y los segmentos son los del resumen del API, no se recalculan de la cartera', () => {
  const resumen = leerResumen({
    window: { days: 30 },
    totals: {
      customers: 387,
      active: 380,
      avgSpend: 34776.51,
      repeatRate: 0.8,
      atRisk: 4,
      frequent: 2,
      orders: 462,
      spend: 13610849.8,
      anonymousOrders: 59,
    },
    segments: [
      { key: 'repeat', count: 2, amount: 8303.04 },
      { key: 'lapsing', count: 4, amount: 900 },
    ],
  });
  assert.ok(resumen);
  assert.deepEqual(kpisDeResumen(resumen), {
    customers: 387,
    active: 380,
    avgLtv: 34776.51,
    retention: 0.008,
    spend: 13610849.8,
    frequent: 2,
    churnHigh: 4,
  });
  const segmentos = segmentosDeResumen(resumen);
  assert.deepEqual(
    segmentos.map((s) => [s.id, s.count]),
    [
      ['vip', 0],
      ['recurrent', 2],
      ['new', 0],
      ['at_risk', 4],
      ['inactive', 0],
    ]
  );
});

test('el segmento y el riesgo de cada cliente son los que decide el API', async () => {
  const filas = filasDeCartera(
    (
      await cargarCartera(() =>
        Promise.resolve({
          data: [
            // Compró hace mucho una sola vez: el API no lo marca en riesgo y aquí tampoco.
            cliente(1, { segment: 'lapsing', lastAt: '2026-08-01T18:00:00.000Z' }),
            cliente(2, { segment: 'lapsing', risk: 'medium', orders: 2 }),
            cliente(3, { segment: 'lapsing', risk: 'high', orders: 4 }),
            cliente(4, { segment: 'repeat', orders: 2 }),
          ],
          total: 4,
          hasMore: false,
        })
      )
    ).filas,
    new Map(),
    AHORA
  );
  const por = new Map(filas.map((f) => [f.email, f]));
  assert.equal(por.get('c1@correo.mx')?.segment, 'at_risk');
  assert.equal(por.get('c4@correo.mx')?.segment, 'recurrent');
  assert.deepEqual(
    churnRiskCustomers(filas).map((f) => f.email),
    ['c3@correo.mx', 'c2@correo.mx']
  );
  assert.ok(filas.every((f) => f.rfmScore >= 1 && f.rfmScore <= 5));
});

test('una respuesta que no es la cartera se dice, no se pinta en cero', async () => {
  await assert.rejects(
    cargarCartera(() => Promise.resolve({ error: 'x' })),
    /incompleta/
  );
});
