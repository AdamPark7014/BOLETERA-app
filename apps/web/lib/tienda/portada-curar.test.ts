import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aptosParaPortada,
  artistasEnGira,
  elegidos,
  sinCara,
  sinRepetir,
} from './portada-curar.ts';

const ev = (slug: string, title: string, startsAt: string) => ({ slug, title, startsAt });

test('elegidos: en el orden pedido, la función más próxima y un espectáculo una vez', () => {
  const eventos = [
    ev('muestra-valentina-mty-20270301', 'Valentina · Gira', '2027-03-01'),
    ev('muestra-valentina-pue-20270212', 'Valentina · Gira', '2027-02-12'),
    ev('muestra-cuarzo-pue-20270110', 'DJ Cuarzo · En Vivo', '2027-01-10'),
    ev('otro-20261226', 'Otro', '2026-12-26'),
  ];
  const r = elegidos(eventos, [
    'muestra-valentina-',
    'muestra-valentina-',
    'muestra-cuarzo-',
    'x-',
  ]);
  assert.deepEqual(
    r.map((e) => e.slug),
    ['muestra-valentina-pue-20270212', 'muestra-cuarzo-pue-20270110']
  );
});

test('artistasEnGira: solo música y comedia, con fechas, los de más fechas primero', () => {
  const a = (name: string, genre: string, upcomingCount: number) => ({
    slug: name,
    name,
    genre,
    upcomingCount,
  });
  const r = artistasEnGira(
    [
      a('Circo', 'Circo', 9),
      a('Obra', 'Drama', 8),
      a('Banda', 'Rock', 2),
      a('Cantante', 'Pop', 5),
      a('Sin fechas', 'Pop', 0),
      a('Comediante', 'Stand-up', 1),
    ],
    [
      { clave: 'MUSIC', generos: ['Pop', 'Rock'] },
      { clave: 'COMEDY', generos: ['Stand-up', 'Improvisación'] },
      { clave: 'THEATER', generos: ['Drama'] },
    ]
  );
  assert.deepEqual(
    r.map((x) => x.name),
    ['Cantante', 'Banda', 'Comediante']
  );
});

test('sinRepetir: quita la foto ya usada y completa solo hasta el mínimo', () => {
  const foto = (src: string) => ({ tipo: 'legado' as const, src });
  const lista = [
    { id: 'a', titulo: 'Carpa · uno', foto: foto('/carpa.jpg') },
    { id: 'b', titulo: 'Otra', foto: foto('/carpa.jpg') },
    { id: 'c', titulo: 'Nueva', foto: foto('/nueva.jpg') },
    { id: 'd', titulo: 'Carpa · dos', foto: foto('/distinta.jpg') },
  ];
  const usadas = new Set<string>();
  assert.deepEqual(
    sinRepetir(lista, (x) => x, usadas, 1).map((x) => x.id),
    ['a', 'c']
  );
  assert.deepEqual(
    sinRepetir(lista, (x) => x, usadas, 1).map((x) => x.id),
    ['a']
  );
});

test('la foto grande: solo lo apto y nunca una cara que se reconoce', () => {
  const con = (slug: string, apta?: boolean, cara?: boolean) => ({
    slug,
    artwork: apta === undefined ? {} : { aptaPortada: apta, personaReconocible: cara },
  });
  // Sin marcas (el API todavía no las manda) no se filtra nada.
  assert.equal(aptosParaPortada([con('muestra-a'), con('muestra-b')]), null);
  const r = aptosParaPortada([
    con('muestra-a', true),
    con('muestra-b', false),
    con('muestra-c', true, true),
    con('muestra-d'),
    con('de-un-promotor'),
  ]);
  assert.deepEqual(
    r!.map((e) => e.slug),
    ['muestra-a', 'de-un-promotor']
  );
  const arte = (personaReconocible: boolean) => ({
    tipo: 'arte' as const,
    arte: { version: 1 as const, id: 'x', eventHue: 38, variants: {}, personaReconocible },
  });
  assert.equal(sinCara(arte(true)).tipo, 'ninguna');
  assert.equal(sinCara(arte(false)).tipo, 'arte');
});
