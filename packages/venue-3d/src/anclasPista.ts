/**
 * Planos sin ninguna butaca (solo zonas de pie). El visor saca la escala, el encuadre y el tamaño de la sala de las butacas ya
 * proyectadas: sin ellas no sabía dónde poner las zonas y el recinto salía vacío. Aquí salen puntos de referencia sobre el contorno
 * de cada zona, en parejas a un paso de butaca; sirven para medir y nunca se dibujan ni se pueden tocar.
 */
export type ZonaConContorno = {
  id: string;
  points: [number, number][];
  capacity: number;
  levelId?: string;
};

export type Ancla = { id: string; x: number; y: number; levelId?: string };

/** Paso de una butaca (≈ 0.5 m) en un plano dibujado a escala (44 unidades por metro). */
const PASO = 22;
const PUNTOS_POR_LADO = 6;

const area = (p: [number, number][]) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    a += p[j]![0] * p[i]![1] - p[i]![0] * p[j]![1];
  return Math.abs(a / 2);
};

/** Un croquis sin escala (17,000 personas en un cuadro chico) encoge a la gente hasta que quepa; a escala se queda en `PASO`. */
export function pasoDePistas(zonas: ZonaConContorno[]): number {
  let superficie = 0;
  let gente = 0;
  for (const z of zonas) {
    superficie += area(z.points);
    gente += Math.max(0, z.capacity);
  }
  if (!(superficie > 0) || gente <= 0) return PASO;
  return Math.min(PASO, Math.sqrt(superficie / gente) * 0.85);
}

export function anclasDePistas(zonas: ZonaConContorno[]): Ancla[] {
  const validas = zonas.filter(
    (z) =>
      z.points.length >= 3 && z.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
  );
  const paso = pasoDePistas(validas);
  const out: Ancla[] = [];
  for (const z of validas) {
    z.points.forEach((a, i) => {
      const b = z.points[(i + 1) % z.points.length]!;
      const largo = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (largo < paso * 2) return;
      const ux = (b[0] - a[0]) / largo;
      const uy = (b[1] - a[1]) / largo;
      for (let k = 0; k < PUNTOS_POR_LADO; k++) {
        const d = (k / (PUNTOS_POR_LADO - 1)) * (largo - paso);
        out.push(
          {
            id: `ancla-${z.id}-${i}-${k}-0`,
            x: a[0] + ux * d,
            y: a[1] + uy * d,
            levelId: z.levelId,
          },
          {
            id: `ancla-${z.id}-${i}-${k}-1`,
            x: a[0] + ux * (d + paso),
            y: a[1] + uy * (d + paso),
            levelId: z.levelId,
          }
        );
      }
    });
  }
  return out;
}
