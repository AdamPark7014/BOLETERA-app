/**
 * Interruptor del dibujo 3D realista (`realista` del visor 3D) en la tienda web.
 *
 * Un solo lugar para apagarlo: `NEXT_PUBLIC_VISOR_REALISTA=0` en el entorno de la web y todo vuelve al dibujo de
 * siempre. Además se apaga solo cuando el equipo no lo aguantaría: sin WebGL, con poca memoria (menos de 4 GB), con
 * pocos núcleos o si la persona pidió ahorrar datos.
 */
export type EntornoVisor = {
  /** Valor de `NEXT_PUBLIC_VISOR_REALISTA`; solo `0` lo apaga. */
  interruptor?: string | null;
  tieneWebgl: boolean;
  /** `navigator.deviceMemory` en GB (Chrome); undefined si el navegador no lo dice. */
  memoriaGb?: number;
  /** `navigator.hardwareConcurrency`; undefined si no lo dice. */
  nucleos?: number;
  ahorroDeDatos?: boolean;
};

/**
 * Teléfono táctil (dedo y pantalla angosta). Ahí el recinto abre en el PLANO y el 3D se pide con su botón: Safari de
 * iPhone no dice cuánta memoria tiene y abrir el 3D completo de entrada dejaba la página en blanco o la recargaba.
 */
export function esTelefonoTactil(): boolean {
  try {
    return window.matchMedia('(pointer: coarse) and (max-width: 760px)').matches;
  } catch {
    return false;
  }
}

export function visorRealistaActivo(e: EntornoVisor): boolean {
  if (e.interruptor === '0') return false;
  if (!e.tieneWebgl) return false;
  if (typeof e.memoriaGb === 'number' && e.memoriaGb < 4) return false;
  if (typeof e.nucleos === 'number' && e.nucleos <= 2) return false;
  if (e.ahorroDeDatos) return false;
  return true;
}

/** Lee el entorno del navegador. Solo en cliente. */
export function detectarEntornoVisor(): EntornoVisor {
  let tieneWebgl = false;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ??
      canvas.getContext('webgl')) as WebGLRenderingContext | null;
    tieneWebgl = Boolean(gl);
    // La prueba no se queda con un contexto: Safari de iPhone admite pocos y el visor necesita el suyo.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    tieneWebgl = false;
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    interruptor: process.env.NEXT_PUBLIC_VISOR_REALISTA ?? null,
    tieneWebgl,
    memoriaGb: nav.deviceMemory,
    nucleos: nav.hardwareConcurrency,
    ahorroDeDatos: window.matchMedia?.('(prefers-reduced-data: reduce)').matches ?? false,
  };
}
