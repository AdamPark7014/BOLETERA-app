import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  acumular,
  armarDecisiones,
  eventoConFecha,
  haceCuanto,
  leerFaltaCuenta,
  leerOrdenes,
  leerReembolsos,
  llevaPendiente,
  ritmoDe,
  trazo,
  yaEsViejo,
} from './sistema-hoy.ts';

const AHORA = Date.parse('2026-12-25T18:00:00Z');
const NADA = { filas: [], total: 0 };

test('lee las órdenes del sobre del API con lo cobrado y, si no hay, lo esperado', () => {
  const r = leerOrdenes({
    total: 7,
    data: [
      {
        id: 'a',
        buyerName: 'Jorge',
        channel: 'WEB',
        ticketCount: 2,
        chargedAmount: '3348',
        expectedAmount: '1',
        createdAt: '2026-12-25T16:00:00Z',
        event: { title: 'Jazz' },
      },
      { id: 'b', chargedAmount: null, expectedAmount: '1339.2' },
      { sinId: true },
    ],
  });
  assert.equal(r.total, 7);
  assert.equal(r.filas.length, 2);
  assert.equal(r.filas[0]!.monto, 3348);
  assert.equal(r.filas[1]!.monto, 1339.2);
  assert.equal(r.filas[1]!.quien, 'Comprador sin nombre');
});

test('decisiones: primero lo cobrado sin boleto y los totales cuentan lo que no cabe', () => {
  const { filas, total } = armarDecisiones({
    porReembolsar: {
      total: 3,
      filas: [
        {
          id: 'o1',
          quien: 'Jorge',
          evento: 'Jazz',
          canal: 'WEB',
          boletos: 2,
          monto: 3348,
          desde: '2026-12-25T16:00:00Z',
        },
      ],
    },
    reembolsos: leerReembolsos({
      hasMore: false,
      data: [
        {
          id: 'r2',
          amount: '10',
          requestedAt: '2026-12-24T00:00:00Z',
          order: { id: 'o3', buyerName: 'Raúl', event: { title: 'Comedia' } },
        },
        {
          id: 'r1',
          amount: '20',
          requestedAt: '2026-12-20T00:00:00Z',
          order: { id: 'o2', buyerName: 'Lucía' },
        },
      ],
    }),
    sinRed: 1,
    sinConfirmar: {
      total: 2,
      filas: [
        {
          id: 'p1',
          quien: 'Diego',
          evento: 'Jazz',
          canal: 'WEB',
          boletos: 1,
          monto: 100,
          desde: '2026-12-25T17:00:00Z',
        },
        {
          id: 'p2',
          quien: 'Karla',
          evento: 'Jazz',
          canal: 'WEB',
          boletos: 1,
          monto: 50,
          desde: '2026-12-25T17:15:00Z',
        },
      ],
    },
    zonas: [
      { id: 'z1', titulo: 'Agotado', nombre: 'Balcón', href: '/events/e1' },
      { id: 'z2', titulo: 'Agotado', nombre: 'Luneta', href: '/events/e2' },
    ],
  });
  assert.deepEqual(
    filas.map((f) => f.clave),
    ['sb-o1', 'sb-mas', 're-r1', 're-r2', 'sin-red', 'pagos', 'aviso-Agotado']
  );
  assert.equal(total, 3 + 2 + 1 + 2 + 1);
  assert.equal(filas[0]!.detalle, '2 boletos de Jazz · comprados en la web');
  const pagos = filas.find((f) => f.clave === 'pagos')!;
  assert.equal(pagos.titulo, '2 pagos sin confirmar');
  assert.equal(pagos.detalle, 'Diego y Karla');
  assert.equal(pagos.monto, 150);
});

