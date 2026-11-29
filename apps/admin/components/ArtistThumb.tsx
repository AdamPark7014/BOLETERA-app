'use client';

import { useState, type CSSProperties } from 'react';
import { StageArt } from '@boletera/ui';
import { artistInitials } from '@/lib/artists';
import styles from './ArtistThumb.module.scss';

/** Foto del artista; si no hay o no carga, un fondo de escenario con sus iniciales. */
export function ArtistThumb({
  id,
  name,
  image,
  size = 64,
}: {
  id: string;
  name: string;
  image: string | null | undefined;
  size?: number;
}) {
  // Un `key` por enlace reinicia el aviso de «no cargó» cuando cambia la foto.
  return <ThumbBody key={image ?? ''} id={id} name={name} image={image} size={size} />;
}

function ThumbBody({
  id,
  name,
  image,
  size,
}: {
  id: string;
  name: string;
  image: string | null | undefined;
  size: number;
}) {
  const [broken, setBroken] = useState(false);
  const style = { '--thumb-size': `${size}px` } as CSSProperties;
  return (
    <span className={styles.thumb} style={style} aria-hidden="true">
      {image && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className={styles.image} onError={() => setBroken(true)} />
      ) : (
        <>
          <StageArt seed={id} fade={false} className={styles.art} />
          <span className={styles.initials}>{artistInitials(name)}</span>
        </>
      )}
    </span>
  );
}
