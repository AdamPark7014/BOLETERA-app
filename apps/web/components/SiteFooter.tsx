'use client';

import { usePathname } from 'next/navigation';
import { PieTienda } from '@/components/tienda/EncabezadoTienda';

/** Pie único de la tienda en todas las páginas menos el Inicio, que lo trae dentro. */
export function SiteFooter() {
  const pathname = usePathname() ?? '/';
  // El Inicio trae su pie dentro de la portada; las demás páginas usan el mismo pie único de la tienda.
  if (pathname === '/') return null;
  return <PieTienda />;
}
