import { BadRequestException } from '@nestjs/common';
import {
  allocateBuyerTypes,
  readBuyerTypeInput,
  splitLineByBuyerType,
  type BuyerTypeRule,
} from './buyer-types';
import { makeOrderItemPicker } from './order-item-picker';

const nino: BuyerTypeRule = {
  id: 't-nino',
  name: 'Niño',
  discountPercent: 50,
  offerIds: [],
  maxPerOrder: null,
  requiresGeneral: true,
  doorNote: 'Verificar edad',
  isActive: true,
};
const inapam: BuyerTypeRule = {
  id: 't-inapam',
  name: 'INAPAM',
  discountPercent: 30,
  offerIds: ['platea'],
  maxPerOrder: 2,
  requiresGeneral: false,
  doorNote: 'Credencial INAPAM',
  isActive: true,
};
const types = [nino, inapam];

describe('allocateBuyerTypes', () => {
  it('sin tipos todo es general', () => {
    const slots = allocateBuyerTypes([{ offerId: 'platea', quantity: 3 }], undefined, types);
    expect(slots.get('platea')).toEqual([{ buyerType: null, quantity: 3 }]);
  });

  it('reparte general y tipos por zona en el orden del evento', () => {
    const slots = allocateBuyerTypes(
      [{ offerId: 'platea', quantity: 4 }],
      [
        { buyerTypeId: 't-inapam', offerId: 'platea', quantity: 1 },
        { buyerTypeId: 't-nino', offerId: 'platea', quantity: 2 },
      ],
      types
    );
    expect(slots.get('platea')).toEqual([
      { buyerType: null, quantity: 1 },
      { buyerType: nino, quantity: 2 },
      { buyerType: inapam, quantity: 1 },
    ]);
  });

  it('rechaza más tipos que lo apartado, zonas ajenas, máximos y tipos inactivos', () => {
    const lines = [
      { offerId: 'platea', quantity: 2 },
      { offerId: 'general', quantity: 1 },
    ];
    expect(() =>
      allocateBuyerTypes(lines, [{ buyerTypeId: 't-nino', offerId: 'platea', quantity: 3 }], types)
    ).toThrow('apartaste 2');
    expect(() =>
      allocateBuyerTypes(
        lines,
        [{ buyerTypeId: 't-inapam', offerId: 'general', quantity: 1 }],
        types
      )
    ).toThrow('no aplica');
    expect(() =>
      allocateBuyerTypes(
        [{ offerId: 'platea', quantity: 5 }],
        [{ buyerTypeId: 't-inapam', offerId: 'platea', quantity: 3 }],
        types
      )
    ).toThrow('máximo 2');
    expect(() =>
      allocateBuyerTypes(
        lines,
        [{ buyerTypeId: 't-nino', offerId: 'platea', quantity: 1 }],
        [{ ...nino, isActive: false }]
      )
    ).toThrow(BadRequestException);
    expect(() =>
      allocateBuyerTypes(lines, [{ buyerTypeId: 't-nino', offerId: 'vip', quantity: 1 }], types)
    ).toThrow('no está en tu compra');
  });

  it('un niño solo con al menos un general en la compra', () => {
    expect(() =>
      allocateBuyerTypes(
        [{ offerId: 'platea', quantity: 2 }],
        [{ buyerTypeId: 't-nino', offerId: 'platea', quantity: 2 }],
        types
      )
    ).toThrow('al menos un boleto general');
    // El general puede estar en otra zona.
    const ok = allocateBuyerTypes(
      [
        { offerId: 'platea', quantity: 1 },
        { offerId: 'general', quantity: 1 },
      ],
      [{ buyerTypeId: 't-nino', offerId: 'platea', quantity: 1 }],
      types
    );
    expect(ok.get('general')).toEqual([{ buyerType: null, quantity: 1 }]);
  });
});

