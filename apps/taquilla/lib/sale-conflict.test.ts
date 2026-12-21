import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cobroDeTerminalVale,
  reenvioConTotalNuevo,
  tenderOf,
  type IntentoCobro,
} from './sale-conflict.ts';

const efectivo: IntentoCobro = {
  clientSaleId: 'venta-1',
  sale: { tender: 'CASH', expectedTotal: 150, cashReceived: 200 },
  cash: { received: 200, change: 50 },
  terminalReady: false,
};

const mixto: IntentoCobro = {
  clientSaleId: 'venta-2',
  sale: { tender: 'MIXED', expectedTotal: 300, cardAmount: 200, cashReceived: 100 },
  paymentParts: [
    { method: 'CASH', amount: 100 },
    { method: 'CARD', amount: 200 },
  ],
  cash: { received: 100, change: 0 },
  terminalReady: true,
};

const tarjeta: IntentoCobro = {
  clientSaleId: 'venta-3',
  sale: { tender: 'CARD', expectedTotal: 150 },
  cash: null,
  terminalReady: true,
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
  assert.equal(r.terminalReady, true);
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
  assert.equal(r.terminalReady, true);
});

test('el cobro de la terminal solo vale para la misma venta', () => {
  const cobro = { method: 'CARD' as const, amount: 150 };
  assert.equal(cobroDeTerminalVale(cobro, 'CARD', 150), true);
  assert.equal(cobroDeTerminalVale(cobro, 'CARD', 150.004), true);
  assert.equal(cobroDeTerminalVale(cobro, 'CARD', 200), false);
  assert.equal(cobroDeTerminalVale(cobro, 'MIXED', 150), false);
  assert.equal(cobroDeTerminalVale(cobro, 'CASH', 150), false);
  assert.equal(cobroDeTerminalVale(null, 'CARD', 150), false);
  assert.equal(cobroDeTerminalVale({ method: 'MIXED', amount: 200 }, 'MIXED', 200), true);
});
