import type { SVGProps } from 'react';
import { GLIFOS, type NombreGlifo } from './glifos';

type Props = Omit<SVGProps<SVGSVGElement>, 'name'> & {
  nombre: NombreGlifo;
  tam?: number;
};

/** Glifo del Inicio (Phosphor). Decorativo: el texto que lo acompaña es el nombre accesible. */
export function Icono({ nombre, tam = 20, ...resto }: Props) {
  return (
    <svg
      viewBox="0 0 256 256"
      width={tam}
      height={tam}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...resto}
    >
      {GLIFOS[nombre].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
