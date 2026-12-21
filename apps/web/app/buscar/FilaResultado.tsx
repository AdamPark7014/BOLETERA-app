import Link from 'next/link';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { Icono } from '@/components/inicio/Icono';
import { dinero } from '@/lib/inicio/fechas';
import type { Cartel } from '@/lib/inicio/tipos';
import styles from './buscar.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/** Resultado de una búsqueda con pocos eventos: tarjeta ancha con la foto a la izquierda. Sin texto sobre la cara. */
export function FilaResultado({ c }: { c: Cartel }) {
  const foco = focoCss(c.foto, 'card');
  const vars: Vars = {
    '--ev-h': c.tono.h,
    '--k': c.tono.k,
    '--fx': foco?.x ?? '50%',
    '--fy': foco?.y ?? '35%',
  };
  return (
    <Link
      className={styles.rw}
      href={c.href}
      style={vars}
      aria-label={`${c.titulo}, ${c.fecha.chip} ${c.fecha.hora}`}
    >
      <div className={styles.rwIm}>
        <FotoEvento
          foto={c.foto}
          fuentes={[{ variante: 'card', sizes: '(max-width: 720px) 132px, 22vw' }]}
          legado={{ ancho: 600, alto: 750, sizes: '(max-width: 720px) 132px, 22vw' }}
        />
      </div>
      <div className={styles.rwBd}>
        <span className={styles.rwCh}>
          {c.fecha.chip}
          <em>{c.fecha.hora}</em>
        </span>
        {c.categoria ? <span className={styles.pCat}>{c.categoria}</span> : null}
        <h3 data-largo={c.titulo.length > 36 ? '' : undefined}>{c.titulo}</h3>
        {c.lugar ? (
          <p>
            <Icono nombre="map-pin" tam={18} className={styles.ic} />
            {c.lugar}
          </p>
        ) : null}
        <div className={styles.rwFt}>
          {c.precio ? (
            <span>
              Desde <b>{dinero(c.precio, c.moneda)}</b>
            </span>
          ) : (
            <span>{c.estado?.etiqueta ?? ''}</span>
          )}
          <i className={styles.pGo}>
            <Icono nombre="arrow-up-right-bold" tam={20} />
          </i>
        </div>
      </div>
    </Link>
  );
}
