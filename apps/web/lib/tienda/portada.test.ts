import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calendarioDeCartelera,
  diasDeApi,
  diasDeSemana,
  fechasDeGira,
  imagenRecinto,
  sinCreditoDeFoto,
  turnosDeRecintos,
  mesesEntre,
  preventaDe,
  rango,
  tarjetaDe,
  ultimoDe,
  type EventoApi,
} from './portada.ts';
import { ciudadPropia, portadaDeCartelera, portadaDeHome } from './portada-armar.ts';

// Viernes 25-12-2026 a mediodía en México.
const AHORA = new Date('2026-12-25T18:00:00Z');
const DIA = 86_400_000;

const evento = (n: number, extra: Partial<EventoApi> = {}): EventoApi => ({
  id: `e${n}`,
  slug: `muestra-e${n}`,
  title: `Show ${n}`,
  startsAt: new Date(AHORA.getTime() + n * DIA).toISOString(),
  category: 'MUSIC',
  genre: 'Pop',
  minPriceAllIn: 500,
  venue: { name: 'Arena Volcanes', city: 'Puebla' },
  offers: [{ name: 'VIP', remainingQuantity: 500 }],
  ...extra,
});

test('rango de fechas: mismo mes, dos meses y un solo día', () => {
  const z = 'America/Mexico_City';
  assert.equal(rango(['2027-02-12T20:00:00-06:00', '2027-02-14T20:00:00-06:00'], z), '12 – 14 feb');
  assert.equal(
    rango(['2027-02-02T20:00:00-06:00', '2027-01-30T20:00:00-06:00'], z),
    '30 ene – 2 feb'
  );
  assert.match(rango(['2027-02-12T20:00:00-06:00'], z), /^\S+ 12 feb$/);
});

test('una serie dice sus fechas y cuántas son', () => {
  const series = new Map([['s', ['2027-02-12T20:00:00-06:00', '2027-02-13T20:00:00-06:00']]]);
  const t = tarjetaDe(evento(1, { series: { id: 's' } }), AHORA, series);
  assert.equal(t.fechas, 2);
  assert.equal(t.cuando, '12 – 13 feb');
});

test('preventa: cuenta a la apertura o al cierre; sin datos no hay', () => {
  assert.equal(preventaDe(evento(30), AHORA), null);
  const abre = preventaDe(evento(30, { salesStartAt: '2027-01-02T18:00:00Z' }), AHORA)!;
  assert.deepEqual([abre.abre, abre.hasta], [true, '2027-01-02T18:00:00Z']);
  const cierra = preventaDe(
    evento(30, { presale: { startsAt: '2026-12-20T00:00:00Z', endsAt: '2026-12-30T00:00:00Z' } }),
    AHORA
  )!;
  assert.deepEqual([cierra.abre, cierra.hasta], [false, '2026-12-30T00:00:00Z']);
});

test('preventa de una función de gira: dice cuál función, no desde cuándo va la gira', () => {
  const p = preventaDe(
    evento(30, { salesStartAt: '2027-01-02T18:00:00Z', series: { id: 's', dateCount: 4 } }),
    AHORA
  )!;
  assert.match(p.cuando, /^Función del \S+ \d+ \S+$/);
});

test('últimos lugares solo con el dato del API, con sus zonas libres', () => {
  assert.equal(ultimoDe(evento(3), AHORA), null);
  const u = ultimoDe(
    evento(3, {
      lowStock: { zonas: 2, disponibles: 9 },
      offers: [
        { name: 'VIP', remainingQuantity: 0 },
        { name: 'Luneta', remainingQuantity: 4 },
        { name: 'Balcón', remainingQuantity: 5 },
      ],
    }),
    AHORA
  )!;
  assert.deepEqual([u.zonas, u.quedan], [['Luneta', 'Balcón'], 9]);
});

test('los días de la semana: hoy, mañana y fin de semana', () => {
  const lista = [0, 1, 2].map((n) => tarjetaDe(evento(n), AHORA));
  assert.deepEqual(
    diasDeSemana(lista, AHORA)
      .map((d) => d.etiqueta)
      .slice(0, 2),
    ['Hoy', 'Mañana']
  );
  assert.equal(diasDeSemana(lista, AHORA).at(-1)!.clave, 'finde');
});

test('calendario: con poca cartelera no sale; con más, por día y con meses', () => {
  assert.equal(calendarioDeCartelera([evento(1)], AHORA, true), null);
  const lista = Array.from({ length: 12 }, (_, i) => evento(i + 1));
  const c = calendarioDeCartelera(lista, AHORA, true)!;
  assert.equal(c.meses[0]!.clave, '2026-12');
  assert.equal(c.meses.at(-1)!.clave, '2027-01');
  assert.equal(c.porDia['2026-12-26']!.total, 1);
});

test('meses entre dos días y los días que manda el API', () => {
  assert.deepEqual(
    mesesEntre('2026-11-20', '2027-01-03').map((m) => m.clave),
    ['2026-11', '2026-12', '2027-01']
  );
  const dias = diasDeApi([
    {
      date: '2027-01-09',
      total: 1,
      porCategoria: { MUSIC: 1 },
      events: [
        { id: 'a', slug: 'a', title: 'A', startsAt: '2027-01-10T01:00:00Z', image: '/x.jpg' },
      ],
    },
  ]);
  assert.equal(dias['2027-01-09']!.eventos[0]!.hora, '19:00');
  assert.deepEqual(dias['2027-01-09']!.categorias, ['MUSIC']);
});

