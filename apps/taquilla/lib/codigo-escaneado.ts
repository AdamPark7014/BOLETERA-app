/**
 * Lo que llega de la cámara o del lector USB, en lo que la caja sabe buscar.
 *
 * - El QR del boleto es JSON compacto `{v,t,e,s}`: `t` es el id del boleto (el API lo acepta en /taquilla/scan).
 * - El código de barras impreso trae el código del boleto (`BLT-…`) o el folio del recibo (`RCP-ORD-…`).
 * - Algunos lectores USB mandan espacios o saltos de línea de más.
 */
export type CodigoEscaneado = {
  /** Texto para el buscador (lo que ve el cajero en el campo). */
  texto: string;
  /** Id del boleto si vino del QR firmado; hay que resolverlo con /taquilla/scan. */
  ticketId: string | null;
};

export function leerCodigo(raw: string): CodigoEscaneado | null {
  const text = raw.replace(/[\r\n\t]+/g, '').trim();
  if (!text) return null;
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as { t?: unknown };
      if (typeof parsed.t === 'string' && parsed.t.trim()) {
        return { texto: parsed.t.trim(), ticketId: parsed.t.trim() };
      }
    } catch {
      /* no era el QR del boleto: se busca tal cual */
    }
    return null;
  }
  return { texto: text, ticketId: null };
}

/**
 * Lector USB (teclado): teclea muy rápido y cierra con Enter. Devuelve si una tecla pertenece a una ráfaga del
 * lector, para acumularla aunque el foco no esté en el campo. `gapMs` separa al lector (≈5–30 ms por tecla) de una
 * persona (más de 80 ms).
 */
export function esRafagaDeLector(anteriorMs: number, ahoraMs: number, gapMs = 80): boolean {
  return ahoraMs - anteriorMs <= gapMs;
}
