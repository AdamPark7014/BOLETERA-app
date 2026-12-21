/*
 * Visor 3D del recinto dentro de la app (Android e iOS).
 *
 * Monta el MISMO visor de la web (`packages/venue-3d`, `Venue3DViewer`) a pantalla completa y sin las barras de la
 * web (`chrome={false}`): los controles son nativos y viven en la app. Todo se maneja con `window.btVisor` y todo lo
 * que pasa vuelve a la app como eventos (ver `nativo.ts` y `tipos.ts`). Sin red: ni fuentes, ni mapas de entorno, ni
 * texturas se descargan; la letra de los rótulos (troika) va incrustada.
 */
// El diagnóstico va primero: envuelve `getContext` y el dibujo antes de que three.js los use.
import { dibujosHechos } from './diagnostico';
import { Component, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Venue3DViewer, findAvailableNeighbor } from '@boletera/venue-3d';
import { configureTextBuilder } from 'troika-three-text';
import fuenteRotulos from '../fuentes/Archivo-SemiBold-latin.ttf';
import './pagina.css';
import { preparar, type Preparado } from './datos';
import { emitir } from './nativo';
import {
  VERSION_PUENTE,
  type Calidad,
  type Capa,
  type DatosVisor,
  type Modo,
  type Paleta,
  type Tema,
} from './tipos';

// Rótulos 3D («Escenario», «SALIDA», precios): letra propia, sin ir a la CDN que troika usa por omisión.
// `useWorker: false`: troika arma las letras en un worker creado desde un blob y para eso serializa funciones con `toString()`; con el
// código minificado el worker falla («Worker module function was called but `init` did not return a callable function», visto en
// la corrida de capturas de iPhone) y ningún rótulo se dibuja. En el hilo principal no hay serialización y son pocos textos.
configureTextBuilder({ defaultFontURL: fuenteRotulos, sdfGlyphSize: 32, useWorker: false });

type NivelWeb = 'low' | 'medium' | 'high';
const NIVEL: Record<Calidad, NivelWeb> = { baja: 'low', media: 'medium', alta: 'high' };

interface Estado {
  datos: DatosVisor | null;
  preparado: Preparado | null;
  tema: Tema;
  calidad: Calidad;
  modo: Modo;
  asientoId: string | null;
  capa: Capa;
  paleta: Paleta;
  seleccion: string[];
  zonaResaltada: string | null;
  moneda: string;
  /** Sube con cada «recentrar»: remonta el visor y la cámara vuelve a su encuadre inicial. */
  generacion: number;
  fallo: string | null;
}

let estado: Estado = {
  datos: null,
  preparado: null,
  tema: 'noche',
  calidad: 'media',
  modo: 'orbit',
  asientoId: null,
  capa: 'off',
  paleta: 'oro',
  seleccion: [],
  zonaResaltada: null,
  moneda: 'MXN',
  generacion: 0,
  fallo: null,
};
const oyentes = new Set<() => void>();
const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => oyentes.delete(f);
};
const leer = () => estado;
function poner(parcial: Partial<Estado>): void {
  estado = { ...estado, ...parcial };
  oyentes.forEach((f) => f());
}

let inicio = 0;
/** Calidad con la que cargó el visor: si el teléfono no da los cuadros, se baja un nivel y se avisa a la app. */
const SIGUIENTE_MAS_BAJA: Record<Calidad, Calidad | null> = {
  alta: 'media',
  media: 'baja',
  baja: null,
};

function cargar(datos: DatosVisor): void {
  inicio = performance.now();
  try {
    const paleta = datos.paleta ?? estado.paleta;
    const zonaResaltada = datos.zonaResaltada ?? null;
    const preparado = preparar(datos, paleta, zonaResaltada);
    const modo = datos.modo ?? 'orbit';
    const seleccion = datos.seleccion ?? [];
    poner({
      datos,
      preparado,
      tema: datos.tema ?? estado.tema,
      calidad: datos.calidad ?? estado.calidad,
      modo,
      asientoId:
        modo === 'seat' ? (datos.asientoId ?? seleccion[seleccion.length - 1] ?? null) : null,
      capa: datos.capa ?? 'off',
      paleta,
      seleccion,
      zonaResaltada,
      moneda: datos.moneda ?? 'MXN',
      generacion: estado.generacion + 1,
      fallo: null,
    });
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    poner({ fallo: mensaje });
    emitir({ tipo: 'error', codigo: 'datos', mensaje });
  }
}

function aplicarTema(tema: Tema): void {
  document.documentElement.dataset.tema = tema;
}

