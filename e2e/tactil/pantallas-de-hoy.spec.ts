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
  ['panel-precios', `${ADMIN_URL}/pricing`],
  ['panel-reportes', `${ADMIN_URL}/reports`],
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

/**
 * Precios: el botón dice lo que hace. Las zonas que piden aprobación se mezclan aquí sobre la respuesta real y el envío
 * se intercepta: ningún precio cambia.
 */
test('precios-varias-zonas', async ({ page }, info) => {
  type Fila = Record<string, unknown>;
  const piden = [true, true, false];
  await page.route(/\/pricing\/events\/[^/]+\/recommendations(\?.*)?$/, async (ruta) => {
    const r = await ruta.fetch();
    const cuerpo = await r.json();
    const paquete = cuerpo.recommendations ? cuerpo : cuerpo.data;
    const base = paquete.recommendations[0] as Fila;
    paquete.recommendations = piden.map((pide, i) => ({
      ...base,
      offerId: `prueba-${i}`,
      zone: `Zona ${i + 1}`,
      name: `Zona ${i + 1}`,
      currentPrice: 1000,
      recommendedPrice: pide ? 1200 : 1050,
      direction: 'increase',
      deltaPercent: pide ? 0.2 : 0.05,
      requiresApproval: pide,
      autoApplicable: !pide,
    }));
    await ruta.fulfill({ response: r, json: cuerpo });
  });
  await page.route(/\/pricing\/offers\/[^/]+\/history/, (ruta) => ruta.fulfill({ json: [] }));
  const envios: { offerIds: string[]; confirmApproval: boolean }[] = [];
  await page.route(/\/recommendations\/apply$/, async (ruta) => {
    const envio = ruta.request().postDataJSON() as (typeof envios)[number];
    envios.push(envio);
    const aCola = envio.confirmApproval
      ? []
      : envio.offerIds.filter((id) => piden[Number(id.slice(-1))]);
    await ruta.fulfill({
      json: {
        applied: envio.offerIds.filter((id) => !aCola.includes(id)),
        skipped: [],
        pendingCreated: aCola,
      },
    });
  });

  await page.goto(`${ADMIN_URL}/pricing`);
  const elegir = async (zonas: number[]) => {
    for (const z of zonas) {
      const fila = page.getByRole('row').filter({ hasText: `Zona ${z}` });
      await fila.getByRole('button', { name: 'Detalle' }).click();
      await page.getByRole('switch', { name: `Seleccionar Zona ${z}` }).click();
      await fila.getByRole('button', { name: 'Cerrar' }).click();
    }
  };
  const barra = page.getByRole('status').filter({ hasText: 'seleccionada' });

  // Todas piden: el botón manda a la cola y no firma.
  await elegir([1, 2]);
  await expect(barra.getByRole('button', { name: 'Aprobar y aplicar ahora' })).toBeVisible();
  await page.screenshot({ path: join(SALIDA, info.project.name, 'panel-precios-elegidos.png') });
  await barra.getByRole('button', { name: 'Pedir aprobación', exact: true }).click();
  await expect(page.getByText('2 esperan aprobación')).toBeVisible();
  expect(envios[0]).toEqual({ offerIds: ['prueba-0', 'prueba-1'], confirmApproval: false });

  // Mezcla: lo dice en el botón y tampoco firma.
  await elegir([1, 3]);
  await barra.getByRole('button', { name: 'Aplicar y pedir aprobación' }).click();
  await expect(page.getByText('1 precio aplicado · 1 espera aprobación')).toBeVisible();
  expect(envios[1]!.confirmApproval).toBe(false);

  // Ninguna pide: un solo botón.
  await elegir([3]);
  await expect(barra.getByRole('button', { name: 'Aplicar precios' })).toBeVisible();
  await expect(barra.getByRole('button', { name: 'Aprobar y aplicar ahora' })).toHaveCount(0);
});
