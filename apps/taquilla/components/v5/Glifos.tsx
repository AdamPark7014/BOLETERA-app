import type { CSSProperties } from 'react';

/**
 * Glifos de interfaz que el catálogo v4 (Phosphor) no trae para la venta: más, menos, borrar, cerrar, sol, luna,
 * usuario. Un solo trazo de 1.75, esquinas redondas, 24×24 (el mismo trazo de los íconos de la maqueta).
 */
const TRAZOS = {
  mas: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  atras: 'M15 6l-6 6 6 6',
  borrar: 'M20 5H9l-6 7 6 7h11a1 1 0 001-1V6a1 1 0 00-1-1zM13 9.5l5 5M18 9.5l-5 5',
  cerrar: 'M6 6l12 12M18 6L6 18',
  sol: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4',
  luna: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
  usuario: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0',
  candado:
    'M6.5 11h11a1 1 0 011 1v7a1 1 0 01-1 1h-11a1 1 0 01-1-1v-7a1 1 0 011-1zM8.5 11V8a3.5 3.5 0 017 0v3',
  reloj: 'M12 7v5l3 2M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17z',
  alerta: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  boleto:
    'M4 7a1 1 0 011-1h14a1 1 0 011 1v3a2 2 0 000 4v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3a2 2 0 000-4zM14 6v12',
  imprimir:
    'M7 8V4h10v4M7 17H5a1 1 0 01-1-1v-6a1 1 0 011-1h14a1 1 0 011 1v6a1 1 0 01-1 1h-2M7 14h10v6H7z',
  ayuda:
    'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM9.7 9.5a2.4 2.4 0 114 1.7c-.9.7-1.7 1.1-1.7 2.3M12 16.8h.01',
  persona: 'M12 12a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 20a7 7 0 0114 0',
  // Barra y pestañas de la caja, de línea como en la maqueta (los de color parecían emoji).
  buscar: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  entregar: 'M3 8h18v8H3zM8 8v8M12 12h5',
  corte: 'M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2zM9 9h6M9 13h6',
  vender:
    'M4 7a1 1 0 011-1h14a1 1 0 011 1v3a2 2 0 000 4v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3a2 2 0 000-4zM14 6v12',
} as const;

export type NombreGlifo = keyof typeof TRAZOS;

export function Glifo({
  nombre,
  size = 20,
  className,
  style,
  titulo,
}: {
  nombre: NombreGlifo;
  size?: number;
  className?: string;
  style?: CSSProperties;
  titulo?: string;
}) {
  return (
    <svg
      className={className}
      style={{ flex: 'none', ...style }}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={titulo ? 'img' : undefined}
      aria-label={titulo}
      aria-hidden={titulo ? undefined : true}
      focusable="false"
    >
      <path d={TRAZOS[nombre]} />
    </svg>
  );
}
