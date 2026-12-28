import type { CSSProperties, ReactNode } from 'react';
import { FotoEvento, focoCss } from '@/components/inicio/Arte';
import type { Foto as FotoDeEvento } from '@/lib/inicio/tipos';
import type { FotoFija } from './fotos';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** Matiz estable para el cartel tipográfico de un nombre sin arte. */
export function matizDe(texto: string): number {
  let h = 0;
  for (const c of texto) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

const VACIAS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'y', 'the']);

/** «Mateo Alborada» → «MA»: el monograma de un artista sin foto. */
export function inicialesDe(nombre: string): string {
  const palabras = nombre.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const buenas = palabras.filter((p) => !VACIAS.has(p.toLocaleLowerCase('es-MX')));
  return (buenas.length ? buenas : palabras)
    .slice(0, 2)
    .map((p) => p.charAt(0).toLocaleUpperCase('es-MX'))
    .join('');
}

/** Cartel con el nombre, para un evento o un nombre sin foto: nunca una tarjeta vacía. */
function Cartel({ titulo, hue }: { titulo: string; hue: number }) {
  return (
    <span className="cartel-t" style={{ '--h': hue } as Vars} aria-hidden="true">
      <i>{inicialesDe(titulo)}</i>
      <span>★ Black Ticket ★</span>
      <b>{titulo}</b>
    </span>
  );
}

/** La caja `.foto` de la maqueta con la imagen de un evento (arte del evento, imagen suelta o cartel tipográfico). */
export function Foto({
  foto,
  titulo,
  hue,
  sizes,
  clase,
  alt = '',
  prioridad = false,
  ancho = 900,
  amplia,
  children,
}: {
  foto: FotoDeEvento;
  titulo: string;
  hue?: number;
  sizes: string;
  clase?: string;
  alt?: string;
  prioridad?: boolean;
  /** Ancho en píxeles al que se pide la imagen suelta. */
  ancho?: number;
  /** `sizes` en monitor: ahí la caja pide más píxeles de los que trae la foto de tarjeta y se usa la apaisada. */
  amplia?: string;
  children?: ReactNode;
}) {
  const web = focoCss(foto, 'card');
  return (
    <div
      className={clase ? `foto ${clase}` : 'foto'}
      style={web ? ({ '--fp': `${web.x} ${web.y}` } as Vars) : undefined}
    >
      {foto.tipo === 'ninguna' ? (
        <Cartel titulo={titulo} hue={hue ?? matizDe(titulo)} />
      ) : (
        <FotoEvento
          foto={foto}
          alt={alt}
          prioridad={prioridad}
          fuentes={[
            ...(amplia
              ? [{ variante: 'web' as const, media: '(min-width: 1900px)', sizes: amplia }]
              : []),
            { variante: 'card', sizes },
          ]}
          legado={{ ancho, alto: Math.round(ancho * 0.75), sizes }}
        />
      )}
      {children}
    </div>
  );
}

/** Foto fija (categorías y ciudades): no es de ningún evento. */
export function Fija({ foto, sizes, clase }: { foto: FotoFija; sizes: string; clase?: string }) {
  return (
    <div
      className={clase ? `foto ${clase}` : 'foto'}
      style={foto.posicion ? ({ '--fp': foto.posicion } as Vars) : undefined}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- ya viene en webp a sus dos anchos */}
      <img
        src={`${foto.base}-${foto.anchos[0]}.webp`}
        srcSet={foto.anchos.map((a) => `${foto.base}-${a}.webp ${a}w`).join(', ')}
        sizes={sizes}
        width={foto.ancho}
        height={foto.alto}
        alt=""
        loading="lazy"
        decoding="async"
      />
    </div>
  );
}
