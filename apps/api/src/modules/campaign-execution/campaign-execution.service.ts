import { randomBytes } from 'node:crypto';
import { Injectable, Logger, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Decimal } from '@prisma/client/runtime/library';
import { PromotionType } from '@prisma/client';
import {
  loyaltyCharges,
  loyaltyPromotionCode,
  loyaltyRuleFromCampaign,
  persistedLoyaltyPoints,
  type LoyaltyRule,
} from './loyalty';

type EventCampaign = {
  id: string;
  eventId: string;
  name: string;
  type: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  startsAt: string;
  endsAt: string;
  allocation: number;
  quantityPerUser: number;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  codes?: string[];
  /** Códigos de preventa ya cobrados: cada PS… vale una vez (20-12-2026). */
  usedCodes?: string[];
  redeemed?: number;
  /** Número alterno al descuento. Si no hay descuento, este es el valor. */
  points?: number;
};

/** Código de la fila Promotion de una campaña (CAMP-… o LOY-…), o null si no lleva. */
export function campaignPromotionCode(c: Pick<EventCampaign, 'id' | 'type'>): string | null {
  if (c.type === 'early_bird' || c.type === 'presale')
    return `CAMP-${c.id.slice(-10).toUpperCase()}`;
  if (c.type === 'loyalty') return loyaltyPromotionCode(c.id);
  return null;
}

/** Resultado de revisar un código contra las campañas del evento. */
export type CodeGate = {
  blocked: boolean;
  reason?: string;
  campaign?: EventCampaign;
  /** Solo códigos PS… de preventa: el descuento sale de la campaña, no de Promotion. */
  presale?: { campaignId: string; discountType: 'percentage' | 'fixed'; discountValue: number };
};

function campaignLive(c: EventCampaign, now: Date): string | null {
  if (c.status === 'PAUSED') return 'La campaña está en pausa';
  if (c.status === 'ENDED') return 'La campaña terminó';
  if (c.status !== 'ACTIVE') return 'La campaña aún no se publica';
  if (new Date(c.startsAt) > now) return 'La campaña aún no empieza';
  if (new Date(c.endsAt) < now) return 'La campaña terminó';
  return null;
}

/**
 * Un código de campaña solo vale si su campaña está ACTIVA, en fechas y en ESTE evento
 * (20-12-2026: pausar o terminar no apagaba el CAMP-… y los PS… no descontaban).
 * Códigos que no son de campaña (promociones sueltas) pasan sin bloquear.
 */
export function gateCode(campaigns: EventCampaign[], code: string, now = new Date()): CodeGate {
  const upper = code.trim().toUpperCase();
  for (const c of campaigns) {
    const own = campaignPromotionCode(c);
    if (own && own.toUpperCase() === upper) {
      const why = campaignLive(c, now);
      return why ? { blocked: true, reason: why } : { blocked: false, campaign: c };
    }
    if (c.codes?.some((k) => k.toUpperCase() === upper)) {
      const why = campaignLive(c, now);
      if (why) return { blocked: true, reason: why };
      if (c.usedCodes?.some((k) => k.toUpperCase() === upper)) {
        return { blocked: true, reason: 'Este código ya se usó' };
      }
      if ((c.redeemed ?? 0) >= c.allocation) return { blocked: true, reason: 'Código agotado' };
      return {
        blocked: false,
        campaign: c,
        presale: { campaignId: c.id, discountType: c.discountType, discountValue: c.discountValue },
      };
    }
  }
  // Un CAMP-/LOY- de otra campaña u otro evento no vale aquí.
  if (upper.startsWith('CAMP-') || upper.startsWith('LOY-')) {
    return { blocked: true, reason: 'El código no es de este evento' };
  }
  return { blocked: false };
}

@Injectable()
export class CampaignExecutionService {
  private logger = new Logger(CampaignExecutionService.name);

  constructor(private prisma: PrismaService) {}

