import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { hasCapability, orderActions, type Capability } from './permissions.ts';

const { modulosDe } = createRequire(import.meta.url)('@boletera/shared') as {
  modulosDe: (rol: string) => string[];
};

/** Módulo de la lista compartida (la que arma los menús de las apps) → permiso que abre esa pantalla en el panel. */
const PANTALLAS: Record<string, Capability> = {
  'admin.hoy': 'dashboard.view',
  'admin.eventos': 'events.view',
  'admin.calendario': 'events.manage',
  'admin.recintos': 'venues.view',
  'admin.inventario': 'inventory.operate',
  'admin.ordenes': 'orders.view',
  'admin.reembolsos': 'orders.refund',
  'admin.compradores': 'org.manage',
  'admin.reportes': 'reports.view',
  'admin.liquidaciones': 'payouts.view',
  'admin.conciliacion': 'finance.view',
};

// MARKETING, AUDITOR y SUPPORT no entran todavía al panel; el promotor usa /promotor.
for (const rol of [
  'SUPER_ADMIN',
  'ADMIN',
  'VENUE_MANAGER',
  'FINANCE',
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'SCANNER',
  'ARTIST',
  'CUSTOMER',
]) {
  test(`${rol}: el panel enseña los mismos módulos que las apps`, () => {
    const modulos = modulosDe(rol);
    for (const [modulo, cap] of Object.entries(PANTALLAS))
      assert.equal(hasCapability(rol, cap), modulos.includes(modulo), modulo);
  });
}

test('Finanzas ve las órdenes y devuelve dinero, como en el API; no las edita ni las cancela', () => {
  assert.equal(hasCapability('FINANCE', 'orders.view'), true);
  assert.deepEqual(orderActions('FINANCE'), { reembolsar: true, reenviar: false, cancelar: false });
});

test('ver órdenes no le da otras capacidades a Finanzas', () => {
  for (const cap of ['org.manage', 'events.view', 'events.manage', 'finance.view'] as const) {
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
