import Link from 'next/link';
import { textos } from '@/lib/inicio/textos';
import type { InicioDatos } from '@/lib/inicio/tipos';
import { FotoEvento, focoCss } from './Arte';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/** Lista tipográfica de lo que sigue, por fecha, con una foto por renglón. */
export function LoQueViene({ proximos }: { proximos: NonNullable<InicioDatos['proximos']> }) {
  const t = textos();
  return (
    <section className={`${styles.sec} ${styles.wrap}`} aria-labelledby="inicio-viene">
      <header className={`${styles.secH} ${styles.rv}`} data-rv>
        <div>
          <p className={styles.kick}>{proximos.kicker}</p>
          <h2 id="inicio-viene" className={styles.h2}>
            {t.loQueViene}
          </h2>
        </div>
        {proximos.nota ? (
          <div className={styles.secR}>
            <p>{proximos.nota}</p>
          </div>
        ) : null}
      </header>
      <ul className={`${styles.mzl} ${styles.rv}`} data-rv>
        {proximos.filas.map((f) => {
          const foco = focoCss(f.foto, 'web');
          const vars: Vars = {
            '--ev-h': f.tono.h,
            '--k': f.tono.k,
            '--fx': foco?.x ?? '50%',
            '--fy': foco?.y ?? '40%',
          };
          return (
            <li key={f.id}>
              <Link className={styles.mz} href={f.href} style={vars}>
                <span className={styles.mzD}>
                  <b>{f.dia}</b>
                  <small>{f.mes}</small>
                </span>
                <span className={styles.mzIm} aria-hidden="true">
                  <FotoEvento
                    foto={f.foto}
                    fuentes={[{ variante: 'banner', sizes: '(max-width: 720px) 84px, 236px' }]}
                    legado={{ ancho: 472, alto: 236, sizes: '(max-width: 720px) 84px, 236px' }}
                  />
                </span>
                <span className={styles.mzTx}>
                  {f.categoria ? <span className={styles.pCat}>{f.categoria}</span> : null}
                  <b>{f.titulo}</b>
                  <span className={styles.wM}>
                    {[
                      `${f.diaSem} ${Number(f.dia)} ${f.mes.toLocaleLowerCase('es-MX')}`,
                      f.hora,
                      f.lugarLargo,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className={styles.mzWh}>
                  {f.diaSem} · {f.hora}
                  <small>{f.lugarLargo}</small>
                </span>
                <i className={styles.mzGo}>
                  <Icono nombre="arrow-right-bold" tam={22} />
                </i>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
