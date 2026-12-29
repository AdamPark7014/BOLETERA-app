// Cómo se nombran las zonas en la página de un recinto: las secciones de un mismo nivel, y sus lados, son una sola.

/** «Nivel 300 · 301», «Platea 103»… las secciones de un mismo nivel son una sola zona: un color y un botón, no cuarenta. */
const sinSeccion = (nombre: string) => {
  const [zona = nombre, seccion = ''] = nombre.split(' · ');
  return /^\d/.test(seccion) ? zona : zona.replace(/\s+\d{2,4}$/, '');
};

const LADO = /\s+(derech[oa]|izquierd[oa])$/i;
const CENTRO = /\s+central$/i;

/**
 * De cada sección a su zona. «Luneta Derecha», «Luneta Izquierda» y «Luneta Central» son «Luneta»; un «Balcón Central»
 * sin lados con el mismo nombre se queda como está, para no confundirlo con «Balcón Superior».
 */
export function zonasDeRecinto(nombres: readonly string[]): (nombre: string) => string {
  const conLados = new Set(
    nombres
      .map(sinSeccion)
      .filter((n) => LADO.test(n))
      .map((n) => n.replace(LADO, '').toLowerCase())
  );
  return (nombre) => {
    const zona = sinSeccion(nombre);
    if (LADO.test(zona)) return zona.replace(LADO, '');
    const base = zona.replace(CENTRO, '');
    return conLados.has(base.toLowerCase()) ? base : zona;
  };
}
