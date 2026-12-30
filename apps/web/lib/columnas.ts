/**
 * Cuántas columnas usar para `n` tarjetas sin que la última quede sola en su renglón (capataz, `tarjeta-huerfana`):
 * la más ancha que cabe hasta `max` cuyo último renglón tiene al menos dos tarjetas, si la hay (7 tarjetas en 3 columnas
 * como máximo no tiene salida). Con menos tarjetas que columnas, todas van en un renglón.
 */
export function columnas(n: number, max: number): number {
  if (n <= 1) return 1;
  if (n <= max) return n;
  for (let c = max; c >= 2; c--) {
    if (n % c !== 1) return c;
  }
  return 2;
}

/** Variables CSS con las columnas para tableta (`--cols-t`), escritorio (`--cols-d`) y teléfono acostado (`--cols-h`). */
export function columnasCss(n: number, tableta = 3, escritorio = 5): Record<string, number> {
  return {
    '--cols-t': columnas(n, tableta),
    '--cols-d': columnas(n, escritorio),
    '--cols-h': Math.max(4, columnas(n, 5)),
  };
}

/**
 * `sizes` de la foto de una ficha de recinto o ciudad. La portada es un banner apaisado (≈ 2.4 a 1) recortado por el alto:
 * se pide por el ancho que hace falta para llenar ese alto, no por el ancho de la ficha (capataz, `imagen-estirada`).
 */
export const TAMANO_FICHA = '(max-width: 720px) 200px, (max-width: 1100px) 100vw, 1200px';
