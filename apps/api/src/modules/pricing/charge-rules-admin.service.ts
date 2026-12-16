import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { CONCEPT_LABELS, PLATFORM_DEFAULT_RULES } from '../../common/charges/charge-defaults';
import { ChargeRulesService, ruleFromRow } from '../../common/charges/charge-rules.service';
import {
  CHARGE_CONCEPTS,
  CHARGE_SCOPES,
  type ChargeConcept,
  type ChargeRuleLike,
  type ChargeScope,
  type ChargeTier,
} from '../../common/charges/charge-types';
import {
  buyerLines,
  computeCharges,
  resolveChargeRules,
} from '../../common/charges/compute-charges';
import { legacyChargeRules, ratesFromSettings } from '../../common/pricing-rates';
import { PrismaService } from '../prisma/prisma.service';

export interface ChargeRuleInput {
  concept?: string;
  scope?: string;
  eventId?: string | null;
  offerId?: string | null;
  channel?: string | null;
  paymentMethod?: string | null;
  minInstallments?: number | null;
  label?: string | null;
  percent?: number;
  fixedAmount?: number;
  minAmount?: number | null;
  maxAmount?: number | null;
  tiers?: ChargeTier[] | null;
  perUnit?: string;
  payer?: string;
  absorbedByPromoter?: boolean;
  beneficiary?: string;
  rebatePercent?: number | null;
  vatRate?: number;
  refundable?: boolean;
  optional?: boolean;
  enabled?: boolean;
  activeFrom?: string | null;
  activeTo?: string | null;
}

export interface PreviewInput {
  price?: number;
  quantity?: number;
  discount?: number;
  channel?: string;
  paymentMethod?: string;
  installments?: number;
  ticketVat?: 'EXEMPT' | 'TAXED';
  eventId?: string | null;
  offerId?: string | null;
  courtesy?: boolean;
  /** Reglas sin guardar del editor: se simulan encima de las guardadas. */
  draft?: ChargeRuleInput | null;
}

type Actor = { userId?: string; role?: string; organizationId: string | null };

const CHANNELS = [
  'WEB',
  'MOBILE',
  'TAQUILLA',
  'API',
  'ADMIN',
  'PROMOTER',
  'COURTESY',
  'CORPORATE',
  'PHONE',
  'INVITATION',
  'AFFILIATE',
  'VIP',
  'RESALE',
];
const METHODS = [
  'CARD',
  'BANK_TRANSFER',
  'PAYPAL',
  'APPLE_PAY',
  'GOOGLE_PAY',
  'CRYPTO',
  'LOCAL_PAYMENT',
  'CASH',
  'OXXO',
  'SPEI',
  'CLIP',
];

function rate(v: unknown, label: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) {
    throw new BadRequestException(`${label}: escribe un porcentaje entre 0 y 100`);
  }
  return n;
}

function money(v: unknown, label: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
    throw new BadRequestException(`${label}: escribe un monto válido`);
  }
  return Math.round(n * 100) / 100;
}

/**
 * Administración de las reglas de cobro: lista con herencia visible, alta, cambio, apagado y simulador.
 * Escriben solo ADMIN y SUPER_ADMIN (el controlador lo revisa); las reglas de plataforma solo SUPER_ADMIN.
 */
