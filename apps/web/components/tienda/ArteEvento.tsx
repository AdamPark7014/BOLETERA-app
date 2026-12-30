import Image from 'next/image';
import type { CSSProperties } from 'react';
import {
  archivosDe,
  focoDe,
  posicionDe,
  srcJpg,
  srcsetDe,
  type ArchivosArte,
  type ArteEvento as Arte,
  type NombreVariante,
} from '@/lib/tienda/arte';

type Props = {
  arte: Arte | null | undefined;
  /** Recorte para pantallas anchas y, si es otro, el del teléfono (hasta 720 px). */
  variante: NombreVariante;
  varianteTelefono?: NombreVariante;
  /** Imagen de siempre (`bannerImage` o `image`) cuando el evento aún no trae `artwork`. */
  respaldo?: string | null;
  alt: string;
  /** Portada: carga primero. */
  prioridad?: boolean;
  /** Anchos de pantalla que ocupa la imagen, para que el navegador elija el archivo. */
  sizes: string;
  /** `sizes` del recorte del teléfono, si su hueco es más alto que la foto. */
  sizesTelefono?: string;
  /** `sizes` de la imagen de respaldo (una foto horizontal en un hueco vertical pide más píxeles). */
  sizesRespaldo?: string;
  className?: string;
  /** Foco del respaldo cuando no hay `artwork` (donde suele estar la cara). */
  focoRespaldo?: string;
};

function Fuentes({ a, media, sizes }: { a: ArchivosArte; media?: string; sizes: string }) {
  return (
    <>
      <source media={media} type="image/avif" srcSet={srcsetDe(a, 'avif')} sizes={sizes} />
      <source media={media} type="image/webp" srcSet={srcsetDe(a, 'webp')} sizes={sizes} />
    </>
  );
}

/**
 * La imagen del evento: el recorte hecho para cada pantalla (`artwork`) en avif/webp/jpg, con el punto focal de la
 * propia imagen; si el evento aún no lo trae, la foto de siempre. Sin ninguna de las dos no pinta nada (la portada
 * se queda con su fondo de color).
 */
export function ArteEvento({
  arte,
  variante,
  varianteTelefono,
  respaldo,
  alt,
  prioridad = false,
  sizes,
  sizesTelefono = '100vw',
  sizesRespaldo,
  className,
  focoRespaldo = '50% 30%',
}: Props) {
  const grande = archivosDe(arte, variante);
  const chico = varianteTelefono ? archivosDe(arte, varianteTelefono) : null;
  if (grande) {
    const posG = posicionDe(focoDe(grande, arte));
    const posT = chico ? posicionDe(focoDe(chico, arte)) : posG;
    const estilo = { '--pos-g': posG, '--pos-t': posT } as CSSProperties;
    return (
      <picture>
        {chico ? <Fuentes a={chico} media="(max-width: 720px)" sizes={sizesTelefono} /> : null}
        {chico ? (
          <source
            media="(max-width: 720px)"
            type="image/jpeg"
            srcSet={srcsetDe(chico, 'jpg')}
            sizes={sizesTelefono}
          />
        ) : null}
        <Fuentes a={grande} sizes={sizes} />
        {/* eslint-disable-next-line @next/next/no-img-element -- recortes ya optimizados por el API (avif/webp/jpg) */}
        <img
          className={className}
          style={estilo}
          src={srcJpg(grande, 1280)}
          srcSet={srcsetDe(grande, 'jpg')}
          sizes={sizes}
          width={grande.width}
          height={grande.height}
          alt={alt}
          decoding="async"
          loading={prioridad ? 'eager' : 'lazy'}
          fetchPriority={prioridad ? 'high' : undefined}
        />
      </picture>
    );
  }
  if (respaldo) {
    return (
      <Image
        src={respaldo}
        alt={alt}
        fill
        priority={prioridad}
        loading={prioridad ? 'eager' : undefined}
        fetchPriority={prioridad ? 'high' : undefined}
        sizes={sizesRespaldo ?? sizes}
        className={className}
        style={{ objectPosition: focoRespaldo }}
      />
    );
  }
  return null;
}
