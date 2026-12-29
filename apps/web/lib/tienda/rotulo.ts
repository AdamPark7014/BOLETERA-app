// Dónde cabe el nombre de una sección dentro de su figura. Se prueba con node --test.

type Punto = readonly [number, number];

export function dentro(x: number, y: number, pts: readonly Punto[]): boolean {
  let si = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) si = !si;
  }
  return si;
}

/** Los renglones, centrados en (cx, cy), quedan enteros dentro de la figura: se miran las orillas y el centro de cada uno. */
export function renglonesCaben(
  anchos: readonly number[],
  cx: number,
  cy: number,
  alto: number,
  pts: readonly Punto[]
): boolean {
  const arriba = cy - ((anchos.length - 1) * alto) / 2;
  const medio = alto * 0.36;
  return anchos.every((w, i) => {
    const y = arriba + i * alto;
    return [-w / 2, 0, w / 2].every(
      (dx) => dentro(cx + dx, y - medio, pts) && dentro(cx + dx, y + medio, pts)
    );
  });
}

/** Las formas de partir un nombre, de un renglón a uno por palabra: «Balcón Inferior / Izquierdo». */
export function cortesDe(nombre: string): string[][] {
  const p = nombre.split(' ');
  const cortes: string[][] = [[nombre]];
  for (let i = 1; i < p.length; i++) cortes.push([p.slice(0, i).join(' '), p.slice(i).join(' ')]);
  if (p.length === 3) cortes.push(p);
  return cortes;
}
