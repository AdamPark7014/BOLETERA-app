'use client';

import { EncabezadoTienda } from '@/components/tienda/EncabezadoTienda';

type SiteHeaderProps = {
  /** Compacto (pago, fila): sin buscador. */
  compact?: boolean;
  /** Compatibilidad con llamadas anteriores; el tema es único. */
  theme?: 'light' | 'dark';
};

/**
 * Encabezado de todas las páginas de la tienda: el mismo encabezado único de la galería aprobada (logo, buscador,
 * Mis boletos y Entrar), fijo arriba. `compact` quita el buscador (pago, fila de espera).
 */
export function SiteHeader({ compact = false }: SiteHeaderProps) {
  return <EncabezadoTienda variante={compact ? 'compacto' : 'solido'} />;
}
