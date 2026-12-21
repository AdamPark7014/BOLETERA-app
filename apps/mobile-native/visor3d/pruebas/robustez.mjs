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
 *   oculto-pierde     la página queda oculta (la app abre el mapa completo encima de la portada: sin cuadros) y pierde el contexto; al
 *                     volver a verse NO debe haber avisado error, debe rearmar la escena sin bajar de calidad y volver a avisar `listo`
 *   ligero-auto       Chrome con SwiftShader (GPU por software, como un emulador sin aceleración): el visor elige SOLO el nivel ligero
 *                     (avisa `calidad baja` automática), dibuja a densidad 1 y, quieto, deja de gastar GPU; al tocar vuelve a dibujar
 *   ligero-fuera      en ligero, con el lienzo fuera de pantalla no dibuja aunque lo toquen; al volver, dibuja
 *   ligero-contexto   en ligero, si el sistema le quita el contexto y lo devuelve, vuelve a dibujar
 *   oculto-vuelve     igual, pero el sistema devuelve el contexto con la página oculta: al volver a verse dibuja y vuelve a avisar `listo`
 *   realista-baja     con el dibujo realista encendido y un teléfono lento (SwiftShader, `ligero` prohibido): el visor baja solo de calidad
 *                     (`calidad` automática), vuelve a medir y, si aún no da cuadros, cae al dibujo de siempre (`nivel ligero`) y sigue dibujando
 *   sin-webgl         el teléfono no ofrece WebGL: avisa `sinWebGL` (la app cae al plano) y no truena
 *
 * Con `--realista` TODOS los casos corren con el dibujo realista encendido (los de contexto perdido y página oculta incluidos).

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
const bundle = resolve(
  args[0] && !args[0].startsWith('--') ? args[0] : join(aqui, '../../ios/Resources/Visor3D')
);
const solo = opcion('--solo')?.split(',');
const realistaTodos = args.includes('--realista');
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
    for (const nombre of [
      'drawElements',
      'drawArrays',
      'drawElementsInstanced',
      'drawArraysInstanced',
    ]) {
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
  if (caso === 'oculto-pierde' || caso === 'oculto-vuelve') {
    // Página oculta: sin cuadros (como un WKWebView tapado por otra pantalla), `visibilityState` en «hidden» y su evento.
    window.__oculto = false;
    const pendientes = [];
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      if (window.__oculto) {
        pendientes.push(cb);
        return 0;
      }
      return raf(cb);
    };
    window.__poner = (oculto) => {
      window.__oculto = oculto;
      const estado = oculto ? 'hidden' : 'visible';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => estado });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => oculto });
      document.dispatchEvent(new Event('visibilitychange'));
      if (!oculto) for (const cb of pendientes.splice(0)) raf(cb);
    };
  }
  if (caso === 'sin-webgl') {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (tipo, ...resto) {
      if (/webgl/.test(String(tipo))) return null;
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
        super(
          URL.createObjectURL(new Blob(['self.onmessage=()=>{};'], { type: 'text/javascript' }))
        );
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
const FATALES =
  /^error:(contexto-perdido|tiempo|render|datos|json|proceso-perdido|contexto-no-creado|lienzo-cero|sin-dibujo|lienzo-vacio|sin-primer-cuadro)$/;

const CASOS = {
  normal: { espera: 'dibuja' },
  recarga: { espera: 'recarga' },
  'worker-lanza': { espera: 'dibuja' },
  'worker-mudo': { espera: 'dibuja' },
  'letra-rota': { espera: 'dibuja' },
  'contexto-vuelve': { espera: 'sigue' },
  'contexto-rearma': { espera: 'rearma' },
  'contexto-perdido': { espera: 'avisa' },
  'oculto-pierde': { espera: 'oculto-pierde' },
  'oculto-vuelve': { espera: 'oculto-vuelve' },
  'ligero-auto': { espera: 'ligero-auto' },
  'ligero-fuera': { espera: 'ligero-fuera' },
  'ligero-contexto': { espera: 'ligero-contexto' },
  'realista-baja': { espera: 'realista-baja' },
  'sin-webgl': { espera: 'sin-webgl' },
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
  const errores = [];
  pagina.on('pageerror', (e) => errores.push(String(e.message ?? e).slice(0, 160)));
  pagina.on('console', (m) => {
    const t = m.text();
    if (t.startsWith('[btVisor]') && /diagnostico/.test(t))
      diag.push(t.replace(/^\[btVisor\] /, ''));
  });
  await pagina.goto(`${srv.url}/index.html`);
  await pagina.waitForFunction(
    () => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente')
  );
  // Los casos de contexto/página oculta prueban el visor completo: el nivel ligero se prohíbe (Chrome con SwiftShader lo elegiría solo).
  // Los casos `ligero-*` lo dejan elegir solo, que es lo que pasa en un emulador sin GPU.
  const ligero = caso.startsWith('ligero') ? undefined : false;
  const realista = realistaTodos || caso.startsWith('realista');
  if (caso === 'sin-webgl') {
    // Sin WebGL el visor ni arma la escena: solo avisa `sinWebGL` por el puente.
    await pagina
      .waitForFunction(() => window.__btEventos?.some((e) => e.tipo === 'sinWebGL'), null, {
        timeout: 5000,
      })
      .catch(() => {});
    const t = await pagina.evaluate(() =>
      (window.__btEventos ?? []).map((e) => e.tipo + (e.codigo ? `:${e.codigo}` : ''))
    );
    const fallos = [];
    if (!t.includes('sinWebGL')) fallos.push('no avisó sinWebGL con el teléfono sin WebGL');
    if (t.some((x) => FATALES.test(x)))
      fallos.push(
        `avisó un error grave en lugar de caer limpio: ${t.filter((x) => FATALES.test(x)).join(', ')}`
      );
    if (errores.length) fallos.push(`la página lanzó errores: ${errores.join(' | ')}`);
    await contexto.close();
    return {
      caso,
      fallos,
      lienzo: 'sin lienzo (a propósito)',
      nota: `eventos: ${t.join(', ')}`,
      diag: [],
    };
  }
  await pagina.evaluate(
    (d) =>
      window.btVisor.cargar({
        ...d,
        tema: 'noche',
        calidad: 'media',
        ligero: d.__ligero,
        realista: d.__realista,
      }),
    { ...datos, __ligero: ligero, __realista: realista }
  );
  const tipos = () =>
    pagina.evaluate(() =>
      (window.__btEventos ?? []).map((e) => e.tipo + (e.codigo ? `:${e.codigo}` : ''))
    );
  const dibujos = () => pagina.evaluate(() => window.__dibujosPrueba);

  const fallos = [];
  const espera = CASOS[caso].espera;
  // Hasta 14 s para el primer cuadro con imagen (con la letra rota se esperan 3,5 s de plazo y después se dibuja).
  await pagina
    .waitForFunction(() => window.__btEventos?.some((e) => e.tipo === 'primerCuadro'), null, {
      timeout: 14000,
    })
    .catch(() => {});
  const primer = (await tipos()).includes('primerCuadro');
  const lienzo = await pagina.evaluate(() => {
    const c = document.querySelector('canvas');
    return c ? `${c.width}x${c.height} px, ${c.clientWidth}x${c.clientHeight} css` : 'sin lienzo';
  });
  if (!primer) fallos.push('no hubo primerCuadro (escena sin dibujar)');
  if (lienzo.startsWith('300x150')) fallos.push(`el lienzo se quedó en 300x150 (${lienzo})`);

  let nota = '';
  if (espera.startsWith('ligero')) {
    const eventos = () => pagina.evaluate(() => window.__btEventos ?? []);
    const toca = (n, cada) =>
      pagina.evaluate(
        ([n, cada]) =>
          new Promise((ok) => {
            const c = document.querySelector('canvas');
            let i = 0;
            const id = setInterval(() => {
              c?.dispatchEvent(
                new PointerEvent('pointermove', { bubbles: true, clientX: 100 + i, clientY: 300 })
              );
              if (++i >= n) {
                clearInterval(id);
                ok();
              }
            }, cada);
          }),
        [n, cada]
      );
    const ev = await eventos();
    const avisoCalidad = ev.find(
      (e) => e.tipo === 'calidad' && e.motivo === 'automatica' && e.calidad === 'baja'
    );
    if (!avisoCalidad) fallos.push('no avisó «calidad baja» automática al elegir el nivel ligero');
    // Densidad de píxeles 1: con deviceScaleFactor 2 el lienzo mide lo mismo en px que en css.
    const medidas = await pagina.evaluate(() => {
      const c = document.querySelector('canvas');
      return { w: c.width, cw: c.clientWidth };
    });
    if (medidas.w > medidas.cw * 1.05)
      fallos.push(`el lienzo no va a densidad 1 (${medidas.w} px para ${medidas.cw} css)`);
    // La ventana inicial de cuadros (6 s) y el vuelo de arranque terminan; después, quieto.
    await pagina.waitForTimeout(9000);
    if (espera === 'ligero-auto') {
      const a = await dibujos();
      await pagina.waitForTimeout(2000);
      const b = await dibujos();
      nota = `quieto: ${b - a} dibujos en 2 s`;
      if (b - a > 40) fallos.push(`quieto sigue dibujando sin parar (${nota})`);
      const c0 = await dibujos();
      await toca(10, 60);
      await pagina.waitForTimeout(400);
      const c1 = await dibujos();
      nota += `; al tocar: ${c1 - c0}`;
      if (c1 - c0 < 20) fallos.push(`no volvió a dibujar al tocar (${nota})`);
    } else if (espera === 'ligero-fuera') {
      await pagina.evaluate(() => {
        document.getElementById('raiz').style.transform = 'translateY(300vh)';
      });
      await pagina.waitForTimeout(1500);
      const a = await dibujos();
      await toca(12, 70);
      await pagina.waitForTimeout(500);
      const b = await dibujos();
      nota = `fuera de pantalla: ${b - a} dibujos tras tocarlo`;
      if (b - a > 12) fallos.push(`fuera de pantalla sigue dibujando (${nota})`);
      await pagina.evaluate(() => {
        document.getElementById('raiz').style.transform = '';
      });
      await pagina.waitForTimeout(800);
      const c = await dibujos();
      await toca(6, 60);
      await pagina.waitForTimeout(600);
      const d2 = await dibujos();
      nota += `; al volver: ${d2 - c}`;
      if (d2 - c < 10) fallos.push(`no reanudó el dibujo al volver a pantalla (${nota})`);
    } else {
      const a = await dibujos();
      await pagina.evaluate(() => {
        const c = document.querySelector('canvas');
        const gl = c.getContext('webgl2') ?? c.getContext('webgl');
        window.__perder = gl.getExtension('WEBGL_lose_context');
        window.__perder.loseContext();
      });
      await pagina.waitForTimeout(800);
      await pagina.evaluate(() => window.__perder.restoreContext());
      await pagina.waitForTimeout(5000);
      const b = await dibujos();
      const t = await tipos();
      nota = `dibujos ${a} → ${b}`;
      if (t.some((x) => FATALES.test(x)))
        fallos.push(
          `avisó un error que tira el 3D: ${t.filter((x) => FATALES.test(x)).join(', ')}`
        );
      if (b <= a + 15) fallos.push(`no volvió a dibujar tras recuperar el contexto (${nota})`);
    }
    const t = await tipos();
    if (t.some((x) => FATALES.test(x)))
      fallos.push(`errores graves: ${t.filter((x) => FATALES.test(x)).join(', ')}`);
  } else if (espera === 'realista-baja') {
    // Lento con el dibujo realista: baja un nivel, vuelve a medir y al final cae al dibujo de siempre, sin dejar de dibujar.
    await pagina
      .waitForFunction(
        () =>
          window.__btEventos?.some(
            (e) => e.tipo === 'diagnostico' && /nivel ligero/.test(e.texto ?? '')
          ),
        null,
        { timeout: 30000 }
      )
      .catch(() => {});
    const ev = await pagina.evaluate(() => window.__btEventos ?? []);
    const calidades = ev
      .filter((e) => e.tipo === 'calidad' && e.motivo === 'automatica')
      .map((e) => e.calidad);
    const ligeroAviso = ev.find(
      (e) => e.tipo === 'diagnostico' && /nivel ligero/.test(e.texto ?? '')
    );
    nota = `calidades automáticas: ${calidades.join(' → ') || 'ninguna'}; ${ligeroAviso ? ligeroAviso.texto : 'sin nivel ligero'}`;
    if (!calidades.length) fallos.push('no bajó de calidad solo aunque los cuadros caían');
    if (!ligeroAviso)
      fallos.push('no cayó al dibujo de siempre (nivel ligero) con los cuadros por debajo de 24/s');
    const a = await dibujos();
    await pagina.waitForTimeout(3000);
    const b = await dibujos();
    if (b <= a + 5) fallos.push(`dejó de dibujar tras bajar de calidad (${a} → ${b})`);
    const t = await tipos();
    if (t.some((x) => FATALES.test(x)))
      fallos.push(`avisó un error que tira el 3D: ${t.filter((x) => FATALES.test(x)).join(', ')}`);
  } else if (espera === 'recarga') {
    // Cada carga de datos es otro lienzo: la app debe recibir otro `primerCuadro` (con `n` mayor) cuando ese lienzo muestre imagen.
    const nDe = () =>
      pagina.evaluate(() =>
        Math.max(
          0,
          ...(window.__btEventos ?? [])
            .filter((e) => e.tipo === 'primerCuadro')
            .map((e) => e.n ?? 0)
        )
      );
    const n1 = await nDe();
    if (n1 !== 1) fallos.push(`el primer primerCuadro debía traer n=1 y trae ${n1}`);
    await pagina.evaluate(
      (d) => window.btVisor.cargar({ ...d, tema: 'noche', calidad: 'media', ligero: false }),
      datos
    );
    await pagina
      .waitForFunction(
        () => (window.__btEventos ?? []).some((e) => e.tipo === 'primerCuadro' && e.n >= 2),
        null,
        { timeout: 14000 }
      )
      .catch(() => {});
    const n2 = await nDe();
    nota = `primerCuadro n ${n1} → ${n2}`;
    if (n2 < 2) fallos.push(`tras cargar otra vez no volvió a avisar primerCuadro (${nota})`);
  } else if (espera === 'oculto-pierde' || espera === 'oculto-vuelve') {
    const antes = await dibujos();
    const primerosAntes = (await tipos()).filter((x) => x === 'primerCuadro').length;
    const listosAntes = (await tipos()).filter((x) => x === 'listo').length;
    // Con SwiftShader el vigilante de cuadros por segundo puede bajar la calidad por su cuenta: solo cuenta lo que pase al ocultarse.
    const calidadesAntes = (await tipos()).filter((x) => x === 'calidad').length;
    await pagina.evaluate(() => {
      window.__poner(true);
      const c = document.querySelector('canvas');
      const gl = c.getContext('webgl2') ?? c.getContext('webgl');
      window.__perder = gl.getExtension('WEBGL_lose_context');
      window.__perder.loseContext();
    });
    if (espera === 'oculto-vuelve') {
      await pagina.waitForTimeout(500);
      await pagina.evaluate(() => window.__perder.restoreContext());
    }
    // Más que los dos plazos de recuperación (1,2 s y 4,5 s): con la página oculta no deben contar.
    await pagina.waitForTimeout(6500);
    let t = await tipos();
    if (t.some((x) => FATALES.test(x)))
      fallos.push(
        `avisó un error estando la página oculta: ${t.filter((x) => FATALES.test(x)).join(', ')}`
      );
    await pagina.evaluate(() => window.__poner(false));
    await pagina.waitForTimeout(6000);
    t = await tipos();
    const despues = await dibujos();
    const listosDespues = t.filter((x) => x === 'listo').length;
    nota = `dibujos ${antes} → ${despues}; listo ${listosAntes} → ${listosDespues}`;
    if (t.some((x) => FATALES.test(x)))
      fallos.push(
        `avisó un error que tira el 3D al volver a verse: ${t.filter((x) => FATALES.test(x)).join(', ')}`
      );
    if (despues <= antes + 20) fallos.push(`no volvió a dibujar al volver a verse (${nota})`);
    if (listosDespues <= listosAntes)
      fallos.push(`no volvió a avisar «listo» por el puente (${nota})`);
    if (t.filter((x) => x === 'primerCuadro').length <= primerosAntes)
      fallos.push(`no volvió a avisar primerCuadro al volver a verse (${nota})`);
    if (t.filter((x) => x === 'calidad').length > calidadesAntes + 1)
      fallos.push('bajó de calidad por haber estado oculta (no es falta de memoria)');
    const perdido = await pagina.evaluate(() => {
      const c = document.querySelector('canvas');
      return !c || (c.getContext('webgl2') ?? c.getContext('webgl'))?.isContextLost();
    });
    if (perdido) fallos.push('el lienzo que quedó sigue perdido o no hay lienzo');
  } else if (espera === 'sigue' || espera === 'rearma' || espera === 'avisa') {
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
      if (t.some((x) => FATALES.test(x)))
        fallos.push(
          `avisó un error que tira el 3D: ${t.filter((x) => FATALES.test(x)).join(', ')}`
        );
      if (despues <= antes + 20)
        fallos.push(`la escena no volvió a dibujar tras rearmarse (${nota})`);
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
      if (t.some((x) => FATALES.test(x)))
        fallos.push(
          `avisó un error que tira el 3D aunque el sistema devolvió el contexto: ${t.filter((x) => FATALES.test(x)).join(', ')}`
        );
      if (despues <= antes + 20)
        fallos.push(`no volvió a dibujar tras recuperar el contexto (${nota})`);
    } else {
      // El aviso llega a los 4,5 s de la pérdida: se espera con margen (con un plazo fijo igual al del visor la prueba era una carrera).
      const t0 = Date.now();
      await pagina
        .waitForFunction(
          () =>
            window.__btEventos?.some(
              (e) =>
                e.tipo === 'error' &&
                (e.codigo === 'contexto-perdido' || e.codigo === 'contexto-no-creado')
            ),
          null,
          { timeout: 9000 }
        )
        .catch(() => {});
      const t = await tipos();
      nota = `aviso tras ${Date.now() - t0} ms`;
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
  return {
    caso,
    fallos,
    lienzo,
    nota,
    // `BT_DIAG=todo` enseña todo el diagnóstico de la página (para investigar un caso que falla a ratos).
    diag:
      process.env.BT_DIAG === 'todo'
        ? diag.slice(-60)
        : diag.filter((l) => /webglcontext|sigue en 300|veredicto|primer cuadro/.test(l)).slice(-4),
  };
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
