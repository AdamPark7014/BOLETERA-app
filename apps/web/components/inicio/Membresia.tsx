import Link from 'next/link';
import { dinero } from '@/lib/inicio/fechas';
import { textos } from '@/lib/inicio/textos';
import type { Membresia as DatosMembresia } from '@/lib/inicio/tipos';
import { Icono } from './Icono';
import { TarjetaMembresia } from './TarjetaMembresia';
import styles from './inicio.module.scss';

/** Banda de membresía, armada con el primer plan de la API. Solo existe si hay planes a la venta. */
export function Membresia({ m }: { m: DatosMembresia }) {
  const t = textos();
  return (
    <section className={styles.wrap} aria-labelledby="inicio-membresia">
      <div className={`${styles.mem} ${styles.rv}`} data-rv>
        <div className={styles.mTx}>
          <p className={`${styles.kick} ${styles.kickGold}`}>{t.membresiaKick}</p>
          <h2 id="inicio-membresia" className={styles.h2}>
            {m.titulo}
          </h2>
          {m.texto ? <p className={styles.lead}>{m.texto}</p> : null}
          <div className={styles.mCta}>
            <Link className={`${styles.btn} ${styles.btnChamp} ${styles.btnLg}`} href="/membresias">
              {t.verPlanes}
            </Link>
            {m.precioDesde ? (
              <span className={styles.mPay}>
                <Icono nombre="ticket" tam={18} />
                {t.desdePrecio} {dinero(m.precioDesde.monto, m.precioDesde.moneda)}
                {m.precioDesde.periodo ? ` ${m.precioDesde.periodo}` : ''}
              </span>
            ) : null}
          </div>
        </div>
        <TarjetaMembresia nombrePlan={m.tier ?? m.titulo} />
      </div>
    </section>
  );
}
