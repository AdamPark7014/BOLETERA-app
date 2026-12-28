import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../modules/prisma/prisma.service';
import { CSV_BOM, csvCell } from '../csv';
import { orderTicketRevenue, refundTicketPart, salesChannelLabel } from '../sales';
import { CONCEPT_LABELS } from './charge-defaults';
import { round2 } from './compute-charges';
import { promoterCommission, type FrozenChargeLine } from './freeze-lines';
import { REAL_EVENT } from '../sample-event';

/** Retención para contracargos: 5 % del neto, 90 días después del evento (DICE retiene hasta 5 % por 6 meses). */
export const RESERVE_RATE = 0.05;
export const RESERVE_DAYS = 90;
export const CHARGEBACK_COST = 150;

export interface StatementRow {
  key: string;
  label: string;
  /** Signo desde el promotor: positivo suma a su neto, negativo resta. Las líneas informativas no suman. */
  amount: number;
  vat?: number;
  count?: number;
  info?: boolean;
  detail?: string;
}

export interface EventStatement {
  eventId: string;
  eventTitle: string;
  startsAt: Date;
  currency: string;
  zones: { zone: string; channel: string; tickets: number; amount: number }[];
  rows: StatementRow[];
  fees: {
    concept: string;
    label: string;
    amount: number;
    vat: number;
    platform: number;
    rebate: number;
    venue: number;
  }[];
  courtesies: number;
  ticketsSold: number;
  gross: number;
  net: number;
  reserve: { amount: number; releaseAt: Date };
  generatedAt: Date;
}

const SOLD = ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

/**
 * Estado de cuenta del promotor por evento, línea por línea: venta de boletos por zona y canal, cortesías,
 * descuentos, cargos cobrados al comprador por concepto (parte de la plataforma, rebate y recinto), comisión,
 * cargos absorbidos, reembolsos, contracargos, impuesto municipal informativo, reserva y neto.
 */
@Injectable()
export class EventStatementService {
  constructor(private readonly prisma: PrismaService) {}

