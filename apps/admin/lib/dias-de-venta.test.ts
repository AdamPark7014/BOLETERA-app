import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diasSeguidos } from './dias-de-venta.ts';

const d = (key: string, tickets: number) => ({ key, tickets, revenue: tickets * 10, orders: 1 });

test('los días sin venta también salen, en cero y en orden', () => {
  const dias = diasSeguidos([d('2026-12-30', 3), d('2026-12-27', 5)]);
  assert.deepEqual(
    dias.map((x) => [x.key, x.tickets]),
    [
      ['2026-12-27', 5],
      ['2026-12-28', 0],
      ['2026-12-29', 0],
      ['2026-12-30', 3],
    ]
  );
});

test('con una venta vieja se quedan los últimos días, no toda la historia', () => {
  const dias = diasSeguidos([d('2026-01-01', 9), d('2026-12-30', 3)], 60);
  assert.equal(dias.length, 60);
  assert.equal(dias.at(-1)?.tickets, 3);
  assert.deepEqual(diasSeguidos([]), []);
});
