/**
 * Manejo del plano 2D con el dedo. El plano es un lienzo (no hay un elemento por butaca), así que se buscan las
 * butacas en sus píxeles y se tocan como lo haría una persona.
 */
import { expect, type Page } from '@playwright/test';
import { esperarHidratado } from './comprobaciones';

export const mapaDe = (page: Page) =>
  page.locator('[role="application"][aria-label^="Mapa gráfico"]');

export async function abrirFicha(page: Page, url: string): Promise<void> {
  const r = await page.goto(url, { waitUntil: 'load' });
  expect(r?.ok(), `la página del evento respondió ${r?.status()}`).toBe(true);
  await esperarHidratado(page.getByRole('button', { name: 'Elegir en el plano' }));
}

export async function tocarElegirEnElPlano(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Elegir en el plano' }).tap();
}

/** Plano montado, con disponibilidad cargada y algo pintado. */
export async function esperarPlano(page: Page): Promise<void> {
  await expect(mapaDe(page), 'no apareció el plano 2D').toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Cargando lugares|Cargando disponibilidad/)).toHaveCount(0, {
    timeout: 90_000,
  });
  await expect
    .poll(async () => (await puntoDeZona(page)) !== null, { message: 'el plano no pintó nada' })
    .toBe(true);
  // Encuadre inicial y primer pintado completo.
  await page.waitForTimeout(800);
}

type Punto = { x: number; y: number };

/** Un punto pintado (butaca o, si aún no se ven, zona) cercano al centro de todo lo pintado. */
export function puntoDeZona(page: Page): Promise<Punto | null> {
  return mapaDe(page).evaluate((mapa) => {
    const lienzos = [...mapa.querySelectorAll('canvas')];
    for (const [lienzo, alfaMin] of [
      [lienzos.at(-1), 200],
      [lienzos[0], 60],
    ] as const) {
      const r = lienzo?.getBoundingClientRect();
      const ctx = lienzo?.getContext('2d');
      if (!lienzo || !r || !ctx || !lienzo.width || !lienzo.height) continue;
      const k = lienzo.width / r.width;
      const datos = ctx.getImageData(0, 0, lienzo.width, lienzo.height).data;
      const puntos: { x: number; y: number }[] = [];
      for (let y = 1; y < r.height; y += 3) {
        for (let x = 1; x < r.width; x += 3) {
          const i = (Math.floor(y * k) * lienzo.width + Math.floor(x * k)) * 4;
          if ((datos[i + 3] ?? 0) > alfaMin) puntos.push({ x: r.left + x, y: r.top + y });
        }
      }
      if (!puntos.length) continue;
      const cx = puntos.reduce((s, p) => s + p.x, 0) / puntos.length;
      const cy = puntos.reduce((s, p) => s + p.y, 0) / puntos.length;
      // El punto tiene que caer en el plano mismo, no en un botón flotante.
      puntos.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
      return puntos.find((p) => mapa.contains(document.elementFromPoint(p.x, p.y))) ?? null;
    }
    return null;
  });
}

/** Butacas libres ya grandes (tocables), de la más cercana al centro a la más lejana. */
export function butacasTocables(page: Page): Promise<Punto[]> {
  return mapaDe(page).evaluate((mapa) => {
    const lienzo = [...mapa.querySelectorAll('canvas')].at(-1);
    const r = lienzo?.getBoundingClientRect();
    const ctx = lienzo?.getContext('2d');
    if (!lienzo || !r || !ctx) return [];
    const k = lienzo.width / r.width;
    const datos = ctx.getImageData(0, 0, lienzo.width, lienzo.height).data;
    const paso = 2;
    const ancho = Math.floor(r.width / paso);
    const alto = Math.floor(r.height / paso);
    const indice = (i: number, j: number) =>
      (Math.floor((j + 0.5) * paso * k) * lienzo.width + Math.floor((i + 0.5) * paso * k)) * 4;
    const visto = new Uint8Array(ancho * alto);
    const opaco = (i: number, j: number) => (datos[indice(i, j) + 3] ?? 0) > 200;
    const manchas: { x: number; y: number }[] = [];
    for (let j = 0; j < alto; j += 1) {
      for (let i = 0; i < ancho; i += 1) {
        if (visto[j * ancho + i] || !opaco(i, j)) continue;
        const pila: [number, number][] = [[i, j]];
        visto[j * ancho + i] = 1;
        let [minI, maxI, minJ, maxJ, sI, sJ, n, color] = [i, i, j, j, 0, 0, 0, 0];
        while (pila.length) {
          const [a, b] = pila.pop()!;
          const p = indice(a, b);
          const rgb = [datos[p] ?? 0, datos[p + 1] ?? 0, datos[p + 2] ?? 0];
          // Ocupada o bloqueada se pinta gris: solo cuentan las de color.
          if (Math.max(...rgb) - Math.min(...rgb) > 20) color += 1;
          [sI, sJ, n] = [sI + a, sJ + b, n + 1];
          [minI, maxI, minJ, maxJ] = [
            Math.min(minI, a),
            Math.max(maxI, a),
            Math.min(minJ, b),
            Math.max(maxJ, b),
          ];
          for (const [u, v] of [
            [a + 1, b],
            [a - 1, b],
            [a, b + 1],
            [a, b - 1],
          ] as const) {
            if (u < 0 || v < 0 || u >= ancho || v >= alto || visto[v * ancho + u] || !opaco(u, v)) {
              continue;
            }
            visto[v * ancho + u] = 1;
            pila.push([u, v]);
          }
        }
        const w = (maxI - minI + 1) * paso;
        const h = (maxJ - minJ + 1) * paso;
        if (w < 12 || h < 12 || w > 44 || h > 44 || color < n / 2) continue;
        const x = r.left + (sI / n + 0.5) * paso;
        const y = r.top + (sJ / n + 0.5) * paso;
        if (mapa.contains(document.elementFromPoint(x, y))) manchas.push({ x, y });
      }
    }
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return manchas.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  });
}

