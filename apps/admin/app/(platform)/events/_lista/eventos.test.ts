import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  claveDiaEn,
  clasificar,
  coincide,
  diaDelEvento,
  distintos,
  estadoDe,
  horaDelEvento,
  leerEvento,
  leerEventos,
  ocupacion,
  paginaValida,
  palabraDeDia,
  pctTexto,
  proximasFechas,
  rango,
  SIN_FILTROS,
  ventanaPaginas,
  type Evento,
} from './eventos.ts';

const AHORA = Date.parse('2026-12-21T18:00:00.000Z'); // 12:00 en México
const bruto = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  slug: `s-${id}`,
  title: `Evento ${id}`,
  status: 'SCHEDULED',
  startsAt: '2026-12-25T02:30:00.000Z',
  timezone: 'America/Mexico_City',
  totalCapacity: 450,
  soldQuantity: 100,
  venue: { name: 'Teatro', city: 'Puebla' },
  ...extra,
});
const ev = (id: string, extra: Record<string, unknown> = {}) => leerEvento(bruto(id, extra))!;
const ctx = (pestana: 'proximos' | 'pasados' | 'borradores' = 'proximos', ritmo?: string) => ({
  pestana,
  ritmo,
  ahora: AHORA,
  etiqueta: (s: string) => `«${s}»`,
});

test('leerEvento descarta lo que no sirve y lee la sede', () => {
  assert.equal(leerEvento({ id: 'x' }), null);
  assert.equal(leerEvento(bruto('a', { startsAt: 'no es fecha' })), null);
  const e = ev('a', { metadata: { cupoAbierto: true, soloSuites: true }, genre: 'Cumbia' });
  assert.equal(e.ciudad, 'Puebla');
  assert.equal(e.cupoAbierto, true);
  assert.equal(e.soloSuites, true);
  assert.equal(e.genero, 'Cumbia');
  assert.equal(leerEventos({ data: [bruto('a'), { id: 'b' }] }).length, 1);
});

test('fecha del evento en su zona: el día de México, no el de UTC', () => {
  // 02:30 UTC del 25 es 20:30 del 24 en México.
  assert.equal(claveDiaEn('2026-12-25T02:30:00.000Z'), '2026-12-24');
  assert.equal(diaDelEvento('2026-12-25T02:30:00.000Z'), 'Jue 24 dic');
  assert.equal(horaDelEvento('2026-12-25T02:30:00.000Z'), '20:30 h');
  assert.equal(claveDiaEn('2026-12-25T02:30:00.000Z', 'Asia/Tokyo'), '2026-12-25');
  assert.equal(
    palabraDeDia('2026-12-22T02:00:00.000Z', 'America/Mexico_City', '2026-12-21'),
    'Hoy'
  );
  assert.equal(
    palabraDeDia('2026-12-23T02:00:00.000Z', 'America/Mexico_City', '2026-12-21'),
    'Mañana'
  );
  assert.equal(palabraDeDia('2026-12-26T02:00:00.000Z', 'America/Mexico_City', '2026-12-21'), null);
});

test('clasificar: borradores aparte, pasado a las 6 h, orden de cada pestaña', () => {
  const lista: Evento[] = [
    ev('lejos', { startsAt: '2027-02-01T02:00:00.000Z' }),
    ev('cerca', { startsAt: '2026-12-23T02:00:00.000Z' }),
    ev('hace5h', { startsAt: new Date(AHORA - 5 * 3_600_000).toISOString() }),
    ev('hace7h', { startsAt: new Date(AHORA - 7 * 3_600_000).toISOString() }),
    ev('ayer', { startsAt: '2026-12-19T02:00:00.000Z' }),
    ev('borr', { status: 'DRAFT' }),
    ev('hecho', { status: 'COMPLETED', startsAt: '2027-03-01T02:00:00.000Z' }),
  ];
  const c = clasificar(lista, AHORA);
  assert.deepEqual(
    c.proximos.map((e) => e.id),
    ['hace5h', 'cerca', 'lejos']
  );
  assert.deepEqual(
    c.pasados.map((e) => e.id),
    ['hecho', 'hace7h', 'ayer']
  );
  assert.deepEqual(
    c.borradores.map((e) => e.id),
    ['borr']
  );
});

test('ocupación: cupo abierto solo cuenta lo vendido; sin cupo no hay porcentaje', () => {
  assert.deepEqual(ocupacion(ev('a', { soldQuantity: 225 })), {
    vendidas: 225,
    cupo: 450,
    pct: 50,
  });
  assert.deepEqual(ocupacion(ev('b', { metadata: { cupoAbierto: true }, totalCapacity: 50000 })), {
    vendidas: 100,
    cupo: 0,
    pct: null,
  });
  assert.equal(ocupacion(ev('c', { soldQuantity: 900 })).pct, 100);
  assert.equal(ocupacion(ev('d', { totalCapacity: 0 })).pct, null);
});