test('quien lleva más esperando su boleto va primero y el aviso dice de qué evento es', () => {
  const orden = (id: string, desde: string) => ({
    id,
    quien: id,
    evento: 'Jazz',
    canal: 'WEB',
    boletos: 1,
    monto: 10,
    desde,
  });
  const { filas } = armarDecisiones({
    porReembolsar: {
      total: 2,
      filas: [orden('nueva', '2026-12-25T17:00:00Z'), orden('vieja', '2026-12-04T17:00:00Z')],
    },
    reembolsos: { filas: [], hayMas: false },
    sinRed: 0,
    sinConfirmar: NADA,
    zonas: [
      {
        id: 'z1',
        titulo: 'Agotado',
        nombre: 'General',
        evento: 'Clásico Regio',
        href: '/events/e1',
      },
    ],
  });
  assert.deepEqual(
    filas.map((f) => f.clave),
    ['sb-vieja', 'sb-nueva', 'aviso-Agotado']
  );
  assert.equal(filas[2]!.titulo, 'Agotado: General');
  assert.equal(filas[2]!.detalle, 'Clásico Regio');
});

test('sin nada pendiente, cero', () => {
  const r = armarDecisiones({
    porReembolsar: NADA,
    reembolsos: { filas: [], hayMas: false },
    sinRed: 0,
    sinConfirmar: NADA,
    zonas: [],
  });
  assert.deepEqual(r, { filas: [], total: 0 });
});

test('hace cuánto y cuándo ya es viejo', () => {
  assert.equal(haceCuanto('2026-12-25T17:15:00Z', AHORA), 'hace 45 min');
  assert.equal(haceCuanto('2026-12-25T16:00:00Z', AHORA), 'hace 2 h');
  assert.equal(haceCuanto('2026-12-24T18:00:00Z', AHORA), 'hace 1 día');
  assert.equal(haceCuanto('2026-12-22T18:00:00Z', AHORA), 'hace 3 días');
  assert.equal(haceCuanto(null, AHORA), '');
  assert.equal(yaEsViejo('2026-12-23T18:00:00Z', AHORA), true);
  assert.equal(yaEsViejo('2026-12-24T18:00:00Z', AHORA), false);
});

test('el avance del evento usa los cortes del API', () => {
  const e = { vendidos: 10, empieza: '2027-01-20T02:00:00Z' };
  const cerca = { vendidos: 10, empieza: '2026-12-28T02:00:00Z' };
  const con = (paceDelta: number, evento = e) =>
    ritmoDe({ paceDelta, expectedPace: 0.5 }, true, evento, AHORA).texto;
  // El rojo se guarda para hoy, mañana y pasado: con tiempo por delante se vigila.
  assert.equal(con(-0.85, cerca), 'Urge vender');
  assert.equal(con(-0.85), 'Va lento');
  assert.equal(con(-0.2, cerca), 'Va lento');
  // Esta semana y con más de la mitad del aforo por debajo ya no espera (4 días y <1 % contra 77 %).
  const cuatroDias = { ...e, empieza: '2026-12-30T02:00:00Z' };
  assert.equal(con(-0.76, cuatroDias), 'Urge vender');
  assert.equal(con(-0.3, cuatroDias), 'Va lento');
  assert.equal(con(-0.2), 'Va lento');
  assert.equal(con(0.02), 'Al corriente');
  // 15 % vendido contra 23 % esperado no es «al corriente»; 45 % contra 50 % sí.
  assert.equal(ritmoDe({ paceDelta: -0.08, expectedPace: 0.23 }, true, e, AHORA).texto, 'Va lento');
  assert.equal(con(-0.05), 'Al corriente');
  assert.equal(con(0.08), 'Adelantado');
  assert.equal(ritmoDe(undefined, false, e, AHORA).texto, 'Sin publicar');
});

test('sin ventas o sin con qué comparar, nunca en verde ni azul', () => {
  const manana = { vendidos: 0, empieza: '2026-12-27T02:00:00Z' }; // 26-12 20:00 en México
  const lejos = { vendidos: 0, empieza: '2027-01-20T02:00:00Z' };
  const enCero = { paceDelta: 0, expectedPace: 0 };
  assert.deepEqual(ritmoDe(enCero, true, manana, AHORA), {
    texto: 'Urge vender',
    tono: 'bad',
    esperado: null,
  });
  assert.equal(ritmoDe(enCero, true, lejos, AHORA).texto, 'Sin ventas aún');
  assert.equal(ritmoDe(undefined, true, lejos, AHORA).tono, 'gris');
  assert.deepEqual(ritmoDe(enCero, true, { ...lejos, vendidos: 3 }, AHORA), {
    texto: 'En venta',
    tono: 'ok',
    esperado: null,
  });
});

