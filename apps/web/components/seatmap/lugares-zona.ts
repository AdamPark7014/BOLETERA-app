import { alturasDeNiveles, lugaresDeZonas } from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';

/** Los lugares de una zona sin butaca numerada, como renglones que se pintan con trazo punteado: un guion por lugar. */
export type LugaresDeZona = {
  lineas: [number, number][][];
  paso: number;
  /** Dónde va el nombre de una zona que rodea al escenario: su centro cae en el escenario, no en ella. */
  rotulo?: [number, number];
  /** Ancho de ese anillo, en unidades del plano. */
  grosor?: number;
};

/** Lado del cuadrito, en proporción al paso entre lugares. */
export const LADO_LUGAR = 0.68;

/**
 * Para planos sin ninguna butaca: ahí el cupo de cada zona se dibuja lugar por lugar, igual que en el 3D. Con `mixtos`,
 * también las zonas de pie de un plano que además tiene butacas (la página del recinto, que solo enseña).
 */
export function lugaresPorZona(mapa: SeatMapData, mixtos = false): Map<string, LugaresDeZona> {
  const out = new Map<string, LugaresDeZona>();
  const stage = mapa.venue?.stage;
  if (!stage || (!mixtos && mapa.sections.some((s) => s.seats.length > 0))) return out;
  const zonas = mapa.sections.flatMap((s) =>
    s.shape && !s.seats.length && (s.capacity ?? 0) > 0
      ? [{ id: s.id, points: s.shape.points, capacity: s.capacity!, levelId: s.levelId }]
      : []
  );
  for (const z of lugaresDeZonas(zonas, stage, alturasDeNiveles(mapa.venue?.levels))) {
    const media = (z.paso * LADO_LUGAR) / 2;
    const lineas: [number, number][][] = [];
    for (const fila of z.filas)
      for (const { lugares } of fila.tramos) {
        const a = lugares[0]!;
        const b = lugares.at(-1)!;
        // El trazo empieza y acaba media butaca afuera del primer y del último lugar: así cada guion queda centrado en el suyo.
        const sentido = lugares.length > 1 && (b.x - a.x) * -a.fy + (b.y - a.y) * a.fx < 0 ? -1 : 1;
        lineas.push([
          [a.x + a.fy * media * sentido, a.y - a.fx * media * sentido],
          ...lugares.map((l): [number, number] => [l.x, l.y]),
          [b.x - b.fy * media * sentido, b.y + b.fx * media * sentido],
        ]);
      }
    let rotulo: [number, number] | undefined;
    if (z.anillo) {
      // Arriba del anillo, a media zona.
      const { frente, atras } = z.filas[Math.floor((z.filas.length - 1) / 2)]!.piso[0]!;
      const i = frente.reduce((m, p, k) => (p[1] < frente[m]![1] ? k : m), 0);
      const lejos = z.filas.length % 2 ? 0.5 : 1;
      rotulo = [
        frente[i]![0] + (atras[i]![0] - frente[i]![0]) * lejos,
        frente[i]![1] + (atras[i]![1] - frente[i]![1]) * lejos,
      ];
    }
    out.set(z.id, {
      lineas,
      paso: z.paso,
      rotulo,
      grosor: z.anillo ? z.fondo * z.filas.length : undefined,
    });
  }
  return out;
}