  async build(eventId: string, organizationId?: string | null): Promise<EventStatement> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        startsAt: true,
        endsAt: true,
        currency: true,
        organizationId: true,
        municipalTaxRate: true,
      },
    });
    if (!event || (organizationId && event.organizationId !== organizationId)) {
      throw new NotFoundException('Evento no encontrado');
    }

    const orders = await this.prisma.order.findMany({
      // La muestra no es venta: su estado de cuenta sale en cero.
      // La reventa es entre particulares: tampoco se le liquida al promotor.
      where: {
        eventId,
        status: { in: [...SOLD] },
        channel: { not: 'RESALE' },
        event: REAL_EVENT,
      },
      select: {
        id: true,
        channel: true,
        fees: true,
        totalAmount: true,
        discountAmount: true,
        commissionAmount: true,
        chargeLines: true,
        payment: { select: { status: true } },
        refunds: { where: { status: 'COMPLETED' }, select: { amount: true } },
        items: {
          select: { quantity: true, subtotal: true, offer: { select: { zone: true, name: true } } },
        },
      },
    });

    const zones = new Map<
      string,
      { zone: string; channel: string; tickets: number; amount: number }
    >();
    const fees = new Map<
      string,
      {
        concept: string;
        label: string;
        amount: number;
        vat: number;
        platform: number;
        rebate: number;
        venue: number;
      }
    >();
    let gross = 0;
    let discounts = 0;
    let commission = 0;
    let absorbed = 0;
    let refunds = 0;
    let chargebacks = 0;
    let courtesies = 0;
    let ticketsSold = 0;
    let adjustments = 0;

    for (const o of orders) {
      const tickets = o.items.reduce((acc, i) => acc + i.quantity, 0);
      if (o.channel === 'COURTESY') {
        courtesies += tickets;
        continue;
      }
      ticketsSold += tickets;
      // Mismo criterio que la liquidación y el Resumen: partidas menos descuento (órdenes viejas guardaron cargos en
      // `subtotal`) y, de lo devuelto, solo la parte del boleto; los cargos los devuelve quien los cobró.
      gross += orderTicketRevenue(o);
      discounts += Number(o.discountAmount);
      refunds += o.refunds.reduce((acc, r) => acc + refundTicketPart(o, r.amount), 0);
      if (o.payment?.status === 'DISPUTE') chargebacks += 1;
      for (const i of o.items) {
        const zone = i.offer.name?.trim() || i.offer.zone || 'General';
        const key = `${zone}|${o.channel}`;
        const z = zones.get(key) ?? { zone, channel: o.channel, tickets: 0, amount: 0 };
        z.tickets += i.quantity;
        z.amount = round2(z.amount + Number(i.subtotal));
        zones.set(key, z);
      }

      const lines = Array.isArray(o.chargeLines)
        ? (o.chargeLines as unknown as FrozenChargeLine[])
        : null;
      // Con líneas congeladas la comisión es la de esas líneas (los cargos absorbidos van en su propio renglón);
      // las órdenes de antes del motor guardaron la comisión vieja en commissionAmount.
      commission += lines ? promoterCommission(lines) : Number(o.commissionAmount);
      if (lines) {
        for (const l of lines) {
          if (l.concept === 'TICKET') continue;
          if (l.concept === 'ADJUSTMENT') {
            adjustments += l.amount;
            continue;
          }
          if (l.concept === 'PROMOTER_COMMISSION') continue;
          if (l.absorbed) {
            absorbed += l.amount + l.vat;
            continue;
          }
          if (l.payer !== 'BUYER') continue;
          addFee(fees, l.concept, l.label, l.amount, l.vat, l.rebate, l.beneficiary);
        }
      } else if (Number(o.fees) > 0) {
        // Órdenes de antes del motor: un solo cargo con el IVA que se guardó.
        addFee(fees, 'SERVICE_FEE', CONCEPT_LABELS.SERVICE_FEE, Number(o.fees), 0, 0, 'PLATFORM');
      }
    }

    gross = round2(gross);
    const feeList = [...fees.values()].map((f) => ({
      ...f,
      amount: round2(f.amount),
      vat: round2(f.vat),
      platform: round2(f.platform),
      rebate: round2(f.rebate),
      venue: round2(f.venue),
    }));
    const rebates = round2(feeList.reduce((acc, f) => acc + f.rebate, 0));
    const chargebackCost = round2(chargebacks * CHARGEBACK_COST);
    const municipalRate = event.municipalTaxRate != null ? Number(event.municipalTaxRate) : 0;

    const beforeReserve = round2(
      gross - commission - absorbed - refunds - chargebackCost + rebates + Math.min(0, adjustments)
    );
    const reserveAmount = round2(Math.max(0, beforeReserve) * RESERVE_RATE);
    const net = round2(beforeReserve - reserveAmount);
    const end = event.endsAt ?? event.startsAt;
    const releaseAt = new Date(end.getTime() + RESERVE_DAYS * 24 * 3600 * 1000);

    const rows: StatementRow[] = [
      { key: 'TICKET_SALES', label: 'Venta de boletos', amount: gross, count: ticketsSold },
      {
        key: 'DISCOUNTS',
        label: 'Descuentos y códigos (ya restados)',
        amount: round2(-discounts),
        info: true,
      },
      { key: 'COURTESIES', label: 'Cortesías emitidas', amount: 0, count: courtesies, info: true },
      ...feeList.map((f) => ({
        key: `FEE_${f.concept}`,
        label: `${f.label} cobrado al comprador`,
        amount: round2(f.amount + f.vat),
        vat: f.vat,
        info: true,
        detail: f.venue > 0 ? 'Va al recinto' : 'Va a Black Ticket',
      })),
      ...(rebates > 0
        ? [{ key: 'REBATE', label: 'Tu parte del cargo (rebate)', amount: rebates }]
        : []),
      { key: 'COMMISSION', label: 'Comisión de Black Ticket', amount: round2(-commission) },
      ...(absorbed > 0
        ? [{ key: 'ABSORBED', label: 'Cargos que absorbiste', amount: round2(-absorbed) }]
        : []),
      ...(Math.abs(adjustments) >= 0.01
        ? [
            {
              key: 'ADJUSTMENTS',
              label: 'Ajustes de precio',
              amount: round2(Math.min(0, adjustments)),
              info: adjustments > 0,
            },
          ]
        : []),
      { key: 'REFUNDS', label: 'Reembolsos (parte del boleto)', amount: round2(-refunds) },
      {
        key: 'CHARGEBACKS',
        label: 'Contracargos',
        amount: -chargebackCost,
        count: chargebacks,
      },
      ...(municipalRate > 0
        ? [
            {
              key: 'MUNICIPAL_TAX',
              label: `Impuesto municipal de espectáculos (${round2(municipalRate * 100)} %, lo pagas tú)`,
              amount: round2(-gross * municipalRate),
              info: true,
            },
          ]
        : []),
      {
        key: 'RESERVE',
        label: `Reserva para contracargos (${RESERVE_RATE * 100} %, ${RESERVE_DAYS} días)`,
        amount: -reserveAmount,
      },
      { key: 'NET', label: 'Neto a pagar', amount: net },
    ];

    return {
      eventId: event.id,
      eventTitle: event.title,
      startsAt: event.startsAt,
      currency: event.currency ?? 'MXN',
      zones: [...zones.values()].sort((a, b) => b.amount - a.amount),
      rows,
      fees: feeList,
      courtesies,
      ticketsSold,
      gross,
      net,
      reserve: { amount: reserveAmount, releaseAt },
      generatedAt: new Date(),
    };
  }
}

