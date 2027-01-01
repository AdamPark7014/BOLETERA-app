/**
 * Tienda «en grande» (`TIENDA_GRANDE=1`) en un iPhone: de la portada al resumen del pago sin pagar, la foto del evento
 * sin tapar y ningún enlace muerto en la portada. Con el interruptor apagado se salta, salvo con
 * `TACTIL_TIENDA_GRANDE=1`, que exige la tienda nueva.
 */
import { join } from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { cargarLoDiferido, esperarHidratado } from './comprobaciones';
import { API_URL, EXIGIR, WEB_GRANDE_URL, WEB_URL } from './entorno';
import { medirFotoPrincipal, puntoEnPantalla } from './foco';
import { barraDeSeleccion, elegirUnAsiento, esperarPlano } from './plano';

type EnLista = { slug: string; title: string; series?: { id: string } | null };
type Detalle = { slug: string; title: string; seatMap?: unknown; dates?: { slug: string }[] };

/** El API limita las peticiones por IP; si toca el tope (429), se espera a que se libere y se pide otra vez. */
async function pedir(request: APIRequestContext, url: string) {
  const r = await request.get(url);
  if (r.status() !== 429) return r;
  await new Promise((listo) => setTimeout(listo, 61_000));
  return request.get(url);
}

async function detalle(request: APIRequestContext, slug: string): Promise<Detalle | null> {
  const r = await pedir(request, `${API_URL}/discovery/events/${encodeURIComponent(slug)}`);
  return r.ok() ? ((await r.json()) as Detalle) : null;
}

/** Un evento con varias fechas y, en otra que no es la primera, plano de asientos. */
async function eventoDeVariasFechas(
  request: APIRequestContext
): Promise<{ titulo: string; fecha: string } | null> {
  const porSerie = new Map<string, EnLista[]>();
  let cursor = '';
  for (let pagina = 0; pagina < 4; pagina += 1) {
    const r = await pedir(
      request,
      `${API_URL}/discovery/events?limit=100${cursor ? `&cursor=${cursor}` : ''}`
    );
    expect(r.ok(), `el API no dio la cartelera (${r.status()})`).toBe(true);
    const lista = (await r.json()) as (EnLista & { id: string })[];
    for (const e of lista) {
      const clave = e.series?.id;
      if (clave) porSerie.set(clave, [...(porSerie.get(clave) ?? []), e]);
    }
    if (lista.length < 100) break;
    cursor = lista[lista.length - 1]!.id;
  }
  for (const funciones of porSerie.values()) {
    if (funciones.length < 2) continue;
    const primero = await detalle(request, funciones[0]!.slug);
    if (!primero?.seatMap) continue;
    const otra = primero.dates?.find((d) => d.slug !== primero.slug);
    if (otra && (await detalle(request, otra.slug))?.seatMap) {
      return { titulo: primero.title, fecha: otra.slug };
    }
  }
  return null;
}

/** La foto de la ficha, entera: ni el encabezado ni el título la pisan. */
async function comprobarFotoSinTapar(page: Page): Promise<void> {
  const foto = await page.locator('[data-bt-portada] img').first().boundingBox();
  const titulo = await page.locator('#evento-title').boundingBox();
  const encabezado = await page.locator('[data-site-header]').boundingBox();
  expect(foto && titulo && encabezado, 'falta la foto, el título o el encabezado').toBeTruthy();
  expect(foto!.y, 'el encabezado tapa la foto').toBeGreaterThanOrEqual(
    encabezado!.y + encabezado!.height - 2
  );
  expect(titulo!.y, 'el título monta la foto').toBeGreaterThanOrEqual(foto!.y + foto!.height - 2);
}

