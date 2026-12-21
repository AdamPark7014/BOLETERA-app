/**
 * Lugar del boleto en palabras de ventanilla.
 *
 * El API manda `Sección-Fila-Asiento` («Luneta Derecha-C-2») y, para entrada general, `Sección-GA-9`. Esa «GA-9» no es
 * una fila ni un asiento: es el consecutivo de la entrada. Se muestra «Entrada general», sin «Fila GA · Asiento 9».
 */
export function seatText(raw: string | null | undefined): string | null {
  const value = String(raw ?? '').trim();
  if (!value || value === 'ORDER') return null;
  if (value === 'GA') return 'Entrada general';
  const parts = value.split('-');
  if (parts.length >= 3) {
    const seat = parts[parts.length - 1];
    const row = parts[parts.length - 2];
    const zone = parts.slice(0, -2).join('-');
    if (row === 'GA') return zone ? `${zone} · Entrada general` : 'Entrada general';
    return `${zone} · Fila ${row} · Asiento ${seat}`;
  }
  return parts.join(' · ');
}

/** Igual que `seatText`, pero con un texto de respaldo en lugar de `null` (recibos). */
export function seatTextOr(raw: string | null | undefined, fallback = ''): string {
  return seatText(raw) ?? fallback;
}
