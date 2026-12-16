/** Tipos y textos de la pantalla «Conceptos de cobro». El cálculo vive en el API (`/pricing/charge-rules/preview`). */

export type Concept =
  | 'SERVICE_FEE'
  | 'ORDER_FEE'
  | 'PAYMENT_METHOD_FEE'
  | 'FACILITY_FEE'
  | 'DELIVERY_FEE'
  | 'ADDON_FEE'
  | 'RESALE_SELLER_FEE'
  | 'RESALE_BUYER_FEE'
  | 'PROMOTER_COMMISSION'
  | 'COURTESY_FEE'
  | 'CHARGEBACK_FEE'
  | 'MUNICIPAL_TAX_INFO';

export type Tier = { upTo: number | null; percent: number; fixedAmount?: number };

export type RuleSummary = {
  id?: string;
  source: string;
  percent: number;
  fixedAmount: number;
  minAmount: number | null;
  maxAmount: number | null;
  tiers: Tier[] | null;
  perUnit: 'TICKET' | 'ORDER';
  payer: 'BUYER' | 'PROMOTER' | 'VENUE';
  absorbedByPromoter: boolean;
  beneficiary: 'PLATFORM' | 'VENUE' | 'PROMOTER';
  vatRate: number;
  refundable: boolean;
  optional: boolean;
};

export type ConceptRow = {
  concept: Concept;
  label: string;
  effective: RuleSummary | null;
  taquilla: RuleSummary | null;
  default: RuleSummary | null;
};

export type SavedRule = RuleSummary & {
  id: string;
  concept: Concept;
  scope: 'PLATFORM' | 'ORGANIZATION' | 'EVENT' | 'OFFER';
  organizationId: string | null;
  eventId: string | null;
  channel: string | null;
  enabled: boolean;
  version: number;
};

export type ChargeRulesView = { concepts: ConceptRow[]; rules: SavedRule[] };

export type PreviewLine = {
  concept: string;
  label: string;
  quantity: number;
  amount: number;
  vat: number;
  payer: string;
  absorbed: boolean;
};

export type Preview = {
  subtotal: number;
  fees: number;
  taxes: number;
  total: number;
  absorbedByPromoter: number;
  buyerLines: PreviewLine[];
  promoterLines: PreviewLine[];
  sources: Record<string, string>;
};

export type Draft = {
  concept: Concept;
  scope: 'ORGANIZATION' | 'PLATFORM';
  channel: string | null;
  mode: 'percent' | 'fixed' | 'mixed' | 'tiers';
  percent: string;
  fixedAmount: string;
  minAmount: string;
  maxAmount: string;
  tiers: { upTo: string; percent: string; fixedAmount: string }[];
  absorbedByPromoter: boolean;
  vatRate: string;
  refundable: boolean;
  optional: boolean;
};

export const GROUPS: { title: string; concepts: Concept[] }[] = [
  {
    title: 'Al comprador',
    concepts: [
      'SERVICE_FEE',
      'ORDER_FEE',
      'PAYMENT_METHOD_FEE',
      'FACILITY_FEE',
      'DELIVERY_FEE',
      'ADDON_FEE',
    ],
  },
  { title: 'Reventa', concepts: ['RESALE_BUYER_FEE', 'RESALE_SELLER_FEE'] },
  {
    title: 'Al promotor',
    concepts: ['PROMOTER_COMMISSION', 'COURTESY_FEE', 'CHARGEBACK_FEE', 'MUNICIPAL_TAX_INFO'],
  },
];

/** Conceptos que se configuran en el evento, no aquí. */
export const EVENT_ONLY: Concept[] = ['MUNICIPAL_TAX_INFO'];

const mxWhole = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});
const mxCents = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** $500 o $546.40: centavos solo cuando los hay, y entonces siempre dos. */
export function money(n: number | null | undefined): string {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return Number.isInteger(v) ? mxWhole.format(v) : mxCents.format(v);
}

export function pct(rate: number | null | undefined): string {
  const points = Math.round((Number(rate) || 0) * 10000) / 100;
  return `${points.toLocaleString('es-MX', { maximumFractionDigits: 2 })} %`;
}

