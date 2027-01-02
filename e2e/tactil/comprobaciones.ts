/** Comprobaciones de teléfono comunes: hidratación, desplazamiento, botones tapados y lienzos 3D. */
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

/** Antes de que React tome la página, un toque no hace nada y la prueba fallaría sin motivo. */
export async function esperarHidratado(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible({ timeout: 90_000 });
  await expect
    .poll(
      () => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))),
      {
        message: 'la página no terminó de hidratar',
        timeout: 90_000,
      }
    )
    .toBe(true);
}

/** Anota cada lienzo que pide WebGL (antes de que cargue la página). */
export async function registrarWebgl(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    const lista: HTMLCanvasElement[] = [];
    (window as unknown as { __tactilGl: HTMLCanvasElement[] }).__tactilGl = lista;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const ctx = (original as (...a: unknown[]) => unknown).apply(this, args);
      if (ctx && /webgl/.test(String(args[0])) && !lista.includes(this)) lista.push(this);
      return ctx;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

/** Lienzos WebGL que están a la vista en la página (el de prueba del equipo nunca se monta). */
export function lienzos3d(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as unknown as { __tactilGl: HTMLCanvasElement[] }).__tactilGl.filter((c) => {
        const r = c.getBoundingClientRect();
        return c.isConnected && r.width > 100 && r.height > 100;
      }).length
  );
}

/**
 * Lo que impediría deslizar con el dedo. `scrollTo` funciona aunque el desplazamiento esté bloqueado, así que además
 * se revisa `overflow` de html/body y que no haya una zona casi de pantalla completa que se quede con el gesto.
 */
export function bloqueosDeDesplazamiento(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const fallas = new Set<string>();
    for (const el of [document.documentElement, document.body]) {
      const cs = getComputedStyle(el);
      if (cs.overflowY === 'hidden' || cs.overflowY === 'clip') {
        fallas.add(`${el.tagName} con overflow-y: ${cs.overflowY}`);
      }
      if (cs.position === 'fixed') fallas.add(`${el.tagName} con position: fixed`);
    }
    const alto = window.innerHeight;
    const total = document.documentElement.scrollHeight;
    for (let y = 0; y < total; y += Math.round(alto / 2)) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 30));
      for (const fy of [0.3, 0.5, 0.7]) {
        let e = document.elementFromPoint(window.innerWidth / 2, alto * fy);
        for (; e; e = e.parentElement) {
          const ta = getComputedStyle(e).touchAction;
          if (!ta || ta === 'auto' || ta === 'manipulation' || /pan-(y|up|down)/.test(ta)) continue;
          const r = e.getBoundingClientRect();
          const visible = Math.min(r.bottom, alto) - Math.max(r.top, 0);
          if (visible >= alto * 0.7) {
            fallas.add(
              `${e.tagName}.${String(e.getAttribute('class')).slice(0, 40)} touch-action: ${ta}`
            );
          }
        }
      }
    }
    window.scrollTo(0, 0);
    return [...fallas];
  });
}

/** Recorre la página entera y espera sus imágenes: lo que carga al acercarse no debe salir en blanco en la foto. */
export async function cargarLoDiferido(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const pausa = (ms: number) => new Promise((listo) => setTimeout(listo, ms));
    for (let y = 0; y < document.body.scrollHeight; y += 400) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await pausa(60);
    }
    const faltan = [...document.images].filter((i) => i.offsetParent && !i.complete);
    await Promise.race([
      Promise.all(
        faltan.map(
          (i) =>
            new Promise((listo) => {
              i.addEventListener('load', listo, { once: true });
              i.addEventListener('error', listo, { once: true });
            })
        )
      ),
      pausa(5000),
    ]);
    // Cargada no es pintada: una foto grande salía como caja negra si se tomaba antes de decodificarla.
    await Promise.race([
      Promise.all(
        [...document.images]
          .filter((i) => i.offsetParent && i.complete)
          .map((i) => i.decode().catch(() => undefined))
      ),
      pausa(5000),
    ]);
    window.scrollTo({ top: 0, behavior: 'instant' });
    // La barra de compra fija tarda en irse: a medio desvanecer salía encima de los precios.
    await pausa(1000);
  });
}

/** Baja hasta el final (insiste mientras la página siga creciendo por cargas perezosas). */
export async function comprobarQueLlegaAlFinal(page: Page): Promise<number> {
  let max = 0;
  await expect
    .poll(
      async () => {
        const r = await page.evaluate(async () => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          await new Promise((f) => setTimeout(f, 400));
          return {
            y: window.scrollY,
            max: document.documentElement.scrollHeight - window.innerHeight,
          };
        });
        max = r.max;
        return Math.abs(r.y - r.max);
      },
      { message: 'no se llega al final de la página (scrollY ≠ scrollHeight − innerHeight)' }
    )
    .toBeLessThanOrEqual(2);
  return max;
}

/**
 * Cada botón o enlace cuyo nombre cumpla el patrón se centra en la pantalla y se pregunta qué hay en su centro:
 * tiene que ser él mismo o un hijo. Devuelve los tapados (y cuántos revisó, para que no pase por no hallar ninguno).
 */
export function botonesTapados(
  page: Page,
  patron: RegExp
): Promise<{ revisados: string[]; tapados: string[] }> {
  return page.evaluate(
    async ({ fuente, banderas }) => {
      const nombre = new RegExp(fuente, banderas);
      const revisados: string[] = [];
      const tapados: string[] = [];
      const seVe = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || el.closest('[inert]')) return false;
        for (let e: HTMLElement | null = el; e; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')
            return false;
        }
        return true;
      };
      const todos = [...document.querySelectorAll<HTMLElement>('button, a[href], [role="button"]')];
      for (const el of todos) {
        const texto = (el.getAttribute('aria-label') || el.innerText || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!nombre.test(texto) || !seVe(el)) continue;
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        // Las barras fijas aparecen y se van con una transición de 0.3 s.
        await new Promise((f) => setTimeout(f, 450));
        if (!seVe(el)) continue;
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const encima = document.elementFromPoint(x, y);
        revisados.push(texto);
        if (!encima || !el.contains(encima)) {
          const quien = encima
            ? `${encima.tagName}.${String(encima.getAttribute('class')).slice(0, 40)} «${(encima.textContent ?? '').trim().slice(0, 30)}»`
            : 'nada (fuera de la pantalla)';
          tapados.push(`«${texto}» en (${Math.round(x)}, ${Math.round(y)}) lo tapa ${quien}`);
        }
      }
      window.scrollTo(0, 0);
      return { revisados, tapados };
    },
    { fuente: patron.source, banderas: patron.flags }
  );
}
