/**
 * Plano de apartados en un iPhone (440×956, WebKit, dedo): tocar un asiento, elegir varios, apartar, soltar,
 * bloquear, «está pagando», sin conexión, solo lectura y la caja (suelta solo lo suyo).
 */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_URL, API_URL, EXIGIR, sesionPanel, TAQUILLA_URL } from './entorno';

type Plano = {
  holds: Array<{ id: string; seatId: string; paying: boolean; canRelease: boolean }>;
  blocks: Array<{ seatId: string }>;
  seats: { free: string[] };
};

const SLUG = 'evento-de-prueba-tactil';
const MOTIVO = 'Prueba táctil de apartados';
let eventId = '';

const tokenPanel = () => sesionPanel().find((p) => p.name === 'boletera_token')!.value;
const con = (token: string) => ({ authorization: `Bearer ${token}` });
/** Butaca del plano de la fixture: zona, fila y número. */
const butaca = (zona: string, fila: string, n: number) =>
  `tactil-uno-${zona}-${fila}${String(n).padStart(2, '0')}`;

async function plano(request: APIRequestContext): Promise<Plano> {
  const r = await request.get(`${API_URL}/hold-map/events/${eventId}`, {
    headers: con(tokenPanel()),
  });
  expect(r.status()).toBe(200);
  return (await r.json()) as Plano;
}

/** Deja el evento como lo entrega la fixture: nada apartado ni bloqueado. */
async function limpiar(request: APIRequestContext) {
  const antes = await plano(request);
  const headers = con(tokenPanel());
  const quitar = async (ruta: string, seatIds: string[]) => {
    if (!seatIds.length) return;
    const r = await request.post(`${API_URL}/layouts/plano/seats/${ruta}`, {
      headers,
      data: { eventId, seatIds, reason: MOTIVO },
    });
    expect(r.ok(), `${ruta}: ${r.status()}`).toBeTruthy();
  };
  await quitar(
    'release',
    antes.holds.map((h) => h.seatId)
  );
  await quitar(
    'unblock',
    antes.blocks.map((b) => b.seatId)
  );
}

async function apartarPorApi(request: APIRequestContext, seatIds: string[]) {
  const r = await request.post(`${API_URL}/layouts/plano/seats/hold`, {
    headers: con(tokenPanel()),
    data: { eventId, seatIds, reason: MOTIVO, category: 'OTRO', durationMinutes: 15 },
  });
  expect(r.ok(), `apartar: ${r.status()}`).toBeTruthy();
}

const lugar = (page: Page, id: string) => page.locator(`[data-lugar="${id}"]`);
const hoja = (page: Page) => page.getByRole('complementary', { name: 'Detalle del plano' });

const abrirZona = (page: Page, zona: string) =>
  page
    .getByRole('group', { name: 'Zona' })
    .getByRole('button', { name: new RegExp(`^${zona}`, 'i') })
    .tap();

/** Toca una butaca de la zona abierta; si no está a la vista, antes recorre las columnas con las flechas. */
async function tocar(page: Page, id: string) {
  const plano = page.getByRole('group', { name: 'Plano de butacas' });
  for (let i = 0; i < 8; i++) {
    const marco = (await plano.boundingBox())!;
    const caja = (await lugar(page, id).boundingBox())!;
    const centro = caja.x + caja.width / 2;
    if (centro > marco.x + 30 && centro < marco.x + marco.width - 30) {
      await lugar(page, id).tap();
      return;
    }
    const lado = centro < marco.x + marco.width / 2 ? 'izquierda' : 'derecha';
    await page.getByRole('button', { name: `Ver los asientos de la ${lado}` }).tap();
  }
  throw new Error(`No se llegó a la butaca ${id}`);
}

