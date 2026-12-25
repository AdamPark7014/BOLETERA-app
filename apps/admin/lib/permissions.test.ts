import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasCapability, ordersReadOnly } from './permissions.ts';

test('Finanzas ve las órdenes, pero solo para leer', () => {
  assert.equal(hasCapability('FINANCE', 'orders.view'), true);
  assert.equal(ordersReadOnly('FINANCE'), true);
});

test('ver órdenes no le da otras capacidades a Finanzas', () => {
  for (const cap of ['org.manage', 'events.view', 'events.manage', 'reports.view'] as const) {
    assert.equal(hasCapability('FINANCE', cap), false, cap);
  }
});

test('los demás roles que ven órdenes siguen pudiendo actuar', () => {
  for (const role of ['ADMIN', 'SUPER_ADMIN', 'PROMOTER']) {
    assert.equal(ordersReadOnly(role), false, role);
  }
});
