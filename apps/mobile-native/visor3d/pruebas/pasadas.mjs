/**
 * Llamadas de dibujo por tamaño de vista: delata las pasadas extra de la escena (una sombra de contacto, un reflejo, un bloom de más).
 *
 *   node pruebas/pasadas.mjs <carpeta-del-bundle> <fixture.json> [--sentado]
 *
 * Cuenta, durante 8 s, cada llamada de dibujo según el tamaño del viewport y si va a una textura o a la pantalla. Con esto se vio que
 * la sombra de contacto de drei (ContactShadows) pintaba TODA la escena otra vez en 512x512 cada cuadro: el doble de llamadas y de
 * triángulos. También imprime la pila de la primera llamada en 512 px. Solo herramienta de medición.
 */
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { servir } from './servidor.mjs';
const bundle = resolve(process.argv[2]);
const f = JSON.parse(readFileSync(resolve(process.argv[3]), 'utf8'));
const demo = { seatMap: typeof f.seatMap === 'string' ? JSON.parse(f.seatMap) : f.seatMap, interactive: f.interactive, moneda: 'MXN', zonasPrecio: f.zonasPrecio };
const sentado = process.argv.includes('--sentado');
const srv = await servir({ '/': bundle });
const nav = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  window.__vp = {}; window.__on = false;
  for (const Ctx of [window.WebGL2RenderingContext]) {
    const p = Ctx.prototype;
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const o = p[n];
      p[n] = function (...a) {
        if (window.__on) { const v = this.getParameter(this.VIEWPORT); const fb = this.getParameter(this.FRAMEBUFFER_BINDING) ? 'rt' : 'pantalla'; const k = `${v[2]}x${v[3]} ${fb} ${n}`; window.__vp[k] = (window.__vp[k] ?? 0) + 1; if (v[2] === 512 && !window.__stk) window.__stk = new Error().stack; }
        return o.apply(this, a);
      };
    }
  }
});
const p = await ctx.newPage();
await p.goto(`${srv.url}/index.html`);
await p.waitForFunction(() => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente'));
await p.evaluate((x) => window.btVisor.cargar(x), { ...demo, tema: 'noche', calidad: 'media', realista: true, ligero: false });
await p.waitForFunction(() => window.__btEventos?.some((e) => e.tipo === 'primerCuadro'), null, { timeout: 240000 });
if (sentado) {
  const sec = demo.seatMap.sections.find((s) => s.slug === 'luneta-central');
  await p.evaluate((id) => window.btVisor.modo('seat', id), sec.seats[Math.min(40, sec.seats.length - 1)].id);
}
await p.waitForTimeout(5000);
await p.evaluate(() => { window.__vp = {}; window.__on = true; window.__t0 = performance.now(); });
await p.waitForTimeout(8000);
const r = await p.evaluate(() => window.__vp);
console.log(await p.evaluate(() => window.__stk));
console.table(Object.entries(r).map(([k, v]) => ({ k, total: v })).sort((a, b) => b.total - a.total));
await nav.close(); srv.cerrar();
