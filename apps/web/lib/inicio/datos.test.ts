import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  armarInicio,
  armarMarco,
  categoriaEnTitulo,
  disponibilidadDe,
  elegirDestacados,
  membresiaDe,
  partirTitulo,
  precioDe,
  zonasDe,
} from './datos.ts';
import type { ArteLite, EventoInicio, Faceta, OfertaInicio } from './tipos.ts';

const AHORA = new Date('2026-12-21T18:00:00Z');

const oferta = (nombre: string, precio: number, libres: number | null = 50): OfertaInicio => ({
  name: nombre,
  allInPrice: precio,
  remainingQuantity: libres,
  isAvailable: libres !== 0,
});

const evento = (n: number, extra: Partial<EventoInicio> = {}): EventoInicio => ({
  id: `e${n}`,
  slug: `evento-${n}`,
  title: `Evento ${n}`,
  startsAt: new Date(AHORA.getTime() + n * 86_400_000).toISOString(),
  category: 'MUSIC',
  image: `/demo/portadas/e${n}.jpg`,
  minPriceAllIn: 500 + n,
  venue: { name: `Recinto ${n}`, city: n % 2 ? 'Puebla' : 'Monterrey' },
  offers: [oferta('Platea', 900), oferta('Balcón', 500)],
  ...extra,
});

const arte = (hue = 212): ArteLite => ({
  version: 1,
  id: 'a',
  eventHue: hue,
  credit: 'Foto: alguien · CC BY 2.0',
  variants: {
    web: {
      ratio: '16:9',
      mode: 'recorte',
      clean: {
        name: 'web',
        width: 1920,
        height: 1080,
        focal: { x: 0.7, y: 0.3 },
        jpg: '/media/art/a/web.jpg',
        webp: '/media/art/a/web.webp',
        avif: '/media/art/a/web.avif',
        widths: [480, 960],
      },
    },
  },
});

const facetas: Faceta = {
  cities: [
    { name: 'Puebla', count: 5 },
    { name: 'Monterrey', count: 3 },
  ],
  categories: [
    { key: 'MUSIC', count: 5 },
    { key: 'COMEDY', count: 2 },
  ],
};

const armar = (eventos: EventoInicio[] | null, extra = {}) =>
  armarInicio({
    eventos,
    facetas,
    planes: [],
    ciudad: null,
    consulta: null,
    ahora: AHORA,
    ...extra,
  });

// ------------------------------------------------------------------ título

test('la categoría que ya está en el título no se repite', () => {
  assert.equal(categoriaEnTitulo('Comedia', 'Comedia Abierta'), true);
  assert.equal(
    categoriaEnTitulo('Comedia · Stand-up', 'Noche de Comedia en el Metropolitano'),
    true
  );
  assert.equal(categoriaEnTitulo('Festivales', 'Festival de Verano MTY'), true);
  assert.equal(categoriaEnTitulo('Teatro', 'Obra clásica — Teatro Degollado'), true);
  assert.equal(categoriaEnTitulo('Música', 'Gran Gala Sinfónica'), false);
  assert.equal(categoriaEnTitulo('Festival', 'Open Air Fest'), false);
  // El género que va después del « · » no cuenta: solo la categoría.
  assert.equal(categoriaEnTitulo('Música · Rock', 'Rock en tu idioma'), false);
  assert.equal(categoriaEnTitulo('', 'Cualquier cosa'), false);
});

test('el título se parte en nombre chico, palabra grande y subtítulo', () => {
  assert.deepEqual(partirTitulo('Daniel Boaventura · En Casa Tour'), {
    primero: 'Daniel',
    grande: 'Boaventura',
    sub: 'En Casa Tour',
    largo: 'normal',
  });
  assert.deepEqual(partirTitulo('Noche de Jazz'), {
    primero: 'Noche de',
    grande: 'Jazz',
    sub: '',
    largo: 'normal',
  });
});

test('un título que termina en año o es una sola palabra no inventa apellido', () => {
  const a = partirTitulo('Gira Estelar 2027');
  assert.equal(a.grande, 'Estelar 2027');
  assert.equal(a.primero, 'Gira');
  const b = partirTitulo('Cascanueces');
  assert.deepEqual([b.primero, b.grande], ['', 'Cascanueces']);
});

test('un título larguísimo baja de escala en vez de cortarse', () => {
  const t = partirTitulo(
    'Gran Festival Internacional de Música, Danza y Artes Escénicas — Noche de Gala Benéfica por la Cultura 2027'
  );
  assert.equal(t.largo, 'enorme');
  assert.ok(t.sub.length > 0);
  assert.equal(partirTitulo('').grande, '');
});

// ------------------------------------------------------------------ piezas

test('disponibilidad: agotado, pocos, suficientes y desconocida', () => {
  assert.deepEqual(disponibilidadDe([oferta('A', 100, 0)]), { tipo: 'agotado' });
  assert.deepEqual(disponibilidadDe([oferta('A', 100, 30), oferta('B', 100, 20)]), {
    tipo: 'pocos',
    restante: 50,
  });
  assert.deepEqual(disponibilidadDe([oferta('A', 100, 500)]), { tipo: 'ok', restante: 500 });
  assert.equal(disponibilidadDe([oferta('A', 100, null)]), null);
  assert.equal(disponibilidadDe([]), null);
  assert.equal(disponibilidadDe(undefined), null);
});

