// Color de cada zona del recinto en la tienda v5: una rampa que sale del matiz del evento donde lo más caro brilla en
// champaña y lo más barato queda en el tono profundo; el matiz se corre hacia el rojo/magenta conforme baja el precio
// para que las zonas se distingan por color y no solo por brillo. Mismo precio, mismo color. Sin imports: se prueba
// con node --test.

export const CHAMPANA_ZONA = '#F3E2BF';

type OfertaConPrecio = { id: string; basePrice: string | number; allInPrice?: number | null };

const precioDe = (o: OfertaConPrecio): number => Number(o.allInPrice ?? o.basePrice) || 0;

/** hsl (h 0-360, s y l 0-100) a «#rrggbb»: el mapa de butacas solo entiende hex. */
export function hslAHex(h: number, s: number, l: number): string {
  const S = s / 100;
  const L = l / 100;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = L - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Cuánto se corre el matiz (en grados, hacia el rojo/magenta) del escalón más caro al más barato. */
const DERIVA_MATIZ = 64;

/**
 * Un tono de la rampa, en hex. `t` va de 0 (el escalón caro que sigue al champaña) a 1 (el más barato).
 * El brillo baja poco (74 → 52 %) para que una butaca libre se lea sobre fondo oscuro aun en la zona más barata.
 */
export function tonoDeRampa(hue: number, t: number, k = 1): string {
  const x = Math.min(1, Math.max(0, t));
  const sat = (92 - 14 * x) * (0.72 + 0.28 * k);
  const luz = 74 - 22 * x;
  const matiz = Math.round(hue) - DERIVA_MATIZ * x;
  return hslAHex(((matiz % 360) + 360) % 360, sat, luz);
}

/**
 * Mapa id de oferta → color. El escalón de precio más alto va en champaña; los demás bajan por la rampa del matiz.
 * Si todas las zonas cuestan lo mismo no hay escalón que ordenar: se alternan tres tonos para que sus vecinas se vean.
 */
export function tonosEvento(
  ofertas: readonly OfertaConPrecio[],
  hue = 38,
  k = 1
): Map<string, string> {
  const tonos = new Map<string, string>();
  if (!ofertas.length) return tonos;
  const precios = ofertas.map(precioDe);
  const escalones = [...new Set(precios)].sort((a, b) => b - a);
  if (escalones.length === 1) {
    ofertas.forEach((o, i) => tonos.set(o.id, tonoDeRampa(hue, [0, 0.5, 1][i % 3]!, k)));
    return tonos;
  }
  const resto = escalones.length - 1;
  ofertas.forEach((o, i) => {
    const rango = escalones.indexOf(precios[i]!);
    if (rango === 0) tonos.set(o.id, CHAMPANA_ZONA);
    // Con dos o tres precios la rampa arranca a la mitad: en un evento dorado el segundo quedaba junto al champaña.
    else tonos.set(o.id, tonoDeRampa(hue, resto <= 2 ? rango / 2 : (rango - 1) / (resto - 1), k));
  });
  return tonos;
}

/** Punto de color de un grupo de zonas: si sus secciones traen varios tonos, el punto los muestra todos. */
export function relleno(tonos: readonly (string | undefined)[]): string | undefined {
  const unicos = [...new Set(tonos.filter((c): c is string => Boolean(c)))];
  if (unicos.length <= 1) return unicos[0];
  const paso = 100 / unicos.length;
  return `conic-gradient(${unicos.map((c, i) => `${c} ${i * paso}% ${(i + 1) * paso}%`).join(', ')})`;
}