@Injectable()
export class ChargeRulesAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: ChargeRulesService,
    private readonly audit: AuditService
  ) {}

  /** Reglas guardadas visibles para la organización (y las de un evento, si se pide). */
  async list(actor: Actor, eventId?: string) {
    if (eventId) await this.assertEvent(eventId, actor);
    const or: Prisma.ChargeRuleWhereInput[] = [{ scope: 'PLATFORM' }];
    if (actor.organizationId) or.push({ organizationId: actor.organizationId });
    if (eventId) or.push({ eventId });
    const rows = await this.prisma.chargeRule.findMany({
      where: { OR: or },
      orderBy: [{ concept: 'asc' }, { scope: 'asc' }, { createdAt: 'asc' }],
    });
    const saved = rows.map(ruleFromRow);

    // Valor efectivo por concepto para la venta web de la organización (o del evento) y de dónde sale.
    const org = actor.organizationId
      ? await this.prisma.organization.findUnique({
          where: { id: actor.organizationId },
          select: { settings: true },
        })
      : null;
    const legacy = legacyChargeRules(
      ratesFromSettings(org?.settings ?? null),
      actor.organizationId
    );
    const ctx = { organizationId: actor.organizationId, eventId: eventId ?? null, channel: 'WEB' };
    const web = resolveChargeRules([...legacy, ...saved.filter((r) => r.enabled !== false)], ctx);
    const taquilla = resolveChargeRules([...legacy, ...saved.filter((r) => r.enabled !== false)], {
      ...ctx,
      channel: 'TAQUILLA',
    });

    const concepts = CHARGE_CONCEPTS.map((concept) => ({
      concept,
      label: CONCEPT_LABELS[concept],
      effective: summary(web[concept]),
      taquilla: summary(taquilla[concept]),
      default: summary(PLATFORM_DEFAULT_RULES.find((r) => r.concept === concept && !r.channel)),
    }));
    return { concepts, rules: saved, channels: CHANNELS, paymentMethods: METHODS };
  }

  async create(input: ChargeRuleInput, actor: Actor) {
    const data = await this.validate(input, actor);
    const row = await this.prisma.chargeRule.create({
      data: { ...data, createdBy: actor.userId ?? null } as Prisma.ChargeRuleUncheckedCreateInput,
    });
    this.rules.invalidate();
    await this.log('CHARGE_RULE_CREATED', row.id, actor, data);
    return ruleFromRow(row as never);
  }

  async update(id: string, input: ChargeRuleInput, actor: Actor) {
    const current = await this.prisma.chargeRule.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Regla no encontrada');
    this.assertCanTouch(ruleFromRow(current as never), actor);
    const merged = { ...ruleFromRow(current as never), ...input } as ChargeRuleInput;
    const data = await this.validate(merged, actor);
    const row = await this.prisma.chargeRule.update({
      where: { id },
      data: { ...data, version: current.version + 1 } as Prisma.ChargeRuleUncheckedUpdateInput,
    });
    this.rules.invalidate();
    await this.log('CHARGE_RULE_UPDATED', id, actor, {
      before: ruleFromRow(current as never),
      after: data,
    });
    return ruleFromRow(row as never);
  }

  /** Apagar no borra: la regla queda en el historial y se puede volver a prender. */
  async disable(id: string, actor: Actor) {
    return this.update(id, { enabled: false }, actor);
  }

  async setEventFiscal(
    eventId: string,
    body: { ticketVatTreatment?: string; municipalTaxRate?: number | null },
    actor: Actor
  ) {
    await this.assertEvent(eventId, actor);
    const data: Prisma.EventUpdateInput = {};
    if (body.ticketVatTreatment !== undefined) {
      if (body.ticketVatTreatment !== 'EXEMPT' && body.ticketVatTreatment !== 'TAXED') {
        throw new BadRequestException('IVA del boleto: EXEMPT o TAXED');
      }
      data.ticketVatTreatment = body.ticketVatTreatment;
    }
    if (body.municipalTaxRate !== undefined) {
      data.municipalTaxRate =
        body.municipalTaxRate == null ? null : rate(body.municipalTaxRate, 'Impuesto municipal');
    }
    const ev = await this.prisma.event.update({
      where: { id: eventId },
      data,
      select: { id: true, ticketVatTreatment: true, municipalTaxRate: true },
    });
    this.rules.invalidate();
    await this.log('EVENT_FISCAL_UPDATED', eventId, actor, body as Record<string, unknown>);
    return {
      id: ev.id,
      ticketVatTreatment: ev.ticketVatTreatment,
      municipalTaxRate: ev.municipalTaxRate != null ? Number(ev.municipalTaxRate) : null,
    };
  }

  async eventFiscal(eventId: string, actor: Actor) {
    const ev = await this.assertEvent(eventId, actor);
    return {
      id: ev.id,
      ticketVatTreatment: ev.ticketVatTreatment,
      municipalTaxRate: ev.municipalTaxRate != null ? Number(ev.municipalTaxRate) : null,
    };
  }

  /** Simulador: el mismo cálculo que el checkout, con un borrador opcional encima. */
  async preview(input: PreviewInput, actor: Actor) {
    const price = money(input.price ?? 0, 'Precio');
    const quantity = Math.max(1, Math.min(50, Math.floor(Number(input.quantity) || 1)));
    let ticketVat = input.ticketVat;
    if (input.eventId) {
      const ev = await this.assertEvent(input.eventId, actor);
      ticketVat = ticketVat ?? (ev.ticketVatTreatment as 'EXEMPT' | 'TAXED');
    }
    const org = actor.organizationId
      ? await this.prisma.organization.findUnique({
          where: { id: actor.organizationId },
          select: { settings: true },
        })
      : null;
    const saved = await this.rules.rulesFor(actor.organizationId, input.eventId ?? null);
    const pool: ChargeRuleLike[] = [
      ...legacyChargeRules(ratesFromSettings(org?.settings ?? null), actor.organizationId),
      ...saved,
    ];
    if (input.draft) {
      const d = await this.validate(input.draft, actor, true);
      pool.push({
        ...(d as unknown as ChargeRuleLike),
        id: 'draft',
        percent: Number(d.percent),
        fixedAmount: Number(d.fixedAmount),
        minAmount: d.minAmount == null ? null : Number(d.minAmount),
        maxAmount: d.maxAmount == null ? null : Number(d.maxAmount),
        vatRate: Number(d.vatRate),
        rebatePercent: d.rebatePercent == null ? null : Number(d.rebatePercent),
        tiers: (d.tiers as ChargeTier[] | null) ?? null,
        version: 1_000_000,
      });
    }
    const resolved = resolveChargeRules(pool, {
      organizationId: actor.organizationId,
      eventId: input.eventId ?? null,
      offerId: input.offerId ?? null,
      channel: input.channel || 'WEB',
      paymentMethod: input.paymentMethod || 'CARD',
      installments: input.installments ?? null,
    });
    const result = computeCharges({
      unitPrice: price,
      quantity,
      discount: input.discount ? money(input.discount, 'Descuento') : 0,
      courtesy: !!input.courtesy,
      ticketVat: ticketVat ?? 'EXEMPT',
      rules: resolved,
      includeOrderLevel: true,
    });
    return {
      ...result,
      buyerLines: buyerLines(result),
      promoterLines: result.lines.filter((l) => l.payer !== 'BUYER' || l.absorbed),
      sources: Object.fromEntries(Object.entries(resolved).map(([k, r]) => [k, sourceOf(r)])),
    };
  }

  // ---------- internos ----------

  private async assertEvent(eventId: string, actor: Actor) {
    const ev = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizationId: true, ticketVatTreatment: true, municipalTaxRate: true },
    });
    if (!ev) throw new NotFoundException('Evento no encontrado');
    if (actor.organizationId && ev.organizationId !== actor.organizationId) {
      throw new NotFoundException('Evento no encontrado');
    }
    return ev;
  }

  private assertCanTouch(rule: ChargeRuleLike, actor: Actor) {
    if (rule.scope === 'PLATFORM' && actor.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Las reglas de plataforma solo las cambia la administración de Black Ticket'
      );
    }
    if (
      rule.scope !== 'PLATFORM' &&
      actor.organizationId &&
      rule.organizationId !== actor.organizationId
    ) {
      throw new NotFoundException('Regla no encontrada');
    }
  }

  private async validate(input: ChargeRuleInput, actor: Actor, draft = false) {
    const concept = String(input.concept ?? '') as ChargeConcept;
    if (!CHARGE_CONCEPTS.includes(concept)) throw new BadRequestException('Concepto desconocido');
    const scope = String(input.scope ?? 'ORGANIZATION') as ChargeScope;
    if (!CHARGE_SCOPES.includes(scope)) throw new BadRequestException('Nivel desconocido');
    if (scope === 'PLATFORM' && actor.role !== 'SUPER_ADMIN' && !draft) {
      throw new ForbiddenException(
        'Las reglas de plataforma solo las cambia la administración de Black Ticket'
      );
    }
    let organizationId: string | null = null;
    let eventId: string | null = null;
    let offerId: string | null = null;
    if (scope !== 'PLATFORM') {
      organizationId = actor.organizationId;
      if (!organizationId && !draft) throw new BadRequestException('organizationId requerido');
    }
    if (scope === 'EVENT' || scope === 'OFFER') {
      if (!input.eventId) throw new BadRequestException('Falta el evento');
      const ev = await this.assertEvent(input.eventId, actor);
      eventId = ev.id;
      organizationId = ev.organizationId;
    }
    if (scope === 'OFFER') {
      if (!input.offerId) throw new BadRequestException('Falta la zona');
      const offer = await this.prisma.offer.findFirst({
        where: { id: input.offerId, eventId: eventId! },
        select: { id: true },
      });
      if (!offer) throw new BadRequestException('La zona no es de este evento');
      offerId = offer.id;
    }
    const channel = input.channel ? String(input.channel).toUpperCase() : null;
    if (channel && !CHANNELS.includes(channel)) throw new BadRequestException('Canal desconocido');
    const paymentMethod = input.paymentMethod ? String(input.paymentMethod).toUpperCase() : null;
    if (paymentMethod && !METHODS.includes(paymentMethod)) {
      throw new BadRequestException('Forma de pago desconocida');
    }
    const minAmount =
      input.minAmount == null || input.minAmount === ('' as never)
        ? null
        : money(input.minAmount, 'Mínimo');
    const maxAmount =
      input.maxAmount == null || input.maxAmount === ('' as never)
        ? null
        : money(input.maxAmount, 'Máximo');
    if (minAmount != null && maxAmount != null && minAmount > maxAmount) {
      throw new BadRequestException('El mínimo no puede ser mayor que el máximo');
    }
    let tiers: ChargeTier[] | null = null;
    if (Array.isArray(input.tiers) && input.tiers.length) {
      tiers = input.tiers.map((t, i) => ({
        upTo: t.upTo == null ? null : money(t.upTo, `Escalón ${i + 1}`),
        percent: rate(t.percent ?? 0, `Escalón ${i + 1}`),
        fixedAmount: money(t.fixedAmount ?? 0, `Escalón ${i + 1}`),
        minAmount: t.minAmount == null ? null : money(t.minAmount, `Escalón ${i + 1}`),
        maxAmount: t.maxAmount == null ? null : money(t.maxAmount, `Escalón ${i + 1}`),
      }));
    }
    const enumOf = <T extends string>(
      v: unknown,
      list: readonly T[],
      fallback: T,
      label: string
    ) => {
      if (v == null || v === '') return fallback;
      const s = String(v).toUpperCase() as T;
      if (!list.includes(s)) throw new BadRequestException(`${label} desconocido`);
      return s;
    };
    const activeFrom = input.activeFrom ? new Date(input.activeFrom) : null;
    const activeTo = input.activeTo ? new Date(input.activeTo) : null;
    if ((activeFrom && isNaN(activeFrom.getTime())) || (activeTo && isNaN(activeTo.getTime()))) {
      throw new BadRequestException('Fecha de vigencia inválida');
    }
    return {
      concept,
      scope,
      organizationId,
      eventId,
      offerId,
      channel: channel as never,
      paymentMethod: paymentMethod as never,
      minInstallments:
        input.minInstallments == null
          ? null
          : Math.max(0, Math.floor(Number(input.minInstallments))),
      label: input.label?.trim() ? input.label.trim().slice(0, 80) : null,
      percent: rate(input.percent ?? 0, 'Porcentaje'),
      fixedAmount: money(input.fixedAmount ?? 0, 'Monto fijo'),
      minAmount,
      maxAmount,
      tiers: (tiers ?? Prisma.DbNull) as never,
      perUnit: enumOf(input.perUnit, ['TICKET', 'ORDER'] as const, 'TICKET', 'Unidad'),
      payer: enumOf(input.payer, ['BUYER', 'PROMOTER', 'VENUE'] as const, 'BUYER', 'Quién paga'),
      absorbedByPromoter: !!input.absorbedByPromoter,
      beneficiary: enumOf(
        input.beneficiary,
        ['PLATFORM', 'VENUE', 'PROMOTER'] as const,
        'PLATFORM',
        'Beneficiario'
      ),
      rebatePercent: input.rebatePercent == null ? null : rate(input.rebatePercent, 'Rebate'),
      vatRate: rate(input.vatRate ?? 0.16, 'IVA'),
      refundable: input.refundable ?? true,
      // Un opcional nunca va premarcado: solo lo cobra el comprador que lo elige (Profeco, feb-2026).
      optional: !!input.optional,
      enabled: input.enabled ?? true,
      activeFrom,
      activeTo,
    };
  }

  private async log(action: string, id: string, actor: Actor, metadata: unknown) {
    await this.audit.log({
      action,
      entityType: 'ChargeRule',
      entityId: id,
      organizationId: actor.organizationId ?? undefined,
      userId: actor.userId,
      metadata: JSON.parse(JSON.stringify(metadata ?? {})) as Record<string, unknown>,
    });
  }
}

