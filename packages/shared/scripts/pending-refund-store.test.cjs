const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  PENDING_REFUNDS_KEY,
  readPendingRefunds,
  addPendingRefund,
  resolvePendingRefund,
} = require('../dist/pending-refund-store.js');
const {
  planForConflict,
  retryAfterTotalConfirmed,
  checkoutConflictFromBody,
  pendingRefundFromCancel,
} = require('../dist/checkout-conflict.js');

function memoryStore(initial) {
  const map = new Map(initial ? Object.entries(initial) : []);
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, v),
    map,
  };
}
const NOW = '2026-12-21T17:00:00.000Z';
const refund = (id, createdAt = NOW) =>
  pendingRefundFromCancel(500, 'CARD', 500, 'MXN', id, createdAt);

describe('pending-refund-store', () => {
  it('sobrevive a cerrar la app: otra lectura del mismo almacén la encuentra', () => {
    const store = memoryStore();
    addPendingRefund(store, refund('BT-1'));
    const reopened = { getItem: store.getItem, setItem: store.setItem };
    assert.deepEqual(
      readPendingRefunds(reopened).map((r) => r.id),
      ['BT-1']
    );
  });

  it('no se duplica la misma venta y quedan de la más vieja a la más nueva', () => {
    const store = memoryStore();
    addPendingRefund(store, refund('B', '2026-12-21T18:00:00.000Z'));
    addPendingRefund(store, refund('A', '2026-12-21T17:00:00.000Z'));
    addPendingRefund(store, refund('A', '2026-12-21T19:00:00.000Z'));
    assert.deepEqual(
      readPendingRefunds(store).map((r) => r.id),
      ['A', 'B']
    );
  });

  it('«Ya lo devolví» quita solo esa', () => {
    const store = memoryStore();
    addPendingRefund(store, refund('A'));
    addPendingRefund(store, refund('B', '2026-12-21T18:00:00.000Z'));
    assert.deepEqual(
      resolvePendingRefund(store, 'A').map((r) => r.id),
      ['B']
    );
    assert.deepEqual(
      resolvePendingRefund(store, 'no-existe').map((r) => r.id),
      ['B']
    );
  });

  it('un dato dañado no rompe nada', () => {
    assert.deepEqual(readPendingRefunds(memoryStore({ [PENDING_REFUNDS_KEY]: '{no es json' })), []);
    assert.deepEqual(readPendingRefunds(memoryStore({ [PENDING_REFUNDS_KEY]: '{"a":1}' })), []);
    assert.deepEqual(
      readPendingRefunds(
        memoryStore({ [PENDING_REFUNDS_KEY]: JSON.stringify([{ id: 'x' }, refund('ok')]) })
      ).map((r) => r.id),
      ['ok']
    );
    const broken = {
      getItem: () => {
        throw new Error('sin acceso');
      },
      setItem: () => undefined,
    };
    assert.deepEqual(readPendingRefunds(broken), []);
  });
});

describe('planForConflict', () => {
  const sale = { tender: 'MIXED', expectedTotal: 500, cardAmount: 450, cashReceived: 100 };

  it('total cambiado pregunta; reembolso muestra la pantalla; venta fallida rearma', () => {
    const changed = checkoutConflictFromBody({
      code: 'ORDER_TOTAL_CHANGED',
      expectedTotal: 500,
      total: 575,
    });
    const asked = planForConflict(changed, sale, NOW);
    assert.equal(asked.type, 'ASK_TOTAL');
    assert.equal(asked.prompt.cancelLabel, 'Cancelar y devolver $500.00');

    const refundConflict = checkoutConflictFromBody({
      code: 'SETTLEMENT_REFUND_REQUIRED',
      publicId: 'BT-7',
      refundAmount: 500,
    });
    const shown = planForConflict(refundConflict, sale, NOW);
    assert.equal(shown.type, 'SHOW_REFUND');
    assert.deepEqual([shown.refund.cash, shown.refund.card], [50, 450]);

    const failed = planForConflict(
      { kind: 'ORDER_FAILED', publicId: null, message: null },
      sale,
      NOW
    );
    assert.equal(failed.type, 'RETRY_NEW_SALE');
    assert.equal(failed.terminalAlreadyCharged, true);
    assert.equal(
      planForConflict(
        { kind: 'ORDER_FAILED', publicId: null, message: null },
        { tender: 'CASH', expectedTotal: 80 },
        NOW
      ).terminalAlreadyCharged,
      false
    );
  });
});

describe('retryAfterTotalConfirmed', () => {
  const changed = checkoutConflictFromBody({
    code: 'ORDER_TOTAL_CHANGED',
    expectedTotal: 500,
    total: 575,
  });

  it('efectivo: confirma el total nuevo y el efectivo recibido alcanza', () => {
    assert.deepEqual(
      retryAfterTotalConfirmed({ tender: 'CASH', expectedTotal: 500, cashReceived: 500 }, changed),
      {
        expectedTotal: 575,
        cashDue: 575,
        cashReceived: 575,
        cardAmount: null,
      }
    );
    assert.equal(
      retryAfterTotalConfirmed({ tender: 'CASH', expectedTotal: 500, cashReceived: 1000 }, changed)
        .cashReceived,
      1000
    );
  });

  it('tarjeta: solo cambia el total que se confirma', () => {
    assert.deepEqual(retryAfterTotalConfirmed({ tender: 'CARD', expectedTotal: 500 }, changed), {
      expectedTotal: 575,
      cashDue: null,
      cashReceived: null,
      cardAmount: 575,
    });
  });

  it('mixto: la tarjeta queda y el efectivo sube lo que faltaba', () => {
    assert.deepEqual(
      retryAfterTotalConfirmed(
        { tender: 'MIXED', expectedTotal: 500, cardAmount: 450, cashReceived: 50 },
        changed
      ),
      { expectedTotal: 575, cashDue: 125, cashReceived: 125, cardAmount: 450 }
    );
  });
});
