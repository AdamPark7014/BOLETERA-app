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

/** Variables CSS con las columnas para tableta (`--cols-t`) y escritorio (`--cols-d`). */
export function columnasCss(n: number, tableta = 3, escritorio = 5): Record<string, number> {
  return { '--cols-t': columnas(n, tableta), '--cols-d': columnas(n, escritorio) };
}
