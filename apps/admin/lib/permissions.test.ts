import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasCapability, orderActions } from './permissions.ts';

test('Finanzas ve las órdenes y devuelve dinero, como en el API; no las edita ni las cancela', () => {
  assert.equal(hasCapability('FINANCE', 'orders.view'), true);
  assert.deepEqual(orderActions('FINANCE'), { reembolsar: true, reenviar: false, cancelar: false });
});

test('ver órdenes no le da otras capacidades a Finanzas', () => {
  for (const cap of ['org.manage', 'events.view', 'events.manage', 'reports.view'] as const) {
    assert.equal(hasCapability('FINANCE', cap), false, cap);
  }
});

test('a los demás roles que ven órdenes no se les quita nada', () => {
  for (const role of ['ADMIN', 'SUPER_ADMIN', 'PROMOTER']) {
    assert.deepEqual(orderActions(role), {
      reembolsar: hasCapability(role, 'orders.refund'),
      reenviar: true,
      cancelar: true,
    });
  }
});
