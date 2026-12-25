/**
 * La caja con el dedo (WebKit), a 440, 820, 1180 y 1536: «Cobrar» pide confirmación en otro lugar de la pantalla (un
 * doble toque no cobra), se cobra una sola vez, «Imprimir» queda a la vista, la cabecera no se encima con «Turno de
 * otro día» y el menú de la caja está en orden. Fallas vistas en iPad y teléfono el 25-12-2026.
 *
 * Cuentas de la fixture: cobra `caja.` + TACTIL_EMAIL; la cabecera se mira con `turno-viejo.` + TACTIL_EMAIL, que trae
 * sembrado un turno de hace tres días. En local: TACTIL_CAJA_CORREO (con un turno abierto de otro día),
 * TACTIL_CAJA_CLAVE y TACTIL_EVENTO_CAJA (slug).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { esperarHidratado } from './comprobaciones';
import { API_URL, EXIGIR, TAQUILLA_URL } from './entorno';

const cuentaDe = (prefijo: string) =>
  process.env.TACTIL_CAJA_CORREO || `${prefijo}.${process.env.TACTIL_EMAIL ?? ''}`.toLowerCase();
const CORREO = cuentaDe('caja');
const CORREO_TURNO_VIEJO = cuentaDe('turno-viejo');
const CLAVE = process.env.TACTIL_CAJA_CLAVE || process.env.TACTIL_PASSWORD || '';
const SLUG = process.env.TACTIL_EVENTO_CAJA || 'evento-de-prueba-tactil';

let eventId = '';

test.beforeAll(async ({ request }) => {
  const hay = await request.get(`${TAQUILLA_URL}/login`).catch(() => null);
  const evento = await request.get(`${API_URL}/discovery/events/${SLUG}`).catch(() => null);
  if (!EXIGIR) test.skip(!hay?.ok() || !evento?.ok() || !CLAVE, 'Sin taquilla, evento o cuenta.');
  expect(evento?.ok(), 'el evento de la fixture').toBeTruthy();
  eventId = ((await evento!.json()) as { id: string }).id;
});

async function entrar(page: Page, correo = CORREO) {
  await page.goto(`${TAQUILLA_URL}/login`);
  // Lo escrito antes de que React tome el formulario se pierde.
  await esperarHidratado(page.locator('button[type="submit"]').first());
  await page.locator('input[type="email"]').fill(correo);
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

type Caja = { x: number; y: number; width: number; height: number };
const encima = (a: Caja, b: Caja) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function dobleToque(page: Page, caja: Caja) {
  const x = caja.x + caja.width / 2;
  const y = caja.y + caja.height / 2;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(90);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(1200);
}

/** Elige dos butacas libres que estén a la vista; si la función no tiene plano, suma un boleto. */
async function elegirLugares(page: Page) {
  const plano = 'svg[aria-label="Plano de butacas"]';
  const zonas = page.locator('[aria-label="Zona"] button:not([data-todas])');
  await expect(page.locator(plano).or(zonas).first()).toBeVisible({ timeout: 60_000 });
  if (!(await page.locator(`${plano} [data-i]`).count())) await zonas.first().tap();
  await expect(page.locator(`${plano} [data-i]`).first()).toBeAttached();
  await page.waitForTimeout(800);
  const libres = await page.evaluate((s) => {
    const out: Array<{ x: number; y: number }> = [];
    for (const g of document.querySelectorAll(`${s} [data-i]`)) {
      if (g.getAttribute('aria-disabled') === 'true') continue;
      const r = g.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      if (r.width < 4 || !top || !g.contains(top)) continue;
      out.push({ x, y });
      if (out.length === 2) break;
    }
    return out;
  }, plano);
  expect(libres.length, 'butacas libres a la vista').toBeGreaterThan(0);
  for (const b of libres) {
    await page.touchscreen.tap(b.x, b.y);
    await page.waitForTimeout(600);
  }
}

const cobrar = (page: Page) =>
  page.getByRole('button', { name: /^Cobrar/ }).filter({ visible: true });

async function cajaDe(l: Locator): Promise<Caja> {
  await expect(l).toBeVisible();
  return (await l.boundingBox())!;
}

