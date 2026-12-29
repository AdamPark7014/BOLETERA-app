import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ordenarPorEvento, parteDe } from './por-evento.ts';

const ahora = Date.parse('2026-12-29T12:00:00Z');
const e = (id: string, dia: string, soldQuantity = 0, status = 'ON_SALE') => ({
  id,
  startsAt: `${dia}T20:00:00Z`,
  soldQuantity,
  status,
});
const eventos = [
  e('lejos', '2027-02-01', 50),
  e('cerca', '2027-01-01', 2),
  e('sin', '2027-01-10'),
  e('viejo', '2026-11-01', 90),
  e('ayer', '2026-12-28', 10),
  e('cancelado', '2027-01-02', 5, 'CANCELLED'),
  e('borrador', '2027-01-03', 0, 'DRAFT'),
];
const ids = (v: Parameters<typeof ordenarPorEvento>[1]) =>
  ordenarPorEvento(eventos, v, ahora).map((x) => x.id);

test('cada vista trae lo suyo y en su orden', () => {
  assert.deepEqual(ids('proximos'), ['cerca', 'sin', 'lejos']);
  assert.deepEqual(ids('vendidos'), ['lejos', 'cerca']);
  assert.deepEqual(ids('pasados'), ['ayer', 'viejo']);
});

test('la parte vendida no exagera ni desaparece', () => {
  assert.equal(parteDe(0, 100), '0 %');
  assert.equal(parteDe(2, 22300), '<1 %');
  assert.equal(parteDe(999, 1000), '99 %');
  assert.equal(parteDe(1000, 1000), '100 %');
});
