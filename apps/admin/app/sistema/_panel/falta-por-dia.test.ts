import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faltaPorDia } from './falta-por-dia.ts';

const AHORA = Date.parse('2026-12-29T18:00:00Z');
const caso = (startsAt: string, available: number, daily: [string, number][]) => ({
  event: { startsAt },
  totals: { available, sold: 64, capacity: 64 + available },
  daily: daily.map(([day, tickets]) => ({ day, tickets, orders: 1, revenue: 0 })),
});

test('reparte lo que falta entre los días y promedia los últimos siete', () => {
  const r = faltaPorDia(
    caso('2027-01-09T02:00:00Z', 105, [
      ['2026-12-20', 50],
      ['2026-12-23', 7],
      ['2026-12-29', 7],
    ]),
    AHORA
  );
  assert.deepEqual(r, { dias: 10, porDia: 11, ritmo: 2, llegas: 84 });
});

test('el mismo día no divide entre cero', () => {
  assert.equal(faltaPorDia(caso('2026-12-30T02:00:00Z', 40, []), AHORA)?.porDia, 40);
});

test('agotado o ya empezado no pide vender', () => {
  assert.equal(faltaPorDia(caso('2027-01-09T02:00:00Z', 0, []), AHORA), null);
  assert.equal(faltaPorDia(caso('2026-12-29T17:00:00Z', 5, []), AHORA), null);
});
