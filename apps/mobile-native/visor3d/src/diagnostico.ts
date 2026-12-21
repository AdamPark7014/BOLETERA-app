/*
 * Diagnóstico del visor móvil: qué pasó de verdad con el lienzo 3D, dicho a la app como texto.
 *
 * Contexto: en iPhone el visor avisaba «listo» y la persona veía un rectángulo negro. Esto mide lo que importa (¿se creó el
 * contexto WebGL?, ¿se perdió?, ¿el lienzo mide algo?, ¿hubo llamadas de dibujo?, ¿el lienzo tiene píxeles con luz?, ¿falló algún
 * archivo o script?) y lo manda como eventos `diagnostico` (un renglón de texto cada uno), `primerCuadro` y, si pasa el tiempo sin
 * imagen, un `error` de los que tiran el visor (la app cae al plano). No cambia la escena ni la pinta: solo mira.
 *
 * Se importa PRIMERO en `main.tsx`: envuelve `getContext` y las llamadas de dibujo antes de que three.js las use.
 */
import { emitir } from './nativo';
import {
  contarPintados,
  esCuadroDeMuestra,
  lienzoSinContextoDefinitivo,
  MINIMO_PINTADOS,
  muestraConImagen,
  veredicto,
  type Vigilancia,
} from './diagnostico-reglas';

const MAX_RENGLONES = 70;
let renglones = 0;

function linea(texto: string): void {
  if (renglones >= MAX_RENGLONES) return;
  renglones += 1;
  emitir({ tipo: 'diagnostico', texto: texto.slice(0, 400) });
}

const medida: Vigilancia = {
  segundos: 0,
  dibujos: 0,
  imagenes: 0,
  vacios: 0,
  ancho: 0,
  alto: 0,
  contextoFallido: false,
};
let cuadros = 0;
let primerCuadroDicho = false;
/** Cuántas veces se ha dicho `primerCuadro` (campo `n` del aviso): la app compara con el último que vio. */
let primerCuadroN = 0;
/** Tras rearmar, los próximos cuadros se miran todos (la muestra normal es de potencias de dos: el siguiente podría tardar segundos). */
let muestrasForzadas = 0;
let veredictoDado = false;
let lienzoMirado: HTMLCanvasElement | null = null;
let contextoMirado: ContextoGl | null = null;
let microtareaPendiente = false;
let contextosSueltos = 0;
let escritorio: CanvasRenderingContext2D | null = null;

type ContextoGl = WebGLRenderingContext | WebGL2RenderingContext;

function tamanoDe(c: HTMLCanvasElement | null): string {
  if (!c) return 'sin lienzo';
  return `${c.clientWidth}x${c.clientHeight} css, ${c.width}x${c.height} px`;
}

/** Las dos formas de mirar el lienzo: `drawImage` a un lienzo 2D y, si esa no ve nada, `readPixels` directo del búfer de WebGL. */
interface Lectura {
  texto: string;
  conImagen: boolean;
}

/** Copia el lienzo a uno 2D chico y cuenta píxeles con luz. */
function porDrawImage(c: HTMLCanvasElement): Lectura {
  try {
    const lado = 48;
    if (!escritorio) {
      const aux = document.createElement('canvas');
      aux.width = lado;
      aux.height = lado;
      escritorio = aux.getContext('2d', { willReadFrequently: true });
    }
    if (!escritorio) return { texto: 'drawImage: sin lienzo 2D', conImagen: false };
    escritorio.clearRect(0, 0, lado, lado);
    escritorio.drawImage(c, 0, 0, lado, lado);
    const p = contarPintados(escritorio.getImageData(0, 0, lado, lado).data);
    return {
      texto: `drawImage ${p.pintados}/${p.total} con luz, máx ${p.maximo}`,
      conImagen: muestraConImagen(p),
    };
  } catch (e) {
    return {
      texto: `drawImage falló: ${e instanceof Error ? e.message : String(e)}`,
      conImagen: false,
    };
  }
}

