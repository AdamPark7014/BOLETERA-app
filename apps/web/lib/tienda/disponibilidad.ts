// Qué se puede afirmar del plano mientras llega la disponibilidad. Sin imports: se prueba con node --test.

/**
 * Falta detalle por butaca: se está pidiendo, falló, o llegó menos de lo que dice el aforo. Mientras tanto una butaca
 * sin dato no está ocupada: simplemente no se sabe.
 */
export function detallePendiente(p: {
  cargando: boolean;
  recibidos: number;
  /** Boletos del evento según los agregados; `null` si aún no llegan. */
  total: number | null;
}): boolean {
  return p.cargando || p.total === null || p.recibidos < p.total;
}

export type EstadoZona = 'libre' | 'pendiente' | 'agotada';

/** «Agotada» solo cuando los datos lo dicen. */
export function estadoZona(p: {
  libres: number;
  sinConfirmar: number;
  pendiente: boolean;
}): EstadoZona {
  if (p.libres > 0) return 'libre';
  return p.pendiente && p.sinConfirmar > 0 ? 'pendiente' : 'agotada';
}

/** Parte llena de una zona, contando solo las butacas de las que ya se sabe algo. */
export function ocupacionZona(p: {
  libres: number;
  total: number;
  sinConfirmar: number;
  pendiente: boolean;
}): number {
  const conocidas = p.total - (p.pendiente ? p.sinConfirmar : 0);
  return conocidas > 0 ? 1 - p.libres / conocidas : 0;
}
