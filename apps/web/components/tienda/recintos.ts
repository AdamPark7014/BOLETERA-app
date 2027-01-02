/**
 * Vistas del recinto en 3D ya renderizadas (las mismas del visor), para pintarlas desde el primer cuadro sin cargar el 3D.
 * Solo los recintos que ya tienen render; los demás muestran la banda sin imagen.
 */
/** `evento`: el render trae al artista en la pantalla del escenario; solo vale para ese evento (prefijo del slug). */
type Render = {
  ancha: string;
  tel: string;
  /** Las mismas vistas al doble, para monitores grandes y pantallas retina (`srcset`). */
  anchaSet: string;
  telSet: string;
  asiento?: string;
  asientoAlt: string;
  evento?: string;
};

const RENDERS: Record<string, Render> = {
  'auditorio metropolitano': {
    ancha: '/tienda/recintos/auditorio-metropolitano/ancha.webp',
    tel: '/tienda/recintos/auditorio-metropolitano/tel.webp',
    anchaSet:
      '/tienda/recintos/auditorio-metropolitano/ancha.webp 1920w, /tienda/recintos/auditorio-metropolitano/ancha-2560.webp 2560w, /tienda/recintos/auditorio-metropolitano/ancha-3840.webp 3840w',
    telSet:
      '/tienda/recintos/auditorio-metropolitano/tel.webp 780w, /tienda/recintos/auditorio-metropolitano/tel-1560.webp 1560w',
    asiento: '/tienda/recintos/auditorio-metropolitano/asiento.webp',
    asientoAlt: 'Luneta central, fila H',
    evento: 'daniel-boaventura',
  },
};

const plegar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function renderRecinto(nombre: string | null | undefined, slug: string): Render | null {
  if (!nombre) return null;
  const r = RENDERS[plegar(nombre)];
  if (!r || (r.evento && !slug.startsWith(r.evento))) return null;
  return r;
}
