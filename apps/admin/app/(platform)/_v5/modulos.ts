// Un solo lugar para los iconos de módulo del panel v5: qué icono lleva cada sección del menú y cómo se llama en la
// barra inferior del teléfono. Para cambiar un icono (por ejemplo, por el 3D que viene en /public/iconos-v5) se toca
// solo `IconoModulo.tsx` y este mapa.
import type { ModuleIconId } from '@boletera/ui';

/** Sección del catálogo (`catalog.ts`) → icono del sistema v4. */
export const MODULO_DE_SECCION: Record<string, ModuleIconId> = {
  inicio: 'inicio',
  eventos: 'eventos',
  recintos: 'recintos',
  ordenes: 'ordenes',
  taquilla: 'vender',
  finanzas: 'liquidaciones',
  mercadotecnia: 'cupones',
  equipo: 'equipo',
};

/** Nombre corto de la barra inferior (el menú lateral usa el nombre completo de la sección). */
export const ETIQUETA_BARRA: Record<string, string> = {
  inicio: 'Inicio',
  eventos: 'Eventos',
  recintos: 'Recintos',
  ordenes: 'Ventas',
  taquilla: 'Taquilla',
  finanzas: 'Dinero',
  mercadotecnia: 'Promoción',
  equipo: 'Equipo',
};

export function moduloDeSeccion(id: string): ModuleIconId {
  return MODULO_DE_SECCION[id] ?? 'mas';
}
