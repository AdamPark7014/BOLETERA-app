import type { ModuleIconId } from '@boletera/ui';

/**
 * Iconos de módulo de la taquilla, TODOS en este archivo (Adam, 21-12-2026: deben poder cambiarse en un solo lugar).
 * Cada id es del catálogo de iconos v5 3D aprobados (`public/iconos-v5`, se pintan con `IconoV5.tsx`); si un id no
 * tuviera 3D cae al tile del sistema v4. Para cambiar un icono solo se cambian estas líneas.
 */
export const ICONO_PAGO = {
  CASH: 'efectivo',
  CARD: 'tarjeta',
  MIXED: 'mixto',
  COMP: 'cortesia',
} as const satisfies Record<'CASH' | 'CARD' | 'MIXED' | 'COMP', ModuleIconId>;

export const ICONO_MENU = {
  venta: 'vender',
  willcall: 'entregar',
  buscar: 'buscar',
  acceso: 'escanear',
  corte: 'corte',
  soporte: 'ayuda',
  ajustes: 'ajustes',
  atajos: 'mas',
} as const satisfies Record<string, ModuleIconId>;

/** Tarjeta «Entregar boletos» de la columna izquierda y botón «Corte de caja». */
export const ICONO_ENTREGAR: ModuleIconId = 'entregar';
export const ICONO_CORTE: ModuleIconId = 'corte';