test('estadoDe: prioridad Agotado > Últimos lugares > Vende lento > Abajo del ritmo > En venta', () => {
  const e = (extra: Record<string, unknown>) =>
    ev('x', { startsAt: '2027-03-01T02:00:00.000Z', ...extra });
  assert.equal(estadoDe(e({ soldQuantity: 450 }), ctx()).clave, 'agotado');
  assert.equal(estadoDe(e({ soldQuantity: 450 }), ctx()).barra, 'verde');
  assert.equal(estadoDe(e({ soldQuantity: 410 }), ctx('proximos', 'critical')).clave, 'ultimos');
  assert.equal(
    estadoDe(e({ startsAt: '2026-12-30T02:00:00.000Z' }), ctx('proximos', 'critical')).clave,
    'lento'
  );
  // Crítico pero lejano: solo «Abajo del ritmo».
  assert.equal(estadoDe(e({}), ctx('proximos', 'critical')).clave, 'ritmo');
  assert.equal(estadoDe(e({}), ctx('proximos', 'attention')).clave, 'ritmo');
  assert.equal(estadoDe(e({}), ctx('proximos', 'ok')).clave, 'en-venta');
  assert.equal(estadoDe(e({}), ctx('proximos')).clave, 'en-venta');
  assert.equal(estadoDe(e({ status: 'DRAFT' }), ctx('borradores')).palabra, 'Borrador');
  assert.equal(estadoDe(e({ status: 'CANCELLED' }), ctx()).tono, 'bad');
  assert.equal(
    estadoDe(e({ startsAt: '2026-12-01T02:00:00.000Z' }), ctx('pasados')).palabra,
    'Terminado'
  );
  assert.equal(estadoDe(e({ status: 'LIVE' }), ctx()).palabra, 'En vivo');
  assert.equal(estadoDe(e({ status: 'ALGO' }), ctx()).palabra, '«ALGO»');
});

test('coincide: recinto, ciudad y búsqueda sin acentos', () => {
  const e = ev('a', { title: 'Gran Gala Sinfónica', genre: 'Orquesta' });
  assert.equal(coincide(e, SIN_FILTROS, 'En venta'), true);
  assert.equal(coincide(e, { ...SIN_FILTROS, recinto: 'Otro' }, ''), false);
  assert.equal(coincide(e, { ...SIN_FILTROS, ciudad: 'Puebla' }, ''), true);
  assert.equal(coincide(e, { ...SIN_FILTROS, q: 'sinfonica' }, ''), true);
  assert.equal(coincide(e, { ...SIN_FILTROS, q: 'orquesta' }, ''), true);
  assert.equal(coincide(e, { ...SIN_FILTROS, q: 'en venta' }, 'En venta'), true);
  assert.equal(coincide(e, { ...SIN_FILTROS, q: 'rock' }, ''), false);
  assert.deepEqual(distintos(['Puebla', null, 'Monterrey', 'Puebla']), ['Monterrey', 'Puebla']);
});

test('próximas fechas: dos eventos el mismo día, fin de semana, mes y «después»', () => {
  const hoy = '2026-12-21'; // lunes
  const lista = [
    ev('a', { startsAt: '2026-12-22T02:30:00.000Z' }), // 21 dic 20:30 → hoy
    ev('b', { startsAt: '2026-12-22T04:00:00.000Z' }), // 21 dic 22:00 → hoy
    ev('c', { startsAt: '2027-01-02T02:00:00.000Z' }), // 1 ene 20:00
    ev('d', { startsAt: '2027-03-10T02:00:00.000Z' }),
    ev('e', { startsAt: '2027-04-02T02:00:00.000Z' }),
  ];
  const t = proximasFechas(lista, hoy, 28);
  assert.equal(t.dias.length, 28);
  assert.equal(t.dias[0]!.esHoy, true);
  assert.equal(t.dias[0]!.eventos.length, 2);
  assert.deepEqual(
    t.dias[0]!.eventos.map((x) => x.id),
    ['a', 'b']
  );
  assert.equal(t.dias[0]!.mes, 'DIC');
  assert.equal(t.dias[11]!.clave, '2027-01-01');
  assert.equal(t.dias[11]!.mes, 'ENE');
  assert.equal(t.dias[11]!.eventos[0]!.id, 'c');
  assert.equal(t.dias[5]!.finDeSemana, true); // sábado 26
  assert.equal(t.dias[6]!.finDeSemana, true); // domingo 27
  assert.equal(t.dias[0]!.finDeSemana, false);
  assert.equal(t.enVentana, 3);
  assert.deepEqual(t.despues, { cantidad: 2, hasta: '1 abr' });
  assert.equal(proximasFechas([], hoy).despues, null);
});

test('paginación: rango, página válida y ventana con huecos', () => {
  assert.deepEqual(rango(1, 23), { desde: 1, hasta: 12 });
  assert.deepEqual(rango(2, 23), { desde: 13, hasta: 23 });
  assert.deepEqual(rango(1, 0), { desde: 0, hasta: 0 });
  assert.equal(paginaValida('9', 23), 2);
  assert.equal(paginaValida('0', 23), 1);
  assert.equal(paginaValida('abc', 23), 1);
  assert.equal(paginaValida(null, 5), 1);
  assert.deepEqual(ventanaPaginas(1, 2), [1, 2]);
  assert.deepEqual(ventanaPaginas(1, 20), [1, 2, 3, 4, '…', 20]);
  assert.deepEqual(ventanaPaginas(10, 20), [1, '…', 9, 10, 11, '…', 20]);
  assert.deepEqual(ventanaPaginas(20, 20), [1, '…', 17, 18, 19, 20]);
});

test('pctTexto: nunca 0 % con ventas ni 100 % sin agotar', () => {
  assert.equal(pctTexto(null, 5), '');
  assert.equal(pctTexto(0, 0), '0 %');
  assert.equal(pctTexto(0.01, 2), '<1 %');
  assert.equal(pctTexto(69.3, 312), '69 %');
  assert.equal(pctTexto(99.6, 448), '99 %');
  assert.equal(pctTexto(100, 450), '100 %');
});
