import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ChargeRulesService } from '../../common/charges/charge-rules.service';
import { syncEventPriceRange } from '../../common/event-price-range';
import { priceMethodGroup } from '../../common/method-price';
import { chargesFor, ratesFromSettings } from '../../common/pricing-rates';
import { PrismaService } from '../prisma/prisma.service';

const MAX_PRICE = 1_000_000;
const MAX_PERCENT_OFF = 50;

export type EventPricesInput = {
  /** % menos que con tarjeta en todas las zonas. `null` o 0 = igual. */
  transferPercentOff?: number | null;
  cashPercentOff?: number | null;
  zones?: {
    offerId?: string;
    basePrice?: number;
    /** Precio propio de la zona. `null` = el % del evento. */
    transferPrice?: number | null;
    cashPrice?: number | null;
  }[];
};

export type PreviewQuery = { offerId?: string; card?: string; transfer?: string; cash?: string };

/** Lo que paga el comprador y lo que recibe el promotor, por canal y forma de pago. */
const QUOTES = [
  { channel: 'WEB', method: 'CARD' },
  { channel: 'WEB', method: 'SPEI' },
  { channel: 'WEB', method: 'OXXO' },
  { channel: 'TAQUILLA', method: 'CARD' },
  { channel: 'TAQUILLA', method: 'CASH' },
] as const;

const PRICES_SELECT = {
  id: true,
  organizationId: true,
  ticketVatTreatment: true,
  transferPercentOff: true,
  cashPercentOff: true,
  organization: { select: { settings: true } },
  offers: {
    orderBy: [{ basePrice: 'desc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      zone: true,
      basePrice: true,
      transferPrice: true,
      cashPrice: true,
      totalQuantity: true,
      remainingQuantity: true,
      isAvailable: true,
    },
  },
} satisfies Prisma.EventSelect;

type PricesRow = Prisma.EventGetPayload<{ select: typeof PRICES_SELECT }>;

const numberOrNull = (value: Prisma.Decimal | null) => (value == null ? null : Number(value));

/** Precio de las zonas y su regla por forma de pago. Todo se guarda junto o no se guarda nada. */
@Injectable()
export class EventPricesService {
  constructor(
    private prisma: PrismaService,
    @Optional() private chargeRules?: ChargeRulesService
  ) {}

  async read(eventId: string) {
    return view(await this.load(this.prisma, eventId));
  }

  /**
   * Lo que pagaría el comprador con estos precios de la zona, sin guardar nada y con los mismos cargos e IVA que la
   * venta. Es GET a propósito: una escritura del panel deja sin efecto la caché de toda la cartelera.
   */
  async preview(eventId: string, query: PreviewQuery) {
    const event = await this.load(this.prisma, eventId);
    const offer = event.offers.find((o) => o.id === query?.offerId);
    if (!offer) throw new BadRequestException('Esa zona no es de este evento.');
    const prices = {
      CARD: readPrice(Number(query.card), offer.name),
      TRANSFER: readPrice(Number(query.transfer), offer.name),
      CASH: readPrice(Number(query.cash), offer.name),
    };
    let rates = ratesFromSettings(event.organization.settings);
    if (this.chargeRules) rates = await this.chargeRules.enrich(rates, event);
    return {
      offerId: offer.id,
      quotes: QUOTES.map(({ channel, method }) => {
        const price = prices[priceMethodGroup(method)];
        const scope = { offerId: offer.id, channel, paymentMethod: method };
        return { channel, method, price, total: chargesFor(price, rates, scope).total };
      }),
    };
  }

  async save(eventId: string, input: EventPricesInput, userId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // La fila bloqueada: dos cambios a la vez dejan cada uno su «antes» verdadero.
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const event = await this.load(tx, eventId);
      const before = pricesOf(event);
      const after = applyInput(event, input);

      const changedZones = after.offers.filter((zone, i) => !sameZone(zone, before.offers[i]!));
      const ruleChanged =
        after.transferPercentOff !== before.transferPercentOff ||
        after.cashPercentOff !== before.cashPercentOff;
      if (!changedZones.length && !ruleChanged) return view(event);

      if (ruleChanged) {
        await tx.event.update({
          where: { id: eventId },
          data: {
            transferPercentOff: after.transferPercentOff,
            cashPercentOff: after.cashPercentOff,
          },
        });
      }
      for (const zone of changedZones) {
        await tx.offer.update({
          where: { id: zone.id },
          data: {
            basePrice: zone.basePrice,
            transferPrice: zone.transferPrice,
            cashPrice: zone.cashPrice,
          },
        });
      }
      await syncEventPriceRange(tx, eventId);
      const ids = new Set(changedZones.map((z) => z.id));
      const trace = (prices: EventPrices) => ({
        transferPercentOff: prices.transferPercentOff,
        cashPercentOff: prices.cashPercentOff,
        zones: prices.offers.filter((z) => ids.has(z.id)),
      });
      await tx.auditEvent.create({
        data: {
          organizationId: event.organizationId,
          userId,
          action: 'EVENT_PRICES_CHANGE',
          entityType: 'Event',
          entityId: eventId,
          metadata: { before: trace(before), after: trace(after) },
        },
      });
      return view(await this.load(tx, eventId));
    });
  }

  private async load(db: Prisma.TransactionClient, eventId: string): Promise<PricesRow> {
    const event = await db.event.findUnique({ where: { id: eventId }, select: PRICES_SELECT });
    if (!event) throw new NotFoundException('Evento no encontrado');
    return event;
  }
}

