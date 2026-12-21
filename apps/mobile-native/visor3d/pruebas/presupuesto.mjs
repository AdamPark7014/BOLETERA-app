/**
 * Presupuesto de dibujo del visor 3D: cuánto trabajo le pide cada cuadro a la tarjeta gráfica.
 *
 *   node pruebas/presupuesto.mjs [carpeta-del-bundle]
 *
 * Abre el empaquetado (el de iOS por omisión) en Chrome, cuenta por dentro las llamadas de WebGL (se envuelven `drawElements`,
 * `drawArrays` y sus versiones con instancias) y da, por cuadro y por escenario (recinto en las tres calidades y «Desde tu asiento»):
 * llamadas de dibujo, triángulos, programas de shader compilados, texturas, buffers y memoria estimada de texturas.
 *
 * Los CUADROS POR SEGUNDO que salen aquí son de SwiftShader (render por software en la laptop): sirven para comparar una versión
 * contra otra, NO son los de un teléfono. Triángulos y llamadas de dibujo sí son los mismos que verá un teléfono.
 */
import { chromium } from '@playwright/test';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { servir } from './servidor.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const bundle = resolve(
  process.argv[2] && !process.argv[2].startsWith('--')
    ? process.argv[2]
    : join(raiz, 'apps/mobile-native/ios/Resources/Visor3D')
);
// `--fixture <json>` mide otro recinto (p. ej. .salida-fixtures/metropolitano.json) y `--realista` enciende el dibujo realista.
const opcionFixture = process.argv.includes('--fixture')
  ? process.argv[process.argv.indexOf('--fixture') + 1]
  : null;
const demo = opcionFixture
  ? (() => {
      const f = JSON.parse(readFileSync(resolve(opcionFixture), 'utf8'));
      return {
        seatMap: typeof f.seatMap === 'string' ? JSON.parse(f.seatMap) : f.seatMap,
        interactive: f.interactive,
        moneda: f.moneda ?? 'MXN',
        zonasPrecio: f.zonasPrecio,
      };
    })()
  : JSON.parse(readFileSync(join(aqui, '../demo/demo-recinto.json'), 'utf8'));
const realista = process.argv.includes('--realista');
const grande = existsSync(join(aqui, '../demo/demo-17600.json'))
  ? JSON.parse(readFileSync(join(aqui, '../demo/demo-17600.json'), 'utf8'))
  : null;

