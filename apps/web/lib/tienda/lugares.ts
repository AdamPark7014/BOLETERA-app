// Cómo se dicen los lugares elegidos y qué zona lleva cada color. Se prueba con node --test.

import { withoutNote, zoneFamily } from '../zone-family.ts';

export type Butaca = {
  label: string;
  row?: string | null;
  sectionName?: string | null;
};

const lista = new Intl.ListFormat('es-MX', { type: 'conjunction' });

/** «A-15» en la fila A es el 15: la fila ya va dicha aparte. */
export function numeroDe({ label, row }: Butaca): string {
  const fila = row?.trim();
  return fila && label.startsWith(`${fila}-`) ? label.slice(fila.length + 1) : label;
}

/** «15 y 16»; tres o más seguidos, «15 al 18». */
function decirNumeros(numeros: string[]): string {
  const n = numeros.map(Number);
  if (n.some((x) => !Number.isInteger(x))) return lista.format(numeros);
  const orden = [...n].sort((a, b) => a - b);
  const seguidos = orden.every((x, i) => i === 0 || x === orden[i - 1]! + 1);
  return seguidos && orden.length > 2
    ? `${orden[0]} al ${orden.at(-1)}`
    : lista.format(orden.map(String));
}

/** «Nivel 300 · 303 · Fila A · 15 y 16»: un renglón por sección y fila, en el orden en que se eligieron. */
export function decirLugares(butacas: readonly Butaca[]): string[] {
  const grupos = new Map<string, { zona: string; fila: string; numeros: string[] }>();
  for (const b of butacas) {
    const zona = b.sectionName ? withoutNote(b.sectionName) : '';
    const fila = b.row?.trim() ?? '';
    const clave = `${zona}|${fila}`;
    const g = grupos.get(clave) ?? { zona, fila, numeros: [] };
    g.numeros.push(numeroDe(b));
    grupos.set(clave, g);
  }
  return [...grupos.values()].map((g) =>
    [g.zona, g.fila ? `Fila\u00a0${g.fila}` : '', decirNumeros(g.numeros)]
      .filter(Boolean)
      .join(' · ')
  );
}

/** Qué zonas cuestan ese precio: «Platea y Nivel 300». Con vista limitada en todas, lo dice. */
export function zonasDelPrecio(nombres: readonly string[]): string {
  const partes = nombres.map(zoneFamily);
  const familias = lista.format([...new Set(partes.map((p) => p.family))]);
  const nota = partes[0]?.note;
  return nota && partes.every((p) => p.note) ? `${familias} · ${nota.toLowerCase()}` : familias;
}
