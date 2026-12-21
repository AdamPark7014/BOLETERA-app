import { ModuleIcon, type ModuleIconId } from '@boletera/ui';
import s from './IconoV5.module.scss';

/**
 * Icono de módulo de la taquilla v5: render 3D aprobado de `/public/iconos-v5/<id>-<claro|oscuro>-<64|128|192>.webp`.
 * Único punto de cambio junto con `iconos.ts`. Si un id no tiene 3D, cae al tile de color del sistema v4.
 * Las dos versiones van en el HTML y el tema muestra una (sin parpadeo al cambiar de tema).
 */
const CON_3D = new Set<string>([
  'inicio',
  'vender',
  'entregar',
  'buscar',
  'escanear',
  'corte',
  'mas',
  'efectivo',
  'tarjeta',
  'mixto',
  'cortesia',
  'boletos',
  'puerta',
  'reembolsos',
]);

function origen(id: string, tema: 'claro' | 'oscuro') {
  const base = `/iconos-v5/${id}-${tema}`;
  return `${base}-64.webp 1x, ${base}-128.webp 2x, ${base}-192.webp 3x`;
}

export function IconoV5({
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
