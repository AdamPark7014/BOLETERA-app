import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  avanceCupo,
  borradorVacio,
  botonesDe,
  descuentoTexto,
  edicionDe,
  etiquetaEvento,
  eventoInicial,
  leerCampana,
  leerEventos,
  problemaDeBorrador,
  problemaDeEdicion,
  resumirCampanas,
  tarjetaLealtad,
  tonoEstado,
  vigenciaTexto,
  type Campaign,
} from './campanas.ts';

const camp = (extra: Partial<Campaign> = {}): Campaign => ({
  id: 'abcdef1234567890',
  name: 'Amigos',
  type: 'early_bird',
  status: 'ACTIVE',
  startsAt: '2026-12-01T16:00:00.000Z',
  endsAt: '2027-02-27T05:59:00.000Z',
  allocation: 60,
  quantityPerUser: 2,
  discountType: 'fixed',
  discountValue: 200,
  points: null,
  codes: [],
  redeemed: 23,
  ...extra,
});

test('una campaña sin nombre o sin id no se lee y los números faltantes se completan', () => {
  assert.equal(leerCampana({ id: 'x' }), null);
  const c = leerCampana({ id: 'x', name: 'Preventa', codes: ['A', 5, 'B'] });
  assert.equal(c?.status, 'DRAFT');
  assert.equal(c?.quantityPerUser, 1);
  assert.deepEqual(c?.codes, ['A', 'B']);
});

test('los eventos se leen con fecha y el borrador no vende', () => {
  const lista = leerEventos([
    { id: 'a', title: 'Gala', status: 'DRAFT', startsAt: '2027-02-28T03:00:00.000Z' },
    { id: 'b', title: 'Final', status: 'PUBLISHED', startsAt: '2027-03-01T03:00:00.000Z' },
    { title: 'sin id' },
  ]);
  assert.equal(lista.length, 2);
  assert.equal(lista[0]!.vende, false);
  assert.equal(lista[0]!.etiqueta, 'Gala · sáb 27 feb 2027, 21:00');
  assert.equal(eventoInicial(lista, null), 'b');
  assert.equal(eventoInicial(lista, 'a'), 'a');
  assert.equal(eventoInicial([], null), null);
  assert.equal(etiquetaEvento('Solo título', null), 'Solo título');
});

test('el descuento se dice en porcentaje o en pesos con centavos', () => {
  assert.equal(descuentoTexto('percentage', 15), '15 %');
  assert.equal(descuentoTexto('fixed', 200), '$200.00');
  assert.equal(vigenciaTexto('2026-11-25T16:00:00.000Z'), '25 nov 2026, 10:00');
  assert.equal(vigenciaTexto(null), '—');
});

test('qué botones lleva cada campaña según su estado', () => {
  assert.deepEqual(botonesDe({ status: 'DRAFT', redeemed: 0 }), {
    principal: 'publish',
    editar: true,
    terminar: false,
    eliminar: true,
  });
  assert.deepEqual(botonesDe({ status: 'ACTIVE', redeemed: 5 }), {
    principal: 'pause',
    editar: true,
    terminar: true,
    eliminar: false,
  });
  assert.deepEqual(botonesDe({ status: 'PAUSED', redeemed: 0 }), {
    principal: 'resume',
    editar: true,
    terminar: true,
    eliminar: false,
  });
  assert.deepEqual(botonesDe({ status: 'ENDED', redeemed: 40 }), {
    principal: null,
    editar: false,
    terminar: false,
    eliminar: false,
  });
  assert.equal(botonesDe({ status: 'ENDED', redeemed: 0 }).eliminar, true);
});

test('el resumen cuenta activas, canjes y códigos', () => {
  const ahora = new Date('2026-12-21T18:00:00.000Z');
  const r = resumirCampanas(
    [
      camp(),
      camp({ id: 'z1', status: 'DRAFT', redeemed: 4, type: 'presale', codes: ['A', 'B', 'C'] }),
    ],
    ahora
  );
  assert.deepEqual(r, { total: 2, activas: 1, canjes: 27, codigos: 4 });
});

