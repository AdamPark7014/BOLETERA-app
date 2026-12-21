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
