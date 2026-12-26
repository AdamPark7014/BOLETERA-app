/**
 * La caja no cobra sin apartado, con el dedo (WebKit, tablet 1180×820):
 *
 * 1. Con tarjeta, antes de la terminal el servidor confirma el apartado; si no, no se cobra.
 * 2. El reloj del apartado sale del tiempo del servidor: una PC adelantada no lo da por vencido.
 * 3. Un «+» antes de que carguen las funciones aparta igual.
 * 4. Sin lugares apartados (la sugerencia no llegó), «Cobrar» no pasa a confirmar.
 *
 * Cuenta de la fixture: `caja.` + TACTIL_EMAIL.
 */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { esperarHidratado } from './comprobaciones';
import { API_URL, EXIGIR, sesionPanel, TAQUILLA_URL } from './entorno';

const SLUG = 'evento-de-prueba-tactil';
const CLAVE = process.env.TACTIL_PASSWORD ?? '';
const CAJA = `caja.${process.env.TACTIL_EMAIL ?? ''}`.toLowerCase();
let eventId = '';

const tokenPanel = () => sesionPanel().find((p) => p.name === 'boletera_token')!.value;
const con = (token: string) => ({ authorization: `Bearer ${token}` });
const CORS = {
  'access-control-allow-origin': new URL(TAQUILLA_URL).origin,
  'access-control-allow-credentials': 'true',
};

async function apartados(request: APIRequestContext) {
  const r = await request.get(`${API_URL}/hold-map/events/${eventId}`, {
    headers: con(tokenPanel()),
  });
  expect(r.status()).toBe(200);
  return ((await r.json()) as { holds: Array<{ seatId: string }> }).holds;
}

async function soltarTodo(request: APIRequestContext) {
  const holds = await apartados(request);
  if (!holds.length) return;
  const r = await request.post(`${API_URL}/layouts/plano/seats/release`, {
    headers: con(tokenPanel()),
    data: { eventId, seatIds: holds.map((h) => h.seatId), reason: 'Prueba táctil en pago' },
  });
  expect(r.ok(), `soltar: ${r.status()}`).toBeTruthy();
}

async function entrar(page: Page) {
  await page.goto(`${TAQUILLA_URL}/login`);
  await esperarHidratado(page.locator('button[type="submit"]').first());
  await page.locator('input[type="email"]').fill(CAJA);
  await page.locator('input[type="password"]').fill(CLAVE);
  const fondo = page.locator('input[inputmode="decimal"], input[type="number"]').first();
  if (await fondo.count()) await fondo.fill('500');
  await page.locator('button[type="submit"]').first().tap();
  const seguir = page.getByRole('button', { name: /Seguir con este turno/i });
  await expect(seguir.or(page.locator('header button[aria-haspopup="menu"]')).first()).toBeVisible({
    timeout: 60_000,
  });
  if (await seguir.isVisible()) await seguir.tap();
  await expect(page.locator('header button[aria-haspopup="menu"]')).toBeVisible({
    timeout: 60_000,
  });
}

const mas = (page: Page) => page.getByRole('button', { name: 'Un boleto más' });
const confirmacion = (page: Page) => page.locator('[data-confirmar-cobro]');
const botonCobrar = (page: Page) =>
  page
    .getByRole('button', { name: /^Cobrar/ })
    .filter({ visible: true })
    .first();

async function conTarjeta(page: Page) {
  await page
    .getByRole('radio', { name: /Terminal/ })
    .first()
    .tap();
}

test.beforeAll(async ({ request }) => {
  const hay = await request.get(`${TAQUILLA_URL}/login`).catch(() => null);
  const evento = await request.get(`${API_URL}/discovery/events/${SLUG}`).catch(() => null);
  if (!EXIGIR) test.skip(!hay?.ok() || !evento?.ok() || !CLAVE, 'Sin taquilla, evento o cuenta.');
  expect(evento?.ok(), 'el evento de la fixture').toBeTruthy();
  eventId = ((await evento!.json()) as { id: string }).id;
});
test.beforeEach(async ({ request }) => soltarTodo(request));
test.afterAll(async ({ request }) => {
  if (eventId) await soltarTodo(request);
});
test.use({ serviceWorkers: 'block' });

test('con tarjeta, la terminal no se abre si el servidor no confirma el apartado', async ({
  page,
  request,
}) => {
  await entrar(page);
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await expect(
    page.locator('svg[aria-label="Plano de butacas"], [aria-label="Zona"]').first()
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await mas(page).tap();
  await expect.poll(async () => (await apartados(request)).length).toBe(2);
  await page.route('**/inventory/staff/holds/renew', (route) =>
    route.fulfill({
      status: 409,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify({ statusCode: 409, code: 'HOLD_EXPIRED', message: 'venció' }),
    })
  );
  let cobros = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/taquilla/checkout')) cobros += 1;
  });
  await conTarjeta(page);
  await botonCobrar(page).tap();
  const confirmar = confirmacion(page).getByRole('button', { name: /^Confirmar/ });
  await expect(confirmar).toBeEnabled();
  await page.waitForTimeout(700);
  await confirmar.tap();
  await expect(page.getByText(/No se cobró/)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  expect(cobros).toBe(0);
});

