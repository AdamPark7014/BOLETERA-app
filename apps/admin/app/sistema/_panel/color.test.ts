import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { iconoDeRuta } from './color.ts';

test('cada ruta toma el color de su módulo, y la más específica gana', () => {
  assert.equal(iconoDeRuta('/events/abc'), 'eventos');
  assert.equal(iconoDeRuta('/orders'), 'ordenes');
  assert.equal(iconoDeRuta('/orders/refunds'), 'reembolsos');
  assert.equal(iconoDeRuta('/eventos-x'), 'mas');
});

test('cada módulo tiene color e íconos en claro y oscuro', () => {
  const raiz = join(import.meta.dirname, '../../..');
  const css = readFileSync(join(import.meta.dirname, 'color.scss'), 'utf8');
  const rutas = ['/dashboard', '/events', '/orders', '/dinero/reembolsos', '/crm', '/calendar'];
  for (const ruta of [
    ...rutas,
    '/venues',
    '/reports',
    '/payouts',
    '/season',
    '/staff',
    '/scanner',
    '/clientes',
  ]) {
    const id = iconoDeRuta(ruta);
    assert.ok(css.includes(`${id} #`), `sin color: ${id}`);
    for (const tema of ['claro', 'oscuro'])
      assert.ok(existsSync(join(raiz, `public/iconos-v5/${id}-${tema}-128.webp`)), `${id}-${tema}`);
  }
});
