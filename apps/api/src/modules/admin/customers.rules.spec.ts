import { BadRequestException } from '@nestjs/common';
import {
  resolveCustomersWindow,
  riskOf,
  segmentOf,
  vipThresholdCents,
  type CustomerAgg,
} from './customers.rules';

/** 21 de diciembre de 2026, 06:00 en México. */
const NOW = new Date('2026-12-21T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 24 * 60 * 60 * 1000);
const row = (orders: number, spendCents: number, idleDays: number) =>
  ({ orders, spendCents, lastAt: daysAgo(idleDays) }) as Pick<
    CustomerAgg,
    'orders' | 'spendCents' | 'lastAt'
  >;

describe('Clientes · ventana', () => {
  it('30 días por omisión y solo 30, 90 o 365', () => {
    expect(resolveCustomersWindow(undefined, NOW).days).toBe(30);
    expect(resolveCustomersWindow('365', NOW).days).toBe(365);
    expect(() => resolveCustomersWindow('7', NOW)).toThrow(BadRequestException);
    expect(() => resolveCustomersWindow('abc', NOW)).toThrow(BadRequestException);
  });

  it('empieza a las 00:00 de México del primer día (la misma ventana que Reportes)', () => {
    expect(resolveCustomersWindow('30', NOW).start.toISOString()).toBe('2026-11-22T06:00:00.000Z');
    expect(resolveCustomersWindow('30', NOW).end).toBe(NOW);
  });
});

describe('Clientes · segmentos', () => {
  const vip = vipThresholdCents([
    ...Array.from({ length: 9 }, (_, i) => ({ orders: 2, spendCents: 100_00 * (i + 1) })),
    { orders: 5, spendCents: 900_00 },
    { orders: 1, spendCents: 99_999_00 }, // una sola compra no cuenta para el umbral
  ]);

  it('el VIP es el decil superior de gasto entre quienes compraron dos veces o más', () => {
    expect(vip).toBe(900_00);
    expect(vipThresholdCents([{ orders: 1, spendCents: 500 }])).toBe(0);
  });

  it('cada cliente cae en un solo segmento y la recencia manda sobre el gasto', () => {
    expect(segmentOf(row(9, 900_00, 3), NOW, vip)).toBe('vip');
    expect(segmentOf(row(9, 900_00, 100), NOW, vip)).toBe('lapsing');
    expect(segmentOf(row(9, 900_00, 200), NOW, vip)).toBe('inactive');
    expect(segmentOf(row(3, 300_00, 10), NOW, vip)).toBe('repeat');
    expect(segmentOf(row(1, 500_00, 10), NOW, vip)).toBe('new');
    expect(segmentOf(row(1, 500_00, 89), NOW, vip)).toBe('new');
    expect(segmentOf(row(1, 500_00, 90), NOW, vip)).toBe('lapsing');
    expect(segmentOf(row(1, 500_00, 180), NOW, vip)).toBe('inactive');
  });

  it('sin nadie que compre dos veces no hay VIP', () => {
    expect(segmentOf(row(2, 1_000_00, 5), NOW, 0)).toBe('repeat');
  });

  it('podrían no volver: solo quien ya compró 2 veces o más y se enfrió; alto con 3 o más', () => {
    expect(riskOf({ orders: 3 }, 'lapsing')).toBe('high');
    expect(riskOf({ orders: 2 }, 'lapsing')).toBe('medium');
    expect(riskOf({ orders: 1 }, 'lapsing')).toBeNull();
    expect(riskOf({ orders: 5 }, 'repeat')).toBeNull();
    expect(riskOf({ orders: 5 }, 'inactive')).toBeNull();
  });
});
