/**
 * Bajar la lista de puerta por páginas. Al terminar COMPLETA se quita lo que ya no viene (reembolsado, anulado): si se
 * quedara guardado, la puerta sin red lo seguiría dejando pasar. Una descarga cortada no quita nada.
 */
export type PaginaDeLista<E> = { entries: E[]; nextCursor: string | null };

export async function bajarPaginas<E extends { id: string }, P extends PaginaDeLista<E>>(io: {
  pagina: (cursor: string | null) => Promise<P>;
  guardar: (pagina: P, total: number) => Promise<void>;
  quitarLoQueNoVino: (vinieron: ReadonlySet<string>) => Promise<void>;
  maxPaginas: number;
}): Promise<{ total: number; completa: boolean }> {
  const vinieron = new Set<string>();
  let cursor: string | null = null;
  let total = 0;
  for (let n = 0; n < io.maxPaginas; n += 1) {
    const pagina: P = await io.pagina(cursor);
    for (const entrada of pagina.entries) vinieron.add(entrada.id);
    total += pagina.entries.length;
    await io.guardar(pagina, total);
    cursor = pagina.nextCursor;
    if (!cursor) {
      await io.quitarLoQueNoVino(vinieron);
      return { total, completa: true };
    }
  }
  return { total, completa: false };
}
