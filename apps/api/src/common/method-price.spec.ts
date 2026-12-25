import {
  methodPriceRules,
  methodUnitPrice,
  priceMethodGroup,
  type MethodPriceRules,
} from './method-price';
import { allInPrice } from './pricing-rates';

const rules: MethodPriceRules = { TRANSFER: { percentOff: 4 }, CASH: { percentOff: 10 } };

describe('precio por forma de pago', () => {
  it.each([
    ['CARD', 'CARD'],
    ['APPLE_PAY', 'CARD'],
    ['MIXED', 'CARD'],
    [undefined, 'CARD'],
    ['spei', 'TRANSFER'],
    ['BANK_TRANSFER', 'TRANSFER'],
    ['CASH', 'CASH'],
    ['OXXO', 'CASH'],
  ])('%s usa el precio de %s', (method, group) => {
    expect(priceMethodGroup(method)).toBe(group);
  });

  it('sin reglas todas las formas de pago cuestan lo mismo', () => {
    for (const method of ['CARD', 'SPEI', 'CASH', 'OXXO']) {
      expect(methodUnitPrice(500, method)).toBe(500);
    }
  });

  it('el porcentaje del evento aplica a cualquier zona', () => {
    expect(methodUnitPrice(500, 'CARD', rules)).toBe(500);
    expect(methodUnitPrice(500, 'SPEI', rules)).toBe(480);
    expect(methodUnitPrice(500, 'OXXO', rules)).toBe(450);
    expect(methodUnitPrice(650, 'CASH', rules)).toBe(585);
    expect(methodUnitPrice(333.33, 'CASH', rules)).toBe(300);
  });

  it('el precio propio de la zona le gana al porcentaje', () => {
    expect(methodUnitPrice(1500, 'CASH', { CASH: { percentOff: 10, zonePrice: 1400 } })).toBe(1400);
  });

  const flag = process.env.PRICE_BY_METHOD_ENABLED;
  afterEach(() => {
    if (flag === undefined) delete process.env.PRICE_BY_METHOD_ENABLED;
    else process.env.PRICE_BY_METHOD_ENABLED = flag;
  });

  it('con el interruptor apagado (por omisión) ignora lo guardado', () => {
    for (const value of [undefined, '', 'false', '1']) {
      if (value === undefined) delete process.env.PRICE_BY_METHOD_ENABLED;
      else process.env.PRICE_BY_METHOD_ENABLED = value;
      const saved = methodPriceRules({ cashPercentOff: '10.00' }, { transferPrice: '470.00' });
      expect(methodUnitPrice(500, 'CASH', saved)).toBe(500);
      expect(methodUnitPrice(500, 'SPEI', saved)).toBe(500);
    }
  });

  it('lee las reglas guardadas; sin nada guardado no cambia el precio', () => {
    process.env.PRICE_BY_METHOD_ENABLED = 'true';
    const saved = methodPriceRules({ cashPercentOff: '10.00' }, { transferPrice: '470.00' });
    expect(methodUnitPrice(500, 'CASH', saved)).toBe(450);
    expect(methodUnitPrice(500, 'SPEI', saved)).toBe(470);
    expect(methodUnitPrice(500, 'CASH', methodPriceRules({}, {}))).toBe(500);
  });

  it('nunca cuesta más que con tarjeta, aunque el precio normal baje después', () => {
    expect(methodUnitPrice(1200, 'CASH', { CASH: { zonePrice: 1400 } })).toBe(1200);
  });

  it.each([-5, 0, 100, 150, Number.NaN])(
    'un porcentaje de %s no cambia el precio',
    (percentOff) => {
      expect(methodUnitPrice(500, 'CASH', { CASH: { percentOff } })).toBe(500);
    }
  );

  it.each([-1, 0, Number.NaN])('un precio de zona de %s no regala el boleto', (zonePrice) => {
    expect(methodUnitPrice(500, 'CASH', { CASH: { zonePrice } })).toBe(500);
  });

  it('el total en línea con cargo e IVA coincide con el diseño enseñado', () => {
    const total = (method: string) => allInPrice(methodUnitPrice(500, method, rules));
    expect([total('CARD'), total('SPEI'), total('OXXO')]).toEqual([558, 535.68, 502.2]);
  });
});