test('el precio final manda sobre el base y un precio de cero se omite', () => {
  assert.equal(precioDe({ minPriceAllIn: 669.6, minPrice: 500 }), 669.6);
  assert.equal(precioDe({ minPriceAllIn: null, minPrice: '390.6' }), 390.6);
  assert.equal(precioDe({ minPriceAllIn: 0, minPrice: 0 }), null);
  assert.equal(precioDe({ minPriceAllIn: null, minPrice: null }), null);
});

test('zonas: familias con su precio más bajo, de la más cara a la más barata, máximo cuatro', () => {
  const ev = evento(1, {
    offers: [
      oferta('Platea 101', 1200),
      oferta('Platea 102', 1100),
      oferta('Balcón 201', 600, 10),
      oferta('General', 300, 0),
    ],
  });
  const z = zonasDe(ev);
  assert.deepEqual(
    z.map((x) => [x.nombre, x.precio, x.libres, x.rango]),
    [
      ['Platea', 1100, 100, 0],
      ['Balcón', 600, 10, 1],
    ]
  );
  const muchas = evento(2, {
    offers: ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => oferta(n, 1000 - i * 100)),
  });
  assert.equal(zonasDe(muchas).length, 4);
});

test('destacados: sin repetir título, con arte primero y lo agotado solo si no hay más', () => {
  const lista = [
    evento(1, { artwork: null }),
    evento(2, { artwork: arte(), title: 'Con arte' }),
    evento(3, { title: 'Con arte' }),
    evento(4, { offers: [oferta('A', 100, 0)] }),
  ];
  const e = elegirDestacados(lista);
  assert.equal(e[0]!.id, 'e2');
  assert.equal(e.filter((x) => x.title === 'Con arte').length, 1);
  assert.ok(!e.some((x) => x.id === 'e4'));
  const todosAgotados = elegirDestacados([evento(1, { offers: [oferta('A', 100, 0)] })]);
  assert.equal(todosAgotados.length, 1);
});

// ------------------------------------------------------------------ la página entera

test('error: la cartelera no respondió', () => {
  const d = armar(null);
  assert.equal(d.estado, 'error');
  assert.equal(d.destacados.length, 0);
  assert.equal(d.ciudades.length, 2, 'las ciudades de las facetas se conservan');
});

test('vacío: sin eventos vigentes no se inventa nada', () => {
  const d = armar([]);
  assert.equal(d.estado, 'vacio');
  assert.equal(d.semana.eventos.length, 0);
  assert.equal(d.recinto, null);
  assert.equal(d.proximos, null);
  assert.deepEqual(d.categorias, []);
  const pasado = armar([evento(-30)]);
  assert.equal(pasado.estado, 'vacio', 'un evento que ya pasó no cuenta');
});

test('un solo evento: héroe y «esta semana» o «próximos», y lo demás se omite', () => {
  const d = armar([evento(2, { artwork: arte() })]);
  assert.equal(d.estado, 'ok');
  assert.equal(d.destacados.length, 1);
  assert.equal(d.destacados[0]!.credito, 'Foto: alguien · CC BY 2.0');
  assert.equal(d.destacados[0]!.tono.h, 212);
  assert.equal(d.semana.modo, 'semana');
  assert.equal(d.semana.eventos.length, 1);
  assert.deepEqual(d.semana.dias, [], 'con un solo día no hay chips');
  assert.equal(d.proximos, null);
  assert.deepEqual(d.categorias, [], 'una sola categoría no es un mosaico');
});

test('«esta semana» sin eventos enseña lo que sigue y se llama «próximos»', () => {
  const d = armar([evento(20), evento(21), evento(22)]);
  assert.equal(d.semana.modo, 'proximos');
  assert.equal(d.semana.eventos.length, 3);
});

test('cincuenta eventos: cada sección respeta su tope', () => {
  const lista = Array.from({ length: 50 }, (_, i) =>
    evento(i + 1, { title: `Título ${i + 1}`, category: i % 3 ? 'MUSIC' : 'COMEDY' })
  );
  const d = armar(lista);
  assert.ok(d.destacados.length <= 5);
  assert.ok(d.semana.eventos.length <= 8);
  assert.equal(d.semana.total, 7);
  assert.ok(d.proximos && d.proximos.filas.length <= 6);
  assert.ok(d.categorias.length >= 2 && d.categorias.length <= 6);
  const ids = new Set(d.semana.eventos.map((c) => c.id));
  assert.ok(
    d.proximos!.filas.every((f) => !ids.has(f.id)),
    'lo de la semana no se repite abajo'
  );
});

test('agotado: sin precio, con etiqueta y el botón lleva a la ficha', () => {
  const d = armar([evento(2, { offers: [oferta('A', 500, 0)] })]);
  const h = d.destacados[0]!;
  assert.equal(h.agotado, true);
  assert.equal(h.precio, null);
  assert.equal(h.href, '/events/evento-2');
  assert.equal(h.hrefRecinto, null);
  assert.equal(d.semana.eventos[0]!.estado?.tipo, 'agotado');
});

