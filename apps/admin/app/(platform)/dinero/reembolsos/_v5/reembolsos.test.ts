import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accionDe,
  acotarPlazo,
  cambiosDe,
  cuandoCorto,
  enlaceOrden,
  hayCambios,
  pendientesPrimero,
  plazoDe,
  resumirDevoluciones,
  tonoDevolucion,
  tonoTransferencia,
} from './reembolsos.ts';

test('el resumen cuenta solo las pendientes y lo que falta devolver', () => {
  const r = resumirDevoluciones([
    { status: 'PENDING', amount: 669.6 },
    { status: 'PENDING', amount: 1240 },
    { status: 'COMPLETED', amount: 1560 },
    { status: 'DISPUTED', amount: 3120 },
    { status: 'FAILED', amount: 960 },
  ]);
  assert.equal(r.pendientes, 2);
  assert.ok(Math.abs(r.porDevolver - 1909.6) < 0.001);
  assert.deepEqual(resumirDevoluciones([]), { pendientes: 0, porDevolver: 0 });
});

test('qué botón lleva cada devolución según el estado y el permiso', () => {
  assert.equal(accionDe('PENDING', true), 'completar');
  assert.equal(accionDe('PENDING', false), null);
  assert.equal(accionDe('DISPUTED', true), 'orden');
  assert.equal(accionDe('FAILED', false), 'orden');
  assert.equal(accionDe('COMPLETED', true), null);
});

test('los tonos separan lo pendiente, lo completo y lo que falló', () => {
  assert.equal(tonoDevolucion('PENDING'), 'warn');
  assert.equal(tonoDevolucion('COMPLETED'), 'ok');
  assert.equal(tonoDevolucion('DISPUTED'), 'bad');
  assert.equal(tonoDevolucion('FAILED'), 'bad');
  assert.equal(tonoTransferencia('ACCEPTED'), 'ok');
  assert.equal(tonoTransferencia('EXPIRED'), 'neutral');
});

test('la fecha corta dice hoy, ayer o el día, en hora de México', () => {
  const ahora = new Date('2026-12-21T18:00:00.000Z');
  assert.equal(cuandoCorto('2026-12-22T02:48:00.000Z', ahora), 'Hoy 20:48');
  assert.equal(cuandoCorto('2026-12-21T00:02:00.000Z', ahora), 'Ayer 18:02');
  assert.equal(cuandoCorto('2026-12-10T17:35:00.000Z', ahora), '10 dic 11:35');
  assert.equal(cuandoCorto('2025-12-10T17:35:00.000Z', ahora), '10 dic 2025 11:35');
  assert.equal(cuandoCorto(null, ahora), '—');
});

test('el enlace a la orden lleva el folio escapado', () => {
  assert.equal(enlaceOrden('BT-0209-45902'), '/orders?orden=BT-0209-45902');
  assert.equal(enlaceOrden('a b'), '/orders?orden=a%20b');
});

test('guardar plazos manda solo lo que cambió', () => {
  const original = { settlement: 5, bank: 10, transfer: 7 };
  assert.deepEqual(cambiosDe(original, original), {});
  assert.equal(hayCambios(cambiosDe(original, original)), false);
  const c = cambiosDe(original, { settlement: 6, bank: 10, transfer: 7 });
  assert.deepEqual(c, { settlementBusinessDays: 6 });
  assert.equal(hayCambios(c), true);
});

test('un plazo se acota entre 1 y 90 días', () => {
  assert.equal(acotarPlazo(0), 1);
  assert.equal(acotarPlazo(91), 90);
  assert.equal(acotarPlazo(4.6), 5);
  assert.equal(acotarPlazo(Number.NaN), 1);
});

test('lo pendiente va primero, de lo más viejo a lo más nuevo', () => {
  const f = (id: string, status: string, requestedAt: string) => ({ id, status, requestedAt });
  const orden = pendientesPrimero([
    f('a', 'COMPLETED', '2026-12-20'),
    f('b', 'PENDING', '2026-12-18'),
    f('c', 'PENDING', '2026-12-09'),
  ]).map((x) => x.id);
  assert.deepEqual(orden, ['c', 'b', 'a']);
});

test('el plazo cuenta días hábiles y avisa cuando se venció', () => {
  const pendiente = { status: 'PENDING', requestedAt: '2026-12-09T18:00:00Z' }; // miércoles
  // Del miércoles 9 al miércoles 16 hay cinco días hábiles.
  assert.deepEqual(plazoDe(pendiente, 5, Date.parse('2026-12-16T18:00:00Z')), {
    vencida: false,
    texto: 'Vence hoy',
  });
  assert.deepEqual(plazoDe(pendiente, 5, Date.parse('2026-12-17T18:00:00Z')), {
    vencida: true,
    texto: 'Venció hace 1 día hábil',
  });
  assert.equal(plazoDe(pendiente, 5, Date.parse('2026-12-14T18:00:00Z'))?.texto, 'Quedan 2 días');
  assert.equal(plazoDe({ ...pendiente, status: 'COMPLETED' }, 5), null);
});
