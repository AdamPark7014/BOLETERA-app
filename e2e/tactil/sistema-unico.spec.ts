/**
 * El sistema único (`SISTEMA_UNICO=1`) en la caja, con el dedo (WebKit), en claro y oscuro y a 390, 844 acostado, 820, 1180 y 1536:
 * Vender y Cobrar sin desborde lateral, sin botones tapados ni chicos, un doble toque en «Cobrar» no cobra, se cobra una
 * sola vez y «Imprimir» queda a la vista. También una venta mixta completa contra la API. Deja una captura de cada paso para compararla con el dibujo.
 *
 * El interruptor de la caja se fija al compilar: se prueba contra `TAQUILLA_SISTEMA_URL` (una caja compilada con
 * `SISTEMA_UNICO=1`). Sin ella se salta (con `TACTIL_EXIGIR=1`, falla). Cuentas y evento: como `caja-cobro.spec.ts`.
 *   TACTIL_SISTEMA_RUTA  (opcional) ruta de la venta, por omisión `/venta`
 */
import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { esperarHidratado } from './comprobaciones';
import { API_URL, EXIGIR } from './entorno';

const URL_CAJA = (process.env.TAQUILLA_SISTEMA_URL || '').replace(/\/+$/, '');
const RUTA = process.env.TACTIL_SISTEMA_RUTA || '/venta';
const CORREO =
  process.env.TACTIL_CAJA_CORREO || `caja.${process.env.TACTIL_EMAIL ?? ''}`.toLowerCase();
const CLAVE = process.env.TACTIL_CAJA_CLAVE || process.env.TACTIL_PASSWORD || '';
const SLUG = process.env.TACTIL_EVENTO_CAJA || 'evento-de-prueba-tactil';

let eventId = '';

test.beforeAll(async ({ request }) => {
  if (EXIGIR) expect(URL_CAJA, 'TAQUILLA_SISTEMA_URL').toBeTruthy();
  const hay = URL_CAJA ? await request.get(`${URL_CAJA}/login`).catch(() => null) : null;
  const evento = await request.get(`${API_URL}/discovery/events/${SLUG}`).catch(() => null);
  if (!EXIGIR) test.skip(!hay?.ok() || !evento?.ok() || !CLAVE, 'Sin caja con el sistema único.');
  expect(evento?.ok(), 'el evento de la fixture').toBeTruthy();
  eventId = ((await evento!.json()) as { id: string }).id;
});

async function entrar(page: Page) {
  await page.goto(`${URL_CAJA}/login`);
  await esperarHidratado(page.locator('button[type="submit"]').first());
  await page.locator('input[type="email"]').fill(CORREO);
  await page.locator('input[type="password"]').fill(CLAVE);
  const fondo = page.locator('input[inputmode="decimal"], input[type="number"]').first();
  if (await fondo.count()) await fondo.fill('500');
  await page.locator('button[type="submit"]').first().tap();
  const seguir = page.getByRole('button', { name: /Seguir con este turno/i });
  const dentro = page.locator('.bts, header button[aria-haspopup="menu"]').first();
  await expect(seguir.or(dentro).first()).toBeVisible({ timeout: 60_000 });
  if (await seguir.isVisible()) await seguir.tap();
  await expect(dentro).toBeVisible({ timeout: 60_000 });
  // La primera entrada instala el service worker, que toma la página al activarse. Cargar otra página justo en ese
  // momento hacía fallar a WebKit («internal error» o página en blanco, 1 de cada 25).
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
}

/**
 * La pantalla como una página fija (estilos, letras e imágenes dentro, sin código): el capataz de diseño la mide en todos los
 * tamaños sin levantar la API. Solo lleva los datos de la fixture.
 */
