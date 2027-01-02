import Link from 'next/link';
import hub from '@/app/hub.module.scss';

export type CrumbItem = { label: string; href?: string };

/**
 * Ruta de navegación única de la tienda (Cartelera / Sección / Página). El último elemento no lleva enlace.
 * Solo la llevan las páginas de detalle: en las de primer nivel (Artistas, Ayuda, Recintos…) unas la tenían y otras no.
 */
export function Crumbs({ items, lead = false }: { items: CrumbItem[]; lead?: boolean }) {
  // «Inicio / Ayuda» no dice nada que no digan el logotipo y el título; solo se pinta si hay una sección de por medio.
  if (items.length === 2 && items[0]?.href === '/') return null;
  return (
    <nav
      className={lead ? `${hub.crumb} ${hub.crumbLead}` : hub.crumb}
      aria-label="Ruta de navegación"
    >
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`} style={{ display: 'contents' }}>
          {i > 0 ? <span aria-hidden="true">/</span> : null}
          {item.href ? (
            <Link href={item.href}>{item.label}</Link>
          ) : (
            <span aria-current="page">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
