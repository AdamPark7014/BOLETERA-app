/*
 * Visor 3D del recinto dentro de la app (Android e iOS).
 *
 * Monta el MISMO visor de la web (`packages/venue-3d`, `Venue3DViewer`) a pantalla completa y sin las barras de la
 * web (`chrome={false}`): los controles son nativos y viven en la app. Todo se maneja con `window.btVisor` y todo lo
 * que pasa vuelve a la app como eventos (ver `nativo.ts` y `tipos.ts`). Sin red: ni fuentes, ni mapas de entorno, ni
 * texturas se descargan; la letra de los rótulos (troika) va incrustada.
 */
// El diagnóstico va primero: envuelve `getContext` y el dibujo antes de que three.js los use.
import { contextoConocido, dibujosSanos, rearmarPrimerCuadro, seVioImagen } from './diagnostico';
import { lienzoNegroSinMedir, recuperacionTerminada } from './diagnostico-reglas';
import { motivoGpuDebil, perfilDe, type PerfilGpu } from './gpu';
import { Component, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  DEFAULT_FLIGHT_MS,
  SCENE_THEME_NIGHT,
  SEAT_FLIGHT_MS,
  Venue3DViewer,
  findAvailableNeighbor,
  type Venue3DCameraCommand,
  type Venue3DSceneTheme,
  configurarFuenteRotulos,
} from '@boletera/venue-3d';
import { configureTextBuilder } from 'troika-three-text';
import fuenteRotulos from '../fuentes/Archivo-SemiBold-latin.ttf';
import './pagina.css';
import { asientosDeZona, preparar, zonaDeAsiento, type Preparado } from './datos';
import { escenaDesdeValores, ocultarDesdeValores } from './escena';
import { emitir } from './nativo';
import {
  VERSION_PUENTE,
  type Calidad,
  type Capa,
  type DatosVisor,
  type DestinoCamara,
  type Modo,
  type OpcionesCamara,
  type Paleta,
  type Tema,
  type TemaEscena,
  type ToqueVisor,
} from './tipos';

// Rótulos 3D («Escenario», «SALIDA», precios): letra propia, sin ir a la CDN que troika usa por omisión.
// `useWorker: false`: troika arma las letras en un worker creado desde un blob y para eso serializa funciones con `toString()`; con el
// código minificado el worker falla («Worker module function was called but `init` did not return a callable function», visto en
// la corrida de capturas de iPhone) y ningún rótulo se dibuja. En el hilo principal no hay serialización y son pocos textos.
configureTextBuilder({ defaultFontURL: fuenteRotulos, sdfGlyphSize: 32, useWorker: false });
// Los rótulos del visor piden su letra por nombre: aquí es la incrustada, que no necesita red.
configurarFuenteRotulos(fuenteRotulos);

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
  // ── v1.2 ──
  /** Última orden de cámara (`btVisor.camara`); `null` = la cámara de siempre. */
  camara: { orden: Venue3DCameraCommand; destino: DestinoCamara; id: string | null } | null;
  /** Zona enfocada (`btVisor.enfocarZona`): el resto se apaga `atenuar` (0–1). */
  enfoque: { clave: string; atenuar: number } | null;
  escena: Venue3DSceneTheme;
  ocultar: { mast: boolean; scoreboard: boolean; nearHoop: boolean };
  toque: ToqueVisor;
  /** `true`/`false` lo fija la app; `null` = lo que diga el sistema. */
  movimientoReducido: boolean | null;
  /** Dibujo realista del recinto (gradería, butacas con forma, público, luz). Apagado por omisión. */
  realista: boolean;
  /** Nivel ligero (GPU débil o por software): ver `DatosVisor.ligero`. */
  ligero: boolean;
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
  camara: null,
  enfoque: null,
  escena: SCENE_THEME_NIGHT,
  ocultar: { mast: false, scoreboard: false, nearHoop: false },
  toque: 'asiento',
  movimientoReducido: null,
  realista: false,
  ligero: false,
};
const oyentes = new Set<() => void>();
const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => oyentes.delete(f);
};
const leer = () => estado;
function poner(parcial: Partial<Estado>): void {
  // Otra generación = otro lienzo: la app vuelve a recibir `primerCuadro` cuando ese lienzo muestre imagen.
  if (parcial.generacion !== undefined && parcial.generacion !== estado.generacion)
    rearmarPrimerCuadro();
  estado = { ...estado, ...parcial };
  oyentes.forEach((f) => f());
}