async function paginaFija(page: Page, ruta: string) {
  const html = await page.evaluate(async () => {
    const vistas = new Map<string, string>();
    const adentro = async (url: string) => {
      if (url.startsWith('data:')) return url;
      if (!vistas.has(url)) {
        const datos = await fetch(url)
          .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
          .then(
            (b) =>
              new Promise<string>((listo) => {
                const lector = new FileReader();
                lector.onload = () => listo(String(lector.result));
                lector.readAsDataURL(b);
              })
          )
          .catch(() => 'data:,');
        vistas.set(url, datos);
      }
      return vistas.get(url)!;
    };
    let estilos = '';
    for (const hoja of Array.from(document.styleSheets)) {
      const base = hoja.href ?? document.baseURI;
      // El texto original: `cssText` pierde los `font` abreviados que llevan variables y la página sale con otra letra.
      const texto = hoja.href
        ? await fetch(hoja.href).then((r) => r.text())
        : (hoja.ownerNode?.textContent ?? '');
      const partes = texto.split(/url\(\s*["']?([^"')]+)["']?\s*\)/);
      for (let i = 1; i < partes.length; i += 2) {
        partes[i] = `url("${await adentro(new URL(partes[i]!, base).href)}")`;
      }
      estilos += `${partes.join('')}\n`;
    }
    const copia = document.documentElement.cloneNode(true) as HTMLElement;
    const campos = document.querySelectorAll('input');
    copia
      .querySelectorAll('input')
      .forEach((campo, i) => campo.setAttribute('value', campos[i]!.value));
    const fotos = Array.from(document.querySelectorAll('img'), (img) => img.currentSrc || img.src);
    const copias = Array.from(copia.querySelectorAll('img'));
    for (const [i, img] of copias.entries()) {
      img.removeAttribute('srcset');
      if (fotos[i]) img.setAttribute('src', await adentro(fotos[i]!));
    }
    copia
      .querySelectorAll('script, link, style, next-route-announcer')
      .forEach((nodo) => nodo.remove());
    const hoja = document.createElement('style');
    hoja.textContent = estilos;
    copia.querySelector('head')!.append(hoja);
    return `<!doctype html>${copia.outerHTML}`;
  });
  await writeFile(ruta, html);
}

/** Lo que se revisa en cada paso: nada de lado y cada botón se alcanza y se puede tocar con el dedo. */
async function revisar(page: Page, paso: string, carpeta: (nombre: string) => string) {
  await page.waitForTimeout(600);
  await page.screenshot({ path: carpeta(`${paso}.png`) });
  await paginaFija(page, carpeta(`${paso}.html`));
  const lado = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(lado, `${paso}: la página se va de lado`).toBeLessThanOrEqual(0);
  const malos = await page.evaluate(() => {
    const salida: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>('.bts button, .bts a[href]')) {
      if (b.closest('[aria-hidden="true"], [inert], details:not([open]) > :not(summary)')) continue;
      if (getComputedStyle(b).visibility === 'hidden' || !b.getClientRects().length) continue;
      b.scrollIntoView({ block: 'center', inline: 'center' });
      const r = b.getBoundingClientRect();
      // Escondido a la vista (1×1): solo para el teclado y el lector de pantalla.
      if (r.width <= 1 && r.height <= 1) continue;
      const nombre = (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 32);
      // Lo que el dedo alcanza: un botón puede verse más chico si su zona de toque llega a 40 px.
      const toca = (dy: number) => {
        const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy);
        return Boolean(e && b.contains(e));
      };
      const alto = r.height >= 39.5 || (toca(-19.5) && toca(19.5));
      if (r.width < 39.5 || !alto) {
        salida.push(`chico ${Math.round(r.width)}x${Math.round(r.height)}: ${nombre}`);
      }
      const arriba = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!arriba || !b.contains(arriba)) salida.push(`tapado: ${nombre}`);
    }
    window.scrollTo(0, 0);
    return salida;
  });
  expect(malos, `${paso}: botones chicos o tapados`).toEqual([]);
}