const gancho = () => {
  const est = {
    msGl: {},
    histograma: {},
    sinContar: 0,
    llamadas: 0,
    triangulos: 0,
    porModo: {},
    cuadros: [],
    programas: 0,
    texturas: 0,
    texturasBytes: 0,
    texturasTam: {},
    buffers: 0,
    bufferBytes: 0,
    fbos: 0,
  };
  window.__presupuesto = est;
  const tri = (gl, modo, n) => {
    if (modo === gl.TRIANGLES) return n / 3;
    if (modo === gl.TRIANGLE_STRIP || modo === gl.TRIANGLE_FAN) return Math.max(0, n - 2);
    return 0;
  };
  for (const Ctx of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!Ctx) continue;
    const p = Ctx.prototype;
    const envolver = (nombre, contar) => {
      const orig = p[nombre];
      if (!orig) return;
      p[nombre] = function (...a) {
        contar(this, a);
        return orig.apply(this, a);
      };
    };
    // Tiempo que el hilo pasa dentro de estas llamadas: compilar y enlazar shaders, subir texturas y buffers (lo que cuesta ANTES del primer cuadro).
    for (const nombre of [
      'compileShader',
      'linkProgram',
      'getProgramParameter',
      'texImage2D',
      'texStorage2D',
      'texSubImage2D',
      'bufferData',
      'generateMipmap',
    ]) {
      const orig = p[nombre];
      if (!orig) continue;
      p[nombre] = function (...a) {
        const t0 = performance.now();
        const r = orig.apply(this, a);
        est.msGl[nombre] = (est.msGl[nombre] ?? 0) + (performance.now() - t0);
        return r;
      };
    }
    // Un cuadro = las llamadas de dibujo de una misma tarea de JS (R3F pinta todas las pasadas del cuadro —sombra, escena, efectos— dentro
    // de una vuelta): al primer dibujo se agenda una microtarea que cierra el cuadro.
    let actual = null;
    const suma = (gl, modo, tris, clave) => {
      if (!Number.isFinite(tris)) {
        est.sinContar += 1;
        tris = 0;
      }
      est.llamadas += 1;
      est.triangulos += tris;
      const h = (est.histograma[clave] ??= { veces: 0, tris: 0 });
      h.veces += 1;
      h.tris += tris;
      if (!actual) {
        actual = { llamadas: 0, triangulos: 0, t: performance.now() };
        queueMicrotask(() => {
          const c = actual;
          actual = null;
          if (!c) return;
          c.cal = (window.__btEventos ?? []).filter((e) => e.tipo === 'calidad').length;
          est.cuadros.push(c);
          if (est.cuadros.length > 600) est.cuadros.shift();
        });
      }
      actual.llamadas += 1;
      actual.triangulos += tris;
    };
    envolver('drawElements', (gl, a) =>
      suma(gl, a[0], tri(gl, a[0], a[1]), `drawElements n=${a[1]}`)
    );
    envolver('drawArrays', (gl, a) => suma(gl, a[0], tri(gl, a[0], a[2]), `drawArrays n=${a[2]}`));
    envolver('drawElementsInstanced', (gl, a) =>
      suma(gl, a[0], tri(gl, a[0], a[1]) * a[4], `drawElementsInstanced n=${a[1]} x${a[4]}`)
    );
    envolver('drawArraysInstanced', (gl, a) =>
      suma(gl, a[0], tri(gl, a[0], a[2]) * a[3], `drawArraysInstanced n=${a[2]} x${a[3]}`)
    );
    envolver('drawRangeElements', (gl, a) =>
      suma(gl, a[0], tri(gl, a[0], a[3]), `drawRangeElements n=${a[3]}`)
    );
    envolver('createProgram', () => (est.programas += 1));
    envolver('createTexture', () => (est.texturas += 1));
    envolver('createBuffer', () => (est.buffers += 1));
    envolver('createFramebuffer', () => (est.fbos += 1));
    envolver('bufferData', (gl, a) => {
      if (a[1] && typeof a[1].byteLength === 'number') est.bufferBytes += a[1].byteLength;
      else if (typeof a[1] === 'number') est.bufferBytes += a[1];
    });
    envolver('texImage2D', (gl, a) => {
      // (target, nivel, formato interno, ancho, alto, borde, formato, tipo, datos) o la corta con imagen.
      if (a.length >= 9 && typeof a[3] === 'number' && a[1] === 0) {
        est.texturasBytes += a[3] * a[4] * 4;
        (est.texturasTam[`${a[3]}x${a[4]}`] ??= { n: 0, mb: 0 }).n += 1;
        est.texturasTam[`${a[3]}x${a[4]}`].mb += (a[3] * a[4] * 4) / 1048576;
      } else if (a.length === 6 && a[5] && a[5].width && a[1] === 0) {
        est.texturasBytes += a[5].width * a[5].height * 4;
        (est.texturasTam[`${a[5].width}x${a[5].height}`] ??= { n: 0, mb: 0 }).n += 1;
        est.texturasTam[`${a[5].width}x${a[5].height}`].mb +=
          (a[5].width * a[5].height * 4) / 1048576;
      }
    });
    envolver('texStorage2D', (gl, a) => {
      est.texturasBytes += a[3] * a[4] * 4;
      (est.texturasTam[`${a[3]}x${a[4]} (storage)`] ??= { n: 0, mb: 0 }).n += 1;
      est.texturasTam[`${a[3]}x${a[4]} (storage)`].mb += (a[3] * a[4] * 4) / 1048576;
    });
  }
};

const mediana = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

const srv = await servir({ '/': bundle });
const navegador = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
  ],
});

