import assert from 'node:assert/strict';
import test from 'node:test';
import { duracionTexto, momentos, otrasParadas, parecidos, preguntasDe } from './ficha-grande.ts';
import type { EventoInicio } from '../inicio/tipos.ts';

const AHORA = new Date('2026-12-24T18:00:00Z');
const DIA = 86_400_000;

const evento = (n: number, extra: Partial<EventoInicio> = {}): EventoInicio => ({
  id: `e${n}`,
  slug: `evento-${n}`,
  title: `Evento ${n}`,
  startsAt: new Date(AHORA.getTime() + n * DIA).toISOString(),
  category: 'MUSIC',
  genre: 'Pop',
  minPriceAllIn: 500 + n,
  venue: { name: `Recinto ${n}`, city: 'Puebla' },
  offers: [{ name: 'Platea', allInPrice: 500, remainingQuantity: 500 }],
  ...extra,
});

test('las otras paradas juntan la serie, quitan las de la ficha y dicen el precio más bajo libre', () => {
  const serie = { id: 's1' };
  const cdmx = { name: 'Arena', city: 'Ciudad de México' };
  const paradas = otrasParadas(
    [
      evento(1),
      evento(2, { series: serie, venue: cdmx, minPriceAllIn: 900 }),
      evento(3, { series: serie, venue: cdmx, minPriceAllIn: 700 }),
      evento(4, { offers: [{ name: 'General', allInPrice: 1, remainingQuantity: 0 }] }),
      evento(-3),
    ],
    new Set(['e1']),
    AHORA
  );
  assert.equal(paradas.length, 2);
  assert.deepEqual(
    [paradas[0]!.ciudad, paradas[0]!.fechas, paradas[0]!.precio, paradas[0]!.href],
    ['Ciudad de México', 2, 700, '/events/evento-2']
  );
  assert.equal(paradas[1]!.agotada, true);
});

test('los parecidos van primero por género, sin repetir título y solo si hay 3', () => {
  const lista = [
    evento(1, { genre: 'Rock' }),
    evento(2),
    evento(3, { title: 'Evento 2' }),
    evento(4),
    evento(5, { title: 'Actual' }),
    evento(6),
  ];
  const actual = { titulo: 'Actual', genero: 'Pop', ocultar: new Set(['e6']) };
  assert.deepEqual(
    parecidos(lista, actual, AHORA)?.map((e) => e.id),
    ['e2', 'e4', 'e1']
  );
  assert.equal(parecidos(lista.slice(0, 2), actual, AHORA), null);
});

test('la tarde del show solo sale con algo más que la hora de inicio', () => {
  assert.equal(duracionTexto(120), '2 h');
  assert.equal(duracionTexto(130), '2 h 10 min');
  assert.equal(duracionTexto(0), null);
  const inicio = '2027-02-13T03:00:00.000Z';
  assert.equal(momentos(inicio, null, null), null);
  assert.deepEqual(
    momentos(inicio, '2027-02-13T02:00:00.000Z', 120)?.map((m) => m.etiqueta),
    ['Abren puertas', 'Empieza', 'Termina (aprox.)']
  );
});

test('las preguntas dicen lo que dice el evento', () => {
  const lista = preguntasDe({ holdSeconds: 900, transferible: false, reembolsable: false });
  assert.match(lista.find((q) => q.p.includes('apartan'))!.r, /^Sí, 15 minutos\./);
  assert.match(lista.find((q) => q.p.includes('otra persona'))!.r, /^No/);
  assert.doesNotMatch(lista.find((q) => q.p.includes('cancela'))!.r, /devolución dentro/);
  assert.equal(lista.length, 5);
  assert.equal(
    preguntasDe({ transferible: true, reembolsable: true, taquilla: 'L a V' }).length,
    6
  );
});
