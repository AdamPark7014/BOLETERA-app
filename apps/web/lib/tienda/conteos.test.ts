import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conConteos, recintosContados } from './conteos.ts';

test('la portada usa las cuentas de la búsqueda y conserva lo que la búsqueda no trae', () => {
  const p = {
    categorias: [{ clave: 'MUSIC', cuenta: 119 }],
    ciudades: [
      { nombre: 'Puebla', cuenta: 68 },
      { nombre: 'Oaxaca', cuenta: 3 },
    ],
    recintos: [{ slug: 'teatro', eventos: 5 }],
  };
  const r = conConteos(p, {
    categories: [{ key: 'MUSIC', count: 98 }],
    cities: [{ name: 'Puebla', count: 42 }],
    venues: [{ slug: 'teatro', count: 4 }],
  });
  assert.equal(r.categorias[0]!.cuenta, 98);
  assert.deepEqual(
    r.ciudades.map((c) => c.cuenta),
    [42, 3]
  );
  assert.equal(r.recintos[0]!.eventos, 4);
  assert.equal(conConteos(p, null), p);
});

test('los recintos toman su cuenta de la búsqueda', () => {
  assert.deepEqual(
    recintosContados([{ slug: 'a', eventCount: 7 }, { slug: 'b' }], {
      venues: [{ slug: 'a', count: 5 }],
    }),
    [
      { slug: 'a', eventCount: 5 },
      { slug: 'b', eventCount: undefined },
    ]
  );
});

test('con ciudad elegida, una categoría sin nada ahí no enseña la cuenta del país', () => {
  const p = {
    categorias: [
      { clave: 'MUSIC', cuenta: 119 },
      { clave: 'THEATER', cuenta: 12 },
    ],
    ciudades: [],
    recintos: [],
  };
  const r = conConteos(p, { categories: [{ key: 'MUSIC', count: 3 }] }, true);
  assert.deepEqual(r.categorias, [{ clave: 'MUSIC', cuenta: 3 }]);
});
