import Link from 'next/link';
import { textos } from '@/lib/inicio/textos';
import type { TeselaCategoria } from '@/lib/inicio/tipos';
import { FotoEvento, focoCss } from './Arte';
import { Icono } from './Icono';
import { IconoCategoria } from './IconoCategoria';
import styles from './inicio.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

// Cuántas de las 12 columnas ocupa cada mosaico según cuántas categorías hay con eventos.
const ANCHOS: Record<number, number[]> = {
  2: [6, 6],
  3: [5, 4, 3],
  4: [7, 5, 5, 7],
  5: [5, 4, 3, 6, 6],
  6: [5, 4, 3, 3, 4, 5],
};

/** Mosaico por categoría: cada una con la foto de un evento real suyo. Solo las categorías que tienen eventos. */
export function PorCategoria({ categorias }: { categorias: TeselaCategoria[] }) {
  const t = textos();
  const anchos = ANCHOS[Math.min(Math.max(categorias.length, 2), 6)]!;
  return (
    <section className={`${styles.sec} ${styles.wrap}`} aria-labelledby="inicio-categorias">
      <header className={`${styles.secH} ${styles.rv}`} data-rv>
        <div>
          <p className={styles.kick}>{t.explorar}</p>
          <h2 id="inicio-categorias" className={styles.h2}>
            {t.porCategoria}
          </h2>
        </div>
        <div className={styles.secR}>
          <Link className={styles.lnk} href="/buscar">
            {t.verTodos}
            <Icono nombre="arrow-right-bold" tam={18} />
          </Link>
        </div>
      </header>
      <div className={`${styles.mos} ${styles.rv}`} data-rv>
        {categorias.map((c, i) => {
          const foco = focoCss(c.foto, 'card');
          const vars: Vars = {
            '--ev-h': c.tono.h,
            '--k': c.tono.k,
            '--fx': foco?.x ?? '50%',
            '--fy': foco?.y ?? '35%',
          };
          return (
            <Link
              key={c.clave}
              href={c.href}
              className={`${styles.ct} ${styles[`c${anchos[i] ?? 4}` as 'c3']}`}
              style={vars}
              data-spot
            >
              <span className={styles.ctIm} aria-hidden="true">
                <FotoEvento
                  foto={c.foto}
                  fuentes={[
                    {
                      variante: 'card',
                      sizes: '(max-width: 720px) 50vw, (max-width: 1100px) 50vw, 40vw',
                    },
                  ]}
                  legado={{ ancho: 900, alto: 900, sizes: '(max-width: 720px) 50vw, 40vw' }}
                />
              </span>
              <span className={styles.ctTop}>
                <IconoCategoria clave={c.clave} tam={64} />
              </span>
              <span className={styles.ctBd}>
                <span className={styles.ctN}>{c.etiqueta}</span>
                <i className={styles.ctGo}>
                  <Icono nombre="arrow-up-right-bold" tam={22} />
                </i>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