/** Con otra zona resaltada o paleta nueva hay que recolorear los asientos: se vuelve a preparar con lo mismo. */
function reprepararConLoDeAhora(parcial: Partial<Estado>): void {
  if (!estado.datos) {
    poner(parcial);
    return;
  }
  const paleta = parcial.paleta ?? estado.paleta;
  const zona = parcial.zonaResaltada === undefined ? estado.zonaResaltada : parcial.zonaResaltada;
  try {
    poner({ ...parcial, preparado: preparar(estado.datos, paleta, zona) });
  } catch (e) {
    emitir({ tipo: 'error', codigo: 'datos', mensaje: e instanceof Error ? e.message : String(e) });
  }
}

export interface BtVisor {
  version: string;
  cargar(datos: DatosVisor): void;
  cargarJson(texto: string): void;
  modo(modo: Modo, asientoId?: string | null): void;
  resaltarZona(id: string | null): void;
  calidad(calidad: Calidad): void;
  tema(tema: Tema): void;
  capa(capa: Capa): void;
  paleta(paleta: Paleta): void;
  seleccion(ids: string[]): void;
  recentrar(): void;
  /** En la vista desde el asiento: voltea hacia atrás (el mismo botón de la web, ya sin su barra). */
  mirarAtras(): void;
  /**
   * El id del asiento LIBRE más cercano al de ahora en su fila (`paso` −1 anterior, +1 siguiente), saltando lo vendido, apartado o
   * bloqueado; `null` si ya no hay de ese lado. `desde` (opcional): otro asiento de partida (por omisión, el de «Desde tu asiento»).
   * No mueve nada: solo contesta. Los asientos que la persona ya eligió cuentan como libres.
   */
  vecinoDisponible(paso: number, desde?: string | null): string | null;
  /** Pasa la vista «Desde tu asiento» al vecino libre de `paso` (ver `vecinoDisponible`). `true` si se movió; con `false` no pasa nada. */
  irAlVecino(paso: number): boolean;
}

/** Contesta qué asientos libres tiene al lado `id` (lo que la app necesita para encender o apagar sus dos botones). */
function vecinosDe(id: string): { anterior: string | null; siguiente: string | null } {
  const asientos = estado.preparado?.asientos ?? [];
  return {
    anterior: findAvailableNeighbor(asientos, id, -1, estado.seleccion),
    siguiente: findAvailableNeighbor(asientos, id, 1, estado.seleccion),
  };
}

/** Avisa a la app cuáles son los vecinos libres del asiento desde el que se mira (solo en «Desde tu asiento»). */
function avisarVecinos(): void {
  if (estado.modo !== 'seat' || !estado.asientoId) return;
  emitir({ tipo: 'vecinos', asientoId: estado.asientoId, ...vecinosDe(estado.asientoId) });
}

const btVisor: BtVisor = {
  version: VERSION_PUENTE,
  cargar,
  cargarJson(texto) {
    try {
      cargar(JSON.parse(texto) as DatosVisor);
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : String(e);
      emitir({ tipo: 'error', codigo: 'json', mensaje });
    }
  },
  modo(modo, asientoId) {
    const id =
      modo === 'seat' ? (asientoId ?? estado.seleccion[estado.seleccion.length - 1] ?? null) : null;
    if (modo === 'seat' && (!id || !estado.preparado?.info.has(id))) {
      emitir({ tipo: 'error', codigo: 'asiento', mensaje: 'Ese asiento no está en el plano.' });
      return;
    }
    poner({ modo, asientoId: id });
    emitir({ tipo: 'modo', modo, asientoId: id });
    avisarVecinos();
  },
  resaltarZona: (id) => reprepararConLoDeAhora({ zonaResaltada: id }),
  calidad(calidad) {
    poner({ calidad });
    emitir({ tipo: 'calidad', calidad, motivo: 'app' });
  },
  tema(tema) {
    aplicarTema(tema);
    poner({ tema });
  },
  capa: (capa) => poner({ capa }),
  paleta: (paleta) => reprepararConLoDeAhora({ paleta }),
  seleccion: (ids) => poner({ seleccion: ids }),
  recentrar: () => poner({ generacion: estado.generacion + 1 }),
  mirarAtras() {
    // El botón «Mirar atrás» del visor sigue en el DOM aunque su barra esté oculta: se le da el mismo toque.
    const boton = document.querySelector<HTMLButtonElement>(
      "[data-chrome='off'] > [role='toolbar'] button"
    );
    boton?.click();
  },
  vecinoDisponible(paso, desde) {
    const id = desde ?? estado.asientoId;
    if (!id || !estado.preparado) return null;
    return findAvailableNeighbor(estado.preparado.asientos, id, paso, estado.seleccion);
  },
  irAlVecino(paso) {
    const destino = btVisor.vecinoDisponible(paso);
    if (!destino || estado.modo !== 'seat') {
      avisarVecinos();
      return false;
    }
    poner({ asientoId: destino });
    emitir({ tipo: 'modo', modo: 'seat', asientoId: destino });
    avisarVecinos();
    return true;
  },
};

