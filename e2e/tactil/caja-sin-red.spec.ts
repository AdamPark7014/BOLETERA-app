/**
 * La caja sin red y los apartados renovables, con el dedo (WebKit, tablet 1180×820).
 *
 * 1. Una venta sin red con butacas se dice clarísimo, no imprime nada y queda en la lista de ESTA caja: la ve otro cajero,
 *    el corte no cierra sin gerente y motivo, queda marcado y administración la atiende.
 * 2. El apartado de la caja se alarga sin soltarse y sigue ahí tras recargar la página.
 *
 * Cuentas de la fixture: `caja.` y `turno-viejo.` + TACTIL_EMAIL. El PIN de gerente es el de desarrollo.
 */
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { esperarHidratado } from './comprobaciones';
import { ADMIN_URL, API_URL, EXIGIR, sesionPanel, TAQUILLA_URL } from './entorno';

const SLUG = 'evento-de-prueba-tactil';
const CLAVE = process.env.TACTIL_PASSWORD ?? '';
const cuenta = (prefijo: string) => `${prefijo}.${process.env.TACTIL_EMAIL ?? ''}`.toLowerCase();
const PIN = '2468';
const MOTIVO = 'Prueba táctil sin red';
let eventId = '';

const tokenPanel = () => sesionPanel().find((p) => p.name === 'boletera_token')!.value;
const con = (token: string) => ({ authorization: `Bearer ${token}` });

type Plano = {
  holds: Array<{ id: string; seatId: string }>;
  holdSeconds: number | null;
};

async function plano(request: APIRequestContext): Promise<Plano> {
  const r = await request.get(`${API_URL}/hold-map/events/${eventId}`, {
    headers: con(tokenPanel()),
  });
  expect(r.status()).toBe(200);
  return (await r.json()) as Plano;
}

async function soltarTodo(request: APIRequestContext) {
  const { holds } = await plano(request);
  if (!holds.length) return;
  const r = await request.post(`${API_URL}/layouts/plano/seats/release`, {
    headers: con(tokenPanel()),
    data: { eventId, seatIds: holds.map((h) => h.seatId), reason: MOTIVO },
  });
  expect(r.ok(), `soltar: ${r.status()}`).toBeTruthy();
}

test.beforeAll(async ({ request }) => {
  const hay = await request.get(`${TAQUILLA_URL}/login`).catch(() => null);
  const evento = await request.get(`${API_URL}/discovery/events/${SLUG}`).catch(() => null);
  if (!EXIGIR) test.skip(!hay?.ok() || !evento?.ok() || !CLAVE, 'Sin taquilla, evento o cuenta.');
  expect(evento?.ok(), 'el evento de la fixture').toBeTruthy();
  eventId = ((await evento!.json()) as { id: string }).id;
});

test.beforeEach(async ({ request, page }) => {
  await soltarTodo(request);
  // Cualquier impresión se cuenta: sin registro en el servidor no debe haber ninguna.
  await page.addInitScript(() => {
    const w = window as unknown as { __impresiones: number };
    w.__impresiones = 0;
    window.print = () => {
      w.__impresiones += 1;
    };
  });
});

test.afterAll(async ({ request }) => {
  if (eventId) await soltarTodo(request);
});

async function entrar(page: Page, correo: string) {
  await page.goto(`${TAQUILLA_URL}/login`);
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

/** La sesión del cajero se borra como al salir de la caja; la cola de ventas vive en el equipo. */
async function salir(page: Page) {
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (
        /^(taquilla_|boletera_(org|pos_|terminal_id|cashier_id|opening_cash|last_receipt))/.test(k)
      )
        localStorage.removeItem(k);
    }
  });
}

/** Toca dos butacas libres a la vista (entra a la primera zona si el plano está completo). */
async function elegirDos(page: Page) {
  const mapa = 'svg[aria-label="Plano de butacas"]';
  const zonas = page.locator('[aria-label="Zona"] button:not([data-todas])');
  await expect(page.locator(mapa).or(zonas).first()).toBeVisible({ timeout: 60_000 });
  if (!(await page.locator(`${mapa} [data-i]`).count())) await zonas.first().tap();
  await expect(page.locator(`${mapa} [data-i]`).first()).toBeAttached();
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
  }, mapa);
  expect(libres.length, 'butacas libres a la vista').toBe(2);
  for (const b of libres) {
    await page.touchscreen.tap(b.x, b.y);
    await page.waitForTimeout(600);
  }
}

