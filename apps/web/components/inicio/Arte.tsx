import Image from 'next/image';
import { archivosDe, focoDe, srcJpg, srcsetDe } from '@/lib/inicio/arte';
import type { ArchivosArte, ArteLite, Foto, NombreVariante } from '@/lib/inicio/tipos';

// Si el arte no trae la variante pedida se baja a la más parecida, en este orden.
const PARECIDAS: Record<NombreVariante, NombreVariante[]> = {
  card: ['card', 'poster', 'web', 'banner', 'phone', 'tablet', 'icon'],
  poster: ['poster', 'card', 'phone', 'web', 'banner', 'tablet', 'icon'],
  web: ['web', 'banner', 'tablet', 'card', 'poster', 'phone', 'icon'],
  banner: ['banner', 'web', 'tablet', 'card', 'poster', 'phone', 'icon'],
  phone: ['phone', 'poster', 'card', 'tablet', 'web', 'banner', 'icon'],
  tablet: ['tablet', 'web', 'card', 'banner', 'poster', 'phone', 'icon'],
  icon: ['icon', 'card', 'poster', 'phone', 'tablet', 'web', 'banner'],
};

function elegir(arte: ArteLite, variante: NombreVariante): ArchivosArte | null {
  for (const v of PARECIDAS[variante]) {
    const a = archivosDe(arte, v);
    if (a) return a;
  }
  return null;
}

type Fuente = { variante: NombreVariante; media?: string; sizes: string };

type Props = {
  foto: Foto;
  /** De la más específica (con `media`) a la general; la última es la del `<img>`. */
  fuentes: Fuente[];
  /** Texto alternativo. Vacío para fotos decorativas (el título ya está al lado). */
  alt?: string;
  prioridad?: boolean;
  className?: string;
  /** Tamaño en que se pide la imagen de siempre (sin arte) a `next/image`. */
  legado?: { ancho: number; alto: number; sizes: string };
};

/**
 * Foto de un evento. Con `artwork` pinta `<picture>` avif → webp → jpg a los anchos que dice el contrato, con el punto
 * focal de ESA imagen (el contenedor lo recibe con `focoCss` en `--fx`/`--fy`, porque el `<img>` es uno solo para todas
 * las fuentes y el teléfono puede cargar otra imagen con otro foco). Sin arte usa la imagen de siempre del evento (optimizada por `next/image`); sin nada, no pinta
 * nada y el contenedor enseña su fondo con el matiz del evento.
 */
export function FotoEvento({
  foto,
  fuentes,
  alt = '',
  prioridad = false,
  className,
  legado,
}: Props) {
  if (foto.tipo === 'ninguna') return null;

  if (foto.tipo === 'legado') {
    const l = legado ?? { ancho: 1200, alto: 800, sizes: '100vw' };
    return (
      <Image
        src={foto.src}
        alt={alt}
        width={l.ancho}
        height={l.alto}
        sizes={l.sizes}
        className={className}
        priority={prioridad}
        loading={prioridad ? undefined : 'lazy'}
      />
    );
  }

  const resueltas = fuentes
    .map((f) => ({ ...f, a: elegir(foto.arte, f.variante) }))
    .filter((f): f is Fuente & { a: ArchivosArte } => f.a !== null);
  if (resueltas.length === 0) return null;
  const base = resueltas[resueltas.length - 1]!;

  return (
    <picture>
      {resueltas.map((f) =>
        (['avif', 'webp'] as const).map((ext) => (
          <source
            key={`${f.variante}-${ext}`}
            type={`image/${ext}`}
            media={f.media}
            srcSet={srcsetDe(f.a, ext)}
            sizes={f.sizes}
          />
        ))
      )}
      {/* Las fuentes jpg con `media` van después de las modernas del mismo medio: así un navegador sin avif/webp
          sigue eligiendo el archivo del tamaño de su pantalla. */}
      {resueltas
        .filter((f) => f.media)
        .map((f) => (
          <source
            key={`${f.variante}-jpg`}
            type="image/jpeg"
            media={f.media}
            srcSet={srcsetDe(f.a, 'jpg')}
            sizes={f.sizes}
          />
        ))}
      {/* eslint-disable-next-line @next/next/no-img-element -- el arte ya viene en sus anchos y formatos */}
      <img
        src={srcJpg(base.a, 1280)}
        srcSet={srcsetDe(base.a, 'jpg')}
        sizes={base.sizes}
        width={base.a.width}
        height={base.a.height}
        alt={alt}
        className={className}
        loading={prioridad ? 'eager' : 'lazy'}
        fetchPriority={prioridad ? 'high' : undefined}
        decoding="async"
      />
    </picture>
  );
}

/** Punto focal (en %) del arte de una foto en una variante, para las variables CSS `--fx`/`--fy`. */
export function focoCss(foto: Foto, variante: NombreVariante): { x: string; y: string } | null {
  if (foto.tipo !== 'arte') return null;
  const a = elegir(foto.arte, variante);
  const f = focoDe(a, foto.arte);
  return { x: `${Math.round(f.x * 100)}%`, y: `${Math.round(f.y * 100)}%` };
}

/**
 * Encuadre de una variante para colocarla a mano (no con `object-position`): proporción alto/ancho del archivo y
 * altura del punto focal (0 a 1) dentro de él. Con esto la pantalla pone la cara donde no la tapa nada.
 */
export function encuadreDe(
  foto: Foto,
  variante: NombreVariante
): { proporcion: number; fy: number } | null {
  if (foto.tipo !== 'arte') return null;
  const a = elegir(foto.arte, variante);
  if (!a || !a.width || !a.height) return null;
  return { proporcion: a.height / a.width, fy: focoDe(a, foto.arte).y };
}

/** Ícono 1:1 para las miniaturas; sin arte cae a la imagen de siempre. */
export function MiniaturaEvento({
  foto,
  tam,
  className,
}: {
  foto: Foto;
  tam: number;
  className?: string;
}) {
  return (
    <FotoEvento
      foto={foto}
      fuentes={[{ variante: 'icon', sizes: `${tam}px` }]}
      className={className}
      legado={{ ancho: tam * 2, alto: tam * 2, sizes: `${tam}px` }}
    />
  );
}
