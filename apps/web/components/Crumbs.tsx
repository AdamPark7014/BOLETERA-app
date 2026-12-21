import Link from 'next/link';
import hub from '@/app/hub.module.scss';

export type CrumbItem = { label: string; href?: string };

/**
 * Ruta de navegación única de la tienda (Cartelera / Sección / Página). El último elemento no lleva enlace.
 * Las páginas de listado e información usan este mismo componente para que el título quede a la misma altura:
 * antes unas llevaban migas y otras no, y el título saltaba de 150 a 226 px entre pantallas.
 */
export function Crumbs({ items, lead = false }: { items: CrumbItem[]; lead?: boolean }) {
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