/** «Cobrar» en efectivo exacto y su confirmación. */
async function cobrar(page: Page) {
  const dialogo = page.locator('[data-confirmar-cobro]');
  const exacto = page.locator('[aria-labelledby="recibe-t"] button').filter({ visible: true });
  if (await exacto.count()) await exacto.first().tap();
  await page.waitForTimeout(400);
  await page
    .getByRole('button', { name: /^Cobrar/ })
    .filter({ visible: true })
    .first()
    .tap();
  await expect(dialogo).toBeVisible();
  const confirmar = dialogo.getByRole('button', { name: /^Confirmar/ });
  await expect(confirmar).toBeEnabled();
  await page.waitForTimeout(700);
  await confirmar.tap();
}

const enCola = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<
        Array<{ id: string; payload: { terminalId: string; checkoutData: { seatIds?: string[] } } }>
      >((ok, mal) => {
        const abrir = indexedDB.open('boletera-taquilla');
        abrir.onerror = () => mal(abrir.error);
        abrir.onsuccess = () => {
          const q = abrir.result.transaction('sales').objectStore('sales').getAll();
          q.onsuccess = () => ok(q.result);
          q.onerror = () => mal(q.error);
        };
      })
  );

async function contarEfectivo(page: Page, cuanto: string) {
  await page
    .getByRole('radio', { name: 'Escribir total' })
    .or(page.getByRole('button', { name: 'Escribir total' }))
    .first()
    .tap();
  await page.locator('#manual-counted').fill(cuanto);
}

/**
 * Vende dos butacas en efectivo, la red se cae a media cobranza (se revisa lo que ve el cajero) y administración aparta
 * esos lugares antes de que vuelva: al subir, el servidor rechaza la venta y queda «por revisar» en la caja.
 */
