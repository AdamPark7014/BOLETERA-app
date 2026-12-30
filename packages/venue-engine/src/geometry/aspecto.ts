import type { SeatMapLook } from '@boletera/shared';

const CAMPOS = [
  'seat',
  'wall',
  'accent',
  'ceiling',
  'floor',
  'curtain',
  'tent',
  'arcade',
] as const satisfies readonly (keyof SeatMapLook)[];

/** El aspecto del recinto con solo los colores bien escritos (`#rrggbb`). Sin ninguno, no hay aspecto. */
export function aspectoValido(raw: unknown): SeatMapLook | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const look: SeatMapLook = {};
  for (const k of CAMPOS) {
    const v = o[k];
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) look[k] = v.toLowerCase();
  }
  return Object.keys(look).length > 0 ? look : undefined;
}
