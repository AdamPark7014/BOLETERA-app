/** Fotos de tienda, panel y caja con los interruptores apagados, para mirarlas antes de publicar. */
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN_URL, sesionPanel, TAQUILLA_URL, WEB_URL } from './entorno';

const SALIDA = process.env.TACTIL_SALIDA || 'capturas';

const PANTALLAS: [string, string][] = [
  ['tienda-portada', `${WEB_URL}/`],
  ['tienda-evento', `${WEB_URL}/events/evento-de-prueba-tactil`],
  ['tienda-evento-sin-plano', `${WEB_URL}/events/evento-de-prueba-tactil-2`],
  ['tienda-carrito', `${WEB_URL}/cart`],
  ['tienda-ayuda', `${WEB_URL}/ayuda`],
  ['tienda-artistas', `${WEB_URL}/artistas`],
  ['tienda-recintos', `${WEB_URL}/venues`],
  ['tienda-ciudades', `${WEB_URL}/ciudades`],
  ['panel-inicio', `${ADMIN_URL}/dashboard`],
  ['panel-eventos', `${ADMIN_URL}/events`],
  ['panel-calendario', `${ADMIN_URL}/calendar`],
  ['panel-bitacora', `${ADMIN_URL}/audit`],
  ['panel-reembolsos', `${ADMIN_URL}/orders/refunds`],
  ['panel-clientes', `${ADMIN_URL}/crm`],
  ['panel-recintos', `${ADMIN_URL}/venues`],
  ['panel-membresias', `${ADMIN_URL}/memberships`],
  ['panel-organizacion', `${ADMIN_URL}/settings/organization`],
  ['caja-entrada', `${TAQUILLA_URL}/login`],
];

test.beforeEach(async ({ context }) => {
  await context.addInitScript(
    ({ origen, pares }) => {
      if (window.location.origin !== origen) return;
      for (const p of pares) window.localStorage.setItem(p.name, p.value);
    },
    { origen: new URL(ADMIN_URL).origin, pares: sesionPanel() }
  );
});

for (const [nombre, url] of PANTALLAS) {
  test(nombre, async ({ page }, info) => {
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const r = await page.goto(url);
    expect(r?.status()).toBe(200);
    await page.waitForTimeout(4000);
    expect(new URL(page.url()).pathname, 'mandó a otra pantalla').toBe(new URL(url).pathname);
    await page.screenshot({
      path: join(SALIDA, info.project.name, `${nombre}.png`),
      fullPage: true,
    });
    const sobra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect.soft(sobra, 'se sale de lado').toBeLessThanOrEqual(1);
    expect.soft(errores, 'errores en la página').toEqual([]);
  });
}