let inicio = 0;
/** Lo que dice la GPU del teléfono (se lee al arrancar, con la sonda de WebGL). */
let perfilGpu: PerfilGpu = { renderer: null, memoriaGb: null };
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
    // Nivel ligero: lo pide la app, o el visor lo decide solo (GPU por software o de gama baja, o ya se vio lento antes).
    const motivoLigero =
      datos.ligero === true
        ? 'lo pidió la app'
        : datos.ligero === false
          ? null
          : estado.ligero
            ? 'ya se había visto lento'
            : motivoGpuDebil(perfilGpu);
    const ligero = motivoLigero !== null;
    const calidadPedida = datos.calidad ?? estado.calidad;
    // El ligero va con la calidad más baja: la app se entera por el mismo aviso de siempre (`calidad`, motivo automática).
    const calidad: Calidad = ligero ? 'baja' : calidadPedida;
    if (ligero && !estado.ligero)
      emitir({ tipo: 'diagnostico', texto: `nivel ligero: ${motivoLigero}` });
    if (ligero && datos.ligero !== true && calidad !== calidadPedida)
      emitir({ tipo: 'calidad', calidad, motivo: 'automatica' });
    poner({
      datos,
      preparado,
      tema: datos.tema ?? estado.tema,
      calidad,
      ligero,
      realista: datos.realista ?? false,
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
      camara: null,
      enfoque: null,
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

  // ── v1.2 (todo aditivo: sin usarlo, el visor se ve y se porta igual que en la 1.1) ──
  /**
   * Enciende UNA zona y apaga las demás (butacas, gradas, público y pistas se funden `atenuar` hacia el color de apagado de la
   * escena). `id`: cualquier id de zona (oferta, `zone`, sección, slug o nombre); `null` apaga el enfoque. `atenuar` 0–1 (0.78).
   * `true` si la zona existe; con `false` emite `error` `zona` (no fatal) y no cambia nada. A diferencia de `resaltarZona` no vuelve
   * a armar los datos: es barato y se puede llamar en cada paso.
   */
  enfocarZona(id: string | null, atenuar?: number): boolean;
  /**
   * Vuela la cámara (suave) a `destino`: `recinto` (vista general), `zona` (+ `id`), `asiento` (+ `id`: el asiento visto de fuera) o
   * `vista` (+ `id`: desde ese asiento, mirando al escenario). Con movimiento reducido (ver `movimientoReducido`) salta sin volar.
   * Emite el evento `camara` al empezar y al llegar. `true` si el destino existe; con `false` emite `error` (`zona`/`asiento`).
   * `vista` también sirve con `irAlVecino` (pasa al asiento libre de al lado volando) y con `vecinoDisponible`.
   */
  camara(destino: DestinoCamara, id?: string | null, opciones?: OpcionesCamara): boolean;
  /** Quita de la cancha lo que cruza la vista. Reemplaza el estado anterior: lo que no se nombra se muestra (`ocultar({})` lo muestra todo). */
  ocultar(que: { mastil?: boolean; marcador?: boolean; aroCercano?: boolean }): void;
  /**
   * Fondo, luz, materiales y efectos como valores. `'noche'` (la escena de siempre), `'papel'` (clara) o un objeto `TemaEscena`
   * sobre su `base`. Cambiar entre tonos de zona (`sobrio`/`puro`) vuelve a colocar los asientos: llámalo al abrir, no en cada paso.
   */
  escena(tema: 'noche' | 'papel' | TemaEscena): void;
  /** Qué hace tocar el recinto: `asiento` (elige la butaca, como siempre) o `zona` (avisa `zonaTocada` con `origen: 'zona'` y no elige). */
  alTocar(que: ToqueVisor): void;
  /** `true` = las órdenes de cámara saltan, el giro automático y las animaciones se apagan; `false` = vuela aunque el sistema pida menos; `null` = lo que diga el sistema. */
  movimientoReducido(valor: boolean | null): void;
}

let fichaCamara = 0;

/** ¿Hay que saltar en vez de volar? Lo que fijó la app o, si no, lo que pide el sistema. */
function movimientoReducidoAhora(): boolean {
  if (estado.movimientoReducido !== null) return estado.movimientoReducido;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** El asiento desde el que se mira ahora: el de «Desde tu asiento» (modo seat) o el de una cámara `vista`. */
function asientoDeVista(): string | null {
  if (estado.modo === 'seat') return estado.asientoId;
  return estado.camara?.destino === 'vista' ? estado.camara.id : null;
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
  const id = asientoDeVista();
  if (!id) return;
  emitir({ tipo: 'vecinos', asientoId: id, ...vecinosDe(id) });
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
    // Un cambio de modo remonta el visor: la orden de cámara de antes ya no vale.
    poner({ modo, asientoId: id, camara: null });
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
  recentrar: () => poner({ generacion: estado.generacion + 1, camara: null }),
  mirarAtras() {
    // El botón «Mirar atrás» del visor sigue en el DOM aunque su barra esté oculta: se le da el mismo toque.
    const boton = document.querySelector<HTMLButtonElement>(
      "[data-chrome='off'] > [role='toolbar'] button"
    );
    boton?.click();
  },
  vecinoDisponible(paso, desde) {
    const id = desde ?? asientoDeVista();
    if (!id || !estado.preparado) return null;
    return findAvailableNeighbor(estado.preparado.asientos, id, paso, estado.seleccion);
  },
  irAlVecino(paso) {
    const destino = btVisor.vecinoDisponible(paso);
    if (destino && estado.modo !== 'seat' && estado.camara?.destino === 'vista') {
      // «Vista» pedida con `camara`: el salto al vecino es otro vuelo suave, sin remontar el visor.
      return btVisor.camara('vista', destino, { ms: SEAT_FLIGHT_MS });
    }
    if (!destino || estado.modo !== 'seat') {
      avisarVecinos();
      return false;
    }
    poner({ asientoId: destino });
    emitir({ tipo: 'modo', modo: 'seat', asientoId: destino });
    avisarVecinos();
    return true;
  },
  enfocarZona(id, atenuar) {
    if (id === null || id === undefined || id === '') {
      poner({ enfoque: null });
      return true;
    }
    if (!estado.preparado || !asientosDeZona(estado.preparado, id)) {
      emitir({ tipo: 'error', codigo: 'zona', mensaje: 'Esa zona no está en el plano.' });
      return false;
    }
    const a =
      typeof atenuar === 'number' && Number.isFinite(atenuar)
        ? Math.min(1, Math.max(0, atenuar))
        : 0.78;
    poner({ enfoque: { clave: id, atenuar: a } });
    return true;
  },
  camara(destino, id, opciones) {
    const p = estado.preparado;
    if (!p) {
      emitir({ tipo: 'error', codigo: 'camara', mensaje: 'Todavía no hay recinto cargado.' });
      return false;
    }
    const o = opciones ?? {};
    const orden: Venue3DCameraCommand = { token: (fichaCamara += 1), kind: 'venue' };
    if (typeof o.subir === 'number' && Number.isFinite(o.subir))
      orden.lift = Math.min(0.4, Math.max(0, o.subir));
    if (destino === 'zona') {
      const z = id ? asientosDeZona(p, id) : null;
      if (!id || !z) {
        emitir({ tipo: 'error', codigo: 'zona', mensaje: 'Esa zona no está en el plano.' });
        return false;
      }
      orden.kind = 'zone';
      orden.seatIds = z.asientoIds;
      orden.gaZoneIds = z.pistaIds;
      orden.angle = o.vista === 'cenital' ? 'top' : 'oblique';
    } else if (destino === 'asiento' || destino === 'vista') {
      if (!id || !p.info.has(id)) {
        emitir({ tipo: 'error', codigo: 'asiento', mensaje: 'Ese asiento no está en el plano.' });
        return false;
      }
      orden.kind = destino === 'asiento' ? 'seat' : 'seatView';
      orden.seatId = id;
    } else if ((destino as string) !== 'recinto') {
      emitir({ tipo: 'error', codigo: 'camara', mensaje: 'Destino de cámara desconocido.' });
      return false;
    }
    if (typeof o.ms === 'number' && Number.isFinite(o.ms)) orden.durationMs = Math.max(0, o.ms);
    const ms = movimientoReducidoAhora()
      ? 0
      : (orden.durationMs ?? (destino === 'vista' ? SEAT_FLIGHT_MS : DEFAULT_FLIGHT_MS));
    poner({ camara: { orden, destino, id: id ?? null } });
    emitir({ tipo: 'camara', fase: 'inicio', destino, id: id ?? null, ms });
    if (destino === 'vista') avisarVecinos();
    return true;
  },
  ocultar: (que) => poner({ ocultar: ocultarDesdeValores(que) }),
  escena(tema) {
    const escena = escenaDesdeValores(tema);
    // El marco de la página sigue al fondo de la escena (el de siempre se deja al CSS).
    if (escena.background === SCENE_THEME_NIGHT.background)
      document.documentElement.style.removeProperty('--fondo');
    else document.documentElement.style.setProperty('--fondo', escena.background);
    poner({ escena });
  },
  alTocar: (que) => poner({ toque: que === 'zona' ? 'zona' : 'asiento' }),
  movimientoReducido: (valor) =>
    poner({ movimientoReducido: typeof valor === 'boolean' ? valor : null }),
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
      const observador =
        typeof ResizeObserver === 'function' && raiz ? new ResizeObserver(f) : null;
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
  let agotados = false;
  const id = window.setInterval(() => {
    const c = document.querySelector('canvas');
    if (!c || document.visibilityState !== 'visible') return;
    const sinMedir =
      c.width === 300 &&
      c.height === 150 &&
      c.clientWidth > 0 &&
      (c.clientWidth !== 300 || c.clientHeight !== 150);
    if (!sinMedir) {
      sospechas = 0;
      return;
    }
    sospechas += 1;
    if (sospechas < 2) return;
    sospechas = 0;
    if (agotados) {
      // Tres empujones y dos segundos más: si sigue sin medir y nunca mostró una imagen, es negro para siempre (un WebView lento, o
      // un lienzo que nació sin contexto tras perderlo): se cae al plano en lugar de dejar la pantalla vacía.
      if (
        lienzoNegroSinMedir({ sinMedir, intentosAgotados: true, imagenes: seVioImagen() ? 1 : 0 })
      ) {
        emitir({
          tipo: 'diagnostico',
          texto: 'el lienzo nunca tomó su medida y nunca dibujó: se cae al plano',
        });
        emitir({
          tipo: 'error',
          codigo: 'lienzo-cero',
          mensaje: 'El lienzo del 3D no tomó la medida de la pantalla.',
        });
      }
      window.clearInterval(id);
      return;
    }
    intentos += 1;
    emitir({
      tipo: 'diagnostico',
      texto: `el lienzo sigue en 300x150 px con ${c.clientWidth}x${c.clientHeight} css: se vuelve a medir (intento ${intentos})`,
    });
    window.dispatchEvent(new Event('resize'));
    despertarLienzo();
    if (intentos >= 3) agotados = true;
  }, 1000);
}

/** Ya se avisó `listo` alguna vez: sirve para saber si al volver a verse hay que volver a avisarlo. */
let listoDicho = false;

/**
 * Avisa `listo` por el puente. NO da por terminada la recuperación del contexto: `listo` solo dice que hay lienzo y que el reloj de
 * cuadros corre; que de verdad dibuja lo confirma el plazo de rendirse (`armarPlazos`) o la vuelta del contexto.
 */
function avisarListo(): void {
  listoDicho = true;
  emitir({
    tipo: 'listo',
    asientos: estado.preparado?.asientos.length ?? 0,
    zonas: estado.preparado?.zonasCantidad ?? 0,
    calidad: estado.calidad,
    ms: Math.round(performance.now() - inicio),
  });
}

/** Avisa `listo` cuando el lienzo ya pintó sus primeros cuadros y cuida los cuadros por segundo. */
function useVigilante(generacion: number, hayDatos: boolean): void {
  useEffect(() => {
    if (!hayDatos) return;
    let vivo = true;
    let fase: 'lienzo' | 'calentando' | 'midiendo' = 'lienzo';
    let cuadros = 0;
    let t0 = 0;
    let rondas = 0;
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
          avisarListo();
          fase = 'midiendo';
          cuadros = 0;
          t0 = t;
        }
      } else if (t >= t0) {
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
            // El dibujo realista es más pesado: un solo nivel menos puede no bastar. Se vuelve a medir (con un respiro para que la
            // escena se acomode) y, si aún no da los cuadros, baja otro nivel; al final, el dibujo de siempre.
            rondas += 1;
            if (rondas < 4) {
              t0 = t + 1200;
              cuadros = 0;
              requestAnimationFrame(paso);
            }
            return;
          } else if (fps < 24 && !estado.ligero) {
            pasarALigero(`${Math.round(fps)} cuadros/s con la calidad más baja`);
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

  // Zona enfocada: los asientos y pistas que SÍ quedan encendidos (el resto se apaga en el visor).
  const enfoque = useMemo(() => {
    if (!p || !e.enfoque) return null;
    const z = asientosDeZona(p, e.enfoque.clave);
    if (!z) return null;
    return {
      seatIds: new Set(z.asientoIds),
      gaZoneIds: new Set(z.pistaIds),
      amount: e.enfoque.atenuar,
    };
  }, [p, e.enfoque]);

  if (!p) return null;

  const venue = p.mapa.venue;
  const zonasPrecio = e.datos?.zonasPrecio ?? [];
  // `alTocar('zona')`: el toque avisa la zona de la butaca más cercana al dedo y no elige nada.
  const alZona = (asientoId: string) => {
    const z = zonaDeAsiento(p, asientoId, zonasPrecio);
    if (!z) return;
    emitir({
      tipo: 'zonaTocada',
      id: z.id,
      nombre: z.nombre,
      origen: 'zona',
      precio: z.precio,
      libres: z.libres,
    });
  };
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
        key={`${e.generacion}-${e.modo}-${e.realista ? 'r' : 'c'}-${e.ligero ? 'l' : 'n'}`}
        mode={e.modo}
        chrome={false}
        phoneFraming
        realista={e.realista && !e.ligero}
        pantalla={e.datos?.arte}
        categoria={e.datos?.categoria}
        publicoAmbiente={e.datos?.publicoAmbiente}
        publicoModo={e.datos?.publicoModo}
        rotuloEjemplo={e.datos?.rotuloEjemplo}
        onVistaEjemplo={(activo) =>
          emitir({ tipo: 'vistaEjemplo', activo, texto: 'Vista de ejemplo' })
        }
        etiquetasZona={e.datos?.etiquetasZona}
        ligero={e.ligero}
        height={altoPx}
        currency={e.moneda}
        quality={NIVEL[e.calidad]}
        seats={p.asientos}
        selectedIds={elegidos}
        onToggleSeat={e.modo === 'orbit' && e.toque === 'asiento' ? alAsiento : undefined}
        onPickZoneSeat={e.toque === 'zona' ? alZona : undefined}
        onPickGaZone={(z) =>
          emitir({ tipo: 'zonaTocada', id: z.id, nombre: z.name, origen: 'pista' })
        }
        cameraCommand={e.camara?.orden ?? null}
        onCameraArrive={(info) => {
          const c = estado.camara;
          // Una llegada de una orden que ya no es la última (otra la reemplazó) no se avisa.
          if (!c || c.orden.token !== info.token) return;
          emitir({
            tipo: 'camara',
            fase: 'llego',
            destino: c.destino,
            id: c.id,
            ojo: info.eye,
            mira: info.lookAt,
            fov: info.fov,
          });
        }}
        focus={enfoque}
        hide={e.ocultar}
        sceneTheme={e.escena}
        reducedMotion={e.movimientoReducido ?? undefined}
        stage={venue?.stage}
        aireLibre={venue?.openAir}
        aspecto={venue?.look}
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
    perfilGpu = perfilDe(gl);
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
/** El contexto se perdió con la página oculta (la app abrió otra pantalla encima): no es falta de memoria de esta escena. */
let perdidoEnSegundoPlano = false;
let plazoRearmar: number | undefined;
let plazoRendirse: number | undefined;

const visible = () => document.visibilityState === 'visible';

/**
 * ¿Algún lienzo de la escena (los que están en el documento) tiene el contexto perdido ahora mismo? Solo mira contextos que YA existen
 * (`contextoConocido`): pedirle `getContext` a un lienzo sin contexto lo crearía con atributos por omisión.
 */
function lienzoPerdido(): boolean {
  return Array.from(document.querySelectorAll('canvas')).some((c) => {
    try {
      return contextoConocido(c)?.isContextLost() ?? false;
    } catch {
      return false;
    }
  });
}

/** El lienzo de la escena: ¿tiene un contexto VIVO (existente y no perdido) y ya tomó su medida real (no los 300×150 de recién nacido)? */
function estadoDelLienzo(): { sano: boolean; medido: boolean } {
  const c = document.querySelector('canvas');
  if (!c) return { sano: false, medido: false };
  let sano = false;
  try {
    const gl = contextoConocido(c);
    sano = gl !== null && !gl.isContextLost();
  } catch {
    sano = false;
  }
  const sinMedir =
    c.width === 300 &&
    c.height === 150 &&
    c.clientWidth > 0 &&
    (c.clientWidth !== 300 || c.clientHeight !== 150);
  return { sano, medido: !sinMedir };
}

/** Ya en la calidad más baja y aún lento (o sin memoria): se pasa al nivel ligero, que remonta la escena. */
function pasarALigero(motivo: string): void {
  if (estado.ligero) return;
  poner({ ligero: true, generacion: estado.generacion + 1 });
  emitir({ tipo: 'diagnostico', texto: `nivel ligero: ${motivo}` });
}

function bajarCalidadPorMemoria(): void {
  const menor = SIGUIENTE_MAS_BAJA[estado.calidad];
  if (!menor) {
    pasarALigero('sin memoria gráfica con la calidad más baja');
    return;
  }
  poner({ calidad: menor });
  emitir({ tipo: 'calidad', calidad: menor, motivo: 'automatica' });
}

/** La escena volvió a dibujar: se acabó la recuperación y las pérdidas vuelven a contar desde cero. */
function recuperado(): void {
  recuperandoContexto = false;
  perdidoEnSegundoPlano = false;
  perdidas = 0;
  window.clearTimeout(plazoRearmar);
  window.clearTimeout(plazoRendirse);
}

/**
 * Los plazos solo corren con la página VISIBLE. Con la página oculta (la app abrió el mapa completo encima de la portada, o se fue
 * a segundo plano) el sistema detiene los cuadros: contar ese tiempo como «no dibuja» daba el error `contexto-perdido` y la app
 * caía al plano aunque la escena estuviera bien al volver. Al volver a verse se arma de nuevo el plazo.
 */
function armarPlazos(): void {
  window.clearTimeout(plazoRearmar);
  window.clearTimeout(plazoRendirse);
  if (!visible()) return;
  const dibujosAntes = dibujosSanos();
  plazoRearmar = window.setTimeout(() => {
    if (!recuperandoContexto || !visible()) return;
    // Con el dibujo realista (el más pesado) la pérdida de contexto casi siempre es falta de memoria gráfica: no se vuelve a armar lo
    // mismo con un nivel menos, se cae directo al dibujo de siempre, que sí cabe.
    if (!perdidoEnSegundoPlano && estado.realista && !estado.ligero) {
      pasarALigero('contexto perdido con el dibujo realista: se vuelve al de siempre');
      return;
    }
    // Un teléfono sin memoria baja de calidad; uno que solo tuvo la página oculta, no.
    const menor = perdidoEnSegundoPlano ? null : SIGUIENTE_MAS_BAJA[estado.calidad];
    poner({ generacion: estado.generacion + 1, ...(menor ? { calidad: menor } : {}) });
    if (menor) emitir({ tipo: 'calidad', calidad: menor, motivo: 'automatica' });
    else if (!perdidoEnSegundoPlano) pasarALigero('sin memoria gráfica con la calidad más baja');
  }, ESPERA_REARMAR_MS);
  plazoRendirse = window.setTimeout(() => {
    if (!recuperandoContexto || !visible()) return;
    const lienzo = estadoDelLienzo();
    if (
      recuperacionTerminada({
        lienzoSano: lienzo.sano,
        lienzoMedido: lienzo.medido,
        dibujosSanos: dibujosSanos(),
        dibujosSanosAntes: dibujosAntes,
      })
    ) {
      recuperado();
      return;
    }
    emitir({
      tipo: 'error',
      codigo: 'contexto-perdido',
      mensaje: 'El teléfono liberó la memoria gráfica.',
    });
  }, ESPERA_RENDIRSE_MS);
}

function alPerderseElContexto(enSegundoPlano = !visible()): void {
  if (recuperandoContexto) return;
  recuperandoContexto = true;
  perdidoEnSegundoPlano = enSegundoPlano;
  // Solo cuentan las pérdidas con la página a la vista: ocultar la portada no es falta de memoria.
  if (!enSegundoPlano) perdidas += 1;
  if (perdidas > MAX_PERDIDAS) {
    emitir({
      tipo: 'error',
      codigo: 'contexto-perdido',
      mensaje: 'El teléfono liberó la memoria gráfica varias veces.',
    });
    return;
  }
  armarPlazos();
}

/** Tras volver a verse (o tras recuperar el contexto): tres cuadros con imagen y se vuelve a avisar `listo` por el puente. */
let reanudando = false;
function reanudar(): void {
  if (reanudando || !listoDicho) return;
  reanudando = true;
  let cuadros = 0;
  const paso = () => {
    if (!visible()) {
      reanudando = false;
      return;
    }
    cuadros += 1;
    if (cuadros < 3) {
      requestAnimationFrame(paso);
      return;
    }
    reanudando = false;
    if (lienzoPerdido()) return;
    despertarLienzo();
    rearmarPrimerCuadro();
    avisarListo();
  };
  requestAnimationFrame(paso);
}

/** La página volvió a verse (la app cerró lo que tenía encima o regresó de segundo plano). */
function alVolverASeVer(): void {
  if (!visible()) return;
  if (recuperandoContexto) {
    armarPlazos();
    return;
  }
  // iOS no siempre avisa de la pérdida (ni de la vuelta) con la página oculta: se revisa el lienzo al volver.
  if (lienzoPerdido()) {
    alPerderseElContexto(true);
    armarPlazos();
    return;
  }
  reanudar();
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
    const enSegundoPlano = perdidoEnSegundoPlano;
    window.clearTimeout(plazoRearmar);
    window.clearTimeout(plazoRendirse);
    recuperandoContexto = false;
    if (!enSegundoPlano) bajarCalidadPorMemoria();
    perdidoEnSegundoPlano = false;
    reanudar();
  },
  true
);
document.addEventListener('visibilitychange', alVolverASeVer);
window.addEventListener('pageshow', alVolverASeVer);
window.addEventListener('error', (ev) => {
  emitir({ tipo: 'error', codigo: 'js', mensaje: String(ev.message || 'Error en la página') });
});
window.addEventListener('unhandledrejection', (ev) => {
  const r = ev.reason as { message?: string } | undefined;
  emitir({ tipo: 'error', codigo: 'promesa', mensaje: r?.message ?? String(ev.reason) });
});

curarLienzoSinMedir();
// Algunos WebView (iOS sobre todo) no avisan la pérdida del contexto, o el aviso llega antes de que haya oyente: cada segundo, con la
// página a la vista, se mira si el lienzo de la escena ya está perdido.
window.setInterval(() => {
  if (recuperandoContexto || !visible()) return;
  if (lienzoPerdido()) alPerderseElContexto();
}, 1000);
const motivo = hayWebGL();
if (motivo) {
  emitir({ tipo: 'sinWebGL', motivo });
} else {
  const raiz = document.getElementById('raiz');
  if (raiz) createRoot(raiz).render(<Visor />);
}
emitir({ tipo: 'puente', version: VERSION_PUENTE });
