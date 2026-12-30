/**
 * Aviso de fallas de una pantalla (tienda, panel, taquilla) al vigía del API.
 *
 * Lo que viaja: qué tipo de falla fue, el nombre del error, el archivo y la línea donde tronó y la ruta
 * de la pantalla. Lo que NUNCA viaja: el mensaje del error (puede traer un correo o un folio), la URL
 * con sus parámetros, la sesión ni nada de quien está usando la pantalla. El API vuelve a limpiar todo.
 */

export type OrigenDeFalla = 'tienda' | 'panel' | 'taquilla' | 'app-android' | 'app-ios';

/** `error`: excepción suelta · `promesa`: promesa rechazada · `pantalla`: una pantalla no pudo pintarse. */
export type TipoDeFalla = 'error' | 'promesa' | 'pantalla' | 'gpu' | 'cierre';

export type FallaDeCliente = {
  origen: OrigenDeFalla;
  tipo: TipoDeFalla;
  nombre?: string;
  archivo?: string;
  linea?: number;
  ruta?: string;
  version?: string;
};

const MAX_POR_PAGINA = 5;

/** Solo el nombre del archivo: sin dominio, carpetas, parámetros ni ancla. */
export function archivoDe(origen: unknown): string | undefined {
  if (typeof origen !== 'string' || origen === '') return undefined;
  const sinParametros = origen.split(/[?#]/)[0] ?? '';
  const nombre = sinParametros.split(/[\\/]/).pop() ?? '';
  return nombre === '' ? undefined : nombre.slice(0, 80);
}

/** Archivo y línea del primer renglón de la pila que los traiga (`at f (https://…/a.js:10:5)`). */
export function lugarDeLaPila(pila: unknown): { archivo?: string; linea?: number } {
  if (typeof pila !== 'string') return {};
  for (const renglon of pila.split('\n')) {
    const m = renglon.match(/([^\s()@]+?):(\d+):\d+\)?\s*$/);
    if (m?.[1]) return { archivo: archivoDe(m[1]), linea: Number(m[2]) };
  }
  return {};
}

/** Arma la falla a partir de lo que se atrapó. No lee el mensaje. */
export function fallaDe(
  origen: OrigenDeFalla,
  tipo: TipoDeFalla,
  causa: unknown,
  extra: { archivo?: string; linea?: number; ruta?: string; version?: string } = {}
): FallaDeCliente {
  const esError = typeof causa === 'object' && causa !== null;
  const nombre = esError ? (causa as { name?: unknown }).name : undefined;
  const dePila = esError ? lugarDeLaPila((causa as { stack?: unknown }).stack) : {};
  return {
    origen,
    tipo,
    nombre: typeof nombre === 'string' ? nombre : undefined,
    archivo: archivoDe(extra.archivo) ?? dePila.archivo,
    linea: extra.linea || dePila.linea,
    ruta: extra.ruta,
    version: extra.version,
  };
}

type Enviar = (url: string, init: Record<string, unknown>) => Promise<unknown>;

/** Manda una falla al API. Nunca lanza: avisar de una falla no puede causar otra. */
export function enviarFalla(api: string, falla: FallaDeCliente, enviar?: Enviar): void {
  try {
    const fetchGlobal = (globalThis as { fetch?: Enviar }).fetch;
    const mandar = enviar ?? fetchGlobal;
    if (!mandar) return;
    void mandar(`${api.replace(/\/$/, '')}/vigia/fallas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(falla),
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
  } catch {
    // Sin red o sin `fetch`: se pierde el aviso, no la pantalla.
  }
}

type Ventana = {
  addEventListener: (tipo: string, fn: (e: never) => void) => void;
  removeEventListener: (tipo: string, fn: (e: never) => void) => void;
  location?: { pathname?: string };
};

/**
 * Escucha los errores sueltos y las promesas rechazadas de la página y los manda al API (máximo 5 por
 * página, para que un error en bucle no inunde). Devuelve cómo dejar de escuchar. Lo que atrapa una
 * pantalla de error no llega aquí: esa pantalla lo manda con `enviarFalla(api, fallaDe(…))`.
 */
export function vigilarFallas(opciones: {
  api: string;
  origen: OrigenDeFalla;
  version?: string;
  ventana?: Ventana;
  enviar?: Enviar;
}): () => void {
  const ventana = opciones.ventana ?? (globalThis as unknown as { window?: Ventana }).window;
  if (!ventana) return () => undefined;
  let enviadas = 0;

  const mandar = (
    tipo: TipoDeFalla,
    causa: unknown,
    extra: { archivo?: string; linea?: number } = {}
  ) => {
    if (enviadas >= MAX_POR_PAGINA) return;
    enviadas += 1;
    enviarFalla(
      opciones.api,
      fallaDe(opciones.origen, tipo, causa, {
        ...extra,
        ruta: ventana.location?.pathname,
        version: opciones.version,
      }),
      opciones.enviar
    );
  };

  const alError = (e: { error?: unknown; filename?: string; lineno?: number }) =>
    mandar('error', e.error, { archivo: e.filename, linea: e.lineno });
  const alRechazo = (e: { reason?: unknown }) => mandar('promesa', e.reason);

  ventana.addEventListener('error', alError as (e: never) => void);
  ventana.addEventListener('unhandledrejection', alRechazo as (e: never) => void);

  return () => {
    ventana.removeEventListener('error', alError as (e: never) => void);
    ventana.removeEventListener('unhandledrejection', alRechazo as (e: never) => void);
  };
}
