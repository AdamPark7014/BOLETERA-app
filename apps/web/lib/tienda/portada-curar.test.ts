import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aptaParaAnuncio,
  aptoAlFrente,
  artistasEnGira,
  elegidos,
  fotoDeAnuncio,
  fotoGrandeEscogida,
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

test('la foto grande y los anuncios: solo «no apta» o una cara reconocible sacan un arte', () => {
  const arte = (marcas: { aptaPortada?: boolean; personaReconocible?: boolean }) => ({
    version: 1 as const,
    id: 'x',
    eventHue: 38,
    variants: {},
    ...marcas,
  });
  // Un arte sin llaves (el de un promotor real) no se excluye.
  assert.equal(aptaParaAnuncio(arte({})), true);
  assert.equal(aptaParaAnuncio(undefined), true);
  assert.equal(aptaParaAnuncio(arte({ aptaPortada: true, personaReconocible: false })), true);
  assert.equal(aptaParaAnuncio(arte({ aptaPortada: false })), false);
  assert.equal(aptaParaAnuncio(arte({ personaReconocible: true })), false);
  assert.equal(aptaParaAnuncio(arte({ aptaPortada: true, personaReconocible: true })), false);
  const sinLlaves = { tipo: 'arte' as const, arte: arte({}) };
  assert.equal(fotoDeAnuncio(sinLlaves), sinLlaves);
  assert.equal(fotoDeAnuncio({ tipo: 'arte', arte: arte({ aptaPortada: false }) }).tipo, 'ninguna');
});

test('fotoGrandeEscogida: la marcada va primero, las que no traen marcas se quedan y la no apta sale', () => {
  const con = (slug: string, marcas: object) => ({
    ...ev(slug, slug, '2027-01-01'),
    artwork: marcas,
  });
  const eventos = [
    con('uno', {}),
    con('dos', {}),
    con('mala', { aptaPortada: false }),
    con('tres', {}),
    con('muestra', { aptaPortada: true }),
  ];
  const r = fotoGrandeEscogida(eventos, [], ['uno', 'dos', 'mala', 'tres']);
  assert.deepEqual(
    r.map((e) => e.slug),
    ['muestra', 'uno', 'dos', 'tres']
  );
});

test('aptoAlFrente: pasa adelante la primera foto que puede ir; si ninguna, cartel de nombre', () => {
  const foto = (aptaPortada: boolean) => ({
    tipo: 'arte' as const,
    arte: { version: 1 as const, id: 'x', eventHue: 38, variants: {}, aptaPortada },
  });
  const a = { n: 'a', foto: foto(false) };
  const b = { n: 'b', foto: foto(true) };
  assert.deepEqual(
    aptoAlFrente([a, b]).map((x) => x.n),
    ['b', 'a']
  );
  assert.equal(aptoAlFrente([a])[0]!.foto.tipo, 'ninguna');
  assert.deepEqual(aptoAlFrente([]), []);
});

test('una tarjeta por gira y nada repetido entre secciones', async () => {
  const { unaPorGira } = await import('./portada-curar.ts');
  const e = (title: string, dia: number) => ({ title, dia });
  const vistas = new Set<string>();
  const primera = unaPorGira(
    [e('Mateo', 1), e('Neón', 2), e('mateo ', 3), e('Sonora', 4)],
    vistas,
    2
  );
  assert.deepEqual(
    primera.map((x) => x.dia),
    [1, 2]
  );
  // «Sonora» no cupo arriba, así que todavía puede salir abajo; «Mateo» ya no.
  assert.deepEqual(
    unaPorGira([e('Mateo', 5), e('Sonora', 6)], vistas, 8).map((x) => x.dia),
    [6]
  );
  // Con menos del mínimo no hay sección, y sus títulos no se gastan.
  assert.deepEqual(unaPorGira([e('Coral', 7)], vistas, 8, 3), []);
  assert.equal(vistas.has('coral'), false);
});

test('aptoAlFrente: el que ya sale en la foto grande cede el lugar; si no hay otro, se queda', () => {
  const foto = {
    tipo: 'arte' as const,
    arte: { version: 1 as const, id: 'x', eventHue: 38, variants: {}, aptaPortada: true },
  };
  const a = { titulo: 'DJ Cuarzo · Cuarzo en Vivo', foto };
  const b = { titulo: 'Circo Lumbre · Gran Carpa', foto };
  assert.deepEqual(aptoAlFrente([a, b], ['DJ Cuarzo · Otra gira']), [b, a]);
  assert.deepEqual(aptoAlFrente([a], ['DJ Cuarzo · Otra gira']), [a]);
  assert.deepEqual(aptoAlFrente([a, b]), [a, b]);
  // Una imagen vieja sin marcas no le gana al arte repetido.
  const vieja = { titulo: 'Gala', foto: { tipo: 'legado' as const, src: '/x.webp' } };
  assert.equal(aptoAlFrente([a, vieja], ['DJ Cuarzo'])[0], a);
});
