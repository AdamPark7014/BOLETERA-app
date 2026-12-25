/**
 * Portada en un iPhone: el buscador del encabezado no puede tapar la cara de la foto principal.
 *
 * Solo se puede saber si la foto trae su punto focal (arte del evento). Con una foto suelta, sin ese dato, la prueba
 * queda como AVISO (saltada) en local; con TACTIL_EXIGIR=1 (CI, con los datos de `fixture.ts`) falla.
 */
import { expect, test } from '@playwright/test';
import { detalleDeEvento, EXIGIR, WEB_URL } from './entorno';
import { medirFotoPrincipal, puntoEnPantalla } from './foco';

test('el buscador no tapa el punto focal de la foto principal', async ({ page, request }) => {
  await page.goto(`${WEB_URL}/`, { waitUntil: 'load' });
  await expect(page.locator('section[aria-labelledby="escenario-nombre"]')).toBeVisible();
  await expect(page.locator('[data-site-header] [role="search"]')).toBeVisible();
  await page.waitForTimeout(1000);
  const m = await medirFotoPrincipal(page);
  expect(m, 'la portada no tiene foto principal cargada').not.toBeNull();

  // El foco de la variante que de verdad se está pintando; si el API no la conoce, el que la página declara.
  const variante = /\/(icon|card|poster|phone|tablet|web|banner)-(?:clean|titled)\b/.exec(
    decodeURIComponent(m!.src)
  )?.[1];
  const slug = m!.enlace ? new URL(m!.enlace, WEB_URL).pathname.split('/')[2] : undefined;
  const arte = slug ? (await detalleDeEvento(request, slug))?.artwork : null;
  const delArte = variante ? (arte?.variants?.[variante]?.clean?.focal ?? arte?.focal) : undefined;
  const foco = delArte ?? (m!.telFy ? { x: 0.5, y: Number(m!.telFy) } : null);
  if (!foco) {
    const aviso =
      'La foto de la portada no trae punto focal (sin arte del evento): no se pudo saber si el buscador la tapa.';
    expect(EXIGIR, aviso).toBe(false);
    test.info().annotations.push({ type: 'aviso', description: aviso });
    console.warn(`AVISO: ${aviso}`);
    test.skip(true, aviso);
    return;
  }

  const p = puntoEnPantalla(m!, foco);
  expect(
    p.y,
    `la cara (y=${Math.round(p.y)}) queda bajo el buscador (termina en y=${Math.round(m!.buscadorAbajo)})`
  ).toBeGreaterThan(m!.buscadorAbajo);
  expect(p.y, 'la cara queda fuera de la primera pantalla').toBeLessThan(
    page.viewportSize()!.height
  );
  const enEncabezado = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[data-site-header]')),
    p
  );
  expect(enEncabezado, 'el encabezado tapa la cara').toBe(false);
});