test('las noches en el mismo recinto se juntan en una fila de la gira', () => {
  const filas = fechasDeGira(
    [evento(3), evento(4), evento(9, { venue: { name: 'Arena Agave', city: 'Guadalajara' } })],
    AHORA
  );
  assert.deepEqual(
    filas.map((f) => [f.ciudad, f.noches]),
    [
      ['Puebla', 2],
      ['Guadalajara', 1],
    ]
  );
});

test('la imagen de un recinto es la suya: render, captura de su visor o foto; si no, ninguna', () => {
  assert.deepEqual(imagenRecinto({ slug: 'arena-cdmx', name: 'Arena Ciudad de México' }), {
    imagen: '/tienda/grande/3d/arena-cdmx.webp',
    tresD: true,
  });
  assert.deepEqual(imagenRecinto({ slug: 'x', name: 'Arena X', image: '/x.jpg' }), {
    imagen: '/x.jpg',
    tresD: false,
  });
  assert.equal(imagenRecinto({ slug: 'sin-plano', name: 'Arena sin plano' }), null);
  // Cada recinto de muestra enseña la imagen de su propio plano.
  const lista = [
    { slug: 'muestra-volcanes' },
    { slug: 'muestra-agave' },
    { slug: 'muestra-carpa' },
  ];
  assert.deepEqual(turnosDeRecintos(lista), [0, 0, 0]);
  assert.deepEqual(imagenRecinto({ ...lista[1]!, name: 'Arena Agave' }, 1), {
    imagen: '/tienda/grande/3d/muestra-agave-plano.webp',
    tresD: true,
  });
});

test('tu ciudad: la pedida, o Puebla si tiene eventos', () => {
  assert.equal(ciudadPropia(null, ['Monterrey', 'Puebla']), 'Puebla');
  assert.equal(ciudadPropia('monterrey', ['Monterrey', 'Puebla']), 'Monterrey');
  assert.equal(ciudadPropia(null, ['Monterrey']), null);
});

test('de la cartelera sin datos de venta no salen preventas ni últimos lugares', () => {
  const lista = Array.from({ length: 14 }, (_, i) => evento(i + 1));
  const p = portadaDeCartelera(
    { funciones: lista, unicos: lista, completo: true, tendencias: [], recintos: [], artistas: [] },
    { ahora: AHORA, ciudad: null }
  );
  assert.deepEqual([p.preventas, p.ultimos, p.masComprados], [[], [], []]);
  assert.equal(p.hero.length, 5);
  assert.equal(p.semana?.ciudad, 'Puebla');
});

test('discovery/home: cada sección vacía se queda vacía', () => {
  const p = portadaDeHome(
    {
      hero: [evento(2)],
      categories: [],
      thisWeek: null,
      topSelling: [],
      presales: [],
      calendar: null,
      cities: [],
      venues3d: [],
      artists: [],
      tours: [],
      theater: [],
      family: [],
      lowStock: [],
    },
    { ahora: AHORA, ciudad: null }
  );
  assert.equal(p.semana, null);
  assert.equal(p.calendario, null);
  assert.equal(p.hero[0]!.slug, 'muestra-e2');
});

test('teatro y familia: un espectáculo sale una vez aunque tenga varias sedes', () => {
  const lista = [
    evento(1, { title: 'El Reino' }),
    evento(2, { title: 'El reino', venue: { name: 'Otro', city: 'Mérida' } }),
    evento(3, { title: 'Circo' }),
  ];
  const vacio = {
    hero: [],
    categories: [],
    thisWeek: null,
    topSelling: [],
    presales: [],
    calendar: null,
    cities: [],
    venues3d: [],
    artists: [],
    tours: [],
    lowStock: [],
  };
  const p = portadaDeHome(
    { ...vacio, theater: lista, family: lista },
    { ahora: AHORA, ciudad: null }
  );
  assert.deepEqual(
    [p.teatro, p.familia].map((l) => l.map((t) => t.slug)),
    [
      ['muestra-e1', 'muestra-e3'],
      ['muestra-e1', 'muestra-e3'],
    ]
  );
});

test('la descripción del recinto no arrastra el crédito de una foto que no se ve', () => {
  assert.equal(
    sinCreditoDeFoto('Recinto ficticio de muestra. Foto: Antiqueight · CC BY-SA 4.0 (ajustada).'),
    'Recinto ficticio de muestra.'
  );
  assert.equal(sinCreditoDeFoto('Sala al aire libre.\r\nFoto: Ana · CC0.'), 'Sala al aire libre.');
  assert.equal(sinCreditoDeFoto('Foto: Ana · CC0.'), '');
  assert.equal(sinCreditoDeFoto('  Foto: Ana · CC0.'), '');
  assert.equal(sinCreditoDeFoto('FOTO: Ana · CC0.'), '');
  const sinCredito = 'Hay un muro para la Foto: llega temprano.';
  assert.equal(sinCreditoDeFoto(sinCredito), sinCredito);
  assert.equal(sinCreditoDeFoto(null), '');
});