function addFee(
  fees: Map<
    string,
    {
      concept: string;
      label: string;
      amount: number;
      vat: number;
      platform: number;
      rebate: number;
      venue: number;
    }
  >,
  concept: string,
  label: string,
  amount: number,
  vat: number,
  rebate: number,
  beneficiary: string
) {
  const f = fees.get(concept) ?? {
    concept,
    label,
    amount: 0,
    vat: 0,
    platform: 0,
    rebate: 0,
    venue: 0,
  };
  f.amount += amount;
  f.vat += vat;
  f.rebate += rebate;
  if (beneficiary === 'VENUE') f.venue += amount;
  else f.platform += amount - rebate;
  fees.set(concept, f);
}

/**
 * CSV del estado de cuenta (Excel en español lo abre con el BOM). Los textos (evento, zona, canal, concepto) pasan por
 * `csvCell`: una celda que empieza con = + - @ se abriría como fórmula. Los importes van como siempre, con dos
 * decimales, sin tocar (un negativo es un número, no un texto a neutralizar).
 */
export function statementCsv(s: EventStatement): string {
  const text = csvCell;
  const money = (n: number) => n.toFixed(2);
  const out: string[] = [];
  out.push(['Estado de cuenta', s.eventTitle].map(text).join(','));
  out.push('');
  out.push(['Zona', 'Canal', 'Boletos', 'Importe'].join(','));
  for (const z of s.zones)
    out.push(
      [text(z.zone), text(salesChannelLabel(z.channel)), z.tickets, money(z.amount)].join(',')
    );
  out.push('');
  out.push(['Concepto', 'Cantidad', 'Importe', 'IVA', 'Informativo'].join(','));
  for (const r of s.rows) {
    out.push(
      [text(r.label), r.count ?? '', money(r.amount), money(r.vat ?? 0), r.info ? 'sí' : ''].join(
        ','
      )
    );
  }
  return CSV_BOM + out.join('\n') + '\n';
}
