import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leyendaDePrecios, tonosDelPlano } from './plano.ts';
import { tonosEvento } from './tonos.ts';
import { bandasDeFilas } from '../../components/seatmap/section-shapes.ts';

const o = (id: string, p: number) => ({ id, basePrice: String(p), allInPrice: p });

test('todas al mismo precio: un solo color de «libre»', () => {
  const ofertas = [o('a', 1), o('b', 1), o('c', 1)];
  const t = tonosDelPlano(ofertas, 40);
  assert.equal(t.size, 3);
  assert.equal(new Set(t.values()).size, 1);
  assert.deepEqual(leyendaDePrecios(ofertas, t), [{ precio: 1, color: t.get('a') }]);
});

test('con varios precios manda la rampa de siempre y la leyenda va de caro a barato', () => {
  const ofertas = [o('a', 500), o('b', 900), o('c', 500)];
  const t = tonosDelPlano(ofertas, 40);
  assert.deepEqual(t, tonosEvento(ofertas, 40));
  assert.deepEqual(leyendaDePrecios(ofertas, t), [
    { precio: 900, color: t.get('b') },
    { precio: 500, color: t.get('a') },
  ]);
});

test('sin ofertas o sin precio no hay renglones', () => {
  assert.equal(tonosDelPlano([], 40).size, 0);
  assert.deepEqual(leyendaDePrecios([], new Map()), []);
  assert.deepEqual(leyendaDePrecios([o('a', 0)], new Map([['a', '#fff']])), []);
});

test('el pasillo corta todas las filas por igual, aunque en unas sea de dos pasos y en otras de tres', () => {
  // Cuatro butacas a cada lado; el pasillo central mide 2 pasos en la fila A y 3 en la B.
  const fila = (row: string, y: number, hueco: number) =>
    [0, 1, 2, 3, 3 + hueco, 4 + hueco, 5 + hueco, 6 + hueco].map((i) => ({
      id: `${row}${i}`,
      sectionId: 's',
      row,
      x: i * 28,
      y,
    }));
  const butacas = [...fila('A', 0, 2), ...fila('B', 30, 3)];
  const { lineas } = bandasDeFilas(butacas as never, 28);
  assert.deepEqual(
    lineas.map((l) => l.length),
    [4, 4, 4, 4]
  );
});