async function abrirPanel(page: Page) {
  await page.addInitScript((pares) => {
    for (const p of pares) localStorage.setItem(p.name, p.value);
  }, sesionPanel());
  await page.goto(`${ADMIN_URL}/events/${eventId}?seccion=apartados`);
  await expect(page.getByRole('heading', { name: 'Plano del evento' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(lugar(page, butaca('vip', 'A', 1))).toBeVisible();
  await abrirZona(page, 'VIP');
}

async function motivo(page: Page) {
  await hoja(page).getByRole('textbox').fill(MOTIVO);
}

type Cajera = { accessToken: string; user: { id: string; organizationId: string } };

/** La cuenta de caja de la fixture; sin ella o sin la taquilla arriba, en local se salta. */
async function cuentaDeCaja(request: APIRequestContext): Promise<Cajera> {
  const sigue = await request.get(`${TAQUILLA_URL}/login`).catch(() => null);
  if (!sigue?.ok() && !EXIGIR) test.skip(true, 'La taquilla no está levantada.');
  const login = await request.post(`${API_URL}/auth/login`, {
    data: {
      email: `caja.${process.env.TACTIL_EMAIL ?? ''}`.toLowerCase(),
      password: process.env.TACTIL_PASSWORD ?? '',
    },
  });
  if (!login.ok() && !EXIGIR) test.skip(true, 'Sin la cuenta de caja de la fixture.');
  expect(login.ok(), 'entrar a la caja').toBeTruthy();
  return (await login.json()) as Cajera;
}

/** La sesión de la caja en el navegador (sin turno abierto en este equipo). */
async function entrarCaja(page: Page, accessToken: string, user: Cajera['user']) {
  await page.addInitScript(
    ({ token, usuario }) => {
      localStorage.setItem('taquilla_token', token);
      localStorage.setItem('taquilla_user', JSON.stringify(usuario));
      localStorage.setItem('taquilla_cashier', usuario.id);
      localStorage.setItem('taquilla_token_issued_at', String(Date.now()));
      localStorage.setItem('boletera_org', usuario.organizationId);
    },
    { token: accessToken, usuario: user }
  );
}

const PLANO = '[data-testid="plano-apartados"]';
const HOJA = 'aside[aria-label="Detalle del plano"]';

/**
 * Lo que un dedo necesita, medido en pantalla dentro de `raiz`: controles de 44 px, 8 px entre ellos y letra de 14 px
 * (en SVG, la letra que se ve: tamaño por la escala del grupo). Los renglones de una misma lista van pegados a propósito.
 */
const faltas = (page: Page, raiz: string) =>
  page
    .locator(raiz)
    .first()
    .evaluate((base) => {
      const fallas: string[] = [];
      const seVe = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        for (let p: Element | null = el; p; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')
            return false;
          if (cs.clipPath === 'inset(50%)') return false;
        }
        const butaca = el.closest('[data-lugar]');
        if (!butaca) return true;
        // Las butacas fuera de la ventana de columnas están recortadas (la franja de los lados mide 28 px).
        const marco = butaca.closest('svg')!.getBoundingClientRect();
        const centro = r.left + r.width / 2;
        return centro > marco.left + 28 && centro < marco.right - 28;
      };
      const nombre = (el: Element) =>
        `${el.tagName.toLowerCase()} «${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}»`;
      const marco = (el: Element) =>
        (el.matches('[data-lugar]') ? el.firstElementChild! : el).getBoundingClientRect();

      const controles = [
        ...base.querySelectorAll('button, a[href], input, select, textarea, [role="button"]'),
      ].filter(seVe);
      controles.forEach((a, i) => {
        const ra = marco(a);
        if (Math.min(ra.width, ra.height) < 43.5) {
          fallas.push(`mide ${Math.round(ra.width)}×${Math.round(ra.height)}: ${nombre(a)}`);
        }
        for (const b of controles.slice(i + 1)) {
          if (a.contains(b) || b.contains(a)) continue;
          const renglon = a.closest('li');
          if (renglon && b.closest('li')?.parentElement === renglon.parentElement) continue;
          const rb = marco(b);
          const hueco = Math.max(
            ra.left - rb.right,
            rb.left - ra.right,
            ra.top - rb.bottom,
            rb.top - ra.bottom
          );
          if (hueco < 7.5) fallas.push(`a ${hueco.toFixed(1)} px: ${nombre(a)} y ${nombre(b)}`);
        }
      });

      const textos = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
      for (let n = textos.nextNode(); n; n = textos.nextNode()) {
        const texto = n.textContent!.trim();
        const el = n.parentElement!;
        // El rotulado del logotipo (role="img") es un dibujo, no texto de lectura.
        if (!texto || !seVe(el) || el.closest('[role="img"]')) continue;
        const m = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
        const px = parseFloat(getComputedStyle(el).fontSize) * (m ? Math.hypot(m.a, m.b) : 1);
        if (px < 13.9) fallas.push(`letra de ${px.toFixed(1)} px: «${texto.slice(0, 30)}»`);
      }
      return fallas;
    });

test.beforeAll(async ({ request }) => {
  const r = await request.get(`${API_URL}/discovery/events/${SLUG}`);
  if (!r.ok() && !EXIGIR) test.skip(true, 'Sin el evento de la fixture táctil.');
  expect(r.ok()).toBeTruthy();
  eventId = ((await r.json()) as { id: string }).id;
});

test.beforeEach(async ({ request }) => {
  await limpiar(request);
});

test.afterAll(async ({ request }) => {
  if (eventId) await limpiar(request);
});

test('primero la zona: butacas de 44 px o más, la fila completa y el arrastre', async ({
  page,
}) => {
  await page.addInitScript((pares) => {
    for (const p of pares) localStorage.setItem(p.name, p.value);
  }, sesionPanel());
  await page.goto(`${ADMIN_URL}/events/${eventId}?seccion=apartados`);
  const id = butaca('vip', 'A', 6);
  await expect(lugar(page, id)).toBeVisible({ timeout: 60_000 });

  // Recinto entero: solo orienta. Tocar encima de una butaca abre su zona, no la elige.
  await expect(page.locator('[data-lugar][role="button"]')).toHaveCount(0);
  await lugar(page, id).tap();
  await expect(page.locator('[data-lugar][role="button"]')).toHaveCount(36);
  await expect(hoja(page)).toBeHidden();

  const medidas = await page.locator('[data-lugar]').evaluateAll((grupos) =>
    grupos.map((g) => {
      const r = g.firstElementChild!.getBoundingClientRect();
      return Math.min(r.width, r.height);
    })
  );
  expect(Math.min(...medidas)).toBeGreaterThanOrEqual(44);

  // Arrastre: tres butacas seguidas de un trazo. Eligiendo varios, el dedo no mueve la página desde el plano.
  const superficie = page.getByRole('group', { name: 'Plano de butacas' }).locator('..');
  await expect(superficie).toHaveCSS('touch-action', 'pan-y');
  await page.getByRole('button', { name: 'Elegir varios' }).tap();
  await expect(superficie).toHaveCSS('touch-action', 'pan-y');
  const desde = (await lugar(page, butaca('vip', 'A', 5)).boundingBox())!;
  const hasta = (await lugar(page, butaca('vip', 'A', 7)).boundingBox())!;
  await page.mouse.move(desde.x + 6, desde.y + 6);
  await page.mouse.down();
  await page.mouse.move(hasta.x + hasta.width - 6, hasta.y + hasta.height - 6, { steps: 8 });
  await page.mouse.up();
  await expect(hoja(page)).toContainText('3 lugares');

  // La fila completa, también la parte que no se ve.
  await page.getByRole('button', { name: 'Eligiendo varios' }).tap();
  await hoja(page).getByRole('button', { name: 'Cerrar' }).tap();
  await tocar(page, id);
  await hoja(page).getByRole('button', { name: 'Elegir los 12 de la fila' }).tap();
  await expect(hoja(page)).toContainText('12 lugares');

  // Otra zona empieza limpia: lo elegido que ya no se ve no se arrastra.
  await abrirZona(page, 'Platea');
  await expect(hoja(page)).toBeHidden();

  // Con teclado: una sola parada de tabulador y las flechas andan por la fila y entre filas.
  await expect(page.locator('[data-lugar][tabindex="0"]')).toHaveCount(1);
  await lugar(page, butaca('platea', 'B', 5)).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(':focus')).toHaveAttribute('data-lugar', butaca('platea', 'B', 6));
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(':focus')).toHaveAttribute('data-lugar', butaca('platea', 'C', 6));
});

