/**
 * Ícono 3D aprobado (juego v5). Los archivos ya viven en `public/iconos-v5/` de cada app:
 * `<id>-<claro|oscuro>-<64|128|192>.webp`. Claro y oscuro van los dos; el tema del sistema elige cuál se ve.
 */
export function Icono3D({ id, tam, className }: { id: string; tam: number; className?: string }) {
  const lado = tam <= 32 ? 64 : tam <= 64 ? 128 : 192;
  return (
    <span
      className={className ? `i3d ${className}` : 'i3d'}
      style={{ ['--s' as string]: `${tam}px` }}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="c"
        src={`/iconos-v5/${id}-claro-${lado}.webp`}
        alt=""
        width={tam}
        height={tam}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="o"
        src={`/iconos-v5/${id}-oscuro-${lado}.webp`}
        alt=""
        width={tam}
        height={tam}
      />
    </span>
  );
}