type ZonePrices = {
  id: string;
  name: string;
  basePrice: number;
  transferPrice: number | null;
  cashPrice: number | null;
};
type EventPrices = {
  transferPercentOff: number | null;
  cashPercentOff: number | null;
  offers: ZonePrices[];
};

function pricesOf(event: PricesRow): EventPrices {
  return {
    transferPercentOff: numberOrNull(event.transferPercentOff),
    cashPercentOff: numberOrNull(event.cashPercentOff),
    offers: event.offers.map((o) => ({
      id: o.id,
      name: o.name,
      basePrice: Number(o.basePrice),
      transferPrice: numberOrNull(o.transferPrice),
      cashPrice: numberOrNull(o.cashPrice),
    })),
  };
}

function view(event: PricesRow) {
  const prices = pricesOf(event);
  return {
    transferPercentOff: prices.transferPercentOff,
    cashPercentOff: prices.cashPercentOff,
    zones: event.offers.map((o, i) => ({
      ...prices.offers[i]!,
      zone: o.zone,
      total: o.totalQuantity,
      remaining: o.remainingQuantity,
      isAvailable: o.isAvailable,
    })),
  };
}

const sameZone = (a: ZonePrices, b: ZonePrices) =>
  a.basePrice === b.basePrice && a.transferPrice === b.transferPrice && a.cashPrice === b.cashPrice;

/** Lo guardado con el cambio encima, ya validado. Lo que no viene se queda igual. */
function applyInput(event: PricesRow, input: EventPricesInput | undefined): EventPrices {
  const next = pricesOf(event);
  if (input?.transferPercentOff !== undefined) {
    next.transferPercentOff = readPercent(input.transferPercentOff);
  }
  if (input?.cashPercentOff !== undefined) next.cashPercentOff = readPercent(input.cashPercentOff);
  const zones = input?.zones ?? [];
  if (!Array.isArray(zones)) throw new BadRequestException('Los precios van por zona.');
  const seen = new Set<string>();
  for (const change of zones) {
    const zone = next.offers.find((o) => o.id === change?.offerId);
    if (!zone) throw new BadRequestException('Una de las zonas no es de este evento.');
    if (seen.has(zone.id)) throw new BadRequestException(`«${zone.name}» viene dos veces.`);
    seen.add(zone.id);
    if (change.basePrice !== undefined) {
      // Una zona que ya era gratis se puede quedar gratis.
      const free = change.basePrice === 0 && zone.basePrice === 0;
      zone.basePrice = free ? 0 : readPrice(change.basePrice, zone.name);
    }
    if (change.transferPrice !== undefined) {
      zone.transferPrice =
        change.transferPrice === null ? null : readPrice(change.transferPrice, zone.name);
    }
    if (change.cashPrice !== undefined) {
      zone.cashPrice = change.cashPrice === null ? null : readPrice(change.cashPrice, zone.name);
    }
    if (Math.max(zone.transferPrice ?? 0, zone.cashPrice ?? 0) > zone.basePrice) {
      throw new BadRequestException(
        `«${zone.name}»: transferencia y efectivo no pueden costar más que con tarjeta.`
      );
    }
  }
  return next;
}

function readPrice(value: unknown, zone: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.01 || value > MAX_PRICE) {
    throw new BadRequestException(`El precio de «${zone}» tiene que ser mayor que $0.`);
  }
  return Math.round(value * 100) / 100;
}

function readPercent(value: unknown): number | null {
  if (value === null || value === 0) return null;
  if (typeof value !== 'number' || !(value > 0 && value <= MAX_PERCENT_OFF)) {
    throw new BadRequestException(`El descuento va de 0 a ${MAX_PERCENT_OFF} %.`);
  }
  return Math.round(value * 100) / 100;
}
