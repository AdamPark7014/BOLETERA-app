import { PLATFORM_DEFAULT_RULES } from './charge-defaults';
import type { ChargeRuleLike } from './charge-types';
import { computeCharges, resolveChargeRules, ruleAmount } from './compute-charges';
import { refundPolicyFor } from './refund-policy';
import { resaleCapExceeded, resaleSellerFee } from './resale-cap';

const defaults = (ctx: Parameters<typeof resolveChargeRules>[1] = {}) =>
  resolveChargeRules([], { channel: 'WEB', ...ctx });

const rule = (over: Partial<ChargeRuleLike>): ChargeRuleLike => ({
  ...PLATFORM_DEFAULT_RULES[0],
  id: 'r-' + Math.random().toString(36).slice(2),
  ...over,
});

describe('calculadora única de cobros', () => {
  it('caso de oro: boleto exento de $500 ⇒ $558 (500 + 50 de cargo + 8 de IVA del cargo)', () => {
    const r = computeCharges({ unitPrice: 500, quantity: 1, rules: defaults() });
    expect(r).toMatchObject({ subtotal: 500, fees: 50, taxes: 8, total: 558 });
  });

  it('evento gravado: el boleto también paga IVA ⇒ $638', () => {
    const r = computeCharges({
      unitPrice: 500,
      quantity: 1,
      ticketVat: 'TAXED',
      rules: defaults(),
    });
    expect(r.total).toBe(638);
    expect(r.taxes).toBe(88);
  });

  it('tope por boleto: $3,000 paga $250 de cargo y no $300', () => {
    const r = computeCharges({ unitPrice: 3000, quantity: 1, rules: defaults() });
    expect(r.fees).toBe(250);
    expect(r.total).toBe(3290);
  });

  it('mínimo por boleto: $100 paga $15 de cargo', () => {
    const r = computeCharges({ unitPrice: 100, quantity: 1, rules: defaults() });
    expect(r.total).toBe(117.4);
  });

  it('boleto gratis y cortesía: ningún cargo', () => {
    expect(computeCharges({ unitPrice: 0, quantity: 2, rules: defaults() }).total).toBe(0);
    const comp = computeCharges({ unitPrice: 800, quantity: 2, courtesy: true, rules: defaults() });
    expect(comp.total).toBe(0);
    expect(comp.lines).toHaveLength(1);
  });

  it('taquilla: el comprador no paga cargo por servicio', () => {
    const r = computeCharges({
      unitPrice: 500,
      quantity: 2,
      rules: defaults({ channel: 'TAQUILLA' }),
    });
    expect(r.total).toBe(1000);
  });

  it('el descuento va sobre el boleto, nunca sobre el cargo', () => {
    const r = computeCharges({ unitPrice: 500, quantity: 2, discount: 200, rules: defaults() });
    expect(r.subtotal).toBe(800);
    expect(r.fees).toBe(80);
    expect(r.total).toBe(892.8);
  });

  it('absorbido por el promotor: el comprador no lo ve y queda para la liquidación', () => {
    const rules = resolveChargeRules(
      [rule({ concept: 'SERVICE_FEE', scope: 'EVENT', eventId: 'e1', absorbedByPromoter: true })],
      { eventId: 'e1' }
    );
    const r = computeCharges({ unitPrice: 500, quantity: 1, rules });
    expect(r.total).toBe(500);
    expect(r.absorbedByPromoter).toBe(58);
  });

  it('escalones por precio (estilo Ticket Fairy): $40 mínimo, 10 % y 8 % arriba de $10,000', () => {
    const tiered = rule({
      concept: 'SERVICE_FEE',
      minAmount: null,
      maxAmount: null,
      tiers: [
        { upTo: 400, percent: 0, fixedAmount: 40 },
        { upTo: 10000, percent: 0.1 },
        { upTo: null, percent: 0.08 },
      ],
    });
    expect(ruleAmount(tiered, 300)).toBe(40);
    expect(ruleAmount(tiered, 2000)).toBe(200);
    expect(ruleAmount(tiered, 20000)).toBe(1600);
  });

  it('meses sin intereses: el recargo solo aparece con MSI y si el promotor no lo absorbe', () => {
    const msi = rule({
      concept: 'PAYMENT_METHOD_FEE',
      scope: 'EVENT',
      eventId: 'e1',
      perUnit: 'ORDER',
      percent: 0.05,
      minAmount: null,
      maxAmount: null,
      paymentMethod: 'CARD',
      minInstallments: 3,
    });
    const without = resolveChargeRules([msi], { eventId: 'e1', paymentMethod: 'CARD' });
    expect(
      computeCharges({ unitPrice: 500, quantity: 1, rules: without, includeOrderLevel: true }).total
    ).toBe(558);
    const withMsi = resolveChargeRules([msi], {
      eventId: 'e1',
      paymentMethod: 'CARD',
      installments: 6,
    });
    const r = computeCharges({
      unitPrice: 500,
      quantity: 1,
      rules: withMsi,
      includeOrderLevel: true,
    });
    // 5 % de (500 + 50) = 27.50 + IVA 4.40
    expect(r.total).toBe(589.9);
  });

  it('redondeo: el total es la suma exacta de las líneas redondeadas', () => {
    const r = computeCharges({ unitPrice: 333.33, quantity: 3, rules: defaults() });
    const sum = r.lines
      .filter((l) => l.concept === 'TICKET' || (l.payer === 'BUYER' && !l.absorbed))
      .reduce((acc, l) => acc + l.amount + l.vat, 0);
    expect(r.total).toBe(Math.round(sum * 100) / 100);
  });

  it('un opcional nunca se cobra si el comprador no lo marcó', () => {
    const delivery = rule({
      concept: 'DELIVERY_FEE',
      perUnit: 'ORDER',
      fixedAmount: 80,
      percent: 0,
      minAmount: null,
      maxAmount: null,
      optional: true,
    });
    const rules = resolveChargeRules([delivery], {});
    expect(
      computeCharges({ unitPrice: 500, quantity: 1, rules, includeOrderLevel: true }).total
    ).toBe(558);
    expect(
      computeCharges({
        unitPrice: 500,
        quantity: 1,
        rules,
        includeOrderLevel: true,
        selectedOptional: ['DELIVERY_FEE'],
      }).total
    ).toBe(650.8);
  });
});

