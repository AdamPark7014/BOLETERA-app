import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  altaVacia,
  avanceAbono,
  borradorDe,
  claveDe,
  cuerpoDeAlta,
  cuerpoDeGuardado,
  descripcionDeCambios,
  hayCambios,
  leerAbono,
  leerAbonos,
  leerEventos,
  opcionesDeMoneda,
  precioTexto,
  problemaDe,
  problemasDeAlta,
  vendidosTexto,
  vigenciaTexto,
} from './abonos.ts';

const aLocal = (iso: string) => iso.slice(0, 16);
const aIso = (local: string) => `${local}:00.000Z`;

const crudo = (extra: Record<string, unknown> = {}) => ({
  id: 'a1',
  name: 'Abono Temporada 2027',
  slug: 'abono-temporada-2027',
  description: 'Seis funciones',
  seasonLabel: '2027',
  startsAt: '2027-03-01T06:00:00.000Z',
  endsAt: '2027-12-01T05:59:00.000Z',
  price: '4990.00',
  currency: 'MXN',
  maxQuantity: 400,
  soldQuantity: 138,
  benefits: 'Entrada anticipada',
  active: true,
  events: [
    { event: { id: 'e1', title: 'Daniel Boaventura' } },
    { event: { id: 'e2', title: 'Cascanueces' } },
  ],
  ...extra,
});

test('un abono se lee con sus funciones y descarta filas sin nombre o sin id', () => {
  const a = leerAbono(crudo())!;
  assert.equal(a.precio, 4990);
  assert.deepEqual(
    a.eventos.map((e) => e.titulo),
    ['Daniel Boaventura', 'Cascanueces']
  );
  assert.equal(leerAbono({ id: 'x' }), null);
  assert.equal(leerAbonos([crudo(), null, { name: 'sin id' }]).length, 1);
  assert.deepEqual(leerAbonos({ no: 'lista' }), []);
  assert.deepEqual(leerEventos([{ id: 'e', title: 'T' }, { id: 'sin título' }]), [
    { id: 'e', titulo: 'T' },
  ]);
});

test('los beneficios que llegan como objeto se muestran como texto y active=false apaga el abono', () => {
  assert.equal(leerAbono(crudo({ benefits: { a: 1 } }))!.beneficios, '{"a":1}');
  assert.equal(leerAbono(crudo({ active: false }))!.activo, false);
  assert.equal(leerAbono(crudo({ active: undefined }))!.activo, true);
});

test('el avance y los textos de venta salen del cupo y los vendidos', () => {
  const a = leerAbono(crudo())!;
  assert.equal(avanceAbono(a), 35);
  assert.equal(vendidosTexto(a), '138 de 400 vendidos');
  assert.equal(avanceAbono({ vendidos: 5, cupo: 0 }), null);
  assert.equal(vendidosTexto({ vendidos: 5, cupo: 0 }), '5 vendidos');
  assert.equal(avanceAbono({ vendidos: 900, cupo: 400 }), 100);
});

test('la vigencia se dice en días de México y el precio en pesos o en su moneda', () => {
  assert.equal(vigenciaTexto(leerAbono(crudo())!), '1 mar – 30 nov 2027');
  assert.equal(vigenciaTexto({ desde: null, hasta: null }), '—');
  assert.equal(precioTexto(4990, 'MXN'), '$4,990.00');
  assert.equal(precioTexto('120', 'USD'), '120.00 USD');
  assert.equal(precioTexto(null, 'MXN'), '—');
  assert.equal(opcionesDeMoneda('MXN').length, 15);
  assert.equal(opcionesDeMoneda('ARS')[0], 'ARS');
});

test('guardar valida lo obligatorio y que el fin sea posterior al inicio', () => {
  const base = borradorDe(leerAbono(crudo())!, aLocal);
  assert.equal(problemaDe(base, aIso), null);
  assert.match(problemaDe({ ...base, nombre: ' ' }, aIso) ?? '', /nombre/);
  assert.match(problemaDe({ ...base, hasta: base.desde }, aIso) ?? '', /termina antes/);
  assert.match(problemaDe({ ...base, precio: '-1' }, aIso) ?? '', /precio/);
  assert.match(problemaDe({ ...base, beneficios: '{roto' }, aIso) ?? '', /JSON/);
});

