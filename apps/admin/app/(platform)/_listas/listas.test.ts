// Pruebas de la lógica pura de las listas del panel (Eventos, Órdenes, Reportes).
// Se corren con `node --test --experimental-strip-types` (script `test` del admin).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { archivosDe, arteDe, matizDe, posicionDe, rutaArte, srcJpg, srcsetDe } from './arte.ts';
import {
  centavos,
  cuenta,
  importe,
  pesos,
  pesosDeCentavos,
  pesosEje,
  porcentaje,
  porcentajesQueSuman,
} from './dinero.ts';
import {
  claveDiaMx,
  diaCorto,
  diasEntre,
  fechaHoraMx,
  haceCuanto,
  horaMx,
  partesDeClave,
  sumarDias,
} from './fechas.ts';
import {
  indicesDeEje,
  leerVentaPorDia,
  prepararBarras,
  techoCentavos,
  ventaDeVentana,
  type VentaPorDia,
} from './serie.ts';

test('el día de México corta a las 00:00 de UTC−6, no a las de UTC', () => {
  // 05:59:59Z del 20 es todavía el 19 en México; 06:00:00Z ya es el 20.
  assert.equal(claveDiaMx('2026-12-20T05:59:59.000Z'), '2026-12-19');
  assert.equal(claveDiaMx('2026-12-20T06:00:00.000Z'), '2026-12-20');
  assert.equal(claveDiaMx('2026-12-21T05:59:59.999Z'), '2026-12-20');
  assert.equal(claveDiaMx(null), null);
  assert.equal(claveDiaMx('no es fecha'), null);
});

test('hora y fecha en México no dependen de la zona de quien las mira', () => {
  assert.equal(horaMx('2026-02-19T03:00:00Z'), '21:00');
  assert.equal(fechaHoraMx('2026-02-26T02:30:00Z'), 'mié 25 feb, 20:30 h');
  assert.equal(diaCorto('2026-02-19'), 'jue 19 feb');
  assert.equal(diaCorto('2026-02-30'), '2026-02-30');
});