/**
 * Lee siete renglones del búfer de pantalla de WebGL. Es la medida de respaldo (no depende de cómo el navegador copie un lienzo
 * WebGL a uno 2D): así un navegador que «ve» negro con `drawImage` no manda al plano a un 3D que sí dibuja. Se ata el búfer de
 * pantalla solo para leer y se deja como estaba (three.js guarda qué búfer tiene atado).
 */
function porReadPixels(gl: ContextoGl): Lectura {
  try {
    const ancho = gl.drawingBufferWidth;
    const alto = gl.drawingBufferHeight;
    if (ancho <= 0 || alto <= 0)
      return { texto: `readPixels: búfer ${ancho}x${alto}`, conImagen: false };
    const esGl2 =
      typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const objetivo = esGl2 ? gl.READ_FRAMEBUFFER : gl.FRAMEBUFFER;
    const atado = gl.getParameter(
      esGl2 ? gl.READ_FRAMEBUFFER_BINDING : gl.FRAMEBUFFER_BINDING
    ) as WebGLFramebuffer | null;
    let pintados = 0;
    let maximo = 0;
    gl.bindFramebuffer(objetivo, null);
    try {
      const renglon = new Uint8Array(ancho * 4);
      for (let k = 1; k <= 7; k++) {
        gl.readPixels(
          0,
          Math.min(alto - 1, Math.floor((alto * k) / 8)),
          ancho,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          renglon
        );
        const p = contarPintados(renglon);
        pintados += p.pintados;
        maximo = Math.max(maximo, p.maximo);
      }
    } finally {
      gl.bindFramebuffer(objetivo, atado);
      gl.getError();
    }
    return {
      texto: `readPixels ${pintados} con luz, máx ${maximo}`,
      conImagen: pintados >= MINIMO_PINTADOS,
    };
  } catch (e) {
    return {
      texto: `readPixels falló: ${e instanceof Error ? e.message : String(e)}`,
      conImagen: false,
    };
  }
}

/** Los píxeles del lienzo, mirados en la misma tarea en que se dibujó (después el búfer se presenta y se borra). */
function mirarPixeles(c: HTMLCanvasElement, gl: ContextoGl): Lectura {
  const a = porDrawImage(c);
  if (a.conImagen) return a;
  const b = porReadPixels(gl);
  return { texto: `${a.texto}; ${b.texto}`, conImagen: b.conImagen };
}

/** Se llama al terminar la tarea que dibujó (microtarea): ahí el cuadro ya está completo y todavía no se presentó. */
function alTerminarCuadro(): void {
  microtareaPendiente = false;
  const c = lienzoMirado;
  const gl = contextoMirado;
  if (!c || !gl || !c.isConnected) return;
  cuadros += 1;
  if (muestrasForzadas <= 0 && !esCuadroDeMuestra(cuadros)) return;
  if (muestrasForzadas > 0) muestrasForzadas -= 1;
  const r = mirarPixeles(c, gl);
  if (r.conImagen) {
    medida.imagenes += 1;
    if (!primerCuadroDicho) {
      primerCuadroDicho = true;
      muestrasForzadas = 0;
      primerCuadroN += 1;
      const detalle = `cuadro ${cuadros}, ${tamanoDe(c)}, ${r.texto}`;
      linea(`primer cuadro con imagen: ${detalle}`);
      emitir({
        tipo: 'primerCuadro',
        ms: Math.round(performance.now()),
        detalle,
        n: primerCuadroN,
      });
    }
  } else {
    medida.vacios += 1;
    linea(`cuadro ${cuadros} VACÍO: ${tamanoDe(c)}, ${r.texto}`);
  }
}

/** Dibujos hechos sobre un contexto que NO estaba perdido (los de un contexto perdido Chrome los ignora, pero igual pasan por aquí). */
let dibujosSanosN = 0;