test('sin cambios no hay nada que guardar y el orden de las funciones no cuenta', () => {
  const base = borradorDe(leerAbono(crudo())!, aLocal);
  assert.equal(hayCambios(base, base), false);
  assert.equal(hayCambios({ ...base, eventos: [...base.eventos].reverse() }, base), false);
  assert.equal(hayCambios({ ...base, activo: false }, base), true);
});

test('el cuerpo del guardado no manda funciones si no se pudo cargar su lista', () => {
  const b = borradorDe(leerAbono(crudo())!, aLocal);
  assert.deepEqual(cuerpoDeGuardado(b, aIso, true).eventIds, ['e1', 'e2']);
  assert.equal('eventIds' in cuerpoDeGuardado(b, aIso, false), false);
  assert.equal(cuerpoDeGuardado({ ...b, descripcion: ' ' }, aIso, false).description, null);
});

test('la línea de cambios dice de qué a qué', () => {
  const antes = borradorDe(leerAbono(crudo())!, aLocal);
  const despues = { ...antes, precio: '5490', cupo: 450, activo: false, eventos: ['e1'] };
  const linea = descripcionDeCambios(antes, despues, [], leerAbono(crudo())!.eventos, (l) => l);
  assert.match(linea, /Precio del abono: \$4,990\.00 → \$5,490\.00/);
  assert.match(linea, /Cupo del abono: 400 → 450/);
  assert.match(linea, /Abono activo: Sí → No/);
  assert.match(linea, /Eventos del abono: Daniel Boaventura · Cascanueces → Daniel Boaventura/);
});

test('el alta pide nombre, temporada, precio y una vigencia que termine después', () => {
  // 21-dic 12:00 en México; el resultado no depende de la zona del navegador.
  const hoy = new Date(Date.UTC(2026, 11, 21, 18));
  const a = altaVacia(hoy);
  assert.equal(a.desde, '2026-12-21');
  assert.equal(a.hasta, '2027-12-21');
  const p = problemasDeAlta(a);
  assert.deepEqual(Object.keys(p).sort(), ['nombre', 'precio', 'temporada']);
  assert.deepEqual(
    problemasDeAlta({ ...a, nombre: 'Abono Gala', temporada: '2027', precio: '1890' }),
    {}
  );
  assert.ok(
    problemasDeAlta({
      ...a,
      nombre: 'Abono Gala',
      temporada: '2027',
      precio: '1',
      hasta: '2026-01-01',
    }).hasta
  );
  const cuerpo = cuerpoDeAlta(
    { ...a, nombre: 'Abono Gala y Ballet', temporada: '2027', precio: '1890' },
    'x1',
    (local) => `${local.length === 16 ? `${local}:00` : local}-06:00`
  );
  assert.equal(cuerpo.slug, 'abono-gala-y-ballet-x1');
  assert.equal(cuerpo.price, 1890);
  assert.equal(cuerpo.startsAt, '2026-12-21T00:00:00-06:00');
  assert.equal(cuerpo.endsAt, '2027-12-21T23:59:59-06:00');
  // A las 23:30 de México ya es el día siguiente en UTC: la vigencia sigue empezando «hoy» de México.
  assert.equal(altaVacia(new Date(Date.UTC(2026, 11, 22, 5, 30))).desde, '2026-12-21');
  assert.equal(claveDe('Año Ñandú'), 'ano-nandu');
});

test('guardar no deja funciones fuera de la vigencia del abono y dice cuáles', () => {
  const base = borradorDe(leerAbono(crudo())!, aLocal);
  const conocidas = [
    { id: 'e1', titulo: 'Daniel Boaventura', inicio: '2027-05-10T02:00:00.000Z' },
    { id: 'e2', titulo: 'Cascanueces', inicio: '2026-12-22T02:00:00.000Z' },
  ];
  assert.match(problemaDe(base, aIso, conocidas) ?? '', /«Cascanueces».*fuera de la vigencia/);
  // La vigencia del borrador manda: al ampliarla hacia atrás la función entra.
  assert.equal(problemaDe({ ...base, desde: '2026-12-01T00:00' }, aIso, conocidas), null);
  // Una función sin inicio conocido no se juzga, y sin lista conocida todo sigue como antes.
  assert.equal(problemaDe(base, aIso, [{ id: 'e2', titulo: 'Cascanueces' }]), null);
  assert.equal(problemaDe(base, aIso), null);
});
