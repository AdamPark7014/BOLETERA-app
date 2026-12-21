import { ModuleIcon, type ModuleIconId } from '@boletera/ui';

/**
 * Icono de módulo del panel v5. Hoy es el tile de color del sistema v4; cuando Adam apruebe los iconos 3D
 * (`/public/iconos-v5/<id>-<claro|oscuro>-<64|128|192>.webp`), se cambia aquí y todo el panel los toma.
 */
export function IconoModulo({
  id,
  size = 28,
  className,
}: {
  id: ModuleIconId;
  size?: number;
  className?: string;
}) {
  return <ModuleIcon id={id} size={size} className={className} />;
}
