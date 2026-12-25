import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../modules/prisma/prisma.service';
import type { ChargeEnv, OrgPricingRates } from '../pricing-rates';
import type { ChargeRuleLike, ChargeTier, TicketVatTreatment } from './charge-types';

type RuleRow = {
  id: string;
  concept: string;
  scope: string;
  organizationId: string | null;
  eventId: string | null;
  offerId: string | null;
  channel: string | null;
  paymentMethod: string | null;
  minInstallments: number | null;
  label: string | null;
  percent: unknown;
  fixedAmount: unknown;
  minAmount: unknown;
  maxAmount: unknown;
  tiers: unknown;
  perUnit: string;
  payer: string;
  absorbedByPromoter: boolean;
  beneficiary: string;
  rebatePercent: unknown;
  vatRate: unknown;
  refundable: boolean;
  optional: boolean;
  enabled: boolean;
  activeFrom: Date | null;
  activeTo: Date | null;
  version: number;
};

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const optNum = (v: unknown): number | null => (v == null ? null : Number(v));

/** Fila de la base → regla en números simples para la calculadora pura. */
export function ruleFromRow(row: RuleRow): ChargeRuleLike {
  return {
    id: row.id,
    concept: row.concept as ChargeRuleLike['concept'],
    scope: row.scope as ChargeRuleLike['scope'],
    organizationId: row.organizationId,
    eventId: row.eventId,
    offerId: row.offerId,
    channel: row.channel,
    paymentMethod: row.paymentMethod,
    minInstallments: row.minInstallments,
    label: row.label,
    percent: num(row.percent),
    fixedAmount: num(row.fixedAmount),
    minAmount: optNum(row.minAmount),
    maxAmount: optNum(row.maxAmount),
    tiers: Array.isArray(row.tiers) ? (row.tiers as ChargeTier[]) : null,
    perUnit: row.perUnit as ChargeRuleLike['perUnit'],
    payer: row.payer as ChargeRuleLike['payer'],
    absorbedByPromoter: row.absorbedByPromoter,
    beneficiary: row.beneficiary as ChargeRuleLike['beneficiary'],
    rebatePercent: optNum(row.rebatePercent),
    vatRate: num(row.vatRate),
    refundable: row.refundable,
    optional: row.optional,
    enabled: row.enabled,
    activeFrom: row.activeFrom,
    activeTo: row.activeTo,
    version: row.version,
  };
}

const TTL_MS = 30_000;

/**
 * Lee las reglas guardadas que pueden aplicar a un evento (plataforma, su promotor, el evento y sus zonas) con una
 * caché corta. La calculadora no toca la base; este servicio le pasa las reglas.
 */
@Injectable()
export class ChargeRulesService {
  private cache = new Map<string, { at: number; rules: ChargeRuleLike[] }>();

  constructor(private readonly prisma: PrismaService) {}

  invalidate(): void {
    this.cache.clear();
  }

  async rulesFor(organizationId: string | null | undefined, eventId?: string | null) {
    const key = `${organizationId ?? '-'}|${eventId ?? '-'}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.rules;
    const or: Record<string, unknown>[] = [{ scope: 'PLATFORM' }];
    if (organizationId) or.push({ scope: 'ORGANIZATION', organizationId });
    if (eventId) or.push({ eventId });
    let rows: RuleRow[] = [];
    try {
      rows = (await this.prisma.chargeRule.findMany({
        where: { enabled: true, OR: or },
      })) as unknown as RuleRow[];
    } catch {
      // Sin la tabla (migración pendiente) se cobra con los defaults: mejor que tumbar la venta.
      rows = [];
    }
    const rules = rows.map(ruleFromRow);
    this.cache.set(key, { at: Date.now(), rules });
    return rules;
  }

  /**
   * Deja en caché, con una sola consulta, las reglas de muchos eventos (la cartelera completa); sin esto era
   * una consulta por evento. Mismo criterio y misma llave que `rulesFor`.
   */
  async prime(events: { id: string; organizationId: string }[]): Promise<void> {
    const now = Date.now();
    const keyOf = (e: { id: string; organizationId: string }) =>
      `${e.organizationId ?? '-'}|${e.id}`;
    const pending = events.filter((e) => {
      const hit = this.cache.get(keyOf(e));
      return !hit || now - hit.at >= TTL_MS;
    });
    if (pending.length < 2) return;
    let rows: RuleRow[];
    try {
      rows = (await this.prisma.chargeRule.findMany({
        where: {
          enabled: true,
          OR: [
            { scope: 'PLATFORM' },
            {
              scope: 'ORGANIZATION',
              organizationId: { in: [...new Set(pending.map((e) => e.organizationId))] },
            },
            { eventId: { in: pending.map((e) => e.id) } },
          ],
        },
      })) as unknown as RuleRow[];
    } catch {
      return; // `rulesFor` lo resuelve evento por evento, como siempre.
    }
    for (const event of pending) {
      const rules = rows.filter(
        (r) =>
          r.scope === 'PLATFORM' ||
          (r.scope === 'ORGANIZATION' && r.organizationId === event.organizationId) ||
          r.eventId === event.id
      );
      this.cache.set(keyOf(event), { at: now, rules: rules.map(ruleFromRow) });
    }
  }

  async envFor(event: {
    id: string;
    organizationId: string;
    ticketVatTreatment?: TicketVatTreatment | string | null;
  }): Promise<ChargeEnv> {
    return {
      organizationId: event.organizationId,
      eventId: event.id,
      rules: await this.rulesFor(event.organizationId, event.id),
      ticketVat: event.ticketVatTreatment === 'TAXED' ? 'TAXED' : 'EXEMPT',
    };
  }

  /** Agrega a las tasas del promotor las reglas y el trato fiscal del evento. */
  async enrich(
    rates: OrgPricingRates,
    event: {
      id: string;
      organizationId: string;
      ticketVatTreatment?: TicketVatTreatment | string | null;
    }
  ): Promise<OrgPricingRates> {
    return { ...rates, env: await this.envFor(event) };
  }
}