describe('splitLineByBuyerType', () => {
  // 3 boletos de $1,000: cargo 10 %, IVA 16 % del subtotal.
  const line = { quantity: 3, subtotal: 3000, fees: 300, taxes: 480, total: 3780 };

  it('el tipo baja subtotal, cargo e IVA en la misma proporción', () => {
    const [general, child] = splitLineByBuyerType(line, [
      { buyerType: null, quantity: 2 },
      { buyerType: nino, quantity: 1 },
    ]);
    expect(general).toMatchObject({
      quantity: 2,
      subtotal: 2000,
      fees: 200,
      taxes: 320,
      total: 2520,
    });
    expect(child).toMatchObject({
      quantity: 1,
      subtotal: 500,
      fees: 50,
      taxes: 80,
      total: 630,
      unitPrice: 500,
      discount: 500,
    });
  });

  it('nunca cobra más que la línea cotizada y respeta centavos', () => {
    const odd = { quantity: 3, subtotal: 1000, fees: 100, taxes: 160, total: 1260 };
    const parts = splitLineByBuyerType(odd, [
      { buyerType: null, quantity: 1 },
      { buyerType: { ...inapam, offerIds: [] }, quantity: 2 },
    ]);
    const sum = parts.reduce((a, p) => a + p.total, 0);
    expect(sum).toBeLessThanOrEqual(odd.total);
    for (const p of parts) {
      expect(Math.round(p.subtotal * 100)).toBe(p.subtotal * 100);
      expect(p.total).toBeCloseTo(p.subtotal + p.fees + p.taxes, 2);
    }
    // Sin tipos se reproduce la línea al centavo.
    const plain = splitLineByBuyerType(odd, [{ buyerType: null, quantity: 3 }]);
    expect(plain[0]).toMatchObject({ subtotal: 1000, fees: 100, taxes: 160, total: 1260 });
  });

  it('se suma a la preventa o al código: descuenta sobre el precio ya rebajado (Adam, 29-11)', () => {
    // $1,000 con 20 % de preventa = $800 por boleto; el Niño (50 %) paga $400, no $500 ni $300.
    const rebajada = { quantity: 2, subtotal: 1600, fees: 160, taxes: 256, total: 2016 };
    const [general, child] = splitLineByBuyerType(rebajada, [
      { buyerType: null, quantity: 1 },
      { buyerType: nino, quantity: 1 },
    ]);
    expect(general).toMatchObject({ subtotal: 800, total: 1008 });
    expect(child).toMatchObject({ subtotal: 400, fees: 40, taxes: 64, total: 504, discount: 400 });
  });

  it('el 100 % deja el boleto en cero', () => {
    const [free] = splitLineByBuyerType(
      { quantity: 1, subtotal: 800, fees: 80, taxes: 128, total: 1008 },
      [{ buyerType: { ...nino, discountPercent: 100 }, quantity: 1 }]
    );
    expect(free.total).toBe(0);
  });
});

describe('makeOrderItemPicker', () => {
  it('llena primero la general y luego cada tipo hasta su cantidad', () => {
    const pick = makeOrderItemPicker([
      { id: 'b', offerId: 'platea', quantity: 1, buyerTypeId: 't-nino' },
      { id: 'a', offerId: 'platea', quantity: 2, buyerTypeId: null },
      { id: 'c', offerId: 'vip', quantity: 1, buyerTypeId: null },
    ]);
    expect(['platea', 'platea', 'platea', 'vip'].map((o) => pick(o)?.id)).toEqual([
      'a',
      'a',
      'b',
      'c',
    ]);
    expect(pick('otra')).toBeUndefined();
  });
});

describe('readBuyerTypeInput', () => {
  it('valida lo que manda el admin', () => {
    expect(
      readBuyerTypeInput(
        {
          name: ' INAPAM ',
          discountPercent: 30,
          offerIds: ['z1'],
          maxPerOrder: '2',
          doorNote: 'Credencial',
        },
        ['z1', 'z2'],
        false
      )
    ).toMatchObject({ name: 'INAPAM', discountPercent: 30, offerIds: ['z1'], maxPerOrder: 2 });
    expect(() => readBuyerTypeInput({ name: 'X', discountPercent: 10 }, [], false)).toThrow(
      '2 a 40'
    );
    expect(() => readBuyerTypeInput({ name: 'Niño', discountPercent: 0 }, [], false)).toThrow(
      '1 a 100'
    );
    expect(() =>
      readBuyerTypeInput({ name: 'Niño', discountPercent: 50, offerIds: ['ajena'] }, ['z1'], false)
    ).toThrow('no es de este evento');
    expect(readBuyerTypeInput({ isActive: false }, [], true)).toEqual({ isActive: false });
  });
});
