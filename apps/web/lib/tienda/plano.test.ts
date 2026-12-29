import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leyendaDePrecios, tonosDelPlano } from './plano.ts';
import { nombreDeNivel } from '../zone-family.ts';
import { tonosEvento } from './tonos.ts';
import { bandasDeFilas } from '../../components/seatmap/section-shapes.ts';

const o = (id: string, p: number) => ({ id, basePrice: String(p), allInPrice: p });

test('todas al mismo precio: un solo color de «libre»', () => {
  const ofertas = [o('a', 1), o('b', 1), o('c', 1)];
  const t = tonosDelPlano(ofertas, 40);
  assert.equal(t.size, 3);
  assert.equal(new Set(t.values()).size, 1);
  assert.deepEqual(leyendaDePrecios(ofertas, t), [{ precio: 1, color: t.get('a'), secciones: 3 }]);
});

test('con varios precios manda la rampa de siempre y la leyenda va de caro a barato', () => {
  const ofertas = [o('a', 500), o('b', 900), o('c', 500)];
  const t = tonosDelPlano(ofertas, 40);
  assert.deepEqual(t, tonosEvento(ofertas, 40));
  assert.deepEqual(leyendaDePrecios(ofertas, t), [
    { precio: 900, color: t.get('b'), secciones: 1 },
    { precio: 500, color: t.get('a'), secciones: 2 },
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

test('la orilla de la zona es de una pieza: lados rectos aunque las filas no terminen parejas', () => {
  const butacas = [0, 1, 2, 3].flatMap((f) =>
    [0, 1, 2, 3, 4, 5].map((n) => ({
      id: `${f}-${n}`,
      row: 'ABCD'[f],
      x: n * 28 + (f % 2) * 14,
      y: f * 30,
    }))
  );
  // La fila C viene escrita al revés: las orillas no se deben cruzar.
  const mezcla = [
    ...butacas.filter((b) => b.row !== 'C'),
    ...butacas.filter((b) => b.row === 'C').reverse(),
  ];
  const { contorno } = bandasDeFilas(mezcla as never, 28);
  assert.equal(contorno?.length, 12);
  const area = contorno!.reduce((s, [x, y], i) => {
    const [x2, y2] = contorno![(i + 1) % contorno!.length]!;
    return s + x * y2 - x2 * y;
  }, 0);
  assert.ok(Math.abs(Math.abs(area) / 2 - 140 * 90) < 1500);
});

test('el nivel se llama como sus zonas en la lista de precios', () => {
  assert.equal(nombreDeNivel('Nivel 100', ['Platea 103', 'Platea Preferente 110']), 'Platea');
  assert.equal(nombreDeNivel('Pista', ['Pista General']), 'Pista General');
  assert.equal(nombreDeNivel('Nivel 1', ['Luneta 1', 'Palcos 2']), 'Nivel 1');
  assert.equal(nombreDeNivel('Planta', []), 'Planta');
});
