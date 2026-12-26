/** Acomodo de las butacas de una zona en filas y columnas, para verlas por ventanas en cualquier ancho. */
/** `orden`: posición física en la fila (p. ej. la x del mapa). Sin ella se ordena por número. */
export type ButacaRejilla = { id: string; fila: string; numero: string; orden?: number };

export type FilaRejilla<B extends ButacaRejilla> = { fila: string; lugares: (B | null)[] };

const porNumero = new Intl.Collator('es-MX', { numeric: true, sensitivity: 'base' });

/** Filas en orden (A, B… AA) y cada una centrada contra la más larga, como se ve desde el escenario. */
export function armarRejilla<B extends ButacaRejilla>(butacas: readonly B[]): FilaRejilla<B>[] {
  const porFila = new Map<string, B[]>();
  for (const b of butacas) {
    const lista = porFila.get(b.fila);
    if (lista) lista.push(b);
    else porFila.set(b.fila, [b]);
  }
  const filas = [...porFila.entries()].sort(([a], [b]) =>
    a.length !== b.length ? a.length - b.length : porNumero.compare(a, b)
  );
  const largo = Math.max(0, ...filas.map(([, l]) => l.length));
  return filas.map(([fila, lista]) => {
    lista.sort((a, b) =>
      a.orden != null && b.orden != null ? a.orden - b.orden : porNumero.compare(a.numero, b.numero)
    );
    const antes = Math.floor((largo - lista.length) / 2);
    return {
      fila,
      lugares: [
        ...Array<null>(antes).fill(null),
        ...lista,
        ...Array<null>(largo - lista.length - antes).fill(null),
      ],
    };
  });
}

export function columnasDe(filas: readonly FilaRejilla<ButacaRejilla>[]): number {
  return filas[0]?.lugares.length ?? 0;
}

/** Deja la ventana dentro de la zona. */
export function acotarInicio(inicio: number, total: number, ventana: number): number {
  return Math.max(0, Math.min(inicio, total - ventana));
}
