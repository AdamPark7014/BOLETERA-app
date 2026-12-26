import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conTerminalCobrada, intentoNuevo, siguienteIntento } from './sale-attempt.ts';
import {
  cobradoSinBoleto,
  reenvioConTotalNuevo,
  tenderOf,
  type IntentoCobro,
} from './sale-conflict.ts';

const efectivo: IntentoCobro = {
  clientSaleId: 'venta-1',
  sale: { tender: 'CASH', expectedTotal: 150, cashReceived: 200 },
  cash: { received: 200, change: 50 },
};

const mixto: IntentoCobro = {
  clientSaleId: 'venta-2',
  sale: { tender: 'MIXED', expectedTotal: 300, cardAmount: 200, cashReceived: 100 },
  paymentParts: [
    { method: 'CASH', amount: 100 },
    { method: 'CARD', amount: 200 },
  ],
  cash: { received: 100, change: 0 },
};

const tarjeta: IntentoCobro = {
  clientSaleId: 'venta-3',
  sale: { tender: 'CARD', expectedTotal: 150 },
  cash: null,
};

test('la cortesía no tiene forma de pago para devolver', () => {
  assert.equal(tenderOf('COMP'), null);
  assert.equal(tenderOf('CASH'), 'CASH');
  assert.equal(tenderOf('CARD'), 'CARD');
  assert.equal(tenderOf('MIXED'), 'MIXED');
});

test('efectivo: el total nuevo se reenvía con la misma clave y el cambio sale del efectivo ya recibido', () => {
  const r = reenvioConTotalNuevo(efectivo, {
    expectedTotal: 170,
    cashDue: 170,
    cashReceived: 200,
    cardAmount: null,
  });
  assert.equal(r.clientSaleId, 'venta-1');
  assert.equal(r.sale.expectedTotal, 170);
  assert.deepEqual(r.cash, { received: 200, change: 30 });
  assert.equal(r.paymentParts, undefined);
});

test('efectivo: si lo recibido no alcanza, sube a lo necesario y no hay cambio', () => {
  const r = reenvioConTotalNuevo(
    { ...efectivo, sale: { tender: 'CASH', expectedTotal: 150, cashReceived: 150 } },
    { expectedTotal: 170, cashDue: 170, cashReceived: 170, cardAmount: null }
  );
  assert.deepEqual(r.cash, { received: 170, change: 0 });
});

test('mixto: la tarjeta queda igual y el efectivo sube con el total', () => {
  const r = reenvioConTotalNuevo(mixto, {
    expectedTotal: 320,
    cashDue: 120,
    cashReceived: 120,
    cardAmount: 200,
  });
  assert.equal(r.clientSaleId, 'venta-2');
  assert.deepEqual(r.paymentParts, [
    { method: 'CASH', amount: 120 },
    { method: 'CARD', amount: 200 },
  ]);
  assert.equal(r.sale.cardAmount, 200);
  assert.deepEqual(r.cash, { received: 120, change: 0 });
  const suma = (r.paymentParts ?? []).reduce((s, p) => s + p.amount, 0);
  assert.equal(suma, r.sale.expectedTotal);
});

test('mixto: con billete grande el cambio sale del efectivo, no de la tarjeta', () => {
  const r = reenvioConTotalNuevo(
    { ...mixto, cash: { received: 200, change: 100 } },
    { expectedTotal: 320, cashDue: 120, cashReceived: 200, cardAmount: 200 }
  );
  assert.deepEqual(r.cash, { received: 200, change: 80 });
});

test('tarjeta: no hay nada que rearmar, solo el total nuevo', () => {
  const r = reenvioConTotalNuevo(tarjeta, {
    expectedTotal: 175,
    cashDue: null,
    cashReceived: null,
    cardAmount: 175,
  });
  assert.equal(r.sale.expectedTotal, 175);
  assert.equal(r.cash, null);
  assert.equal(r.paymentParts, undefined);
  assert.equal(r.sale.cardAmount, undefined);
});

test('un reenvío de una venta con ensayo sigue exigiendo el total, ahora el confirmado', () => {
  const prev: IntentoCobro = {
    clientSaleId: 'c1',
    sale: { tender: 'CARD', expectedTotal: 540 },
    cash: null,
    totalEnsayado: 540,
  };
  const retry = { expectedTotal: 500, cashDue: null, cashReceived: null, cardAmount: 500 };
  assert.equal(reenvioConTotalNuevo(prev, retry).totalEnsayado, 500);
  assert.equal(
    reenvioConTotalNuevo({ ...prev, totalEnsayado: undefined }, retry).totalEnsayado,
    undefined
  );
});

const AHORA = '2026-12-25T18:00:00.000Z';
const totalCambiado = { kind: 'TOTAL_CHANGED', currency: 'MXN' };

test('total cambiado con la terminal cobrada: cobrado sin boleto, con referencia y sin reintento', () => {
  const cobrado = conTerminalCobrada(
    intentoNuevo('firma', () => 'venta-3'),
    150
  );
  assert.deepEqual(cobradoSinBoleto(cobrado, tarjeta, totalCambiado, AHORA), {
    id: 'venta-3',
    publicId: null,
    amount: 150,
    cash: 0,
    card: 150,
    currency: 'MXN',
    origin: 'CHARGED_NO_TICKET',
    reference: 'venta-3',
    createdAt: AHORA,
  });
  // La venta se cierra ahí: no queda intento que volver a mandar.
  assert.equal(
    siguienteIntento(cobrado, 'POR_DEVOLVER', () => 'otra'),
    null
  );
});

test('mixto cobrado sin boleto: la tarjeta y el efectivo ya recibido', () => {
  const cobrado = conTerminalCobrada(
    intentoNuevo('firma', () => 'venta-2'),
    200
  );
  const r = cobradoSinBoleto(cobrado, mixto, totalCambiado, AHORA);
  assert.deepEqual([r?.amount, r?.cash, r?.card], [300, 100, 200]);
});

test('sin terminal cobrada, o con otro conflicto, sigue el camino de siempre', () => {
  const nuevo = intentoNuevo('firma', () => 'venta-1');
  assert.equal(cobradoSinBoleto(nuevo, efectivo, totalCambiado, AHORA), null);
  const cobrado = conTerminalCobrada(nuevo, 150);
  assert.equal(cobradoSinBoleto(cobrado, tarjeta, { kind: 'ORDER_FAILED' }, AHORA), null);
});
