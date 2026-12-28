// Planos solo de pie: los puntos de medida del visor (sin navegador). node --test apps/mobile-native/visor3d/pruebas/
import test from 'node:test';
import assert from 'node:assert/strict';
import { anclasDePistas, pasoDePistas } from '../../../../packages/venue-3d/src/anclasPista.ts';

const cuadro = (id, x, y, w, h, capacity) => ({
  id,
  capacity,
  points: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ],
});

test('a escala la gente mide lo de una butaca; un croquis chico la encoge hasta que quepa', () => {
  assert.equal(pasoDePistas([cuadro('a', 0, 0, 2000, 2000, 2000)]), 22);
  const chico = pasoDePistas([cuadro('a', 0, 0, 700, 500, 18000)]);
  assert.ok(chico > 2 && chico < 6, String(chico));
  assert.equal(pasoDePistas([]), 22);
});

test('los puntos caen sobre el contorno, llegan a las esquinas y van en parejas a un paso', () => {
  const zona = cuadro('a', 100, 50, 2000, 1000, 1000);
  const anclas = anclasDePistas([zona]);
  assert.equal(anclas.length, 4 * 12);
  assert.equal(new Set(anclas.map((a) => a.id)).size, anclas.length);
  const xs = anclas.map((a) => a.x);
  const ys = anclas.map((a) => a.y);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [100, 2100]);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [50, 1050]);
  for (let i = 0; i < anclas.length; i += 2)
    assert.ok(
      Math.abs(Math.hypot(anclas[i].x - anclas[i + 1].x, anclas[i].y - anclas[i + 1].y) - 22) < 1e-6
    );
});

test('un contorno roto no rompe el plano', () => {
  assert.deepEqual(
    anclasDePistas([
      {
        id: 'x',
        capacity: 10,
        points: [
          [0, 0],
          [NaN, 1],
          [2, 2],
        ],
      },
      { id: 'y', capacity: 10, points: [[0, 0]] },
    ]),
    []
  );
});
