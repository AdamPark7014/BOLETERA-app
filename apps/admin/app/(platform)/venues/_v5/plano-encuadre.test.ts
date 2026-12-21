import assert from 'node:assert/strict';
import { test } from 'node:test';
import { butacasPorNivel, limitesDeNivel, nivelInicial } from './plano-encuadre.ts';

const butacas = (n: number, x0 = 0, y0 = 0) =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + i, y: y0 + (i % 10) }));

const niveles = [{ id: 'pb' }, { id: 'b1' }, { id: 'b2' }];

test('un plano sin niveles o con un solo nivel abre entero', () => {
  assert.equal(nivelInicial([], [{ seats: butacas(5000) }]), 'ALL');
  assert.equal(nivelInicial(niveles, [{ levelId: 'pb', seats: butacas(5000) }]), 'ALL');
});

test('un plano chico con varios niveles también abre entero', () => {
  const secciones = [
    { levelId: 'pb', seats: butacas(300) },
    { levelId: 'b1', seats: butacas(200) },
  ];
  assert.equal(nivelInicial(niveles, secciones), 'ALL');
});

test('un recinto grande con varios niveles abre en el nivel con más butacas', () => {
  const secciones = [
    { levelId: 'b1', seats: butacas(1500) },
    { levelId: 'pb', seats: butacas(2611) },
    { levelId: 'b2', seats: butacas(1523) },
  ];
  assert.equal(nivelInicial(niveles, secciones), 'pb');
  // Con empate gana el primero de la lista de niveles.
  const empate = [
    { levelId: 'b1', seats: butacas(1000) },
    { levelId: 'pb', seats: butacas(1000) },
  ];
  assert.equal(nivelInicial(niveles, empate), 'pb');
});

test('las butacas sin nivel no cuentan como un nivel más', () => {
  const secciones = [{ seats: butacas(5000) }, { levelId: 'pb', seats: butacas(100) }];
  assert.equal(nivelInicial(niveles, secciones), 'ALL');
  assert.equal(butacasPorNivel(secciones).get(''), 5000);
});

test('los límites de un nivel salen de sus butacas y contornos, con margen y extras', () => {
  const secciones = [
    {
      levelId: 'pb',
      seats: [
        { x: 100, y: 200 },
        { x: 300, y: 260 },
      ],
      shape: {
        points: [
          [90, 190],
          [310, 270],
        ] as [number, number][],
      },
    },
    { levelId: 'b1', seats: [{ x: 9000, y: 9000 }] },
  ];
  assert.deepEqual(limitesDeNivel(secciones, 'pb', 10), {
    minX: 80,
    minY: 180,
    width: 240,
    height: 100,
  });
  assert.deepEqual(limitesDeNivel(secciones, 'pb', 10, [[200, 100]]), {
    minX: 80,
    minY: 90,
    width: 240,
    height: 190,
  });
  assert.equal(limitesDeNivel(secciones, 'nivel-vacio'), null);
});
