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

test('cada módulo tiene color y su dibujo en claro y oscuro', () => {
  const raiz = join(import.meta.dirname, '../../..');
  const css = readFileSync(join(import.meta.dirname, 'color.scss'), 'utf8');
  const fuente = readFileSync(join(import.meta.dirname, 'color.ts'), 'utf8');
  const ids = [...new Set([...fuente.matchAll(/\['\/[^']*', '([a-z_]+)'\]/g)].map((m) => m[1]!))];
  assert.ok(ids.length > 25);
  for (const id of ids) {
    assert.ok(css.includes(`  ${id} #`), `sin color: ${id}`);
    for (const tema of ['claro', 'oscuro'])
      for (const lado of [64, 128, 192])
        assert.ok(
          existsSync(join(raiz, `public/iconos-v5/${id}-${tema}-${lado}.webp`)),
          `${id}-${tema}-${lado}`
        );
  }
});

test('las pantallas del catálogo no repiten el dibujo de otra', () => {
  const rutas = ['/analytics', '/calendar', '/events/series', '/artistas', '/promotores', '/maps'];
  const otras = ['/scanner', '/clientes', '/resale', '/automations', '/settings/content'];
  const dinero = ['/dinero/conciliacion', '/dinero/cargos', '/dinero/iva', '/dinero/comisiones'];
  const vistos = [...rutas, ...otras, ...dinero, '/venues', '/events', '/reports'].map(iconoDeRuta);
  assert.equal(new Set(vistos).size, vistos.length);
});
