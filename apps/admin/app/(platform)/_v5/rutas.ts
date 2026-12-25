// Qué pantallas del panel pintan el marco v5 (menú lateral claro, barra superior y barra inferior del teléfono).
// El resto del panel sigue en el marco oscuro de siempre hasta que Adam apruebe cada pantalla.
// Quien programe otra pantalla v5 agrega aquí su ruta, y solo cuando esa pantalla ya esté lista para main.
// Las listas de administración (Clientes, Compradores, Liquidaciones, Reembolsos…) tienen su propia lista en
// `_listas/rutas-listas.ts`.
import { RUTAS_V5_LISTAS, esRutaListaDinamica } from '../_listas/rutas-listas';

/** Rutas exactas (sin barra final). */
export const RUTAS_V5_EXACTAS: readonly string[] = [
  '/dashboard',
  '/events',
  '/orders',
  '/reports',
  '/events/new',
  '/events/new/ia',
  '/venues',
  '/scanner',
  '/access-control',
  '/taquilla',
];

/** Rutas que cuentan con todo lo que cuelga de ellas (`/orders` cubre `/orders/abc`). */
export const RUTAS_V5_PREFIJOS: readonly string[] = [];

/**
 * La pestaña «Precios» nueva entra con el sistema único. Se decide al compilar, igual que en la taquilla; apagado, el
 * evento conserva su pestaña de zonas y su encabezado de siempre.
 */
export const PRECIOS_NUEVOS = process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1';

/** Secciones del evento por dentro que ya están en v5 (`/events/[id]?seccion=…`). */
export const SECCIONES_EVENTO_V5: readonly string[] = [
  'evento',
  ...(PRECIOS_NUEVOS ? ['zonas'] : []),
  'fases',
  'apartados',
];

function sinBarra(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

/** `/events/[id]` (una sola pieza después de `events`, y que no sea `new` ni `series`). */
export function esEventoPorDentro(pathname: string): boolean {
  const partes = sinBarra(pathname).split('/').filter(Boolean);
  return (
    partes.length === 2 && partes[0] === 'events' && partes[1] !== 'new' && partes[1] !== 'series'
  );
}

/** `/events/[id]/arte`: el editor del arte del evento. */
export function esArteEvento(pathname: string): boolean {
  const partes = sinBarra(pathname).split('/').filter(Boolean);
  return (
    partes.length === 3 && partes[0] === 'events' && partes[2] === 'arte' && partes[1] !== 'new'
  );
}

/** `/events/[id]/edit`: «Editar evento» (datos, horarios, políticas, artistas, tipos de comprador y publicar). */
export function esEdicionEvento(pathname: string): boolean {
  const partes = sinBarra(pathname).split('/').filter(Boolean);
  return (
    partes.length === 3 && partes[0] === 'events' && partes[2] === 'edit' && partes[1] !== 'new'
  );
}

/** `/venues/[id]` (ficha del recinto) y `/venues/[id]/map` (plano de butacas); el 3D conserva su marco. */
export function esRecintoV5(pathname: string): boolean {
  const partes = sinBarra(pathname).split('/').filter(Boolean);
  if (partes[0] !== 'venues' || partes.length < 2 || partes.length > 3) return false;
  return partes.length === 2 || partes[2] === 'map';
}

export function usaMarcoV5(pathname: string, seccionParam: string | null): boolean {
  const ruta = sinBarra(pathname);
  if (RUTAS_V5_EXACTAS.includes(ruta)) return true;
  if (RUTAS_V5_LISTAS.includes(ruta)) return true;
  if (esRutaListaDinamica(ruta)) return true;
  if (esRecintoV5(ruta)) return true;
  if (esArteEvento(ruta)) return true;
  if (esEdicionEvento(ruta)) return true;
  if (RUTAS_V5_PREFIJOS.some((p) => ruta === p || ruta.startsWith(`${p}/`))) return true;
  if (esEventoPorDentro(ruta)) return SECCIONES_EVENTO_V5.includes(seccionParam ?? 'evento');
  return false;
}
