'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BrandLogo } from '@boletera/ui';
import styles from './SiteFooter.module.scss';

/** Pie ordenado: marca, ayuda, legales y descubrimiento. */
/**
 * En el teléfono el pie solo va en Inicio, Ayuda y Cuenta (revisión r10: «pie de página web en todas las
 * pantallas»). Ayuda enlaza términos, privacidad y «Eliminar mi cuenta», así que siguen a la mano.
 */
// Cuenta y Entrar ya no: el pie dejaba ~560 px de scroll vacío bajo el formulario (revisión r14). «Eliminar mi
// cuenta» sigue en Inicio y Ayuda, y con sesión dentro de la cuenta.
// Inicio tampoco (revisión r16: pie de sitio web en una app). Ayuda lista Términos, Privacidad y Eliminar mi cuenta como
// renglones, y Recintos, Artistas, Puntos de venta y Reventa están en Buscar (revisión r17); con sesión, eliminar la cuenta está dentro de Cuenta.
const PHONE_FOOTER_ROUTES = new Set<string>();

export function SiteFooter() {
  const pathname = usePathname() ?? '/';
  // El Inicio nuevo trae su propio pie (oscuro, con la marca grande): aquí no se repite.
  if (pathname === '/') return null;
  return (
    <footer className={styles.footer} data-phone={PHONE_FOOTER_ROUTES.has(pathname) ? 'si' : 'no'}>
      <h2 className="sr-only">Pie de página</h2>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <Link href="/" className={styles.logo} aria-label="Black Ticket, inicio">
            <BrandLogo tone="white" size={32} />
          </Link>
          <p className={styles.tagline}>Boletos oficiales. Precio final con cargos e IVA.</p>
        </div>
        <nav className={styles.nav} aria-label="Ayuda">
          <p className={styles.navTitle}>Ayuda</p>
          <Link href="/ayuda">Centro de ayuda</Link>
          <Link href="/cuenta">Mis boletos</Link>
          <Link href="/resale">Reventa oficial</Link>
          <Link href="/puntos-de-venta">Puntos de venta</Link>
        </nav>
        <nav className={styles.nav} aria-label="Explorar">
          <p className={styles.navTitle}>Explorar</p>
          <Link href="/ciudades">Ciudades</Link>
          <Link href="/artistas">Artistas</Link>
          <Link href="/venues">Recintos</Link>
          <Link href="/membresias">Membresías</Link>
          <Link href="/abonos">Abonos</Link>
        </nav>
        <nav className={styles.nav} aria-label="Legal">
          <p className={styles.navTitle}>Legal</p>
          <Link href="/terminos">Términos</Link>
          <Link href="/privacidad">Privacidad</Link>
          <Link href="/eliminar-cuenta">Eliminar mi cuenta</Link>
        </nav>
      </div>
      <p className={styles.copy}>© {new Date().getFullYear()} Black Ticket · Boletos oficiales</p>
    </footer>
  );
}
