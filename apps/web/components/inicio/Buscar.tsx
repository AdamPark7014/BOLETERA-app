import Link from 'next/link';
import type { InicioDatos } from '@/lib/inicio/tipos';
import { textos } from '@/lib/inicio/textos';
import { Buscador } from './Buscador';
import { IconoCategoria } from './IconoCategoria';
import styles from './inicio.module.scss';

/** Barra «Qué / Dónde / Cuándo» y los chips de categoría. Solapan el pie del héroe; sin héroe (resultados) van sueltos. */
export function Buscar({ datos, solapa = true }: { datos: InicioDatos; solapa?: boolean }) {
  const t = textos();
  const chips = datos.navCategorias.slice(0, 6);
  return (
    <div
      className={`${styles.wrap} ${solapa ? styles.find : styles.findSuelto} ${styles.rv}`}
      data-rv
    >
      <Buscador ciudades={datos.ciudades} ciudad={datos.ciudad} consulta={datos.consulta} />
      {chips.length > 0 ? (
        <nav className={styles.cats} aria-label={t.categoriasAria} data-scroll-x>
          {chips.map((c) => (
            <Link key={c.clave} href={c.href} className={styles.cat}>
              <IconoCategoria clave={c.clave} tam={40} />
              {c.etiqueta}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
