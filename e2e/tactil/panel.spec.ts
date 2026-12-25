/** Panel en un teléfono: desplazamiento, menú «Más» y «Abrir plano». */
import { expect, test, type Page } from '@playwright/test';
import {
  bloqueosDeDesplazamiento,
  comprobarQueLlegaAlFinal,
  esperarHidratado,
} from './comprobaciones';
import { ADMIN_URL, sesionPanel } from './entorno';

const botonMas = (page: Page) => page.locator('button[aria-controls="menu-principal"]');
const menu = (page: Page) => page.locator('#menu-principal');
const enLaPagina = (page: Page) => page.locator('#contenido-frame');

test.beforeEach(async ({ context }) => {
  await context.addInitScript(
    ({ origen, pares }) => {
      if (window.location.origin !== origen) return;
      for (const p of pares) window.localStorage.setItem(p.name, p.value);
    },
    { origen: new URL(ADMIN_URL).origin, pares: sesionPanel() }
  );
});

/** Entra con sesión y espera a que la pantalla tenga sus datos (si no, todavía no mide lo que medirá). */
async function abrir(page: Page, ruta: '/dashboard' | '/events'): Promise<void> {
  await page.goto(`${ADMIN_URL}${ruta}`);
  await expect(botonMas(page).or(page.locator('input[type="password"]')).first()).toBeVisible({
    timeout: 90_000,
  });
  expect(new URL(page.url()).pathname, 'la sesión no sirvió o el panel cambió de pantalla').toBe(
    ruta
  );
  await esperarHidratado(botonMas(page));
  await expect(
    page.locator('a[href^="/events/"]').filter({ visible: true }).first(),
    'la pantalla no cargó sus eventos'
  ).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);
}

async function seDesplaza(page: Page, donde: string): Promise<void> {
  expect(await bloqueosDeDesplazamiento(page), donde).toEqual([]);
  const max = await comprobarQueLlegaAlFinal(page);
  expect(max, `${donde}: la pantalla debería ser más alta que el teléfono`).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, 0));
}

const overflowDelBody = (page: Page) => page.evaluate(() => document.body.style.overflow);

async function abrirMenu(page: Page): Promise<void> {
  await botonMas(page).tap();
  await expect(botonMas(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(menu(page)).toBeInViewport({ ratio: 0.5 });
  await expect
    .poll(() => overflowDelBody(page), { message: 'el fondo no se bloqueó' })
    .toBe('hidden');
}

for (const ruta of ['/dashboard', '/events'] as const) {
  test(`${ruta} se desplaza hasta el final`, async ({ page }) => {
    await abrir(page, ruta);
    await seDesplaza(page, ruta);
  });

  test(`${ruta}: «Más» bloquea el fondo y al cerrarlo se vuelve a desplazar`, async ({ page }) => {
    await abrir(page, ruta);
    // Dos veces: el candado que se quedaba puesto aparecía al repetir.
    for (const vuelta of [1, 2]) {
      await abrirMenu(page);
      await menu(page).getByRole('button', { name: 'Cerrar menú' }).tap();
      await expect(botonMas(page)).toHaveAttribute('aria-expanded', 'false');
      await expect
        .poll(() => overflowDelBody(page), {
          message: `vuelta ${vuelta}: body quedó con overflow`,
        })
        .toBe('');
      // El menú sale con una transición.
      await page.waitForTimeout(600);
      await seDesplaza(page, `${ruta} después de cerrar el menú (vuelta ${vuelta})`);
    }
  });
}

test('navegar a Eventos desde «Más» deja la página desplazable', async ({ page }) => {
  await abrir(page, '/dashboard');
  await abrirMenu(page);
  await menu(page).locator('a[href="/events"]').filter({ visible: true }).first().tap();
  await expect(page).toHaveURL(`${ADMIN_URL}/events`, { timeout: 120_000 });
  await expect(botonMas(page)).toHaveAttribute('aria-expanded', 'false');
  await expect
    .poll(() => overflowDelBody(page), { message: 'body quedó con overflow al navegar' })
    .toBe('');
  await expect(
    enLaPagina(page).locator('a[href^="/events/"]').filter({ visible: true }).first()
  ).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  await seDesplaza(page, '/events al llegar desde el menú');
});

test('«Abrir plano» del inicio lleva directo al plano de apartados', async ({ page }) => {
  await abrir(page, '/dashboard');
  const enlace = page.getByRole('link', { name: /Abrir plano/ });
  await expect(enlace).toBeVisible({ timeout: 60_000 });
  const destino = (await enlace.getAttribute('href')) ?? '';
  expect(destino).toMatch(/^\/events\/[^/?]+\?seccion=apartados$/);

  const paradas: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    const u = new URL(frame.url());
    paradas.push(u.pathname + u.search);
  });
  await enlace.tap();
  await expect(page).toHaveURL(`${ADMIN_URL}${destino}`, { timeout: 120_000 });
  await expect(page.getByRole('heading', { name: 'Plano del evento' })).toBeVisible({
    timeout: 90_000,
  });
  // Un salto intermedio o una redirección posterior también cuentan como «pantalla de en medio».
  await page.waitForTimeout(2000);
  expect([...new Set(paradas)]).toEqual([destino]);
});