  private async getEventCampaigns(eventId: string): Promise<EventCampaign[]> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new BadRequestException('Event not found');
    return (event.metadata as { campaigns?: EventCampaign[] })?.campaigns ?? [];
  }

  private async saveCampaigns(eventId: string, campaigns: EventCampaign[]) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new BadRequestException('Event not found');
    const meta = (event.metadata as Record<string, unknown>) ?? {};
    await this.prisma.event.update({
      where: { id: eventId },
      data: { metadata: { ...meta, campaigns } },
    });
  }

  async createCampaign(
    organizationId: string,
    eventId: string,
    data: {
      name: string;
      type: string;
      startsAt: Date;
      endsAt: Date;
      allocation: number;
      quantityPerUser: number;
      discountType: 'percentage' | 'fixed';
      discountValue: number;
    }
  ) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId },
    });
    if (!event) throw new BadRequestException('Event not found');

    const campaigns = await this.getEventCampaigns(eventId);
    const campaign: EventCampaign = {
      id: `camp_${Date.now()}${randomBytes(3).toString('hex')}`,
      eventId,
      name: data.name,
      type: data.type,
      status: 'DRAFT',
      startsAt: data.startsAt.toISOString(),
      endsAt: data.endsAt.toISOString(),
      allocation: data.allocation,
      quantityPerUser: data.quantityPerUser,
      discountType: data.discountType,
      discountValue: data.discountValue,
      redeemed: 0,
      codes:
        data.type === 'presale'
          ? Array.from(
              { length: Math.min(data.allocation, 500) },
              () => `PS${randomBytes(5).toString('hex').toUpperCase()}`
            )
          : undefined,
    };

    if (data.type === 'early_bird' || data.type === 'presale') {
      const code = campaignPromotionCode(campaign);
      await this.prisma.promotion.upsert({
        where: { code },
        create: {
          code,
          organizationId,
          name: data.name,
          type:
            data.discountType === 'percentage'
              ? PromotionType.PERCENTAGE
              : PromotionType.FIXED_AMOUNT,
          value: new Decimal(data.discountValue),
          startDate: data.startsAt,
          endDate: data.endsAt,
          // 0 es 0 usos, no «ilimitado» (20-12-2026).
          usageLimit: data.allocation,
          usagePerCustomer: data.quantityPerUser,
        },
        update: {
          startDate: data.startsAt,
          endDate: data.endsAt,
          value: new Decimal(data.discountValue),
        },
      });
    }

    const loyaltyRule =
      data.type === 'loyalty'
        ? loyaltyRuleFromCampaign({
            type: 'loyalty',
            discountType: data.discountType,
            discountValue: data.discountValue,
          })
        : null;
    if (loyaltyRule) {
      await this.upsertLoyaltyPromotion(
        organizationId,
        {
          id: campaign.id,
          name: data.name,
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          allocation: data.allocation,
          quantityPerUser: data.quantityPerUser,
        },
        loyaltyRule
      );
    }

    campaigns.push(campaign);
    await this.saveCampaigns(eventId, campaigns);
    this.logger.log(`Campaign created: ${campaign.id}`);
    return campaign;
  }

  /**
   * Busca la campaña dentro de los eventos de `orgId` (null = SUPER_ADMIN, todos).
   * Auditoría 19-12-2026: antes se buscaba en todos los eventos y cualquier staff
   * publicaba, pausaba o exportaba los códigos de preventa de otra organización.
   */
  private async findCampaign(campaignId: string, orgId: string | null | undefined) {
    if (orgId === undefined) throw new BadRequestException('Campaign not found');
    const events = await this.prisma.event.findMany({
      where: orgId === null ? {} : { organizationId: orgId },
      select: { id: true, metadata: true },
    });
    for (const event of events) {
      const campaigns = (event.metadata as { campaigns?: EventCampaign[] })?.campaigns ?? [];
      const idx = campaigns.findIndex((c) => c.id === campaignId);
      if (idx >= 0) return { event, campaigns, idx };
    }
    return null;
  }

  async listCampaigns(eventId: string) {
    return this.getEventCampaigns(eventId);
  }

  async publishCampaign(campaignId: string, orgId?: string | null) {
    return this.setStatus(campaignId, 'ACTIVE', orgId);
  }

  async pauseCampaign(campaignId: string, orgId?: string | null) {
    return this.setStatus(campaignId, 'PAUSED', orgId);
  }

  async resumeCampaign(campaignId: string, orgId?: string | null) {
    return this.setStatus(campaignId, 'ACTIVE', orgId);
  }

  async endCampaign(campaignId: string, orgId?: string | null) {
    return this.setStatus(campaignId, 'ENDED', orgId);
  }

  private async setStatus(
    campaignId: string,
    status: EventCampaign['status'],
    orgId: string | null | undefined
  ) {
    const hit = await this.findCampaign(campaignId, orgId);
    if (!hit) throw new BadRequestException('Campaign not found');
    hit.campaigns[hit.idx].status = status;
    await this.saveCampaigns(hit.event.id, hit.campaigns);
    return hit.campaigns[hit.idx];
  }

  async getActiveCampaigns(eventId: string) {
    const now = new Date();
    // Ruta pública: nunca devuelve los códigos de preventa (se filtraban enteros).
    return (await this.getEventCampaigns(eventId))
      .filter(
        (c) => c.status === 'ACTIVE' && new Date(c.startsAt) <= now && new Date(c.endsAt) >= now
      )
      .map(({ codes: _codes, ...rest }) => ({ ...rest, hasCodes: Boolean(_codes?.length) }));
  }

  async validatePresaleCode(code: string, eventId: string, _userId: string) {
    const now = new Date();
    const campaigns = await this.getEventCampaigns(eventId);
    const gate = gateCode(campaigns, code, now);
    if (gate.blocked) return { valid: false, reason: gate.reason };
    if (gate.presale) {
      return {
        valid: true,
        discount: gate.presale.discountValue,
        discountType: gate.presale.discountType,
        campaignId: gate.presale.campaignId,
        campaignName: gate.campaign?.name,
      };
    }

    const promo = await this.prisma.promotion.findUnique({ where: { code } });
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { organizationId: true },
    });
    if (
      promo &&
      event &&
      promo.organizationId === event.organizationId &&
      promo.startDate <= now &&
      promo.endDate >= now
    ) {
      // null = sin límite; 0 = ningún uso (20-12-2026).
      if (promo.usageLimit != null && promo.usageCount >= promo.usageLimit) {
        return { valid: false, reason: 'Código agotado' };
      }
      return {
        valid: true,
        discount: Number(promo.value),
        discountType: promo.type === PromotionType.PERCENTAGE ? 'percentage' : 'fixed',
        promotionId: promo.id,
        campaignName: promo.name,
      };
    }
    // Solo de la organización del evento: un código ajeno sigue siendo «inválido», sin dar pistas.
    if (promo && event && promo.organizationId === event.organizationId) {
      return {
        valid: false,
        reason: promo.endDate < now ? 'Código vencido' : 'Código aún no vigente',
      };
    }
    return { valid: false, reason: 'Código inválido' };
  }

  /** Revisión del código contra las campañas del evento (la usa el cobro). */
  async gatePromotionCode(eventId: string, code: string, now = new Date()): Promise<CodeGate> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { metadata: true },
    });
    const campaigns = (event?.metadata as { campaigns?: EventCampaign[] } | null)?.campaigns ?? [];
    return gateCode(campaigns, code, now);
  }

  /** Editar una campaña (20-12-2026). Sincroniza su fila Promotion. */
  async updateCampaign(
    campaignId: string,
    orgId: string | null | undefined,
    patch: {
      name?: string;
      startsAt?: string | Date;
      endsAt?: string | Date;
      allocation?: number;
      quantityPerUser?: number;
      discountType?: 'percentage' | 'fixed';
      discountValue?: number;
    }
  ) {
    const hit = await this.findCampaign(campaignId, orgId);
    if (!hit) throw new BadRequestException('Campaign not found');
    const c = hit.campaigns[hit.idx];
    if (c.status === 'ENDED') throw new BadRequestException('La campaña ya terminó; crea otra');
    const next: EventCampaign = { ...c };
    if (patch.name !== undefined) {
      if (typeof patch.name !== 'string' || !patch.name.trim()) {
        throw new BadRequestException('El nombre no puede ir vacío');
      }
      next.name = patch.name.trim();
    }
    if (patch.startsAt !== undefined) next.startsAt = new Date(patch.startsAt).toISOString();
    if (patch.endsAt !== undefined) next.endsAt = new Date(patch.endsAt).toISOString();
    const starts = new Date(next.startsAt);
    const ends = new Date(next.endsAt);
    if (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime()) || ends <= starts) {
      throw new BadRequestException('Fechas inválidas: el fin va después del inicio');
    }
    if (patch.allocation !== undefined) {
      if (!Number.isInteger(patch.allocation) || patch.allocation < 0 || patch.allocation > 100) {
        throw new BadRequestException('allocation must be 0–100');
      }
      if (patch.allocation < (c.redeemed ?? 0)) {
        throw new BadRequestException(`Ya se usaron ${c.redeemed}; el cupo no puede ser menor`);
      }
      next.allocation = patch.allocation;
    }
    if (patch.quantityPerUser !== undefined) {
      if (!Number.isInteger(patch.quantityPerUser) || patch.quantityPerUser < 1) {
        throw new BadRequestException('quantityPerUser must be >= 1');
      }
      next.quantityPerUser = patch.quantityPerUser;
    }
    if (patch.discountType !== undefined) {
      if (patch.discountType !== 'percentage' && patch.discountType !== 'fixed') {
        throw new BadRequestException('discountType must be percentage or fixed');
      }
      next.discountType = patch.discountType;
    }
    if (patch.discountValue !== undefined) {
      if (
        typeof patch.discountValue !== 'number' ||
        !Number.isFinite(patch.discountValue) ||
        patch.discountValue < 0
      ) {
        throw new BadRequestException('discountValue must be >= 0');
      }
      next.discountValue = patch.discountValue;
    }
    if (next.discountType === 'percentage' && next.discountValue > 100) {
      throw new BadRequestException('Un porcentaje no pasa de 100');
    }
    // Preventa: si sube el cupo, faltan códigos.
    if (next.type === 'presale') {
      const want = Math.min(next.allocation, 500);
      const codes = [...(next.codes ?? [])];
      while (codes.length < want) codes.push(`PS${randomBytes(5).toString('hex').toUpperCase()}`);
      next.codes = codes;
    }

    const code = campaignPromotionCode(next);
    if (code && next.type !== 'loyalty') {
      await this.prisma.promotion.updateMany({
        where: { code },
        data: {
          name: next.name,
          type:
            next.discountType === 'percentage'
              ? PromotionType.PERCENTAGE
              : PromotionType.FIXED_AMOUNT,
          value: new Decimal(next.discountValue),
          startDate: starts,
          endDate: ends,
          usageLimit: next.allocation,
          usagePerCustomer: next.quantityPerUser,
        },
      });
    } else if (code) {
      await this.prisma.promotion.updateMany({
        where: { code },
        data: {
          name: next.name,
          startDate: starts,
          endDate: ends,
          usageLimit: next.allocation > 0 ? next.allocation : null,
          usagePerCustomer: next.quantityPerUser,
        },
      });
    }

    hit.campaigns[hit.idx] = next;
    await this.saveCampaigns(hit.event.id, hit.campaigns);
    this.logger.log(`Campaign updated: ${campaignId}`);
    return next;
  }

  /**
   * Borrar una campaña (20-12-2026). Solo si nadie la usó: con usos se termina, para no
   * perder el rastro de las órdenes con descuento.
   */
  async deleteCampaign(campaignId: string, orgId: string | null | undefined) {
    const hit = await this.findCampaign(campaignId, orgId);
    if (!hit) throw new BadRequestException('Campaign not found');
    const c = hit.campaigns[hit.idx];
    const code = campaignPromotionCode(c);
    const promo = code
      ? await this.prisma.promotion.findUnique({
          where: { code },
          select: { id: true, usageCount: true, _count: { select: { orders: true } } },
        })
      : null;
    const used =
      (c.redeemed ?? 0) > 0 ||
      (c.usedCodes?.length ?? 0) > 0 ||
      (promo?.usageCount ?? 0) > 0 ||
      (promo?._count.orders ?? 0) > 0;
    if (used) {
      throw new ConflictException('La campaña ya se usó: termínala en vez de borrarla');
    }
    if (promo) await this.prisma.promotion.delete({ where: { id: promo.id } });
    hit.campaigns.splice(hit.idx, 1);
    await this.saveCampaigns(hit.event.id, hit.campaigns);
    this.logger.log(`Campaign deleted: ${campaignId}`);
    return { id: campaignId, deleted: true };
  }

  async applyDiscount(campaignId: string, basePrice: number, quantity: number) {
    const events = await this.prisma.event.findMany({ select: { id: true, metadata: true } });
    for (const event of events) {
      const campaigns = (event.metadata as { campaigns?: EventCampaign[] })?.campaigns ?? [];
      const c = campaigns.find((x) => x.id === campaignId);
      if (c && c.status === 'ACTIVE') {
        const unit =
          c.discountType === 'percentage' ? basePrice * (c.discountValue / 100) : c.discountValue;
        return {
          basePrice,
          discountAmount: unit,
          finalPrice: Math.max(0, basePrice - unit) * quantity,
        };
      }
    }
    throw new BadRequestException('Campaign not found or not active');
  }

  async getCampaignAnalytics(campaignId: string, orgId?: string | null) {
    const hit = await this.findCampaign(campaignId, orgId);
    if (!hit) throw new BadRequestException('Campaign not found');
    const c = hit.campaigns[hit.idx];
    const redeemed = c.redeemed ?? 0;
    return {
      campaignId: c.id,
      name: c.name,
      type: c.type,
      status: c.status,
      stats: {
        allocation: c.allocation,
        redeemed,
        remaining: c.allocation - redeemed,
        redemptionRate: c.allocation ? (redeemed / c.allocation) * 100 : 0,
      },
      period: { startDate: c.startsAt, endDate: c.endsAt },
    };
  }

  async awardLoyaltyPoints(userId: string, eventId: string, points: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new BadRequestException('User not found');
    const next = persistedLoyaltyPoints(user.loyaltyPoints, points);
    await this.prisma.user.update({
      where: { id: userId },
      data: { loyaltyPoints: next },
    });
    return { userId, eventId, points: next };
  }

  /**
   * Código de la promoción de lealtad activa, si la campaña ya trae un número.
   * El cobro lo aplica en el mismo lugar que un código tecleado.
   */
  async loyaltyChargeCode(eventId: string, now = new Date()): Promise<string | null> {
    const hit = await this.eventLoyalty(eventId, now);
    if (!hit) return null;
    return this.upsertLoyaltyPromotion(hit.organizationId, hit.campaign, hit.rule);
  }

  /** La promoción de lealtad como la dejaría `loyaltyChargeCode`, sin escribirla: el ensayo del cobro no crea nada. */
  async loyaltyPreview(eventId: string, now = new Date()) {
    const hit = await this.eventLoyalty(eventId, now);
    if (!hit) return null;
    const data = this.loyaltyPromotionData(hit.organizationId, hit.campaign, hit.rule);
    if (!data) return null;
    const saved = await this.prisma.promotion.findUnique({ where: { code: data.code } });
    return saved
      ? { ...saved, ...data.update }
      : { ...data.create, usageCount: 0, minOrderAmount: new Decimal(0), maxDiscount: null };
  }

  private async eventLoyalty(eventId: string, now: Date) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { organizationId: true, metadata: true },
    });
    if (!event) return null;
    const hit = this.activeLoyalty(event.metadata, now);
    return hit ? { organizationId: event.organizationId, ...hit } : null;
  }

  /** Al pagar: suma el número de la regla al saldo y lo escribe. */
  async awardLoyaltyForPaidOrder(userId: string, eventId: string) {
    if (!userId) return null;
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { metadata: true },
    });
    if (!event) return null;
    const hit = this.activeLoyalty(event.metadata);
    if (!hit) return null;
    return this.awardLoyaltyPoints(userId, eventId, hit.rule.value);
  }

  private activeLoyalty(metadata: unknown, now = new Date()) {
    const campaigns = (metadata as { campaigns?: EventCampaign[] } | null)?.campaigns ?? [];
    for (const campaign of campaigns) {
      if (!campaign?.id || !loyaltyCharges(campaign, now)) continue;
      const rule = loyaltyRuleFromCampaign(campaign);
      if (!rule) continue;
      return { campaign, rule };
    }
    return null;
  }

  private async upsertLoyaltyPromotion(
    ...args: Parameters<CampaignExecutionService['loyaltyPromotionData']>
  ): Promise<string | null> {
    const data = this.loyaltyPromotionData(...args);
    if (!data) return null;
    const { code, create, update } = data;
    await this.prisma.promotion.upsert({ where: { code }, create, update });
    return code;
  }

  private loyaltyPromotionData(
    organizationId: string,
    campaign: {
      id: string;
      name: string;
      startsAt: string | Date;
      endsAt: string | Date;
      allocation?: number;
      quantityPerUser?: number;
    },
    rule: LoyaltyRule
  ) {
    const startDate = new Date(campaign.startsAt);
    const endDate = new Date(campaign.endsAt);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null;
    const code = loyaltyPromotionCode(campaign.id);
    const type =
      rule.discountType === 'percentage' ? PromotionType.PERCENTAGE : PromotionType.FIXED_AMOUNT;
    const update = {
      name: campaign.name || 'Lealtad',
      type,
      value: new Decimal(rule.value),
      startDate,
      endDate,
    };
    const create = {
      ...update,
      code,
      organizationId,
      usageLimit: campaign.allocation && campaign.allocation > 0 ? campaign.allocation : null,
      usagePerCustomer:
        campaign.quantityPerUser && campaign.quantityPerUser > 0 ? campaign.quantityPerUser : 1,
    };
    return { code, create, update };
  }

  async recordPromotionUse(eventId: string, code: string) {
    const promo = await this.prisma.promotion.findUnique({ where: { code } });
    if (promo) {
      await this.prisma.promotion.update({
        where: { id: promo.id },
        data: { usageCount: { increment: 1 } },
      });
    }

    // La campaña cuenta sus usos también por su código CAMP-/LOY- (antes casi nunca subía)
    // y cada PS… queda marcado como usado.
    const upper = code.trim().toUpperCase();
    const campaigns = await this.getEventCampaigns(eventId);
    let changed = false;
    for (const c of campaigns) {
      const own = campaignPromotionCode(c);
      const isPresale = c.codes?.some((k) => k.toUpperCase() === upper);
      if ((own && own.toUpperCase() === upper) || isPresale) {
        c.redeemed = (c.redeemed ?? 0) + 1;
        if (isPresale) c.usedCodes = [...(c.usedCodes ?? []), upper];
        changed = true;
        break;
      }
    }
    if (changed) await this.saveCampaigns(eventId, campaigns);
  }

  async exportPresaleCodesCsv(campaignId: string, orgId?: string | null) {
    const hit = await this.findCampaign(campaignId, orgId);
    if (hit) {
      const event = hit.event;
      const c = hit.campaigns[hit.idx];
      if (!c?.codes?.length)
        throw new BadRequestException('Campaign not found or no presale codes');
      const header = 'code,campaign,eventId,status';
      const rows = c.codes.map((code) => `${code},${c.name},${event.id},${c.status}`);
      return {
        filename: `presale-${campaignId}.csv`,
        csv: [header, ...rows].join('\n'),
        count: c.codes.length,
      };
    }
    throw new BadRequestException('Campaign not found or no presale codes');
  }

  async getLoyaltyBalance(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return { userId, points: user?.loyaltyPoints ?? 0 };
  }
}
