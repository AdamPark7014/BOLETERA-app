'use client';

import { useState, type ReactNode } from 'react';
import { V4Icon } from '@boletera/ui';
import { publicAsset } from '@/lib/web-url';
import {
  archivosDe,
  arteDe,
  matizDe,
  posicionDe,
  srcJpg,
  srcsetDe,
  type NombreVariante,
} from './arte';
import styles from './EventoArte.module.scss';

const API_BASE = process.env.NEXT_PUBLIC_ADMIN_API_URL || 'http://127.0.0.1:4000/api/v1';

/** Matiz del evento a partir de lo que trae `artwork` (38, el dorado de la marca, si no trae). */
export function matizDeEvento(artwork: unknown): number {
  return matizDe(arteDe(artwork));
}

/**
 * Arte de un evento: el recorte pedido (`artwork`, con su punto focal), la imagen vieja (`image`) o un respaldo
 * digno con el tema del evento. Nunca estira ni deja un hueco. Decorativo: el título va escrito junto, no en el `alt`.
 */
export function EventoArte({
  artwork,
  imagen,
  variante,
  sizes,
  ancho,
  circulo,
  className,
  glifo = 'ticket',
  respaldo,
}: {
  artwork?: unknown;
  imagen?: string | null;
  variante: NombreVariante;
  /** Atributo `sizes` del `<img>` (ancho real en pantalla). */
  sizes: string;
  /** Ancho aproximado en CSS px, para elegir el `src` de respaldo. */
  ancho: number;
  circulo?: boolean;
  className?: string;
  /** El dibujo del respaldo cuando no hay foto: el de su categoría. */
  glifo?: string;
  /** Lo que va en lugar del dibujo cuando no hay foto (el panel nuevo pone la fecha). */
  respaldo?: ReactNode;
}) {
  const [fallo, setFallo] = useState(false);
  const arte = arteDe(artwork);
  const archivos = archivosDe(arte, variante);
  const legado = publicAsset(imagen ?? null);
  const hue = matizDe(arte);
  const caja = [styles.caja, circulo ? styles.circulo : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  if (archivos && !fallo) {
    const avif = srcsetDe(archivos, 'avif', API_BASE);
    const webp = srcsetDe(archivos, 'webp', API_BASE);
    return (
      <span className={caja} data-evento="" style={{ ['--v4-ev-h' as string]: hue }}>
        <picture>
          {avif ? <source type="image/avif" srcSet={avif} sizes={sizes} /> : null}
          {webp ? <source type="image/webp" srcSet={webp} sizes={sizes} /> : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={srcJpg(archivos, ancho * 2, API_BASE)}
            alt=""
            width={archivos.width}
            height={archivos.height}
            loading="lazy"
            decoding="async"
            className={styles.img}
            style={{ objectPosition: posicionDe(archivos, arte) }}
            onError={() => setFallo(true)}
          />
        </picture>
      </span>
    );
  }

  if (legado && !fallo) {
    return (
      <span className={caja} data-evento="" style={{ ['--v4-ev-h' as string]: hue }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={legado}
          alt=""
          width={ancho}
          height={ancho}
          loading="lazy"
          decoding="async"
          className={styles.img}
          style={{ objectPosition: '50% 32%' }}
          onError={() => setFallo(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`${caja} ${styles.respaldo}`}
      data-evento=""
      style={{ ['--v4-ev-h' as string]: hue }}
    >
      {respaldo ?? <V4Icon name={glifo} size={circulo ? 14 : 22} weight="fill" />}
    </span>
  );
}
