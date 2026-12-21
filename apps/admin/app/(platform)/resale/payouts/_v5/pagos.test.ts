import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TOPE_PAGOS,
  clabeCorta,
  detallePago,
  juntar,
  leerPago,
  leerPagos,
  montoTexto,
  problemaDeReferencia,
  resumirPendientes,
  vendedoresTexto,
} from './pagos.ts';

const fila = (extra: Record<string, unknown> = {}) => ({
  id: 'c1',
  publicId: 'BT-0219-45870',
  sellerPayout: '1530.00',
  fee: '120.00',
  currency: 'MXN',
  payoutStatus: 'PENDING',
  sellerClabe: '••••••••••••••3482',
  payoutReference: null,
  payoutPaidAt: null,
  completedAt: '2026-12-19T03:14:00.000Z',
  event: { title: 'Daniel Boaventura' },
  sellerId: 'u1',
  ...extra,
});

test('un pago se lee con el monto en centavos y descarta filas sin monto', () => {
  const p = leerPago(fila());
  assert.equal(p?.centavos, 153000);
  assert.equal(p?.pagado, false);
  assert.equal(p?.evento, 'Daniel Boaventura');
  assert.equal(leerPago({ id: 'x' }), null);
  assert.equal(leerPagos([fila(), { id: 'roto' }, null]).length, 1);
  assert.deepEqual(leerPagos(undefined), []);
});

test('la CLABE se ve con sus últimas cuatro cifras y, sin captura, avisa', () => {
  assert.equal(clabeCorta('••••••••••••••3482'), '····3482');
  assert.equal(clabeCorta(null), 'Sin CLABE');
});

test('el total por depositar suma centavos y cuenta vendedores distintos', () => {
  const r = resumirPendientes([
    leerPago(fila({ sellerPayout: '1530.10' }))!,
    leerPago(fila({ id: 'c2', sellerPayout: '1100.20', sellerId: 'u2' }))!,
    leerPago(fila({ id: 'c3', sellerPayout: '2640.00', sellerId: 'u1' }))!,
  ]);
  assert.equal(r.centavos, 527030);
  assert.equal(r.vendedores, 2);
  assert.equal(r.pagos, 3);
  assert.equal(r.otraMoneda, false);
  assert.equal(r.alMenos, false);
});

test('otra moneda no se suma a los pesos y se avisa; en el tope de la API se dice «al menos»', () => {
  const r = resumirPendientes([
    leerPago(fila())!,
    leerPago(fila({ id: 'c2', currency: 'USD', sellerPayout: '50', sellerId: 'u2' }))!,
  ]);
  assert.equal(r.centavos, 153000);
  assert.equal(r.otraMoneda, true);
  const muchos = Array.from({ length: TOPE_PAGOS }, (_, i) => leerPago(fila({ id: `p${i}` }))!);
  assert.equal(resumirPendientes(muchos).alMenos, true);
});

test('pendientes y pagados se juntan con lo más reciente primero', () => {
  const nuevo = leerPago(fila({ id: 'n', completedAt: '2026-12-20T10:00:00.000Z' }))!;
  const viejo = leerPago(fila({ id: 'v', completedAt: '2026-12-01T10:00:00.000Z' }))!;
  const pagado = leerPago(
    fila({
      id: 'p',
      payoutStatus: 'PAID',
      payoutPaidAt: '2026-12-10T10:00:00.000Z',
      completedAt: '2026-11-01T10:00:00.000Z',
    })
  )!;
  assert.deepEqual(
    juntar([viejo, nuevo], [pagado]).map((p) => p.id),
    ['n', 'p', 'v']
  );
});

test('la referencia SPEI es obligatoria y de máximo 120 caracteres', () => {
  assert.match(problemaDeReferencia('  ') ?? '', /referencia/);
  assert.equal(problemaDeReferencia(' 20270215-7731 '), null);
  assert.match(problemaDeReferencia('x'.repeat(121)) ?? '', /muy larga/);
});

test('textos: monto, vendedores y detalle', () => {
  assert.equal(montoTexto({ centavos: 153000, moneda: 'MXN' }), '$1,530.00');
  assert.equal(montoTexto({ centavos: 5000, moneda: 'USD' }), '$50.00 USD');
  assert.equal(vendedoresTexto(1), '1 vendedor');
  assert.equal(vendedoresTexto(3), '3 vendedores');
  assert.match(detallePago(leerPago(fila())!), /^BT-0219-45870 · /);
});
