/**
 * Vistas del recinto en 3D ya renderizadas (las mismas del visor), para pintarlas desde el primer cuadro sin cargar el 3D.
 * Solo los recintos que ya tienen render; los demás muestran la banda sin imagen.
 */
/** `evento`: el render trae al artista en la pantalla del escenario; solo vale para ese evento (prefijo del slug). */
type Render = { ancha: string; tel: string; asiento?: string; asientoAlt: string; evento?: string };

const RENDERS: Record<string, Render> = {
  'auditorio metropolitano': {
    ancha: '/tienda/recintos/auditorio-metropolitano/ancha.webp',
    tel: '/tienda/recintos/auditorio-metropolitano/tel.webp',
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
