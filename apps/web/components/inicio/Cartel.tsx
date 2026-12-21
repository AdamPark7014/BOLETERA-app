import Link from 'next/link';
import { dinero } from '@/lib/inicio/fechas';
import { textos } from '@/lib/inicio/textos';
import type { Cartel as CartelEvento } from '@/lib/inicio/tipos';
import { FotoEvento, focoCss } from './Arte';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/** Cartel 4:5 de un evento: foto completa, fecha, título, lugar y precio final. */
export function Cartel({ c, oculto }: { c: CartelEvento; oculto?: string }) {
  const t = textos();
  const foco = focoCss(c.foto, 'card');
  const vars: Vars = {
    '--ev-h': c.tono.h,
    '--k': c.tono.k,
    '--fx': foco?.x ?? '50%',
    '--fy': foco?.y ?? '35%',
  };
  return (
    <div className={styles.pCelda} data-oculto={oculto || undefined}>
      <Link
        className={styles.poster}
        href={c.href}
        style={vars}
        data-spot
        data-legado={c.foto.tipo === 'legado' ? '' : undefined}
      >
        <div className={styles.pImg} data-legado={c.foto.tipo === 'legado' ? '' : undefined}>
          <FotoEvento
            foto={c.foto}
            fuentes={[
              {
                variante: 'card',
                sizes: '(max-width: 720px) 340px, (max-width: 1100px) 46vw, 30vw',
              },
            ]}
            // La imagen de siempre del evento es un banner apaisado (2.4:1) que ocupa la parte de arriba del cartel: hace falta
            // ~1.8 veces el ancho del cartel para que no se vea borrosa.
            legado={{
              ancho: 800,
              alto: 1000,
              sizes:
                '(max-width: 720px) 600px, (max-width: 1100px) 90vw, (max-width: 1440px) 56vw, 60vw',
            }}
          />
          {c.foto.tipo === 'ninguna' ? (
            <div className={styles.pVacia}>
              <Icono nombre="ticket-fill" tam={96} />
            </div>
          ) : null}
        </div>
        <span className={styles.pChip}>
          {c.fecha.chip}
          <em>{c.fecha.hora}</em>
        </span>
        {c.estado ? (
          <span className={`${styles.pEstado} ${c.agotado ? styles.pEstadoAgotado : ''}`}>
            {c.estado.etiqueta}
          </span>
        ) : null}
        <div className={styles.pBd}>
          <span className={styles.pCat}>{c.categoria}</span>
          <h3>{c.titulo}</h3>
          <p>{c.lugar || `${c.fecha.hora}\u00A0h`}</p>
          <div className={styles.pFt}>
            {c.precio ? (
              <span>
                {t.desde} <b>{dinero(c.precio, c.moneda)}</b>
              </span>
            ) : (
              <span />
            )}
            <i className={styles.pGo}>
              <Icono nombre="arrow-up-right-bold" tam={20} />
            </i>
          </div>
        </div>
      </Link>
    </div>
  );
}
