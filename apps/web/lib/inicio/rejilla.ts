// Cuántos carteles se ven y en cuántas columnas, según la cantidad y el ancho de pantalla: la última fila siempre sale
// completa (nunca quedan huecos a la derecha). Lo que sobra se esconde solo en esa pantalla y el enlace «Ver todos» lo lleva.

export type ClaseRejilla = 'ancha' | 'media' | 'tableta';

export type PlanRejilla = { visibles: number; columnas: number };

/** Columnas máximas por clase: ancha (≥ 1441 px) 4, media (1101–1440 px) 3, tableta (721–1100 px) 2. */
const MAX_COLUMNAS: Record<ClaseRejilla, number> = { ancha: 4, media: 3, tableta: 2 };

/**
 * Elige columnas para que la última fila salga completa: primero la distribución que enseña todos los carteles en
 * 3 filas o menos (6 en pantalla ancha son 3 + 3, no 4 + 2); si no hay, la de más columnas que enseñe al menos el 70 %
 * (5 en ancha son 4 y uno queda fuera); y, en último caso, la que enseñe más. Con menos carteles que columnas, una fila.
 */
export function planRejilla(n: number, clase: ClaseRejilla): PlanRejilla {
  if (n <= 0) return { visibles: 0, columnas: 1 };
  const max = MAX_COLUMNAS[clase];
  if (n <= max) return { visibles: n, columnas: n };
  const opciones: PlanRejilla[] = [];
  for (let c = max; c >= 2; c--) opciones.push({ visibles: n - (n % c), columnas: c });
  const exacta = opciones.find((o) => o.visibles === n && o.visibles / o.columnas <= 3);
  if (exacta) return exacta;
  const casi = opciones.find((o) => o.visibles / n >= 0.7);
  if (casi) return casi;
  return opciones.reduce((a, b) => (b.visibles > a.visibles ? b : a));
}

export type RejillaSemana = Record<ClaseRejilla, PlanRejilla>;

export const rejillaSemana = (n: number): RejillaSemana => ({
  ancha: planRejilla(n, 'ancha'),
  media: planRejilla(n, 'media'),
  tableta: planRejilla(n, 'tableta'),
});

/** Letras de las clases en las que el cartel `indice` (desde 0) queda fuera: `a`ncha, `m`edia, `t`ableta. */
export function ocultoEn(indice: number, r: RejillaSemana): string {
  return (
    (indice >= r.ancha.visibles ? 'a' : '') +
    (indice >= r.media.visibles ? 'm' : '') +
    (indice >= r.tableta.visibles ? 't' : '')
  );
}
