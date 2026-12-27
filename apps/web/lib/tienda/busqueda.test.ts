import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  artistasHallados,
  consulta,
  hrefCon,
  leerFiltros,
  paginas,
  soloTexto,
} from './busqueda.ts';

test('solo pasan los parámetros conocidos y con forma válida', () => {
  assert.deepEqual(
    leerFiltros({
      q: '  jazz ',
      category: 'music',
      from: '2027-01-01',
      to: 'mañana',
      priceMax: '500x',
      page: '0',
      sale: 'gratis',
      sort: 'price',
      otro: 'x',
    }),
    { q: 'jazz', category: 'MUSIC', from: '2027-01-01', sort: 'price' }
  );
});

test('cambiar un filtro vuelve a la primera página; paginar conserva los filtros', () => {
  const f = { city: 'Puebla', page: '3' };
  assert.equal(hrefCon(f, { category: 'MUSIC' }), '/buscar?category=MUSIC&city=Puebla');
  assert.equal(hrefCon(f, { page: '4' }), '/buscar?city=Puebla&page=4');
  assert.equal(hrefCon(f, { page: '1' }), '/buscar?city=Puebla');
  assert.equal(hrefCon({ city: 'Puebla' }, { city: '' }), '/buscar');
});

test('la consulta al API lleva lo mismo que la dirección', () => {
  assert.equal(
    consulta({ q: 'a b', sale: 'presale' }, { limit: '24' }),
    'q=a+b&sale=presale&limit=24'
  );
});

test('las páginas se resumen con saltos', () => {
  assert.deepEqual(paginas(1, 1), [1]);
  assert.deepEqual(paginas(1, 3), [1, 2, 3]);
  assert.deepEqual(paginas(6, 14), [1, 0, 5, 6, 7, 0, 14]);
});

test('la forma de ver se conserva en la dirección sin volver a la primera página', () => {
  assert.equal(leerFiltros({ vista: 'mapa' }).vista, 'mapa');
  assert.equal(leerFiltros({ vista: 'otra' }).vista, undefined);
  assert.equal(hrefCon({ page: '3' }, { vista: 'lista' }), '/buscar?page=3&vista=lista');
});

test('una fecha que no existe se ignora', () => {
  assert.equal(leerFiltros({ from: '2026-02-31' }).from, undefined);
  assert.equal(leerFiltros({ to: '2027-13-01' }).to, undefined);
  assert.equal(leerFiltros({ from: '2027-02-28' }).from, '2027-02-28');
});

test('los accesos directos salen solo al buscar por texto en la primera página', () => {
  assert.equal(soloTexto({ q: 'rock' }), true);
  assert.equal(soloTexto({ q: 'rock', sort: 'price', vista: 'lista' }), true);
  assert.equal(soloTexto({ q: 'rock', city: 'Puebla' }), false);
  assert.equal(soloTexto({ q: 'rock', page: '2' }), false);
  assert.equal(soloTexto({ category: 'MUSIC' }), false);
});

test('de los artistas sugeridos salen los del catálogo con fechas, en su orden', () => {
  const catalogo = [
    { slug: 'a', upcomingCount: 2 },
    { slug: 'b', upcomingCount: 5 },
    { slug: 'c', upcomingCount: 0 },
  ];
  const pedir = (...slugs: string[]) =>
    artistasHallados(
      slugs.map((slug) => ({ slug })),
      catalogo
    ).map((a) => a.slug);
  assert.deepEqual(pedir('b', 'x', 'c', 'a'), ['b', 'a']);
  assert.deepEqual(artistasHallados(undefined, null), []);
});
