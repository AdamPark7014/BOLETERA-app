import { GLIFOS } from './glifos';

export type PesoGlifo = keyof typeof GLIFOS;
export type NombreGlifo =
  | keyof (typeof GLIFOS)['regular']
  | keyof (typeof GLIFOS)['bold']
  | keyof (typeof GLIFOS)['fill'];

/** Glifo de línea del sistema. Si no existe en ese peso, usa el que haya. */
export function Glifo({
  nombre,
  tam = 24,
  peso = 'regular',
  className,
}: {
  nombre: NombreGlifo;
  tam?: number;
  peso?: PesoGlifo;
  className?: string;
}) {
  const todos = GLIFOS as Record<string, Record<string, string>>;
  const d =
    todos[peso]?.[nombre] ??
    todos.regular?.[nombre] ??
    todos.bold?.[nombre] ??
    todos.fill?.[nombre];
  if (!d) return null;
  return (
    <svg
      className={className ? `g ${className}` : 'g'}
      width={tam}
      height={tam}
      viewBox="0 0 256 256"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}