test('tocar un asiento: apartarlo, ver quién y cuánto queda, y soltarlo', async ({
  page,
  request,
}) => {
  await abrirPanel(page);
  const id = butaca('vip', 'A', 5);

  await tocar(page, id);
  await expect(hoja(page)).toContainText('VIP · Fila A, asiento 5');
  await hoja(page).getByRole('button', { name: 'Apartar este lugar' }).tap();
  await hoja(page).getByRole('button', { name: '1 h' }).tap();
  // Sin motivo no se puede confirmar.
  await expect(hoja(page).getByRole('button', { name: 'Apartar 1' })).toBeDisabled();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Apartar 1' }).tap();
  await expect(page.getByText('Se apartó 1 lugar.')).toBeVisible();
  await expect(lugar(page, id)).toHaveAttribute('data-estado', 'taquilla');

  await tocar(page, id);
  await expect(hoja(page)).toContainText('Apartado por el personal');
  await expect(hoja(page)).toContainText('Administración');
  // Falta cerca de una hora.
  await expect(hoja(page)).toContainText(/5\d:\d\d|1 h 00 min/);

  await hoja(page).getByRole('button', { name: 'Soltar este lugar' }).tap();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Soltar 1' }).tap();
  await expect(page.getByText('Se soltó 1 lugar.')).toBeVisible();
  await expect(lugar(page, id)).toHaveAttribute('data-estado', 'libre');
  expect((await plano(request)).holds).toHaveLength(0);
});