test('sumar días y contar días cruzan mes y año', () => {
  assert.equal(sumarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(sumarDias('2026-03-01', -1), '2026-02-28');
  assert.equal(diasEntre('2026-12-20', '2026-12-21'), 1);
  assert.equal(diasEntre('2026-12-21', '2026-12-20'), -1);
  assert.deepEqual(partesDeClave('2024-02-29'), { anio: 2024, mes: 2, dia: 29, diaSemana: 4 });
});

test('«hace cuánto» usa el día de México para ayer y hoy', () => {
  const ahora = new Date('2026-12-21T07:30:00Z'); // 01:30 del 21 en México
  assert.equal(haceCuanto('2026-12-21T07:28:00Z', ahora), 'hace 2 min');
  assert.equal(haceCuanto('2026-12-21T07:30:00Z', ahora), 'ahora');
  // 05:00Z del 21 = 23:00 del 20: más de 2 h antes, pero ayer para México.
  assert.equal(haceCuanto('2026-12-21T05:00:00Z', ahora), 'hace 2 h');
  assert.equal(haceCuanto('2026-12-20T20:00:00Z', ahora), 'ayer 14:00');
  assert.equal(haceCuanto('2026-12-10T20:00:00Z', ahora), '10 dic, 14:00');
});

test('el dinero lleva centavos y no inventa ceros', () => {
  assert.equal(pesos('12122912.32'), '$12,122,912.32');
  assert.equal(pesos(1004.4), '$1,004.40');
  assert.equal(pesos(null), '—');
  assert.equal(pesos('abc'), '—');
  assert.equal(pesosDeCentavos(123456789), '$1,234,567.89');
  assert.equal(importe('  '), null);
});

test('los centavos enteros no arrastran decimales de punto flotante', () => {
  assert.equal(centavos('0.1') + centavos('0.2'), 30);
  assert.equal(centavos('1004.40'), 100440);
  assert.equal(centavos('basura'), 0);
});

test('ejes y porcentajes legibles', () => {
  assert.equal(pesosEje(0), '$0');
  assert.equal(pesosEje(900), '$900');
  assert.equal(pesosEje(25_000), '$25 mil');
  assert.equal(pesosEje(1_500_000), '$1.5 M');
  assert.equal(pesosEje(4_000_000), '$4 M');
  assert.equal(porcentaje(0, 100), '0%');
  assert.equal(porcentaje(0.4, 100), '<1%');
  assert.equal(porcentaje(50, 100), '50%');
  assert.equal(porcentaje(5, 0), '0%');
  assert.equal(cuenta(1918), '1,918');
  assert.equal(cuenta(null), '—');
});

test('el techo del eje es un número redondo que cubre el máximo', () => {
  assert.equal(techoCentavos(0), 100);
  assert.equal(techoCentavos(394_246_000), 500_000_000);
  assert.equal(techoCentavos(90_000), 100_000);
  assert.equal(techoCentavos(110_000), 200_000);
  assert.equal(techoCentavos(210_000), 250_000);
});

function venta(series: Array<[string, number, string, string?]>): VentaPorDia {
  return {
    timezone: 'America/Mexico_City',
    from: series[0]![0],
    to: series[series.length - 1]![0],
    days: series.length,
    series: series.map(([date, orders, amount, net]) => ({
      date,
      orders,
      amount,
      net: net ?? amount,
    })),
    totals: { orders: 0, amount: '0.00', commission: '0.00', refunds: '0.00', net: '0.00' },
  };
}

test('las barras suman exactamente lo mismo que el total, centavo por centavo', () => {
  const v = venta([
    ['2026-12-18', 2, '900.10'],
    ['2026-12-19', 2, '900.20'],
    ['2026-12-20', 37, '70604.92', '70584.92'],
  ]);
  const b = prepararBarras(v, '2026-12-21');
  assert.equal(b.total, 90_010 + 90_020 + 7_060_492);
  assert.equal(b.ordenes, 41);
  assert.equal(b.diasConVenta, 3);
  assert.equal(b.mejor?.fecha, '2026-12-20');
  assert.equal(b.techo, 10_000_000);
});

test('hoy (día en curso) no le gana a un día completo como «mejor día»', () => {
  const v = venta([
    ['2026-12-19', 3, '1000.00'],
    ['2026-12-20', 1, '5000.00'],
    ['2026-12-21', 9, '9000.00'],
  ]);
  const b = prepararBarras(v, '2026-12-21');
  assert.equal(b.mejor?.fecha, '2026-12-20');
  assert.equal(b.barras[2]!.esHoy, true);
  assert.equal(b.barras[2]!.esMejor, false);
  // Si hoy es lo único que vendió, entonces sí es el mejor.
  const solo = prepararBarras(
    venta([
      ['2026-12-20', 0, '0.00'],
      ['2026-12-21', 2, '300.00'],
    ]),
    '2026-12-21'
  );
  assert.equal(solo.mejor?.fecha, '2026-12-21');
});

test('un periodo sin ventas no tiene mejor día y no divide entre cero', () => {
  const b = prepararBarras(
    venta([
      ['2026-12-20', 0, '0.00'],
      ['2026-12-21', 0, '0.00'],
    ]),
    '2026-12-21'
  );
  assert.equal(b.mejor, null);
  assert.equal(b.diasConVenta, 0);
  assert.ok(b.barras.every((x) => x.alto === 0));
});

test('una respuesta con otra forma se rechaza en vez de pintar basura', () => {
  assert.equal(leerVentaPorDia(null), null);
  assert.equal(leerVentaPorDia({ series: 'x', totals: {} }), null);
  assert.equal(
    leerVentaPorDia({ series: [{ date: 'ayer', orders: 1, amount: '1', net: '1' }], totals: {} }),
    null
  );
  const ok = leerVentaPorDia({
    series: [{ date: '2026-12-20', orders: 1, amount: '10.00', net: '9.00' }],
    totals: { orders: 1, amount: '10.00', commission: '1.00', refunds: '0.00', net: '9.00' },
  });
  assert.equal(ok?.series.length, 1);
  assert.equal(ok?.totals.net, '9.00');
});

test('las marcas del eje horizontal siempre incluyen la última y no se encimen', () => {
  assert.deepEqual(indicesDeEje(7, 7), [0, 1, 2, 3, 4, 5, 6]);
  const m30 = indicesDeEje(30, 6);
  assert.equal(m30[0], 0);
  assert.equal(m30[m30.length - 1], 29);
  assert.ok(m30.length <= 7);
  const m90 = indicesDeEje(90, 6);
  assert.equal(m90[m90.length - 1], 89);
  assert.ok(m90.every((x, i) => i === 0 || x > m90[i - 1]!));
  assert.deepEqual(indicesDeEje(0, 6), []);
});

const arteDePrueba = {
  id: 'abc',
  eventHue: 212,
  focal: { x: 0.3, y: 0.2 },
  variants: {
    web: {
      clean: {
        width: 1920,
        height: 1080,
        focal: { x: 0.61, y: 0.34 },
        jpg: '/media/art/abc/web-clean.jpg',
        webp: '/media/art/abc/web-clean.webp',
        avif: '/media/art/abc/web-clean.avif',
        widths: [640, 1280],
      },
    },
  },
};

test('el arte del evento arma srcset con anchos menores y el grande', () => {
  const arte = arteDe(arteDePrueba);
  const a = archivosDe(arte, 'web');
  assert.ok(a);
  const base = 'http://api.test/api/v1';
  assert.equal(
    srcsetDe(a, 'webp', base),
    'http://api.test/api/v1/media/art/abc/web-clean.webp?w=640 640w, http://api.test/api/v1/media/art/abc/web-clean.webp?w=1280 1280w, http://api.test/api/v1/media/art/abc/web-clean.webp 1920w'
  );
  assert.equal(srcJpg(a, 500, base), 'http://api.test/api/v1/media/art/abc/web-clean.jpg?w=640');
  assert.equal(srcJpg(a, 5000, base), 'http://api.test/api/v1/media/art/abc/web-clean.jpg');
  assert.equal(posicionDe(a, arte), '61% 34%');
  assert.equal(matizDe(arte), 212);
});

test('sin arte o con arte roto se usa el respaldo, nunca se lanza', () => {
  assert.equal(arteDe(null), null);
  assert.equal(arteDe('x'), null);
  assert.equal(arteDe({ id: 'x' }), null);
  assert.equal(archivosDe(arteDe({ variants: {} }), 'web'), null);
  assert.equal(
    archivosDe(arteDe({ variants: { web: { clean: { width: 10, jpg: '' } } } }), 'web'),
    null
  );
  assert.equal(matizDe(null), 38);
  assert.equal(matizDe({ eventHue: -10 }), 350);
  assert.equal(matizDe({ palette: { hue: 400 } }), 40);
  assert.equal(posicionDe(null, null), '50% 40%');
  assert.equal(rutaArte('http://a/api/v1/', '/media/art/x.jpg'), 'http://a/api/v1/media/art/x.jpg');
  assert.equal(rutaArte('http://a/api/v1', 'https://cdn.test/x.jpg'), 'https://cdn.test/x.jpg');
});

// Cuadre de cifras (21-12-2026): Órdenes («Venta de 30 días») y Reportes (la cifra grande) salen de la misma cuenta.
const SERIE_30: VentaPorDia = {
  timezone: 'America/Mexico_City',
  from: '2026-11-22',
  to: '2026-12-21',
  days: 30,
  series: [
    { date: '2026-12-10', orders: 80, amount: '12120000.00', net: '10000000.00' },
    { date: '2026-12-11', orders: 4, amount: '5992.48', net: '5000.00' },
  ],
  totals: {
    orders: 84,
    amount: '12125992.48',
    commission: '0.00',
    refunds: '0.00',
    net: '10005000.00',
  },
};
const CANALES_30 = [
  { total: 383615008, orders: 27 },
  { total: 484720000, orders: 3 },
  { total: 344264240, orders: 54 },
];

test('ventaDeVentana: el corte por día y el corte por canal dan la misma cifra', () => {
  const porDia = ventaDeVentana(SERIE_30, null);
  const porCanal = ventaDeVentana(null, CANALES_30);
  assert.deepEqual(porDia, { centavos: 1212599248, ordenes: 84 });
  assert.deepEqual(porCanal, porDia);
});

test('ventaDeVentana: con las dos fuentes manda el corte por día; sin ninguna no hay cifra', () => {
  assert.deepEqual(ventaDeVentana(SERIE_30, [{ total: 1, orders: 1 }]), {
    centavos: 1212599248,
    ordenes: 84,
  });
  assert.equal(ventaDeVentana(null, null), null);
  assert.deepEqual(ventaDeVentana(null, []), { centavos: 0, ordenes: 0 });
});

test('Órdenes y Reportes usan la misma cuenta de venta (ventaDeVentana) y ninguna tiene la suya', () => {
  const raiz = new URL('../', import.meta.url);
  for (const pantalla of ['orders/page.tsx', 'reports/page.tsx']) {
    const fuente = readFileSync(new URL(pantalla, raiz), 'utf8');
    assert.match(
      fuente,
      /ventaDeVentana\(/,
      `${pantalla} debe calcular la venta con ventaDeVentana`
    );
    assert.doesNotMatch(
      fuente,
      /centavos\(diaria\.totals\.amount\)|barras\.total\b/,
      `${pantalla} no debe sumar la venta por su cuenta`
    );
  }
});

test('la participación por canal suma 100 y lo mínimo no se pierde', () => {
  assert.deepEqual(porcentajesQueSuman([1, 1, 1]), ['34%', '33%', '33%']);
  assert.deepEqual(porcentajesQueSuman([999, 1]), ['100%', '<1%']);
  assert.deepEqual(porcentajesQueSuman([0, 0]), ['0%', '0%']);
});
