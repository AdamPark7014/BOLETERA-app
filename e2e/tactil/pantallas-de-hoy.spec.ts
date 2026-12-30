/** Fotos de tienda, panel y caja con los interruptores apagados, para mirarlas antes de publicar. */
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN_URL, API_URL, sesionPanel, TAQUILLA_URL, WEB_GRANDE_URL, WEB_URL } from './entorno';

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

/** «Vender solo con el enlace»: fuera de la cartelera, pero su liga abre. Al final la fecha queda como estaba. */
test('fecha-solo-con-enlace', async ({ page }, info) => {
  const slug = 'gira-de-prueba-tactil-2';
  const enCartelera = async () => {
    const r = await page.request.get(`${API_URL}/discovery/events?limit=100`);
    return (await r.text()).includes(`"${slug}"`);
  };
  await page.goto(`${ADMIN_URL}/events/series`);
  await page.locator('a[href^="/events/series/"]').filter({ visible: true }).first().click();
  const abrir = async () => {
    await page.getByRole('button', { name: 'Editar', exact: true }).nth(1).click();
    await expect(page.getByText('Mostrar en la cartelera')).toBeVisible();
  };
  const cartelera = page.getByRole('switch', { name: 'Mostrar en la cartelera' });
  const enlace = page.getByRole('switch', { name: 'Vender solo con el enlace' });
  const guardar = page.getByRole('button', { name: 'Guardar esta fecha' });

  await abrir();
  await expect(enlace).toHaveCount(0);
  await cartelera.click();
  await enlace.click();
  await enlace.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SALIDA, info.project.name, 'panel-fecha-solo-enlace.png') });
  await guardar.click();
  await expect(page.getByText('Solo con enlace').first()).toBeVisible();
  await page.screenshot({
    path: join(SALIDA, info.project.name, 'panel-fechas-con-etiqueta.png'),
    fullPage: true,
  });

  await expect.poll(enCartelera, { timeout: 90_000 }).toBe(false);
  expect((await page.request.get(`${WEB_URL}/events/${slug}`)).status()).toBe(200);

  await page.reload();
  await abrir();
  await expect(enlace).toBeVisible();
  await cartelera.click();
  await guardar.click();
  await expect.poll(enCartelera, { timeout: 90_000 }).toBe(true);
});

/** Recinto al aire libre, sin butacas numeradas: el plano con un cuadrito por lugar, el 3D y elegir una zona. */
for (const [tienda, url] of [
  ['hoy', WEB_URL],
  ['grande', WEB_GRANDE_URL],
] as const) {
  test(`recinto-por-zonas-${tienda}`, async ({ page }, info) => {
    test.setTimeout(420_000);
    const foto = (n: string) =>
      page.screenshot({ path: join(SALIDA, info.project.name, `zonas-${tienda}-${n}.png`) });
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const propio = page.viewportSize()!;
    // Cada proyecto lleva su tamaño y los vecinos, para cubrir todos los anchos sin repetirlos.
    const vecinos: Record<number, [number, number][]> = {
      390: [
        [360, 780],
        [430, 932],
        [844, 390],
      ],
      820: [
        [1180, 820],
        [1366, 768],
      ],
      1536: [
        [1920, 1080],
        [2560, 1440],
        [3440, 1440],
      ],
    };
    const abrir = async () => {
      const r = await page.goto(`${url}/events/recinto-por-zonas-de-prueba-tactil`);
      expect(r?.status()).toBe(200);
      await page.waitForTimeout(3000);
    };
    const vista = page.getByRole('group', { name: 'Vista del recinto' });
    for (const [width, height] of [
      [propio.width, propio.height] as [number, number],
      ...(vecinos[propio.width] ?? []),
    ]) {
      await page.setViewportSize({ width, height });
      await abrir();
      await foto(`ficha-${width}`);
      const elegir = page
        .getByRole('button', { name: /^Elegir (en el plano|lugares|zona)/ })
        .first();
      if (await elegir.isVisible()) await elegir.click();
      const plano = vista.getByRole('button', { name: 'Plano' });
      // El 3D se abre solo al entrar: el plano se pide ya con los botones puestos y se comprueba que quedó.
      await plano.click();
      await expect(plano).toHaveAttribute('aria-pressed', 'true');
      await page.waitForTimeout(4000);
      await foto(`plano-${width}`);
      const sobra = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect.soft(sobra, `se sale de lado a ${width}`).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize(propio);
    await abrir();
    const elegir = page.getByRole('button', { name: /^Elegir (en el plano|lugares|zona)/ }).first();
    if (await elegir.isVisible()) await elegir.click();
    await vista.getByRole('button', { name: 'Plano' }).click();
    await expect(page.getByText('Mapa no disponible')).toHaveCount(0);
    // «VIP A» no debe dejar elegida «Gran VIP A».
    await page.getByRole('button', { name: 'Ver zonas y precios' }).click();
    await page
      .locator('#lista-zonas')
      .getByRole('button', { name: /^VIP A/ })
      .click();
    const total = page.getByLabel('Tu selección').first();
    await expect(total).toContainText('VIP A');
    await expect(total).not.toContainText('Gran VIP');
    await expect(page.getByRole('button', { name: 'Continuar al pago' })).toBeEnabled();
    await page.waitForTimeout(1500);
    await foto('zona-elegida');
    // Tableta: el nombre del evento no se encima con la fila de niveles.
    const cruce = await page.evaluate(() => {
      const caja = (q: string) => document.querySelector(q)?.getBoundingClientRect();
      const ev = caja("[class*='inmEv']");
      const niveles = caja("[class*='__sections']");
      return ev && niveles?.height ? ev.bottom - niveles.top : 0;
    });
    expect.soft(cruce, 'el nombre del evento se encima con los niveles').toBeLessThanOrEqual(2);
    await vista.getByRole('button', { name: '3D' }).click();
    await page.waitForTimeout(25_000);
    await foto('3d');
    expect.soft(errores, 'errores en la página').toEqual([]);
  });
}

/** Un recinto con plano y sin funciones enseña su plano en las dos tiendas, con un cuadrito por lugar, y su 3D. */
for (const [tienda, raiz] of [
  ['actual', WEB_URL],
  ['grande', WEB_GRANDE_URL],
]) {
  test(`recinto-sin-funciones-${tienda}`, async ({ page }, info) => {
    test.setTimeout(180_000);
    const foto = (n: string) =>
      page.screenshot({ path: join(SALIDA, info.project.name, `recinto-solo-${tienda}-${n}.png`) });
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const r = await page.goto(`${raiz}/venues/lienzo-de-prueba-tactil`);
    expect(r?.status()).toBe(200);
    await foto('pagina');
    const caja = page.locator('#plano');
    await caja.scrollIntoViewIfNeeded();
    await expect(caja.getByRole('img', { name: /^Plano 2D de/ })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await foto('plano');
    const sobra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect.soft(sobra, 'se sale de lado').toBeLessThanOrEqual(1);
    await caja.getByRole('button', { name: 'Girar 3D' }).click();
    await expect(caja.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(25_000);
    await foto('3d');
    // La dirección vieja del 3D lleva al plano.
    await page.goto(`${raiz}/venues/lienzo-de-prueba-tactil/3d`);
    await expect(page).toHaveURL(/\/venues\/lienzo-de-prueba-tactil#plano$/);
    expect.soft(errores, 'errores en la página').toEqual([]);
  });
}
