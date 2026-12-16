/**
 * Cargos e impuestos — fuente única de verdad.
 *
 * Estaban escritos a mano dentro de `pricing.service` (`subtotal.mul(0.1)` y
 * `subtotal.mul(0.16)`) y en ningún otro sitio, con dos consecuencias:
 *
 * 1. El precio «desde» que ve el comprador en el catálogo y en la ficha del
 *    evento salía de `Offer.basePrice`, SIN cargos ni IVA. Con las tarifas
 *    actuales eso es un 26% por debajo de lo que realmente se cobra: se anuncia
 *    «Desde $1,000» y en el checkout aparecen $1,260.
 *
 *    Eso es exactamente el *drip pricing* que la FTC prohibió en mayo de 2025 y
 *    por el que demandó a Ticketmaster en septiembre de ese año, y lo que la
 *    LFPC exige mostrar como precio total en México. Es también la queja de
 *    consumidor más repetida del sector.
 *
 * 2. Cambiar una tarifa obligaba a tocar código.
 *
 * El precio que se anuncia y el que se cobra salen ahora del mismo sitio.
 */

import { PLATFORM_DEFAULT_RULES } from './charges/charge-defaults';
import type {
  ChargeLine,
  ChargeResult,
  ChargeRuleLike,
  TicketVatTreatment,
} from './charges/charge-types';
import { buyerLines, computeCharges, resolveChargeRules } from './charges/compute-charges';

function envRate(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  // Una tarifa negativa o mayor que 1 casi siempre es un dedazo (16 en vez de
  // 0.16): mejor ignorarla que multiplicar por 16 el precio de un boleto.
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : fallback;
}

/** Cargo por servicio de la plataforma. Vacío en la organización = este número. */
export const SERVICE_FEE_RATE = envRate('PRICING_SERVICE_FEE_RATE', 0.1);

/** IVA. 16% general en México. Vacío en la organización = este número. */
export const TAX_RATE = envRate('PRICING_TAX_RATE', 0.16);

/** Llaves dentro de `Organization.settings`. Vacío = la tasa de entorno. */
export const RATE_SETTING_KEYS = {
  serviceFee: 'serviceFeeRate',
  tax: 'taxRate',
} as const;

export type OrgPricingRates = {
  serviceFeeRate: number;
  taxRate: number;
  serviceFeeSaved: boolean;
  taxSaved: boolean;
  /**
   * `Organization.commissionRate`: comisión sobre el boleto que se descuenta al promotor. 0 por omisión desde el
   * 16-12-2026 (decisión de Adam: el ingreso sale del cargo al comprador). Si una organización la tiene, entra como
   * regla PROMOTER_COMMISSION de versión 0.
   */
  promoterCommissionRate?: number;
  /** Reglas de cobro y datos del evento para la calculadora única. Sin esto se usan los defaults de plataforma. */
  env?: ChargeEnv;
};

/** Lo que la calculadora necesita además de las tasas: reglas guardadas, nivel y trato fiscal del boleto. */
export interface ChargeEnv {
  organizationId?: string | null;
  eventId?: string | null;
  rules?: ChargeRuleLike[];
  ticketVat?: TicketVatTreatment;
}

/** Dónde se cotiza: zona y canal. */
export interface ChargeQuoteScope {
  offerId?: string | null;
  channel?: string | null;
  paymentMethod?: string | null;
  installments?: number | null;
  at?: Date;
}

export type RatePatch = {
  serviceFeeRate?: number;
  taxRate?: number;
};

export interface PriceBreakdown {
  /** Lo que recibe el promotor por el boleto. */
  base: number;
  /** Cargos que paga el comprador, sin IVA. */
  fees: number;
  /** IVA que paga el comprador (de los cargos y, si el evento es gravado, del boleto). */
  taxes: number;
  /** Lo que el comprador paga de verdad. Es el número que debe anunciarse. */
  total: number;
  /** Desglose por concepto que paga el comprador (boleto, cargo por servicio…). */
  lines?: Pick<
    ChargeLine,
    'concept' | 'label' | 'unitAmount' | 'quantity' | 'amount' | 'vatRate' | 'vat'
  >[];
}

function settingsRecord(settings: unknown): Record<string, unknown> {
  if (typeof settings === 'object' && settings !== null && !Array.isArray(settings)) {
    return settings as Record<string, unknown>;
  }
  return {};
}

/** Tasa guardada. Ausente o fuera de 0–1 no cuenta: sigue el entorno. */
function storedRate(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return null;
  return value;
}

/**
 * Tasas que leen el cálculo, el checkout y el precio anunciado.
 * Si la llave no está en `Organization.settings`, queda la del entorno.
 */
export function ratesFromSettings(settings: unknown): OrgPricingRates {
  const record = settingsRecord(settings);
  const serviceFee = storedRate(record[RATE_SETTING_KEYS.serviceFee]);
  const tax = storedRate(record[RATE_SETTING_KEYS.tax]);
  return {
    serviceFeeRate: serviceFee ?? SERVICE_FEE_RATE,
    taxRate: tax ?? TAX_RATE,
    serviceFeeSaved: serviceFee != null,
    taxSaved: tax != null,
  };
}

