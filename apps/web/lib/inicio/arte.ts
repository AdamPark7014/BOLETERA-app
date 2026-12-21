// Arte del evento (`artwork`) listo para pintar: qué archivo, en qué formatos y a qué anchos, con qué punto focal.
// Contrato: docs/ARTE-DEL-EVENTO.md. Las rutas del arte llegan relativas a la API; la web las reescribe en next.config.

import type { ArchivosArte, ArteLite, NombreVariante, Tono } from './tipos.ts';

export function archivosDe(
  arte: ArteLite | null | undefined,
  variante: NombreVariante,
  conTitulo = false
): ArchivosArte | null {
  const v = arte?.variants?.[variante];
  if (!v) return null;
  if (conTitulo && v.titled) return v.titled;
  return v.clean ?? null;
}

/** `srcset` de un formato: los anchos menores con `?w=` y el archivo grande sin parámetro. */
export function srcsetDe(a: ArchivosArte, ext: 'avif' | 'webp' | 'jpg'): string {
  const base = a[ext];
  const menores = [...new Set(a.widths ?? [])]
    .filter((w) => w > 0 && w < a.width)
    .sort((x, y) => x - y)
    .map((w) => `${base}?w=${w} ${w}w`);
  return [...menores, `${base} ${a.width}w`].join(', ');
}

/** `src` de respaldo (JPG): el ancho menor que cubra `ancho`, o el grande. */
export function srcJpg(a: ArchivosArte, ancho: number): string {
  const w = [...(a.widths ?? [])].sort((x, y) => x - y).find((n) => n >= ancho && n < a.width);
  return w ? `${a.jpg}?w=${w}` : a.jpg;
}

/** Punto focal de esta imagen; si no trae, el del evento; si no, un centro algo alto (donde suele estar la cara). */
export function focoDe(a: ArchivosArte | null, arte: ArteLite | null | undefined) {
  const f = a?.focal ?? arte?.focal;
  const x = typeof f?.x === 'number' ? f.x : 0.5;
  const y = typeof f?.y === 'number' ? f.y : 0.4;
  return { x: acotar(x, 0, 1), y: acotar(y, 0, 1) };
}

export const acotar = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** `object-position` en porcentaje a partir de un foco. */
export const posicionDe = (f: { x: number; y: number }) =>
  `${Math.round(f.x * 100)}% ${Math.round(f.y * 100)}%`;

/**
 * Matiz del evento y cuánta saturación lleva su fondo. Los cálidos (rojos, naranjas, dorados) se apagan para que
 * un evento sin color propio no quede «café»; los fríos van a todo color. Sin arte, el dorado de la marca (38).
 */
export function tonoDe(arte: ArteLite | null | undefined): Tono {
  const raw = arte?.eventHue;
  const h =
    typeof raw === 'number' && Number.isFinite(raw) ? ((Math.round(raw) % 360) + 360) % 360 : 38;
  let k = 1;
  if (h >= 11 && h <= 65) k = 0.42;
  else if (h >= 330 || h <= 10) k = 0.5;
  else if (h >= 66 && h <= 160) k = 0.8;
  return { h, k };
}

/**
 * Cuánto mover el arte del héroe para que la cara no quede bajo el texto.
 * En escritorio el arte ocupa el 76 % derecho y el texto vive abajo a la izquierda: si la cara cae a la izquierda del
 * 58 % del ancho se corre a la derecha, y si cae por debajo del 40 % del alto del arte se sube. En el teléfono el
 * texto va abajo: solo se sube el arte. Los números son % del propio arte (`translate`).
 */
export function ajusteHeroe(
  focoWeb: { x: number; y: number },
  focoPhone: { x: number; y: number }
) {
  const caraX = 0.24 + 0.76 * focoWeb.x;
  const dx = caraX < 0.58 ? acotar(((0.58 - caraX) / 0.76) * 100, 0, 30) : 0;
  const dy = focoWeb.y > 0.4 ? -acotar((focoWeb.y - 0.4) * 100, 0, 34) : 0;
  const dyp = focoPhone.y > 0.34 ? -acotar((focoPhone.y - 0.34) * 100, 0, 30) : 0;
  return {
    dx: Math.round(dx * 10) / 10,
    dy: Math.round(dy * 10) / 10,
    dyp: Math.round(dyp * 10) / 10,
  };
}
