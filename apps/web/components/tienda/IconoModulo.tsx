import type { CSSProperties } from 'react';
import s from './tienda.module.scss';

/** Los iconos de módulo v5 (3D) que ya existen en `public/iconos-v5`. Ver `iconos.json` de esa carpeta. */
export type NombreModulo =
  | 'agregar_calendario'
  | 'calendario'
  | 'como_llegar'
  | 'compras'
  | 'boletos'
  | 'reventa'
  | 'transferencias'
  | 'tarjeta'
  | 'spei'
  | 'oxxo'
  | 'ayuda'
  | 'soporte'
  | 'seguridad'
  | 'musica'
  | 'teatro';

const ANCHOS = [64, 128, 192] as const;

const ruta = (id: string, tema: 'claro' | 'oscuro', w: number) =>
  `/iconos-v5/${id}-${tema}-${w}.webp`;

const srcset = (id: string, tema: 'claro' | 'oscuro') =>
  ANCHOS.map((w) => `${ruta(id, tema, w)} ${w}w`).join(', ');

/**
 * Icono de módulo en 3D. Trae las dos versiones (claro y oscuro) y deja que la hoja de estilo muestre la del tema
 * activo (`html[data-bt-tema]`). Sobre una superficie que siempre es oscura (portada, dock) se pasa `fijo="oscuro"`.
 * El cuadrado ocupa ~83 % del lienzo: `tam` es el lado del lienzo, no del dibujo.
 */
export function IconoModulo({
  id,
  tam = 44,
  fijo,
  className,
}: {
  id: NombreModulo;
  tam?: number;
  fijo?: 'claro' | 'oscuro';
  className?: string;
}) {
  const estilo = { width: tam, height: tam } as CSSProperties;
  return (
    <span
      className={[s.icoMod, className].filter(Boolean).join(' ')}
      style={estilo}
      data-fijo={fijo}
      aria-hidden="true"
    >
      {fijo !== 'oscuro' ? (
        // eslint-disable-next-line @next/next/no-img-element -- webp ya optimizados, con srcset propio
        <img
          className={s.icoClaro}
          src={ruta(id, 'claro', 64)}
          srcSet={srcset(id, 'claro')}
          sizes={`${tam}px`}
          width={tam}
          height={tam}
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : null}
      {fijo !== 'claro' ? (
        // eslint-disable-next-line @next/next/no-img-element -- webp ya optimizados, con srcset propio
        <img
          className={s.icoOscuro}
          src={ruta(id, 'oscuro', 64)}
          srcSet={srcset(id, 'oscuro')}
          sizes={`${tam}px`}
          width={tam}
          height={tam}
          alt=""
          // El tema es siempre oscuro: esta es la que se ve, y diferida llegaba tarde al recorrer rápido.
          loading="eager"
          decoding="async"
        />
      ) : null}
    </span>
  );
}
