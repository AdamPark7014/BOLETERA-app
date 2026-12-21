#!/usr/bin/env node
/*
 * Los mandos nuevos del visor (puente 1.2) en un navegador real, con el mismo empaquetado que llevan las apps:
 *
 *   igual-que-antes   sin usar nada nuevo, el visor se ve igual que el empaquetado de antes (`--base carpeta`; se omite sin ella)
 *   camara            recinto → zona → asiento → vista → vecino → recinto: vuelo suave (cuadros a medio camino distintos del
 *                     inicio y del final), eventos `camara` (inicio/llego con ojo, mira y fov) y destinos que no existen
 *   movimiento        con `movimientoReducido(true)` la cámara salta (ms 0) y avisa que llegó; con `false` vuela
 *   enfocar           `enfocarZona` enciende una zona y apaga las demás; `null` lo deja como estaba; una zona que no existe no cambia nada
 *   escena            `escena('papel')` pinta el fondo claro y `escena('noche')` regresa a lo de siempre
 *   ocultar           en una cancha, `ocultar` quita poste, marcador y aro cercano; `ocultar({})` los devuelve
 *   toque-zona        con `alTocar('zona')` un toque avisa `zonaTocada` (origen zona, con precio y libres) y no elige butaca
 *
 *   node pruebas/mandos.mjs [carpeta del bundle] [--base carpeta del bundle de antes] [--solo a,b] [--captura carpeta]
 *
 * Por omisión prueba el bundle de iOS. Sale con 1 si algún caso falla.
 */
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { servir } from './servidor.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const args = process.argv.slice(2);
const opcion = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const bundle = resolve(
  args[0] && !args[0].startsWith('--') ? args[0] : join(aqui, '../../ios/Resources/Visor3D')
);
const base = opcion('--base') ? resolve(opcion('--base')) : null;
const solo = opcion('--solo')?.split(',');
const carpetaCapturas = opcion('--captura') ? resolve(opcion('--captura')) : null;
if (carpetaCapturas) mkdirSync(carpetaCapturas, { recursive: true });

const almacen = join(raiz, 'node_modules/.pnpm');
const carpetaPng = readdirSync(almacen)
  .filter((d) => /^pngjs@\d/.test(d))
  .sort()
  .pop();
const { PNG } = createRequire(join(almacen, carpetaPng, 'package.json'))(
  join(almacen, carpetaPng, 'node_modules/pngjs')
);

const f = JSON.parse(readFileSync(join(aqui, '../demo/demo-recinto.json'), 'utf8'));
// Calidad «baja» fija: con «media» el visor se baja solo a «baja» a los segundos (SwiftShader no da 24 cuadros/s) y el cuadro cambiaría a media prueba.
const datos = { ...f, tema: 'noche', calidad: 'baja' };
const zonaA = datos.zonasPrecio[1]; // Luneta Central
const zonaB = datos.zonasPrecio[5]; // Galería Central
const seccionCentral = datos.seatMap.sections.find((s) => s.slug === 'luneta-central');
// Un asiento a media fila de la luneta central (con vecinos a los dos lados).
const filas = new Map();
for (const s of seccionCentral.seats) filas.set(s.row, [...(filas.get(s.row) ?? []), s]);
const fila = [...filas.values()].sort((a, b) => b.length - a.length)[0];
const asiento = fila[Math.floor(fila.length / 2)].id;
const datosCancha = JSON.parse(JSON.stringify(datos));
datosCancha.seatMap.venue.stage.kind = 'field';

const decodificar = (buf) => PNG.sync.read(buf);
/** Fracción de píxeles que cambian de verdad (más de 14 en algún canal). */
/** `desde`: primera fila que se compara (las luces del escenario se mueven solas con el tiempo; la platea no). */
function diferencia(a, b, desde = 0) {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let n = 0;
  for (let i = desde * a.width * 4; i < a.data.length; i += 4)
    if (
      Math.abs(a.data[i] - b.data[i]) > 14 ||
      Math.abs(a.data[i + 1] - b.data[i + 1]) > 14 ||
      Math.abs(a.data[i + 2] - b.data[i + 2]) > 14
    )
      n += 1;
  return n / ((a.height - desde) * a.width);
}
// Debajo de esta fila, en el recinto de demostración a 390×844, solo está la platea (arriba: escenario con luces que giran solas).
const PLATEA = 400;
const luminancia = (img, x, y) => {
  const i = (y * img.width + x) * 4;
  return 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
};
const pct = (x) => `${(x * 100).toFixed(2)} %`;