test('doble toque en «Cobrar» no cobra; se confirma en otro lugar, una sola vez, e «Imprimir» queda a la vista', async ({
  page,
}) => {
  let cobros = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/taquilla\/checkout$/.test(r.url())) cobros += 1;
  });
  await entrar(page);
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await elegirLugares(page);

  const dialogo = page.locator('[data-confirmar-cobro]');
  const primero = await cajaDe(cobrar(page).first());
  await dobleToque(page, primero);
  expect(cobros, 'el doble toque sobre el primer «Cobrar» cobró').toBe(0);

  // En teléfono el primer «Cobrar» abre la hoja de cobro, con su propio botón.
  let abridor = primero;
  if (!(await dialogo.count())) {
    const deLaHoja = page.locator('[data-hoja] button').filter({ hasText: /^Cobrar/ });
    if (!(await deLaHoja.count())) await cobrar(page).first().tap();
    const billetes = page.locator('[aria-labelledby="recibe-t"] button');
    await expect(deLaHoja.first()).toBeVisible();
    await page.waitForTimeout(600);
    if (await billetes.count()) await billetes.last().tap();
    await page.waitForTimeout(400);
    abridor = await cajaDe(deLaHoja.first());
    await dobleToque(page, abridor);
    expect(cobros, 'el doble toque en la hoja cobró').toBe(0);
  }

  await expect(dialogo).toBeVisible();
  const confirmar = dialogo.getByRole('button', { name: /^Confirmar/ });
  await expect(confirmar).toBeEnabled();
  const caja = await cajaDe(confirmar);
  expect(encima(caja, abridor), '«Confirmar» cae donde estaba «Cobrar»').toBe(false);
  expect(encima(caja, primero), '«Confirmar» cae donde estaba el primer «Cobrar»').toBe(false);

  await dobleToque(page, caja);
  await expect(page.locator('[data-done]')).toBeVisible({ timeout: 60_000 });
  expect(cobros, 'cobros tras confirmar').toBe(1);
  await expect(page.locator('[role="alertdialog"]').filter({ visible: true })).toHaveCount(0);
  await expect(
    page
      .getByRole('button', { name: /Imprimir/ })
      .filter({ visible: true })
      .first()
  ).toBeInViewport({ ratio: 0.99 });
});

test('cabecera sin encimes con «Turno de otro día» y menú de la caja en orden', async ({
  page,
}) => {
  await entrar(page, CORREO_TURNO_VIEJO);
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await expect(
    page
      .getByText(/Turno (de otro día|de ayer|\d)/)
      .filter({ visible: true })
      .first()
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);

  const choques = await page.evaluate(() => {
    const cabecera = document.querySelector('header')!;
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const bloques = [
      ...cabecera.querySelectorAll(
        ':scope > a, :scope > button, :scope > div > a, :scope > div > span, :scope > div > div > button'
      ),
    ].filter(visible);
    const nombre = (e: Element) => (e.textContent || '').trim().slice(0, 20);
    const malos: string[] = [];
    bloques.forEach((uno, i) => {
      const a = uno.getBoundingClientRect();
      if (a.right > innerWidth + 0.5 || a.left < -0.5) malos.push(`fuera: ${nombre(uno)}`);
      for (const otro of bloques.slice(i + 1)) {
        const b = otro.getBoundingClientRect();
        if (
          a.left < b.right - 1 &&
          b.left < a.right - 1 &&
          a.top < b.bottom - 1 &&
          b.top < a.bottom - 1
        ) {
          malos.push(`${nombre(uno)} x ${nombre(otro)}`);
        }
      }
    });
    if (document.documentElement.scrollWidth > innerWidth) malos.push('scroll lateral');
    return malos;
  });
  expect(choques).toEqual([]);

  await page.locator('header button[aria-haspopup="menu"]').tap();
  const menu = page.locator('nav[aria-label="Pantallas de la taquilla"]');
  await expect(menu).toBeVisible();
  const filas = await menu.evaluate((nav) =>
    [...nav.querySelectorAll('li > a, li > button')]
      .filter((e) => e.getBoundingClientRect().height > 1)
      .map((e) => {
        const [icono, texto] = e.children;
        return {
          nombre: (e.textContent || '').trim().slice(0, 24),
          hueco: texto!.getBoundingClientRect().left - icono!.getBoundingClientRect().right,
          alto: e.getBoundingClientRect().height,
        };
      })
  );
  expect(filas.length).toBeGreaterThan(3);
  for (const f of filas) {
    expect(f.hueco, `${f.nombre}: el nombre se separa de su ícono`).toBeLessThanOrEqual(20);
    expect(f.alto, `${f.nombre}: alto táctil`).toBeGreaterThanOrEqual(40);
  }
  const fuera = await menu.evaluate((nav) => {
    const r = nav.getBoundingClientRect();
    return r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
  });
  expect(fuera, 'el menú se sale de la pantalla').toBe(false);
});