test('sin vender nada: rojo hasta pasado mañana, ámbar en la semana si ya debía llevar 30 %', () => {
  const con = (expectedPace: number, empieza: string) => {
    const r = ritmoDe(
      { paceDelta: -expectedPace, expectedPace },
      true,
      { vendidos: 0, empieza },
      AHORA
    );
    return `${r.texto} ${r.tono}`;
  };
  const lejos = '2027-01-20T02:00:00Z';
  const cerca = '2026-12-28T02:00:00Z';
  const estaSemana = '2026-12-30T02:00:00Z';
  assert.equal(con(0.4, cerca), 'Urge vender bad');
  assert.equal(con(0.69, estaSemana), 'Urge vender bad');
  assert.equal(con(0.69, lejos), 'Sin ventas aún warn');
  assert.equal(con(0.4, estaSemana), 'Sin ventas aún warn');
  assert.equal(con(0.2, estaSemana), 'Sin ventas aún warn');
  assert.equal(con(0.4, lejos), 'Sin ventas aún warn');
  assert.equal(con(0.05, lejos), 'Sin ventas aún gris');
});

test('decisiones: avisa de lo que abre hoy sin vender, no de lo de mañana ni de borradores', () => {
  const evento = (id: string, startsAt: string, vendidos = 0, publicado = true) => ({
    id,
    title: `Evento ${id}`,
    startsAt,
    capacidad: 1400,
    vendidos,
    publicado,
  });
  const con = (eventos: ReturnType<typeof evento>[]) =>
    armarDecisiones({
      porReembolsar: NADA,
      reembolsos: { filas: [], hayMas: false },
      sinRed: 0,
      sinConfirmar: NADA,
      zonas: [],
      eventos,
      ahora: AHORA,
    });
  const hoy = '2026-12-26T02:00:00Z'; // 25-12 20:00 en México
  const uno = con([
    evento('a', hoy),
    evento('b', '2026-12-27T02:00:00Z'),
    evento('c', hoy, 5),
    evento('d', hoy, 0, false),
  ]);
  assert.equal(uno.total, 1);
  assert.equal(uno.filas[0]!.titulo, 'Evento a es hoy y no ha vendido');
  assert.equal(uno.filas[0]!.detalle, '20:00 h · 0 de 1,400 boletos');
  assert.equal(uno.filas[0]!.href, '/events/a');
  const varios = con([evento('a', hoy), evento('b', hoy), evento('c', hoy)]);
  assert.equal(varios.filas[0]!.titulo, '3 eventos de hoy no han vendido');
  assert.equal(varios.filas[0]!.detalle, 'Evento a, Evento b y 1 más');
  assert.equal(varios.total, 1);
});

test('la cuenta de depósito que falta se avisa al final, y nunca sin saberlo', () => {
  assert.equal(leerFaltaCuenta({ name: 'Org', bankAccountNumber: null }), true);
  assert.equal(leerFaltaCuenta({ data: { name: 'Org', bankCode: '012' } }), false);
  assert.equal(leerFaltaCuenta(null), false);
  assert.equal(leerFaltaCuenta({ error: 'x' }), false);
  const { filas, total } = armarDecisiones({
    porReembolsar: NADA,
    reembolsos: { filas: [], hayMas: false },
    sinRed: 2,
    sinConfirmar: NADA,
    zonas: [],
    faltaCuenta: true,
  });
  assert.equal(filas.at(-1)!.titulo, 'Falta la cuenta de depósito');
  assert.equal(filas.at(-1)!.href, '/settings/payments');
  assert.equal(
    total,
    filas.reduce((s, f) => s + f.cuenta, 0)
  );
});

test('la curva acumulada y su trazo', () => {
  assert.deepEqual(acumular([{ value: 1 }, { value: 0 }, { value: 4 }]), [1, 1, 5]);
  const t = trazo([0, 10], 3, 10, 112, 62, 6);
  assert.equal(t.d, 'M6.0 56.0L56.0 6.0');
  assert.deepEqual(t.fin, { x: 56, y: 6 });
  assert.equal(trazo([], 3, 10, 100, 50).d, '');
});

