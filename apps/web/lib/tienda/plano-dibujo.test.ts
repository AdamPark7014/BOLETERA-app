import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dibujoPlano } from './plano-dibujo.ts';

test('dibujoPlano: butacas, zona de pie y escenario; colores raros no entran', () => {
  const svg = dibujoPlano(
    [
      {
        color: '#B07A4F',
        seats: [
          { x: 0, y: 100 },
          { x: 20, y: 100 },
        ],
      },
      {
        color: '"/><script>',
        seats: [],
        shape: {
          points: [
            [0, 200],
            [100, 200],
            [50, 300],
          ],
        },
      },
    ],
    { x: -50, y: 0, width: 200 }
  );
  assert.match(svg, /<path d="M[^"]+" fill="#B07A4F"\/>/);
  assert.match(svg, /<polygon [^>]*fill="#d9b45a"/);
  assert.match(svg, />Escenario<\/text>/);
  assert.doesNotMatch(svg, /script/);
  assert.equal(dibujoPlano([], null), '');
});

test('dibujoPlano: una zona de pie enseña cada lugar y una pista no dice «Escenario»', () => {
  const zona = {
    id: 'z',
    color: '#B07A4F',
    seats: [],
    shape: {
      points: [
        [0, 200],
        [100, 200],
        [100, 300],
      ],
    },
  };
  const linea: [number, number][] = [
    [0, 210],
    [40, 210],
  ];
  const svg = dibujoPlano(
    [zona],
    { x: 0, y: 0, width: 100, depth: 150, kind: 'field' },
    new Map([['z', { lineas: [linea], paso: 10 }]])
  );
  assert.match(svg, /<path d="M0 210L40 210" [^>]*stroke-dasharray="6.80 3.20"/);
  assert.match(svg, />Pista<\/text>/);
  assert.match(svg, /<rect x="0" y="0" width="100" height="150"/);
});
