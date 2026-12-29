import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atrasDe, MAS, pestanaDe, pestanasDeReportes, pestanasPropias } from './sistema-atras.ts';

test('atrás sube un nivel y las pantallas de un solo nivel vuelven a «Más»', () => {
  const casos: [string, string | null, string][] = [
    ['/reports', null, MAS],
    ['/reports/egress', null, '/reports'],
    ['/events/new', null, '/events'],
    ['/events/new/ia', null, '/events/new'],
    ['/events/abc/edit', null, '/events/abc'],
    ['/events/abc', 'fases', '/events/abc'],
    ['/events/series/s1', null, '/events/series'],
    ['/orders/o1', null, '/orders'],
    ['/venues/v1/map', null, '/venues/v1'],
    ['/salas/e1', null, '/clientes'],
    ['/settings/organization', null, MAS],
    ['/dinero/iva', null, MAS],
  ];
  for (const [ruta, seccion, esperado] of casos) {
    assert.equal(atrasDe(ruta, seccion), esperado, ruta);
  }
});

test('la barra enciende el módulo de la pantalla', () => {
  assert.equal(pestanaDe('/events/abc/edit'), 'eventos');
  assert.equal(pestanaDe('/orders/refunds'), 'ventas');
  assert.equal(pestanaDe('/staff'), 'mas');
});

test('un módulo no repite como pestaña lo que ya es botón de la barra', () => {
  const p = (href: string) => ({ href });
  const otros = ['/dashboard', '/events', '/orders'];
  assert.deepEqual(
    pestanasPropias([p('/orders'), p('/crm'), p('/compradores')], otros, '/compradores').map(
      (x) => x.href
    ),
    ['/crm', '/compradores']
  );
  assert.deepEqual(
    pestanasPropias([p('/orders?estado=1'), p('/resale')], otros, '/orders').map((x) => x.href),
    ['/orders?estado=1', '/resale']
  );
  // Dinero y Reportes son dos módulos aunque el catálogo los agrupe: ninguno lleva las pestañas del otro.
  const familia = [p('/payouts'), p('/reports'), p('/dinero/iva')];
  const con = [...otros, '/reports'];
  assert.deepEqual(
    pestanasPropias(familia, con, '/payouts').map((x) => x.href),
    ['/payouts', '/dinero/iva']
  );
  assert.deepEqual(pestanasPropias(familia, con, '/reports'), []);
});

test('Analítica va junto a Reportes, no en Calendario ni en Pendientes', () => {
  const p = (href: string) => ({ href });
  assert.deepEqual(
    pestanasPropias([p('/tasks'), p('/analytics'), p('/calendar')], [], '/calendar').map(
      (x) => x.href
    ),
    ['/tasks', '/calendar']
  );
  const todo = { reportes: true, analitica: true };
  assert.deepEqual(
    pestanasDeReportes('/analytics', todo)?.map((x) => x.href),
    ['/reports', '/analytics']
  );
  assert.equal(pestanasDeReportes('/reports', { ...todo, analitica: false }), null);
  assert.equal(pestanasDeReportes('/events', todo), null);
});
