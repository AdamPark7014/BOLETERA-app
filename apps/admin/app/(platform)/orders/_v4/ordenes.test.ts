import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  desglosePendientes,
  leerDetalle,
  leerPagina,
  leerPendientes,
  lineasDinero,
  montoDeReembolso,
  ordenar,
  pendientesDeListas,
  problemaReembolso,
  restanteReembolsable,
  siguienteOrden,
  tonoV4,
  boletosEmitidos,
  etiquetaBoleto,
  DEVUELTA,
  fraseDevolucion,
  leerFila,
} from './ordenes.ts';

const fila = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  publicId: `BT-${id}`,
  status: 'COMPLETED',
  channel: 'WEB',
  expectedAmount: '100.50',
  createdAt: '2026-12-20T10:00:00.000Z',
  buyerName: 'Ana',
  event: { id: 'ev1', title: 'Show' },
  ...extra,
});

test('leerPagina: sobre de la API, cursor y total ausente', () => {
  const p = leerPagina({
    data: [fila('a'), { sinId: true }, fila('b')],
    nextCursor: 'b',
    hasMore: true,
  });
  assert.equal(p.filas.length, 2);
  assert.equal(p.filas[0]!.total, 100.5);
  assert.equal(p.filas[0]!.eventId, 'ev1');
  assert.equal(p.total, null);
  assert.equal(p.hayMas, true);
  assert.equal(p.siguiente, 'b');
  assert.equal(leerPagina({ data: [], total: 1918 }).total, 1918);
  assert.deepEqual(leerPagina(null).filas, []);
});

test('ordenar: por total, por comprador con acentos y estable', () => {
  const filas = ['a', 'b', 'c'].map(
    (id, i) =>
      leerPagina({
        data: [
          fila(id, {
            expectedAmount: String(i % 2 ? 5 : 9),
            buyerName: id === 'b' ? 'Álvaro' : 'Zoe',
          }),
        ],
      }).filas[0]!
  );
  assert.deepEqual(
    ordenar(filas, 'total', 'desc').map((f) => f.id),
    ['a', 'c', 'b']
  );
  assert.deepEqual(
    ordenar(filas, 'total', 'asc').map((f) => f.id),
    ['b', 'a', 'c']
  );
  assert.equal(ordenar(filas, 'comprador', 'asc')[0]!.id, 'b');
});

test('siguienteOrden: da la vuelta y vuelve a sin orden', () => {
  const a = siguienteOrden(null, 'comprador');
  assert.deepEqual(a, { clave: 'comprador', sentido: 'asc' });
  const b = siguienteOrden(a, 'comprador');
  assert.deepEqual(b, { clave: 'comprador', sentido: 'desc' });
  assert.equal(siguienteOrden(b, 'comprador'), null);
  assert.deepEqual(siguienteOrden(null, 'total'), { clave: 'total', sentido: 'desc' });
  assert.deepEqual(siguienteOrden(a, 'total'), { clave: 'total', sentido: 'desc' });
});

test('pendientes: desglose sin ceros, plural y respaldo', () => {
  const p = leerPendientes({
    refundRequests: 3,
    paidNotIssued: 1,
    disputes: 0,
    stuckPayments: 2,
    total: 99,
  })!;
  assert.equal(p.total, 6);
  assert.equal(desglosePendientes(p), '3 reembolsos · 1 sin boletos · 2 pagos atorados');
  assert.equal(
    desglosePendientes(
      leerPendientes({ refundRequests: 1, paidNotIssued: 0, disputes: 1, stuckPayments: 0 })!
    ),
    '1 reembolso · 1 disputa'
  );
  assert.equal(leerPendientes({ otra: 1 }), null);
  assert.equal(pendientesDeListas(2, 1).total, 3);
});

test('tonoV4 traduce el modelo de órdenes', () => {
  assert.deepEqual(['ok', 'pending', 'attention', 'danger', 'neutral', 'x'].map(tonoV4), [
    'ok',
    'warn',
    'warn',
    'bad',
    'muted',
    'muted',
  ]);
});

