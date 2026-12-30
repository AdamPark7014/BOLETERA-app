/**
 * Recorrido del panel con el diseño nuevo (`SISTEMA_UNICO=1`): del inicio a un evento creado a mano, lo que falta para
 * publicarlo y las ventas. Deja una foto de cada paso. Corre con la entrada `sistema=1` de `tactil.yml`.
 */
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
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

/** Foto de cada paso, a la vista y entera, y nada fuera de la pantalla. */
function camara(page: Page, proyecto: string, serie: string) {
  let n = 0;
  const foto = async (nombre: string) => {
    await page.waitForTimeout(1500);
    n += 1;
    const base = join(SALIDA, proyecto, `${serie}-${String(n).padStart(2, '0')}-${nombre}`);
    await page.screenshot({ path: `${base}.png` });
    await page.screenshot({ path: `${base}-entera.png`, fullPage: true });
    const fuera = await page.evaluate(() => {
      const ancho = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= ancho + 1) return [];
      return [...document.querySelectorAll('body *')]
        .filter((el) => el.getBoundingClientRect().right > ancho + 1)
        .slice(0, 6)
        .map((el) => `${el.tagName} ${el.id} ${el.className} ${el.getBoundingClientRect().right}`);
    });
    expect.soft(fuera, `${nombre}: se sale de lado`).toEqual([]);
  };
  return foto;
}

// El escáner instala un service worker, y lo que pasa por él no lo intercepta `page.route`.
test.use({ serviceWorkers: 'block' });

test('Recorrido del panel: crear un evento y ver ventas', async ({ page }, info) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  const foto = camara(page, info.project.name, 'recorrido');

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
  // El plano de la fixture tiene tres zonas: cada una con su precio.
  for (const [zona, precio] of [
    ['VIP', '1200'],
    ['Platea', '800'],
    ['Balcón', '450'],
  ]) {
    await page.getByLabel(new RegExp(`^${zona}`)).fill(precio!);
  }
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

test('Puerta del panel: puertas, entradas en vivo y escáner', async ({ page }, info) => {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  const foto = camara(page, info.project.name, 'puerta');

  // La función de prueba es a futuro: aquí empieza en una hora, para que la puerta la dé como la de hoy.
  let id = '';
  await page.route('**/taquilla/events', async (route) => {
    const res = await route.fetch();
    const lista = (await res.json()) as { id: string; slug: string; startsAt: string }[];
    const una = lista.find((e) => e.slug === 'evento-de-prueba-tactil');
    if (una) {
      id = una.id;
      una.startsAt = new Date(Date.now() + 3_600_000).toISOString();
    }
    await route.fulfill({ response: res, json: una ? [una] : lista });
  });
  await page.route('**/access/events/*/live', (route) =>
    route.fulfill({
      json: {
        admitted: 1284,
        expected: 3100,
        remaining: 1816,
        insideNow: 1251,
        exited: 33,
        lastTenMinutes: 412,
        perMinute: [22, 31, 28, 40, 45, 39, 52, 48, 61, 46],
        byGate: [
          { zoneId: 'a', name: 'Puerta Norte', admitted: 702, inside: 690, wrongGate: 14 },
          { zoneId: 'b', name: 'Puerta Sur', admitted: 582, inside: 561, wrongGate: 1 },
        ],
      },
    })
  );

  await page.goto(`${ADMIN_URL}/access-control`);
  const agregar = page.getByRole('button', { name: 'Agregar puerta' });
  await expect(agregar).toBeVisible({ timeout: 60_000 });
  await esperarHidratado(agregar);
  const guardar = page.getByRole('button', { name: 'Guardar puertas' });
  // Otra medida de pantalla pudo dejar puertas guardadas en la misma base.
  const quitar = page.getByRole('button', { name: /^Quitar / });
  while ((await quitar.count()) > 0) await quitar.first().click();
  await agregar.click();
  await agregar.click();
  const nombres = page.getByLabel('Nombre de la puerta');
  await expect(nombres).toHaveCount(2);
  await nombres.nth(0).fill(`Norte ${info.project.name}`);
  await nombres.nth(1).fill(`Sur ${info.project.name}`);
  const zonas = page.getByRole('group', { name: /Entran|Solo/ });
  await zonas.nth(0).getByRole('checkbox', { name: 'VIP' }).check();
  await zonas.nth(1).getByRole('checkbox', { name: 'Platea' }).check();
  await expect(page.getByText('Ninguna puerta recibe a «Balcón».')).toBeVisible();
  await expect(guardar).toBeDisabled();
  await foto('falta-una-zona');
  await zonas.nth(1).getByRole('checkbox', { name: 'Balcón' }).check();
  await page.getByRole('switch', { name: /salir y volver/ }).click();
  await guardar.click();
  await expect(page.getByText('Guardado. Ya lo usan los escáneres.')).toBeVisible();
  await foto('puertas-guardadas');

  let siguiente: { status: number; json: object } = { status: 200, json: {} };
  await page.route('**/access/scan', (route) => route.fulfill(siguiente));
  await page.goto(`${ADMIN_URL}/scanner?evento=${id}`);
  const puerta = page.getByLabel('Puerta', { exact: true });
  await expect(puerta).toBeVisible({ timeout: 60_000 });
  await puerta.selectOption({ label: `Norte ${info.project.name}` });
  await foto('escaner-listo');
  const leer = async (respuesta: typeof siguiente) => {
    siguiente = respuesta;
    await page.locator('#code').fill('BLT-PRUEBA');
    await page.getByRole('button', { name: 'Validar', exact: true }).click();
  };
  await leer({
    status: 200,
    json: {
      success: true,
      action: 'ENTRY',
      ticket: {
        id: 't1',
        code: 'BLT-PRUEBA',
        eventTitle: 'Evento de prueba',
        section: 'VIP',
        row: 'A',
        seatNumber: '12',
        holderName: 'María Fernanda Hernández',
        ticketType: 'VIP · INAPAM',
        doorNote: 'Pide la credencial INAPAM vigente',
      },
    },
  });
  await expect(page.getByText('Pide la credencial INAPAM vigente', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Deshacer entrada' })).toBeVisible();
  await expect(page.getByText('Adelante', { exact: true })).toBeInViewport();
  await foto('adelante');
  await leer({
    status: 400,
    json: { statusCode: 400, code: 'WRONG_GATE', message: 'x', correctGateLabel: 'Sur' },
  });
  await expect(page.getByText('Este boleto entra por «Sur».', { exact: true })).toBeInViewport();
  await foto('otra-puerta');
  await leer({
    status: 409,
    json: {
      statusCode: 409,
      code: 'TICKET_ALREADY_SCANNED',
      message: 'x',
      firstScanAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      firstScanZoneName: 'Norte',
      firstScanByName: 'Luis Mora',
    },
  });
  await expect(page.getByText(/Lo escaneó Luis Mora/)).toBeInViewport();
  await foto('ya-entro');
  expect.soft(errores, 'errores en la página').toEqual([]);
});
