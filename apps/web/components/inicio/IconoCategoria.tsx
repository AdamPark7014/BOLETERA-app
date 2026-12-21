import { RANURAS } from './ranuras';
import { Icono } from './Icono';
import styles from './inicio.module.scss';

const TAMANOS = [64, 128, 192] as const;

const srcset = (id: string, tema: 'claro' | 'oscuro') =>
  TAMANOS.map((t, i) => `${RANURAS.carpetaIconos}/${id}-${tema}-${t}.webp ${i + 1}x`).join(', ');

/**
 * Icono de categoría: el 3D de `ranuras.ts` (versión clara y oscura; el CSS enseña la del tema elegido) o, si esa
 * categoría no tiene, un mosaico genérico de boleto. `tam` es el lado del cuadro visible: el lienzo del icono trae
 * margen, por eso la imagen se pide más grande y se centra.
 */
export function IconoCategoria({ clave, tam }: { clave: string; tam: number }) {
  const id = RANURAS.iconos[clave];
  if (id) {
    const lienzo = Math.round(tam / RANURAS.llenoIcono);
    const comun = {
      width: lienzo,
      height: lienzo,
      alt: '',
      loading: 'lazy',
      decoding: 'async',
    } as const;
    return (
      <span className={styles.icoCat} style={{ width: tam, height: tam }} aria-hidden="true">
        {/* WebP propios del repositorio, ya en 1x/2x/3x: no pasan por el optimizador de imágenes. */}
        {/* eslint-disable @next/next/no-img-element */}
        <img
          {...comun}
          className={styles.icoClaro}
          src={`${RANURAS.carpetaIconos}/${id}-claro-64.webp`}
          srcSet={srcset(id, 'claro')}
        />
        <img
          {...comun}
          className={styles.icoOscuro}
          src={`${RANURAS.carpetaIconos}/${id}-oscuro-64.webp`}
          srcSet={srcset(id, 'oscuro')}
        />
        {/* eslint-enable @next/next/no-img-element */}
      </span>
    );
  }
  return (
    <span className={styles.tileGen} style={{ width: tam, height: tam }} aria-hidden="true">
      <Icono nombre="ticket-fill" tam={Math.round(tam * 0.5)} />
    </span>
  );
}