test('una campaña activa fuera de fechas se dice vencida o programada, no activa', () => {
  const ahora = new Date('2026-12-21T18:00:00.000Z');
  assert.equal(resumirCampanas([camp({ endsAt: '2026-12-01T00:00:00.000Z' })], ahora).activas, 0);
  assert.equal(resumirCampanas([camp({ startsAt: '2027-01-01T00:00:00.000Z' })], ahora).activas, 0);
  assert.equal(tonoEstado('Activa'), 'ok');
  assert.equal(tonoEstado('Vencida'), 'warn');
  assert.equal(tonoEstado('Borrador'), 'gold');
  assert.equal(tonoEstado('Terminada'), 'neutral');
});

test('la lealtad dice apagada si no hay programa y sin efecto si no cobra', () => {
  const ahora = new Date('2026-12-21T18:00:00.000Z');
  assert.deepEqual(tarjetaLealtad([camp()], ahora), {
    valor: 'Apagados',
    nota: 'sin programa de lealtad activo',
    apagado: true,
  });
  const apagada = tarjetaLealtad(
    [camp({ type: 'loyalty', status: 'DRAFT', discountType: 'percentage', discountValue: 5 })],
    ahora
  );
  assert.equal(apagada.valor, '5 %');
  assert.match(apagada.nota, /Sin efecto/);
  const cobra = tarjetaLealtad(
    [camp({ type: 'loyalty', discountType: 'percentage', discountValue: 5 })],
    ahora
  );
  assert.match(cobra.nota, /Se descuenta al cobrar/);
});

test('el avance del cupo nunca pasa de 100 ni divide entre cero', () => {
  assert.equal(avanceCupo(40, 40), 100);
  assert.equal(avanceCupo(80, 40), 100);
  assert.equal(avanceCupo(10, 0), 0);
  assert.ok(Math.abs(avanceCupo(14, 50) - 28) < 1e-9);
});

test('el borrador nuevo parte con 10 %, cupo 10 y un mes de vigencia', () => {
  const b = borradorVacio(new Date(2026, 11, 21, 12, 0));
  assert.equal(b.descuento, '10');
  assert.equal(b.cupo, 10);
  assert.equal(b.tipo, 'presale');
  assert.equal(problemaDeBorrador({ ...b, nombre: 'Algo' }), null);
  assert.match(problemaDeBorrador({ ...b, descuento: '-1' }) ?? '', /negativo/);
  assert.match(problemaDeBorrador({ ...b, descuento: '120' }) ?? '', /100/);
  assert.match(problemaDeBorrador({ ...b, hasta: b.desde }) ?? '', /posterior/);
});

test('las fechas del borrador y de la edición salen del convertidor de zona del recinto', () => {
  // El convertidor real (zona del recinto) vive en @boletera/shared y se prueba ahí; aquí se comprueba el cableado.
  const aCampo = (fecha: Date) => `campo:${fecha.toISOString().slice(0, 13)}`;
  const b = borradorVacio(new Date('2026-12-21T18:00:00.000Z'), aCampo);
  assert.equal(b.desde, 'campo:2026-12-21T18');
  assert.equal(b.hasta, 'campo:2027-01-20T18');
  const e = edicionDe(camp(), (iso) => `local:${iso}`);
  assert.equal(e.desde, 'local:2026-12-01T16:00:00.000Z');
  assert.equal(e.hasta, 'local:2027-02-27T05:59:00.000Z');
  assert.equal(
    edicionDe(camp({ startsAt: null, endsAt: null }), (iso) => aCampo(new Date(iso))).desde,
    ''
  );
});

test('la edición no deja bajar el cupo de lo ya canjeado ni un nombre vacío', () => {
  const e = edicionDe(camp());
  assert.equal(problemaDeEdicion(e, 23), null);
  assert.match(problemaDeEdicion({ ...e, cupo: '10' }, 23) ?? '', /Ya se usaron 23/);
  assert.match(problemaDeEdicion({ ...e, nombre: '  ' }, 0) ?? '', /nombre/);
  assert.match(problemaDeEdicion({ ...e, porPersona: '0' }, 0) ?? '', /al menos 1/);
  assert.match(problemaDeEdicion({ ...e, cupo: '101' }, 0) ?? '', /0 a 100/);
});
