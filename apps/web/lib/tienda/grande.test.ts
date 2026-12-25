import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  artistasEnCartelera,
  busquedaHref,
  calendarioDe,
  candidatosDePortada,
  porCategoria,
  ciudadesConEventos,
  conFotoPrimero,
  conFotoUnica,
  crearRegistro,
  facetasVigentes,
  esDeEsteFin,
  girasDeArtistas,
  girasDeSeries,
  masComprados,
  ordenDePortada,
  recintosConEventos,
  semanaCerca,
  ultimosLugares,
} from './grande.ts';
import type { ArteLite, EventoInicio, Foto } from '../inicio/tipos.ts';

// Jueves 24-12-2026 a mediodía en México.
const AHORA = new Date('2026-12-24T18:00:00Z');
const DIA = 86_400_000;

const evento = (n: number, extra: Partial<EventoInicio> = {}): EventoInicio => ({
  id: `e${n}`,
  slug: `evento-${n}`,
  title: `Evento ${n}`,
  startsAt: new Date(AHORA.getTime() + n * DIA).toISOString(),
  category: 'MUSIC',
  image: `/demo/portadas/e${n}.jpg`,
  minPriceAllIn: 500 + n,
  venue: { name: `Recinto ${n}`, city: n % 2 ? 'Puebla' : 'Monterrey' },
  offers: [{ name: 'Platea', allInPrice: 500, remainingQuantity: 500 }],
  ...extra,
});

const legado = (src: string): Foto => ({ tipo: 'legado', src });

test('dos eventos distintos nunca comparten foto; el mismo evento sí puede repetirla', () => {
  const r = crearRegistro();
  const lista = conFotoUnica(
    [
      { id: 'a', foto: legado('/a.jpg') },
      { id: 'b', foto: legado('/a.jpg?w=640') },
      { id: 'c', foto: legado('/b.jpg') },
    ],
    r
  );
  assert.deepEqual(
    lista.map((x) => x.foto.tipo),
    ['legado', 'ninguna', 'legado']
  );
  assert.equal(r.tomar(legado('/a.jpg'), 'a').tipo, 'legado');
  assert.equal(r.libre(legado('/b.jpg'), 'd'), false);
  assert.equal(r.libre({ tipo: 'ninguna' }, 'd'), false);
});

test('las secciones de foto ponen primero a quien puede usar la suya', () => {
  const r = crearRegistro();
  r.tomar(legado('/a.jpg'), 'otro');
  const orden = conFotoPrimero(
    [
      { id: '1', foto: legado('/a.jpg') },
      { id: '2', foto: legado('/b.jpg') },
      { id: '3', foto: legado('/b.jpg') },
      { id: '4', foto: legado('/c.jpg') },
    ],
    r
  );
  assert.deepEqual(
    orden.map((x) => x.id),
    ['2', '4', '1', '3']
  );
});

test('la portada prefiere arte con foto de gente; lo tipográfico va al final', () => {
  const arte = (kind: string): ArteLite => ({
    version: 1,
    id: kind,
    eventHue: 1,
    kind,
    variants: {},
  });
  const lista = ordenDePortada([
    { category: 'MUSIC', artwork: null },
    { category: 'MUSIC', artwork: arte('tipografia') },
    { category: 'SPORTS', artwork: arte('commons') },
    { category: 'COMEDY', artwork: arte('promotor') },
  ]);
  assert.deepEqual(
    lista.map((e) => e.artwork?.kind ?? 'legado'),
    ['promotor', 'commons', 'legado', 'tipografia']
  );
});

test('a la portada van eventos con boletos, con foto distinta y un título una sola vez', () => {
  const lista = candidatosDePortada([
    evento(1, { image: null }),
    evento(2, { offers: [{ name: 'Platea', allInPrice: 1, remainingQuantity: 0 }] }),
    evento(3),
    evento(4, { image: '/demo/portadas/e3.jpg' }),
    evento(5, { title: 'Evento 3' }),
    evento(6),
  ]);
  assert.deepEqual(
    lista.map((e) => e.id),
    ['e3', 'e6', 'e1']
  );
});

test('una colección no repite la misma producción en otra ciudad', () => {
  const lista = porCategoria(
    [evento(1), evento(2, { title: 'Evento 1' }), evento(3), evento(4)],
    ['MUSIC'],
    AHORA,
    { minimo: 2 }
  );
  assert.deepEqual(
    lista?.map((e) => e.id),
    ['e1', 'e3', 'e4']
  );
});

test('la semana trae 7 días, pide al menos 3 y solo nombra ciudades que lleguen a 3', () => {
  const semana = semanaCerca(
    [1, 2, 3, 5, 30].map((n) => evento(n)),
    AHORA
  );
  assert.equal(semana?.eventos.length, 4);
  assert.deepEqual(semana?.ciudades, [{ nombre: 'Puebla', cuenta: 3 }]);
  assert.equal(semanaCerca([evento(1), evento(2), evento(30)], AHORA), null);
});

test('los conteos de categoría y ciudad salen de las funciones por venir', () => {
  const f = facetasVigentes([evento(1), evento(3), evento(5, { category: 'THEATER' })]);
  assert.deepEqual(f.categories, [
    { key: 'MUSIC', count: 2 },
    { key: 'THEATER', count: 1 },
  ]);
  assert.deepEqual(f.cities, [{ name: 'Puebla', count: 3 }]);
});

