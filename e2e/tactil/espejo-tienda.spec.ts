/**
 * Espejo de la tienda: guarda las respuestas de cada página (con datos de prueba) para medir el diseño de `main` en otra
 * máquina sin levantar la tienda ni publicarla. Solo corre a mano: `gh workflow run tactil.yml -f filtro='espejo de la tienda'`.
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { API_URL, WEB_URL } from './entorno';

const SALIDA = join(process.env.TACTIL_SALIDA || 'capturas', 'espejo');
const ANCHOS = [360, 390, 430, 820, 844, 1180, 1366, 1536, 1920, 2560, 3440];
const RUTAS = [
  '/',
  '/events',
  '/events/daniel-boaventura-funcion-de-prueba',
  '/events/daniel-boaventura-funcion-de-prueba?comprar=1',
  '/events/evento-de-prueba-tactil',
  '/venues',
  '/buscar',
  '/artistas',
  '/ciudades',
  '/puntos-de-venta',
  '/cart',
  '/checkout',
  '/ayuda',
  '/login',
  '/login/forgot',
  '/membresias',
  '/abonos',
  '/resale',
  '/calendario',
  '/terminos',
  '/privacidad',
];

test('espejo de la tienda', async ({ browser }) => {
  test.skip(process.env.FILTRO !== 'espejo de la tienda', 'solo a mano');
  test.setTimeout(30 * 60_000);
  mkdirSync(join(SALIDA, 'cuerpos'), { recursive: true });
  const indice: Record<string, { archivo: string; estado: number; tipo: string }> = {};
  const propias = [new URL(WEB_URL).origin, new URL(API_URL).origin];
  const guardar = (url: string, rsc: boolean, estado: number, tipo: string, cuerpo: Buffer) => {
    const u = new URL(url);
    const llave = `${rsc ? 'RSC ' : ''}${u.pathname}${u.search}`;
    if (!propias.includes(u.origin) || u.pathname.startsWith('/_next/static/') || indice[llave])
      return;
    const archivo = String(Object.keys(indice).length);
    writeFileSync(join(SALIDA, 'cuerpos', archivo), cuerpo);
    indice[llave] = { archivo, estado, tipo };
  };

  const recintos = new Set<string>();
  const ligas = new Set<string>();
  for (const ancho of ANCHOS) {
    const context = await browser.newContext({
      viewport: { width: ancho, height: ancho === 844 ? 390 : 900 },
      hasTouch: false,
      isMobile: false,
    });
    const page = await context.newPage();
    const pendientes: Promise<unknown>[] = [];
    page.on('response', (r) => {
      const q = r.request();
      // Del precio final se guarda la respuesta aunque sea POST: sin ella la copia no deja continuar al pago.
      const precio = q.method() === 'POST' && r.url().endsWith('/pricing/calculate-cart');
      if (precio && r.ok())
        pendientes.push(
          r
            .body()
            .then((b) => {
              const llave = `POST ${new URL(r.url()).pathname}`;
              if (indice[llave]) return;
              const archivo = String(Object.keys(indice).length);
              writeFileSync(join(SALIDA, 'cuerpos', archivo), b);
              indice[llave] = { archivo, estado: 200, tipo: 'application/json' };
            })
            .catch(() => undefined)
        );
      if (q.method() !== 'GET' || r.status() >= 300) return;
      pendientes.push(
        r
          .body()
          .then((b) =>
            guardar(r.url(), !!q.headers().rsc, r.status(), r.headers()['content-type'] ?? '', b)
          )
          .catch(() => undefined)
      );
    });
    const visitar = async (ruta: string) => {
      const respuesta = await page.goto(`${WEB_URL}${ruta}`);
      expect.soft(respuesta?.status() ?? 0, `${ruta} responde mal`).toBeLessThan(400);
      await page.waitForTimeout(1500);
      for (const href of await page
        .locator('a[href^="/"]')
        .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? '')))
        ligas.add(href.split('#')[0]);
      // Baja por la página para que carguen las fotos diferidas.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((listo) => setTimeout(listo, 60));
        }
      });
      // Todas las medidas de cada foto, aunque este ancho no las pida.
      const fotos = await page.evaluate(() =>
        [...document.querySelectorAll('img[srcset], source[srcset]')].flatMap((e) =>
          (e.getAttribute('srcset') ?? '')
            .split(/,\s+/)
            .map((s) => new URL(s.trim().split(/\s+/)[0], location.href).href)
        )
      );
      for (const url of new Set(fotos)) {
        const u = new URL(url);
        if (!propias.includes(u.origin) || indice[`${u.pathname}${u.search}`]) continue;
        const r = await context.request.get(url);
        if (r.ok()) guardar(url, false, r.status(), r.headers()['content-type'], await r.body());
      }
    };
    for (const ruta of RUTAS) await visitar(ruta);
    await page.goto(`${WEB_URL}/venues`);
    for (const href of await page
      .locator('a[href^="/venues/"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? '')))
      recintos.add(href.split(/[?#]/)[0]);
    for (const ruta of [...recintos].slice(0, 2)) await visitar(ruta);
    // A 1366 el capataz sigue cada liga: se copia también a dónde llevan, y aquí se ve si alguna está rota.
    if (ancho === 1366) {
      for (const ruta of [...ligas].filter((l) => l && !indice[l])) await visitar(ruta);
      await page.goto(`${WEB_URL}/events/evento-de-prueba-tactil?comprar=1`);
      await page.getByRole('button', { name: /^Mejor lugar/ }).click({ timeout: 60_000 });
      await expect(page.getByRole('button', { name: 'Continuar al pago' })).toBeEnabled({
        timeout: 30_000,
      });
    }
    await Promise.all(pendientes);
    await context.close();
  }

  for (const [de, a] of [
    ['apps/web/.next/static', 'static'],
    ['apps/web/public', 'public'],
  ])
    if (existsSync(de)) cpSync(de, join(SALIDA, a), { recursive: true });
  writeFileSync(
    join(SALIDA, 'indice.json'),
    JSON.stringify({ web: WEB_URL, api: API_URL, recintos: [...recintos].slice(0, 2), indice })
  );
  expect(Object.keys(indice).length).toBeGreaterThan(RUTAS.length);
});
