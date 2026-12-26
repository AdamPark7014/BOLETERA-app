/**
 * Geometría del plano único: de butacas reales (x, y del mapa) a formas de zona y escenario curvo.
 * Sin dependencias: recibe lo mínimo y vale para cualquier recinto (filas rectas, en arco o palcos al costado).
 */
export type PuntoButaca = { x: number; y: number; fila?: string };

export type SeccionGeometria = { id: string; butacas: readonly PuntoButaca[] };

export type EscenarioMapa = { x: number; y: number; width?: number; depth?: number } | null;

export type FormaSeccion = {
  id: string;
  /** Un trazo por fila; se pinta con `grosor` y remates redondos, así las filas se funden en la zona. */
  trazo: string;
  grosor: number;
  /** Centro de la sección, para rotularla. */
  cx: number;
  cy: number;
  /** Separación típica entre butacas, para el tamaño de los puntos. */
  paso: number;
};

export type Escenario = {
  forma: string;
  labio: string;
  rotuloX: number;
  rotuloY: number;
  /** Ancho de la orilla de arriba, donde va el rótulo. */
  ancho: number;
};

export type GeometriaPlanoSistema = {
  vista: { x: number; y: number; ancho: number; alto: number };
  secciones: FormaSeccion[];
  escenario: Escenario | null;
};

const f = (n: number) => (Math.round(n * 10) / 10).toString();

function mediana(valores: number[]): number {
  if (!valores.length) return 0;
  const orden = [...valores].sort((a, b) => a - b);
  return orden[Math.floor(orden.length / 2)]!;
}

const distancia = (a: PuntoButaca, b: PuntoButaca) => Math.hypot(a.x - b.x, a.y - b.y);

/** Las butacas de cada fila, ordenadas a lo largo de su eje más largo (una fila de palco va en vertical). */
function filasDe(butacas: readonly PuntoButaca[]): PuntoButaca[][] {
  const porFila = new Map<string, PuntoButaca[]>();
  for (const b of butacas) {
    const clave = b.fila ?? '';
    const lista = porFila.get(clave);
    if (lista) lista.push(b);
    else porFila.set(clave, [b]);
  }
  return [...porFila.values()].map((fila) => {
    const xs = fila.map((b) => b.x);
    const ys = fila.map((b) => b.y);
    const horizontal = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    return fila.sort((a, b) => (horizontal ? a.x - b.x : a.y - b.y));
  });
}

function formaSeccion(seccion: SeccionGeometria): FormaSeccion | null {
  if (!seccion.butacas.length) return null;
  const filas = filasDe(seccion.butacas);
  const enFila: number[] = [];
  for (const fila of filas) {
    for (let i = 1; i < fila.length; i += 1) enFila.push(distancia(fila[i - 1]!, fila[i]!));
  }
  const centros = filas
    .map((fila) => ({
      x: fila.reduce((s, b) => s + b.x, 0) / fila.length,
      y: fila.reduce((s, b) => s + b.y, 0) / fila.length,
    }))
    .sort((a, b) => a.y - b.y);
  const entreFilas = mediana(centros.slice(1).map((c, i) => distancia(centros[i]!, c)));
  const paso = mediana(enFila) || entreFilas || 20;
  const grosor = Math.min(Math.max(paso, entreFilas) * 1.12, paso * 2.4);
  // Un hueco de más de 2.5 pasos es un pasillo: la zona se parte ahí en vez de taparlo.
  const trazo = filas
    .map((fila) =>
      fila
        .map((b, i) => {
          const salta = i === 0 || distancia(fila[i - 1]!, b) > paso * 2.5;
          const punto = `${salta ? 'M' : 'L'}${f(b.x)} ${f(b.y)}`;
          const solo = salta && (i === fila.length - 1 || distancia(b, fila[i + 1]!) > paso * 2.5);
          return solo ? `${punto}h0.01` : punto;
        })
        .join('')
    )
    .join('');
  const n = seccion.butacas.length;
  return {
    id: seccion.id,
    trazo,
    grosor,
    paso,
    cx: seccion.butacas.reduce((s, b) => s + b.x, 0) / n,
    cy: seccion.butacas.reduce((s, b) => s + b.y, 0) / n,
  };
}

function formaEscenario(cx: number, abajo: number, ancho: number): Escenario {
  const alto = ancho * 0.26;
  const arriba = abajo - alto;
  const hombro = arriba + ancho * 0.165;
  const control = arriba + ancho * 0.35;
  const izq = cx - ancho / 2;
  const der = cx + ancho / 2;
  const labio = `M${f(izq)} ${f(hombro)}Q${f(cx)} ${f(control)} ${f(der)} ${f(hombro)}`;
  return {
    forma: `M${f(cx - ancho * 0.425)} ${f(arriba)}H${f(cx + ancho * 0.425)}L${f(der)} ${f(hombro)}Q${f(cx)} ${f(control)} ${f(izq)} ${f(hombro)}Z`,
    labio,
    rotuloX: cx,
    rotuloY: arriba + ancho * 0.11,
    ancho: ancho * 0.85,
  };
}

export function geometriaPlano(
  secciones: readonly SeccionGeometria[],
  escenarioMapa: EscenarioMapa = null
): GeometriaPlanoSistema {
  const formas = secciones.map(formaSeccion).filter((s): s is FormaSeccion => s != null);
  const todas = secciones.flatMap((s) => [...s.butacas]);
  if (!todas.length) {
    return { vista: { x: 0, y: 0, ancho: 344, alto: 292 }, secciones: [], escenario: null };
  }
  const margen = Math.max(...formas.map((s) => s.grosor)) / 2 + 4;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of todas) {
    minX = Math.min(minX, b.x);
    maxX = Math.max(maxX, b.x);
    minY = Math.min(minY, b.y);
    maxY = Math.max(maxY, b.y);
  }
  const total = maxX - minX || 1;
  const centroX =
    escenarioMapa?.width != null ? escenarioMapa.x + escenarioMapa.width / 2 : (minX + maxX) / 2;
  // El escenario del mapa manda; sin él, va arriba de la primera fila de las butacas del centro.
  const alCentro = todas.filter((b) => Math.abs(b.x - centroX) <= total * 0.2);
  const primera = Math.min(...(alCentro.length ? alCentro : todas).map((b) => b.y));
  const ancho = Math.min(
    Math.max(escenarioMapa?.width ?? total * 0.46, total * 0.42),
    total * 0.62
  );
  const tope = primera - margen - 4;
  const abajo = escenarioMapa ? Math.min(escenarioMapa.y + (escenarioMapa.depth ?? 0), tope) : tope;
  const escenario = formaEscenario(centroX, abajo, ancho);
  const arriba = Math.min(minY - margen, abajo - ancho * 0.26 - 4);
  const izquierda = Math.min(minX - margen, centroX - ancho / 2 - 4);
  const derecha = Math.max(maxX + margen, centroX + ancho / 2 + 4);
  return {
    vista: { x: izquierda, y: arriba, ancho: derecha - izquierda, alto: maxY + margen - arriba },
    secciones: formas,
    escenario,
  };
}

/** Escalón de color (0 = lo más caro) según el precio de cada zona. */
export function tonosPorPrecio(
  zonas: readonly { id: string; precio: number }[]
): Map<string, number> {
  const precios = [...new Set(zonas.map((z) => z.precio))].sort((a, b) => b - a);
  return new Map(
    zonas.map((z) => {
      const i = precios.indexOf(z.precio);
      return [z.id, precios.length > 1 ? Math.round((i * 7) / (precios.length - 1)) : 3];
    })
  );
}
