import { CONCEPT_LABELS, DEFAULT_VAT_RATE, PLATFORM_DEFAULT_RULES } from './charge-defaults';
import type {
  ChargeConcept,
  ChargeLine,
  ChargeResult,
  ChargeRuleLike,
  ChargeScope,
  ChargeScopeContext,
  TicketVatTreatment,
} from './charge-types';

/**
 * Calculadora única de cobros. Catálogo («desde»), ficha del evento, apartado, checkout, taquilla y reventa la
 * llaman a ella, así que el precio anunciado y el cobrado no se pueden separar (LFPC art. 7 Bis y criterio de
 * Profeco de feb-2026: el total no sube en el checkout).
 *
 * Orden: precio de la zona (ya con dinámico) → descuento solo sobre el boleto = base. Base $0 o cortesía ⇒ ningún
 * cargo al comprador. Cargo por servicio = clamp(% × base + fijo, mín, máx) o su escalón. IVA por concepto: el
 * boleto solo si el evento es gravado; cada cargo a la tasa de su regla. Cada línea se redondea a centavos y el
 * total es la suma de las líneas redondeadas.
 */

export type ResolvedRules = Partial<Record<ChargeConcept, ChargeRuleLike>>;

const SCOPE_RANK: Record<ChargeScope, number> = {
  PLATFORM: 0,
  ORGANIZATION: 1,
  EVENT: 2,
  OFFER: 3,
};

/** Redondeo a centavos, medio hacia arriba, sin el arrastre binario de los flotantes. */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100;
}

