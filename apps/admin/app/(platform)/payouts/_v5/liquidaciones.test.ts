import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  descontadaEn,
  esPagable,
  estadoDe,
  leerGenerada,
  leerLiquidacion,
  leerLiquidaciones,
  mesDe,
  mesesCerrados,
  primeraPagable,
  rangoDe,
  resumir,
  tipoDe,
  type Liquidacion,
  mesEnCurso,
} from './liquidaciones.ts';

const base = (extra: Partial<Liquidacion> = {}): Liquidacion => ({
  id: 'p1',
  bruto: 1000,
  comision: 100,
  neto: 900,
  moneda: 'MXN',
  mezclada: false,
  estado: 'PENDING',
  referencia: null,
  desde: '2026-11-01T06:00:00.000Z',
  hasta: '2026-12-01T05:59:59.999Z',
  ...extra,
});

test('una liquidación sin importes no se lee', () => {
  assert.equal(leerLiquidacion({ id: 'x', grossRevenue: 1, commission: 0 }), null);
  const l = leerLiquidacion({
    id: 'x',
    grossRevenue: '1000',
    commission: '100',
    netAmount: '900',
    currency: 'MXN',
    status: 'PENDING',
  });
  assert.equal(l?.neto, 900);
});

test('sin ventas en ninguna moneda la liquidación no se marca como varias monedas', () => {
  const lista = leerLiquidaciones({
    currencies: [],
    payouts: [
      {
        id: 'x',
        grossRevenue: 0,
        commission: 0,
        netAmount: 0,
        currencyAmbiguous: true,
        status: 'PENDING',
      },
    ],
  });
  assert.equal(lista[0]?.mezclada, false);
  assert.equal(lista[0]?.moneda, 'MXN');
});

test('el tipo de saldo: a favor, en contra, aplicado y en cero', () => {
  assert.equal(tipoDe(base()), 'favor');
  assert.equal(tipoDe(base({ neto: -200 })), 'contra');
  assert.equal(
    tipoDe(base({ neto: -200, estado: 'COMPLETED', referencia: 'ARRASTRADO:p9' })),
    'aplicado'
  );
  assert.equal(tipoDe(base({ neto: 0 })), 'cero');
  assert.equal(descontadaEn(base({ referencia: 'ARRASTRADO:p9' })), 'p9');
  assert.equal(descontadaEn(base({ referencia: 'SPEI123' })), null);
});

test('solo se paga un saldo a favor abierto', () => {
  assert.equal(esPagable(base()), true);
  assert.equal(esPagable(base({ estado: 'PROCESSING' })), true);
  assert.equal(esPagable(base({ estado: 'COMPLETED' })), false);
  assert.equal(esPagable(base({ neto: -1 })), false);
  assert.equal(esPagable(base({ neto: 0 })), false);
});

test('el estado dice «Saldo en contra» o «Saldo aplicado», nunca «Completo» para un saldo negativo', () => {
  assert.equal(estadoDe(base({ neto: -5 })).texto, 'Saldo en contra');
  assert.equal(estadoDe(base({ neto: -5, estado: 'COMPLETED' })).texto, 'Saldo aplicado');
  assert.equal(estadoDe(base({ neto: 0 })).texto, 'Sin saldo');
  assert.equal(estadoDe(base({ estado: 'COMPLETED' })).texto, 'Completo');
  assert.equal(estadoDe(base({ estado: 'COMPLETED' })).tono, 'ok');
});

test('por pagar y pagado cuentan solo lo que de verdad se paga', () => {
  const r = resumir([
    base({ id: 'a', neto: 900 }),
    base({ id: 'b', neto: 300, estado: 'PROCESSING' }),
    base({ id: 'c', neto: 500, estado: 'COMPLETED' }),
    base({ id: 'd', neto: -200 }),
    base({ id: 'e', neto: -50, estado: 'COMPLETED', referencia: 'ARRASTRADO:a' }),
  ]);
  assert.equal(r.porPagar, 1200);
  assert.equal(r.abiertas, 2);
  assert.equal(r.pagado, 500);
  assert.equal(r.completadas, 1);
  assert.equal(r.enContra, 200);
  assert.equal(r.mismaMoneda, true);
});

test('con varias monedas no se suman los importes', () => {
  const r = resumir([base(), base({ id: 'z', moneda: null, mezclada: true })]);
  assert.equal(r.variasMonedas, true);
  assert.equal(r.mismaMoneda, false);
});

test('el mes y el rango del periodo salen en hora de México', () => {
  assert.equal(mesDe(base()), 'Noviembre 2026');
  assert.equal(rangoDe(base()), '1 – 30 nov 2026');
  assert.equal(mesDe(undefined), null);
});

test('los meses a generar son los doce ya cerrados, sin el mes en curso', () => {
  const m = mesesCerrados(new Date('2026-12-21T18:00:00.000Z'));
  assert.equal(m.length, 12);
  assert.deepEqual([m[0]!.mes, m[0]!.anio], [11, 2026]);
  assert.deepEqual([m[1]!.mes, m[1]!.anio], [10, 2026]);
  assert.deepEqual([m[11]!.mes, m[11]!.anio], [12, 2025]);
  const enero = mesesCerrados(new Date('2027-01-05T18:00:00.000Z'));
  assert.deepEqual([enero[0]!.mes, enero[0]!.anio], [12, 2026]);
});

test('la liquidación generada trae el neto del periodo y lo arrastrado', () => {
  const g = leerGenerada({
    period: '2026/11',
    summary: { periodNet: 800, carriedBalance: -100, netAmount: 700 },
  });
  assert.deepEqual(g, {
    periodo: '2026/11',
    netoDelPeriodo: 800,
    saldoArrastrado: -100,
    neto: 700,
  });
  assert.equal(leerGenerada({ summary: {} }), null);
});

test('se abre sola la primera liquidación que se puede pagar', () => {
  assert.equal(primeraPagable([base({ id: 'a', estado: 'COMPLETED' }), base({ id: 'b' })]), 'b');
  assert.equal(primeraPagable([base({ estado: 'COMPLETED' })]), null);
});

test('el mes en curso se liquida desde el primero del siguiente, en hora de México', () => {
  assert.deepEqual(mesEnCurso(new Date('2026-12-28T18:00:00Z')), {
    nombre: 'diciembre',
    desde: '1 de enero',
  });
  // 31 de diciembre a las 20:00 en México ya es enero en UTC.
  assert.equal(mesEnCurso(new Date('2027-01-01T02:00:00Z')).nombre, 'diciembre');
});