test('el ranking solo sale con compras reales suficientes y sin repetir serie', () => {
  const eventos = [1, 2, 3, 4, 5, 6].map((n) => evento(n));
  eventos[5] = evento(6, { series: { id: 's', dateCount: 2 } });
  eventos[4] = evento(5, { series: { id: 's', dateCount: 2 } });
  const t = eventos.map((e, i) => ({ eventId: e.id, score: 10 - i }));
  const ranking = masComprados(t, eventos, AHORA);
  assert.equal(ranking?.length, 5);
  assert.equal(ranking?.[0]?.id, 'e1');
  assert.equal(masComprados(t.slice(0, 4), eventos, AHORA), null);
  assert.equal(
    masComprados(
      t.map((x) => ({ ...x, score: 0 })),
      eventos,
      AHORA
    ),
    null
  );
});

test('el calendario cuenta por día y no enseña un día que quizá vino a medias', () => {
  const eventos = Array.from({ length: 12 }, (_, i) => evento(i + 1));
  eventos.push(evento(12, { id: 'otro' }));
  const completo = calendarioDe(eventos, AHORA, true);
  const clave = '2027-01-05';
  assert.equal(completo?.porDia[clave]?.total, 2);
  assert.equal(completo?.meses[0]?.clave, '2026-12');
  assert.equal(completo?.meses[0]?.nombre, 'Diciembre 2026');
  // 1 de diciembre de 2026 es martes: una casilla vacía.
  assert.equal(completo?.meses[0]?.huecos, 1);
  const cortado = calendarioDe(eventos, AHORA, false);
  assert.equal(cortado?.porDia[clave], undefined);
  assert.equal(calendarioDe(eventos.slice(0, 3), AHORA, true), null);
});

test('últimos lugares: solo lo que de verdad casi se agota', () => {
  const casi = evento(1, { offers: [{ name: 'Platea', allInPrice: 1, remainingQuantity: 7 }] });
  const casi2 = evento(2, { offers: [{ name: 'Platea', allInPrice: 1, remainingQuantity: 90 }] });
  const agotado = evento(3, { offers: [{ name: 'Platea', allInPrice: 1, remainingQuantity: 0 }] });
  const lista = ultimosLugares([casi, casi2, agotado, evento(4)], AHORA);
  assert.deepEqual(
    lista?.map((x) => x.restante),
    [7, 90]
  );
  assert.equal(ultimosLugares([casi, evento(4)], AHORA), null);
});

test('este fin de semana es el sábado y domingo que vienen', () => {
  const zona = 'America/Mexico_City';
  assert.equal(esDeEsteFin('2026-12-26T20:00:00-06:00', zona, AHORA), true);
  assert.equal(esDeEsteFin('2026-12-27T20:00:00-06:00', zona, AHORA), true);
  assert.equal(esDeEsteFin('2026-12-25T20:00:00-06:00', zona, AHORA), false);
  assert.equal(esDeEsteFin('2027-01-02T20:00:00-06:00', zona, AHORA), false);
});

test('las secciones con mínimos se esconden', () => {
  assert.equal(
    ciudadesConEventos({ cities: [{ name: 'Puebla', count: 3 }], categories: [] }),
    null
  );
  assert.equal(
    ciudadesConEventos({
      cities: [
        { name: 'Puebla', count: 5 },
        { name: 'León', count: 3 },
        { name: 'Oaxaca', count: 2 },
      ],
      categories: [],
    })?.[1]?.href,
    '/ciudades/Le%C3%B3n'
  );
  const r = (n: number, eventCount: number) => ({
    id: `${n}`,
    slug: `r${n}`,
    name: `R${n}`,
    eventCount,
  });
  assert.equal(recintosConEventos([r(1, 1), r(2, 1), r(3, 0)]), null);
  assert.equal(recintosConEventos([r(1, 1), r(2, 4), r(3, 2)])?.[0]?.slug, 'r2');
  const a = (n: number, upcomingCount: number) => ({ slug: `a${n}`, name: `A${n}`, upcomingCount });
  assert.equal(artistasEnCartelera([1, 2, 3, 4, 5].map((n) => a(n, 1))), null);
  assert.equal(girasDeArtistas([a(1, 3), a(2, 2), a(3, 1)]), null);
  assert.equal(girasDeArtistas([a(1, 3), a(2, 2), a(3, 2)])?.length, 3);
  const serie = (n: number, id: string) => evento(n, { series: { id, name: id } });
  assert.equal(girasDeSeries([serie(1, 'x'), serie(2, 'x'), serie(3, 'y')], AHORA), null);
  assert.equal(
    girasDeSeries(
      [1, 2, 3, 4, 5, 6].map((n) => serie(n, ['x', 'y', 'z'][n % 3]!)),
      AHORA
    )?.[0]?.fechas,
    2
  );
});

test('el buscador de la portada lleva a donde sí hay respuesta', () => {
  assert.equal(busquedaHref({}), '/events');
  assert.equal(busquedaHref({ categoria: 'MUSIC' }), '/categoria/MUSIC');
  assert.equal(busquedaHref({ ciudad: 'Puebla' }), '/ciudades/Puebla');
  assert.equal(busquedaHref({ q: 'rock', ciudad: 'Puebla' }), '/buscar?q=rock&city=Puebla');
  assert.equal(
    busquedaHref({ categoria: 'COMEDY', cuando: 'finde' }),
    '/buscar?q=comedia+este+fin+de+semana'
  );
  assert.equal(
    busquedaHref({ ciudad: 'Puebla', categoria: 'THEATER' }),
    '/buscar?q=teatro&city=Puebla'
  );
});