const detalleBase = {
  id: 'o1',
  publicId: 'BT-1',
  status: 'COMPLETED',
  channel: 'WEB',
  subtotal: '3000.00',
  fees: '300.00',
  discountAmount: '0',
  taxAmount: '0',
  totalAmount: '3348.00',
  currency: 'mxn',
  event: { id: 'e', title: 'Show' },
  payment: { status: 'COMPLETED', gateway: 'BANORTE', amount: '3348.00' },
  refunds: [],
  items: [
    {
      tickets: [
        { id: 't1', code: 'A', status: 'SOLD', section: 'Platea baja', row: 'F', seatNumber: '11' },
        { id: 't2', code: 'B', status: 'HELD', section: null, row: null, seatNumber: null },
      ],
    },
  ],
};

test('lineasDinero: el IVA que falta se deduce del total', () => {
  const d = leerDetalle(detalleBase)!;
  const l = lineasDinero(d);
  assert.deepEqual(
    l.map((x) => x.etiqueta),
    ['Subtotal', 'Cargos por servicio', 'IVA']
  );
  assert.equal(Math.round(l[2]!.monto * 100), 4800);
  assert.equal(d.currency, 'MXN');
});

test('restanteReembolsable resta lo devuelto y lo abierto', () => {
  const d = leerDetalle({
    ...detalleBase,
    refunds: [
      { id: 'r1', status: 'COMPLETED', amount: '1000' },
      { id: 'r2', status: 'PENDING', amount: '500' },
      { id: 'r3', status: 'FAILED', amount: '9999' },
    ],
  })!;
  assert.equal(restanteReembolsable(d), 1848);
  assert.equal(restanteReembolsable(leerDetalle({ ...detalleBase, payment: null })!), 3348);
});

test('boletos: emitidos y etiqueta de lugar', () => {
  const d = leerDetalle(detalleBase)!;
  assert.equal(boletosEmitidos(d), 1);
  assert.deepEqual(etiquetaBoleto(d.boletos[0]!), {
    seccion: 'Platea baja',
    lugar: 'Fila F · asiento 11',
  });
  assert.deepEqual(etiquetaBoleto(d.boletos[1]!), { seccion: 'Entrada general', lugar: '' });
});

test('problemaReembolso: monto inválido, excedido y nada por devolver', () => {
  const $ = (n: number) => `$${n}`;
  assert.equal(problemaReembolso('', 100, $), null);
  assert.equal(problemaReembolso('50', 100, $), null);
  assert.match(problemaReembolso('abc', 100, $)!, /mayor que cero/);
  assert.match(problemaReembolso('-5', 100, $)!, /mayor que cero/);
  assert.match(problemaReembolso('150', 100, $)!, /solo quedan \$100/);
  assert.match(problemaReembolso('', 0, $)!, /Ya no queda nada/);
  assert.equal(montoDeReembolso(' $1,250.50 '), 1250.5);
  assert.equal(montoDeReembolso(''), undefined);
});

test('cancelada con dinero devuelto: la fila y el detalle traen lo que dice el API', () => {
  const devolucion = {
    monto: 100,
    moneda: 'MXN',
    fecha: '2026-12-25T18:30:00.000Z',
    por: 'finanzas@correo.test',
  };
  assert.deepEqual(
    leerFila(fila('a', { status: 'CANCELLED', devolucion }))?.devolucion,
    devolucion
  );
  assert.deepEqual(
    leerDetalle(fila('a', { status: 'CANCELLED', devolucion }))?.devolucion,
    devolucion
  );
  assert.equal(leerFila(fila('b', { status: 'CANCELLED' }))?.devolucion, null);
  assert.equal(leerDetalle(fila('b', { status: 'CANCELLED', devolucion: null }))?.devolucion, null);
  assert.equal(DEVUELTA.label, 'Cancelada · dinero devuelto');
  assert.equal(
    fraseDevolucion('$100.00', '25 dic · 12:30', 'finanzas@correo.test'),
    'Devueltos $100.00 el 25 dic · 12:30 por finanzas@correo.test.'
  );
  assert.equal(
    fraseDevolucion('$100.00', '25 dic · 12:30', null),
    'Devueltos $100.00 el 25 dic · 12:30.'
  );
});
