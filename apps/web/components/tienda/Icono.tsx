import { ICONOS_PATHS, type NombreIcono } from './iconos-paths';

export type { NombreIcono };

/**
 * Único lugar donde la tienda dibuja un icono. Hoy sale de `iconos-paths.ts` (Phosphor, provisional); al llegar los
 * iconos v5 solo cambia ese archivo. Decorativo por omisión: si el icono es lo único que dice algo, pasa `titulo`.
 */
export function Icono({
  nombre,
  tam = 20,
  titulo,
  className,
}: {
  nombre: NombreIcono;
  tam?: number;
  titulo?: string;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={tam}
      height={tam}
      viewBox="0 0 256 256"
      fill="currentColor"
      focusable="false"
      aria-hidden={titulo ? undefined : true}
      role={titulo ? 'img' : undefined}
      aria-label={titulo}
      dangerouslySetInnerHTML={{ __html: ICONOS_PATHS[nombre] }}
    />
  );
}
