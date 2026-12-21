/**
 * CSV que abre bien en Excel en México (20-12-2026):
 *  - BOM UTF-8 al inicio: sin él Excel lee «Cortesía» como «CortesÃ­a».
 *  - Coma como separador (el separador de listas de Excel en México) y punto decimal; montos como número, sin
 *    símbolo de moneda ni separador de miles.
 *  - Fechas en hora de México, `AAAA-MM-DD HH:mm:ss`: Excel las reconoce con cualquier configuración regional.
 *  - Filas con CRLF (RFC 4180) y celdas con coma, comillas o saltos de línea entre comillas.
 *  - Una celda de texto que empieza con = + - @ (o tabulador o retorno) lleva un apóstrofo delante: el comprador
 *    escribe su nombre en el checkout y Excel ejecutaría como fórmula lo que empiece así. Los números no se tocan:
 *    un reembolso en negativo sigue siendo un número.
 */
export const CSV_BOM = '\uFEFF';

const MEXICO_TZ = 'America/Mexico_City';
const FORMULA_START = /^[=+\-@\t\r]/;

const mexicoParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: MEXICO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  // Reloj de 24 h: con el de 12 h la medianoche saldría «12» o «24».
  hourCycle: 'h23',
});

/** `AAAA-MM-DD HH:mm:ss` en hora de México. */
export function formatMexicoDateTime(date: Date): string {
  const parts = mexicoParts.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

/** Una celda lista para el archivo: citada si hace falta y sin posibilidad de ejecutarse como fórmula. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : formatMexicoDateTime(value);
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Archivo completo: BOM, encabezados y filas, cada una terminada en CRLF. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}

/** Filas que se piden a la base por vuelta al exportar. */
export const CSV_EXPORT_BATCH = 1000;
/** Tope de filas de una exportación. Si se llega, el archivo lo dice: ya no se corta en silencio. */
export const CSV_EXPORT_LIMIT = 100_000;

/**
 * Lee todas las filas de una consulta paginada por cursor (`id`), por lotes de `CSV_EXPORT_BATCH`, hasta `limit`.
 * Pide una fila de más para saber si había más sin traerlas todas. `fetchPage(take, cursor)` debe devolver, en el
 * mismo orden estable, las `take` filas que siguen al `cursor` (el `id` de la última fila leída).
 */
export async function readInBatches<T extends { id: string }>(
  fetchPage: (take: number, cursor?: string) => Promise<T[]>,
  limit: number = CSV_EXPORT_LIMIT
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  let cursor: string | undefined;
  while (rows.length < limit + 1) {
    const take = Math.min(CSV_EXPORT_BATCH, limit + 1 - rows.length);
    const page = await fetchPage(take, cursor);
    rows.push(...page);
    if (page.length < take) break;
    cursor = page[page.length - 1].id;
  }
  const truncated = rows.length > limit;
  if (truncated) rows.length = limit;
  return { rows, truncated };
}

/** Última fila del archivo cuando se llegó al tope: visible en Excel, sin romper las columnas de datos. */
export function csvTruncationNotice(limit: number): string {
  return `${csvCell(
    `Aviso: el archivo se cortó en ${limit} filas y hay más registros en el periodo. Acota las fechas y vuelve a exportar.`
  )}\r\n`;
}