const srv = await servir({ '/base': base ?? bundle, '/': bundle });
const navegador = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
  ],
});

async function abrir(prefijo, d = datos, vista = { width: 390, height: 844 }) {
  const contexto = await navegador.newContext({
    viewport: vista,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on('pageerror', (e) => errores.push(String(e)));
  await pagina.goto(`${srv.url}${prefijo}/index.html`);
  await pagina.waitForFunction(
    () => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente')
  );
  // Sin `--ligero` el visor corre completo aunque Chrome dibuje por software (SwiftShader): lo que se prueba son los mandos, no el nivel.
  await pagina.evaluate((x) => window.btVisor.cargar(x), { ...d, ligero: process.argv.includes('--ligero') });
  await pagina.waitForFunction(
    () => window.__btEventos?.some((e) => e.tipo === 'primerCuadro'),
    null,
    { timeout: 90000 }
  );
  // Tomar el mando con el dedo apaga el giro automático: así el cuadro no depende de cuándo se tome.
  await pagina.mouse.move(195, 420);
  await pagina.mouse.down();
  await pagina.mouse.move(215, 430, { steps: 4 });
  await pagina.mouse.up();
  await quieto(pagina);
  return { contexto, pagina, errores };
}
const foto = async (pagina) => decodificar(await pagina.screenshot());
/** Espera a que el cuadro deje de moverse (la inercia del arrastre, a pocos cuadros por segundo, tarda): dos fotos seguidas casi iguales. */
async function quieto(pagina, maximoMs = 30000) {
  const t0 = Date.now();
  let anterior = await foto(pagina);
  while (Date.now() - t0 < maximoMs) {
    await pagina.waitForTimeout(1200);
    const ahora = await foto(pagina);
    if (diferencia(anterior, ahora, PLATEA) < 0.002) return true;
    anterior = ahora;
  }
  return false;
}
const eventos = (pagina, tipo) =>
  pagina.evaluate((t) => (window.__btEventos ?? []).filter((e) => e.tipo === t), tipo);
const cuantas = (pagina, fase) =>
  pagina.evaluate(
    (x) => (window.__btEventos ?? []).filter((e) => e.tipo === 'camara' && e.fase === x).length,
    fase
  );
const llego = (pagina, n) =>
  pagina.waitForFunction(
    (k) =>
      (window.__btEventos ?? []).filter((e) => e.tipo === 'camara' && e.fase === 'llego').length >=
      k,
    n,
    { timeout: 45000 }
  );
const guardar = (nombre, img) => {
  if (carpetaCapturas) writeFileSync(join(carpetaCapturas, `${nombre}.png`), PNG.sync.write(img));
};
const sinFatales = (pagina) =>
  eventos(pagina, 'error').then((l) =>
    l.filter((e) =>
      /^(contexto-perdido|tiempo|render|datos|json|proceso-perdido|sin-dibujo|lienzo-vacio|sin-primer-cuadro)$/.test(
        e.codigo
      )
    )
  );

const CASOS = {
  async 'igual-que-antes'() {
    if (!base) return { omitido: 'sin --base' };
    const fallos = [];
    // Una página a la vez: dos visores con WebGL por software a la vez se estorban.
    const A = await abrir('/base');
    const antes = await foto(A.pagina);
    await A.contexto.close();
    const B = await abrir('');
    const ahora = await foto(B.pagina);
    await B.contexto.close();
    const d = diferencia(antes, ahora, PLATEA);
    guardar('igual-antes', antes);
    guardar('igual-ahora', ahora);
    // El mismo empaquetado contra sí mismo ya da ~2.9 %: las luces del escenario que bajan a la platea y la inercia del arrastre no caen
    // en el mismo cuadro. Un cambio de color, luz o forma de las butacas pasa de 20 %.
    const RUIDO = 0.06;
    if (d > RUIDO)
      fallos.push(
        `el cuadro cambió ${pct(d)} respecto al empaquetado de antes (ruido normal: ~3 %)`
      );
    // Y la platea no se aclara ni se oscurece: promedio de luminancia dentro de 3 %.
    const media = (img) => {
      let t = 0;
      let n = 0;
      for (let y = PLATEA; y < img.height; y += 3)
        for (let x = 0; x < img.width; x += 3) {
          t += luminancia(img, x, y);
          n += 1;
        }
      return t / n;
    };
    const mA = media(antes);
    const mB = media(ahora);
    if (Math.abs(mA - mB) / Math.max(1, mA) > 0.03)
      fallos.push(`la luminancia de la platea cambió de ${mA.toFixed(1)} a ${mB.toFixed(1)}`);
    return { fallos, nota: `diferencia ${pct(d)}` };
  },

  async camara() {
    const fallos = [];
    const { contexto, pagina, errores } = await abrir('');
    const ini = await foto(pagina);
    const orden = [];
    const llegadas = [];
    const ir = async (destino, id, opc, marca) => {
      const antes = await cuantas(pagina, 'llego');
      const ok = await pagina.evaluate(
        ([d, i, o]) => window.btVisor.camara(d, i, o),
        [destino, id ?? null, opc ?? {}]
      );
      if (ok !== true) fallos.push(`camara('${destino}') devolvió ${ok}`);
      await pagina.waitForTimeout(350);
      const medio = await foto(pagina);
      await llego(pagina, antes + 1).catch(() =>
        fallos.push(`camara('${destino}') nunca avisó llego`)
      );
      await pagina.waitForTimeout(500);
      const fin = await foto(pagina);
      guardar(`camara-${marca}`, fin);
      orden.push(destino);
      return { medio, fin };
    };
    // Vuelo largo para poder fotografiarlo a medio camino (con WebGL por software el visor da pocos cuadros por segundo).
    const z = await ir('zona', zonaA.id, { ms: 5000 }, '1-zona');
    const a = await ir('asiento', asiento, {}, '2-asiento');
    const v = await ir('vista', asiento, {}, '3-vista');
    const r = await ir('recinto', null, {}, '4-recinto');
    if (diferencia(ini, z.fin) < 0.03) fallos.push('la cámara a la zona no cambió el cuadro');
    if (diferencia(z.fin, a.fin) < 0.03) fallos.push('la cámara al asiento no cambió el cuadro');
    if (diferencia(a.fin, v.fin) < 0.03)
      fallos.push('la vista desde el asiento no cambió el cuadro');
    if (diferencia(v.fin, r.fin) < 0.03) fallos.push('volver al recinto no cambió el cuadro');
    // Vuelo suave: a medio camino el cuadro no es ni el de salida ni el de llegada.
    if (diferencia(z.medio, ini) < 0.01 || diferencia(z.medio, z.fin) < 0.01)
      fallos.push(
        'a medio vuelo hacia la zona el cuadro es igual al de salida o al de llegada (saltó)'
      );
    const evs = await eventos(pagina, 'camara');
    const inicios = evs.filter((e) => e.fase === 'inicio');
    const llegs = evs.filter((e) => e.fase === 'llego');
    if (inicios.length !== 4 || llegs.length !== 4)
      fallos.push(
        `eventos camara: ${inicios.length} inicios y ${llegs.length} llegadas (se esperaban 4 y 4)`
      );
    for (const e of inicios)
      // 900 por omisión, 1200 hacia la vista desde el asiento, y 5000 el vuelo largo que pide esta prueba a la zona.
      if (!(e.ms === 900 || e.ms === 1200 || (e.destino === 'zona' && e.ms === 5000)))
        fallos.push(`inicio ${e.destino} con ms ${e.ms}`);
    for (const e of llegs) {
      if (!Array.isArray(e.ojo) || e.ojo.length !== 3 || !e.ojo.every(Number.isFinite))
        fallos.push(`llegada ${e.destino} sin ojo`);
      if (!Array.isArray(e.mira) || !e.mira.every(Number.isFinite))
        fallos.push(`llegada ${e.destino} sin mira`);
      if (!(e.fov > 10 && e.fov < 120)) fallos.push(`llegada ${e.destino} con fov ${e.fov}`);
      llegadas.push(`${e.destino} ojo ${e.ojo.map((n) => n.toFixed(1))} fov ${Math.round(e.fov)}`);
    }
    // El ojo de la vista desde el asiento y el del asiento visto de fuera no son el mismo.
    const [ez, ea, ev, er] = llegs;
    const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (ez && ea && dist(ez.ojo, ea.ojo) < 0.5) fallos.push('zona y asiento llegaron al mismo ojo');
    if (ea && ev && dist(ea.ojo, ev.ojo) < 0.5)
      fallos.push('asiento y vista llegaron al mismo ojo');
    // La vista desde el asiento avisa sus vecinos y `irAlVecino` vuela al de al lado.
    await ir('vista', asiento, {}, '5-vista-otra-vez');
    const vec = (await eventos(pagina, 'vecinos')).at(-1);
    if (!vec || vec.asientoId !== asiento || !vec.siguiente)
      fallos.push(`la vista no avisó sus vecinos (${JSON.stringify(vec)})`);
    const antes = await cuantas(pagina, 'inicio');
    const movio = await pagina.evaluate(() => window.btVisor.irAlVecino(1));
    await pagina.waitForTimeout(300);
    const despues = (await eventos(pagina, 'camara')).filter((e) => e.fase === 'inicio');
    if (movio !== true || despues.length !== antes + 1 || despues.at(-1).id !== vec?.siguiente)
      fallos.push(
        `irAlVecino(1) no voló al vecino (${movio}, ${despues.at(-1)?.id} ≠ ${vec?.siguiente})`
      );
    // Destinos que no existen: devuelven false, avisan con un error que NO tira el 3D y no mueven nada.
    const malos = await pagina.evaluate(() => [
      window.btVisor.camara('zona', 'no-existe'),
      window.btVisor.camara('asiento', 'no-existe'),
      window.btVisor.camara('vista', null),
      window.btVisor.camara('volar', null),
    ]);
    if (malos.some((x) => x !== false))
      fallos.push(`destinos inexistentes devolvieron ${JSON.stringify(malos)}`);
    const errs = (await eventos(pagina, 'error')).map((e) => e.codigo);
    if (!errs.includes('zona') || !errs.includes('asiento'))
      fallos.push(`faltó avisar el error de zona/asiento (${errs})`);
    if ((await sinFatales(pagina)).length) fallos.push('hubo un error que tira el 3D');
    if (errores.length) fallos.push(`errores de página: ${errores[0]}`);
    await contexto.close();
    return { fallos, nota: llegadas.join(' | ') };
  },

  async movimiento() {
    const fallos = [];
    const { contexto, pagina } = await abrir('');
    await pagina.evaluate(() => window.btVisor.movimientoReducido(true));
    const t0 = Date.now();
    await pagina.evaluate((id) => window.btVisor.camara('zona', id), zonaA.id);
    await llego(pagina, 1).catch(() => fallos.push('con movimiento reducido no avisó llego'));
    const tardo = Date.now() - t0;
    const ini = (await eventos(pagina, 'camara')).find((e) => e.fase === 'inicio');
    if (!ini || ini.ms !== 0) fallos.push(`con movimiento reducido el inicio dijo ms ${ini?.ms}`);
    if (tardo > 1500) fallos.push(`con movimiento reducido tardó ${tardo} ms en llegar`);
    // `false` obliga a volar aunque el sistema pida menos; `null` vuelve a lo que diga el sistema (aquí: volar).
    await pagina.evaluate(() => window.btVisor.movimientoReducido(false));
    await pagina.evaluate((id) => window.btVisor.camara('asiento', id), asiento);
    const ini2 = (await eventos(pagina, 'camara')).filter((e) => e.fase === 'inicio').at(-1);
    if (ini2.ms !== 900)
      fallos.push(`con movimiento reducido apagado el inicio dijo ms ${ini2.ms}`);
    await llego(pagina, 2).catch(() => fallos.push('sin movimiento reducido no avisó llego'));
    await pagina.evaluate(() => window.btVisor.movimientoReducido(null));
    await pagina.evaluate(() => window.btVisor.camara('recinto', null, { ms: 400 }));
    const ini3 = (await eventos(pagina, 'camara')).filter((e) => e.fase === 'inicio').at(-1);
    if (ini3.ms !== 400) fallos.push(`la duración pedida no llegó (${ini3.ms})`);
    await contexto.close();
    return { fallos, nota: `llegada con movimiento reducido en ${tardo} ms` };
  },

  async enfocar() {
    const fallos = [];
    const { contexto, pagina } = await abrir('');
    const ini = await foto(pagina);
    const ok = await pagina.evaluate((id) => window.btVisor.enfocarZona(id), zonaA.id);
    if (ok !== true) fallos.push(`enfocarZona devolvió ${ok}`);
    await quieto(pagina);
    const con = await foto(pagina);
    guardar('enfocar-con', con);
    if (diferencia(ini, con) < 0.01) fallos.push('enfocar una zona no cambió el cuadro');
    // Lo encendido es más luminoso que lo apagado: el cuadro enfocado no es más claro en promedio que el normal.
    await pagina.evaluate(() => window.btVisor.enfocarZona(null));
    await quieto(pagina);
    const sin = await foto(pagina);
    guardar('enfocar-ini', ini);
    guardar('enfocar-sin', sin);
    if (diferencia(ini, sin, PLATEA) > 0.01)
      fallos.push(
        `al quitar el enfoque el cuadro no volvió al de antes (${pct(diferencia(ini, sin, PLATEA))})`
      );
    const malo = await pagina.evaluate(() => window.btVisor.enfocarZona('no-existe'));
    await quieto(pagina);
    const igual = await foto(pagina);
    if (malo !== false) fallos.push(`una zona que no existe devolvió ${malo}`);
    if (diferencia(sin, igual, PLATEA) > 0.01)
      fallos.push('una zona que no existe cambió el cuadro');
    // Con más o menos fuerza.
    await pagina.evaluate((id) => window.btVisor.enfocarZona(id, 1), zonaB.id);
    await quieto(pagina);
    const fuerte = await foto(pagina);
    guardar('enfocar-fuerte', fuerte);
    if (diferencia(con, fuerte) < 0.01)
      fallos.push('enfocar otra zona con más fuerza no cambió el cuadro');
    if ((await sinFatales(pagina)).length) fallos.push('hubo un error que tira el 3D');
    await contexto.close();
    return {
      fallos,
      nota: `con ${pct(diferencia(ini, con))}, al quitar ${pct(diferencia(ini, sin, PLATEA))}`,
    };
  },

  async escena() {
    const fallos = [];
    const { contexto, pagina } = await abrir('');
    const ini = await foto(pagina);
    const lumNoche = luminancia(ini, 4, 4);
    await pagina.evaluate(() => window.btVisor.escena('papel'));
    await pagina.waitForTimeout(1800);
    const papel = await foto(pagina);
    guardar('escena-papel', papel);
    const lumPapel = luminancia(papel, 4, 4);
    if (!(lumPapel > 200))
      fallos.push(`el fondo de papel no es claro (luminancia ${lumPapel.toFixed(0)})`);
    if (!(lumNoche < 40))
      fallos.push(`el fondo de noche no es oscuro (luminancia ${lumNoche.toFixed(0)})`);
    // Valores sueltos sobre la base: otro fondo y sin niebla.
    await pagina.evaluate(() =>
      window.btVisor.escena({ base: 'papel', fondo: '#102030', niebla: null })
    );
    await pagina.waitForTimeout(1200);
    const suelto = await foto(pagina);
    const lumSuelto = luminancia(suelto, 4, 4);
    if (!(lumSuelto > 10 && lumSuelto < 60))
      fallos.push(`el fondo #102030 salió con luminancia ${lumSuelto.toFixed(0)}`);
    // Un valor inválido se ignora, no rompe.
    await pagina.evaluate(() =>
      window.btVisor.escena({ fondo: 'rojo', luz: { sol: { intensidad: -5 } } })
    );
    await pagina.waitForTimeout(800);
    if ((await sinFatales(pagina)).length) fallos.push('un valor inválido rompió la escena');
    await pagina.evaluate(() => window.btVisor.escena('noche'));
    await pagina.waitForTimeout(1800);
    const vuelta = await foto(pagina);
    guardar('escena-noche-otra-vez', vuelta);
    if (diferencia(ini, vuelta, PLATEA) > 0.02)
      fallos.push(
        `al volver a 'noche' el cuadro no es el de antes (${pct(diferencia(ini, vuelta, PLATEA))})`
      );
    await contexto.close();
    return {
      fallos,
      nota: `fondo noche ${lumNoche.toFixed(0)}, papel ${lumPapel.toFixed(0)}, vuelta ${pct(diferencia(ini, vuelta, PLATEA))}`,
    };
  },

  async ocultar() {
    const fallos = [];
    const { contexto, pagina, errores } = await abrir('', datosCancha);
    await pagina.evaluate(() => window.btVisor.escena('noche'));
    // Desde la grada, mirando a la cancha: ahí cruzan el poste y los aros.
    const antes = await cuantas(pagina, 'llego');
    await pagina.evaluate((id) => window.btVisor.camara('vista', id), asiento);
    await llego(pagina, antes + 1).catch(() => fallos.push('la vista desde el asiento no llegó'));
    await pagina.waitForTimeout(800);
    const todo = await foto(pagina);
    guardar('ocultar-todo', todo);
    await pagina.evaluate(() => window.btVisor.ocultar({ mastil: true }));
    await pagina.waitForTimeout(500);
    const sinMastil = await foto(pagina);
    await pagina.evaluate(() =>
      window.btVisor.ocultar({ mastil: true, marcador: true, aroCercano: true })
    );
    await pagina.waitForTimeout(500);
    const sinNada = await foto(pagina);
    guardar('ocultar-nada', sinNada);
    await pagina.evaluate(() => window.btVisor.ocultar({}));
    await pagina.waitForTimeout(500);
    const vuelta = await foto(pagina);
    if (diferencia(todo, sinNada) < 0.002)
      fallos.push('ocultar poste, marcador y aro no cambió el cuadro');
    if (diferencia(todo, vuelta) > 0.003)
      fallos.push(`ocultar({}) no devolvió lo oculto (${pct(diferencia(todo, vuelta))})`);
    if ((await sinFatales(pagina)).length) fallos.push('hubo un error que tira el 3D');
    if (errores.length) fallos.push(`errores de página: ${errores[0]}`);
    await contexto.close();
    return {
      fallos,
      nota: `sin poste ${pct(diferencia(todo, sinMastil))}, sin poste+marcador+aro ${pct(diferencia(todo, sinNada))}, al devolver ${pct(diferencia(todo, vuelta))}`,
    };
  },

  async 'toque-zona'() {
    const fallos = [];
    const { contexto, pagina } = await abrir('');
    const tocar = async () => {
      await pagina.mouse.click(195, 440);
      await pagina.waitForTimeout(700);
    };
    // Como siempre: un toque elige una butaca o no hace nada, y nunca avisa una zona de asiento.
    await tocar();
    if ((await eventos(pagina, 'zonaTocada')).some((e) => e.origen === 'zona'))
      fallos.push('sin alTocar(zona) avisó una zona');
    await pagina.evaluate(() => window.btVisor.alTocar('zona'));
    await tocar();
    await tocar();
    const zonas = (await eventos(pagina, 'zonaTocada')).filter((e) => e.origen === 'zona');
    const butacas = await eventos(pagina, 'asientoTocado');
    if (zonas.length === 0) fallos.push('con alTocar(zona) el toque no avisó ninguna zona');
    for (const z of zonas) {
      if (!datos.zonasPrecio.some((o) => o.id === z.id))
        fallos.push(`la zona tocada no es una oferta del evento (${z.id})`);
      if (!z.nombre) fallos.push('la zona tocada no trae nombre');
      if (typeof z.precio !== 'number') fallos.push(`la zona tocada no trae precio (${z.precio})`);
      if (!(z.libres > 0)) fallos.push(`la zona tocada no trae libres (${z.libres})`);
    }
    if (butacas.length) fallos.push('con alTocar(zona) el toque eligió una butaca');
    // El id que avisa la zona sirve para enfocarla y para mandarle la cámara.
    if (zonas[0]) {
      const ok = await pagina.evaluate(
        (id) => [window.btVisor.enfocarZona(id), window.btVisor.camara('zona', id)],
        zonas[0].id
      );
      if (ok[0] !== true || ok[1] !== true)
        fallos.push(`el id de la zona tocada no sirve para enfocar ni mover la cámara (${ok})`);
    }
    // Y se puede volver a elegir butacas.
    await pagina.evaluate(() => window.btVisor.alTocar('asiento'));
    const antes = (await eventos(pagina, 'zonaTocada')).length;
    await tocar();
    if ((await eventos(pagina, 'zonaTocada')).length !== antes)
      fallos.push('con alTocar(asiento) el toque siguió avisando zonas');
    if ((await sinFatales(pagina)).length) fallos.push('hubo un error que tira el 3D');
    await contexto.close();
    return {
      fallos,
      nota: zonas.length
        ? `${zonas[0].nombre} · $${zonas[0].precio} · ${zonas[0].libres} libres`
        : '',
    };
  },
};

let mal = 0;
for (const [nombre, correr] of Object.entries(CASOS)) {
  if (solo && !solo.includes(nombre)) continue;
  let r;
  try {
    r = await correr();
  } catch (e) {
    r = {
      fallos: [`se cayó la prueba: ${e instanceof Error ? e.message.split('\n')[0] : e}`],
      nota: '',
    };
  }
  if (r.omitido) {
    console.log(`- ${nombre.padEnd(16)} omitido (${r.omitido})`);
    continue;
  }
  console.log(`${r.fallos.length ? '✗' : '✓'} ${nombre.padEnd(16)} ${r.nota ?? ''}`);
  for (const x of r.fallos) console.log(`    - ${x}`);
  if (r.fallos.length) mal += 1;
}
await navegador.close();
srv.cerrar();
process.exit(mal ? 1 : 0);
