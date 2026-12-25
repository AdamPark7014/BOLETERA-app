'use client';

import { usePathname } from 'next/navigation';
import { PieTienda } from '@/components/tienda/EncabezadoTienda';

/** Pantallas que, con la tienda en grande encendida, traen su propio pie. */
const CON_PIE_GRANDE =
  /^\/(events\/[^/]+|creditos|buscar|(categoria|ciudades|artistas|venues)\/[^/]+)$/;

/** Pie único de la tienda en todas las páginas menos el Inicio, que lo trae dentro. */
export function SiteFooter({ grande = false }: { grande?: boolean }) {
  const pathname = usePathname() ?? '/';
  // El Inicio trae su pie dentro de la portada; las demás páginas usan el mismo pie único de la tienda.
  if (pathname === '/' || (grande && CON_PIE_GRANDE.test(pathname))) return null;
  return <PieTienda />;
}
