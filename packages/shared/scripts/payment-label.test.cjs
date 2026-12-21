const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanPaymentParts,
  isMixedPaymentParts,
  mixedPaymentLabel,
  paymentPartsDetail,
  salePaymentLabel,
  shortAmount,
} = require('../dist/payment-label.js');

const mixta = [
  { method: 'CARD', amount: 450 },
  { method: 'CASH', amount: 50 },
];

describe('payment-label', () => {
  it('muestra el monto sin ceros de más', () => {
    assert.equal(shortAmount(50), '$50');
    assert.equal(shortAmount(1250), '$1,250');
    assert.equal(shortAmount(450.5), '$450.50');
    assert.equal(shortAmount(0.1 + 0.2), '$0.30');
    assert.equal(shortAmount(Number.NaN), '$0');
  });

  it('la venta mixta dice Mixto con el efectivo primero', () => {
    assert.equal(paymentPartsDetail(mixta), '$50 efectivo + $450 tarjeta');
    assert.equal(mixedPaymentLabel(mixta), 'Mixto · $50 efectivo + $450 tarjeta');
    assert.equal(isMixedPaymentParts(mixta), true);
  });

  it('una sola parte, vacío o cortesía no es mixta', () => {
    assert.equal(mixedPaymentLabel([{ method: 'CASH', amount: 500 }]), null);
    assert.equal(mixedPaymentLabel([]), null);
    assert.equal(mixedPaymentLabel(undefined), null);
    assert.equal(
      isMixedPaymentParts([
        { method: 'CASH', amount: 10 },
        { method: 'COMP', amount: 10 },
      ]),
      false
    );
    // Dos partes del mismo método no son dos métodos.
    assert.equal(
      isMixedPaymentParts([
        { method: 'cash', amount: 10 },
        { method: 'CASH', amount: 20 },
      ]),
      false
    );
  });

  it('limpia las partes: mayúsculas, sin monto cero y juntas las del mismo método', () => {
    assert.deepEqual(
      cleanPaymentParts([
        { method: 'card', amount: '100.10' },
        { method: '', amount: 10 },
        { method: 'CASH', amount: 0 },
        { method: 'CARD', amount: 0.2 },
        null,
        { method: 'CASH', amount: 'x' },
      ]),
      [
        { method: 'CARD', amount: 100.3 },
        { method: 'CASH', amount: 10 },
      ]
    );
  });

  it('rotula una venta: cortesía, mixta, mixta sin partes, o su método', () => {
    assert.equal(salePaymentLabel({ paymentMethod: 'CASH', isComp: true }), 'Cortesía');
    assert.equal(
      salePaymentLabel({ paymentMethod: 'CASH', paymentParts: mixta }),
      'Mixto · $50 efectivo + $450 tarjeta'
    );
    assert.equal(salePaymentLabel({ paymentMethod: 'MIXED' }), 'Mixto');
    assert.equal(salePaymentLabel({ paymentMethod: 'CASH' }), 'Efectivo');
    assert.equal(
      salePaymentLabel({ paymentMethod: 'CASH', paymentParts: [{ method: 'CASH', amount: 500 }] }),
      'Efectivo'
    );
    assert.equal(salePaymentLabel({ paymentMethod: 'CARD' }), 'Tarjeta');
    assert.equal(salePaymentLabel({ paymentMethod: 'SPEI' }), 'SPEI');
    assert.equal(salePaymentLabel({}), '');
  });

  it('una pantalla puede cambiar el nombre de un método', () => {
    assert.equal(salePaymentLabel({ paymentMethod: 'CARD' }, { CARD: 'Terminal' }), 'Terminal');
    assert.equal(
      salePaymentLabel({ paymentMethod: 'CASH', paymentParts: mixta }, { CARD: 'Terminal' }),
      'Mixto · $50 efectivo + $450 tarjeta'
    );
  });
});
