import {
  SERVICE_FEE_RATE,
  TAX_RATE,
  mergeRateSettings,
  priceBreakdown,
  ratesFromSettings,
} from './pricing-rates';

describe('tasas de la organización', () => {
  it('vacío usa la tasa de entorno', () => {
    const rates = ratesFromSettings(null);
    expect(rates.serviceFeeRate).toBe(SERVICE_FEE_RATE);
    expect(rates.taxRate).toBe(TAX_RATE);
    expect(rates.serviceFeeSaved).toBe(false);
    expect(rates.taxSaved).toBe(false);
  });

  it('lo guardado gana y un número inválido no cuenta', () => {
    const rates = ratesFromSettings({
      serviceFeeRate: 0.12,
      taxRate: 1.6,
      managerPinHash: 'pin',
    });
    expect(rates.serviceFeeRate).toBe(0.12);
    expect(rates.taxRate).toBe(TAX_RATE);
    expect(rates.serviceFeeSaved).toBe(true);
    expect(rates.taxSaved).toBe(false);
  });

  it('cero es una tasa guardada', () => {
    const rates = ratesFromSettings({ serviceFeeRate: 0, taxRate: 0 });
    expect(rates.serviceFeeRate).toBe(0);
    expect(rates.taxRate).toBe(0);
    expect(rates.serviceFeeSaved).toBe(true);
    expect(rates.taxSaved).toBe(true);
  });

  it('guardar una tasa no borra plazos ni el PIN', () => {
    const next = mergeRateSettings(
      {
        managerPinHash: 'pin',
        refundSettlementBusinessDays: 6,
        transferDeadlineDays: 9,
      },
      { serviceFeeRate: 0.12 }
    );
    expect(next.managerPinHash).toBe('pin');
    expect(next.refundSettlementBusinessDays).toBe(6);
    expect(next.transferDeadlineDays).toBe(9);
    expect(next.serviceFeeRate).toBe(0.12);
    expect(next.taxRate).toBeUndefined();
  });

  // La fórmula cambió el 16-12-2026: el IVA va sobre el cargo, no sobre un boleto exento (LIVA art. 15-XIII).
  it('la fórmula es base + cargo + IVA del cargo, con el mínimo y el máximo de plataforma', () => {
    const row = priceBreakdown(1000, { serviceFeeRate: 0.12, taxRate: 0.16 });
    expect(row).toMatchObject({ base: 1000, fees: 120, taxes: 19.2, total: 1139.2 });
    expect(priceBreakdown(500)).toMatchObject({ base: 500, fees: 50, taxes: 8, total: 558 });
    expect(priceBreakdown(5000).fees).toBe(250);
  });

  it('una organización sin tasas guardadas no cambia los defaults de plataforma', () => {
    expect(priceBreakdown(500, ratesFromSettings({})).total).toBe(558);
  });

  it('taquilla no cobra cargo al comprador', () => {
    expect(priceBreakdown(500, undefined, { channel: 'TAQUILLA' }).total).toBe(500);
  });
});
