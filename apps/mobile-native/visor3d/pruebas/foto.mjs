#!/usr/bin/env node
/*
 * Saca capturas (y un video corto) del visor empaquetado en Chrome, a la medida de un teléfono (390×844 con densidad 3) o de una laptop.
 *
 *   node pruebas/foto.mjs --fixture auditorio --salida <carpeta> --prefijo a --pasos "esperar:3000;foto:orbit;camara:zona:@central;esperar:2500;foto:zona"
 *
 *   --bundle <carpeta>   el empaquetado a probar (por omisión `.salida-dev`; `ios` = el que usan las apps)
 *   --fixture <nombre>   `.salida-fixtures/<nombre>.json` (ver fixtures.mjs), `demo` (demo/demo-recinto.json) o una ruta
 *   --vista 390x844      tamaño CSS del visor        --dpr 3   densidad de pixeles       --gpu   GPU de verdad (por omisión SwiftShader)
 *   --quieto (movimiento reducido: sin rotación automática, el cuadro de arranque es siempre el mismo)   --realista (dibujo realista)   --escena noche|papel --calidad alta|media|baja   --tema noche|marfil
 *
 * Pasos (separados por `;`):
 *   esperar:ms                    foto:nombre                      camara:recinto | camara:zona:<id|@central> | camara:asiento:<sel> | camara:vista:<sel>
 *   modo:seat:<sel>  modo:orbit   enfocar:<id|@central>            escena:noche|papel   capa:price|occupancy|view|off
 *   arrastrar:dx:dy[:ms]          rueda:dy@x,y (zoom hacia el dedo)  toque:x,y   video:nombre:ms:fps   consola:vaciar
 *   reloj:fijar|soltar  avanzar:ms  tira:<nombre>:<t1,t2,...>  (cuadros a tiempos exactos, con el reloj fijo)   traza:on  traza:guardar:<nombre>  (la cámara de cada cuadro)
 * `<sel>` de asiento: `@central-medio`, `@frente`, `@fondo`, `@esquina`, `@vip` (libres) o un id. `@central` de zona = la sección del medio.
 */
import { readFileSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { servir } from './servidor.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opcion = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const raiz = resolve(aqui, '../../../..');

const bundleArg = opcion('--bundle', join(aqui, '../.salida-dev'));
const bundle =
  bundleArg === 'ios' ? join(raiz, 'apps/mobile-native/ios/Resources/Visor3D') : resolve(bundleArg);
const nombreFixture = opcion('--fixture', 'demo');
const rutaFixture = existsSync(nombreFixture)
  ? nombreFixture
  : nombreFixture === 'demo'
    ? join(aqui, '../demo/demo-recinto.json')
    : join(aqui, '../.salida-fixtures', `${nombreFixture}.json`);
const fixture = JSON.parse(readFileSync(rutaFixture, 'utf8'));
const [ancho, alto] = opcion('--vista', '390x844').split('x').map(Number);
const dpr = Number(opcion('--dpr', '3'));
const conGpu = args.includes('--gpu');
const salida = resolve(opcion('--salida', join(aqui, '../.salida-fotos')));
const prefijo = opcion('--prefijo', 'foto');
const calidad = opcion('--calidad', 'media');
const escenaInicial = opcion('--escena', 'noche');
const realista = args.includes('--realista');
// `--ligero` fuerza el nivel ligero; sin él se prohíbe (Chrome sin `--gpu` dibuja por software y el visor lo elegiría solo).
const tema = opcion('--tema', escenaInicial === 'papel' ? 'marfil' : 'noche');
const pasos = (opcion('--pasos', 'esperar:3000;foto:orbit') ?? '').split(';').filter(Boolean);
mkdirSync(salida, { recursive: true });

const srv = await servir({ '/': bundle });
const navegador = await chromium.launch({
  channel: 'chrome',
  args: conGpu
    ? [
        '--use-angle=d3d11',
        '--ignore-gpu-blocklist',
        '--enable-gpu-rasterization',
        '--enable-webgl',
      ]
    : [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--enable-webgl',
      ],
});

/**
 * Reloj virtual para grabar video cuadro por cuadro: con `reloj:fijar` el tiempo de la página (performance.now, Date.now y
 * requestAnimationFrame) solo avanza cuando se pide con `avanzar:ms`, así el video sale a 30 cuadros exactos por segundo
 * aunque cada captura tarde medio segundo. Se instala solo si los pasos lo usan.
 */
const RELOJ = `(() => {
  const nRaf = window.requestAnimationFrame.bind(window);
  const nCaf = window.cancelAnimationFrame.bind(window);
  const nAhora = performance.now.bind(performance);
  const baseFecha = Date.now() - nAhora();
  let fijo = false, t = 0, desfase = 0, id = 0;
  const cola = new Map();
  const ahora = () => (fijo ? t : nAhora() - desfase);
  performance.now = ahora;
  Date.now = () => baseFecha + ahora();
  window.requestAnimationFrame = (cb) => {
    const n = ++id;
    const e = { cb, h: null };
    if (!fijo) e.h = nRaf(() => { cola.delete(n); cb(ahora()); });
    cola.set(n, e);
    return n;
  };
  window.cancelAnimationFrame = (n) => {
    const e = cola.get(n);
    if (e) { if (e.h != null) nCaf(e.h); cola.delete(n); }
  };
  window.__reloj = {
    fijar() {
      t = ahora(); fijo = true;
      for (const e of cola.values()) if (e.h != null) { nCaf(e.h); e.h = null; }
    },
    soltar() {
      desfase = nAhora() - t; fijo = false;
      for (const [n, e] of cola) if (e.h == null) e.h = nRaf(() => { cola.delete(n); e.cb(ahora()); });
    },
    avanzar(dt) {
      t += dt;
      const lista = [...cola.values()];
      cola.clear();
      for (const e of lista) e.cb(t);
    },
  };
})();`;

const contexto = await navegador.newContext({
  viewport: { width: ancho, height: alto },
  deviceScaleFactor: dpr,
  isMobile: ancho < 700,
  hasTouch: ancho < 700,
  // `--quieto`: movimiento reducido del sistema. Sin rotación automática el cuadro de arranque es siempre el mismo (con rotación, el ángulo de la foto
  // depende de cuánto tardó en cargar la máquina).
  ...(args.includes('--quieto') ? { reducedMotion: 'reduce' } : {}),
});
const pagina = await contexto.newPage();
if (/(^|;)(reloj|grabar)/.test(String(args[args.indexOf('--pasos') + 1] ?? '')))
  await pagina.addInitScript(RELOJ);
const consola = [];
pagina.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()))
    consola.push(`[${m.type()}] ${m.text().slice(0, 240)}`);
});
pagina.on('pageerror', (e) => consola.push(`[pageerror] ${e.message}`));

await pagina.goto(`${srv.url}/index.html`);
await pagina.waitForFunction(
  () => window.btVisor && window.__btEventos?.some((e) => e.tipo === 'puente')
);

const mapa = typeof fixture.seatMap === 'string' ? JSON.parse(fixture.seatMap) : fixture.seatMap;
const estados = fixture.interactive?.statusBySeat ?? {};
const secciones = mapa.sections.filter((s) => s.seats?.length);
function libre(s) {
  return !estados[s.id] || estados[s.id] === 'available';
}
function asientoDe(sel) {
  if (!sel?.startsWith('@')) return sel;
  const central = secciones[Math.floor(secciones.length / 2)];
  const filas = (sec) => [...new Set(sec.seats.map((a) => a.row))];
  const enFila = (sec, i) => {
    const f = filas(sec)[Math.min(filas(sec).length - 1, Math.max(0, i))];
    const delFila = sec.seats.filter((a) => a.row === f && libre(a));
    return delFila[Math.floor(delFila.length / 2)] ?? sec.seats.find(libre);
  };
  if (sel.startsWith('@sec~')) {
    // @sec~<slug>~<índice de fila> → un asiento libre del medio de esa fila de esa sección.
    const [, slug, fila = '5'] = sel.split('~');
    const sec = secciones.find((x) => (x.slug ?? x.id) === slug) ?? secciones[0];
    return enFila(sec, Number(fila))?.id;
  }
  if (sel === '@central-medio') return enFila(central, Math.floor(filas(central).length / 2))?.id;
  if (sel === '@frente') return enFila(central, 1)?.id;
  if (sel === '@fondo') return enFila(central, filas(central).length - 2)?.id;
  if (sel === '@esquina') {
    const sec = secciones[Math.max(0, Math.floor(secciones.length / 5))];
    return enFila(sec, Math.floor(filas(sec).length / 2))?.id;
  }
  if (sel === '@vip') return enFila(secciones[0], 1)?.id;
  throw new Error(`selector de asiento desconocido: ${sel}`);
}
function zonaDe(sel) {
  if (sel === '@central') {
    const sec = secciones[Math.floor(secciones.length / 2)];
    return sec.slug ?? sec.id;
  }
  if (sel === '@primera') return secciones[0].slug ?? secciones[0].id;
  if (sel === '@ultima')
    return secciones[secciones.length - 1].slug ?? secciones[secciones.length - 1].id;
  return sel;
}

