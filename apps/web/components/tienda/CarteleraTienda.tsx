'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { StageArt } from '@boletera/ui';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import { diaConMes, dinero } from '@/lib/inicio/fechas';
import { ETIQUETA_CATEGORIA } from '@/lib/inicio/textos';
import type { Cartel } from '@/lib/inicio/tipos';
import { formasDe, type FormaCartel } from '@/lib/tienda/mosaico';
import styles from './tienda6.module.scss';

type Vars = React.CSSProperties & Record<`--${string}`, string | number>;

/** Ícono 3D de cada categoría de la API (los de la galería aprobada). */
const ICONO: Record<string, string> = {
  MUSIC: 'musica',
  THEATER: 'teatro',
  FAMILY: 'familiar',
  COMEDY: 'comedia',
  STANDUP: 'comedia',
  FESTIVAL: 'festivales',
  SPORTS: 'deportes',
};

const ORDEN = ['MUSIC', 'THEATER', 'FAMILY', 'COMEDY', 'STANDUP', 'FESTIVAL', 'SPORTS'];

function IconoCat({ clave }: { clave: string }) {
  const n = ICONO[clave] ?? 'boletos';
  return (
    <>
      <img
        className={styles.icoClaro}
        src={`/tienda/ico-${n}-claro.webp`}
        alt=""
        width={40}
        height={40}
      />
      <img
        className={styles.icoOscuro}
        src={`/tienda/ico-${n}-oscuro.webp`}
        alt=""
        width={40}
        height={40}
      />
    </>
  );
}

function Tarjeta({ c, forma }: { c: Cartel; forma: FormaCartel }) {
  const foco = focoCss(c.foto, forma === 'h' ? 'web' : 'poster');
  const vars: Vars = { '--ev-h': c.tono.h, '--fx': foco?.x ?? '50%', '--fy': foco?.y ?? '30%' };
  const clase = `${styles.cartItem} ${forma === 'g' ? styles.cartG : forma === 'h' ? styles.cartH : forma === 'f' ? styles.cartF : ''}`;
  return (
    <Link href={c.href} className={clase} style={vars}>
      <div className={styles.pic}>
        {c.foto.tipo !== 'ninguna' ? (
          <FotoEvento
            foto={c.foto}
            fuentes={[
              // La ancha del final es cartel vertical en teléfono y tableta.
              ...(forma === 'f'
                ? [{ variante: 'web' as const, media: '(min-width: 1101px)', sizes: '45vw' }]
                : []),
              {
                variante: forma === 'h' ? 'web' : 'poster',
                // Las mismas columnas que `.cart`: dos en teléfono, cuatro en tableta y seis en escritorio.
                // Las anchas recortan una foto 16:9 por los lados: se piden algo más anchas que su hueco.
                sizes: forma
                  ? '(max-width: 760px) 100vw, (max-width: 1100px) 60vw, 45vw'
                  : '(max-width: 760px) 50vw, (max-width: 1100px) 25vw, 17vw',
              },
            ]}
            // La imagen de siempre es un banner apaisado (≈2.4:1) recortado a cartel vertical: para que no se
            // amplíe, se pide por el alto del cartel (≈3 veces su ancho), no por el ancho.
            legado={{ ancho: 800, alto: 1000, sizes: '(max-width: 760px) 300vw, 100vw' }}
          />
        ) : (
          // Sin foto: la misma luz de escenario que en la cartelera completa; el nombre va abajo, una sola vez.
          <StageArt
            seed={c.href.split('/').pop() ?? c.id}
            className={styles.picArte}
            fade={false}
          />
        )}
        {c.estado ? (
          <span
            className={styles.picEstado}
            data-agotado={c.agotado ? '' : undefined}
            data-ultimos={c.estado.tipo === 'ultimos' ? '' : undefined}
          >
            {c.estado.etiqueta}
          </span>
        ) : null}
      </div>
      <div className={styles.cartTx}>
        <b>{c.titulo}</b>
        <div>
          <span>
            {diaConMes(c.fecha)} · {c.fechas ? `${c.fechas} fechas` : c.fecha.hora}
          </span>
          {/* Recinto y ciudad, cada uno en su renglón: juntos quedaba el «·» colgado o «Ciudad de / México». */}
          {c.lugar ? c.lugar.split(' · ').map((l) => <span key={l}>{l}</span>) : null}
          {c.precio ? <strong>desde {dinero(c.precio, c.moneda)}</strong> : null}
        </div>
      </div>
    </Link>
  );
}

/** Cartelera con filtro por categoría (íconos 3D y cuenta). También pinta los resultados de búsqueda. */
export function CarteleraTienda({
  titulo,
  eventos,
  vacio,
  h1 = false,
  conPrincipal = false,
}: {
  titulo: string;
  eventos: Cartel[];
  vacio: string;
  h1?: boolean;
  /** El evento de la portada va arriba y no se repite aquí: la cuenta dice «más» para cuadrar con las demás páginas. */
  conPrincipal?: boolean;
}) {
  const [cat, setCat] = useState<string | null>(null);
  const cats = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const e of eventos) cuenta.set(e.claveCategoria, (cuenta.get(e.claveCategoria) ?? 0) + 1);
    return [...cuenta.entries()].sort(
      (a, b) => (ORDEN.indexOf(a[0]) + 1 || 99) - (ORDEN.indexOf(b[0]) + 1 || 99) || b[1] - a[1]
    );
  }, [eventos]);
  const visibles = cat ? eventos.filter((e) => e.claveCategoria === cat) : eventos;
  const formas = formasDe(visibles.length);
  const Titulo = h1 ? 'h1' : 'h2';

  return (
    <section className={styles.cartelera} aria-labelledby="cartelera-titulo">
      <div className={styles.w} style={h1 ? { paddingTop: 12 } : undefined}>
        {cats.length > 1 ? (
          <div
            className={styles.cats}
            role="group"
            aria-label="Filtrar por categoría"
            data-scroll-x=""
          >
            <button
              type="button"
              className={styles.cat}
              aria-pressed={cat === null}
              onClick={() => setCat(null)}
            >
              <IconoCat clave="TODO" />
              Todo <em>{eventos.length}</em>
            </button>
            {cats.map(([clave, n]) => (
              <button
                key={clave}
                type="button"
                className={styles.cat}
                aria-pressed={cat === clave}
                onClick={() => setCat(cat === clave ? null : clave)}
              >
                <IconoCat clave={clave} />
                {ETIQUETA_CATEGORIA[clave] ?? ETIQUETA_CATEGORIA.OTHER} <em>{n}</em>
              </button>
            ))}
          </div>
        ) : null}
        <div className={styles.tit}>
          <Titulo id="cartelera-titulo" className={styles.d}>
            {titulo}
          </Titulo>
          <small aria-live="polite">
            {visibles.length === 1 ? '1 evento' : `${visibles.length} eventos`}
            {conPrincipal ? ' más' : ''}
          </small>
        </div>
        {visibles.length > 0 ? (
          <div className={styles.cart}>
            {visibles.map((c, i) => (
              <Tarjeta key={c.id} c={c} forma={formas[i] ?? ''} />
            ))}
          </div>
        ) : (
          <p className={styles.vacio}>{vacio}</p>
        )}
      </div>
    </section>
  );
}
