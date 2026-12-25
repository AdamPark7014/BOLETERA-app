import {
  DEFAULT_POS_CASH_VARIANCE_PIN_THRESHOLD,
  DEFAULT_POS_EVENTS_LOOKBACK_HOURS,
  BLIND_COUNT_ADMIN_ROLES,
  mergePosOrgSettings,
  posOrgSettingsFrom,
  redactBlindSummary,
  roundMoney2,
} from './pos-org-settings';

describe('posOrgSettingsFrom', () => {
  it('usa valores por omisión', () => {
    expect(posOrgSettingsFrom(null)).toEqual({
      cashVariancePinThreshold: DEFAULT_POS_CASH_VARIANCE_PIN_THRESHOLD,
      eventsLookbackHours: DEFAULT_POS_EVENTS_LOOKBACK_HOURS,
      blindCount: false,
    });
  });

  it('lee settings de la organización', () => {
    expect(
      posOrgSettingsFrom({ posCashVariancePinThreshold: 20, posEventsLookbackHours: 24 })
    ).toEqual({ cashVariancePinThreshold: 20, eventsLookbackHours: 24, blindCount: false });
  });

  it('acota horas a 168', () => {
    expect(posOrgSettingsFrom({ posEventsLookbackHours: 999 }).eventsLookbackHours).toBe(168);
  });
});

describe('mergePosOrgSettings', () => {
  it('mergea sin borrar otras llaves', () => {
    const next = mergePosOrgSettings({ a: 1 }, { posCashVariancePinThreshold: 10 });
    expect(next.a).toBe(1);
    expect(next.posCashVariancePinThreshold).toBe(10);
  });

  it('rechaza umbral negativo', () => {
    expect(() => mergePosOrgSettings({}, { posCashVariancePinThreshold: -1 })).toThrow();
  });
});

describe('roundMoney2', () => {
  it('evita error de coma flotante', () => {
    expect(roundMoney2(0.1 + 0.2)).toBe(0.3);
  });
});

describe('corte ciego', () => {
  it('apagado por omisión y solo se prende con true', () => {
    expect(posOrgSettingsFrom({}).blindCount).toBe(false);
    expect(posOrgSettingsFrom({ posBlindCount: 'true' }).blindCount).toBe(false);
    expect(posOrgSettingsFrom({ posBlindCount: true }).blindCount).toBe(true);
  });

  it('se guarda sin tocar otras llaves y rechaza lo que no es booleano', () => {
    expect(mergePosOrgSettings({ a: 1 }, { posBlindCount: true })).toEqual({
      a: 1,
      posBlindCount: true,
    });
    expect(() => mergePosOrgSettings({}, { posBlindCount: 'si' as unknown as boolean })).toThrow(
      'posBlindCount inválido'
    );
  });

  it('el supervisor de la caja no lo cambia; la administración sí', () => {
    expect(BLIND_COUNT_ADMIN_ROLES.has('TAQUILLA_SUPERVISOR')).toBe(false);
    expect(BLIND_COUNT_ADMIN_ROLES.has('TAQUILLA')).toBe(false);
    expect(BLIND_COUNT_ADMIN_ROLES.has('ADMIN')).toBe(true);
    expect(BLIND_COUNT_ADMIN_ROLES.has('SUPER_ADMIN')).toBe(true);
    for (const rol of ['PROMOTER', 'VENUE_MANAGER', 'TAQUILLA_ADMIN']) {
      expect(BLIND_COUNT_ADMIN_ROLES.has(rol)).toBe(false);
    }
  });

  it('la caja no recibe el esperado ni las sumas de las que sale', () => {
    const out = redactBlindSummary({
      expectedCash: 1500,
      cashSales: 1000,
      totalRevenue: 2400,
      byMethod: { CASH: 1000, CARD: 1400 },
      openingCash: 500,
      recentSales: [{ total: 1000 }],
    });
    expect(out.expectedCash).toBeNull();
    expect(out.cashSales).toBeNull();
    expect(out.totalRevenue).toBeNull();
    expect(out.byMethod).toEqual({ CARD: 1400 });
    expect(out.blindCount).toBe(true);
    expect(out.recentSales).toHaveLength(1);
  });
});
