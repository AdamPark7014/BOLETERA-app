/**
 * Nivel de detalle del render según el equipo. El teléfono va fluido (sin oclusión ambiental ni
 * reflejos); el escritorio con tarjeta decente se lleva todo.
 */
export type RenderQuality = 'low' | 'medium' | 'high';

export function detectQuality(compact = false): RenderQuality {
  if (typeof window === 'undefined') return 'medium';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const small = window.innerWidth < 768;
  if (coarse || small) return 'low';
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if (compact || cores < 6 || mem < 4) return 'medium';
  return 'high';
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
