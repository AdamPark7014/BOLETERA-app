/**
 * Conceptos de cobro de Black Ticket.
 *
 * Catálogo sacado de la comparativa con Ticketmaster, Superboletos, eticket, Boletia, Eventbrite, DICE, AXS,
 * Universe y Shotgun (`docs/CONCEPTOS-DE-COBRO.md`). Estos tipos son el espejo, sin Prisma, de los enums de la
 * base: la calculadora es pura y se prueba sin base de datos.
 */

export const CHARGE_CONCEPTS = [
  'SERVICE_FEE',
  'ORDER_FEE',
  'PAYMENT_METHOD_FEE',
  'FACILITY_FEE',
  'DELIVERY_FEE',
  'ADDON_FEE',
  'RESALE_SELLER_FEE',
  'RESALE_BUYER_FEE',
  'PROMOTER_COMMISSION',
  'COURTESY_FEE',
  'CHARGEBACK_FEE',
  'MUNICIPAL_TAX_INFO',
] as const;
export type ChargeConcept = (typeof CHARGE_CONCEPTS)[number];

export const CHARGE_SCOPES = ['PLATFORM', 'ORGANIZATION', 'EVENT', 'OFFER'] as const;
export type ChargeScope = (typeof CHARGE_SCOPES)[number];

export type ChargeUnit = 'TICKET' | 'ORDER';
export type ChargePayer = 'BUYER' | 'PROMOTER' | 'VENUE';
export type ChargeBeneficiary = 'PLATFORM' | 'VENUE' | 'PROMOTER';
export type TicketVatTreatment = 'EXEMPT' | 'TAXED';

/** Escalón por rango de precio del boleto: el primero cuyo `upTo` alcanza al precio gana. */
export interface ChargeTier {
  /** Precio máximo del boleto (incluido) para este escalón; null = sin tope. */
  upTo: number | null;
  percent: number;
  fixedAmount?: number;
  minAmount?: number | null;
  maxAmount?: number | null;
}

/** Una regla de cobro tal como la guarda la base, en números simples. */
export interface ChargeRuleLike {
  id?: string;
  concept: ChargeConcept;
  scope: ChargeScope;
  organizationId?: string | null;
  eventId?: string | null;
  offerId?: string | null;
  /** Canal (WEB, MOBILE, TAQUILLA…). null = todos. */
  channel?: string | null;
  /** Método de pago (CARD, OXXO…). null = todos. */
  paymentMethod?: string | null;
  /** Mínimo de meses sin intereses para que aplique (solo PAYMENT_METHOD_FEE). */
  minInstallments?: number | null;
  percent: number;
  fixedAmount: number;
  minAmount?: number | null;
  maxAmount?: number | null;
  tiers?: ChargeTier[] | null;
  perUnit: ChargeUnit;
  payer: ChargePayer;
  absorbedByPromoter: boolean;
  beneficiary: ChargeBeneficiary;
  rebatePercent?: number | null;
  vatRate: number;
  refundable: boolean;
  optional: boolean;
  enabled?: boolean;
  activeFrom?: Date | string | null;
  activeTo?: Date | string | null;
  version?: number;
  /** Texto corto que ve el comprador. */
  label?: string | null;
}

/** Dónde se está vendiendo: decide qué reglas aplican. */
export interface ChargeScopeContext {
  organizationId?: string | null;
  eventId?: string | null;
  offerId?: string | null;
  channel?: string | null;
  paymentMethod?: string | null;
  installments?: number | null;
  at?: Date;
}

/** Una línea del desglose. El total es la suma de `amount + vat` de las líneas que paga el comprador. */
export interface ChargeLine {
  concept: 'TICKET' | ChargeConcept;
  label: string;
  /** Monto por unidad (boleto) antes de IVA; en conceptos por orden, igual a `amount`. */
  unitAmount: number;
  quantity: number;
  /** Monto de la línea antes de IVA. */
  amount: number;
  vatRate: number;
  vat: number;
  payer: ChargePayer;
  beneficiary: ChargeBeneficiary;
  refundable: boolean;
  /** El promotor lo paga en lugar del comprador: no entra al total del comprador. */
  absorbed: boolean;
  /** Parte del cargo que regresa al promotor o recinto (rebate), antes de IVA. */
  rebate: number;
  /** Regla de la que salió (para auditoría y liquidación). */
  ruleId?: string;
  ruleScope?: ChargeScope | 'DEFAULT';
}

export interface ChargeResult {
  lines: ChargeLine[];
  /** Boletos (después de descuento), lo que es del promotor. */
  subtotal: number;
  /** Cargos que paga el comprador, sin IVA. */
  fees: number;
  /** Todo el IVA que paga el comprador (cargos y, si el evento es gravado, boleto). */
  taxes: number;
  /** Lo que paga el comprador. Es la suma exacta de las líneas redondeadas. */
  total: number;
  /** Cargos que absorbió el promotor (no los ve el comprador), con su IVA. */
  absorbedByPromoter: number;
}
