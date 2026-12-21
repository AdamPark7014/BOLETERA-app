import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agruparCuentas,
  avancePasos,
  entroTexto,
  hilosDe,
  ordenarSalas,
  resumenCuentas,
  tipoCliente,
  tonoDeHilo,
} from './salas.ts';

const sala = (id: string, hilos: number, actividad: string | null) => ({
  id,
  title: `Evento ${id}`,
  startsAt: null,
  status: 'PUBLISHED',
  venue: null,
  openThreads: hilos,
  lastActivityAt: actividad,
});

const cuenta = (id: string, label: string, extra: Record<string, unknown> = {}) =>
  ({
    id,
    label,
    type: 'TAQUILLA',
    kind: 'PUNTO',
    branch: null,
    username: `${id}@ejemplo.mx`,
    email: `${id}@ejemplo.mx`,
    role: null,
    active: true,
    lastLogin: null,
    recoveryEmail: null,
    inVault: false,
    passwordChangedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }) as never;

test('el tipo de cliente se dice en español con su ciudad', () => {
  assert.equal(tipoCliente('PROMOTER', 'Puebla'), 'Promotor · Puebla');
  assert.equal(tipoCliente('BOLETERA', null), 'Black Ticket');
  assert.equal(tipoCliente('OTRO', null), 'OTRO');
});

test('las salas con hilos van primero y las quietas se pliegan tras cinco', () => {
  const quietas = Array.from({ length: 8 }, (_, i) => sala(`q${i}`, 0, null));
  const eventos = [
    ...quietas,
    sala('a', 1, '2026-12-20T10:00:00Z'),
    sala('b', 3, '2026-12-19T10:00:00Z'),
    sala('c', 0, '2026-12-21T10:00:00Z'),
  ];
  const r = ordenarSalas(eventos, false);
  assert.deepEqual(
    r.salas.slice(0, 3).map((e) => e.id),
    ['b', 'a', 'c']
  );
  assert.equal(r.salas.length, 3 + 5);
  assert.equal(r.ocultas, 3);
  const todas = ordenarSalas(eventos, true);
  assert.equal(todas.salas.length, 11);
  assert.equal(todas.ocultas, 0);
});

test('las cuentas se agrupan por sucursal y la búsqueda mira nombre, usuario y sucursal', () => {
  const cuentas = [
    cuenta('t1', 'Taquilla principal', { branch: 'Matriz Puebla' }),
    cuenta('p1', 'Puerta A', { branch: 'Matriz Puebla' }),
    cuenta('t2', 'Taquilla Angelópolis', { branch: 'Sucursal Angelópolis' }),
    cuenta('e1', 'Escáner de respaldo'),
  ];
  const g = agruparCuentas(cuentas, '');
  assert.deepEqual(
    g.map((x) => [x.sucursal, x.cuentas.length]),
    [
      ['Matriz Puebla', 2],
      ['Sucursal Angelópolis', 1],
      ['Sin sucursal', 1],
    ]
  );
  assert.equal(agruparCuentas(cuentas, 'ANGELÓPOLIS').length, 1);
  assert.equal(agruparCuentas(cuentas, 'e1@ejemplo').length, 1);
  assert.equal(agruparCuentas(cuentas, 'no existe').length, 0);
});

test('el resumen cuenta cuentas, bóveda y deshabilitadas', () => {
  const r = resumenCuentas([
    cuenta('a', 'A', { inVault: true }),
    cuenta('b', 'B', { inVault: true, active: false }),
    cuenta('c', 'C'),
  ]);
  assert.deepEqual(r, { total: 3, enBoveda: 2, deshabilitadas: 1 });
});

test('los hilos se separan en abiertos y resueltos y el punto dice la urgencia', () => {
  const hilos = [
    { id: '1', status: 'ABIERTO', priority: 'URGENTE' },
    { id: '2', status: 'EN_ATENCION', priority: 'ALTA' },
    { id: '3', status: 'RESUELTO', priority: 'URGENTE' },
  ] as never[];
  assert.equal(hilosDe(hilos, 'abiertos').length, 2);
  assert.equal(hilosDe(hilos, 'resueltos').length, 1);
  assert.equal(tonoDeHilo({ status: 'ABIERTO', priority: 'URGENTE' }), 'urgente');
  assert.equal(tonoDeHilo({ status: 'ABIERTO', priority: 'ALTA' }), 'alta');
  assert.equal(tonoDeHilo({ status: 'RESUELTO', priority: 'URGENTE' }), 'hecho');
  assert.equal(tonoDeHilo({ status: 'ABIERTO', priority: 'NORMAL' }), 'normal');
});

test('el avance del protocolo y el texto de último ingreso', () => {
  assert.deepEqual(avancePasos([{ done: true }, { done: false }, { done: false }]), {
    hechos: 1,
    total: 3,
    porcentaje: 33,
  });
  assert.equal(avancePasos([]).porcentaje, 0);
  assert.equal(
    entroTexto('2026-12-21T00:00:00Z', () => 'hace 3 h'),
    'Entró hace 3 h'
  );
  assert.equal(
    entroTexto(null, () => 'x'),
    null
  );
});