// --arte <imagen> [--arte-foco x,y] [--arte-titulo "Texto"] [--arte-subtitulo "Texto"]: la pantalla del escenario (dibujo realista).
let arte;
if (args.includes('--arte') || args.includes('--arte-titulo')) {
  arte = {};
  const ruta = opcion('--arte', '');
  if (ruta) {
    const ext = ruta.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
    arte.url = `data:image/${ext};base64,${readFileSync(ruta).toString('base64')}`;
  }
  const foco = opcion('--arte-foco', '');
  if (foco) arte.foco = foco.split(',').map(Number);
  const titulo = opcion('--arte-titulo', '');
  if (titulo) arte.titulo = titulo;
  const subtitulo = opcion('--arte-subtitulo', '');
  if (subtitulo) arte.subtitulo = subtitulo;
}
// --ambiente 0.5: la mitad de las butacas libres con público de ambiente (solo la foto; dibujo realista).
const ambiente = Number(opcion('--ambiente', '0')) || 0;
// --categoria MUSIC|COMEDY|SPORTS…: el tipo de evento decide quién sale en el escenario (dibujo realista). Sin él, escenario vacío.
const categoria = opcion('--categoria', '') || undefined;
const datos = {
  seatMap: mapa,
  arte,
  categoria,
  publicoAmbiente: ambiente || undefined,
  interactive: fixture.interactive,
  moneda: fixture.moneda ?? 'MXN',
  zonasPrecio: fixture.zonasPrecio,
};
const t0 = Date.now();
await pagina.evaluate(
  ([d, c, t, e, r, l]) => {
    window.btVisor.cargar({ ...d, tema: t, calidad: c, realista: r, ligero: l });
    if (e === 'papel') window.btVisor.escena('papel');
  },
  [
    datos,
    calidad,
    tema,
    escenaInicial,
    realista,
    args.includes('--ligero') ? true : args.includes('--ligero-auto') ? undefined : false,
  ]
);
try {
  await pagina.waitForFunction(() => window.__btEventos.some((e) => e.tipo === 'listo'), null, {
    timeout: 240000,
  });
} catch {
  console.log('[aviso] no llegó «listo» en 4 min');
}
const listo = (await pagina.evaluate(() => window.__btEventos)).find((e) => e.tipo === 'listo');
console.log('listo', JSON.stringify(listo), `${Date.now() - t0} ms en total`);

