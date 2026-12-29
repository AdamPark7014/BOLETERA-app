import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diasSeguidos, hastaCuando } from './dias-de-venta.ts';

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

test('la gráfica llega hasta hoy, o hasta la función si ya pasó', () => {
  const dia = { key: '2026-12-20', tickets: 2, revenue: 10, orders: 1 };
  assert.equal(diasSeguidos([dia], 60, '2026-12-28').length, 9);
  const ahora = Date.parse('2026-12-28T18:00:00Z');
  assert.equal(hastaCuando('2027-01-08T02:00:00Z', ahora), '2026-12-28');
  assert.equal(hastaCuando('2026-12-22T02:00:00Z', ahora), '2026-12-21');
});