describe('herencia de reglas', () => {
  const plat = rule({ concept: 'SERVICE_FEE', percent: 0.1 });
  const org = rule({
    concept: 'SERVICE_FEE',
    scope: 'ORGANIZATION',
    organizationId: 'o1',
    percent: 0.12,
  });
  const ev = rule({ concept: 'SERVICE_FEE', scope: 'EVENT', eventId: 'e1', percent: 0.08 });
  const zone = rule({ concept: 'SERVICE_FEE', scope: 'OFFER', offerId: 'z1', percent: 0.05 });
  const all = [plat, org, ev, zone];

  it('gana el nivel más específico: zona > evento > promotor > plataforma', () => {
    expect(
      resolveChargeRules(all, { organizationId: 'o1', eventId: 'e1', offerId: 'z1' }).SERVICE_FEE
        ?.id
    ).toBe(zone.id);
    expect(resolveChargeRules(all, { organizationId: 'o1', eventId: 'e1' }).SERVICE_FEE?.id).toBe(
      ev.id
    );
    expect(resolveChargeRules(all, { organizationId: 'o1' }).SERVICE_FEE?.id).toBe(org.id);
    expect(resolveChargeRules(all, { organizationId: 'o2' }).SERVICE_FEE?.id).toBe(plat.id);
  });

  it('el canal gana a todo: taquilla sin cargo aunque la zona tenga uno', () => {
    expect(
      resolveChargeRules(all, {
        organizationId: 'o1',
        eventId: 'e1',
        offerId: 'z1',
        channel: 'TAQUILLA',
      }).SERVICE_FEE?.id
    ).toBe('default-service-fee-taquilla');
  });

  it('una regla fuera de vigencia o apagada no cuenta', () => {
    const old = rule({ ...ev, id: 'old', activeTo: '2020-01-01' });
    const off = rule({ ...zone, id: 'off', enabled: false });
    expect(
      resolveChargeRules([plat, old, off], { eventId: 'e1', offerId: 'z1' }).SERVICE_FEE?.id
    ).toBe(plat.id);
  });
});

describe('reventa topada', () => {
  it('no puede pasar del precio original', () => {
    expect(resaleCapExceeded(600, 500)).toBe(true);
    expect(resaleCapExceeded(500, 500)).toBe(false);
  });

  it('comisión del vendedor 5 % con tope de $100', () => {
    const rules = resolveChargeRules([], {});
    expect(resaleSellerFee(500, rules)).toBe(25);
    expect(resaleSellerFee(5000, rules)).toBe(100);
  });
});

describe('reembolsos por causa', () => {
  const sale = computeCharges({ unitPrice: 500, quantity: 1, rules: defaults() });

  it('cancelación del proveedor: boleto + cargos + 20 %', () => {
    const plan = refundPolicyFor('PROVIDER_CANCELLATION', sale.lines);
    expect(plan.total).toBe(669.6);
  });

  it('fuerza mayor: boleto + cargos, sin bonificación', () => {
    expect(refundPolicyFor('FORCE_MAJEURE', sale.lines).total).toBe(558);
  });

  it('voluntario: solo el boleto y solo si el evento lo permite', () => {
    expect(refundPolicyFor('VOLUNTARY', sale.lines).total).toBe(0);
    expect(refundPolicyFor('VOLUNTARY', sale.lines, { eventAllowsVoluntary: true }).total).toBe(
      500
    );
  });
});
