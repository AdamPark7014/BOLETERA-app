import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pareceClaveTecnica, textoDeIncidente } from './incidentes.ts';

test('un cobro doble se explica en llano, con qué hacer, y es urgente', () => {
  const t = textoDeIncidente('payment.duplicate_settlement', { amount: 450 }, null);
  assert.equal(t.title, 'Se cobró dos veces: devuelve uno');
  assert.match(t.detail, /otro cobro por la misma venta/);
  assert.match(t.nextStep, /devuelve el cobro repetido/);
  assert.equal(t.urgent, true);
  // Lo cobrado de más es lo que se suma en el encabezado del grupo.
  assert.deepEqual(t.cifras, { expected: null, settled: 450, difference: 450 });
  assert.equal(t.group.total, 'difference');
  assert.equal(t.group.totalNote, 'de más');
});

test('un cobro doble sin importe no inventa cifras', () => {
  const t = textoDeIncidente('payment.duplicate_settlement', { amount: null }, null);
  assert.deepEqual(t.cifras, { expected: null, settled: null, difference: null });
});

test('«se cobró, pero faltan los boletos» muestra el total de la orden y es urgente', () => {
  const t = textoDeIncidente(
    'order.settlement_failed',
    { totalAmount: 1200, reason: 'timeout' },
    null
  );
  assert.equal(t.title, 'Se cobró, pero faltan los boletos');
  assert.match(t.nextStep, /el comprador ya pagó/);
  assert.equal(t.urgent, true);
  assert.deepEqual(t.cifras, { expected: 1200, settled: null, difference: null });
  // El motivo técnico (reason) no llega al texto.
  assert.ok(!t.detail.includes('timeout'));
});

test('una acción desconocida usa un texto general y nunca su clave técnica', () => {
  const t = textoDeIncidente('payment.algo_nuevo', {}, null);
  const todo = [t.title, t.detail, t.nextStep, t.group.one, t.group.many].join(' ');
  assert.ok(!todo.includes('payment'));
  assert.ok(!todo.includes('algo_nuevo'));
  assert.equal(t.title, 'Cobro por revisar');
  assert.equal(t.urgent, false);
  assert.equal(t.cifras, null);
});

test('el mensaje del servidor solo se muestra si es una frase, no una clave', () => {
  assert.equal(
    textoDeIncidente('x.y', {}, 'El banco rechazó la confirmación.').detail,
    'El banco rechazó la confirmación.'
  );
  assert.ok(!textoDeIncidente('x.y', {}, 'payment.late_settlement').detail.includes('payment'));
  assert.ok(!textoDeIncidente('x.y', {}, 'ORDER_SETTLEMENT_FAILED').detail.includes('ORDER'));
});

test('pareceClaveTecnica distingue claves de frases', () => {
  assert.equal(pareceClaveTecnica('payment.duplicate_settlement'), true);
  assert.equal(pareceClaveTecnica('order_without_payment'), true);
  assert.equal(pareceClaveTecnica('access.qr.reissued_by_staff'), true);
  assert.equal(pareceClaveTecnica('El cobro llegó tarde'), false);
  assert.equal(pareceClaveTecnica(''), false);
});
