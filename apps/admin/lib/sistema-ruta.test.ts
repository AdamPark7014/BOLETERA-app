import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { destinoSistema } from './sistema-ruta.ts';

test('apagado, ninguna ruta se reescribe', () => {
  for (const valor of [undefined, '', '0', 'true', 'si', ' 1']) {
    for (const ruta of ['/dashboard', '/venta', '/events', '/promotor', '/sistema/hoy']) {
      assert.equal(destinoSistema(ruta, valor), null, `${ruta} con ${String(valor)}`);
    }
  }
});

test('encendido, las pantallas del dibujo cambian y las demás no', () => {
  assert.equal(destinoSistema('/dashboard', '1'), '/sistema/hoy');
  assert.equal(destinoSistema('/events', '1'), '/sistema/eventos');
  assert.equal(destinoSistema('/orders', '1'), '/sistema/ventas');
  assert.equal(destinoSistema('/promotor', '1'), '/sistema/promotor');
  for (const seccion of [null, 'evento', 'resumen']) {
    assert.equal(destinoSistema('/events/abc', '1', seccion), '/sistema/evento/abc');
  }
  for (const seccion of ['zonas', 'apartados', 'fases', 'numeros', 'canales', '']) {
    assert.equal(destinoSistema('/events/abc', '1', seccion), null, seccion);
  }
  for (const ruta of [
    '/',
    '/venta',
    '/events/new',
    '/events/series',
    '/events/abc/edit',
    '/events/abc/cancel',
    '/orders/abc',
    '/orders/refunds',
    '/dashboard/x',
    '/constructor',
  ]) {
    assert.equal(destinoSistema(ruta, '1'), null, ruta);
  }
});

test('el proxy solo mira las cinco direcciones, no toca cookies ni sesión y sale de inmediato si no hay destino', () => {
  const fuente = readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ''
  );
  assert.match(
    fuente,
    /matcher: \['\/dashboard', '\/events', '\/events\/:id', '\/orders', '\/promotor'\]/
  );
  assert.match(fuente, /if \(!destino\) return NextResponse\.next\(\);/);
  assert.doesNotMatch(fuente, /cookies|headers|redirect\(/);
});

test('las pantallas nuevas responden 404 con el interruptor apagado', () => {
  for (const pantalla of ['hoy', 'eventos', 'ventas', 'promotor', 'evento/[id]']) {
    const fuente = readFileSync(
      new URL(`../app/sistema/${pantalla}/page.tsx`, import.meta.url),
      'utf8'
    );
    assert.match(
      fuente,
      /await connection\(\);\s+if \(!sistemaEncendido\(\)\) notFound\(\);/,
      pantalla
    );
  }
});
