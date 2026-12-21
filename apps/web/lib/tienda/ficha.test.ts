import assert from 'node:assert/strict';
import { test } from 'node:test';
import { precioFinal, resumirGrupo, totalesRecinto } from './ficha.ts';

const of = (id: string, p: number, libres: number | null, total: number | null, extra = {}) => ({
  id,
  basePrice: String(p / 1.2),
  allInPrice: p,
  remainingQuantity: libres,
  totalQuantity: total,
  ...extra,
});

test('precioFinal usa el final del API y cae al de lista', () => {
  assert.equal(precioFinal({ basePrice: '100.00', allInPrice: 120 }), 120);
  assert.equal(precioFinal({ basePrice: '100.00' }), 100);
  assert.equal(precioFinal({ basePrice: 'x' }), 0);
});

test('resumirGrupo: libres, aforo y barra', () => {
  const r = resumirGrupo([of('a', 1674, 39, 224)]);
  assert.equal(r.libres, 39);
  assert.equal(r.total, 224);
  assert.equal(r.pct, 17);
  assert.equal(r.agotada, false);
  assert.equal(r.pocas, false);
  assert.equal(r.desde, 1674);
});

test('resumirGrupo: familia con varias secciones y precios distintos', () => {
  const r = resumirGrupo([
    of('a', 900, 10, 100),
    of('b', 700, 5, 50),
    of('c', 700, 0, 50, { isAvailable: false }),
  ]);
  assert.equal(r.mejor.id, 'b');
  assert.equal(r.desde, 700);
  assert.equal(r.variosPrecios, true);
  assert.equal(r.libres, 15);
  assert.equal(r.total, 200);
  assert.equal(r.pocas, true);
});

test('resumirGrupo: agotada y barra mínima si quedan pocos', () => {
  assert.equal(resumirGrupo([of('a', 500, 0, 100)]).agotada, true);
  assert.equal(resumirGrupo([of('a', 500, 1, 1000)]).pct, 4);
});

test('resumirGrupo: sin cupo conocido no inventa barra', () => {
  const r = resumirGrupo([of('a', 500, null, null)]);
  assert.equal(r.libres, null);
  assert.equal(r.pct, null);
  assert.equal(r.pocas, false);
});

test('totalesRecinto: suma lo libre y el aforo; null si falta un dato', () => {
  assert.deepEqual(totalesRecinto([of('a', 1, 96 - 92, 96), of('b', 1, 39, 224)]), {
    libres: 43,
    total: 320,
  });
  assert.equal(totalesRecinto([]), null);
  assert.equal(totalesRecinto([of('a', 1, null, null)]), null);
  assert.deepEqual(totalesRecinto([of('a', 1, 5, null)]), { libres: 5, total: null });
  assert.deepEqual(totalesRecinto([of('a', 1, 7, 10, { isAvailable: false })]), {
    libres: 0,
    total: 10,
  });
});
