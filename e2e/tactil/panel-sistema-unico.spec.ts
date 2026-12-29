/**
 * Recorrido del panel con el diseño nuevo (`SISTEMA_UNICO=1`): del inicio a un evento creado a mano, lo que falta para
 * publicarlo y las ventas. Deja una foto de cada paso. Corre con la entrada `sistema=1` de `tactil.yml`.
 */
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { esperarHidratado } from './comprobaciones';
import { ADMIN_URL, sesionPanel } from './entorno';

const SALIDA = process.env.TACTIL_SALIDA || 'capturas';

test.beforeEach(async ({ context }) => {
  await context.addInitScript(
    ({ origen, pares }) => {
      if (window.location.origin !== origen) return;
      for (const p of pares) window.localStorage.setItem(p.name, p.value);
    },
    { origen: new URL(ADMIN_URL).origin, pares: sesionPanel() }
  );
});

test('Recorrido del panel: crear un evento y ver ventas', async ({ page }, info) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  let n = 0;
  const foto = async (nombre: string) => {
    await page.waitForTimeout(1500);
    n += 1;
    const base = join(
      SALIDA,
      info.project.name,
      `recorrido-${String(n).padStart(2, '0')}-${nombre}`
    );
    await page.screenshot({ path: `${base}.png` });
    await page.screenshot({ path: `${base}-entera.png`, fullPage: true });
    const sobra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect.soft(sobra, `${nombre}: se sale de lado`).toBeLessThanOrEqual(1);
  };

  await page.goto(`${ADMIN_URL}/dashboard`);
  await page.waitForTimeout(4000);
  await foto('hoy');

  await page.goto(`${ADMIN_URL}/events/new`);
  const crear = page.getByRole('button', { name: 'Crear evento', exact: true });
  await expect(crear).toBeVisible({ timeout: 60_000 });
  await esperarHidratado(crear);
  await foto('crear-vacio');
  await crear.click();
  await foto('crear-sin-datos');

  await page.locator('#new-event-title').fill(`Concierto del recorrido ${info.project.name}`);
  const recinto = page.locator('#new-event-venue');
  const teatro = recinto.locator('option', { hasText: 'Teatro de prueba táctil' });
  await recinto.selectOption((await teatro.first().getAttribute('value')) ?? '');
  const dia = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  await page.locator('#new-event-start').fill(`${dia}T20:00`);
  await page.locator('#new-event-price').fill('650');
  await expect(page.locator('#new-event-capacity')).not.toHaveValue('');
  await foto('crear-lleno');
  await crear.click();

  await expect(page).toHaveURL(/\/events\/[^/]+\/edit\?seccion=publicar/, { timeout: 60_000 });
  await expect(page.locator('#publicar-titulo')).toBeVisible({ timeout: 60_000 });
  await foto('que-falta');
  const id = new URL(page.url()).pathname.split('/')[2]!;

  await page.goto(`${ADMIN_URL}/events/${id}`);
  await page.waitForTimeout(4000);
  await foto('ficha-borrador');

  await page.goto(`${ADMIN_URL}/orders`);
  await page.waitForTimeout(4000);
  await foto('ventas');

  await page.goto(`${ADMIN_URL}/reports`);
  await page.waitForTimeout(4000);
  await foto('reportes');
  expect.soft(errores, 'errores en la página').toEqual([]);
});
