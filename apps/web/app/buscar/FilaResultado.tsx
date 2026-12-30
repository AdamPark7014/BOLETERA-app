import Link from 'next/link';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { Icono } from '@/components/inicio/Icono';
import { diaConMes, dinero } from '@/lib/inicio/fechas';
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
    // Sin `aria-label`: el nombre del enlace es su propio texto visible (axe: label-content-name-mismatch).
    <Link
      className={styles.rw}
      href={c.href}
      style={vars}
      data-legado={c.foto.tipo === 'legado' ? '' : undefined}
    >
      <div className={styles.rwIm}>
        <FotoEvento
          foto={c.foto}
          fuentes={[{ variante: 'card', sizes: '(max-width: 720px) 132px, 22vw' }]}
          // La imagen de siempre es un banner apaisado (2.4:1): en el teléfono va arriba, a todo el ancho de la tarjeta, y en
          // la tableta y el escritorio ocupa media tarjeta; con 132 px pedidos se veía borrosa (ampliada 5×).
          legado={{
            ancho: 1200,
            alto: 500,
            sizes: '(max-width: 720px) 100vw, (max-width: 1100px) 90vw, 56vw',
          }}
        />
      </div>
      <div className={styles.rwBd}>
        <span className={styles.rwCh}>
          {diaConMes(c.fecha)}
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
