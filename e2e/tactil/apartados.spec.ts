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

async function abrirPanel(page: Page) {
  await page.addInitScript((pares) => {
    for (const p of pares) localStorage.setItem(p.name, p.value);
  }, sesionPanel());
  await page.goto(`${ADMIN_URL}/events/${eventId}?seccion=apartados`);
  await expect(page.getByRole('heading', { name: 'Plano del evento' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(lugar(page, butaca('vip', 'A', 1))).toBeVisible();
}

async function motivo(page: Page) {
  await hoja(page).getByRole('textbox').fill(MOTIVO);
}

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

test('tocar un asiento: apartarlo, ver quién y cuánto queda, y soltarlo', async ({
  page,
  request,
}) => {
  await abrirPanel(page);
  const id = butaca('vip', 'A', 5);

  await lugar(page, id).tap();
  await expect(hoja(page)).toContainText('VIP · Fila A, asiento 5');
  await hoja(page).getByRole('button', { name: 'Apartar este lugar' }).tap();
  await hoja(page).getByRole('button', { name: '1 h' }).tap();
  // Sin motivo no se puede confirmar.
  await expect(hoja(page).getByRole('button', { name: 'Apartar 1' })).toBeDisabled();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Apartar 1' }).tap();
  await expect(page.getByText('Se apartó 1 lugar.')).toBeVisible();
  await expect(lugar(page, id)).toHaveAttribute('data-estado', 'taquilla');

  await lugar(page, id).tap();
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

  await page.getByRole('button', { name: 'Elegir varios' }).tap();
  for (const id of apartados) await lugar(page, id).tap();
  await expect(hoja(page)).toContainText('3 lugares');
  await hoja(page).getByRole('button', { name: 'Apartar los 3 libres' }).tap();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Apartar 3' }).tap();
  await expect(page.getByText('Se apartaron 3 lugares.')).toBeVisible();
  for (const id of apartados) {
    await expect(lugar(page, id)).toHaveAttribute('data-estado', 'taquilla');
  }

  await page.getByRole('button', { name: 'Elegir varios' }).tap();
  for (const id of bloqueados) await lugar(page, id).tap();
  await hoja(page).getByRole('button', { name: 'Bloquear 2' }).tap();
  await hoja(page).getByRole('button', { name: 'Cortesía' }).tap();
  await motivo(page);
  await hoja(page).getByRole('button', { name: 'Bloquear 2' }).tap();
  await expect(page.getByText('Se bloquearon 2 lugares.')).toBeVisible();
  for (const id of bloqueados) {
    await expect(lugar(page, id)).toHaveAttribute('data-estado', 'bloqueo');
  }
  await expect(page.locator('[data-conteo="bloqueo"] b')).toHaveText('2');

  await lugar(page, bloqueados[0]!).tap();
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

  await lugar(page, id).tap();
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
  await lugar(page, id).tap();
  await expect(hoja(page)).toContainText('solo lectura');
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeDisabled();
  await lugar(page, butaca('vip', 'C', 2)).tap();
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
  await lugar(page, id).tap();
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole('alert').filter({ hasText: 'Sin conexión.' })).toHaveCount(0);
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeEnabled();
});

test('en la caja se suelta lo propio y nada de administración', async ({ page, request }) => {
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
  const { accessToken, user } = (await login.json()) as {
    accessToken: string;
    user: { id: string; organizationId: string };
  };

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
  await page.goto(`${TAQUILLA_URL}/plano?eventId=${eventId}`);
  await expect(lugar(page, mia)).toHaveAttribute('data-estado', 'taquilla', { timeout: 60_000 });

  await lugar(page, deAdmin).tap();
  await expect(hoja(page)).toContainText('No es tuyo');
  await expect(hoja(page).getByRole('button', { name: /^Soltar/ })).toBeDisabled();

  await lugar(page, butaca('vip', 'A', 2)).tap();
  await expect(hoja(page).getByRole('button', { name: /Apartar|Bloquear/ })).toHaveCount(0);

  await lugar(page, mia).tap();
  await hoja(page).getByRole('button', { name: 'Soltar este lugar' }).tap();
  // La caja no escribe motivo.
  await expect(hoja(page).getByRole('textbox')).toHaveCount(0);
  await hoja(page).getByRole('button', { name: 'Soltar 1' }).tap();
  await expect(page.getByText('Se soltó 1 lugar.')).toBeVisible();
  await expect(lugar(page, mia)).toHaveAttribute('data-estado', 'libre');
  await expect(lugar(page, deAdmin)).toHaveAttribute('data-estado', 'taquilla');
});
