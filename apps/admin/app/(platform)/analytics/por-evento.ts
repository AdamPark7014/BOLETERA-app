// Orden de la lista «Por evento». Sin imports: se prueba con node --test.

export type VistaPorEvento = 'proximos' | 'vendidos' | 'pasados';

type Fila = { startsAt: string; status: string; soldQuantity?: number };

const inicio = (e: Fila) => Date.parse(e.startsAt) || 0;

/** Próximos: el que sigue primero. Más vendidos: solo lo que viene y ya vendió. Ya pasaron: el más reciente primero. */
export function ordenarPorEvento<T extends Fila>(
  eventos: readonly T[],
  vista: VistaPorEvento,
  ahora: number
): T[] {
  const vigentes = eventos.filter((e) => e.status !== 'CANCELLED' && e.status !== 'DRAFT');
  if (vista === 'pasados') {
    return vigentes.filter((e) => inicio(e) < ahora).sort((a, b) => inicio(b) - inicio(a));
  }
  const vienen = vigentes.filter((e) => inicio(e) >= ahora);
  return vista === 'proximos'
    ? vienen.sort((a, b) => inicio(a) - inicio(b))
    : vienen
        .filter((e) => (e.soldQuantity ?? 0) > 0)
        .sort((a, b) => (b.soldQuantity ?? 0) - (a.soldQuantity ?? 0) || inicio(a) - inicio(b));
}

/** «85 %», «<1 %» o «0 %». */
export function parteDe(parte: number, total: number): string {
  if (parte <= 0 || total <= 0) return '0 %';
  const pct = (parte / total) * 100;
  if (pct < 1) return '<1 %';
  // Con un lugar libre todavía no es «100 %».
  return `${parte < total ? Math.min(99, Math.round(pct)) : 100} %`;
}