for (const tema of ['claro', 'oscuro'] as const) {
  test(`Vender y Cobrar (${tema}): sin desborde ni botones tapados, un doble toque no cobra y se cobra una vez`, async ({
    page,
  }, info) => {
    await page.addInitScript((t) => window.localStorage.setItem('bt.sistema.tema', t), tema);
    let cobros = 0;
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/taquilla\/checkout$/.test(r.url())) cobros += 1;
    });
    const carpeta = (nombre: string) => info.outputPath(`${tema}-${nombre}`);

    await entrar(page);
    await page.goto(`${URL_CAJA}${RUTA}?eventId=${eventId}`);
    const sistema = page.locator('.bts');
    await expect(page.locator('.bts.p-vender')).toBeVisible({ timeout: 90_000 });
    await expect(sistema).toHaveAttribute('data-tema', tema);
    await expect(page.locator('.zl:not([disabled])').first()).toBeVisible();
    await revisar(page, '1-zona', carpeta);

    await page.locator('.zl:not([disabled])').first().tap();
    const cobrar = page.locator('button.cobrar').filter({ visible: true }).first();
    await expect(cobrar).toBeEnabled();
    await revisar(page, '2-lugares', carpeta);

    // Doble toque en «Cobrar»: abre la pantalla de cobro, no cobra.
    const c = (await cobrar.boundingBox())!;
    const x = c.x + c.width / 2;
    const y = c.y + c.height / 2;
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(90);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('.bts.p-cobrar')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1200);
    expect(cobros, 'el doble toque en «Cobrar» cobró').toBe(0);

    await page.locator('.metodos button', { hasText: 'Efectivo' }).tap();
    const confirmar = page.locator('button.final');
    await expect(confirmar).toBeEnabled();
    await revisar(page, '3-cobrar', carpeta);
    await expect(confirmar, '«Confirmar cobro» a la vista sin deslizar').toBeInViewport({
      ratio: 0.99,
    });
    await confirmar.tap();
    await expect(page.locator('.bts.p-hecho')).toBeVisible({ timeout: 60_000 });
    expect(cobros, 'cobros tras confirmar').toBe(1);
    await revisar(page, '4-listo', carpeta);
    await expect(
      page
        .getByRole('button', { name: /Imprimir/ })
        .filter({ visible: true })
        .first()
    ).toBeInViewport({ ratio: 0.99 });

    // Las otras pantallas de la caja, con la misma sesión (cada entrada extra acerca al tope de intentos por minuto).
    for (const [ruta, paso] of [
      ['/willcall', '5-entregar'],
      ['/buscar', '6-buscar'],
      ['/acceso', '7-puerta'],
      ['/corte', '8-corte'],
    ] as const) {
      await page.goto(`${URL_CAJA}${ruta}`);
      await expect(page.locator('.bts.caja h1').first()).toBeVisible({ timeout: 90_000 });
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await revisar(page, paso, carpeta);
      if (ruta === '/willcall') {
        // La ficha de una compra: sin revisar la identificación no se entrega.
        await page.getByRole('list', { name: 'Compras' }).locator('.fila').first().tap();
        const entregar = page.getByRole('button', { name: /^Entregar \d+ boleto/ });
        await expect(entregar).toBeDisabled();
        await page.getByLabel('Identificación revisada').tap();
        await expect(entregar).toBeEnabled();
        await revisar(page, '5b-compra', carpeta);
      }
      if (ruta === '/buscar') {
        // La ficha de una venta: reimprimir, cambiar y anular.
        await page.locator('.lista .fila').first().tap();
        await expect(page.getByRole('region', { name: 'Detalle de la venta' })).toBeVisible();
        await expect(page.getByText('Boleto escaneado'), 'se abrió por folio').toBeHidden();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await revisar(page, '6b-venta', carpeta);
      }
    }

    // Corte: al contar se dice si cuadra. No se cierra: el turno lo usan las demás pruebas.
    const cerrar = page.getByRole('button', { name: 'Cerrar corte' });
    await expect(cerrar).toBeDisabled();
    await page.getByRole('button', { name: 'Agregar uno de $500' }).tap();
    await expect(page.getByText(/^(Faltan|Sobran) \$|^Cuadra$/)).toBeVisible();
    await expect(cerrar).toBeEnabled();
    await revisar(page, '9-corte-contado', carpeta);
  });
}