test('una PC con la hora adelantada no da por vencido un apartado recién hecho', async ({
  page,
  request,
}) => {
  await entrar(page);
  // El reloj de la PC va 40 minutos adelantado desde que se abre la venta.
  await page.addInitScript(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 40 * 60_000;
  });
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await expect(
    page.locator('svg[aria-label="Plano de butacas"], [aria-label="Zona"]').first()
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await mas(page).tap();
  await expect.poll(async () => (await apartados(request)).length).toBe(2);
  await page.waitForTimeout(2500);
  await expect(page.getByText('La reserva expiró')).toHaveCount(0);
  await expect(page.locator('[data-apartado]')).toHaveCount(1);
});

test('un «+» antes de que carguen las funciones aparta los dos lugares', async ({
  page,
  request,
}) => {
  await entrar(page);
  let seguir!: () => void;
  const detenida = new Promise<void>((listo) => (seguir = listo));
  await page.route('**/taquilla/events**', async (route) => {
    await detenida;
    await route.continue();
  });
  const pedido = page.waitForRequest('**/taquilla/events**');
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await pedido;
  await page.waitForTimeout(2000);
  await page.keyboard.press('+');
  await page.waitForTimeout(500);
  seguir();
  await expect.poll(async () => (await apartados(request)).length, { timeout: 20_000 }).toBe(2);
});

test('sin lugares apartados, «Cobrar» no pasa a confirmar', async ({ page, request }) => {
  await entrar(page);
  // Ni la sugerencia ni el apartado contestan: no hay nada apartado.
  await page.route('**/best-available**', (route) =>
    route.fulfill({
      status: 500,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify({ statusCode: 500, message: 'sin respuesta' }),
    })
  );
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await expect(
    page.locator('svg[aria-label="Plano de butacas"], [aria-label="Zona"]').first()
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await conTarjeta(page);
  await botonCobrar(page).tap();
  await page.waitForTimeout(1500);
  await expect(confirmacion(page)).toHaveCount(0);
  expect(await apartados(request)).toHaveLength(0);
});

// Carreras de apartados: «+» y «−» mientras todavía no contesta la devolución o el apartado anterior.
const menos = (page: Page) => page.getByRole('button', { name: 'Un boleto menos' });
const espera = (ms: number) => new Promise((listo) => setTimeout(listo, ms));

async function enVenta(page: Page) {
  await entrar(page);
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await expect(
    page.locator('svg[aria-label="Plano de butacas"], [aria-label="Zona"]').first()
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);
}

/** Lo apartado en el servidor tiene que ser justo lo que dice la pantalla. */
async function quedanJusto(page: Page, request: APIRequestContext, lugares: number) {
  await page.waitForTimeout(7000);
  await expect(botonCobrar(page)).toContainText(new RegExp(`Cobrar\\s*${lugares}\\b`));
  expect((await apartados(request)).length, `apartados contra ${lugares} en pantalla`).toBe(
    lugares
  );
}

for (const [nombre, teclas] of [
  ['«+» y «−»', ['+', '-']],
  ['«+ + − −»', ['+', '+', '-', '-']],
  ['«+ − + −»', ['+', '-', '+', '-']],
] as const) {
  test(`al soltar lento, ${nombre} dejan apartados justo los de la pantalla`, async ({
    page,
    request,
  }) => {
    await enVenta(page);
    await mas(page).tap();
    await expect.poll(async () => (await apartados(request)).length).toBe(2);
    await page.waitForTimeout(1000);
    await page.route('**/taquilla/holds/release', async (route) => {
      await espera(1500);
      await route.continue();
    });
    // Con teclas: el dedo del robot tarda más que el retraso y la carrera no se daría.
    for (const tecla of teclas) {
      await page.keyboard.press(tecla);
      await page.waitForTimeout(600);
    }
    await quedanJusto(page, request, 2);
  });
}

for (const [nombre, teclas, lugares] of [
  ['elegir Terminal no aparta dos veces', [], 1],
  ['un «+» no deja lugares de más', ['+'], 2],
] as const) {
  test(`con el apartado de lo sugerido en camino, ${nombre}`, async ({ page, request }) => {
    await enVenta(page);
    await page.route('**/inventory/staff/holds', async (route) => {
      await espera(2500);
      await route.continue();
    });
    await conTarjeta(page);
    await page.waitForTimeout(800);
    for (const tecla of teclas) await page.keyboard.press(tecla);
    await quedanJusto(page, request, lugares);
  });
}
