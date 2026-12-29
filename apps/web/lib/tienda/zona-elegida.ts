type ConNombre = { name?: string | null };

/**
 * La zona que se tocó: primero la que se llama exactamente así y, solo si no hay, la que se parece. Sin ese orden, tocar
 * «VIP» dejaba elegida «Gran VIP» cuando iba antes en la lista.
 */
export function buscarZona<T extends ConNombre>(
  lista: readonly T[],
  pedida: string,
  slugDe: (x: T) => string
): T | null {
  const p = pedida.trim().toLowerCase();
  if (!p) return null;
  const nombre = (x: T) => (x.name ?? '').toLowerCase();
  return (
    lista.find((x) => slugDe(x).toLowerCase() === p) ??
    lista.find((x) => nombre(x) === p) ??
    lista.find((x) => nombre(x).includes(p) || slugDe(x).toLowerCase().includes(p)) ??
    null
  );
}