function toTime(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

/** ¿La regla es de esta plataforma, promotor, evento o zona? Sin mirar vigencia, canal ni forma de pago. */
export function matchesScope(rule: ChargeRuleLike, ctx: ChargeScopeContext): boolean {
  switch (rule.scope) {
    case 'PLATFORM':
      return true;
    case 'ORGANIZATION':
      return !!rule.organizationId && rule.organizationId === ctx.organizationId;
    case 'EVENT':
      return !!rule.eventId && rule.eventId === ctx.eventId;
    case 'OFFER':
      return !!rule.offerId && rule.offerId === ctx.offerId;
    default:
      return false;
  }
}

/** ¿La regla aplica a esta venta? Vigencia, nivel, canal, método de pago y meses. */
export function ruleApplies(rule: ChargeRuleLike, ctx: ChargeScopeContext): boolean {
  if (rule.enabled === false) return false;
  const now = (ctx.at ?? new Date()).getTime();
  const from = toTime(rule.activeFrom);
  const to = toTime(rule.activeTo);
  if (from != null && now < from) return false;
  if (to != null && now > to) return false;
  if (!matchesScope(rule, ctx)) return false;
  if (rule.channel && rule.channel !== (ctx.channel ?? 'WEB')) return false;
  if (rule.paymentMethod && rule.paymentMethod !== ctx.paymentMethod) return false;
  if (rule.minInstallments != null && rule.minInstallments > 0) {
    if ((ctx.installments ?? 0) < rule.minInstallments) return false;
  }
  return true;
}

/** Canal > método de pago > zona > evento > promotor > plataforma. */
function specificity(rule: ChargeRuleLike): number {
  return (
    (rule.channel ? 1000 : 0) +
    (rule.paymentMethod ? 500 : 0) +
    (rule.minInstallments ? 100 : 0) +
    SCOPE_RANK[rule.scope] * 10
  );
}

function isDefault(rule: ChargeRuleLike): boolean {
  return !!rule.id && rule.id.startsWith('default-');
}

/**
 * La regla que gana por concepto. Empates: una regla guardada gana a la de fábrica; luego la versión más alta y la
 * vigencia más reciente.
 */
export function resolveChargeRules(
  rules: ChargeRuleLike[],
  ctx: ChargeScopeContext,
  options: { withDefaults?: boolean } = {}
): ResolvedRules {
  const pool = options.withDefaults === false ? rules : [...PLATFORM_DEFAULT_RULES, ...rules];
  const out: ResolvedRules = {};
  for (const rule of pool) {
    if (!ruleApplies(rule, ctx)) continue;
    const current = out[rule.concept];
    if (!current || compareRules(rule, current) > 0) out[rule.concept] = rule;
  }
  return out;
}

function compareRules(a: ChargeRuleLike, b: ChargeRuleLike): number {
  const s = specificity(a) - specificity(b);
  if (s !== 0) return s;
  const d = Number(!isDefault(a)) - Number(!isDefault(b));
  if (d !== 0) return d;
  const v = (a.version ?? 1) - (b.version ?? 1);
  if (v !== 0) return v;
  return (toTime(a.activeFrom) ?? 0) - (toTime(b.activeFrom) ?? 0);
}

/** Monto de una regla sobre una base (por boleto o por orden), con escalón, mínimo y máximo. */
export function ruleAmount(rule: ChargeRuleLike, base: number): number {
  let percent = rule.percent ?? 0;
  let fixed = rule.fixedAmount ?? 0;
  let min = rule.minAmount ?? null;
  let max = rule.maxAmount ?? null;
  if (Array.isArray(rule.tiers) && rule.tiers.length > 0) {
    const tier =
      rule.tiers.find((t) => t.upTo == null || base <= t.upTo) ?? rule.tiers[rule.tiers.length - 1];
    percent = tier.percent ?? 0;
    fixed = tier.fixedAmount ?? 0;
    min = tier.minAmount ?? min;
    max = tier.maxAmount ?? max;
  }
  if (percent <= 0 && fixed <= 0) return 0;
  let value = percent * base + fixed;
  if (min != null && min > 0) value = Math.max(value, min);
  if (max != null && max > 0) value = Math.min(value, max);
  return round2(Math.max(0, value));
}

export interface ComputeChargesInput {
  /** Precio por boleto ya con precio dinámico, antes de descuento. */
  unitPrice: number;
  quantity: number;
  /** Descuento total sobre los boletos (código, lealtad). Nunca toca los cargos. */
  discount?: number;
  courtesy?: boolean;
  ticketVat?: TicketVatTreatment;
  ticketVatRate?: number;
  rules: ResolvedRules;
  /** Suma los conceptos por orden (cargo por orden, entrega, forma de pago). Falso al cotizar una zona sola. */
  includeOrderLevel?: boolean;
  /** Opcionales que el comprador marcó él mismo. Nunca premarcados. */
  selectedOptional?: ChargeConcept[];
  /** En reventa el comprador paga RESALE_BUYER_FEE en lugar de SERVICE_FEE. */
  serviceConcept?: 'SERVICE_FEE' | 'RESALE_BUYER_FEE';
}

const TICKET_LEVEL_BUYER: ChargeConcept[] = ['FACILITY_FEE'];
const ORDER_LEVEL_BUYER: ChargeConcept[] = ['ORDER_FEE', 'DELIVERY_FEE'];

function lineFrom(rule: ChargeRuleLike, unitAmount: number, quantity: number): ChargeLine | null {
  const amount = round2(unitAmount * quantity);
  if (amount <= 0) return null;
  const absorbed = rule.payer === 'BUYER' && rule.absorbedByPromoter;
  const payer = absorbed ? 'PROMOTER' : rule.payer;
  const vatRate = rule.vatRate ?? DEFAULT_VAT_RATE;
  return {
    concept: rule.concept,
    label: rule.label || CONCEPT_LABELS[rule.concept],
    unitAmount: round2(unitAmount),
    quantity,
    amount,
    vatRate,
    vat: round2(amount * vatRate),
    payer,
    beneficiary: rule.beneficiary,
    refundable: rule.refundable,
    absorbed,
    rebate: round2(amount * (rule.rebatePercent ?? 0)),
    ruleId: rule.id,
    ruleScope: rule.id && rule.id.startsWith('default-') ? 'DEFAULT' : rule.scope,
  };
}

function wanted(rule: ChargeRuleLike | undefined, selected: ChargeConcept[] | undefined) {
  if (!rule) return false;
  if (rule.optional && !(selected ?? []).includes(rule.concept)) return false;
  return true;
}

export function computeCharges(input: ComputeChargesInput): ChargeResult {
  const quantity = Math.max(0, Math.floor(input.quantity || 0));
  const unitPrice = Number.isFinite(input.unitPrice) && input.unitPrice > 0 ? input.unitPrice : 0;
  const discount = Math.max(0, input.discount ?? 0);
  const gross = round2(unitPrice * quantity);
  const subtotal = input.courtesy ? 0 : round2(Math.max(0, gross - discount));
  const baseUnit = quantity > 0 ? round2(subtotal / quantity) : 0;

  const ticketVatRate = input.ticketVatRate ?? DEFAULT_VAT_RATE;
  const ticketTaxed = input.ticketVat === 'TAXED';
  const lines: ChargeLine[] = [
    {
      concept: 'TICKET',
      label: CONCEPT_LABELS.TICKET,
      unitAmount: baseUnit,
      quantity,
      amount: subtotal,
      vatRate: ticketTaxed ? ticketVatRate : 0,
      vat: ticketTaxed ? round2(subtotal * ticketVatRate) : 0,
      payer: 'BUYER',
      beneficiary: 'PROMOTER',
      refundable: true,
      absorbed: false,
      rebate: 0,
    },
  ];

  // Gratis o cortesía: ningún cargo al comprador (Eventbrite, Boletia y DICE hacen lo mismo).
  if (subtotal > 0 && quantity > 0) {
    const { rules } = input;
    const serviceConcept = input.serviceConcept ?? 'SERVICE_FEE';
    for (const concept of [serviceConcept, ...TICKET_LEVEL_BUYER] as ChargeConcept[]) {
      const rule = rules[concept];
      if (!wanted(rule, input.selectedOptional)) continue;
      const line = lineFrom(rule!, ruleAmount(rule!, baseUnit), quantity);
      if (line) lines.push(line);
    }
    if (input.includeOrderLevel !== false) {
      for (const concept of ORDER_LEVEL_BUYER) {
        const rule = rules[concept];
        if (!wanted(rule, input.selectedOptional)) continue;
        const line = lineFrom(rule!, ruleAmount(rule!, subtotal), 1);
        if (line) lines.push(line);
      }
      // La forma de pago se cobra sobre lo que ya paga el comprador (boletos + cargos, sin IVA) y se ve antes de
      // confirmar.
      const pm = rules.PAYMENT_METHOD_FEE;
      if (wanted(pm, input.selectedOptional)) {
        const payBase = round2(
          lines
            .filter((l) => l.payer === 'BUYER' && !l.absorbed)
            .reduce((acc, l) => acc + l.amount, 0)
        );
        const line = lineFrom(pm!, ruleAmount(pm!, payBase), 1);
        if (line) lines.push(line);
      }
    }
    // Comisión interna al promotor: no la paga el comprador, se descuenta en la liquidación.
    const commission = rules.PROMOTER_COMMISSION;
    if (commission && commission.enabled !== false) {
      const amount = ruleAmount(commission, subtotal);
      if (amount > 0) {
        const line = lineFrom(
          { ...commission, payer: 'PROMOTER', absorbedByPromoter: false },
          amount,
          1
        );
        if (line) lines.push({ ...line, beneficiary: 'PLATFORM' });
      }
    }
  }

  return summarize(lines);
}

export function summarize(lines: ChargeLine[]): ChargeResult {
  let fees = 0;
  let taxes = 0;
  let absorbed = 0;
  let subtotal = 0;
  for (const l of lines) {
    if (l.concept === 'TICKET') {
      subtotal += l.amount;
      taxes += l.vat;
      continue;
    }
    if (l.payer === 'BUYER' && !l.absorbed) {
      fees += l.amount;
      taxes += l.vat;
    } else if (l.absorbed) {
      absorbed += l.amount + l.vat;
    }
  }
  subtotal = round2(subtotal);
  fees = round2(fees);
  taxes = round2(taxes);
  return {
    lines,
    subtotal,
    fees,
    taxes,
    total: round2(subtotal + fees + taxes),
    absorbedByPromoter: round2(absorbed),
  };
}

/** Las líneas que paga el comprador, para mostrarlas en ficha, checkout, taquilla y comprobante. */
export function buyerLines(result: ChargeResult): ChargeLine[] {
  return result.lines.filter((l) => l.concept === 'TICKET' || (l.payer === 'BUYER' && !l.absorbed));
}