declare global {
  interface Window {
    btVisor: BtVisor;
  }
}
window.btVisor = btVisor;

// ───────────────────────── presentación ─────────────────────────

class Frontera extends Component<{ children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false };
  static getDerivedStateFromError() {
    // Aún con el lienzo en el documento: si el error viene de haberse perdido el contexto WebGL (la memoria gráfica se fue y el
    // código que arma efectos lee atributos del contexto, que ahora son `null`), no es un fallo de la escena: se rearma.
    if (lienzoPerdido()) alPerderseElContexto();
    return { fallo: true };
  }
  componentDidCatch(error: unknown) {
    if (recuperandoContexto) return;
    emitir({
      tipo: 'error',
      codigo: 'render',
      mensaje: error instanceof Error ? error.message : String(error),
    });
  }
  render() {
    return this.state.fallo ? null : this.props.children;
  }
}

/**
 * El alto con el que se arma el lienzo. La raíz va fija a la ventana (`position: fixed; inset: 0`), así que su alto ES el visible;
 * se prefiere a `visualViewport`/`innerHeight`, que en un WKWebView recién creado pueden decir 0 y no avisar al cambiar (el lienzo
 * se quedaba de 0 px: negro). Si todo dice 0 se espera a que la raíz tenga medida (`ResizeObserver`).
 */
function alto(): number {
  const raiz = document.getElementById('raiz')?.clientHeight ?? 0;
  const ventana = window.visualViewport?.height ?? window.innerHeight;
  return Math.round(raiz > 0 ? raiz : ventana);
}

function useAlto(): number {
  return useSyncExternalStore(
    (f) => {
      window.addEventListener('resize', f);
      window.visualViewport?.addEventListener('resize', f);
      const raiz = document.getElementById('raiz');
      const observador = typeof ResizeObserver === 'function' && raiz ? new ResizeObserver(f) : null;
      if (raiz) observador?.observe(raiz);
      return () => {
        window.removeEventListener('resize', f);
        window.visualViewport?.removeEventListener('resize', f);
        observador?.disconnect();
      };
    },
    alto,
    alto
  );
}

/**
 * En el WebView de Android, con el teléfono ya acostado, el primer lienzo a veces se queda en negro (la escena se dibuja bien
 * por dentro, pero la pantalla sale vacía) hasta que el contenedor cambia de tamaño. Un ajuste de 1 px del contenedor, ya con
 * el lienzo caliente, lo despierta; después vuelve a su medida. Es imperceptible y no hace nada si el lienzo ya pintaba bien.
 */
function despertarLienzo(): void {
  const raiz = document.getElementById('raiz');
  if (!raiz) return;
  raiz.style.right = '1px';
  window.setTimeout(() => {
    raiz.style.right = '';
  }, 250);
}

/**
 * El lienzo nace de 300×150 px (el tamaño por omisión de cualquier `<canvas>`) y react-three-fiber lo ajusta en cuanto mide su
 * contenedor. En un WebView recién creado esa primera medida a veces no llega y la escena se queda en 300×150 estirada (borrosa o,
 * con el contexto perdido, en negro). Si el lienzo sigue en 300×150 con su contenedor de otro tamaño, se le da el mismo empujón de 1 px
 * que `despertarLienzo` (hace que el contenedor se vuelva a medir) y se avisa en el diagnóstico. Hasta tres intentos.
 */
function curarLienzoSinMedir(): void {
  let sospechas = 0;
  let intentos = 0;
  const id = window.setInterval(() => {
    const c = document.querySelector('canvas');
    if (!c || document.visibilityState !== 'visible') return;
    const sinMedir =
      c.width === 300 && c.height === 150 && c.clientWidth > 0 && (c.clientWidth !== 300 || c.clientHeight !== 150);
    if (!sinMedir) {
      sospechas = 0;
      return;
    }
    sospechas += 1;
    if (sospechas < 2) return;
    sospechas = 0;
    intentos += 1;
    emitir({
      tipo: 'diagnostico',
      texto: `el lienzo sigue en 300x150 px con ${c.clientWidth}x${c.clientHeight} css: se vuelve a medir (intento ${intentos})`,
    });
    window.dispatchEvent(new Event('resize'));
    despertarLienzo();
    if (intentos >= 3) window.clearInterval(id);
  }, 1000);
}