function envolverDibujo(proto: Record<string, unknown>, nombre: string): void {
  const original = proto[nombre];
  if (typeof original !== 'function') return;
  proto[nombre] = function (this: ContextoGl, ...args: unknown[]) {
    const c = this.canvas as HTMLCanvasElement | OffscreenCanvas | undefined;
    // Solo el lienzo de la página: el que usa troika para armar letras no está en el documento.
    if (c instanceof HTMLCanvasElement && c.isConnected) {
      medida.dibujos += 1;
      if (!this.isContextLost()) dibujosSanosN += 1;
      lienzoMirado = c;
      contextoMirado = this;
      if (!microtareaPendiente) {
        microtareaPendiente = true;
        queueMicrotask(alTerminarCuadro);
      }
    }
    return (original as (...a: unknown[]) => unknown).apply(this, args);
  };
}

/**
 * Vuelve a esperar un cuadro con imagen y lo avisará otra vez (`primerCuadro` con `n` mayor). Se llama cuando el lienzo es otro
 * (carga de datos, relevo de calidad o de nivel, recuperación tras perder el contexto) o cuando la página vuelve a verse.
 */
export function rearmarPrimerCuadro(): void {
  primerCuadroDicho = false;
  lienzoMirado = null;
  muestrasForzadas = 6;
}

/** Llamadas de dibujo hechas al lienzo de la página (las del que no está en el documento no cuentan). */
export function dibujosHechos(): number {
  return medida.dibujos;
}

/** Llamadas de dibujo hechas al lienzo de la página con el contexto VIVO: lo único que prueba que la escena de verdad dibuja. */
export function dibujosSanos(): number {
  return dibujosSanosN;
}

/** ¿Alguna vez se vio una imagen en el lienzo? (si no, el lienzo es negro). */
export function seVioImagen(): boolean {
  return medida.imagenes > 0;
}

const contextosConocidos = new WeakMap<HTMLCanvasElement, ContextoGl>();
/** Lienzos a los que el sistema negó el contexto (`getContext` devolvió `null`). */
const contextosNegados = new WeakSet<HTMLCanvasElement>();
/** Segundos visibles seguidos en que el lienzo de la página no tiene contexto y se lo negaron. */
let sinContextoSeg = 0;

/**
 * El contexto que ya tiene un lienzo, sin pedirlo: `canvas.getContext(...)` en un lienzo que aún no lo tiene LO CREA (con atributos por
 * omisión, distintos de los de la escena), así que el vigilante no debe usarlo para «mirar».
 */
export function contextoConocido(c: HTMLCanvasElement): ContextoGl | null {
  return contextosConocidos.get(c) ?? null;
}

const observados = new WeakSet<HTMLCanvasElement>();

function observarContexto(c: HTMLCanvasElement, tipo: string, gl: unknown): void {
  if (gl) contextosConocidos.set(c, gl as ContextoGl);
  // `getContext` se vuelve a llamar sobre el mismo lienzo (devuelve el mismo contexto): no se repite el aviso ni los oyentes.
  if (gl && observados.has(c)) return;
  if (gl) observados.add(c);
  if (!gl) {
    contextosNegados.add(c);
    medida.contextoFallido = true;
    linea(`getContext('${tipo}') devolvió null (${tamanoDe(c)})`);
    return;
  }
  // Los lienzos sueltos (troika arma letras en uno por cada tanda) no son la escena: solo se anotan los dos primeros.
  if (!c.isConnected) {
    contextosSueltos += 1;
    if (contextosSueltos > 2) return;
  }
  linea(`contexto ${tipo} creado (${tamanoDe(c)})${c.isConnected ? '' : ' [suelto]'}`);
  c.addEventListener('webglcontextcreationerror', (ev) => {
    medida.contextoFallido = true;
    linea(`webglcontextcreationerror: ${(ev as WebGLContextEvent).statusMessage || 'sin detalle'}`);
  });
  // «escena» = el lienzo de la página; «suelto» = la sonda del arranque o un lienzo de letras (su pérdida no es la de la escena).
  const quien = (): string => (c.isConnected ? 'escena' : 'suelto');
  c.addEventListener('webglcontextlost', () => linea(`webglcontextlost (${quien()})`));
  c.addEventListener('webglcontextrestored', () => linea(`webglcontextrestored (${quien()})`));
}

