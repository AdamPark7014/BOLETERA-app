import type { ChargeConcept, ChargeRuleLike } from './charge-types';

/**
 * Reglas de plataforma por omisión. Se siembran en la base y además viven aquí: si la base no tiene ninguna regla,
 * el cálculo sigue dando lo mismo. Los montos salen de la comparativa (`docs/CONCEPTOS-DE-COBRO.md`):
 *
 * - Cargo por servicio 10 %, mínimo $15 y máximo $250 por boleto (Ticketmaster MX cobra 24 % sin tope).
 * - Sin cargo por orden (Ticketmaster cobra $50 por compra).
 * - En taquilla el comprador no paga cargo (igual que la taquilla del recinto de Ticketmaster).
 * - Reventa: comisión al vendedor 5 % con tope de $100; precio topado al original.
 * - Contracargo perdido: $150 al promotor, el costo real de la pasarela.
 */
export const DEFAULT_VAT_RATE = 0.16;

const base = {
  scope: 'PLATFORM' as const,
  percent: 0,
  fixedAmount: 0,
  minAmount: null,
  maxAmount: null,
  perUnit: 'TICKET' as const,
  payer: 'BUYER' as const,
  absorbedByPromoter: false,
  beneficiary: 'PLATFORM' as const,
  vatRate: DEFAULT_VAT_RATE,
  refundable: true,
  optional: false,
  enabled: true,
  version: 1,
};

export const PLATFORM_DEFAULT_RULES: ChargeRuleLike[] = [
  {
    ...base,
    id: 'default-service-fee',
    concept: 'SERVICE_FEE',
    percent: 0.1,
    minAmount: 15,
    maxAmount: 250,
    label: 'Cargo por servicio',
  },
  {
    ...base,
    id: 'default-service-fee-taquilla',
    concept: 'SERVICE_FEE',
    channel: 'TAQUILLA',
    label: 'Cargo por servicio',
  },
  {
    ...base,
    id: 'default-order-fee',
    concept: 'ORDER_FEE',
    perUnit: 'ORDER',
    label: 'Cargo por orden',
  },
  {
    ...base,
    id: 'default-payment-method-fee',
    concept: 'PAYMENT_METHOD_FEE',
    perUnit: 'ORDER',
    label: 'Cargo por forma de pago',
  },
  {
    ...base,
    id: 'default-facility-fee',
    concept: 'FACILITY_FEE',
    beneficiary: 'VENUE',
    label: 'Cargo del recinto',
  },
  {
    ...base,
    id: 'default-delivery-fee',
    concept: 'DELIVERY_FEE',
    perUnit: 'ORDER',
    refundable: false,
    label: 'Entrega digital',
  },
  {
    ...base,
    id: 'default-addon-fee',
    concept: 'ADDON_FEE',
    percent: 0.05,
    label: 'Cargo de extras',
  },
  {
    ...base,
    id: 'default-resale-seller-fee',
    concept: 'RESALE_SELLER_FEE',
    percent: 0.05,
    maxAmount: 100,
    payer: 'PROMOTER',
    refundable: false,
    label: 'Comisión de reventa (vendedor)',
  },
  {
    ...base,
    id: 'default-resale-buyer-fee',
    concept: 'RESALE_BUYER_FEE',
    percent: 0.1,
    minAmount: 15,
    maxAmount: 250,
    label: 'Cargo por servicio (reventa)',
  },
  {
    ...base,
    id: 'default-promoter-commission',
    concept: 'PROMOTER_COMMISSION',
    payer: 'PROMOTER',
    refundable: true,
    label: 'Comisión al promotor',
  },
  {
    ...base,
    id: 'default-courtesy-fee',
    concept: 'COURTESY_FEE',
    payer: 'PROMOTER',
    refundable: false,
    label: 'Cortesía extra',
  },
  {
    ...base,
    id: 'default-chargeback-fee',
    concept: 'CHARGEBACK_FEE',
    perUnit: 'ORDER',
    fixedAmount: 150,
    payer: 'PROMOTER',
    refundable: false,
    label: 'Contracargo',
  },
  {
    ...base,
    id: 'default-municipal-tax-info',
    concept: 'MUNICIPAL_TAX_INFO',
    payer: 'PROMOTER',
    beneficiary: 'PROMOTER',
    vatRate: 0,
    refundable: false,
    label: 'Impuesto municipal de espectáculos',
  },
];

/** Nombre corto de cada concepto, para pantallas y estado de cuenta. */
export const CONCEPT_LABELS: Record<ChargeConcept | 'TICKET', string> = {
  TICKET: 'Boleto',
  SERVICE_FEE: 'Cargo por servicio',
  ORDER_FEE: 'Cargo por orden',
  PAYMENT_METHOD_FEE: 'Cargo por forma de pago',
  FACILITY_FEE: 'Cargo del recinto',
  DELIVERY_FEE: 'Entrega',
  ADDON_FEE: 'Cargo de extras',
  RESALE_SELLER_FEE: 'Comisión de reventa (vendedor)',
  RESALE_BUYER_FEE: 'Cargo por servicio (reventa)',
  PROMOTER_COMMISSION: 'Comisión al promotor',
  COURTESY_FEE: 'Cortesía extra',
  CHARGEBACK_FEE: 'Contracargo',
  MUNICIPAL_TAX_INFO: 'Impuesto municipal de espectáculos',
};
