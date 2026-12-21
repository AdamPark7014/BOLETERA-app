// Resumen de una sección para el panel del plano (butacas, filas y plazas accesibles).
// Sin React ni alias de ruta: se prueba con `node --test`.

type ButacaMin = { row?: string; metadata?: Record<string, unknown> };
type SeccionMin = { seats: readonly ButacaMin[]; shape?: unknown };

export type ResumenSeccion = {
  butacas: number;
  /** Filas distintas. */
  filas: number;
  /** «A–P», «7» o null si las butacas no traen fila. */
  rangoFilas: string | null;
  /** Plazas marcadas como accesibles (silla de ruedas y acompañantes), la misma regla que la auditoría. */
  accesibles: number;
  /** Zona de entrada general: sin butacas numeradas pero con forma. */
  general: boolean;
};

/** A, B … Z, AA: primero las más cortas, luego por orden natural (así «2» va antes que «10»). */
function compararFilas(a: string, b: string): number {
  return a.length - b.length || a.localeCompare(b, 'es', { numeric: true });
}

export function resumenDeSeccion(seccion: SeccionMin): ResumenSeccion {
  const filas = new Set<string>();
  let accesibles = 0;
  for (const butaca of seccion.seats) {
    const fila = butaca.row?.trim();
    if (fila) filas.add(fila);
    if (butaca.metadata?.accessible === true) accesibles += 1;
  }
  const orden = [...filas].sort(compararFilas);
  const primera = orden[0];
  const ultima = orden[orden.length - 1];
  return {
    butacas: seccion.seats.length,
    filas: filas.size,
    rangoFilas:
      primera === undefined ? null : primera === ultima ? primera : `${primera}–${ultima}`,
    accesibles,
    general: seccion.seats.length === 0 && Boolean(seccion.shape),
  };
}

/** Lo que va a la derecha de cada sección en la lista: la cuenta, o «General» si es de entrada general. */
export function conteoDeSeccion(seccion: SeccionMin): string {
  const resumen = resumenDeSeccion(seccion);
  if (resumen.general) return 'General';
  return resumen.butacas.toLocaleString('es-MX');
}
