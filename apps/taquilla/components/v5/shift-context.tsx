'use client';

import { createContext, useContext } from 'react';
import type { SessionSummary } from '@/lib/pos';

/**
 * Resumen del turno abierto. Lo pide una sola vez `PosShell` (cada 30 s y cuando la venta avisa que cobró) y lo
 * reparten a la columna de la izquierda de la venta («Últimas ventas» y «Tu turno») sin pedirlo otra vez.
 */
export type ShiftInfo = {
  summary: SessionSummary | null;
  /** «09:02», «ayer 09:02» o «11 dic · 09:02»; null si no hay turno o no se ha leído. */
  openedLabel: string | null;
  /** El turno abrió otro día: el corte mezcla días y se avisa. */
  stale: boolean;
  /** Hay turno abierto en esta caja (lo mismo que dice la barra), aunque su resumen no se haya podido leer todavía. */
  abierto: boolean;
};

export const ShiftContext = createContext<ShiftInfo>({
  summary: null,
  openedLabel: null,
  stale: false,
  abierto: false,
});

export function useShift(): ShiftInfo {
  return useContext(ShiftContext);
}