test('varias zonas del mismo evento lo nombran una sola vez', () => {
  const zona = (id: string, nombre: string, evento: string) => ({
    id,
    titulo: 'Inventario bajo',
    nombre,
    evento,
    href: '/events/e1',
  });
  const { filas } = armarDecisiones({
    porReembolsar: NADA,
    reembolsos: { filas: [], hayMas: false },
    sinRed: 0,
    sinConfirmar: NADA,
    zonas: [
      zona('z1', 'Palco Diamante', 'Gran Festival — Noche de Gala'),
      zona('z2', 'Mesa Platino', 'Gran Festival — Noche de Gala'),
      zona('z3', 'General', 'Jazz'),
    ],
  });
  assert.equal(filas[0]!.titulo, 'Inventario bajo: 3 zonas');
  assert.equal(filas[0]!.detalle, 'Gran Festival y Jazz');
});

test('una caja abierta desde ayer entra a la lista; la de hoy no', () => {
  const con = (cajas: string[]) =>
    armarDecisiones({
      porReembolsar: NADA,
      reembolsos: { filas: [], hayMas: false },
      sinRed: 0,
      sinConfirmar: NADA,
      zonas: [],
      cajas,
      ahora: AHORA,
    });
  assert.equal(con(['2026-12-25T15:00:00Z']).total, 0);
  const r = con(['2026-12-20T15:00:00Z', '2026-12-10T15:00:00Z']);
  assert.equal(r.total, 1);
  assert.equal(r.filas[0]!.titulo, '2 cajas siguen abiertas sin corte');
  assert.equal(r.filas[0]!.desde, '2026-12-10T15:00:00Z');
});

test('con dinero y sin boletos no se dice «sin ventas»', () => {
  const r = ritmoDe(
    { paceDelta: -0.5, expectedPace: 0.6, grossRevenue: 9900 },
    true,
    { vendidos: 0, empieza: '2027-01-05T02:00:00Z' },
    AHORA
  );
  assert.equal(r.texto, 'Cobrado sin boletos');
});

test('una zona agotada dice de qué fecha es, salvo que dos funciones se llamen igual', () => {
  const jazz = { title: 'Jazz', startsAt: '2027-02-26T02:30:00Z' };
  assert.deepEqual(eventoConFecha('Jazz', [jazz]), { evento: 'Jazz', empieza: jazz.startsAt });
  assert.deepEqual(eventoConFecha('Jazz', [jazz, jazz]), { evento: 'Jazz' });
  assert.deepEqual(eventoConFecha('Rock', [jazz]), { evento: 'Rock' });
  const { filas } = armarDecisiones({
    porReembolsar: NADA,
    reembolsos: { filas: [], hayMas: false },
    sinRed: 0,
    sinConfirmar: NADA,
    zonas: [
      {
        id: 'z',
        titulo: 'Agotado',
        nombre: 'General',
        href: '/events/e',
        ...eventoConFecha('Jazz', [jazz]),
      },
    ],
    ahora: AHORA,
  });
  // 20:30 del 25 en México, aunque en UTC ya sea 26.
  assert.equal(filas[0]?.detalle, 'Jazz · jue 25 feb');
});

test('una venta pendiente dice cuánto lleva desde el segundo día', () => {
  assert.equal(llevaPendiente('PENDING', '2026-12-25T10:00:00Z', AHORA), '');
  assert.equal(llevaPendiente('PENDING', '2026-12-24T10:00:00Z', AHORA), '1 día');
  assert.equal(llevaPendiente('PENDING', '2026-12-16T10:00:00Z', AHORA), '9 días');
  assert.equal(llevaPendiente('COMPLETED', '2026-12-16T10:00:00Z', AHORA), '');
  assert.equal(llevaPendiente('PENDING', null, AHORA), '');
});

test('con todo vendido dice «Agotado», no «Adelantado»', () => {
  const fila = { paceDelta: 0.3, expectedPace: 0.7 };
  const e = { vendidos: 2400, empieza: '2027-01-08T02:00:00Z' };
  assert.deepEqual(ritmoDe(fila, true, { ...e, capacidad: 2400 }, AHORA), {
    texto: 'Agotado',
    tono: 'ok',
    esperado: null,
  });
  assert.equal(ritmoDe(fila, true, { ...e, capacidad: 2500 }, AHORA).texto, 'Adelantado');
});