async function medir(nombre, datos, despues) {
  const contexto = await navegador.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  await contexto.addInitScript(gancho);
  // --fija: mide la calidad pedida sin que el visor la baje solo (con WebGL por software siempre iría a menos de 24 cuadros/s y bajaría a los 2.5 s;
  // el vigilante de cuadros se reinicia mientras la página dice estar oculta, y Chrome sigue dibujando).
  if (process.argv.includes('--fija'))
    await contexto.addInitScript(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
    });
  const pagina = await contexto.newPage();
  await pagina.goto(`${srv.url}/index.html`);
  await pagina.waitForFunction(
    () => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente')
  );
  // El presupuesto es el del teléfono bueno: sin `--ligero` se prohíbe el nivel ligero aunque Chrome dibuje por software.
  await pagina.evaluate((x) => window.btVisor.cargar(x), {
    ...datos,
    categoria: process.argv.find((a) => a.startsWith('--categoria='))?.split('=')[1] || undefined,
    realista,
    ligero: process.argv.includes('--ligero'),
    // --ambiente <0..1>: la portada con gente de adorno (público sentado o el foso lleno), el peor caso de la pista vista desde lejos.
    publicoAmbiente: process.argv.includes('--ambiente')
      ? Number(process.argv[process.argv.indexOf('--ambiente') + 1])
      : undefined,
  });
  await pagina.waitForFunction(
    () => window.__btEventos?.some((e) => e.tipo === 'primerCuadro'),
    null,
    { timeout: 240000 }
  );
  if (despues) await despues(pagina);
  await pagina.waitForTimeout(6000);
  const r = await pagina.evaluate(() => {
    const e = window.__presupuesto;
    return { ...e };
  });
  await contexto.close();
  // Cuadros con dibujo. El visor baja solo de calidad si va a menos de 24 cuadros/s (con WebGL por software siempre pasa): se miden
  // los cuadros de la calidad pedida, que son los de antes de la primera bajada.
  // Se descartan los cuadros de arranque (solo fondo): los que traen al menos 60 % de las llamadas del cuadro más cargado.
  const tope = Math.max(0, ...r.cuadros.map((c) => c.llamadas));
  const todos = r.cuadros.filter((c) => c.llamadas >= 0.6 * tope);
  const enOrigen = todos.filter((c) => c.cal === 0);
  const con = enOrigen.length >= 2 ? enOrigen : todos;
  const dt = con
    .slice(1)
    .map((c, i) => c.t - con[i].t)
    .filter((x) => x > 0);
  // Quién gasta los triángulos: las llamadas que más suman por cuadro (promedio sobre todos los cuadros de la página).
  const nCuadros = Math.max(1, r.cuadros.length);
  const masPesadas = Object.entries(r.histograma)
    .map(([llamada, h]) => ({
      llamada,
      vecesPorCuadro: +(h.veces / nCuadros).toFixed(1),
      trisPorCuadro: Math.round(h.tris / nCuadros),
    }))
    .sort((a, b) => b.trisPorCuadro - a.trisPorCuadro)
    .slice(0, 8);
  top[nombre] = masPesadas;
  if (process.argv.includes('--detalle'))
    tamTex[nombre] = Object.entries(r.texturasTam ?? {})
      .map(([tam, v]) => ({ tam, n: v.n, mb: +v.mb.toFixed(1) }))
      .sort((a, b) => b.mb - a.mb)
      .slice(0, 14);
  // --detalle: el inventario completo de llamadas (para saber qué agrupar cuando hay que bajar las llamadas por cuadro).
  if (process.argv.includes('--detalle'))
    inventario[nombre] = Object.entries(r.histograma)
      .map(([llamada, h]) => ({
        llamada,
        vecesPorCuadro: +(h.veces / nCuadros).toFixed(1),
        tris: Math.round(h.tris / h.veces),
      }))
      .sort((a, b) => b.vecesPorCuadro - a.vecesPorCuadro);
  return {
    escenario: nombre,
    cuadrosMedidos: con.length,
    calidadMedida: enOrigen.length >= 2 ? 'la pedida' : 'bajada sola',
    llamadasPorCuadro: Math.round(mediana(con.map((c) => c.llamadas))),
    triangulosPorCuadro: Math.round(mediana(con.map((c) => c.triangulos))),
    sinContar: r.sinContar,
    programas: r.programas,
    texturas: r.texturas,
    texturasMB: +(r.texturasBytes / 1048576).toFixed(1),
    buffers: r.buffers,
    buffersMB: +(r.bufferBytes / 1048576).toFixed(1),
    fbos: r.fbos,
    fpsSwiftShader: dt.length ? +(1000 / mediana(dt)).toFixed(1) : 0,
    msShadersYSubidas: Math.round(Object.values(r.msGl).reduce((n, x) => n + x, 0)),
  };
}