function envolverGetContext(): void {
  const proto = HTMLCanvasElement.prototype as unknown as {
    getContext: (this: HTMLCanvasElement, tipo: string, ...resto: unknown[]) => unknown;
  };
  const original = proto.getContext;
  proto.getContext = function (this: HTMLCanvasElement, tipo: string, ...resto: unknown[]) {
    const gl = original.call(this, tipo, ...resto);
    if (tipo === 'webgl' || tipo === 'webgl2' || tipo === 'experimental-webgl') {
      observarContexto(this, tipo, gl);
    }
    return gl;
  };
}

function instalar(): void {
  envolverGetContext();
  for (const clase of [WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!clase) continue;
    const proto = clase.prototype as unknown as Record<string, unknown>;
    for (const f of [
      'drawElements',
      'drawArrays',
      'drawElementsInstanced',
      'drawArraysInstanced',
      'drawRangeElements',
    ])
      envolverDibujo(proto, f);
  }

  // Un script o una hoja de estilos que no cargó (los errores de recursos no suben por el árbol: solo se ven en la captura).
  window.addEventListener(
    'error',
    (ev) => {
      const t = ev.target as (HTMLElement & { src?: string; href?: string }) | Window | null;
      if (t && t !== window && 'tagName' in t) {
        linea(`no cargó <${t.tagName.toLowerCase()}> ${t.src || t.href || ''}`);
      } else if (ev.message) {
        linea(`error de JS: ${ev.message} (${ev.filename || '?'}:${ev.lineno || 0})`);
      }
    },
    true
  );

  const t0 = performance.now();
  let primerLienzoEn = -1;
  const informes = new Set([1, 3, 6, 10]);
  window.setInterval(() => {
    const c = document.querySelector('canvas');
    if (!c) return;
    if (primerLienzoEn < 0) {
      primerLienzoEn = Math.round(performance.now() - t0);
      linea(`el lienzo apareció a los ${primerLienzoEn} ms`);
    }
    // Solo cuenta el tiempo con la página visible: en segundo plano los cuadros se frenan y eso no es un lienzo negro.
    if (document.visibilityState === 'visible') medida.segundos += 1;
    medida.ancho = c.clientWidth;
    medida.alto = c.clientHeight;
    if (informes.has(medida.segundos)) {
      const raiz = document.getElementById('raiz');
      linea(
        `t=${medida.segundos}s ventana ${window.innerWidth}x${window.innerHeight}, visual ${Math.round(window.visualViewport?.height ?? 0)}, ` +
          `raíz ${raiz?.clientWidth ?? 0}x${raiz?.clientHeight ?? 0}, lienzo ${tamanoDe(c)}, dibujos ${medida.dibujos}, ` +
          `con imagen ${medida.imagenes}, vacíos ${medida.vacios}, dpr ${window.devicePixelRatio}`
      );
    }
    // Un lienzo que se rearmó y nació sin contexto (el teléfono ya no da memoria gráfica) no lo cubre `veredicto` si antes hubo imágenes.
    const negado = !contextosConocidos.has(c) && contextosNegados.has(c);
    if (document.visibilityState === 'visible') sinContextoSeg = negado ? sinContextoSeg + 1 : 0;
    if (
      !veredictoDado &&
      lienzoSinContextoDefinitivo({
        sinContexto: !contextosConocidos.has(c),
        contextoNegado: contextosNegados.has(c),
        segundosSeguidos: sinContextoSeg,
      })
    ) {
      veredictoDado = true;
      linea('veredicto: contexto-no-creado (el lienzo rearmado no consiguió contexto)');
      emitir({
        tipo: 'error',
        codigo: 'contexto-no-creado',
        mensaje: 'El teléfono no pudo crear el lienzo 3D.',
      });
    }
    if (veredictoDado) return;
    const v = veredicto(medida);
    if (v) {
      veredictoDado = true;
      linea(`veredicto: ${v.codigo}`);
      emitir({ tipo: 'error', codigo: v.codigo, mensaje: v.mensaje });
    }
  }, 1000);

  linea(
    `página abierta: ${window.innerWidth}x${window.innerHeight}, dpr ${window.devicePixelRatio}, ` +
      `visibilidad ${document.visibilityState}`
  );
}

instalar();