test('Mixto: parte en efectivo y parte en la terminal, con su cambio, en una sola venta; y el corte cuadra', async ({
  page,
}, info) => {
  const enviados: Array<Record<string, unknown>> = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/taquilla\/checkout$/.test(r.url())) {
      enviados.push(r.postDataJSON() as Record<string, unknown>);
    }
  });
  const carpeta = (nombre: string) => info.outputPath(`mixto-${nombre}`);

  await entrar(page);
  await page.goto(`${URL_CAJA}${RUTA}?eventId=${eventId}`);
  await expect(page.locator('.bts.p-vender')).toBeVisible({ timeout: 90_000 });
  await page.locator('.zl:not([disabled])').first().tap();
  const cobrar = page.locator('button.cobrar').filter({ visible: true }).first();
  await expect(cobrar).toBeEnabled();
  await cobrar.tap();
  await expect(page.locator('.bts.p-cobrar')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1200);

  await page.locator('.metodos button', { hasText: 'Mixto' }).tap();
  const confirmar = page.locator('button.final');
  await expect(confirmar, 'sin la parte en efectivo no se confirma').toBeDisabled();
  await page.getByLabel('Parte que paga en efectivo').fill('50');
  await page.getByLabel('Efectivo recibido').fill('20');
  await expect(page.locator('.cobro > .cambio')).toContainText('Faltan');
  await expect(confirmar, 'con menos efectivo del que toca no se confirma').toBeDisabled();
  await page.getByLabel('Efectivo recibido').fill('100');
  await expect(page.locator('.cobro > .cambio')).toContainText('$50.00');
  await expect(confirmar).toBeEnabled();
  const reparto = await page.locator('.total .reparto b').allTextContents();
  await revisar(page, '1-cobrar', carpeta);
  await confirmar.tap();

  // La cifra de la terminal es la parte con tarjeta, y todavía no se registra nada.
  const yaCobre = page.getByRole('button', { name: 'Ya cobré' });
  await expect(yaCobre).toBeVisible({ timeout: 30_000 });
  expect(reparto[0]).toBe('$50.00');
  await expect(page.getByText(reparto[1]!, { exact: true }).first()).toBeVisible();
  expect(enviados, 'nada se cobra antes de «Ya cobré»').toHaveLength(0);
  await expect(yaCobre, '«Ya cobré» a la vista sin deslizar').toBeInViewport({ ratio: 0.99 });
  await revisar(page, '2-terminal', carpeta);
  await yaCobre.tap();

  await expect(page.locator('.bts.p-hecho')).toBeVisible({ timeout: 60_000 });
  expect(enviados).toHaveLength(1);
  const venta = enviados[0]!.checkoutData as Record<string, unknown>;
  const partes = venta.paymentParts as Array<{ method: string; amount: number }>;
  const parte = (forma: string) => Number(partes.find((x) => x.method === forma)?.amount);
  expect(parte('CASH')).toBe(50);
  expect(parte('CARD')).toBe(Number(reparto[1]!.replace(/[^0-9.]/g, '')));
  await expect(page.locator('.hecho .cambio')).toContainText('$50.00');
  await expect(page.locator('.hecho')).toContainText('Efectivo $50.00');
  const cabecera = (await page.locator('.cab .tx p').first().boundingBox())!;
  expect(cabecera.height, 'el folio no se parte palabra por palabra').toBeLessThanOrEqual(44);
  await revisar(page, '3-listo', carpeta);

  // Entregar una compra de la web: una sola vez, y queda dicho a qué hora.
  let entregas = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/taquilla\/willcall\/fulfill$/.test(r.url())) entregas += 1;
  });
  await page.goto(`${URL_CAJA}/willcall`);
  const compra = page.getByRole('list', { name: 'Compras' }).locator('.fila').first();
  await expect(compra).toBeVisible({ timeout: 90_000 });
  await compra.tap();
  await page.getByLabel('Identificación revisada').tap();
  await page.getByRole('button', { name: /^Entregar \d+ boleto/ }).tap();
  await expect(page.getByText(/^Entregado a las \d\d:\d\d$/)).toBeVisible({ timeout: 60_000 });
  expect(entregas, 'una sola entrega').toBe(1);
  await revisar(page, '3b-entregado', carpeta);

  // Cierre del turno: se cuenta justo lo que debe haber, cuadra y queda guardado una sola vez. Va al final porque la
  // siguiente entrada abre un turno nuevo.
  const cierres: number[] = [];
  page.on('response', (r) => {
    if (r.request().method() === 'POST' && /\/taquilla\/session\/end$/.test(r.url())) {
      cierres.push(r.status());
    }
  });
  await page.goto(`${URL_CAJA}/corte`);
  const debe = page.locator('.conteo .fig.grande b').first();
  await expect(debe).toContainText('$', { timeout: 90_000 });
  const esperado = (await debe.innerText()).replace(/[^0-9.]/g, '');
  expect(Number(esperado), 'fondo y efectivo del turno').toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Escribir total' }).tap();
  await page.getByLabel('Efectivo contado (MXN)').fill(esperado);
  await expect(page.getByText('Cuadra', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar corte' }).tap();
  await expect(page.getByRole('heading', { name: 'Turno cerrado' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole('button', { name: 'Imprimir corte' })).toBeVisible();
  expect(cierres, 'un solo cierre, aceptado').toHaveLength(1);
  expect(cierres[0]).toBeLessThan(300);
  await revisar(page, '4-cerrado', carpeta);
});
