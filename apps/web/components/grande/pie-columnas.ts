// Las columnas del pie, iguales en la portada y en las demás pantallas de la tienda en grande.

import { categoriaDe, enOrdenDeMenu, hrefBuscar, hrefCategoria } from './nombres';
import type { ColumnaPie } from './Pie';

export function columnasDePie({
  categorias,
  ciudades,
  recintos = [],
  finde,
}: {
  categorias: { clave: string }[];
  ciudades: { nombre: string; href: string }[];
  recintos?: { slug: string; nombre: string }[];
  finde?: { desde: string; hasta: string };
}): ColumnaPie[] {
  return [
    {
      titulo: 'Comprar',
      enlaces: [
        { texto: 'Todos los eventos', href: '/buscar' },
        { texto: 'Preventas', href: hrefBuscar({ sale: 'presale' }) },
        ...(finde
          ? [
              {
                texto: 'Este fin de semana',
                href: hrefBuscar({ from: finde.desde, to: finde.hasta }),
              },
            ]
          : []),
        { texto: 'Reventa oficial', href: '/resale' },
        { texto: 'Mis boletos', href: '/cuenta' },
      ],
    },
    {
      titulo: 'Categorías',
      enlaces: enOrdenDeMenu(categorias).map((c) => ({
        texto: categoriaDe(c.clave).nombre,
        href: hrefCategoria(c.clave),
      })),
    },
    {
      titulo: 'Ciudades',
      enlaces: ciudades.slice(0, 6).map((c) => ({ texto: c.nombre, href: c.href })),
    },
    {
      titulo: 'Recintos',
      enlaces: recintos.slice(0, 6).map((r) => ({ texto: r.nombre, href: `/venues/${r.slug}` })),
    },
    {
      titulo: 'Ayuda',
      enlaces: [
        { texto: 'Centro de ayuda', href: '/ayuda' },
        { texto: 'Puntos de venta', href: '/puntos-de-venta' },
        { texto: 'Mi cuenta', href: '/cuenta' },
      ],
    },
    {
      titulo: 'Legales',
      enlaces: [
        { texto: 'Aviso de privacidad', href: '/privacidad' },
        { texto: 'Términos y condiciones', href: '/terminos' },
        { texto: 'Créditos de fotos', href: '/creditos' },
      ],
    },
  ];
}
