import {
  isMixedPayment,
  paymentMethodOfOrder,
  paymentSplit,
  readPaymentParts,
} from './payment-parts';

describe('payment-parts · cómo se pagó una orden', () => {
  const mixta = {
    paymentMethod: 'CASH',
    totalAmount: 500,
    posOps: {
      paymentParts: [
        { method: 'CASH', amount: 50 },
        { method: 'CARD', amount: 450 },
      ],
    },
  };

  describe('readPaymentParts', () => {
    it('lee las partes guardadas', () => {
      expect(readPaymentParts(mixta.posOps)).toEqual([
        { method: 'CASH', amount: 50 },
        { method: 'CARD', amount: 450 },
      ]);
    });

    it('sin posOps, con otra cosa o sin partes: vacío', () => {
      for (const v of [
        null,
        undefined,
        'x',
        7,
        [],
        {},
        { paymentParts: 'x' },
        { paymentParts: {} },
      ]) {
        expect(readPaymentParts(v)).toEqual([]);
      }
    });

    it('método en mayúsculas, sin método = efectivo (igual que el corte), juntas las del mismo método', () => {
      expect(
        readPaymentParts({
          paymentParts: [
            { method: ' card ', amount: '100.10' },
            { method: '', amount: 10 },
            { method: 'CASH', amount: 0.05 },
            { method: 'CARD', amount: 0.2 },
          ],
        })
      ).toEqual([
        { method: 'CARD', amount: 100.3 },
        { method: 'CASH', amount: 10.05 },
      ]);
    });

    it('descarta montos en cero, negativos, no numéricos y partes que no son objeto', () => {
      expect(
        readPaymentParts({
          paymentParts: [
            { method: 'CASH', amount: 0 },
            { method: 'CASH', amount: -5 },
            { method: 'CASH', amount: 'abc' },
            { method: 'CASH', amount: null },
            null,
            'CASH',
            { method: 'CARD', amount: 80 },
          ],
        })
      ).toEqual([{ method: 'CARD', amount: 80 }]);
    });
  });

  describe('isMixedPayment', () => {
    it('dos métodos distintos es mixta; uno solo (aunque venga en dos partes) o cortesía, no', () => {
      expect(isMixedPayment(readPaymentParts(mixta.posOps))).toBe(true);
      expect(isMixedPayment([{ method: 'CASH', amount: 10 }])).toBe(false);
      expect(
        isMixedPayment([
          { method: 'CASH', amount: 10 },
          { method: 'COMP', amount: 5 },
        ])
      ).toBe(false);
      expect(isMixedPayment([])).toBe(false);
    });
  });

  describe('paymentSplit', () => {
    it('la mixta se reparte por sus partes', () => {
      expect(paymentSplit(mixta)).toEqual([
        { method: 'CASH', amount: 50 },
        { method: 'CARD', amount: 450 },
      ]);
    });

    it('una orden sin partes es una sola parte con todo el total y su método', () => {
      expect(paymentSplit({ paymentMethod: 'card', totalAmount: '300.50', posOps: null })).toEqual([
        { method: 'CARD', amount: 300.5 },
      ]);
      expect(paymentSplit({ paymentMethod: 'SPEI', totalAmount: 1200 })).toEqual([
        { method: 'SPEI', amount: 1200 },
      ]);
    });

    it('cortesía o total en cero: ninguna parte', () => {
      expect(
        paymentSplit({ paymentMethod: 'CASH', totalAmount: 0, posOps: { isComp: true } })
      ).toEqual([]);
      expect(paymentSplit({ paymentMethod: 'CASH', totalAmount: 0 })).toEqual([]);
      expect(
        paymentSplit({ paymentMethod: 'CASH', totalAmount: 100, posOps: { isComp: true } })
      ).toEqual([]);
      expect(paymentSplit({ paymentMethod: 'CASH', totalAmount: 'x' })).toEqual([]);
    });

    it('sin método ni partes no inventa nada', () => {
      expect(paymentSplit({ totalAmount: 100 })).toEqual([]);
    });
  });

  describe('paymentMethodOfOrder', () => {
    it('MIXED si se pagó con dos métodos; si no, el método de la orden tal cual', () => {
      expect(paymentMethodOfOrder(mixta)).toBe('MIXED');
      expect(paymentMethodOfOrder({ paymentMethod: 'CASH', totalAmount: 5, posOps: null })).toBe(
        'CASH'
      );
      expect(
        paymentMethodOfOrder({
          paymentMethod: 'CARD',
          totalAmount: 5,
          posOps: { paymentParts: [{ method: 'CARD', amount: 5 }] },
        })
      ).toBe('CARD');
      expect(paymentMethodOfOrder({})).toBe('');
    });
  });
});
