import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventoApi } from './portada.ts';
import { armarSugerencias, nivel, soloLaUltima, type Respuesta } from './sugerencias.ts';

const AHORA = new Date('2026-12-25T18:00:00Z');

const evento = (
  n: number,
  title: string,
  recinto: string,
  city: string,
  slug = recinto
): EventoApi => ({
  id: `e${n}`,
  slug: `muestra-e${n}`,
  title,
  startsAt: new Date(AHORA.getTime() + n * 86_400_000).toISOString(),
  category: 'COMEDY',
  minPriceAllIn: 500,
  venue: { name: recinto, city, slug: slug.toLowerCase().replaceAll(' ', '-') },
});

// Lo que contesta el API a «car»: coincide por título, por recinto y por letras sueltas en medio de una palabra.
const DE_CAR: Respuesta = {
  texto: 'car',
  busqueda: {
    total: 31,
    items: [
      evento(1, 'Circo Lumbre · Gran Carpa de Invierno', 'Carpa Lumbre', 'Puebla'),
      evento(
        2,
        'El Reino de Escarcha · Aventura sobre hielo',
        'Arena Centinela',
        'Ciudad de México'
      ),
      evento(3, 'Lucía Carcajada · Terapia Colectiva', 'Teatro Talavera', 'Puebla'),
      evento(4, 'Cartas desde el Faro · Temporada de estreno', 'Teatro Coral', 'Cancún'),
    ],
  },
  nombrados: {
    artists: [
      { name: 'El Reino de Escarcha', slug: 'escarcha' },
      { name: 'Lucía Carcajada', slug: 'carcajada' },
      { name: 'Cartas desde el Faro', slug: 'faro' },
    ],
    venues: [{ slug: 'carpa-lumbre', title: 'Carpa Lumbre', subtitle: 'Puebla' }],
  },
};

test('primero lo que empieza igual, luego la palabra que empieza igual y luego lo que lo contiene', () => {
  assert.deepEqual(
    ['Cartas desde el Faro', 'Lucía Carcajada', 'El Reino de Escarcha', 'Circo Lumbre'].map((t) =>
      nivel('car', t)
    ),
    [0, 1, 2, 3]
  );
  assert.equal(nivel('LUCIA carc', 'Lucía Carcajada'), 0);
  const s = armarSugerencias('car', DE_CAR, AHORA);
  // «Gran Carpa» empieza igual en una palabra; «Escarcha» solo lo contiene y queda fuera de las tres primeras.
  assert.deepEqual(
    s.eventos.map((e) => e.titulo.split(' ')[0]),
    ['Cartas', 'Circo', 'Lucía']
  );
  assert.deepEqual(
    s.artistas.map((a) => a.nombre),
    ['Cartas desde el Faro', 'Lucía Carcajada']
  );
});

test('no salen ciudades que no coinciden', () => {
  assert.deepEqual(armarSugerencias('car', DE_CAR, AHORA).ciudades, []);
  const pue = armarSugerencias('pue', { ...DE_CAR, texto: 'pue' }, AHORA);
  assert.deepEqual(
    pue.ciudades.map((c) => c.nombre),
    ['Puebla']
  );
  const cdmx = armarSugerencias('cdmx', { ...DE_CAR, texto: 'cdmx' }, AHORA);
  assert.deepEqual(
    cdmx.ciudades.map((c) => c.nombre),
    ['Ciudad de México']
  );
});

test('al seguir escribiendo, de lo anterior solo queda lo que todavía coincide', () => {
  const s = armarSugerencias('carcaj', DE_CAR, AHORA);
  assert.equal(s.buscando, true);
  assert.equal(s.total, 0);
  assert.deepEqual(
    s.eventos.map((e) => e.titulo.split(' ')[0]),
    ['Lucía']
  );
  assert.deepEqual(
    s.artistas.map((a) => a.nombre),
    ['Lucía Carcajada']
  );
  assert.deepEqual([s.recintos, s.ciudades], [[], []]);
});

test('la respuesta de «car» que llega tarde no pisa la de «carcaj»', async () => {
  const contestar = new Map<string, (r: string) => void>();
  const cortadas: string[] = [];
  const entregadas: string[] = [];
  const pedir = soloLaUltima<string>(
    (texto, senal) => {
      senal.addEventListener('abort', () => cortadas.push(texto));
      return new Promise((resolver) => contestar.set(texto, resolver));
    },
    (texto) => entregadas.push(texto)
  );
  const car = pedir('car');
  const carcaj = pedir('carcaj');
  contestar.get('carcaj')!('nueva');
  await carcaj;
  contestar.get('car')!('vieja');
  await car;
  assert.deepEqual(entregadas, ['carcaj']);
  assert.deepEqual(cortadas, ['car']);
});
