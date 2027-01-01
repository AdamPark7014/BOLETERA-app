import Link from 'next/link';
import { StageArt } from '@boletera/ui';
import { diaConMes, dinero } from '@/lib/inicio/fechas';
import { textos } from '@/lib/inicio/textos';
import type { Cartel as CartelEvento } from '@/lib/inicio/tipos';
import { FotoEvento, focoCss } from './Arte';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/**
 * Cartel de un evento: la foto arriba (4:3 o más) y debajo la fecha, la categoría si el título no la dice, el título, el
 * lugar y el precio final. La fecha va en el texto, no en un chip sobre la foto; solo el estado («Agotado», «Últimos»)
 * queda en la esquina contraria a la cara de quien actúa.
 */
export function Cartel({ c, oculto }: { c: CartelEvento; oculto?: string }) {
  const t = textos();
  const foco = focoCss(c.foto, 'card');
  const ladoEstado = foco && Number.parseFloat(foco.x) > 55 ? 'izq' : 'der';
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
            // Sin foto: la misma luz de escenario que en la cartelera, no un cuadro café vacío.
            <StageArt seed={c.href.split('/').pop() ?? c.id} />
          ) : null}
        </div>
        {c.estado ? (
          <span
            className={`${styles.pEstado} ${c.agotado ? styles.pEstadoAgotado : ''}`}
            data-lado={ladoEstado}
          >
            {c.estado.etiqueta}
          </span>
        ) : null}
        <div className={styles.pBd}>
          <span className={styles.pCat}>
            <span className={styles.pCuando}>
              {diaConMes(c.fecha)} · {c.fecha.hora}&nbsp;h
            </span>
            {c.categoria ? <span className={styles.pCatTx}>{c.categoria}</span> : null}
          </span>
          <h3
            data-largo={c.titulo.length > 36 ? '' : undefined}
            data-medio={c.titulo.length > 28 && c.titulo.length <= 36 ? '' : undefined}
          >
            {c.titulo}
          </h3>
          {/* Recinto y ciudad, cada uno en su renglón: juntos se partía «Ciudad de / México». */}
          {c.lugar ? (
            <p>
              {c.lugar.split(' · ').map((l) => (
                <span key={l} style={{ display: 'block' }}>
                  {l}
                </span>
              ))}
            </p>
          ) : null}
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
