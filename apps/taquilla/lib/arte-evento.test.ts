import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { cartelDe, dibujoDeFuncion } from './arte-evento.ts';

const evento = { id: 'ev-1', title: 'La Gran Noche de Jazz' };
const esDibujo = (url: string) => url.startsWith('data:image/svg+xml');
const svg = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1));

test('el arte propio sale por el mismo origen', () => {
  assert.equal(cartelDe({ ...evento, image: '/media/posters/a.webp' }), '/media/posters/a.webp');
  assert.equal(cartelDe({ ...evento, image: '/media/art/s1/p.jpg' }), '/media/art/s1/p.jpg');
  const artwork = { variants: { card: { clean: { jpg: '/media/art/s1/card-clean.jpg' } } } };
  assert.equal(cartelDe({ ...evento, artwork }), '/media/art/s1/card-clean.jpg?w=320');
  // El recorte `card` manda sobre la imagen suelta.
  assert.equal(
    cartelDe({ ...evento, artwork, image: '/media/posters/a.webp' }),
    '/media/art/s1/card-clean.jpg?w=320'
  );
});

test('sin arte propio hay un dibujo nuestro: nada se pide fuera', () => {
  const ajenas = [
    undefined,
    null,
    '',
    'https://images.unsplash.com/photo-1470229722913?w=1400',
    'https://otro.example/poster.jpg',
    '//otro.example/media/posters/a.webp',
    '/demo/portadas/jazz.jpg',
    'data:image/png;base64,AAAA',
    '/media/posters/../../secreto',
  ];
  for (const image of ajenas) {
    const url = cartelDe({ ...evento, image });
    assert.ok(esDibujo(url), `${image} dio ${url.slice(0, 60)}`);
  }
  const artwork = { variants: { card: { clean: { jpg: 'https://otro.example/c.jpg' } } } };
  assert.ok(esDibujo(cartelDe({ ...evento, artwork })));
});

test('el dibujo lleva las iniciales y no arrastra texto del organizador', () => {
  assert.match(svg(dibujoDeFuncion(evento)), />LG<\/text>/);
  assert.match(svg(dibujoDeFuncion({ id: 'ev-2', title: '«Órbita» 360' })), />Ó3<\/text>/);
  const raro = svg(dibujoDeFuncion({ id: 'ev-3', title: '<<< & "' }));
  assert.match(raro, />·<\/text>/);
  assert.ok(!raro.includes('<<<'));
});

test('la caja no vuelve a pedir fotos de banco', () => {
  const con: string[] = [];
  for (const dir of ['app', 'components', 'lib']) {
    const raiz = new URL(`../${dir}/`, import.meta.url);
    for (const nombre of readdirSync(raiz, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(nombre) || /\.test\.|(^|[\\/])zz-/.test(nombre)) continue;
      const texto = readFileSync(new URL(nombre.replace(/\\/g, '/'), raiz), 'utf8');
      if (/stockImageForCategory|unsplash/i.test(texto)) con.push(`${dir}/${nombre}`);
    }
  }
  assert.deepEqual(con, []);
});