/** La barra de abajo que aparece cuando ya hay algo elegido (lugar, «N boletos» y «Continuar al pago»). */
export const barraDeSeleccion = (page: Page) => page.getByLabel('Tu selección', { exact: true });

/** Toque en una zona y después en una butaca, hasta que quede elegida. */
export async function elegirUnAsiento(page: Page): Promise<void> {
  const zona = await puntoDeZona(page);
  expect(zona, 'no se encontró una zona que tocar').not.toBeNull();
  await page.touchscreen.tap(zona!.x, zona!.y);
  // El plano se acerca (240 ms) y repinta; además, dos toques seguidos contarían como doble toque.
  await page.waitForTimeout(1500);
  if ((await barraDeSeleccion(page).count()) > 0) return;

  const candidatas = await butacasTocables(page);
  expect(candidatas.length, 'al tocar la zona no quedaron butacas tocables').toBeGreaterThan(0);
  for (const b of candidatas.slice(0, 10)) {
    await page.touchscreen.tap(b.x, b.y);
    await page.waitForTimeout(700);
    if ((await barraDeSeleccion(page).count()) > 0) return;
  }
}

/** Escala del dibujo del plano (el acercamiento del plano, no el de la página). */
export function escalaDelPlano(page: Page): Promise<number> {
  return mapaDe(page).evaluate((mapa) => {
    const t = mapa.querySelector('svg g[transform]')?.getAttribute('transform') ?? '';
    return Number(/scale\(([\d.eE+-]+)\)/.exec(t)?.[1] ?? Number.NaN);
  });
}

export type Pellizco = {
  /** Eventos de dos dedos (touch y `gesture*` de Safari) que el plano NO canceló: con esos, iOS acerca la página. */
  sinCancelar: string[];
  disparados: number;
  escalaPagina: number;
};

/**
 * Pellizco sintético con dos dedos en el centro del plano. WebKit de escritorio no acerca la página con eventos
 * sintéticos, así que lo que se comprueba es lo que en iPhone evita el acercamiento: que se llame `preventDefault`.
 * Los punteros van aparte y son los que acercan el plano.
 */
export function pellizcar(page: Page): Promise<Pellizco> {
  return mapaDe(page).evaluate(async (mapa: HTMLElement) => {
    const r = mapa.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const destino = document.elementFromPoint(cx, cy) ?? mapa;
    // Un puntero sintético no se puede capturar.
    mapa.setPointerCapture = () => {};
    mapa.releasePointerCapture = () => {};

    const sinCancelar: string[] = [];
    let disparados = 0;
    const disparar = (tipo: string, dedos?: { x: number; y: number }[]) => {
      const e = new Event(tipo, { bubbles: true, cancelable: true });
      if (dedos) {
        const lista = dedos.map((d, i) => ({
          identifier: i,
          target: destino,
          clientX: d.x,
          clientY: d.y,
          pageX: d.x,
          pageY: d.y + window.scrollY,
        }));
        for (const k of ['touches', 'targetTouches', 'changedTouches']) {
          Object.defineProperty(e, k, { value: lista });
        }
      }
      destino.dispatchEvent(e);
      disparados += 1;
      if (!e.defaultPrevented) sinCancelar.push(tipo);
    };
    const puntero = (tipo: string, id: number, x: number) =>
      destino.dispatchEvent(
        new PointerEvent(tipo, {
          pointerId: id,
          pointerType: 'touch',
          isPrimary: id === 91,
          clientX: x,
          clientY: cy,
          bubbles: true,
          cancelable: true,
        })
      );
    const dos = (d: number) => [
      { x: cx - d / 2, y: cy },
      { x: cx + d / 2, y: cy },
    ];

    disparar('touchstart', dos(40));
    disparar('gesturestart');
    puntero('pointerdown', 91, cx - 20);
    puntero('pointerdown', 92, cx + 20);
    for (let i = 1; i <= 10; i += 1) {
      const d = 40 + i * 16;
      disparar('touchmove', dos(d));
      disparar('gesturechange');
      puntero('pointermove', 91, cx - d / 2);
      puntero('pointermove', 92, cx + d / 2);
      await new Promise((f) => setTimeout(f, 16));
    }
    puntero('pointerup', 91, cx - 100);
    puntero('pointerup', 92, cx + 100);
    await new Promise((f) => setTimeout(f, 600));
    return { sinCancelar, disparados, escalaPagina: window.visualViewport?.scale ?? 1 };
  });
}