function sourceOf(rule: ChargeRuleLike | undefined) {
  if (!rule) return 'Sin regla';
  if (rule.id?.startsWith('default-'))
    return rule.channel ? `Plataforma · ${rule.channel}` : 'Plataforma';
  if (rule.id?.startsWith('legacy-')) return 'Organización (tasa guardada)';
  const base: Record<ChargeScope, string> = {
    PLATFORM: 'Plataforma',
    ORGANIZATION: 'Organización',
    EVENT: 'Evento',
    OFFER: 'Zona',
  };
  return rule.channel ? `${base[rule.scope]} · ${rule.channel}` : base[rule.scope];
}

function summary(rule: ChargeRuleLike | undefined) {
  if (!rule) return null;
  return {
    id: rule.id,
    source: sourceOf(rule),
    percent: rule.percent,
    fixedAmount: rule.fixedAmount,
    minAmount: rule.minAmount ?? null,
    maxAmount: rule.maxAmount ?? null,
    tiers: rule.tiers ?? null,
    perUnit: rule.perUnit,
    payer: rule.absorbedByPromoter ? 'PROMOTER' : rule.payer,
    absorbedByPromoter: rule.absorbedByPromoter,
    beneficiary: rule.beneficiary,
    vatRate: rule.vatRate,
    refundable: rule.refundable,
    optional: rule.optional,
  };
}
