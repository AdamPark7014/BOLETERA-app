import { ModuleIcon, type ModuleIconId } from '@boletera/ui';
import s from './IconoModulo.module.scss';

/**
 * Icono de módulo del panel v5: el render 3D aprobado (`/public/iconos-v5/<id>-<claro|oscuro>-<64|128|192>.webp`,
 * catálogo en `iconos.json`). Es el único punto de cambio: si un id no tiene 3D, cae al tile de color del sistema v4.
 * Las dos versiones (claro y oscuro) van en el HTML y el tema muestra una; así no hay parpadeo al cambiar de tema.
 */
const CON_3D = new Set<string>([
  'inicio',
  'eventos',
  'recintos',
  'ordenes',
  'liquidaciones',
  'cupones',
  'equipo',
  'reportes',
  'calendario',
  'compradores',
  'reembolsos',
  'crear',
  'vender',
  'cortesia',
  'buscar',
  'mas',
  'boletos',
  'tarjeta',
  'spei',
  'efectivo',
  'a_reembolsos',
  'a_sinboletos',
  'a_atorados',
  'a_contracargos',
]);

function origen(id: string, tema: 'claro' | 'oscuro') {
  const base = `/iconos-v5/${id}-${tema}`;
  return `${base}-64.webp 1x, ${base}-128.webp 2x, ${base}-192.webp 3x`;
}

export function IconoModulo({
  id,
  size = 28,
  className,
}: {
  id: ModuleIconId;
  size?: number;
  className?: string;
}) {
  if (!CON_3D.has(id)) return <ModuleIcon id={id} size={size} className={className} />;
  const clase = className ? `${s.icono} ${className}` : s.icono;
  return (
    <span className={clase} style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={s.claro}
        src={`/iconos-v5/${id}-claro-128.webp`}
        srcSet={origen(id, 'claro')}
        width={size}
        height={size}
        alt=""
        decoding="async"
        draggable={false}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={s.oscuro}
        src={`/iconos-v5/${id}-oscuro-128.webp`}
        srcSet={origen(id, 'oscuro')}
        width={size}
        height={size}
        alt=""
        decoding="async"
        draggable={false}
      />
    </span>
  );
}
