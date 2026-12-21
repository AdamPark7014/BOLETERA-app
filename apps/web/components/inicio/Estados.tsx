import Link from 'next/link';
import { textos } from '@/lib/inicio/textos';
import { Logo } from './Logo';
import { Reintentar } from './Reintentar';
import styles from './inicio.module.scss';

/** Cartelera sin eventos o que no cargó: el héroe de la marca con un mensaje y qué hacer. */
export function HeroeEstado({ tipo, ciudad }: { tipo: 'vacio' | 'error'; ciudad: string | null }) {
  const t = textos();
  return (
    <section className={styles.heroEstado} aria-labelledby="inicio-estado">
      <div className={styles.estadoIn}>
        <h1 id="inicio-estado">{tipo === 'error' ? t.errorTitulo : t.vacioTitulo(ciudad)}</h1>
        <p>{tipo === 'error' ? t.errorTexto : ciudad ? t.vacioCiudad : t.vacioTexto}</p>
        <div className={styles.estadoAcc}>
          {tipo === 'error' ? <Reintentar etiqueta={t.reintentar} /> : null}
          {tipo === 'vacio' && ciudad ? (
            <Link className={`${styles.btn} ${styles.btnChamp} ${styles.btnLg}`} href="/">
              {t.verTodasCiudades}
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Lo que se ve mientras llega la cartelera: encabezado de marca, héroe tenue y una fila de carteles. */
export function Esqueleto() {
  const t = textos();
  return (
    <div role="status" aria-label={t.cargando} aria-busy="true">
      <header className={styles.hdr}>
        <div className={styles.hdrIn}>
          <span className={styles.hdrLogo}>
            <Logo />
          </span>
        </div>
      </header>
      <div className={`${styles.sk} ${styles.skHero}`} />
      <div className={`${styles.wrap} ${styles.skRow}`}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${styles.sk} ${styles.skCard}`} />
        ))}
      </div>
    </div>
  );
}