let grabacion = null;
for (const paso of pasos) {
  const [verbo, ...resto] = paso.split(':');
  if (verbo === 'esperar') await pagina.waitForTimeout(Number(resto[0]));
  else if (verbo === 'foto') {
    const archivo = join(salida, `${prefijo}-${resto[0]}.png`);
    await pagina.screenshot({ path: archivo });
    console.log('foto', archivo);
  } else if (verbo === 'camara') {
    const [destino, sel, ms] = resto;
    const id =
      destino === 'zona'
        ? zonaDe(sel)
        : destino === 'recinto'
          ? null
          : asientoDe(sel ?? '@central-medio');
    const ok = await pagina.evaluate(
      ([d, i, m]) => window.btVisor.camara(d, i, m ? { ms: Number(m) } : undefined),
      [destino, id, ms]
    );
    console.log('camara', destino, id, ok);
  } else if (verbo === 'modo') {
    const id = resto[0] === 'seat' ? asientoDe(resto[1] ?? '@central-medio') : null;
    await pagina.evaluate(([m, i]) => window.btVisor.modo(m, i), [resto[0], id]);
  } else if (verbo === 'enfocar') {
    await pagina.evaluate(
      (i) => window.btVisor.enfocarZona(i),
      resto[0] === 'null' ? null : zonaDe(resto[0])
    );
  } else if (verbo === 'escena') {
    await pagina.evaluate((e) => window.btVisor.escena(e), resto[0]);
    await pagina.evaluate((t) => window.btVisor.tema(t), resto[0] === 'papel' ? 'marfil' : 'noche');
  } else if (verbo === 'capa') {
    await pagina.evaluate((c) => window.btVisor.capa(c), resto[0]);
  } else if (verbo === 'arrastrar') {
    const [dx, dy, ms = '600'] = resto.map(Number);
    const x0 = ancho / 2;
    const y0 = alto / 2;
    await pagina.mouse.move(x0, y0);
    await pagina.mouse.down();
    const n = 12;
    for (let i = 1; i <= n; i++) {
      await pagina.mouse.move(x0 + (dx * i) / n, y0 + (dy * i) / n);
      await pagina.waitForTimeout(ms / n);
    }
    await pagina.mouse.up();
  } else if (verbo === 'rueda') {
    const [dy, xy] = resto[0].split('@');
    const [x, y] = (xy ?? `${ancho / 2},${alto / 2}`).split(',').map(Number);
    await pagina.mouse.move(x, y);
    await pagina.mouse.wheel(0, Number(dy));
  } else if (verbo === 'toque') {
    const [x, y] = resto[0].split(',').map(Number);
    await pagina.mouse.click(x, y);
  } else if (verbo === 'consola') {
    consola.length = 0;
  } else if (verbo === 'reloj') {
    await pagina.evaluate(
      (v) => (v === 'fijar' ? window.__reloj.fijar() : window.__reloj.soltar()),
      resto[0]
    );
  } else if (verbo === 'grabar') {
    // Empieza a juntar cuadros: cada `avanzar` los saca. `parar` los une en un mp4 a la velocidad real (30 cuadros por segundo).
    const carpeta = join(salida, `.cuadros-${resto[0]}`);
    rmSync(carpeta, { recursive: true, force: true });
    mkdirSync(carpeta, { recursive: true });
    grabacion = { nombre: resto[0], carpeta, n: 0, fps: Number(resto[1] ?? 30) };
  } else if (verbo === 'avanzar') {
    const [ms, extra] = resto;
    const fps = grabacion?.fps ?? 30;
    const pasosN = Math.max(1, Math.round((Number(ms) / 1000) * fps));
    for (let i = 0; i < pasosN; i++) {
      await pagina.evaluate((dt) => window.__reloj.avanzar(dt), 1000 / fps);
      if (grabacion && extra !== 'sin-cuadro') {
        // Un respiro real para que la tarjeta gráfica presente el cuadro antes de capturarlo.
        await pagina.waitForTimeout(8);
        await pagina.screenshot({
          path: join(grabacion.carpeta, `c${String(grabacion.n++).padStart(5, '0')}.jpg`),
          type: 'jpeg',
          quality: 90,
        });
      }
    }
  } else if (verbo === 'traza') {
    // `traza:on` empieza a anotar la cámara en cada cuadro; `traza:guardar:<nombre>` la guarda (ver `TrazaCamara.tsx`).
    if (resto[0] === 'on') await pagina.evaluate(() => (window.__btTraza = { muestras: [] }));
    else {
      const t = await pagina.evaluate(() => window.__btTraza ?? null);
      const archivo = join(salida, `${prefijo}-${resto[1]}-traza.json`);
      writeFileSync(archivo, JSON.stringify(t));
      console.log('traza', archivo, t ? `${t.muestras.length} cuadros` : 'sin datos');
    }
  } else if (verbo === 'tira') {
    // Con el reloj fijo (`reloj:fijar`): un cuadro en cada instante de la lista (ms desde que empieza el paso), avanzando el reloj de 33 en 33 ms
    // entre uno y otro, para ver el movimiento a tiempos exactos. `tira:<nombre>:0,150,300,...`
    const [nombre, lista] = resto;
    await pagina.waitForTimeout(350); // deja que React asiente la orden de cámara antes de contar el tiempo
    await pagina.evaluate(() => window.__reloj.avanzar(1));
    let t = 1;
    const tiempos = lista.split(',').map(Number);
    for (const [i, objetivo] of tiempos.entries()) {
      while (t < objetivo) {
        const dt = Math.min(1000 / 30, objetivo - t);
        await pagina.evaluate((d) => window.__reloj.avanzar(d), dt);
        t += dt;
      }
      await pagina.waitForTimeout(40);
      const archivo = join(
        salida,
        `${prefijo}-${nombre}-${String(i).padStart(2, '0')}-${objetivo}ms.png`
      );
      await pagina.screenshot({ path: archivo });
      console.log('foto', archivo);
    }
  } else if (verbo === 'parar') {
    const mp4 = join(salida, `${prefijo}-${grabacion.nombre}.mp4`);
    const r = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        String(grabacion.fps),
        '-i',
        join(grabacion.carpeta, 'c%05d.jpg'),
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '17',
        '-preset',
        'slow',
        '-movflags',
        '+faststart',
        mp4,
      ],
      { encoding: 'utf8' }
    );
    console.log('video', mp4, `${grabacion.n} cuadros`, r.status === 0 ? 'ok' : r.stderr);
    rmSync(grabacion.carpeta, { recursive: true, force: true });
    grabacion = null;
  } else if (verbo === 'video') {
    // Cuadros sueltos (JPEG) mientras pasa lo que ya se pidió; se juntan con ffmpeg a la velocidad con que salieron.
    const [nombre, ms, fps = '10'] = resto;
    const carpeta = join(salida, `.cuadros-${nombre}`);
    rmSync(carpeta, { recursive: true, force: true });
    mkdirSync(carpeta, { recursive: true });
    const lista = [];
    const inicio = Date.now();
    let i = 0;
    while (Date.now() - inicio < Number(ms)) {
      const t = Date.now() - inicio;
      const f = join(carpeta, `c${String(i).padStart(5, '0')}.jpg`);
      await pagina.screenshot({ path: f, type: 'jpeg', quality: 88 });
      lista.push({ f, t });
      i += 1;
      const espera = 1000 / Number(fps) - (Date.now() - inicio - t);
      if (espera > 0) await pagina.waitForTimeout(espera);
    }
    const txt = lista
      .map((c, k) => {
        const dur = ((lista[k + 1]?.t ?? c.t + 100) - c.t) / 1000;
        return `file '${c.f.replace(/\\/g, '/')}'\nduration ${dur.toFixed(3)}`;
      })
      .join('\n');
    writeFileSync(
      join(carpeta, 'lista.txt'),
      txt + `\nfile '${lista[lista.length - 1].f.replace(/\\/g, '/')}'\n`
    );
    const mp4 = join(salida, `${prefijo}-${nombre}.mp4`);
    const r = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        join(carpeta, 'lista.txt'),
        '-vf',
        'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '20',
        mp4,
      ],
      { encoding: 'utf8' }
    );
    console.log('video', mp4, `${lista.length} cuadros`, r.status === 0 ? 'ok' : r.stderr);
    rmSync(carpeta, { recursive: true, force: true });
  } else console.log('paso desconocido:', paso);
}

if (args.includes('--eventos')) {
  const todos = await pagina.evaluate(() =>
    window.__btEventos
      .filter((e) => ['listo', 'primerCuadro', 'calidad', 'error'].includes(e.tipo))
      .map((e) => JSON.stringify(e).slice(0, 260))
  );
  console.log(todos.join('\n'));
}
const eventos = await pagina.evaluate(() => window.__btEventos.map((e) => e.tipo));
console.log('eventos:', [...new Set(eventos)].join(' '));
if (consola.length) console.log('consola:\n' + consola.slice(0, 12).join('\n'));
await navegador.close();
srv.cerrar();