test('elegir varios: apartar, bloquear con motivo y desbloquear', async ({ page, request }) => {
  await abrirPanel(page);
  const apartados = [1, 2, 3].map((n) => butaca('platea', 'A', n));
  const bloqueados = [8, 9].map((n) => butaca('platea', 'A', n));

  await abrirZona(page, 'Platea');
  await page.getByRole('button', { name: 'Elegir varios' }).tap();
  for (const id of apartados) await tocar(page, id);
  await expect(hoja(page)).toContainText('3 lugares');
  await hoja(page).getByRole('button', { name: 'Apartar los 3 libres' }).tap();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Apartar 3' }).tap();
  await expect(page.getByText('Se apartaron 3 lugares.')).toBeVisible();
  for (const id of apartados) {
    await expect(lugar(page, id)).toHaveAttribute('data-estado', 'taquilla');
  }

  await page.getByRole('button', { name: 'Elegir varios' }).tap();
  for (const id of bloqueados) await tocar(page, id);
  await hoja(page).getByRole('button', { name: 'Bloquear 2' }).tap();
  await hoja(page).getByRole('button', { name: 'Cortesía' }).tap();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Bloquear 2' }).tap();
  await expect(page.getByText('Se bloquearon 2 lugares.')).toBeVisible();
  for (const id of bloqueados) {
    await expect(lugar(page, id)).toHaveAttribute('data-estado', 'bloqueo');
  }
  await expect(page.locator('[data-conteo="bloqueo"] b')).toHaveText('2');

  await tocar(page, bloqueados[0]!);
  await expect(hoja(page)).toContainText('Bloqueado · Cortesía');
  await expect(hoja(page)).toContainText('No vence');
  await hoja(page).getByRole('button', { name: 'Desbloquear este lugar' }).tap();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Desbloquear 1' }).tap();
  await expect(lugar(page, bloqueados[0]!)).toHaveAttribute('data-estado', 'libre');
  expect((await plano(request)).blocks).toHaveLength(1);
});

/** Lo que contestaría el API cambiado a la fuerza: un pago en camino o un perfil de solo lectura. */
async function cambiarRespuesta(page: Page, cambio: 'pagando' | 'lectura') {
  await page.route('**/hold-map/events/**', async (route) => {
    const respuesta = await route.fetch();
    const datos = await respuesta.json();
    if (cambio === 'lectura') datos.access = 'read';
    datos.holds = datos.holds.map((h: Record<string, unknown>) => ({
      ...h,
      paying: cambio === 'pagando',
      canRelease: false,
    }));
    await route.fulfill({ response: respuesta, json: datos });
  });
}

