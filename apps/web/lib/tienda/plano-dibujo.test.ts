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
