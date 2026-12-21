import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canalesTexto,
  cambiosDeFase,
  cuerpoDeFase,
  cupoTexto,
  faseNueva,
  faseValida,
  leerFases,
  lineaDeCambio,
  lineaDeTiempo,
  mismosCanales,
  type Fase,
} from './fases.ts';

const aLocal = (iso: string) => iso.slice(0, 16);
const aIso = (local: string) => `${local}:00.000Z`;

const fase = (extra: Partial<Fase> = {}): Fase => ({
  id: 'f1',
  nueva: false,
  nombre: 'Venta general',
  tipo: 'PUBLIC',
  codigo: '',
  desde: '2026-12-07T10:00',
  hasta: '2027-02-27T19:00',
  estado: 'ACTIVE',
  canales: [],
  cupo: null,
  maximoPorOrden: null,
  descuento: 0,
  prioridad: 2,
  notas: '',
  ...extra,
});

test('las fases se leen sin las que no traen fechas y los canales desconocidos se descartan', () => {
  const lista = leerFases(
    {
      phases: [
        {
          id: 'a',
          name: 'Preventa',
          startsAt: '2026-11-25T16:00:00.000Z',
          endsAt: '2026-12-07T05:59:00.000Z',
          kind: 'PRESALE',
          channels: ['WEB', 'RARO'],
          allocationPercent: 15,
        },
        { id: 'b', name: 'Sin fechas' },
      ],
    },
    aLocal
  );
  assert.equal(lista.length, 1);
  assert.deepEqual(lista[0]!.canales, ['WEB']);
  assert.equal(lista[0]!.cupo, 15);
  assert.equal(lista[0]!.prioridad, 100);
  assert.deepEqual(leerFases(null, aLocal), []);
});

test('una fase necesita nombre, fin posterior al inicio y topes dentro de rango', () => {
  assert.equal(faseValida(fase()), true);
  assert.equal(faseValida(fase({ nombre: '  ' })), false);
  assert.equal(faseValida(fase({ hasta: '2026-12-07T10:00' })), false);
  assert.equal(faseValida(fase({ cupo: 0 })), false);
  assert.equal(faseValida(fase({ cupo: 101 })), false);
  assert.equal(faseValida(fase({ descuento: 120 })), false);
  assert.equal(faseValida(fase({ maximoPorOrden: 0 })), false);
});

test('al guardar solo viaja lo que cambió y un código vacío se manda como nulo', () => {
  const base = fase({ codigo: 'AMIGOS' });
  assert.deepEqual(cambiosDeFase(base, base, aIso), {});
  const c = cambiosDeFase(
    { ...base, codigo: ' ', cupo: 20, hasta: '2027-02-27T20:00' },
    base,
    aIso
  );
  assert.deepEqual(c, { code: null, endsAt: '2027-02-27T20:00:00.000Z', allocationPercent: 20 });
});

test('el cuerpo de una fase nueva lleva todo y los canales vacíos significan todos', () => {
  const b = cuerpoDeFase(fase({ canales: [] }), aIso);
  assert.equal(b.name, 'Venta general');
  assert.deepEqual(b.channels, []);
  assert.equal(b.allocationPercent, null);
  assert.equal(b.code, null);
});

test('una fase nueva cierra al empezar el evento, o en una hora si el evento ya empezó', () => {
  const local = (d: Date) => d.toISOString().slice(0, 16);
  const ahora = new Date('2026-12-21T18:00:00.000Z');
  const futuro = faseNueva(local, '2027-02-28T03:00:00.000Z', ahora);
  assert.equal(futuro.hasta, '2027-02-28T03:00');
  assert.equal(futuro.tipo, 'PUBLIC');
  const empezado = faseNueva(local, '2026-12-20T03:00:00.000Z', ahora);
  assert.equal(empezado.tipo, 'DOOR');
  assert.equal(empezado.hasta, '2026-12-21T19:00');
  assert.equal(futuro.nueva, true);
});

test('las líneas de cambio dicen de qué a qué', () => {
  const base = fase();
  assert.equal(
    lineaDeCambio(fase({ nombre: 'Nueva' }), null, (c) => c),
    'Fase creada · Nueva'
  );
  const l = lineaDeCambio({ ...base, estado: 'ENDED', cupo: 20, canales: ['WEB'] }, base, (c) => c);
  assert.match(l, /Estado de la fase: Activa → Terminada/);
  assert.match(l, /Cupo de la fase: sin tope → 20 %/);
  assert.match(l, /Canales de la fase: Todos → WEB/);
});

test('los textos de canales y cupo', () => {
  assert.equal(
    canalesTexto([], (c) => c),
    'Todos'
  );
  assert.equal(
    canalesTexto(['A', 'B'], (c) => c.toLowerCase()),
    'a, b'
  );
  assert.equal(cupoTexto(null), 'sin tope');
  assert.equal(cupoTexto(15), '15 %');
  assert.equal(mismosCanales(['A', 'B'], ['B', 'A']), true);
  assert.equal(mismosCanales(['A'], ['A', 'B']), false);
});

test('la línea de tiempo reparte por duración, salta las canceladas y ubica hoy dentro de su tramo', () => {
  const dia = 24 * 60 * 60 * 1000;
  const t0 = Date.UTC(2026, 10, 25);
  const { tramos, hoy } = lineaDeTiempo(
    [
      { id: 'a', nombre: 'Preventa', desde: t0, hasta: t0 + 12 * dia, estado: 'ENDED' },
      {
        id: 'b',
        nombre: 'Venta general',
        desde: t0 + 12 * dia,
        hasta: t0 + 94 * dia,
        estado: 'ACTIVE',
      },
      { id: 'c', nombre: 'Cancelada', desde: t0, hasta: t0 + dia, estado: 'CANCELLED' },
    ],
    t0 + 40 * dia
  );
  assert.equal(tramos.length, 2);
  assert.ok(Math.abs(tramos.reduce((t, x) => t + x.ancho, 0) - 100) < 1e-9);
  assert.equal(tramos[0]!.izquierda, 0);
  assert.ok(hoy != null && hoy > tramos[1]!.izquierda && hoy < 100);
  assert.equal(lineaDeTiempo([], t0).hoy, null);
  assert.equal(
    lineaDeTiempo(
      [{ id: 'a', nombre: 'x', desde: t0, hasta: t0 + dia, estado: 'ACTIVE' }],
      t0 + 5 * dia
    ).hoy,
    null
  );
});