test('un apartado que se está pagando no se puede soltar', async ({ page, request }) => {
  const id = butaca('vip', 'B', 4);
  await apartarPorApi(request, [id]);
  await cambiarRespuesta(page, 'pagando');
  await abrirPanel(page);

  await tocar(page, id);
  await expect(hoja(page)).toContainText('Está pagando');
  await expect(hoja(page).getByTestId('esta-pagando')).toBeDisabled();
  await expect(hoja(page).getByTestId('esta-pagando')).toContainText(/vence \d\d:\d\d/);
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toHaveCount(0);
});

test('solo lectura: se ve el plano, no se aparta ni se suelta', async ({ page, request }) => {
  const id = butaca('vip', 'B', 6);
  await apartarPorApi(request, [id]);
  await cambiarRespuesta(page, 'lectura');
  await abrirPanel(page);

  await expect(page.getByRole('status').filter({ hasText: 'Solo lectura' })).toBeVisible();
  await tocar(page, id);
  await expect(hoja(page)).toContainText('solo lectura');
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeDisabled();
  await tocar(page, butaca('vip', 'C', 2));
  await expect(hoja(page).getByRole('button', { name: 'Apartar este lugar' })).toBeDisabled();
});

test('sin conexión: queda el último plano y no se puede cambiar nada', async ({
  page,
  context,
  request,
}) => {
  const id = butaca('vip', 'C', 7);
  await apartarPorApi(request, [id]);
  await abrirPanel(page);

  await context.setOffline(true);
  await expect(page.getByRole('alert').filter({ hasText: 'Sin conexión.' })).toBeVisible();
  await expect(lugar(page, id)).toHaveAttribute('data-estado', 'taquilla');
  await tocar(page, id);
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole('alert').filter({ hasText: 'Sin conexión.' })).toHaveCount(0);
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeEnabled();
});

test('en la caja se suelta lo propio y nada de administración', async ({ page, request }) => {
  const { accessToken, user } = await cuentaDeCaja(request);

  const headers = con(accessToken);
  const terminal = await request.post(`${API_URL}/taquilla/terminal/init`, {
    headers,
    data: { locationName: 'Prueba táctil', terminalName: 'TAC-1' },
  });
  expect(terminal.ok()).toBeTruthy();
  const terminalId = ((await terminal.json()) as { id: string }).id;
  const turno = await request.post(`${API_URL}/taquilla/session/start`, {
    headers,
    data: { terminalId, openingCash: 0 },
  });
  expect(turno.ok()).toBeTruthy();
  const sessionId = ((await turno.json()) as { id: string }).id;

  const mia = butaca('platea', 'B', 3);
  const deAdmin = butaca('platea', 'B', 10);
  const apartado = await request.post(`${API_URL}/taquilla/holds`, {
    headers,
    data: { terminalId, sessionId, eventId, seatIds: [mia] },
  });
  expect(apartado.ok()).toBeTruthy();
  await apartarPorApi(request, [deAdmin]);

  await entrarCaja(page, accessToken, user);
  await page.goto(`${TAQUILLA_URL}/plano?eventId=${eventId}`);
  await expect(lugar(page, mia)).toHaveAttribute('data-estado', 'taquilla', { timeout: 60_000 });

  await abrirZona(page, 'Platea');
  await tocar(page, deAdmin);
  await expect(hoja(page)).toContainText('No es tuyo');
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeDisabled();

  await abrirZona(page, 'VIP');
  await tocar(page, butaca('vip', 'A', 2));
  await expect(hoja(page).getByRole('button', { name: /Apartar|Bloquear/ })).toHaveCount(0);

  await abrirZona(page, 'Platea');
  await tocar(page, mia);
  await hoja(page).getByRole('button', { name: 'Soltar este lugar' }).tap();
  // La caja también deja su motivo: sin él no se confirma.
  await expect(hoja(page).getByRole('button', { name: 'Soltar 1' })).toBeDisabled();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Soltar 1' }).tap();
  await expect(page.getByText('Se soltó 1 lugar.')).toBeVisible();
  await expect(lugar(page, mia)).toHaveAttribute('data-estado', 'libre');
  await expect(lugar(page, deAdmin)).toHaveAttribute('data-estado', 'taquilla');
});