/** Conserva el resto del JSON (PIN, plazos, umbral) y escribe solo lo que llega. */
export function mergeRateSettings(settings: unknown, patch: RatePatch): Record<string, unknown> {
  const next = { ...settingsRecord(settings) };
  if (patch.serviceFeeRate != null) {
    next[RATE_SETTING_KEYS.serviceFee] = patch.serviceFeeRate;
  }
  if (patch.taxRate != null) {
    next[RATE_SETTING_KEYS.tax] = patch.taxRate;
  }
  return next;
}

type RatesInput = Pick<OrgPricingRates, 'serviceFeeRate' | 'taxRate'> & {
  serviceFeeSaved?: boolean;
  taxSaved?: boolean;
  promoterCommissionRate?: number;
  env?: ChargeEnv;
};

/**
 * Las dos tasas viejas de `Organization.settings` como reglas: el cargo guardado es una regla SERVICE_FEE del
 * promotor (con el mínimo y máximo de plataforma) y `taxRate` es el IVA de ese cargo. Versión 0: cualquier regla
 * guardada en la tabla del mismo nivel le gana.
 */
export function legacyChargeRules(
  rates: RatesInput | undefined,
  organizationId?: string | null
): ChargeRuleLike[] {
  if (!rates) return [];
  const commission = legacyCommissionRule(rates.promoterCommissionRate, organizationId);
  const platformFee = PLATFORM_DEFAULT_RULES.find((r) => r.id === 'default-service-fee')!;
  const saved = rates.serviceFeeSaved ?? true;
  const taxSaved = rates.taxSaved ?? true;
  const sameAsDefault =
    !saved &&
    !taxSaved &&
    rates.serviceFeeRate === platformFee.percent &&
    rates.taxRate === platformFee.vatRate;
  if (sameAsDefault) return commission;
  return [
    ...commission,
    {
      ...platformFee,
      id: 'legacy-service-fee',
      scope: organizationId ? 'ORGANIZATION' : 'PLATFORM',
      organizationId: organizationId ?? null,
      percent: rates.serviceFeeRate,
      vatRate: rates.taxRate,
      version: 0,
    },
  ];
}

function legacyCommissionRule(
  rate: number | undefined,
  organizationId?: string | null
): ChargeRuleLike[] {
  if (!rate || !Number.isFinite(rate) || rate <= 0) return [];
  const platform = PLATFORM_DEFAULT_RULES.find((r) => r.concept === 'PROMOTER_COMMISSION')!;
  return [
    {
      ...platform,
      id: 'legacy-promoter-commission',
      scope: organizationId ? 'ORGANIZATION' : 'PLATFORM',
      organizationId: organizationId ?? null,
      percent: rate,
      version: 0,
    },
  ];
}

/** Calculadora única para un precio de boleto: la usan catálogo, ficha, apartado y checkout. */
export function chargesFor(
  base: number,
  rates?: RatesInput,
  scope: ChargeQuoteScope & {
    quantity?: number;
    discount?: number;
    includeOrderLevel?: boolean;
  } = {}
): ChargeResult {
  const effective = rates ?? ratesFromSettings(null);
  const env = effective.env ?? {};
  const rules = resolveChargeRules(
    [...legacyChargeRules(effective, env.organizationId), ...(env.rules ?? [])],
    {
      organizationId: env.organizationId,
      eventId: env.eventId,
      offerId: scope.offerId,
      channel: scope.channel ?? 'WEB',
      paymentMethod: scope.paymentMethod,
      installments: scope.installments,
      at: scope.at,
    }
  );
  return computeCharges({
    unitPrice: Number.isFinite(base) && base > 0 ? base : 0,
    quantity: scope.quantity ?? 1,
    discount: scope.discount,
    ticketVat: env.ticketVat ?? 'EXEMPT',
    rules,
    includeOrderLevel: scope.includeOrderLevel ?? false,
  });
}

/**
 * Desglose de un boleto: base + cargos + IVA de los cargos (+ IVA del boleto solo si el evento es gravado).
 * Antes era base + 10 % + 16 % de la base: cobraba IVA sobre un boleto exento (LIVA art. 15-XIII) y no sobre el
 * cargo, que sí lo causa. Con $500: antes $630, ahora $558.
 */
export function priceBreakdown(
  base: number,
  rates?: RatesInput,
  scope: ChargeQuoteScope = {}
): PriceBreakdown {
  const r = chargesFor(base, rates, scope);
  return {
    base: r.subtotal,
    fees: r.fees,
    taxes: r.taxes,
    total: r.total,
    // Solo lo que el comprador necesita ver: nada de reglas, rebates ni beneficiarios internos.
    lines: buyerLines(r).map((l) => ({
      concept: l.concept,
      label: l.label,
      unitAmount: l.unitAmount,
      quantity: l.quantity,
      amount: l.amount,
      vatRate: l.vatRate,
      vat: l.vat,
    })),
  };
}

/** Precio final al comprador. Es el que va en «desde $X». */
export function allInPrice(base: number, rates?: RatesInput, scope: ChargeQuoteScope = {}): number {
  return chargesFor(base, rates, scope).total;
}