/** Avisa `listo` cuando el lienzo ya pintó sus primeros cuadros y cuida los cuadros por segundo. */
function useVigilante(generacion: number, hayDatos: boolean): void {
  useEffect(() => {
    if (!hayDatos) return;
    let vivo = true;
    let fase: 'lienzo' | 'calentando' | 'midiendo' = 'lienzo';
    let cuadros = 0;
    let t0 = 0;
    const limite = performance.now() + 15000;
    const paso = (t: number) => {
      if (!vivo) return;
      if (fase === 'lienzo') {
        if (document.querySelector('canvas')) {
          fase = 'calentando';
        } else if (t > limite) {
          emitir({ tipo: 'error', codigo: 'tiempo', mensaje: 'El visor 3D no arrancó a tiempo.' });
          return;
        }
      } else if (fase === 'calentando') {
        cuadros += 1;
        if (cuadros >= 3) {
          despertarLienzo();
          window.setTimeout(despertarLienzo, 1500);
          emitir({
            tipo: 'listo',
            asientos: estado.preparado?.asientos.length ?? 0,
            zonas: estado.preparado?.zonasCantidad ?? 0,
            calidad: estado.calidad,
            ms: Math.round(performance.now() - inicio),
          });
          fase = 'midiendo';
          cuadros = 0;
          t0 = t;
        }
      } else {
        cuadros += 1;
        if (document.visibilityState !== 'visible') {
          // En segundo plano los cuadros se frenan solos: eso no es un teléfono lento.
          t0 = t;
          cuadros = 0;
        } else if (t - t0 > 2500) {
          // Dos segundos y medio tras el primer cuadro: menos de 24 cuadros/s → un nivel más baja.
          const fps = (cuadros * 1000) / (t - t0);
          const menor = SIGUIENTE_MAS_BAJA[estado.calidad];
          if (fps < 24 && menor) {
            poner({ calidad: menor });
            emitir({ tipo: 'calidad', calidad: menor, motivo: 'automatica' });
          }
          return;
        }
      }
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
    return () => {
      vivo = false;
    };
  }, [generacion, hayDatos]);
}

function Visor() {
  const e = useSyncExternalStore(suscribir, leer, leer);
  const altoPx = useAlto();
  useVigilante(e.generacion, Boolean(e.preparado));
  const p = e.preparado;

  useEffect(() => aplicarTema(e.tema), [e.tema]);

  // En «desde mi asiento» el asiento va al final de lo elegido: el visor mira desde el último.
  const elegidos = useMemo(() => {
    if (e.modo === 'seat' && e.asientoId)
      return [...e.seleccion.filter((id) => id !== e.asientoId), e.asientoId];
    return e.seleccion;
  }, [e.modo, e.asientoId, e.seleccion]);

  if (!p) return null;

  const venue = p.mapa.venue;
  const alAsiento = (id: string) => {
    const i = p.info.get(id);
    if (!i) return;
    const ya = estado.seleccion.includes(id);
    const seleccion = ya ? estado.seleccion.filter((x) => x !== id) : [...estado.seleccion, id];
    poner({ seleccion });
    emitir({
      tipo: 'asientoTocado',
      id,
      etiqueta: i.etiqueta,
      fila: i.fila,
      zonaId: i.zonaId,
      zona: i.zona,
      precio: i.precio,
      seleccionado: !ya,
    });
  };

  return (
    // `key`: tras un rearmado (contexto perdido) la frontera vuelve a intentarlo con la escena nueva.
    <Frontera key={e.generacion}>
      <Venue3DViewer
        // Cambiar de «orbit» a «seat» remonta el visor: cámara y teclas de asiento arrancan limpias.
        key={`${e.generacion}-${e.modo}`}
        mode={e.modo}
        chrome={false}
        phoneFraming
        height={altoPx}
        currency={e.moneda}
        quality={NIVEL[e.calidad]}
        seats={p.asientos}
        selectedIds={elegidos}
        onToggleSeat={e.modo === 'orbit' ? alAsiento : undefined}
        onPickGaZone={(z) =>
          emitir({ tipo: 'zonaTocada', id: z.id, nombre: z.name, origen: 'pista' })
        }
        stage={venue?.stage}
        aisles={venue?.aisles}
        obstacles={venue?.obstacles}
        stairs={venue?.stairs}
        exits={venue?.exits}
        furniture={venue?.furniture}
        focusPoints={venue?.focusPoints}
        levels={venue?.levels}
        mapData={p.mapa}
        gaZones={p.pistas}
        heatMode={e.capa}
      />
    </Frontera>
  );
}

// ───────────────────────── arranque ─────────────────────────

function hayWebGL(): string | null {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (!gl) return 'Este teléfono no ofrece WebGL.';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'WebGL no disponible.';
  }
}

