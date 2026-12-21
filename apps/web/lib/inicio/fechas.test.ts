import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claveDia, cuandoEs, diasEntre, dinero, numero, partesFecha } from './fechas.ts';

const t = {
  hoy: 'Hoy',
  enDias: (n: number) => (n === 1 ? 'Mañana' : `En ${n} días`),
  enSemanas: (n: number) => `En ${n} semanas`,
};

test('el día es el de México, no el de UTC', () => {
  // 02:00 UTC del 2 de enero = 20:00 del 1 de enero en la Ciudad de México.
  assert.equal(claveDia('2027-01-02T02:00:00Z'), '2027-01-01');
  const p = partesFecha('2027-01-02T02:00:00Z');
  assert.equal(p.dia, '1');
  assert.equal(p.hora, '20:00');
  assert.equal(p.mes, 'ene');
  assert.equal(p.diaSem, 'Vie');
});

test('diasEntre cuenta días de calendario', () => {
  assert.equal(diasEntre('2026-12-31', '2027-01-01'), 1);
  assert.equal(diasEntre('2027-01-01', '2026-12-31'), -1);
  assert.equal(diasEntre('2026-02-27', '2026-03-01'), 2);
});

test('cuandoEs: hoy, mañana, días, semanas y nada si falta mucho o ya pasó', () => {
  const ahora = new Date('2026-12-21T18:00:00Z');
  assert.equal(cuandoEs('2026-12-21T23:00:00Z', ahora, t), 'Hoy');
  assert.equal(cuandoEs('2026-12-22T23:00:00Z', ahora, t), 'Mañana');
  assert.equal(cuandoEs('2026-12-28T23:00:00Z', ahora, t), 'En 7 días');
  assert.equal(cuandoEs('2027-01-11T23:00:00Z', ahora, t), 'En 3 semanas');
  assert.equal(cuandoEs('2027-06-11T23:00:00Z', ahora, t), null);
  assert.equal(cuandoEs('2026-12-20T23:00:00Z', ahora, t), null);
});

test('el dinero siempre lleva centavos y cae a MXN si la moneda no existe', () => {
  assert.equal(dinero(1674), '$1,674.00');
  assert.equal(dinero(669.6), '$669.60');
  assert.equal(dinero(10, 'XXXX'), '$10.00');
});

test('una fecha inválida no truena', () => {
  assert.equal(claveDia('no es fecha'), '');
  assert.equal(partesFecha('no es fecha').hora, '');
});

test('las cantidades llevan separador de miles', () => {
  assert.equal(numero(6492), '6,492');
  assert.equal(numero(1515), '1,515');
  assert.equal(numero(870), '870');
});
