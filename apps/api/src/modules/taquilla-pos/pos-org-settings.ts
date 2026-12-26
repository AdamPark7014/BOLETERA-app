export const DEFAULT_POS_CASH_VARIANCE_PIN_THRESHOLD = 50;
export const DEFAULT_POS_EVENTS_LOOKBACK_HOURS = 12;

export type PosOrgSettings = {
  cashVariancePinThreshold: number;
  eventsLookbackHours: number;
  /**
   * Corte ciego (24-12-2026): la caja cuenta el efectivo sin ver cuánto debería haber; el esperado y la diferencia
   * se revelan al cerrar. Apagado por omisión, como siempre fue.
   */
  blindCount: boolean;
};

/**
 * Quién puede prender o apagar el corte ciego: solo el administrador de la organización y el superadministrador.
 * Quien administra la taquilla o el recinto no apaga el control que lo vigila.
 */
export const BLIND_COUNT_ADMIN_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

function settingsRecord(settings: unknown): Record<string, unknown> {
  if (typeof settings === 'object' && settings !== null && !Array.isArray(settings)) {
    return settings as Record<string, unknown>;
  }
  return {};
}

function nonNegNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function posOrgSettingsFrom(settings: unknown): PosOrgSettings {
  const s = settingsRecord(settings);
  const hoursRaw = nonNegNumber(s.posEventsLookbackHours, DEFAULT_POS_EVENTS_LOOKBACK_HOURS);
  const hours = Math.min(
    168,
    Math.max(1, Math.round(hoursRaw) || DEFAULT_POS_EVENTS_LOOKBACK_HOURS)
  );
  return {
    cashVariancePinThreshold: nonNegNumber(
      s.posCashVariancePinThreshold,
      DEFAULT_POS_CASH_VARIANCE_PIN_THRESHOLD
    ),
    eventsLookbackHours: hours,
    blindCount: s.posBlindCount === true,
  };
}

export function mergePosOrgSettings(
  settings: unknown,
  patch: {
    posCashVariancePinThreshold?: number;
    posEventsLookbackHours?: number;
    posBlindCount?: boolean;
  }
): Record<string, unknown> {
  const base = { ...settingsRecord(settings) };
  if (patch.posCashVariancePinThreshold !== undefined) {
    const n = Number(patch.posCashVariancePinThreshold);
    if (!Number.isFinite(n) || n < 0) throw new Error('posCashVariancePinThreshold inválido');
    base.posCashVariancePinThreshold = n;
  }
  if (patch.posEventsLookbackHours !== undefined) {
    const n = Number(patch.posEventsLookbackHours);
    if (!Number.isFinite(n) || n < 1 || n > 168) throw new Error('posEventsLookbackHours inválido');
    base.posEventsLookbackHours = Math.round(n);
  }
  if (patch.posBlindCount !== undefined) {
    if (typeof patch.posBlindCount !== 'boolean') throw new Error('posBlindCount inválido');
    base.posBlindCount = patch.posBlindCount;
  }
  return base;
}

/**
 * Resumen del turno para la caja con corte ciego: sin las sumas de las que sale el esperado (esperado, efectivo
 * vendido, total y efectivo por método). Las ventas una por una siguen (Buscar las usa para reimprimir).
 */
export function redactBlindSummary<
  T extends {
    expectedCash?: number | null;
    cashSales?: number | null;
    totalRevenue?: number | null;
    byMethod?: Record<string, number>;
    efectivoSinBoleto?: number | null;
    devueltoEnCaja?: number | null;
    devolucionesPorRegistrar?: number | null;
    devolucionesPorRegistrarCuantas?: number | null;
  },
>(summary: T): T & { blindCount: true } {
  const byMethod = { ...(summary.byMethod ?? {}) };
  delete byMethod.CASH;
  return {
    ...summary,
    expectedCash: null,
    cashSales: null,
    totalRevenue: null,
    byMethod,
    // Los movimientos del cajón dejarían sumar lo esperado.
    ...(summary.efectivoSinBoleto === undefined
      ? {}
      : { efectivoSinBoleto: null, devueltoEnCaja: null }),
    ...(summary.devolucionesPorRegistrar === undefined
      ? {}
      : { devolucionesPorRegistrar: null, devolucionesPorRegistrarCuantas: null }),
    blindCount: true,
  };
}

export function roundMoney2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}