/** «10 % · mín $15 · máx $250», «$150 por orden», «Escalones», «Sin cargo». */
export function valueText(rule: RuleSummary | null): string {
  if (!rule) return 'Sin cargo';
  if (rule.tiers && rule.tiers.length) return `${rule.tiers.length} escalones`;
  const parts: string[] = [];
  if (rule.percent > 0) parts.push(pct(rule.percent));
  if (rule.fixedAmount > 0) parts.push(money(rule.fixedAmount));
  if (!parts.length) return 'Sin cargo';
  let text = parts.join(' + ');
  if (rule.perUnit === 'ORDER') text += ' por orden';
  const limits: string[] = [];
  if (rule.minAmount) limits.push(`mín ${money(rule.minAmount)}`);
  if (rule.maxAmount) limits.push(`máx ${money(rule.maxAmount)}`);
  return limits.length ? `${text} · ${limits.join(' · ')}` : text;
}

export function payerText(rule: RuleSummary | null, concept?: Concept): string {
  if (!rule) return '—';
  if (concept === 'RESALE_SELLER_FEE') return 'Vendedor del boleto';
  if (rule.absorbedByPromoter) return 'Lo absorbe el promotor';
  if (rule.payer === 'BUYER') return rule.optional ? 'Comprador, si lo elige' : 'Comprador';
  if (rule.payer === 'VENUE') return 'Recinto';
  return 'Promotor';
}

export function isZero(rule: RuleSummary | null): boolean {
  return !rule || (!rule.tiers?.length && rule.percent <= 0 && rule.fixedAmount <= 0);
}

const num = (s: string): number => {
  const n = Number(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const optNum = (s: string): number | null => (s.trim() === '' ? null : num(s));

export function draftFrom(
  concept: Concept,
  rule: RuleSummary | null,
  channel: string | null
): Draft {
  const r = rule;
  const mode: Draft['mode'] = r?.tiers?.length
    ? 'tiers'
    : r && r.percent > 0 && r.fixedAmount > 0
      ? 'mixed'
      : r && r.fixedAmount > 0
        ? 'fixed'
        : 'percent';
  return {
    concept,
    scope: 'ORGANIZATION',
    channel,
    mode,
    percent: r ? String(Math.round(r.percent * 10000) / 100) : '0',
    fixedAmount: r ? String(r.fixedAmount || 0) : '0',
    minAmount: r?.minAmount != null ? String(r.minAmount) : '',
    maxAmount: r?.maxAmount != null ? String(r.maxAmount) : '',
    tiers: (r?.tiers ?? []).map((t) => ({
      upTo: t.upTo == null ? '' : String(t.upTo),
      percent: String(Math.round(t.percent * 10000) / 100),
      fixedAmount: String(t.fixedAmount ?? 0),
    })),
    absorbedByPromoter: !!r?.absorbedByPromoter,
    vatRate: r ? String(Math.round(r.vatRate * 10000) / 100) : '16',
    refundable: r?.refundable ?? true,
    optional: !!r?.optional,
  };
}

/** Borrador → cuerpo que entiende el API. */
export function draftBody(d: Draft, base: RuleSummary | null) {
  const usesPercent = d.mode === 'percent' || d.mode === 'mixed';
  const usesFixed = d.mode === 'fixed' || d.mode === 'mixed';
  return {
    concept: d.concept,
    scope: d.scope,
    channel: d.channel,
    percent: usesPercent ? num(d.percent) / 100 : 0,
    fixedAmount: usesFixed ? num(d.fixedAmount) : 0,
    minAmount: d.mode === 'tiers' ? null : optNum(d.minAmount),
    maxAmount: d.mode === 'tiers' ? null : optNum(d.maxAmount),
    tiers:
      d.mode === 'tiers'
        ? d.tiers.map((t) => ({
            upTo: optNum(t.upTo),
            percent: num(t.percent) / 100,
            fixedAmount: num(t.fixedAmount),
          }))
        : null,
    perUnit: base?.perUnit ?? 'TICKET',
    payer: base?.payer ?? 'BUYER',
    beneficiary: base?.beneficiary ?? 'PLATFORM',
    absorbedByPromoter: d.absorbedByPromoter,
    vatRate: num(d.vatRate) / 100,
    refundable: d.refundable,
    optional: d.optional,
  };
}

export const CHANNEL_OPTIONS = [
  { value: 'WEB', label: 'Web' },
  { value: 'MOBILE', label: 'App' },
  { value: 'TAQUILLA', label: 'Taquilla' },
];

export const METHOD_OPTIONS = [
  { value: 'CARD', label: 'Tarjeta' },
  { value: 'OXXO', label: 'OXXO' },
  { value: 'SPEI', label: 'SPEI' },
];
