import { withoutNote, zoneFamily } from '@/lib/zone-family';

/**
 * Etiquetas de asiento para leerse en voz alta.
 *
 * El nombre de la sección trae pegado el aviso de vista («Nivel 300 · 301 · Visibilidad limitada»). Repetirlo en
 * cada asiento del resumen volvía el pago un párrafo ilegible; el aviso se dice una sola vez (`seatNote`).
 */

/** Quita el aviso de vista de una etiqueta de asiento: «Nivel 300 · 301 · Visibilidad limitada · Fila A · Asiento 3». */
export function plainSeatLabel(label: string): string {
  return withoutNote(label);
}

/** El aviso de vista que viaja en alguna de las etiquetas (o null). Se enseña aparte, una sola vez. */
export function seatNote(labels: readonly string[]): string | null {
  for (const label of labels) {
    const { note } = zoneFamily(label);
    if (note) return note;
  }
  return null;
}

/** «Asientos 5 y 6», «Asientos 5, 6 y 7». */
function seatRange(numbers: string[]): string {
  if (numbers.length === 1) return `Asiento ${numbers[0]}`;
  const head = numbers.slice(0, -1).join(', ');
  return `Asientos ${head} y ${numbers[numbers.length - 1]}`;
}

/**
 * Junta los asientos de la misma sección y fila:
 * «Nivel 300 · 301 · Fila A · Asiento 5» + «… · Asiento 6» → «Nivel 300 · 301 · Fila A · Asientos 5 y 6».
 * Lo que no tiene ese formato («Pista General · 1») se deja igual. Solo para mostrar: el carrito sigue por asiento.
 */
export function compactSeatLabels(labels: readonly string[]): string[] {
  const out: (string | { prefix: string; numbers: string[] })[] = [];
  const groups = new Map<string, { prefix: string; numbers: string[] }>();
  for (const raw of labels) {
    const label = plainSeatLabel(raw);
    const match = /^(.*· Fila [^·]+)· Asiento (.+)$/.exec(label);
    if (!match) {
      out.push(label);
      continue;
    }
    const prefix = match[1]!.trim();
    let group = groups.get(prefix);
    if (!group) {
      group = { prefix, numbers: [] };
      groups.set(prefix, group);
      out.push(group);
    }
    group.numbers.push(match[2]!.trim());
  }
  return out.map((entry) =>
    typeof entry === 'string' ? entry : `${entry.prefix} · ${seatRange(entry.numbers)}`
  );
}

/** «asiento 17», «asientos 17 y 18», «asientos 17, 18 y 19» (minúscula: va tras «Fila A,»). */
function seatPhrase(numbers: string[]): string {
  if (numbers.length === 1) return `asiento ${numbers[0]}`;
  return `asientos ${numbers.slice(0, -1).join(', ')} y ${numbers[numbers.length - 1]}`;
}

/** «Zona · Fila C · Asiento 11» o, sin la palabra, «Zona · Fila C · 11». */
const FILA_ASIENTO = /^(.*?)\s*·\s*Fila ([^·]+?)\s*·\s*(?:Asientos?\s+)?(.+)$/;

/** «11», «11 y 12», «11, 12 y 13». */
function numerosJuntos(numbers: string[]): string {
  if (numbers.length === 1) return numbers[0]!;
  return `${numbers.slice(0, -1).join(', ')} y ${numbers[numbers.length - 1]}`;
}

/**
 * Un renglón por zona y fila, en el orden de la compra: «Preferente Derecho · Fila C · 11 y 12». Lo que no trae fila y
 * asiento (zona general) va en `others`, igual que en `describeSeats`.
 */
export function seatSummaryLines(labels: readonly string[]): { lines: string[]; others: string[] } {
  const rows = new Map<string, { head: string; numbers: string[] }>();
  const others: string[] = [];
  for (const raw of labels) {
    const label = plainSeatLabel(raw);
    const match = FILA_ASIENTO.exec(label);
    if (!match) {
      others.push(label);
      continue;
    }
    const head = `${match[1]!.trim()} · Fila ${match[2]!.trim()}`;
    const row = rows.get(head) ?? { head, numbers: [] };
    rows.set(head, row);
    row.numbers.push(match[3]!.trim());
  }
  return {
    lines: [...rows.values()].map((r) => `${r.head} · ${numerosJuntos(r.numbers)}`),
    others,
  };
}

export type SeatDescription = {
  /** Una entrada por zona: la zona se dice una vez y debajo van sus filas («Fila A, asientos 17 y 18»). */
  groups: { zone: string; rows: string[] }[];
  /** Etiquetas que no traen fila y asiento (zona general): se muestran tal cual. */
  others: string[];
  /** Aviso de vista («Visibilidad limitada»), una sola vez y aparte. */
  note: string | null;
};

/**
 * Resumen legible de los asientos de una compra:
 * «Nivel 300 · 301 · Visibilidad limitada · Fila A · Asiento 17» + «… Asiento 18»
 *   → zona «Nivel 300 · 301», fila «Fila A, asientos 17 y 18», aviso «Visibilidad limitada».
 */
export function describeSeats(labels: readonly string[]): SeatDescription {
  const note = seatNote(labels);
  const zones = new Map<string, Map<string, string[]>>();
  const others: string[] = [];
  for (const raw of labels) {
    const label = plainSeatLabel(raw);
    const match = FILA_ASIENTO.exec(label);
    if (!match) {
      others.push(label);
      continue;
    }
    const zone = match[1]!.trim();
    const row = match[2]!.trim();
    const rows = zones.get(zone) ?? new Map<string, string[]>();
    zones.set(zone, rows);
    rows.set(row, [...(rows.get(row) ?? []), match[3]!.trim()]);
  }
  const groups = [...zones.entries()].map(([zone, rows]) => ({
    zone,
    rows: [...rows.entries()].map(([row, numbers]) => `Fila ${row}, ${seatPhrase(numbers)}`),
  }));
  return { groups, others, note };
}
