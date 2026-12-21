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

test('«se cobró, pero faltan los boletos» muestra el total, el motivo en llano y es urgente', () => {
  const t = textoDeIncidente(
    'order.settlement_failed',
    { totalAmount: 1200, reason: 'timeout', reasonCode: 'holds_lost', refundRequired: true },
    null
  );
  assert.equal(t.title, 'Se cobró, pero faltan los boletos');
  assert.match(t.detail, /las reservas ya habían vencido/);
  assert.match(t.nextStep, /el comprador ya pagó/);
  assert.match(t.nextStep, /Reembolsos por completar/);
  assert.equal(t.urgent, true);
  assert.deepEqual(t.cifras, { expected: 1200, settled: null, difference: null });
  // El motivo técnico (reason, reasonCode) no llega al texto.
  assert.ok(!t.detail.includes('timeout'));
  assert.ok(!t.detail.includes('holds_lost'));
});

test('un motivo que no se conoce no inventa la causa', () => {
  const t = textoDeIncidente(
    'order.settlement_failed',
    { totalAmount: 90, reasonCode: 'otro' },
    null
  );
  assert.match(t.detail, /no se pudieron emitir los boletos/);
  assert.ok(!t.detail.includes('otro'));
});

test('un fallo pasajero de la base no se marca urgente: se completa solo', () => {
  const t = textoDeIncidente(
    'order.settlement_failed',
    { totalAmount: 300, reasonCode: 'db_conflict', refundRequired: false },
    null
  );
  assert.equal(t.urgent, false);
  assert.match(t.nextStep, /se completa solo/);
  assert.ok(!t.detail.includes('db_conflict'));
});

test('un cobro incierto manda a revisar la pasarela y no ofrece devolver a ciegas', () => {
  const t = textoDeIncidente(
    'order.capture_uncertain',
    { totalAmount: 800, reason: 'ETIMEDOUT', intentId: 'abc' },
    null
  );
  assert.equal(t.title, 'No sabemos si se cobró');
  assert.match(t.nextStep, /Revísalo en CentumPay antes de devolver o volver a cobrar/);
  assert.equal(t.urgent, true);
  assert.deepEqual(t.cifras, { expected: 800, settled: null, difference: null });
  // El texto del error técnico no llega a quien revisa.
  assert.ok(!t.detail.includes('ETIMEDOUT'));
  assert.ok(!t.nextStep.toLowerCase().includes('marca como hecho'));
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
