/**
 * Qué hay en la escena y se dibuja de verdad (para saber a qué mesh se le debe cada llamada de dibujo):
 *
 *   node pruebas/escena-visible.mjs <carpeta-del-bundle> <fixture.json> [--sentado]
 *
 * Abre el visor en Chrome (SwiftShader, dibujo realista, nivel ligero apagado), engancha el aviso `__THREE_DEVTOOLS__` de three
 * para ver las escenas y agrupa las mallas visibles por tipo, índices, material y posición. Solo herramienta de medición.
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
  window.__escenas = [];
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => { window.__escenas.push(e.detail); });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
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
await p.waitForTimeout(7000);
const r = await p.evaluate(() => {
  const esc = window.__escenas.filter((o) => o.isScene);
  const out = [];
  window.__cuenta = esc.map((e) => { let n = 0; e.traverse(() => n++); return n; });
  for (const sc of esc.slice().sort((a, b) => { let x = 0, y = 0; a.traverse(() => x++); b.traverse(() => y++); return y - x; }).slice(0, 1)) {
    const visible = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
    sc.traverse((o) => {
      if ((o.isMesh || o.isSprite || o.isLine || o.isPoints) && visible(o)) {
        const g = o.geometry; const m = Array.isArray(o.material) ? o.material[0] : o.material;
        const w = new o.position.constructor(); o.getWorldPosition(w);
        out.push({ tipo: o.type + (o.isInstancedMesh ? '*' + o.count : ''), idx: g?.index?.count ?? (g?.attributes?.position?.count ?? 0), mat: (m?.constructor?.name ?? '') + '/' + m?.type + ':' + (m?.color?.getHexString?.() ?? ''), nom: o.name || '', pos: [w.x, w.y, w.z].map((v) => +v.toFixed(1)).join(','), padre: o.parent?.type });
      }
    });
  }
  return out;
});
console.log('visibles', r.length, 'escenas', await p.evaluate(() => JSON.stringify(window.__cuenta)));
const g = {};
for (const o of r) { const k = `${o.tipo} idx=${o.idx} ${o.mat}`; (g[k] ??= []).push(o.pos); }
console.table(Object.entries(g).map(([k, v]) => ({ k, n: v.length, ej: v[0] })).sort((a, b) => b.n - a.n));
await nav.close(); srv.cerrar();
