import Link from 'next/link';
import { textos } from '@/lib/inicio/textos';
import { Logo } from './Logo';
import styles from './inicio.module.scss';

type Props = {
  categorias: { clave: string; etiqueta: string; href: string }[];
  hayMembresias: boolean;
  anio: number;
};

/** Pie oscuro con la marca grande. Todos los enlaces son pantallas que existen en la tienda. */
export function Pie({ categorias, hayMembresias, anio }: Props) {
  const t = textos();
  return (
    <footer className={styles.ft} aria-label={t.pieAria}>
      <div className={`${styles.wrap} ${styles.ftTop}`}>
        <div className={styles.ftBrand}>
          <Logo variante="grande" tam={46} />
          <p>{t.pieLema}</p>
        </div>
        {categorias.length > 0 ? (
          <nav aria-labelledby="pie-eventos">
            <h2 id="pie-eventos">{t.pieEventos}</h2>
            <ul>
              {categorias.map((c) => (
                <li key={c.clave}>
                  <Link href={c.href}>{c.etiqueta}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <nav aria-labelledby="pie-marca">
          <h2 id="pie-marca">{t.pieMarca}</h2>
          <ul>
            {hayMembresias ? (
              <li>
                <Link href="/membresias">{t.membresias}</Link>
              </li>
            ) : null}
            <li>
              <Link href="/abonos">{t.abonos}</Link>
            </li>
            <li>
              <Link href="/resale">{t.reventa}</Link>
            </li>
            <li>
              <Link href="/puntos-de-venta">{t.puntos}</Link>
            </li>
            <li>
              <Link href="/venues">{t.recintos}</Link>
            </li>
            <li>
              <Link href="/artistas">{t.artistas}</Link>
            </li>
            <li>
              <Link href="/ciudades">{t.ciudades}</Link>
            </li>
          </ul>
        </nav>
        <nav aria-labelledby="pie-ayuda">
          <h2 id="pie-ayuda">{t.pieAyuda}</h2>
          <ul>
            <li>
              <Link href="/ayuda">{t.centroAyuda}</Link>
            </li>
            <li>
              <Link href="/cuenta">{t.misBoletos}</Link>
            </li>
            <li>
              <Link href="/terminos">{t.terminos}</Link>
            </li>
            <li>
              <Link href="/privacidad">{t.privacidad}</Link>
            </li>
            <li>
              <Link href="/eliminar-cuenta">{t.eliminarCuenta}</Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className={`${styles.wrap} ${styles.ftBot}`}>
        <span>{t.derechos(anio)}</span>
        <span>{t.precios}</span>
      </div>
      <div className={styles.ftMark} aria-hidden="true">
        Black Ticket
      </div>
    </footer>
  );
}