/**
 * Contexto WebGL perdido (poca memoria, el proceso gráfico se reinició, la app estuvo en segundo plano). Antes la página avisaba
 * `contexto-perdido` al instante y la app caía al plano. Ahora se intenta recuperar la escena:
 *   1. si el sistema devuelve el contexto solo (`webglcontextrestored`), el visor sigue y baja un nivel de calidad;
 *   2. si no vuelve en `ESPERA_REARMAR_MS`, la escena se arma de nuevo (lienzo nuevo = contexto nuevo) con un nivel menos de calidad;
 *   3. si pasado `ESPERA_RENDIRSE_MS` sigue sin dibujar, SÍ se avisa `contexto-perdido` y la app cae al plano.
 * Solo cuenta el lienzo de la escena: la sonda del arranque y los lienzos con que troika arma letras no están en el documento.
 */
const ESPERA_REARMAR_MS = 1200;
const ESPERA_RENDIRSE_MS = 4500;
/** Pérdidas seguidas que se intentan recuperar antes de rendirse (un teléfono sin memoria las repetiría sin fin). */
const MAX_PERDIDAS = 3;
let perdidas = 0;
let recuperandoContexto = false;
let plazoRearmar: number | undefined;
let plazoRendirse: number | undefined;

/** ¿Algún lienzo de la escena (los que están en el documento) tiene el contexto perdido ahora mismo? */
function lienzoPerdido(): boolean {
  return Array.from(document.querySelectorAll('canvas')).some((c) => {
    try {
      const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
      return gl ? gl.isContextLost() : false;
    } catch {
      return false;
    }
  });
}

function bajarCalidadPorMemoria(): void {
  const menor = SIGUIENTE_MAS_BAJA[estado.calidad];
  if (!menor) return;
  poner({ calidad: menor });
  emitir({ tipo: 'calidad', calidad: menor, motivo: 'automatica' });
}

function alPerderseElContexto(): void {
  if (recuperandoContexto) return;
  recuperandoContexto = true;
  perdidas += 1;
  if (perdidas > MAX_PERDIDAS) {
    emitir({
      tipo: 'error',
      codigo: 'contexto-perdido',
      mensaje: 'El teléfono liberó la memoria gráfica varias veces.',
    });
    return;
  }
  const dibujosAntes = dibujosHechos();
  window.clearTimeout(plazoRearmar);
  window.clearTimeout(plazoRendirse);
  plazoRearmar = window.setTimeout(() => {
    if (!recuperandoContexto) return;
    const menor = SIGUIENTE_MAS_BAJA[estado.calidad];
    poner({ generacion: estado.generacion + 1, ...(menor ? { calidad: menor } : {}) });
    if (menor) emitir({ tipo: 'calidad', calidad: menor, motivo: 'automatica' });
  }, ESPERA_REARMAR_MS);
  plazoRendirse = window.setTimeout(() => {
    if (!recuperandoContexto) return;
    if (!lienzoPerdido() && dibujosHechos() > dibujosAntes + 30) {
      recuperandoContexto = false;
      return;
    }
    emitir({
      tipo: 'error',
      codigo: 'contexto-perdido',
      mensaje: 'El teléfono liberó la memoria gráfica.',
    });
  }, ESPERA_RENDIRSE_MS);
}

document.addEventListener(
  'webglcontextlost',
  (ev) => {
    ev.preventDefault();
    alPerderseElContexto();
  },
  true
);
document.addEventListener(
  'webglcontextrestored',
  () => {
    if (!recuperandoContexto) return;
    window.clearTimeout(plazoRearmar);
    window.clearTimeout(plazoRendirse);
    recuperandoContexto = false;
    bajarCalidadPorMemoria();
  },
  true
);
window.addEventListener('error', (ev) => {
  emitir({ tipo: 'error', codigo: 'js', mensaje: String(ev.message || 'Error en la página') });
});
window.addEventListener('unhandledrejection', (ev) => {
  const r = ev.reason as { message?: string } | undefined;
  emitir({ tipo: 'error', codigo: 'promesa', mensaje: r?.message ?? String(ev.reason) });
});

curarLienzoSinMedir();
const motivo = hayWebGL();
if (motivo) {
  emitir({ tipo: 'sinWebGL', motivo });
} else {
  const raiz = document.getElementById('raiz');
  if (raiz) createRoot(raiz).render(<Visor />);
}
emitir({ tipo: 'puente', version: VERSION_PUENTE });