async function ventaRechazada(page: Page, context: BrowserContext, request: APIRequestContext) {
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await elegirDos(page);
  // La red se cae a media cobranza: los lugares ya se apartaron y el cobro no llega al servidor. (Sin red desde antes,
  // la caja no aparta y por eso no guarda una venta con butacas: así debe ser.)
  await page.route('**/taquilla/checkout', async (route) => {
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await route.abort();
  });
  await cobrar(page);
  const aviso = page.getByRole('alertdialog', { name: 'Venta guardada sin red' });
  await expect(aviso).toContainText('No imprimas ni entregues boletos todavía.');
  await expect(aviso).toContainText('2 boletos');
  for (const b of await aviso.getByRole('button').all()) {
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(
    await page.evaluate(() => (window as unknown as { __impresiones: number }).__impresiones)
  ).toBe(0);
  await page.waitForTimeout(700);
  await aviso.getByRole('button', { name: 'Entendido' }).tap();
  await expect(aviso).toBeHidden();

  const [venta] = await enCola(page);
  const seatIds = venta!.payload.checkoutData.seatIds!;
  expect(seatIds).toHaveLength(2);
  await soltarTodo(request);
  const bloqueo = await request.post(`${API_URL}/layouts/plano/seats/hold`, {
    headers: con(tokenPanel()),
    data: { eventId, seatIds, reason: MOTIVO, category: 'OTRO', durationMinutes: 30 },
  });
  expect(bloqueo.ok(), `apartar: ${bloqueo.status()}`).toBeTruthy();
  await page.unroute('**/taquilla/checkout');
  await context.setOffline(false);
  return { id: venta!.id, terminalId: venta!.payload.terminalId };
}

/** Entra a «Corte» por el aviso «1 por revisar» y devuelve la lista. */
async function abrirPorRevisar(page: Page) {
  const liga = page.getByRole('link', { name: /1 por revisar/ });
  await expect(liga).toBeVisible({ timeout: 90_000 });
  await liga.tap();
  await expect(page).toHaveURL(/\/corte/);
  return page.locator('#por-revisar');
}

// La caja instala un service worker y sus peticiones no pasarían por la ruta que corta la red a media cobranza.
test.use({ serviceWorkers: 'block' });
test('venta sin red: se ve claro, no imprime, el corte pide gerente y nadie la pierde', async ({
  page,
  context,
  request,
}) => {
  await entrar(page, cuenta('caja'));
  await ventaRechazada(page, context, request);

  const liga = page.getByRole('link', { name: /1 por revisar/ });
  await expect(liga).toBeVisible({ timeout: 90_000 });
  expect((await liga.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await liga.tap();
  await expect(page).toHaveURL(/\/corte/);
  const lista = page.locator('#por-revisar');
  await expect(lista).toContainText('No imprimas ni entregues boletos hasta que suban.');
  await expect(lista).toContainText('2 boletos');
  await expect(lista.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  await expect(lista.getByRole('button', { name: /Resolver/ })).toBeVisible();

  // Otro cajero en la misma caja: la venta sigue ahí y no se la sube con su sesión.
  await salir(page);
  await entrar(page, cuenta('turno-viejo'));
  await page.goto(`${TAQUILLA_URL}/corte`);
  await expect(page.locator('#por-revisar')).toContainText('La vendió otra persona');

  await salir(page);
  await entrar(page, cuenta('caja'));
  await page.goto(`${TAQUILLA_URL}/corte`);
  await contarEfectivo(page, '500');
  await expect(page.getByRole('button', { name: /^Cerrar (turno|corte)/ }).first()).toBeDisabled();
  await page.getByRole('button', { name: 'Cerrar con gerente' }).tap();
  const gerente = page.getByRole('alertdialog', { name: 'Cerrar con ventas por revisar' });
  await gerente.getByLabel('Motivo').fill(MOTIVO);
  await gerente.locator('input[type="password"]').fill(PIN);
  await gerente.getByRole('button', { name: 'Cerrar corte' }).tap();
  await expect(page.getByText(/Cerrado con 1 venta por revisar/)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#por-revisar')).toContainText('Ya quedó reportada en un corte.');

  // Administración la ve en «esperan tu decisión» y la atiende.
  await page.addInitScript((pares) => {
    for (const p of pares) localStorage.setItem(p.name, p.value);
  }, sesionPanel());
  await page.goto(`${ADMIN_URL}/taquilla`);
  await expect(page.getByText('1 venta sin registrar al cerrar').first()).toBeVisible({
    timeout: 60_000,
  });
  const espera = page.locator('#sin-red');
  await expect(espera).toContainText(MOTIVO, { timeout: 60_000 });
  const porAtender = espera.getByRole('button', { name: 'Ya la atendí' });
  const habia = await porAtender.count();
  await porAtender.first().tap();
  await espera.getByLabel('Qué hiciste con ella').fill('Se devolvió el efectivo al cliente');
  await espera.getByRole('button', { name: 'Guardar' }).tap();
  await expect(porAtender).toHaveCount(habia - 1);
});

test('resolver en la caja pide PIN y motivo, y lo ya resuelto no se puede volver a subir', async ({
  page,
  context,
  request,
}) => {
  await entrar(page, cuenta('caja'));
  await ventaRechazada(page, context, request);
  const lista = await abrirPorRevisar(page);
  await lista.getByRole('button', { name: /Resolver/ }).tap();
  const dialogo = page.getByRole('alertdialog', { name: 'Resolver la venta' });
  const quitar = dialogo.getByRole('button', { name: 'Quitar de la lista' });
  await expect(quitar).toBeDisabled();
  await dialogo.locator('input[type="password"]').fill(PIN);
  await quitar.tap();
  await expect(dialogo).toContainText('Escribe el motivo');
  await dialogo.getByLabel('Motivo').fill('Se devolvió el efectivo al cliente');
  await dialogo.locator('input[type="password"]').fill(PIN);
  for (const b of await dialogo.getByRole('button').all()) {
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  const [resuelta] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/taquilla/pendientes/resolver')),
    quitar.tap(),
  ]);
  expect(resuelta.status()).toBe(201);
  await expect(lista).toContainText('Venta resuelta y quitada de la lista.');
  expect(await enCola(page)).toHaveLength(0);

  // Se resolvió desde otro lado: la caja no puede volver a subirla y solo le queda quitarla.
  await soltarTodo(request);
  const { id, terminalId } = await ventaRechazada(page, context, request);
  const otra = await abrirPorRevisar(page);
  const atendida = await request.post(`${API_URL}/taquilla/pendientes/resolver`, {
    headers: con(tokenPanel()),
    data: { terminalId, clientSaleId: id, managerPin: PIN, motivo: 'Se le dieron otros lugares' },
  });
  expect(atendida.ok(), `resolver: ${atendida.status()}`).toBeTruthy();
  await page.waitForTimeout(5500);
  await otra.getByRole('button', { name: 'Reintentar' }).tap();
  await expect(otra).toContainText('ya se resolvió', { timeout: 30_000 });
  await expect(otra.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  await otra.getByRole('button', { name: 'Quitar de la lista' }).tap();
  await expect(otra).toContainText('Venta quitada de la lista.');
  expect(await enCola(page)).toHaveLength(0);
});

test('el apartado se alarga solo sin soltarse, sigue tras recargar y avisa si se perdió', async ({
  page,
  request,
}) => {
  const antes = (await plano(request)).holdSeconds;
  const durar = (minutes: number) =>
    request.patch(`${API_URL}/events/manage/${eventId}/hold-expiration`, {
      headers: con(tokenPanel()),
      data: { minutes },
    });
  const renovacion = () =>
    page.waitForResponse((r) => r.url().endsWith('/inventory/staff/holds/renew'));
  // La caja no suelta para volver a apartar: ni al subir la cantidad, ni al alargar, ni al recargar.
  let sueltos = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/taquilla/holds/release')) sueltos += 1;
  });
  // Dos minutos: al apartar ya queda poco.
  expect((await durar(2)).ok()).toBeTruthy();
  try {
    await entrar(page, cuenta('caja'));
    await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
    // «Mejor disponible»: subir la cantidad aparta los dos mejores lugares juntos, y con la cajera ahí se alarga solo.
    const sola = renovacion();
    await page.getByRole('button', { name: 'Un boleto más' }).tap();
    expect((await sola).status()).toBe(201);
    const aviso = page.locator('[data-aviso-apartado]');
    await expect(aviso).toContainText('vencen en', { timeout: 30_000 });
    const propios = (await plano(request)).holds.map((h) => h.id).sort();
    expect(propios).toHaveLength(2);

    const boton = aviso.getByRole('button', { name: 'Más tiempo' });
    expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const [aMano] = await Promise.all([renovacion(), boton.tap()]);
    expect(aMano.status()).toBe(201);
    await expect(page.getByText('Apartado alargado.')).toBeVisible();
    expect((await plano(request)).holds.map((h) => h.id).sort()).toEqual(propios);

    await page.reload();
    await expect(page.locator('[data-aviso-apartado]')).toContainText('vencen en', {
      timeout: 60_000,
    });
    await page.waitForTimeout(1500);
    // Ni se soltaron ni se apartaron otros.
    expect((await plano(request)).holds.map((h) => h.id).sort()).toEqual(propios);
    expect(sueltos).toBe(0);

    // Administración los suelta: al siguiente intento la caja lo dice y no aparta otros por su cuenta.
    await soltarTodo(request);
    await page.locator('[data-aviso-apartado]').getByRole('button', { name: 'Más tiempo' }).tap();
    await expect(page.locator('[data-aviso-perdido]')).toContainText('Se perdió el lugar', {
      timeout: 30_000,
    });
    expect((await plano(request)).holds).toHaveLength(0);
  } finally {
    await durar(antes ? Math.max(1, Math.round(antes / 60)) : 5);
  }
});

test('un «+» antes de que lleguen las funciones aparta los dos lugares', async ({
  page,
  request,
}) => {
  await entrar(page, cuenta('caja'));
  // El plano llega antes que las funciones: el «+» ya está en pantalla y el toque no puede quedarse en sugerencia.
  await page.route('**/taquilla/events**', async (route) => {
    await new Promise((listo) => setTimeout(listo, 5000));
    await route.continue();
  });
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await page.getByRole('button', { name: 'Un boleto más' }).tap();
  await expect.poll(async () => (await plano(request)).holds.length, { timeout: 20_000 }).toBe(2);
});

test('el primer «+» cuenta aunque llegue en el primer medio segundo de la página', async ({
  page,
  request,
}) => {
  await entrar(page, cuenta('caja'));
  // Reloj de la página detenido en 100 ms: el antirrebote de la hoja de cobro no debe tragarse un toque si la hoja
  // nunca se abrió (antes se perdía todo toque durante los primeros 450 ms y fallaba a ratos en la CI).
  await page.addInitScript(() => {
    performance.now = () => 100;
  });
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  await page.getByRole('button', { name: 'Un boleto más' }).tap();
  await expect.poll(async () => (await plano(request)).holds.length, { timeout: 20_000 }).toBe(2);
});

test('un «+» y un «−» seguidos mientras se aparta no dejan la venta sin lugares', async ({
  page,
  request,
}) => {
  await entrar(page, cuenta('caja'));
  await page.goto(`${TAQUILLA_URL}/venta?eventId=${eventId}`);
  // La respuesta del apartado se detiene mientras la cajera sube y baja la cantidad.
  let seguir!: () => void;
  const detenida = new Promise<void>((listo) => (seguir = listo));
  await page.route('**/inventory/staff/holds/best-available', async (route) => {
    await detenida;
    await route.continue();
  });
  const pedido = page.waitForRequest('**/inventory/staff/holds/best-available');
  await page.getByRole('button', { name: 'Un boleto más' }).tap();
  await pedido;
  await page.getByRole('button', { name: 'Un boleto más' }).tap();
  await page.getByRole('button', { name: 'Un boleto menos' }).tap();
  seguir();
  await expect.poll(async () => (await plano(request)).holds.length).toBe(2);
  await page.waitForTimeout(1500);
  expect((await plano(request)).holds).toHaveLength(2);
});
