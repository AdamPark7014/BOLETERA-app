import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionLabel, entityLabel } from './labels.ts';

test('los cobros con problema se rotulan en llano', () => {
  assert.equal(actionLabel('payment.duplicate_settlement'), 'Se cobró dos veces');
  assert.equal(actionLabel('order.settlement_failed'), 'Se cobró, pero faltan los boletos');
  assert.equal(actionLabel('payment.settlement_mismatch'), 'Cobro con monto distinto');
  assert.equal(actionLabel('payment.late_settlement'), 'Pago que llegó tarde');
  assert.equal(actionLabel('order.capture_uncertain'), 'No sabemos si se cobró');
  assert.equal(actionLabel('order.insufficient_inventory'), 'Pagó, pero ya no había boletos');
  assert.equal(actionLabel('order.paid_delivery'), 'Boletos entregados');
  assert.equal(actionLabel('order.paid_delivery_blocked'), 'Entrega rechazada');
});

test('una acción desconocida nunca se muestra con su clave técnica', () => {
  for (const clave of ['payment.algo_nuevo', 'ORDER_RARA', 'x.y.z']) {
    const texto = actionLabel(clave);
    assert.equal(texto, 'Cambio registrado');
  }
  assert.equal(entityLabel('ModeloNuevo'), 'Registro');
});
