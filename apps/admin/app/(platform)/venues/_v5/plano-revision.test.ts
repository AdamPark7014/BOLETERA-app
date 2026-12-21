import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chequeosDelPlano, textoDePildora } from './plano-revision.ts';

test('un plano sin avisos deja los cinco chequeos en «listo»', () => {
  const { chequeos, otros } = chequeosDelPlano([]);
  assert.equal(chequeos.length, 5);
  assert.ok(chequeos.every((c) => c.estado === 'listo' && c.detalle === null));
  assert.equal(otros.length, 0);
});

test('cada aviso cae en su chequeo y el error pesa más que el aviso', () => {
  const { chequeos } = chequeosDelPlano([
    { severity: 'warning', code: 'accessible_no_companion', message: 'A1 sin acompañante.' },
    { severity: 'error', code: 'accessible_shortfall', message: 'Faltan 4 plazas.' },
    { severity: 'warning', code: 'overlap', message: 'Dos butacas se encimen.' },
  ]);
  const por = Object.fromEntries(chequeos.map((c) => [c.id, c]));
  assert.equal(por.accesibles!.estado, 'error');
  assert.equal(por.accesibles!.detalle, 'Faltan 4 plazas.');
  assert.equal(por.accesibles!.cantidad, 1);
  assert.equal(por.posiciones!.cantidad, 1);
  assert.equal(por.butacas!.cantidad, 0);
  assert.equal(por.posiciones!.estado, 'aviso');
  assert.equal(por.butacas!.estado, 'listo');
});

test('un aviso sin código de accesibilidad se reconoce por su texto y lo demás va a «otros»', () => {
  const { chequeos, otros } = chequeosDelPlano([
    {
      severity: 'warning',
      message: 'La zona VIP (409 butacas) no tiene ninguna plaza accesible.',
    },
    { severity: 'warning', message: 'Algo que no encaja.' },
  ]);
  assert.equal(chequeos.find((c) => c.id === 'accesibles')!.estado, 'aviso');
  assert.deepEqual(
    otros.map((o) => o.message),
    ['Algo que no encaja.']
  );
});

test('la píldora dice errores antes que avisos y «Sin avisos» al final', () => {
  assert.equal(textoDePildora(2, 5), '2 errores');
  assert.equal(textoDePildora(1, 0), '1 error');
  assert.equal(textoDePildora(0, 1), '1 aviso');
  assert.equal(textoDePildora(0, 3), '3 avisos');
  assert.equal(textoDePildora(0, 0), 'Sin avisos');
});
