/**
 * La butaca «de en medio» de una zona: en la fila que queda a media distancia del escenario, la del centro. Sirve para
 * enseñar cómo se ve desde esa zona sin prometer un lugar en particular.
 */
export function asientoTipico(
  asientos: { id: string; x: number; y: number }[],
  escenario?: { x: number; y: number; width?: number } | null
): string | null {
  if (asientos.length === 0) return null;
  const ex = escenario ? escenario.x + (escenario.width ?? 0) / 2 : 0;
  const ey = escenario?.y ?? 0;
  const porDistancia = [...asientos].sort(
    (a, b) => Math.hypot(a.x - ex, a.y - ey) - Math.hypot(b.x - ex, b.y - ey)
  );
  const medio = porDistancia[Math.floor(porDistancia.length / 2)]!;
  const lejos = Math.hypot(medio.x - ex, medio.y - ey);
  // Entre las butacas a una distancia parecida, la más centrada frente al escenario.
  const banda = porDistancia.filter(
    (s) => Math.abs(Math.hypot(s.x - ex, s.y - ey) - lejos) <= Math.max(20, lejos * 0.15)
  );
  return banda.sort((a, b) => Math.abs(a.x - ex) - Math.abs(b.x - ex))[0]!.id;
}