test('panel: controles de 44 px, 8 px entre ellos y letra de 14 px', async ({ page, request }) => {
  await apartarPorApi(request, [butaca('platea', 'B', 3)]);
  await page.addInitScript((pares) => {
    for (const p of pares) localStorage.setItem(p.name, p.value);
  }, sesionPanel());

  for (const vista of [
    { width: 440, height: 956 },
    { width: 1536, height: 864 },
  ]) {
    await page.setViewportSize(vista);
    await page.goto(`${ADMIN_URL}/events/${eventId}?seccion=apartados`);
    await expect(lugar(page, butaca('vip', 'A', 1))).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-conteo="taquilla"] b')).toHaveText('1');
    expect(await faltas(page, 'nav[aria-label="Ruta"]'), `miga ${vista.width}`).toEqual([]);
    expect(await faltas(page, PLANO), `recinto ${vista.width}`).toEqual([]);

    await abrirZona(page, 'VIP');
    expect(await faltas(page, PLANO), `zona ${vista.width}`).toEqual([]);
    await tocar(page, butaca('vip', 'A', 5));
    await expect(hoja(page)).toContainText('asiento 5');
    expect(await faltas(page, HOJA), `hoja ${vista.width}`).toEqual([]);
    await hoja(page).getByRole('button', { name: 'Apartar este lugar' }).tap();
    await expect(hoja(page).getByRole('textbox')).toBeVisible();
    expect(await faltas(page, HOJA), `apartar ${vista.width}`).toEqual([]);
  }
});

test('caja: controles de 44 px, 8 px entre ellos y letra de 14 px, también «Sin turno»', async ({
  page,
  request,
}) => {
  const { accessToken, user } = await cuentaDeCaja(request);
  await apartarPorApi(request, [butaca('platea', 'B', 3)]);
  await entrarCaja(page, accessToken, user);

  for (const vista of [
    { width: 440, height: 956 },
    { width: 1180, height: 820 },
  ]) {
    await page.setViewportSize(vista);
    await page.goto(`${TAQUILLA_URL}/plano?eventId=${eventId}`);
    await expect(lugar(page, butaca('vip', 'A', 1))).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('header').getByRole('link', { name: /Sin turno/ })).toBeVisible();
    expect(await faltas(page, 'header'), `cabecera ${vista.width}`).toEqual([]);
    expect(await faltas(page, PLANO), `recinto ${vista.width}`).toEqual([]);

    await abrirZona(page, 'Platea');
    expect(await faltas(page, PLANO), `zona ${vista.width}`).toEqual([]);
    const butacas = await page
      .locator('[data-lugar][role="button"] > :first-child')
      .evaluateAll((c) => Math.min(...c.map((e) => e.getBoundingClientRect().width)));
    expect(butacas, 'butaca de caja').toBeGreaterThanOrEqual(48);
    // Ninguna butaca que cuente como visible queda debajo de otra cosa del dibujo (las de columnas fuera de la vista no
    // cuentan). Lo que pasa bajo la barra de abajo no es del plano: se libera al bajar.
    const tapadas = await page.locator('[data-lugar][role="button"]').evaluateAll((grupos) =>
      grupos
        .filter((g) => {
          if (getComputedStyle(g).opacity === '0') return false;
          const r = g.firstElementChild!.getBoundingClientRect();
          const encima = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return (
            !!encima && !g.contains(encima) && (g as SVGElement).ownerSVGElement!.contains(encima)
          );
        })
        .map((g) => g.getAttribute('data-lugar'))
    );
    expect(tapadas, `butacas tapadas ${vista.width}`).toEqual([]);
    await tocar(page, butaca('platea', 'B', 3));
    await expect(hoja(page)).toContainText('No es tuyo');
    expect(await faltas(page, HOJA), `hoja ${vista.width}`).toEqual([]);
  }
});
