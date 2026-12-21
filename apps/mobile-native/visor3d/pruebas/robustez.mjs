#!/usr/bin/env node
/*
 * El visor tiene que DIBUJAR aunque el teléfono se porte mal. Reproduce en Chrome (con el mismo empaquetado que va en las apps) lo que se
 * vio en el simulador de iPhone y lo que puede pasar en un teléfono real:
 *
 *   normal            nada roto (línea base)
 *   worker-lanza      `new Worker()` truena (el sistema lo prohíbe)
 *   worker-mudo       el worker arranca pero nunca contesta (lo del simulador: troika no termina de armar las letras)
 *   letra-rota        la letra de los rótulos no se puede leer (XMLHttpRequest roto)
 *   contexto-vuelve   el sistema le quita el contexto WebGL a la escena y lo devuelve al segundo: el visor sigue y dibuja
 *   contexto-rearma   se lo quita y no lo devuelve, pero se puede crear uno nuevo: el visor arma la escena de nuevo y dibuja
 *   contexto-perdido  se lo quita y ya no se puede crear ninguno: la app tiene que enterarse (`error contexto-perdido`) y caer al plano
 *
 *   node pruebas/robustez.mjs [carpeta del bundle] [--solo nombre,nombre] [--vista 390x844] [--captura carpeta]
 *
 * Por omisión prueba el bundle de iOS. Sale con 1 si algún caso no se comporta como se espera.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { servir } from './servidor.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opcion = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const bundle = resolve(args[0] && !args[0].startsWith('--') ? args[0] : join(aqui, '../../ios/Resources/Visor3D'));
const solo = opcion('--solo')?.split(',');
const [ancho, alto] = opcion('--vista', '390x844').split('x').map(Number);
const carpetaCapturas = opcion('--captura') ? resolve(opcion('--captura')) : null;
if (carpetaCapturas) mkdirSync(carpetaCapturas, { recursive: true });

const f = JSON.parse(readFileSync(join(aqui, '../demo/demo-recinto.json'), 'utf8'));
const datos =
  f.seatMap && !f.evento
    ? f
    : {
        seatMap: f.evento.seatMap.snapshotData,
        interactive: f.interactive,
        moneda: f.evento.currency ?? 'MXN',
        zonasPrecio: f.evento.offers.map((o) => ({
          id: o.id,
          zona: o.zone,
          nombre: o.name,
          precio: Number(o.basePrice),
          disponibles: o.remainingQuantity,
        })),
      };

/** Lo que se rompe antes de que cargue la página. */
function romper(caso) {
  // Cuenta las llamadas de dibujo de verdad (el diagnóstico de la página las envuelve después y no las expone).
  window.__dibujosPrueba = 0;
  for (const clase of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!clase) continue;
    for (const nombre of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const original = clase.prototype[nombre];
      if (typeof original !== 'function') continue;
      clase.prototype[nombre] = function (...a) {
        window.__dibujosPrueba += 1;
        return original.apply(this, a);
      };
    }
  }
  if (caso === 'contexto-perdido') {
    // Sin memoria: los lienzos que nazcan después de la pérdida no consiguen contexto.
    const original = HTMLCanvasElement.prototype.getContext;
    const vistos = new WeakSet();
    window.__sinContextosNuevos = false;
    HTMLCanvasElement.prototype.getContext = function (tipo, ...resto) {
      if (/webgl/.test(String(tipo)) && !vistos.has(this)) {
        if (window.__sinContextosNuevos) return null;
        vistos.add(this);
      }
      return original.call(this, tipo, ...resto);
    };
  }
  if (caso === 'worker-lanza') {
    window.Worker = function () {
      throw new Error('Worker bloqueado (prueba)');
    };
  } else if (caso === 'worker-mudo') {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor() {
        super(URL.createObjectURL(new Blob(['self.onmessage=()=>{};'], { type: 'text/javascript' })));
      }
    };
  } else if (caso === 'letra-rota') {
    window.Worker = undefined;
    window.XMLHttpRequest = function () {
      throw new Error('XMLHttpRequest roto (prueba)');
    };
  }
}

/** Los errores tras los que las apps dejan el 3D y caen al plano (`Visor3DPuente.erroresQueTiranElVisor` en iOS, `ERRORES_QUE_TIRAN_EL_3D` en Android). */
const FATALES = /^error:(contexto-perdido|tiempo|render|datos|json|proceso-perdido|contexto-no-creado|lienzo-cero|sin-dibujo|lienzo-vacio|sin-primer-cuadro)$/;

const CASOS = {
  normal: { espera: 'dibuja' },
  'worker-lanza': { espera: 'dibuja' },
  'worker-mudo': { espera: 'dibuja' },
  'letra-rota': { espera: 'dibuja' },
  'contexto-vuelve': { espera: 'sigue' },
  'contexto-rearma': { espera: 'rearma' },
  'contexto-perdido': { espera: 'avisa' },
};

const srv = await servir({ '/': bundle });
const navegador = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});

