/**
 * Fotos de la tienda publicada en lo que pide cuenta o una compra: pago, cuenta, pedidos, membresías, abonos y reventa.
 * Compra de prueba contra la base desechable de CI (cobro de demostración, correos inventados). Además de fotografiar,
 * falla si algo se sale de lado, si el fondo queda claro o si un texto no se lee sobre su fondo.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { elegirUnAsiento, abrirFicha, esperarPlano, tocarElegirEnElPlano } from './plano';
import {
  ADMIN_URL,
  API_URL,
  EXIGIR,
  SLUG_CON_RENDER,
  WEB_URL,
  detalleDeEvento,
  sesionPanel,
} from './entorno';

type Sesion = { accessToken: string; user: Record<string, unknown> };
type Apartado = { holds: { id: string }[]; expiresAt: string };

const EVENTO = 'gira-de-prueba-tactil-2';
const con = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Falla diciendo qué paso no salió y qué respondió el API. */
async function json<T>(r: APIResponse, paso: string): Promise<T> {
  expect(r.ok(), `${paso}: ${r.status()} ${(await r.text()).slice(0, 200)}`).toBe(true);
  return (await r.json()) as T;
}

async function crearCuenta(request: APIRequestContext, nombre: string): Promise<Sesion> {
  const r = await request.post(`${API_URL}/auth/register`, {
    data: {
      email: `${nombre.toLowerCase()}-${randomBytes(5).toString('hex')}@example.com`,
      password: `Aa1-${randomBytes(12).toString('hex')}`,
      firstName: nombre,
      lastName: 'de prueba',
      acceptTerms: true,
    },
  });
  return json<Sesion>(r, `crear la cuenta ${nombre}`);
}

/**
 * Lo que está mal a la vista: ancho de más, fondo claro y textos con menos contraste del mínimo (4.5, o 3 si son
 * grandes). Los textos sobre foto o degradado se saltan: su fondo no se puede leer del estilo.
 */
function revisar() {
  const numeros = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const luz = (c: number[]) => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const mezcla = (arriba: number[], abajo: number[]) => {
    const a = arriba[3] ?? 1;
    return [0, 1, 2].map((i) => arriba[i]! * a + abajo[i]! * (1 - a));
  };
  /** El color de fondo que se ve detrás de un elemento; `null` si hay foto o degradado de por medio. */
  const fondoDe = (inicio: Element): number[] | null => {
    const capas: number[][] = [];
    for (let el: Element | null = inicio; el; el = el.parentElement) {
      const e = getComputedStyle(el);
      if (e.backgroundImage !== 'none') return null;
      const c = numeros(e.backgroundColor);
      if (c.length >= 3 && (c[3] ?? 1) > 0) capas.push(c);
      if (c.length >= 3 && (c[3] ?? 1) === 1) break;
      if (e.position === 'fixed' || e.position === 'absolute') return null;
    }
    return capas.reverse().reduce((abajo, arriba) => mezcla(arriba, abajo), [0, 0, 0]);
  };
  const flojos = new Set<string>();
  const nodos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (nodos.nextNode()) {
    const texto = nodos.currentNode.textContent?.trim();
    const el = nodos.currentNode.parentElement;
    if (!texto || !el || el.closest('script, style, noscript, svg, [disabled], [aria-hidden=true]'))
      continue;
    const caja = el.getBoundingClientRect();
    const e = getComputedStyle(el);
    if (caja.width < 2 || caja.height < 2 || e.visibility === 'hidden') continue;
    const fondo = fondoDe(el);
    const color = numeros(e.color);
    if (!fondo || color.length < 3 || (color[3] ?? 1) === 0) continue;
    const [a, b] = [luz(mezcla(color, fondo)), luz(fondo)];
    const razon = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const letra = parseFloat(e.fontSize);
    const grande = letra >= 24 || (letra >= 18.6 && Number(e.fontWeight) >= 700);
    if (razon < (grande ? 3 : 4.5))
      flojos.add(`«${texto.slice(0, 30)}» ${razon.toFixed(1)} (${e.color})`);
  }
  const pagina = fondoDe(document.querySelector('h1, main') ?? document.body);
  return {
    sobra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    claro: pagina ? Math.max(...pagina) : 0,
    flojos: [...flojos].slice(0, 12),
  };
}

