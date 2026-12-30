import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paradasDeArtista, parecidos, rutaDelPlano } from './paginas.ts';
import { fechasDeGira, type EventoApi } from './portada.ts';

// Viernes 25-12-2026 a mediodía en México.
const AHORA = new Date('2026-12-25T18:00:00Z');
const DIA = 86_400_000;

const funcion = (dias: number, recinto: string, extra: Partial<EventoApi> = {}): EventoApi => ({
  id: `e${dias}`,
  slug: `muestra-e${dias}`,
  title: 'Gira',
  startsAt: new Date(AHORA.getTime() + dias * DIA).toISOString(),
  category: 'MUSIC',
  minPriceAllIn: 900 - dias,
  venue: { name: recinto, city: 'Puebla' },
  offers: [{ name: 'VIP', remainingQuantity: 50 }],
  ...extra,
});

test('las noches de un recinto son una parada, en orden, con su precio más bajo', () => {
  const paradas = paradasDeArtista(
    [
      funcion(9, 'Arena'),
      funcion(3, 'Foro'),
      funcion(10, 'Arena'),
      funcion(-2, 'Pasado'),
      funcion(5, 'Cancelado', { status: 'CANCELLED' }),
    ],
    AHORA
  );
  assert.deepEqual(
    paradas.map((p) => [p.primera.recinto, p.funciones, p.precio, p.estado]),
    [
      ['Foro', 1, 897, 'comprar'],
      ['Arena', 2, 890, 'comprar'],
    ]
  );
  assert.match(paradas[1]!.cuando, /–/);
});

test('una parada toda agotada lo dice; con alguna libre, se compra esa', () => {
  const agotada = { offers: [{ name: 'VIP', remainingQuantity: 0 }] };
  assert.equal(paradasDeArtista([funcion(1, 'A', agotada)], AHORA)[0]!.estado, 'agotado');
  const [p] = paradasDeArtista([funcion(1, 'A', agotada), funcion(2, 'A')], AHORA);
  assert.deepEqual([p!.estado, p!.primera.slug], ['comprar', 'muestra-e2']);
});

test('parecidos: mismo género, con fechas y sin el propio', () => {
  const todos = [
    { slug: 'yo', genre: 'Pop', upcomingCount: 3 },
    { slug: 'a', genre: 'pop', upcomingCount: 1 },
    { slug: 'b', genre: 'Pop', upcomingCount: 5 },
    { slug: 'c', genre: 'Rock', upcomingCount: 5 },
    { slug: 'd', genre: 'Pop', upcomingCount: 0 },
  ];
  assert.deepEqual(
    parecidos(todos, { slug: 'yo', genre: 'Pop' }).map((a) => a.slug),
    ['b', 'a']
  );
  assert.deepEqual(parecidos(todos, { slug: 'yo', genre: null }), []);
});

test('la venta cerrada no se vende: ni precio ni «Comprar»', () => {
  const cerrada = { saleState: 'closed' as const };
  const [sola] = paradasDeArtista([funcion(1, 'A', cerrada)], AHORA);
  assert.deepEqual([sola!.estado, sola!.precio], ['cerrado', null]);
  const [p] = paradasDeArtista([funcion(1, 'A', cerrada), funcion(2, 'A')], AHORA);
  assert.deepEqual([p!.estado, p!.primera.slug], ['comprar', 'muestra-e2']);
});

test('una gira con la primera noche agotada lleva a la que todavía se compra', () => {
  const agotada = { offers: [{ name: 'VIP', remainingQuantity: 0 }] };
  const [fila] = fechasDeGira([funcion(1, 'A', agotada), funcion(2, 'A')], AHORA);
  assert.deepEqual([fila!.noches, fila!.estado, fila!.href], [2, 'comprar', '/events/muestra-e2']);
});

test('el plano del recinto sale de su función con plano y, sin función, del que tiene en uso', () => {
  assert.equal(
    rutaDelPlano([{ layoutId: 'a' }, { layoutId: 'b', eventId: 'e1' }]),
    '/inventory/e1/map'
  );
  assert.equal(rutaDelPlano([{ layoutId: 'a', eventId: null }]), '/discovery/plans/a');
  assert.equal(rutaDelPlano([]), null);
  assert.equal(rutaDelPlano(undefined), null);
});
