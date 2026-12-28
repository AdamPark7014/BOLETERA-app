/** Tienda: elegir lugares en el plano desde un iPhone. */
import { expect, test, type Page } from '@playwright/test';
import {
  botonesTapados,
  bloqueosDeDesplazamiento,
  comprobarQueLlegaAlFinal,
  esperarHidratado,
  lienzos3d,
  registrarWebgl,
} from './comprobaciones';
import {
  API_URL,
  detalleDeEvento,
  eventoConPlano,
  EXIGIR,
  SLUG_CON_RENDER,
  WEB_URL,
} from './entorno';
import {
  abrirFicha,
  barraDeSeleccion,
  elegirUnAsiento,
  escalaDelPlano,
  esperarPlano,
  mapaDe,
  pellizcar,
  tocarElegirEnElPlano,
} from './plano';

const vista = (page: Page) => page.getByRole('group', { name: 'Vista del recinto' });

/** «Plano» marcado, plano dibujado y ningún lienzo 3D, ni unos segundos después. */
async function comprobarPlano2d(page: Page): Promise<void> {
  await expect(vista(page)).toBeVisible({ timeout: 60_000 });
  await expect(vista(page).getByRole('button', { name: 'Plano' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await esperarPlano(page);
  // El 3D se importa aparte: si fuera a abrirse solo, ya estaría.
  await page.waitForTimeout(3000);
  await expect(vista(page).getByRole('button', { name: '3D' })).toHaveAttribute(
    'aria-pressed',
    'false'
  );
  expect(await lienzos3d(page), 'se abrió un lienzo 3D sin pedirlo').toBe(0);
}

test.beforeEach(async ({ context }) => {
  await registrarWebgl(context);
});

test.describe('plano de asientos', () => {
  test.beforeEach(async ({ page, request }) => {
    await abrirFicha(page, `${WEB_URL}/events/${await eventoConPlano(request)}`);
  });

  test('«Elegir en el plano» abre el plano 2D, no el 3D', async ({ page }) => {
    await tocarElegirEnElPlano(page);
    await comprobarPlano2d(page);
  });

  test('tocar una zona y luego un asiento deja el asiento elegido', async ({ page }) => {
    await tocarElegirEnElPlano(page);
    await esperarPlano(page);
    await expect(barraDeSeleccion(page)).toHaveCount(0);
    await elegirUnAsiento(page);
    await expect(
      barraDeSeleccion(page).getByText(/^\s*1 boleto\s*·/),
      'ningún toque dejó exactamente un asiento elegido'
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continuar al pago' })).toBeVisible();
  });

  test('«Mejor lugar» deja a la vista el total y «Continuar al pago»', async ({ page }) => {
    await tocarElegirEnElPlano(page);
    await esperarPlano(page);
    await page.getByRole('button', { name: /^Mejor lugar/ }).tap();
    await expect(page.getByRole('button', { name: 'Continuar al pago' })).toBeVisible();
    // La lista de zonas se abría sola y quedaba encima del total: no se podía pagar.
    expect((await botonesTapados(page, /^Continuar al pago$/)).tapados).toEqual([]);
  });

  test('pellizcar sobre el plano acerca el plano y no la página', async ({ page }) => {
    await tocarElegirEnElPlano(page);
    await esperarPlano(page);
    const antes = await escalaDelPlano(page);
    const p = await pellizcar(page);
    expect(p.disparados).toBeGreaterThan(20);
    expect(p.sinCancelar, 'Safari de iPhone acercaría la página con estos eventos').toEqual([]);
    expect(p.escalaPagina).toBe(1);
    expect(await escalaDelPlano(page), 'el pellizco no acercó el plano').toBeGreaterThan(
      antes * 1.2
    );
  });

  test('el botón 3D está a la vista y abre un lienzo WebGL', async ({ page }) => {
    await tocarElegirEnElPlano(page);
    await esperarPlano(page);
    const boton = vista(page).getByRole('button', { name: '3D' });
    await expect(boton).toBeVisible();
    expect((await botonesTapados(page, /^3D$/)).tapados).toEqual([]);
    await boton.tap();
    await expect
      .poll(() => lienzos3d(page), { message: 'no apareció el lienzo 3D', timeout: 120_000 })
      .toBeGreaterThan(0);
    // Si el visor se queda sin contexto, la tienda regresa sola al plano.
    await page.waitForTimeout(3000);
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
    expect(await lienzos3d(page)).toBeGreaterThan(0);
    // Volver al plano a propósito suelta la GPU: no debe salir el aviso de «sin memoria».
    await vista(page).getByRole('button', { name: 'Plano' }).tap();
    await page.waitForTimeout(2500);
    await expect(page.getByText(/no cupo en la memoria/)).toHaveCount(0);
  });

  test('la página del evento se desplaza hasta el final', async ({ page }) => {
    await page.waitForTimeout(1500);
    expect(await bloqueosDeDesplazamiento(page)).toEqual([]);
    const max = await comprobarQueLlegaAlFinal(page);
    expect(max, 'la ficha debería ser más alta que la pantalla').toBeGreaterThan(0);

    // Ida al plano y vuelta: un candado de desplazamiento que no se suelta aparece aquí. Sin animación: el toque
    // no debe perseguir un botón que todavía se está moviendo.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await tocarElegirEnElPlano(page);
    await esperarPlano(page);
    await page.getByRole('button', { name: 'Volver a la ficha del evento' }).tap();
    await esperarHidratado(page.getByRole('button', { name: 'Elegir en el plano' }));
    await page.waitForTimeout(1500);
    expect(await bloqueosDeDesplazamiento(page), 'al volver del plano').toEqual([]);
    expect(await comprobarQueLlegaAlFinal(page)).toBeGreaterThan(0);
  });

  test('ningún botón principal queda tapado por una barra fija', async ({ page }) => {
    const principales =
      /^(Elegir en el plano|Ver en 3D|Explorar en 3D|Elegir lugares|Elegir zona|Continuar al pago|Mejor lugar|Opciones|Detalles|Ver desde aquí|Plano$|3D$|Volver a la ficha)/;
    await page.waitForTimeout(1500);
    const ficha = await botonesTapados(page, principales);
    expect(ficha.revisados).toContain('Elegir en el plano');
    expect(ficha.tapados, 'en la ficha').toEqual([]);

    await tocarElegirEnElPlano(page);
    await esperarPlano(page);
    const plano = await botonesTapados(page, principales);
    expect(plano.revisados.length, 'no se halló ningún botón del plano').toBeGreaterThan(3);
    expect(plano.tapados, 'en el plano').toEqual([]);

    await elegirUnAsiento(page);
    await expect(page.getByRole('button', { name: 'Continuar al pago' })).toBeVisible();
    const elegido = await botonesTapados(page, principales);
    expect(elegido.revisados).toContain('Continuar al pago');
    expect(elegido.tapados, 'con un asiento elegido').toEqual([]);
  });
});

// Los recintos con vista 3D ya renderizada tienen otra ficha (imagen 3D en vez del mini plano).
test('recinto con vista 3D armada: «Elegir en el plano» abre el plano 2D', async ({
  page,
  request,
}) => {
  const evento = await detalleDeEvento(request, SLUG_CON_RENDER);
  if (!evento?.seatMap) {
    const aviso = `No existe ${SLUG_CON_RENDER} con plano: este caso no se probó.`;
    expect(EXIGIR, aviso).toBe(false);
    test.info().annotations.push({ type: 'aviso', description: aviso });
    test.skip(true, aviso);
  }
  await abrirFicha(page, `${WEB_URL}/events/${SLUG_CON_RENDER}`);
  await tocarElegirEnElPlano(page);
  await expect(vista(page)).toBeVisible({ timeout: 60_000 });
  await expect(
    vista(page).getByRole('button', { name: 'Plano' }),
    'el botón dice «plano» y abrió el 3D'
  ).toHaveAttribute('aria-pressed', 'true', { timeout: 5000 });
  await expect(mapaDe(page)).toBeVisible();
  await comprobarPlano2d(page);
});

// La etiqueta del 3D y el plano 2D escriben `allInPrice`; el resumen y el cobro, lo que cotiza el servidor.
test('el precio de cada zona es el que cotiza el resumen', async ({ request }) => {
  const evento = await detalleDeEvento(request, await eventoConPlano(request));
  for (const o of evento!.offers.filter((x) => x.isAvailable !== false)) {
    const cantidad = Math.max(1, o.minPerOrder ?? 1);
    const r = await request.post(`${API_URL}/pricing/calculate-cart`, {
      data: {
        eventId: evento!.id,
        items: [{ offerId: o.id, quantity: cantidad }],
        paymentMethod: 'CARD',
      },
    });
    expect(r.ok()).toBe(true);
    const { total } = (await r.json()) as { total: string };
    expect(Number(total) / cantidad, `zona ${o.id}`).toBeCloseTo(o.allInPrice, 2);
  }
});
