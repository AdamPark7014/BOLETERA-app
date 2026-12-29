import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lugaresDeZonas, type ZonaConCupo } from './lugares-zona.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const anillo = (r0: number, r1: number): [number, number][] => {
  const n = 48;
  const a = Array.from({ length: n + 1 }, (_, i) => 0.01 + ((Math.PI * 2 - 0.02) * i) / n);
  const p = (r: number, t: number): [number, number] => [r * Math.cos(t), r * Math.sin(t)];
  return [...a.map((t) => p(r1, t)), ...[...a].reverse().map((t) => p(r0, t))];
};
const lugares = (z: ReturnType<typeof lugaresDeZonas>[number]) =>
  z.filas.flatMap((f) => f.tramos.flatMap((t) => t.lugares));

const foco = { x: -1000, y: -400, width: 2000, depth: 800 };
const rectas: ZonaConCupo[] = [
  { id: 'atras', points: rect(-1000, 900, 1000, 1300), capacity: 850, levelId: 'alta' },
  { id: 'frente', points: rect(-1000, 500, 1000, 850), capacity: 901, levelId: 'baja' },
  { id: 'enfrente', points: rect(-1000, -850, 1000, -500), capacity: 750, levelId: 'baja' },
];
const alturas = { baja: 44, alta: 60 };

test('dibuja tantos lugares como el cupo, todos dentro de su zona', () => {
  const r = lugaresDeZonas(rectas, foco, alturas);
  assert.deepEqual(
    r.map((z) => [z.id, z.total]),
    [
      ['atras', 850],
      ['frente', 901],
      ['enfrente', 750],
    ]
  );
  for (const [i, z] of r.entries()) {
    const ys = rectas[i]!.points.map((p) => p[1]);
    const ls = lugares(z);
    assert.equal(ls.length, z.total);
    for (const l of ls)
      assert.ok(Math.abs(l.x) <= 1000 && l.y >= Math.min(...ys) && l.y <= Math.max(...ys));
  }
});

test('miran a la pista y la grada de atrás empieza arriba de la de adelante', () => {
  const [atras, frente, enfrente] = lugaresDeZonas(rectas, foco, alturas);
  assert.ok(lugares(frente!)[0]!.fy < -0.99);
  assert.ok(lugares(enfrente!)[0]!.fy > 0.99);
  assert.ok(atras!.filas[0]!.alto > frente!.filas.at(-1)!.alto);
  assert.ok(frente!.filas[1]!.alto > frente!.filas[0]!.alto);
});

test('un anillo alrededor del escenario va en arcos y sin encimar lugares', () => {
  const z: ZonaConCupo[] = [{ id: 'oro', points: anillo(800, 1130), capacity: 1361, levelId: 't' }];
  const [r] = lugaresDeZonas(z, { x: -100, y: -100, width: 200, depth: 200 }, { t: 44 });
  assert.equal(r!.anillo, true);
  assert.equal(r!.total, 1361);
  for (const l of lugares(r!)) {
    const d = Math.hypot(l.x, l.y);
    assert.ok(d > 790 && d < 1131);
    assert.ok(l.x * l.fx + l.y * l.fy < 0);
  }
  for (const f of r!.filas)
    for (const t of f.tramos)
      for (let i = 1; i < t.lugares.length; i++) {
        const [a, b] = [t.lugares[i - 1]!, t.lugares[i]!];
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > r!.paso * 0.95);
      }
});

test('un nivel a ras de piso no lleva escalones; zonas sin cupo o sin contorno se saltan', () => {
  const r = lugaresDeZonas(
    [
      { id: 'pista', points: rect(-500, 500, 500, 900), capacity: 4000 },
      { id: 'cero', points: rect(0, 0, 10, 10), capacity: 0 },
      { id: 'rota', points: [[0, 0]], capacity: 10 },
    ],
    foco
  );
  assert.equal(r.length, 1);
  assert.equal(r[0]!.grada, false);
  assert.equal(r[0]!.total, 4000);
  assert.ok(r[0]!.filas.every((f) => f.alto === 0));
});