async function probar(caso) {
  const contexto = await navegador.newContext({
    viewport: { width: ancho, height: alto },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await contexto.addInitScript(romper, caso);
  const pagina = await contexto.newPage();
  const diag = [];
  pagina.on('console', (m) => {
    const t = m.text();
    if (t.startsWith('[btVisor]') && /diagnostico/.test(t)) diag.push(t.replace(/^\[btVisor\] /, ''));
  });
  await pagina.goto(`${srv.url}/index.html`);
  await pagina.waitForFunction(() => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente'));
  await pagina.evaluate((d) => window.btVisor.cargar({ ...d, tema: 'noche', calidad: 'media' }), datos);
  const tipos = () => pagina.evaluate(() => (window.__btEventos ?? []).map((e) => e.tipo + (e.codigo ? `:${e.codigo}` : '')));
  const dibujos = () => pagina.evaluate(() => window.__dibujosPrueba);

  const fallos = [];
  const espera = CASOS[caso].espera;
  // Hasta 14 s para el primer cuadro con imagen (con la letra rota se esperan 3,5 s de plazo y después se dibuja).
  await pagina.waitForFunction(() => window.__btEventos?.some((e) => e.tipo === 'primerCuadro'), null, { timeout: 14000 }).catch(() => {});
  const primer = (await tipos()).includes('primerCuadro');
  const lienzo = await pagina.evaluate(() => {
    const c = document.querySelector('canvas');
    return c ? `${c.width}x${c.height} px, ${c.clientWidth}x${c.clientHeight} css` : 'sin lienzo';
  });
  if (!primer) fallos.push('no hubo primerCuadro (escena sin dibujar)');
  if (lienzo.startsWith('300x150')) fallos.push(`el lienzo se quedó en 300x150 (${lienzo})`);

  let nota = '';
  if (espera === 'sigue' || espera === 'rearma' || espera === 'avisa') {
    const antes = await dibujos();
    await pagina.evaluate((sinNuevos) => {
      const c = document.querySelector('canvas');
      const gl = c.getContext('webgl2') ?? c.getContext('webgl');
      window.__perder = gl.getExtension('WEBGL_lose_context');
      window.__sinContextosNuevos = sinNuevos;
      window.__perder.loseContext();
    }, espera === 'avisa');
    if (espera === 'rearma') {
      await pagina.waitForTimeout(6500);
      const despues = await dibujos();
      const t = await tipos();
      nota = `dibujos ${antes} → ${despues}`;
      if (t.some((x) => FATALES.test(x))) fallos.push(`avisó un error que tira el 3D: ${t.filter((x) => FATALES.test(x)).join(', ')}`);
      if (despues <= antes + 20) fallos.push(`la escena no volvió a dibujar tras rearmarse (${nota})`);
      const perdido = await pagina.evaluate(() => {
        const c = document.querySelector('canvas');
        return !c || (c.getContext('webgl2') ?? c.getContext('webgl'))?.isContextLost();
      });
      if (perdido) fallos.push('el lienzo que quedó sigue perdido o no hay lienzo');
    } else if (espera === 'sigue') {
      await pagina.waitForTimeout(1000);
      await pagina.evaluate(() => window.__perder.restoreContext());
      await pagina.waitForTimeout(5000);
      const despues = await dibujos();
      const t = await tipos();
      nota = `dibujos ${antes} → ${despues}`;
      if (t.some((x) => FATALES.test(x))) fallos.push(`avisó un error que tira el 3D aunque el sistema devolvió el contexto: ${t.filter((x) => FATALES.test(x)).join(', ')}`);
      if (despues <= antes + 20) fallos.push(`no volvió a dibujar tras recuperar el contexto (${nota})`);
    } else {
      await pagina.waitForTimeout(4500);
      const t = await tipos();
      if (!t.some((x) => x === 'error:contexto-perdido' || x === 'error:contexto-no-creado'))
        fallos.push('no avisó contexto-perdido con el contexto perdido para siempre');
    }
  } else {
    const t = await tipos();
    const graves = t.filter((x) => FATALES.test(x));
    if (graves.length) fallos.push(`errores graves: ${graves.join(', ')}`);
    nota = `dibujos ${await dibujos()}`;
  }
  if (carpetaCapturas) await pagina.screenshot({ path: join(carpetaCapturas, `${caso}.png`) });
  await contexto.close();
  return { caso, fallos, lienzo, nota, diag: diag.filter((l) => /webglcontext|sigue en 300|veredicto|primer cuadro/.test(l)).slice(-4) };
}

let mal = 0;
for (const caso of Object.keys(CASOS)) {
  if (solo && !solo.includes(caso)) continue;
  const r = await probar(caso);
  console.log(`${r.fallos.length ? '✗' : '✓'} ${caso.padEnd(17)} lienzo ${r.lienzo}; ${r.nota}`);
  for (const x of r.fallos) console.log(`    - ${x}`);
  if (r.fallos.length) for (const l of r.diag) console.log(`      · ${l.slice(0, 200)}`);
  if (r.fallos.length) mal += 1;
}
await navegador.close();
srv.cerrar();
process.exit(mal ? 1 : 0);