test('sin precio: el evento sale sin «Desde»', () => {
  const d = armar([evento(2, { minPriceAllIn: null, minPrice: null })]);
  assert.equal(d.destacados[0]!.precio, null);
  assert.equal(d.semana.eventos[0]!.precio, null);
});

test('sin arte ni imagen: el cartel cae al color del evento, no truena', () => {
  const d = armar([evento(2, { image: null, bannerImage: null })]);
  assert.equal(d.destacados[0]!.foto.tipo, 'ninguna');
  assert.deepEqual(d.destacados[0]!.tono, { h: 38, k: 0.42 });
});

test('la banda del recinto exige dos zonas con precio', () => {
  assert.equal(armar([evento(2, { offers: [oferta('Única', 500)] })]).recinto, null);
  const d = armar([evento(2)]);
  assert.equal(d.recinto?.recinto, 'Recinto 2');
  assert.equal(d.recinto?.zonas.length, 2);
});

test('los libres de la portada son los de todo el recinto, como en la ficha (no solo las 4 zonas de la banda)', () => {
  const offers = [
    oferta('VIP', 900, 10),
    oferta('Platea A', 700, 100),
    oferta('Platea B', 600, 200),
    oferta('Balcón', 400, 300),
    oferta('Galería', 300, 400),
    oferta('Gradas', 200, 500),
    oferta('Agotada', 150, 0),
  ];
  const d = armar([evento(2, { offers })]);
  assert.equal(d.recinto?.zonas.length, 4);
  assert.equal(d.recinto?.libres, 1510);
  // Sin dato de una zona no se inventa un total.
  assert.equal(
    armar([evento(2, { offers: [...offers, oferta('X', 100, null)] })]).recinto?.libres,
    null
  );
});

test('búsqueda: resultados con su título y sin héroe', () => {
  const d = armar([evento(1)], { consulta: 'rock', ciudad: 'Puebla', busqueda: [evento(3)] });
  assert.equal(d.estado, 'ok');
  assert.equal(d.resultados?.titulo, 'Resultados para «rock» en Puebla');
  assert.equal(d.resultados?.eventos.length, 1);
  assert.equal(d.destacados.length, 0);
  assert.equal(armar([evento(1)], { consulta: 'rock', busqueda: [] }).estado, 'vacio');
  assert.equal(armar([evento(1)], { consulta: 'rock', busqueda: null }).estado, 'error');
});

test('categorías del menú: las de las facetas, en el orden de la tienda', () => {
  const d = armar([evento(1), evento(2, { category: 'COMEDY' })]);
  assert.deepEqual(
    d.navCategorias.map((c) => c.href),
    ['/categoria/MUSIC', '/categoria/COMEDY']
  );
});

test('membresía: solo con planes; precio desde el más barato; sin planes, nada', () => {
  assert.equal(membresiaDe([]), null);
  assert.equal(membresiaDe(null), null);
  const m = membresiaDe([
    { name: 'Black Plus', tier: 'Plus', price: 499, billingPeriod: 'MONTHLY' },
    {
      name: 'Black',
      tier: 'Black',
      price: 199,
      billingPeriod: 'MONTHLY',
      description: 'Preventa.',
    },
  ]);
  assert.equal(m?.titulo, 'Membresía Black');
  assert.equal(m?.texto, 'Preventa.');
  assert.deepEqual(m?.precioDesde, { monto: 199, moneda: 'MXN', periodo: 'al mes' });
  assert.equal(armar([evento(1)], { planes: null }).membresia, null);
  assert.ok(armar([evento(1)], { planes: [{ name: 'Black', price: 100 }] }).membresia);
});

test('marco: el menú sale de las facetas, sin categorías vacías, de la que más tiene a la que menos', () => {
  const m = armarMarco({
    facetas: {
      cities: [
        { name: 'Puebla', count: 4 },
        { name: '', count: 9 },
      ],
      categories: [
        { key: 'THEATER', count: 2 },
        { key: 'MUSIC', count: 7 },
        { key: 'SPORTS', count: 0 },
      ],
    },
    planes: [{ name: 'Black', price: 199 }],
  });
  assert.deepEqual(m.ciudades, [{ nombre: 'Puebla', cuenta: 4 }]);
  assert.ok(!m.navCategorias.some((c) => c.clave === 'SPORTS'));
  assert.equal(m.navCategorias.length, 2);
  assert.ok(m.navCategorias.every((c) => c.href.startsWith('/categoria/') && c.etiqueta));
  assert.equal(m.hayMembresias, true);
});

test('marco: sin facetas ni planes devuelve un menú vacío y no revienta', () => {
  const m = armarMarco({ facetas: null, planes: null });
  assert.deepEqual(m, { ciudades: [], navCategorias: [], hayMembresias: false });
  assert.equal(armarMarco({ facetas: null, planes: [] }).hayMembresias, false);
});