// El service worker de la caja se queda con las peticiones y la falla simulada no llegaría a la página.
test.describe(() => {
  test.use({ serviceWorkers: 'block' });

  test('si no se puede quitar un lugar apartado, se avisa y el lugar sigue en la venta', async ({
    page,
  }) => {
    await entrar(page);
    await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
    // «Mejor disponible»: el primer toque del cajero aparta.
    const mas = page.getByRole('button', { name: 'Un boleto más' });
    await expect(mas).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await mas.tap();
    const cantidad = page.getByRole('group', { name: 'Cuántos boletos' }).locator('output');
    const apartada = page.locator('[data-apartado]');
    await expect(apartada).toHaveCount(1, { timeout: 30_000 });
    await expect(cantidad).toHaveText('2');

    const cuerpos: unknown[] = [];
    await page.route('**/taquilla/holds/release', (ruta) => {
      cuerpos.push(ruta.request().postDataJSON());
      return ruta.fulfill({ status: 500, json: { message: 'sin base' } });
    });
    const aviso = page.getByRole('status').filter({ hasText: 'Sigue apartado en esta venta.' });
    // Bajar la cantidad devuelve lo apartado y vuelve a apartar: si no se puede devolver, todo queda como estaba.
    const menos = page.getByRole('button', { name: 'Un boleto menos' });
    await menos.tap();
    await expect(aviso).toBeVisible();
    await expect(cantidad).toHaveText('2');
    await expect(apartada).toHaveCount(1);
    // La caja no pregunta nada ni manda motivo: el servidor anota «Quitado de la venta».
    expect(cuerpos).toHaveLength(1);
    expect(Object.keys(cuerpos[0] as object)).toEqual(['holdIds']);

    await page.unroute('**/taquilla/holds/release');
    const soltado = page.waitForResponse('**/taquilla/holds/release');
    await menos.tap();
    expect((await soltado).ok()).toBe(true);
    await expect(cantidad).toHaveText('1');
    await expect(apartada).toHaveCount(1);

    // Salir de la venta con un lugar apartado que no se puede devolver: se dice al volver.
    await page.route('**/taquilla/holds/release', (ruta) =>
      ruta.fulfill({ status: 500, json: { message: 'sin base' } })
    );
    const fallo = page.waitForResponse('**/taquilla/holds/release');
    await page.getByRole('link', { name: 'Buscar' }).filter({ visible: true }).tap();
    await fallo;
    await page.getByRole('link', { name: 'Vender' }).filter({ visible: true }).tap();
    await expect(
      page.getByRole('status').filter({ hasText: 'siguen apartados hasta que venzan' })
    ).toBeVisible();
  });

  test('«Soltar apartado» deja la venta con lo que sigue apartado, no con lo soltado', async ({
    page,
  }) => {
    await entrar(page);
    await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
    const mas = page.getByRole('button', { name: 'Un boleto más' });
    await expect(mas).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await mas.tap();
    const cantidad = page.getByRole('group', { name: 'Cuántos boletos' }).locator('output');
    await expect(page.locator('[data-apartado]')).toHaveCount(1, { timeout: 30_000 });
    await expect(cantidad).toHaveText('2');

    const apartados: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/inventory/staff/holds'))
        apartados.push(r.url());
    });
    await page.keyboard.press('Escape');
    const soltado = page.waitForResponse('**/taquilla/holds/release');
    const soltar = page.getByRole('button', { name: /Soltar apartado/ }).filter({ visible: true });
    await soltar.first().tap();
    // En teléfono el botón de la barra abre la hoja de cobro, con su propio botón.
    const deLaHoja = page.locator('[data-hoja] button').filter({ hasText: 'Soltar apartado' });
    if (await deLaHoja.count()) {
      await page.waitForTimeout(600);
      await deLaHoja.first().tap();
    }
    const respuesta = await soltado;
    expect(respuesta.ok()).toBe(true);
    expect((respuesta.request().postDataJSON() as { holdIds: string[] }).holdIds).toHaveLength(1);
    // Antes la venta seguía en 2: se cobraban 2 y salía 1.
    await expect(cantidad).toHaveText('1');
    await page.waitForTimeout(1500);
    expect(apartados, 'no se aparta otra vez a espaldas del cajero').toEqual([]);
  });
});
