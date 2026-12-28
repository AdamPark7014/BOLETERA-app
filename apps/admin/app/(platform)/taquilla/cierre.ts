/** Reglas del cierre de una caja desde el panel (`POST /taquilla/sessions/:id/close`). */
export const MOTIVO_MIN = 8;
export const MOTIVO_MAX = 300;

export const motivoListo = (t: string): boolean => t.trim().length >= MOTIVO_MIN;

/** «1,250.50» → 1250.5. Vacío o ilegible es `null`: un campo vacío nunca vale por «conté cero». */
export function leerConteo(t: string): number | null {
  const limpio = t.trim().replace(/^\$\s*/, '');
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(limpio)) return null;
  return Number(limpio.replace(/,/g, ''));
}

export type FalloDeCierre = { texto: string; pidePin: boolean; recontar: boolean };

/** Qué decir y qué pedir después de un cierre que no pasó. */
export function falloDeCierre(e: unknown): FalloDeCierre {
  const err = (e && typeof e === 'object' ? e : {}) as {
    message?: unknown;
    status?: unknown;
    details?: { code?: unknown } | null;
  };
  const codigo = err.details && typeof err.details === 'object' ? err.details.code : undefined;
  const texto = typeof err.message === 'string' && err.message ? err.message : '';
  const pidePin = codigo === 'PIN_REQUERIDO' || codigo === 'PIN_GERENTE_REQUERIDO';
  if (codigo === 'CORTE_CAMBIO')
    return {
      texto: 'Hubo un movimiento en la caja mientras cerrabas. Vuelve a contar el efectivo.',
      pidePin: false,
      recontar: true,
    };
  if (err.status === null)
    return {
      texto: 'Se cortó la conexión. Revisa si la caja sigue en la lista antes de repetir.',
      pidePin: false,
      recontar: false,
    };
  return { texto: texto || 'No se cerró la caja. Intenta de nuevo.', pidePin, recontar: false };
}
