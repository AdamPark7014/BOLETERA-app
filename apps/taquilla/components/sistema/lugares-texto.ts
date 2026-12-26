/** Fila y número de una butaca a partir de su etiqueta («F-11») y su fila del mapa. */
export function asientoDe(s: { id: string; label?: string; row?: string }): {
  fila: string;
  numero: string;
} {
  const label = (s.label ?? '').trim();
  const m = /^(.*?)[-\s]?(\d+[A-Za-z]?)$/.exec(label);
  return {
    fila: (s.row ?? m?.[1] ?? '').toString().trim(),
    numero: m?.[2] ?? (label || '·'),
  };
}

/** «Fila F · Asiento 11» en la cuenta; sin fila (general o palco sin filas) se usa la etiqueta tal cual. */
export function lineaAsiento(s: { id: string; label?: string; row?: string }): string {
  const { fila, numero } = asientoDe(s);
  return fila ? `Fila ${fila} · Asiento ${numero}` : `Asiento ${numero}`;
}

/** «Fila F · 11 y 12» (o «2 filas») para la barra de cobro y la franja del cobro. */
export function resumenLugares(
  asientos: readonly { id: string; label?: string; row?: string }[]
): string {
  if (!asientos.length) return '';
  const porFila = new Map<string, string[]>();
  for (const a of asientos) {
    const { fila, numero } = asientoDe(a);
    porFila.set(fila, [...(porFila.get(fila) ?? []), numero]);
  }
  if (porFila.size > 2) return `${porFila.size} filas`;
  return [...porFila]
    .map(([fila, nums]) => {
      nums.sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
      const lista =
        // Espacios duros: «1 y 2» baja entero de renglón.
        nums.length === 1
          ? nums[0]!
          : `${nums.slice(0, -1).join(', ')}\u00a0y\u00a0${nums[nums.length - 1]}`;
      return fila ? `Fila ${fila} · ${lista}` : lista;
    })
    .join(' · ');
}
