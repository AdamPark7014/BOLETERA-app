#!/usr/bin/env node
/*
 * Prueba el bundle en un navegador de escritorio con el Chrome instalado (Playwright) y saca capturas (390×844 o `--vista`).
 *
 *   node pruebas/captura.mjs <carpeta de capturas> [--fixture ruta.json] [--navegador chrome|webkit] [--vista 411x757] [--solo-orbit] [--gpu]
 *
 * El fixture es `{ evento, interactive }` (respuestas de `discovery/events/:slug` y `3d/events/:id/interactive`)
 * o `{ seatMap, interactive, zonasPrecio }` ya armado. Comprueba además que NO se pida nada fuera del bundle.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from '@playwright/test';
import { servir } from './servidor.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const salida = resolve(args[0] ?? '.');
const opcion = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const fixture = JSON.parse(
  readFileSync(resolve(opcion('--fixture') ?? join(aqui, '../demo/demo-recinto.json')), 'utf8')
);
const motor = opcion('--navegador') ?? 'chrome';
const prefijo = opcion('--prefijo') ?? 'visor';
const calidad = opcion('--calidad') ?? 'media';
const conGpu = args.includes('--gpu');
// `--vista 411x757` imita el área del visor dentro de la app (por omisión, 390×844).
const [anchoVista, altoVista] = (opcion('--vista') ?? '390x844').split('x').map(Number);
const vista = { width: anchoVista, height: altoVista };
// `--solo-orbit` saca solo la vista general (para afinar el encuadre).
const soloOrbit = args.includes('--solo-orbit');
mkdirSync(salida, { recursive: true });

function datosDe(f) {
  if (f.seatMap && !f.evento) return f;
  const e = f.evento;
  return {
    seatMap: e.seatMap.snapshotData,
    interactive: f.interactive,
    moneda: e.currency ?? 'MXN',
    zonasPrecio: e.offers.map((o) => ({
      id: o.id,
      zona: o.zone,
      nombre: o.name,
      precio: Number(o.basePrice),
      disponibles: o.remainingQuantity,
    })),
  };
}

const bundle = resolve(aqui, '../../android/app/src/main/assets/visor3d');
const srv = await servir({ '/': bundle });
const lanzador = motor === 'webkit' ? webkit : chromium;
const navegador = await lanzador.launch(
  motor === 'webkit'
    ? {}
    : {
        channel: 'chrome',
        args: conGpu
          ? ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization']
          : [
              '--use-angle=swiftshader',
              '--enable-unsafe-swiftshader',
              '--ignore-gpu-blocklist',
              '--enable-webgl',
            ],
      }
);
const contexto = await navegador.newContext({
  viewport: vista,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const pagina = await contexto.newPage();
const fuera = [];
pagina.on('request', (r) => {
  const u = r.url();
  if (!u.startsWith(srv.url) && !u.startsWith('data:') && !u.startsWith('blob:')) fuera.push(u);
});
pagina.on('response', (r) => {
  if (r.status() >= 400 && !r.url().endsWith('/favicon.ico'))
    console.log('[respuesta]', r.status(), r.url());
});
pagina.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()))
    console.log(`[consola ${m.type()}]`, m.text().slice(0, 300));
});
pagina.on('pageerror', (e) => console.log('[pageerror]', e.message));

await pagina.goto(`${srv.url}/index.html`);
await pagina.waitForFunction(
  () => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente')
);
const datos = datosDe(fixture);

async function esperar(tipo, ms = 60000) {
  await pagina.waitForFunction((t) => window.__btEventos.some((e) => e.tipo === t), tipo, {
    timeout: ms,
  });
}
async function limpiar() {
  await pagina.evaluate(() => (window.__btEventos = []));
}
async function foto(nombre) {
  await pagina.waitForTimeout(conGpu ? 1500 : 4000);
  await pagina.screenshot({ path: join(salida, `${prefijo}-${nombre}.png`) });
  console.log('captura', `${prefijo}-${nombre}.png`);
}

let t0 = Date.now();
await pagina.evaluate(
  ([d, c, l]) => window.btVisor.cargar({ ...d, tema: 'noche', calidad: c, ligero: l }),
  [datos, calidad, process.argv.includes('--ligero')]
);
await esperar('listo');
const listo = (await pagina.evaluate(() => window.__btEventos)).find((e) => e.tipo === 'listo');
console.log('listo', JSON.stringify(listo), 'tiempo total', Date.now() - t0, 'ms');
await foto('noche-orbit');
if (soloOrbit) {
  await navegador.close();
  srv.cerrar();
  process.exit(0);
}

// Una butaca para la vista desde el asiento: la primera disponible.
const asiento = await pagina.evaluate((d) => {
  const m = typeof d.seatMap === 'string' ? JSON.parse(d.seatMap) : d.seatMap;
  const estados = d.interactive?.statusBySeat ?? {};
  const medias = m.sections.filter((s) => s.seats?.length);
  const sec = medias[Math.floor(medias.length / 2)] ?? medias[0];
  const s = sec.seats.find((x) => !estados[x.id] || estados[x.id] === 'available');
  return s.id;
}, datos);
await limpiar();
await pagina.evaluate((id) => window.btVisor.modo('seat', id), asiento);
await esperar('modo');
await foto('noche-seat');

await pagina.evaluate(() => window.btVisor.tema('marfil'));
await limpiar();
await pagina.evaluate((id) => window.btVisor.modo('orbit'), asiento);
await foto('marfil-orbit');
await pagina.evaluate((id) => window.btVisor.modo('seat', id), asiento);
await foto('marfil-seat');

// Capa de precio y una zona resaltada (como lo hará la hoja inferior de la compra).
await pagina.evaluate(() => window.btVisor.modo('orbit'));
await pagina.evaluate(() => window.btVisor.capa('price'));
await foto('noche-precio');
await pagina.evaluate(() => window.btVisor.capa('off'));
const zona = datos.zonasPrecio?.[Math.floor((datos.zonasPrecio?.length ?? 1) / 2)]?.id;
if (zona) {
  await pagina.evaluate((z) => window.btVisor.resaltarZona(z), zona);
  await foto('noche-zona');
  await pagina.evaluate(() => window.btVisor.resaltarZona(null));
}

// Un toque de verdad sobre el lienzo debe llegar a la app como «asientoTocado».
await pagina.evaluate(() => window.btVisor.recentrar());
await pagina.waitForTimeout(conGpu ? 1500 : 5000);
await limpiar();
let tocado = null;
for (let y = 380; y < 700 && !tocado; y += 14) {
  for (let x = 40; x < 360 && !tocado; x += 22) {
    await pagina.mouse.click(x, y);
    tocado = await pagina.evaluate(
      () => window.__btEventos.find((e) => e.tipo === 'asientoTocado') ?? null
    );
  }
}
console.log('toque →', JSON.stringify(tocado));
if (!tocado) process.exitCode = 1;
else await foto('noche-elegido');

console.log('peticiones fuera del bundle:', fuera.length ? fuera : 'ninguna');
console.log(
  'eventos:',
  JSON.stringify(await pagina.evaluate(() => window.__btEventos.map((e) => e.tipo)))
);
await navegador.close();
srv.cerrar();
if (fuera.length) process.exit(1);
