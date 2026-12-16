import { chargesFor, ratesFromSettings } from '../pricing-rates';
import { PLATFORM_DEFAULT_RULES } from './charge-defaults';
import { promoterCharges, promoterCommission } from './freeze-lines';

// Decisión de Adam (16-12-2026): la comisión al promotor es 0 % cuando el comprador paga el cargo por servicio;
// si el promotor absorbe el cargo, Black Ticket le cobra ese mismo cargo y nada más.
describe('comisión al promotor', () => {
  const org = 'org-1';
  const rates = (extra: object = {}) => ({
    ...ratesFromSettings({}),
    env: { organizationId: org, eventId: 'ev-1' },
    ...extra,
  });

  it('por omisión no descuenta nada al promotor: el ingreso sale del cargo al comprador', () => {
    const r = chargesFor(500, rates(), { quantity: 1 });
    expect(r.total).toBe(558);
    expect(promoterCharges(r.lines)).toBe(0);
    expect(promoterCommission(r.lines)).toBe(0);
  });

  it('si el promotor absorbe el cargo, se le cobra el mismo cargo con su IVA y el comprador paga el boleto', () => {
    const fee = PLATFORM_DEFAULT_RULES.find((x) => x.id === 'default-service-fee')!;
    const r = chargesFor(
      500,
      rates({
        env: {
          organizationId: org,
          eventId: 'ev-1',
          rules: [
            {
              ...fee,
              id: 'absorbe',
              scope: 'ORGANIZATION',
              organizationId: org,
              absorbedByPromoter: true,
            },
          ],
        },
      }),
      { quantity: 1 }
    );
    expect(r.total).toBe(500);
    expect(promoterCharges(r.lines)).toBe(58);
    expect(promoterCommission(r.lines)).toBe(0);
  });

  it('una organización con commissionRate guardado sigue cobrando su comisión como regla', () => {
    const r = chargesFor(500, rates({ promoterCommissionRate: 0.05 }), { quantity: 1 });
    expect(r.total).toBe(558);
    // 5 % de $500 = $25 más IVA 16 % = $29.
    expect(promoterCommission(r.lines)).toBe(29);
    expect(promoterCharges(r.lines)).toBe(29);
  });

  it('en taquilla tampoco hay comisión', () => {
    const r = chargesFor(500, rates(), { quantity: 1, channel: 'TAQUILLA' });
    expect(r.total).toBe(500);
    expect(promoterCharges(r.lines)).toBe(0);
  });
});
