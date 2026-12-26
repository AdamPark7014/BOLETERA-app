import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { puedeExportarVentas } from './sistema-exporta.ts';

test('el CSV de ventas, con correos de compradores, solo para quien administra', () => {
  for (const role of ['ADMIN', 'SUPER_ADMIN']) assert.equal(puedeExportarVentas(role), true, role);
  for (const role of [
    'FINANCE',
    'VENUE_MANAGER',
    'PROMOTER',
    'MARKETING',
    'AUDITOR',
    'SUPPORT',
    'TAQUILLA',
    'CUSTOMER',
    null,
  ]) {
    assert.equal(puedeExportarVentas(role), false, String(role));
  }
});

test('la pantalla de Ventas del sistema enseña «Exportar» con esa regla, no con reports.view', () => {
  const pantalla = readFileSync(
    new URL('../app/sistema/_panel/Ventas.tsx', import.meta.url),
    'utf8'
  );
  const boton = pantalla.slice(0, pantalla.indexOf('aria-label="Exportar ventas"'));
  assert.ok(boton.length > 0 && boton.includes('puedeExportarVentas(role) ? ('));
  assert.ok(!pantalla.includes("'reports.view'"));
});
