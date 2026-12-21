import * as THREE from 'three';

/**
 * Colores de zona para una capa del dibujo realista: el mismo matiz del plano 2D (`seat.color` tal cual lo manda el mapa, sin el recorte
 * de saturación del dibujo de siempre) pero más vivo y con las zonas bien separadas: en una sala a oscuras la luz se come el color, y la
 * rampa dorada de las apps (de taupe a champaña) tiene escalones muy parecidos entre sí. La luminosidad (en sRGB) se estira un poco entre la
 * zona más oscura del mapa y la más clara, y la saturación sube al doble.
 */
export function zonasVivas(colores: Iterable<string>): Map<string, string> {
  const lista = Array.from(new Set(colores));
  const hsl = lista.map((c) => {
    const k = new THREE.Color(c);
    const o = { h: 0, s: 0, l: 0 };
    k.getHSL(o, THREE.SRGBColorSpace);
    return o;
  });
  let lmin = Infinity;
  let lmax = -Infinity;
  for (const o of hsl) {
    lmin = Math.min(lmin, o.l);
    lmax = Math.max(lmax, o.l);
  }
  const rango = lmax - lmin;
  const out = new Map<string, string>();
  lista.forEach((c, i) => {
    const o = hsl[i]!;
    const t = rango > 0.02 ? (o.l - lmin) / rango : 0.5;
    const k = new THREE.Color();
    // En sRGB (lo que se ve): saturación al doble y luminosidad entre un tono medio (la zona más barata) y uno claro (la más cara).
    k.setHSL(
      o.h,
      Math.min(0.95, Math.max(o.s * 2 + 0.1, 0.55)),
      0.5 + 0.2 * t,
      THREE.SRGBColorSpace
    );
    out.set(c, `#${k.getHexString()}`);
  });
  return out;
}