test('fotos de la tienda publicada con cuenta: pago, pedidos, membresías y reventa', async ({
  page,
  request,
}) => {
  test.setTimeout(900_000);
  const evento = await detalleDeEvento(request, EVENTO);
  if (!evento && !EXIGIR) test.skip(true, 'Sin los datos de prueba de CI.');
  expect(evento, `falta el evento ${EVENTO}`).toBeTruthy();
  const oferta = evento!.offers[0]!;

  // El panel pone a la venta una membresía y un abono.
  const panel = sesionPanel();
  const admin = con(panel.find((p) => p.name === 'boletera_token')!.value);
  const org = panel.find((p) => p.name === 'boletera_org')!.value;
  const clave = randomBytes(3).toString('hex');
  const plan = await json<{ id: string }>(
    await request.post(`${API_URL}/memberships/organization/${org}/plans`, {
      headers: { ...admin, origin: ADMIN_URL },
      data: {
        name: 'Membresía de prueba',
        slug: `prueba-${clave}`,
        price: 900,
        billingPeriod: 'ANNUAL',
        description: 'Preventa y lugares preferentes.',
      },
    }),
    'crear la membresía'
  );
  const dia = 86_400_000;
  const abono = await request.post(`${API_URL}/season/org/${org}`, {
    headers: { ...admin, origin: ADMIN_URL },
    data: {
      name: 'Abono de prueba',
      slug: `abono-${clave}`,
      description: 'Tu lugar en las dos funciones.',
      seasonLabel: 'Temporada de prueba',
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 90 * dia).toISOString(),
      price: 2000,
      maxQuantity: 20,
      eventIds: [evento!.id],
    },
  });
  expect.soft(abono.ok(), `crear el abono: ${abono.status()}`).toBe(true);

  const compradora = await crearCuenta(request, 'Compradora');
  const vendedora = await crearCuenta(request, 'Vendedora');

  async function apartar(s: Sesion, cuantos: number) {
    const { sessionId } = await json<{ sessionId: string }>(
      await request.post(`${API_URL}/inventory/session`),
      'sesión de invitado'
    );
    const apartado = await json<Apartado>(
      await request.post(`${API_URL}/inventory/holds/best-available`, {
        headers: con(s.accessToken),
        data: { eventId: evento!.id, offerId: oferta.id, quantity: cuantos, sessionId },
      }),
      'apartar'
    );
    return { sessionId, apartado };
  }
  async function pedirOrden(s: Sesion, cuantos: number, paymentMethod: string) {
    const { sessionId, apartado } = await apartar(s, cuantos);
    const o = await json<{ publicId?: string; order?: { publicId: string } }>(
      await request.post(`${API_URL}/orders`, {
        headers: {
          ...con(s.accessToken),
          'x-session-id': sessionId,
          'idempotency-key': randomBytes(12).toString('hex'),
        },
        data: {
          eventId: evento!.id,
          offerId: oferta.id,
          holdIds: apartado.holds.map((h) => h.id),
          buyerName: `${String(s.user.firstName ?? 'Persona')} de prueba`,
          buyerEmail: s.user.email,
          paymentMethod,
        },
      }),
      `crear la orden (${paymentMethod})`
    );
    return (o.publicId ?? o.order?.publicId)!;
  }
  async function pagar(s: Sesion, publicId: string) {
    await json(
      await request.post(`${API_URL}/orders/${publicId}/demo-confirm`, {
        headers: con(s.accessToken),
      }),
      'confirmar el pago de demostración'
    );
  }

  const pagada = await pedirOrden(compradora, 2, 'CARD');
  await pagar(compradora, pagada);
  const porPagar = await pedirOrden(compradora, 1, 'SPEI');
  const deVendedora = await pedirOrden(vendedora, 2, 'CARD');
  await pagar(vendedora, deVendedora);

  // Los boletos se emiten en segundo plano: se espera a que la orden los traiga.
  let boletos: { id: string }[] = [];
  await expect
    .poll(
      async () => {
        const r = await request.get(`${API_URL}/orders/${deVendedora}`, {
          headers: con(vendedora.accessToken),
        });
        const o = (await r.json()) as { items?: { tickets?: { id: string }[] }[] };
        boletos = (o.items ?? []).flatMap((i) => i.tickets ?? []);
        return boletos.length;
      },
      { timeout: 60_000, message: 'boletos de la vendedora' }
    )
    .toBe(2);
  const anuncios: string[] = [];
  for (const b of boletos) {
    const a = await json<{ id?: string; listing?: { id: string } }>(
      await request.post(`${API_URL}/resale/listings`, {
        headers: con(vendedora.accessToken),
        data: { ticketId: b.id, askingPrice: 420 },
      }),
      'publicar en reventa'
    );
    anuncios.push((a.id ?? a.listing?.id)!);
  }
  const reventa = await json<{ publicId: string }>(
    await request.post(`${API_URL}/resale/listings/${anuncios[0]}/buy`, {
      headers: con(compradora.accessToken),
    }),
    'comprar en reventa'
  );
  const membresia = await json<{ publicId: string }>(
    await request.post(`${API_URL}/memberships/checkout`, {
      headers: con(compradora.accessToken),
      data: { planId: plan.id, paymentMethod: 'CARD' },
    }),
    'comprar la membresía'
  );

  // El carrito con dos lugares apartados, tal como lo guarda la tienda.
  const { sessionId, apartado } = await apartar(compradora, 2);
  const holdIds = apartado.holds.map((h) => h.id);
  const carrito = {
    state: {
      items: [
        {
          eventId: evento!.id,
          eventTitle: 'Gira de prueba táctil',
          slug: EVENTO,
          startsAt: (evento as { startsAt?: string }).startsAt,
          timezone: 'America/Mexico_City',
          venueName: 'Teatro de prueba táctil',
          venueCity: 'Ciudad de México',
          expiresAt: apartado.expiresAt,
          seatCount: 2,
          currency: 'MXN',
          lines: [
            {
              offerId: oferta.id,
              offerName: 'Balcón',
              holdIds,
              seatLabels: ['A-1', 'A-2'],
              quantity: 2,
            },
          ],
        },
      ],
    },
    version: 0,
  };
  const guardado = (s: Sesion): Record<string, string> => ({
    boletera_token: s.accessToken,
    boletera_user: JSON.stringify(s.user),
    boletera_guest_session: sessionId,
    'boletera-cart': JSON.stringify(carrito),
    'bt-tema': 'claro',
  });
  const pago = new URLSearchParams({
    eventId: evento!.id,
    offerId: oferta.id,
    holdIds: holdIds.join(','),
    expiresAt: apartado.expiresAt,
  });

  const vencido = new URLSearchParams(pago);
  // Apartado que ya no existe en el servidor: el pago no debe seguir contando.
  vencido.set('holdIds', randomUUID());
  vencido.set('expiresAt', new Date(Date.now() - 60_000).toISOString());

  const rutas: [string, string, Sesion][] = [
    ['carrito', 'cart', compradora],
    ['pago', `checkout?${pago}`, compradora],
    ['pedido', `orders/${pagada}`, compradora],
    ['pedido-por-pagar', `orders/${porPagar}`, compradora],
    ['pedido-pago', `orders/${porPagar}/pago?method=SPEI`, compradora],
    ['cuenta', 'cuenta', compradora],
    ['cuenta-vendedora', 'cuenta', vendedora],
    ['membresias', 'membresias', compradora],
    ['membresia-pago', `membresias/pago/${membresia.publicId}`, compradora],
    ['abonos', 'abonos', compradora],
    ['reventa', 'resale', compradora],
    ['reventa-pago', `resale/pago/${reventa.publicId}`, compradora],
    ['reventa-vender', 'resale/vender', vendedora],
    ['calendario', 'calendario', compradora],
    ['eliminar-cuenta', 'eliminar-cuenta', compradora],
    ['olvide', 'login/forgot', vendedora],
    ['cuenta-pasados', 'cuenta?tab=pasados', compradora],
    ['cuenta-ventas', 'cuenta?tab=ventas', vendedora],
    ['cuenta-membresia', 'cuenta?tab=membresia', compradora],
    ['cuenta-datos', 'cuenta?tab=datos', compradora],
    ['cuenta-transferir', 'cuenta?tab=transferir', compradora],
    ['pago-vencido', `checkout?${vencido}`, compradora],
    ['pedido-ajeno', `orders/${deVendedora}`, compradora],
    ['pedido-sin-existir', 'orders/ORD-0000-0000-0000', compradora],
    ['evento-sin-existir', 'events/no-existe-este-evento', compradora],
    ['carrito-vacio', 'cart', compradora],
  ];
  await page.goto(`${WEB_URL}/ayuda`);
  for (const [ancho, alto] of [
    [390, 844],
    [844, 390],
    [820, 1180],
    [1536, 864],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    for (const [nombre, ruta, quien] of rutas) {
      await page.evaluate((v) => {
        for (const [k, valor] of Object.entries(v)) localStorage.setItem(k, valor);
      }, guardado(quien));
      if (nombre === 'carrito-vacio' || nombre === 'pago-vencido')
        await page.evaluate(() => localStorage.removeItem('boletera-cart'));
      await page.goto(`${WEB_URL}/${ruta}`);
      await page.waitForTimeout(3000);
      // Se recorre entera antes de la foto: lo que carga al acercarse no debe salir en blanco.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 400) {
          window.scrollTo({ top: y, behavior: 'instant' });
          await new Promise((listo) => setTimeout(listo, 60));
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
        await new Promise((listo) => setTimeout(listo, 400));
      });
      // Lo importante de cada paso se ve al abrir, sin bajar.
      const [aLaVista] = {
        carrito: [page.getByRole('button', { name: 'Continuar al pago' })],
        pago: [page.getByRole('button', { name: /^Pagar/ })],
        pedido: [page.getByAltText(/^Código QR/).first()],
        'pedido-por-pagar': [page.getByText('CLABE', { exact: true }).first()],
        'pedido-pago': [page.getByText('CLABE', { exact: true }).first()],
      }[nombre] ?? [null];
      if (aLaVista) {
        const caja = await aLaVista.boundingBox();
        const fin = caja && caja.y + caja.height;
        expect.soft(fin ?? 9999, `${nombre} a ${ancho}: se ve sin bajar`).toBeLessThanOrEqual(alto);
      }
      const r = await page.evaluate(revisar);
      // La foto del evento tiene que estar siempre: a veces se quedaba sin pedir y la tarjeta salía vacía.
      if (ruta === 'cuenta')
        await expect
          .soft(page.locator('section[aria-labelledby="next-title"] img'), `${nombre} a ${ancho}`)
          .toHaveCount(1);
      // «/calendario» lleva a la portada: en el iPhone la foto de un cartel llegó a tapar su nombre y su fecha.
      if (nombre === 'calendario') {
        const carteles = await page.evaluate(() => {
          const seccion = document.getElementById('cartelera-titulo')?.closest('section');
          return [...(seccion?.querySelectorAll('a') ?? [])].flatMap((a) => {
            const foto = a.firstElementChild?.getBoundingClientRect();
            const titulo = a.querySelector('b')?.getBoundingClientRect();
            return foto && titulo
              ? [{ tapa: foto.bottom > titulo.top + 1, alto: foto.height }]
              : [];
          });
        });
        expect.soft(carteles.length, `portada a ${ancho}: carteles`).toBeGreaterThan(0);
        expect
          .soft(
            carteles.filter((x) => x.tapa || x.alto < 80),
            `portada a ${ancho}: foto que tapa su texto o sin alto`
          )
          .toEqual([]);
      }
      expect.soft(r.sobra, `${nombre} a ${ancho}: se sale de lado`).toBeLessThanOrEqual(1);
      expect.soft(r.claro, `${nombre} a ${ancho}: fondo claro`).toBeLessThan(48);
      expect.soft(r.flojos, `${nombre} a ${ancho}: texto que no se lee`).toEqual([]);
      await page.screenshot({
        fullPage: true,
        path: join(
          process.env.TACTIL_SALIDA || 'capturas',
          'tienda-publicada',
          `cuenta-${nombre}-${ancho}.png`
        ),
      });
    }
  }

  // El plano con un asiento elegido, que es como se ve al comprar.
  for (const [ancho, alto] of [
    [390, 844],
    [820, 1180],
    [844, 390],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: alto });
    await abrirFicha(page, `${WEB_URL}/events/${SLUG_CON_RENDER}`);
    await tocarElegirEnElPlano(page);
    // En tableta abre en 3D: se cambia al plano para poder tocar una butaca.
    const plano = page
      .getByRole('group', { name: 'Vista del recinto' })
      .getByRole('button', { name: 'Plano' });
    await expect(plano).toBeVisible({ timeout: 60_000 });
    if ((await plano.getAttribute('aria-pressed')) !== 'true') await plano.tap();
    await esperarPlano(page);
    await elegirUnAsiento(page);
    await page.waitForTimeout(1500);
    // Con un lugar elegido se sigue viendo qué es cada color y cuáles están ocupados.
    const clave = page.getByRole('list', { name: 'Zona y precio de cada color' });
    await expect.soft(clave, `sin clave de colores a ${ancho}`).toBeVisible();
    await expect.soft(clave).toContainText('Ocupado');
    await expect
      .soft(page.getByRole('button', { name: 'Continuar al pago' }), `el botón de pagar a ${ancho}`)
      .toBeInViewport({ ratio: 0.99 });
    await page.screenshot({
      path: join(
        process.env.TACTIL_SALIDA || 'capturas',
        'tienda-publicada',
        `cuenta-asientos-${ancho}.png`
      ),
    });
  }
});
