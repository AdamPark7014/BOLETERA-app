// Qué hacer cuando el API contesta mal. Solo un 404 de verdad es «no existe»: un 429 (límite de peticiones), un 5xx o
// una red caída son «vuelve a intentar», nunca «no encontramos esta página» ni un 404 guardado en la caché.

/** Marca con la que la pantalla de error reconoce «muchas visitas» (Next conserva un `digest` puesto en el servidor). */
export const DIGEST_OCUPADO = 'BT_OCUPADO';

export class ErrorApi extends Error {
  /** Código HTTP; 0 = no hubo respuesta (red caída o tiempo agotado). */
  status: number;
  digest?: string;

  constructor(status: number, mensaje: string) {
    super(mensaje);
    this.name = 'ErrorApi';
    this.status = status;
    if (status === 0 || status === 429 || status >= 500) this.digest = DIGEST_OCUPADO;
  }
}

/** El API dijo que eso no existe. Solo entonces toca la página de «no encontrada». */
export function esNoEncontrado(e: unknown): boolean {
  return e instanceof ErrorApi && e.status === 404;
}

/** El API no pudo contestar ahora (límite, caída o red): se reintenta. */
export function esSaturacion(e: unknown): boolean {
  return e instanceof ErrorApi && e.digest === DIGEST_OCUPADO;
}

/** Un fallo de `fetch` que no es respuesta HTTP: red, tiempo agotado o cancelación. Otros errores pasan tal cual. */
export function esFalloDeRed(e: unknown): boolean {
  return (
    e instanceof Error &&
    (e.name === 'TypeError' || e.name === 'AbortError' || e.name === 'TimeoutError') &&
    !('digest' in e)
  );
}

/** Cuánto esperar antes del reintento automático número `intento` (desde 0); `null` = ya no se reintenta solo. */
export function esperaReintento(intento: number, azar = Math.random()): number | null {
  const pasos = [3, 6, 12, 24];
  const base = pasos[intento];
  return base === undefined ? null : Math.round(base * 1000 * (1 + azar * 0.3));
}