const filas = [];
const top = {};
const inventario = {};
const tamTex = {};
// «alta» es para escritorio (reflejos y oclusión ambiental): con --alta también se mide, pero con WebGL por software tarda minutos.
for (const calidad of process.argv.includes('--alta')
  ? ['alta', 'media', 'baja']
  : ['media', 'baja']) {
  filas.push(
    await medir(
      `recinto ${calidad} (${demo.seatMap.sections.reduce((n, s) => n + s.seats.length, 0)} asientos)`,
      { ...demo, tema: 'noche', calidad },
      // --alejada: la rueda hacia afuera hasta el tope de la órbita (toda la gradería en cuadro): el peor caso de triángulos de la portada.
      process.argv.includes('--alejada')
        ? async (p) => {
            await p.mouse.move(195, 422);
            for (let i = 0; i < 14; i++) {
              await p.mouse.wheel(0, 500);
              await p.waitForTimeout(120);
            }
            await p.waitForTimeout(1500);
          }
        : undefined
    )
  );
}
const seccionDelAsiento =
  demo.seatMap.sections.find((s) => s.slug === 'luneta-central') ??
  demo.seatMap.sections[Math.floor(demo.seatMap.sections.length / 2)];
const unAsiento = seccionDelAsiento.seats[Math.min(40, seccionDelAsiento.seats.length - 1)].id;
filas.push(
  await medir(
    'desde el asiento, calidad media',
    { ...demo, tema: 'noche', calidad: 'media' },
    (p) => p.evaluate((id) => window.btVisor.modo('seat', id), unAsiento)
  )
);
if (grande)
  filas.push(
    await medir(
      `recinto grande media (${grande.seatMap.sections.reduce((n, s) => n + s.seats.length, 0)} asientos)`,
      { ...grande, tema: 'noche', calidad: 'media' }
    )
  );
await navegador.close();
srv.cerrar();

const js = readFileSync(join(bundle, 'visor3d.js'));
const css = readFileSync(join(bundle, 'visor3d.css'));
console.table(filas);
for (const [nombre, t] of Object.entries(top)) {
  console.log(`\nLlamadas que más triángulos suman por cuadro — ${nombre}`);
  console.table(t);
}
for (const [nombre, t] of Object.entries(tamTex)) {
  console.log(`\nTexturas más grandes (nivel 0, sin mipmaps) — ${nombre}`);
  console.table(t);
}
for (const [nombre, t] of Object.entries(inventario)) {
  console.log(
    `\nInventario de llamadas por cuadro — ${nombre} (${t.reduce((n, x) => n + x.vecesPorCuadro, 0).toFixed(0)} en total)`
  );
  console.table(t);
}
console.log(
  `bundle: visor3d.js ${(js.length / 1024).toFixed(0)} KB (gzip ${(gzipSync(js).length / 1024).toFixed(0)} KB) + css ${(css.length / 1024).toFixed(1)} KB; ` +
    `${statSync(join(bundle, 'index.html')).size} B de index.html; sin imágenes ni fuentes aparte`
);
console.log(
  'Los fps son de SwiftShader (software): sirven para comparar versiones, no son los de un teléfono.'
);