/** Lo que hizo el navegador, para saber por qué una pantalla se quedó vacía (la captura negra no lo dice). */
let bitacora: string[] = [];

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const estado = await page
    .evaluate(() => ({
      ruta: location.pathname,
      alto: document.documentElement.scrollHeight,
      hojas: [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
        (l) => `${l.href.split('/').pop()} ${l.sheet ? 'lista' : 'SIN CARGAR'}`
      ),
      bloques: [...document.querySelectorAll('.app-shell, .app-shell > *, .app-shell__content > *')]
        .slice(0, 40)
        .map(
          (e) =>
            `${e.tagName}.${e.getAttribute('class')?.slice(0, 40) ?? ''} ${getComputedStyle(e).display} ` +
            `${(e as HTMLElement).offsetHeight}px ${e.getAttribute('style')?.slice(0, 60) ?? ''}`
        ),
    }))
    .catch((e: unknown) => String(e));
  console.log('— navegador —\n' + bitacora.slice(-60).join('\n'));
  console.log('— pantalla —\n' + JSON.stringify(estado, null, 1));
});

test.beforeEach(async ({ page }) => {
  bitacora = [];
  const t0 = Date.now();
  const anota = (x: string) => bitacora.push(`${Date.now() - t0} ms ${x.slice(0, 300)}`);
  page.on('pageerror', (e) => anota(`error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && anota(`consola: ${m.text()}`));
  page.on('requestfailed', (r) => anota(`sin respuesta: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => {
    if (r.status() >= 400 || r.url().includes('_rsc=')) anota(`${r.status()} ${r.url()}`);
  });
  page.on('framenavigated', (f) => f === page.mainFrame() && anota(`dirección: ${f.url()}`));
  await page.goto(`${WEB_GRANDE_URL}/`, { waitUntil: 'load' });
  if ((await page.locator('main[data-grande]').count()) === 0) {
    const exigida = process.env.TACTIL_TIENDA_GRANDE === '1';
    expect(exigida, 'TACTIL_TIENDA_GRANDE=1 y se sirve la portada de siempre').toBe(false);
    test.skip(true, 'La tienda en grande está apagada (TIENDA_GRANDE).');
  }
});

test('portada → buscar → evento → fecha → zona → asiento → resumen, sin pagar', async ({
  page,
  request,
}) => {
  // Con margen para esperar el cupo del API si está agotado.
  test.setTimeout(400_000);
  const destino = await eventoDeVariasFechas(request);
  // En CI los datos los pone el fixture: ahí, que falte es una falla y no un salto.
  if (EXIGIR)
    expect(destino, 'los datos no traen un evento con varias fechas y plano').toBeTruthy();
  test.skip(!destino, 'No hay un evento con varias fechas y plano en estos datos.');
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(String(e)));

  // La foto de la portada, si el API dice dónde está la cara.
  const m = await medirFotoPrincipal(page);
  // Un carril que se escapa de su recorte ensancha la página entera en el teléfono.
  expect(await page.evaluate(() => innerWidth), 'la portada es más ancha que el teléfono').toBe(
    page.viewportSize()!.width
  );
  if (m?.telFy) {
    const p = puntoEnPantalla(m, { x: 0.5, y: Number(m.telFy) });
    expect(p.y, 'el buscador tapa la cara de la portada').toBeGreaterThan(m.buscadorAbajo);
  } else {
    test.info().annotations.push({
      type: 'aviso',
      description: 'La foto de la portada no trae punto focal: no se midió la cara.',
    });
  }

  // En el teléfono la barra trae la lupa y el campo se abre al tocarla.
  const cabecera = page.locator('[data-site-header] [role="search"]');
  const lupa = cabecera.getByRole('button', { name: 'Buscar' });
  await esperarHidratado(lupa);
  await lupa.tap();
  const caja = cabecera.locator('input');
  await esperarHidratado(caja);
  await caja.tap();
  await caja.fill(destino!.titulo);
  await caja.press('Enter');
  await page.waitForURL(/\/buscar\?q=/);
  const resultado = page
    .locator('a[href^="/events/"]')
    .filter({ hasText: destino!.titulo })
    .first();
  await esperarHidratado(resultado);
  await resultado.tap();
  await page.waitForURL(/\/events\//);

  await expect(page.locator('#evento-title')).toBeVisible();
  await comprobarFotoSinTapar(page);

  const fecha = page.locator(`#fechas a[href="/events/${destino!.fecha}"]`);
  await esperarHidratado(fecha);
  await fecha.tap();
  await page.waitForURL(new RegExp(`/events/${destino!.fecha}$`));
  await expect(page.locator(`#fechas a[href="/events/${destino!.fecha}"]`)).toHaveAttribute(
    'aria-current',
    'page'
  );
  await comprobarFotoSinTapar(page);

  const zona = page
    .locator('#lista-zonas button:not([disabled])')
    .filter({ visible: true })
    .first();
  await esperarHidratado(zona);
  await zona.tap();
  await esperarPlano(page);
  await elegirUnAsiento(page);
  await expect(barraDeSeleccion(page).getByText(/^\s*1 boleto\s*·/)).toBeVisible();

  await page
    .getByRole('button', { name: 'Continuar al pago' })
    .filter({ visible: true })
    .first()
    .tap();
  await page.waitForURL(/\/checkout\?/, { timeout: 90_000 });
  await expect(page.getByRole('heading', { name: 'Pago', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Resumen' })).toBeVisible();
  expect(errores).toEqual([]);
});

test('ningún enlace muerto en la portada', async ({ page, request }) => {
  test.setTimeout(600_000);
  const enlaces = await page.evaluate(() =>
    [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!)
  );
  const origen = new URL(WEB_GRANDE_URL).origin;
  const rutas = new Set<string>();
  const sinDestino: string[] = [];
  for (const href of enlaces) {
    if (href.startsWith('#')) {
      const id = href.slice(1);
      if (id && (await page.locator(`[id="${id}"]`).count()) === 0) sinDestino.push(href);
      continue;
    }
    const u = new URL(href, `${WEB_GRANDE_URL}/`);
    if (u.origin === origen) rutas.add(u.pathname + u.search);
  }
  expect(sinDestino, 'anclas que no existen en la portada').toEqual([]);
  expect(rutas.size, 'la portada casi no tiene enlaces').toBeGreaterThan(10);

  const fallo = async (ruta: string): Promise<string | null> => {
    const r = await request.get(`${WEB_GRANDE_URL}${ruta}`, { timeout: 120_000 });
    // Next puede contestar 200 y pintar la página de «no encontrada»: su marca la delata.
    const muerta = !r.ok() || (await r.text()).includes('NEXT_HTTP_ERROR_FALLBACK;404');
    return muerta ? `${r.status()} ${ruta}` : null;
  };
  const lista = [...rutas];
  const sospechosas: string[] = [];
  for (let i = 0; i < lista.length; i += 4) {
    const lote = lista.slice(i, i + 4);
    const fallos = await Promise.all(lote.map(fallo));
    sospechosas.push(...lote.filter((_, j) => fallos[j]));
  }
  // El API limita las peticiones por IP (10 por segundo, 120 por minuto) y entonces la página sale como
  // «no encontrada». Lo que falló se pide otra vez, ya con el cupo libre y sin prisa, antes de darlo por muerto.
  const muertos: string[] = [];
  if (sospechosas.length > 0) await page.waitForTimeout(61_000);
  for (const ruta of sospechosas) {
    const sigue = await fallo(ruta);
    if (sigue) muertos.push(sigue);
    await page.waitForTimeout(600);
  }
  test.info().annotations.push({ type: 'enlaces', description: `${lista.length} revisados` });
  expect(muertos).toEqual([]);
});

test('fotos de las listas: artistas y resultados', async ({ page }) => {
  test.setTimeout(300_000);
  for (const [ancho, alto] of [
    [390, 844],
    [820, 1180],
    [1536, 864],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    for (const ruta of ['artistas', 'events', 'buscar?q=prueba']) {
      await page.goto(`${WEB_GRANDE_URL}/${ruta}`);
      await page.waitForTimeout(2500);
      await page.screenshot({
        path: join(
          process.env.TACTIL_SALIDA || 'capturas',
          'tienda-listas',
          `${ruta.split('?')[0]}-${ancho}.png`
        ),
      });
      const sobra = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect.soft(sobra, `${ruta} a ${ancho}: se sale de lado`).toBeLessThanOrEqual(1);
    }
  }
});

test('fotos de la tienda publicada: título a la vista y nada de lado', async ({
  page,
  request,
}) => {
  test.setTimeout(600_000);
  const eventos = (await (
    await pedir(request, `${API_URL}/discovery/events?limit=20`)
  ).json()) as (EnLista & { venue?: { slug?: string } | null })[];
  const evento = eventos[0]!;
  const rutas: [string, string][] = [
    ['inicio', ''],
    ['evento', `events/${evento.slug}`],
    // Sin foto y con el recinto en 3D debajo.
    ...(eventos[1] ? ([['evento-3d', `events/${eventos[1].slug}`]] as [string, string][]) : []),
    ['events', 'events'],
    ['venues', 'venues'],
    ['ciudades', 'ciudades'],
    ['ayuda', 'ayuda'],
    ['buscar', 'buscar'],
    ['login', 'login'],
    ['cart', 'cart'],
    ['artistas', 'artistas'],
    ['puntos-de-venta', 'puntos-de-venta'],
    ...(evento.venue?.slug
      ? ([['recinto', `venues/${evento.venue.slug}`]] as [string, string][])
      : []),
  ];
  const letras = new Map<number, string[]>();
  const foto = (nombre: string) =>
    page.screenshot({
      path: join(process.env.TACTIL_SALIDA || 'capturas', 'tienda-publicada', `${nombre}.png`),
    });
  for (const [ancho, alto] of [
    [390, 844],
    [844, 390],
    [820, 1180],
    [1536, 864],
    [2560, 1440],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    for (const [nombre, ruta] of rutas) {
      await page.goto(`${WEB_URL}/${ruta}`);
      await page.waitForTimeout(2000);
      await foto(`${nombre}-${ancho}`);
      if (nombre !== 'inicio' && nombre !== 'login') {
        const letra = await page.evaluate(() => {
          const h1 = document.querySelector('h1');
          return h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0;
        });
        letras.set(ancho, [...(letras.get(ancho) ?? []), `${nombre} ${letra}`]);
      }
      const { sobra, titulo, corrido } = await page.evaluate(() => ({
        sobra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        titulo: document.querySelector('h1')?.getBoundingClientRect().top ?? 0,
        // El título empieza donde empieza el logo: con anchos de columna distintos, en monitores quedaban corridos.
        corrido: Math.abs(
          (document.querySelector('h1')?.getBoundingClientRect().left ?? 0) -
            (document.querySelector('[data-site-header] a')?.getBoundingClientRect().left ?? 0)
        ),
      }));
      if (['events', 'venues', 'ciudades', 'ayuda', 'buscar'].includes(nombre)) {
        expect
          .soft(corrido, `${nombre} a ${ancho}: el título no está en línea con el logo`)
          .toBeLessThan(16);
      }
      expect.soft(sobra, `${nombre} a ${ancho}: se sale de lado`).toBeLessThanOrEqual(1);
      expect
        .soft(titulo, `${nombre} a ${ancho}: el título no se ve al abrir`)
        .toBeLessThan(alto * 0.8);
      // Ningún cartel de la portada se queda sin alto (a 844 el ancho se veía solo como texto).
      if (nombre === 'inicio') {
        const bajo = await page.evaluate(() =>
          Math.min(
            ...[
              ...document.querySelectorAll('main a > div:first-child:has(> svg, > img, > picture)'),
            ]
              .map((d) => d.getBoundingClientRect().height)
              .concat(1000)
          )
        );
        expect.soft(bajo, `inicio a ${ancho}: un cartel sin alto`).toBeGreaterThan(100);
      }
      // Teléfono acostado: ningún cartel mide más que la pantalla (con dos columnas medían 480 px en 390).
      if (ancho === 844 && nombre === 'events') {
        const cartel = await page.evaluate(
          () => document.querySelector('main ul > li a > *')?.getBoundingClientRect().height ?? 0
        );
        expect.soft(cartel, 'events a 844: el cartel no cabe en la pantalla').toBeLessThan(alto);
      }
      // Teléfono acostado: el botón de compra se ve al abrir el evento.
      if (ancho === 844 && nombre.startsWith('evento')) {
        const boton = await page
          .getByRole('button', { name: /Elegir (lugares|boletos)/ })
          .first()
          .boundingBox();
        expect
          .soft((boton?.y ?? 0) + (boton?.height ?? 0), `${nombre} a 844: la compra queda abajo`)
          .toBeLessThanOrEqual(alto);
      }
      // El recinto en 3D de la ficha no se sale de su tarjeta (a 820 el botón quedaba en la orilla).
      if (nombre.startsWith('evento')) {
        const seSale = await page.evaluate(() => {
          const vista = document.querySelector('[data-tipo="render"]');
          if (!vista?.parentElement) return 0;
          return (
            vista.getBoundingClientRect().right - vista.parentElement.getBoundingClientRect().right
          );
        });
        expect.soft(seSale, `evento a ${ancho}: la foto del recinto se sale`).toBeLessThan(2);
      }
      // Una cartelera con una sola función (como la publicada): la tarjeta no ocupa varias pantallas.
      if (['events', 'venues', 'ciudades'].includes(nombre)) {
        const alta = await page.evaluate(() => {
          const lista = [...document.querySelectorAll('main ul')].find((u) =>
            u.querySelector(':scope > li img, :scope > li svg')
          );
          if (!lista) return 0;
          [...lista.children].slice(1).forEach((li) => li.remove());
          return lista.getBoundingClientRect().height;
        });
        await page.waitForTimeout(800);
        await foto(`${nombre}-uno-${ancho}`);
        expect.soft(alta, `${nombre} a ${ancho}: una sola tarjeta es enorme`).toBeLessThan(700);
      }
    }
  }
  // El título mide lo mismo en todas las páginas de un mismo ancho (la portada lleva el nombre del evento).
  for (const [ancho, lista] of letras) {
    const medidas = new Set(lista.map((l) => l.split(' ')[1]));
    expect.soft(medidas.size, `títulos distintos a ${ancho}: ${lista.join(', ')}`).toBe(1);
  }
  // La página entera. Toda la tienda va en fondo oscuro, aunque el aparato tenga guardado el tema claro de antes.
  for (const tema of ['oscuro']) {
    await page.evaluate((t) => localStorage.setItem('bt-tema', t), 'claro');
    for (const [ancho, alto] of [
      [390, 844],
      [844, 390],
      [820, 1180],
      [1536, 864],
    ] as const) {
      await page.setViewportSize({ width: ancho, height: alto });
      for (const [nombre, ruta] of [
        ...rutas.filter(([n]) =>
          ['inicio', 'evento-3d', 'buscar', 'login', 'events', 'artistas'].includes(n)
        ),
        // Un recinto con un solo evento: la gira.
        ['recinto-gira', 'venues/teatro-de-prueba-tactil'],
      ]) {
        await page.goto(`${WEB_URL}/${ruta}`);
        await page.waitForTimeout(1500);
        // El fondo del contenido y el del pie: el primer color opaco de cada uno hacia arriba.
        const luz = await page.evaluate(() => {
          const fondos = ['#contenido', 'footer'].map((sel) => {
            for (let el = document.querySelector(sel); el; el = el.parentElement) {
              const c =
                getComputedStyle(el)
                  .backgroundColor.match(/[\d.]+/g)
                  ?.map(Number) ?? [];
              if (c.length >= 3 && (c[3] ?? 1) > 0.9) return Math.max(c[0]!, c[1]!, c[2]!);
            }
            return 0;
          });
          return Math.max(...fondos);
        });
        expect.soft(luz, `${nombre} a ${ancho} sale con fondo claro`).toBeLessThan(40);
        await cargarLoDiferido(page);
        await page.screenshot({
          fullPage: true,
          path: join(
            process.env.TACTIL_SALIDA || 'capturas',
            'tienda-publicada',
            `entera-${tema}-${nombre}-${ancho}.png`
          ),
        });
      }
    }
  }
});
