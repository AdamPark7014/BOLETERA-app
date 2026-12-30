'use client';

import { usePathname } from 'next/navigation';
import { useCabezaGrande } from '@/components/tienda/CabezaContexto';
import { PieTienda } from '@/components/tienda/EncabezadoTienda';

/** Pantallas que, con la tienda en grande encendida, traen su propio pie. */
const CON_PIE_GRANDE =
  /^\/(events\/[^/]+|creditos|buscar|ayuda|ciudades|artistas|venues|(categoria|ciudades|artistas|venues)\/[^/]+)$/;

/** Listados y páginas de información: llevan el pie completo; pagar, entrar y la cuenta, el corto. */
const PIE_COMPLETO =
  /^\/(puntos-de-venta|terminos|privacidad|eliminar-cuenta|abonos|membresias|resale)$/;

/** Páginas de fondo negro: ahí el pie marfil parecía de otro sitio. */
const PAGINA_NEGRA =
  /^\/(events|cart|ayuda|puntos-de-venta|terminos|privacidad|eliminar-cuenta|(venues|ciudades|artistas|categoria)(\/[^/]+)?)$/;

/** Buscar, Entrar y las demás del marco gris claro. */
const PAGINA_GRIS = /^\/(buscar|login(\/.*)?|resale|membresias|abonos)$/;

/** Pie único de la tienda en todas las páginas menos el Inicio, que lo trae dentro. */
export function SiteFooter({ grande = false }: { grande?: boolean }) {
  const pathname = usePathname() ?? '/';
  const piezas = useCabezaGrande();
  // El Inicio trae su pie dentro de la portada; las demás páginas usan el mismo pie único de la tienda.
  if (pathname === '/' || (grande && CON_PIE_GRANDE.test(pathname))) return null;
  if (piezas && PIE_COMPLETO.test(pathname)) return <>{piezas.pie}</>;
  return (
    <PieTienda
      fondo={
        PAGINA_NEGRA.test(pathname) ? 'negro' : PAGINA_GRIS.test(pathname) ? 'gris' : undefined
      }
    />
  );
}
