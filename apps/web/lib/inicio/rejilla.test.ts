import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ocultoEn, planRejilla, rejillaSemana } from './rejilla.ts';

test('seis carteles en pantalla ancha son 3 + 3, no 4 + 2', () => {
  assert.deepEqual(planRejilla(6, 'ancha'), { visibles: 6, columnas: 3 });
});

test('ocho son 4 + 4 en ancha, 3 + 3 en media y 2 + 2 + 2 + 2 en tableta', () => {
  assert.deepEqual(planRejilla(8, 'ancha'), { visibles: 8, columnas: 4 });
  assert.deepEqual(planRejilla(8, 'media'), { visibles: 6, columnas: 3 });
  assert.deepEqual(planRejilla(8, 'tableta'), { visibles: 8, columnas: 2 });
});

test('cinco dejan uno fuera para que la última fila salga completa', () => {
  assert.deepEqual(planRejilla(5, 'ancha'), { visibles: 4, columnas: 4 });
  assert.deepEqual(planRejilla(5, 'media'), { visibles: 4, columnas: 2 });
  assert.deepEqual(planRejilla(5, 'tableta'), { visibles: 4, columnas: 2 });
});

test('con menos carteles que columnas, una fila con todos', () => {
  for (const clase of ['ancha', 'media', 'tableta'] as const) {
    assert.deepEqual(planRejilla(1, clase), { visibles: 1, columnas: 1 });
  }
  assert.deepEqual(planRejilla(2, 'media'), { visibles: 2, columnas: 2 });
  assert.deepEqual(planRejilla(3, 'media'), { visibles: 3, columnas: 3 });
  assert.deepEqual(planRejilla(3, 'tableta'), { visibles: 2, columnas: 2 });
});

test('nunca hay huecos: los visibles son múltiplo de las columnas o caben en una fila', () => {
  for (let n = 1; n <= 12; n++) {
    for (const clase of ['ancha', 'media', 'tableta'] as const) {
      const { visibles, columnas } = planRejilla(n, clase);
      assert.ok(visibles >= 1 && visibles <= n);
      assert.equal(visibles % columnas, 0, `n=${n} ${clase}`);
    }
  }
});

test('ocultoEn marca en qué pantallas sobra cada cartel', () => {
  const r = rejillaSemana(5);
  assert.equal(ocultoEn(0, r), '');
  assert.equal(ocultoEn(3, r), '');
  assert.equal(ocultoEn(4, r), 'amt');
  assert.equal(ocultoEn(0, rejillaSemana(3)), '');
  assert.equal(ocultoEn(2, rejillaSemana(3)), 't');
});
