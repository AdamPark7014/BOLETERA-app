import { Injectable, NotFoundException } from '@nestjs/common';
import { HoldStatus, type SalesChannel, type TicketStatus } from '@prisma/client';
import { apartadosPagando, puedeSoltarEste } from '../../common/seat-paying';
import { PrismaService } from '../prisma/prisma.service';

/** Personal que ve el plano de apartados. El promotor queda fuera por `RolesGuard`. */
export const HOLD_MAP_ROLES = [
  'ADMIN',
  'SUPER_ADMIN',
  'VENUE_MANAGER',
  'TAQUILLA',
  'TAQUILLA_SUPERVISOR',
  'TAQUILLA_ADMIN',
  'ARTIST',
] as const;

/** `manage`: aparta, bloquea y suelta. `box`: solo suelta lo suyo. `read`: solo mira. */
export type HoldMapAccess = 'manage' | 'box' | 'read';
export type HoldKind = 'online' | 'box' | 'admin' | 'other';

export type Viewer = { userId: string; role?: string };

function accessOf(role: string | undefined): HoldMapAccess {
  // Administra quien puede soltar un apartado que no es de nadie.
  if (puedeSoltarEste({ role }, { cashierId: null })) return 'manage';
  return role?.startsWith('TAQUILLA') ? 'box' : 'read';
}

function kindOf(hold: {
  sessionId: string | null;
  cashierId: string | null;
  channel: SalesChannel;
}): HoldKind {
  // `layouts/:layoutId/seats/hold` aparta con la sesión `admin-<usuario>`.
  if (hold.cashierId && hold.sessionId?.startsWith('admin-')) return 'admin';
  if (hold.cashierId) return 'box';
  return hold.channel === 'WEB' || hold.channel === 'MOBILE' ? 'online' : 'other';
}

const SOLD: TicketStatus[] = ['SOLD', 'USED', 'TRANSFERRED', 'RESOLD', 'REFUNDED', 'EXPIRED'];

/** Un motivo es texto libre del personal: a la caja no le llegan correos ni teléfonos que alguien haya pegado ahí. */
export function sinContacto(texto: string): string {
  return texto.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '…').replace(/\+?\d[\d\s().-]{6,}\d/g, '…');
}

/**
 * Lectura del plano de apartados (25-12-2026): estado de cada butaca, quién la tiene, cuánto le queda y si se está
 * pagando. No escribe nada y no entrega ningún dato del comprador: ni nombre, ni correo, ni teléfono, ni orden.
 */
@Injectable()
export class HoldMapService {
  constructor(private prisma: PrismaService) {}

  async read(eventId: string, organizationId: string, viewer: Viewer) {
    const access = accessOf(viewer.role);
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId },
      select: { holdExpiration: true },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');

    const [tickets, holds, blocks, offers] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { eventId, seatId: { not: null } },
        select: { seatId: true, status: true },
      }),
      this.prisma.seatHold.findMany({
        where: { eventId, status: HoldStatus.ACTIVE },
        orderBy: { expiresAt: 'asc' },
        select: {
          id: true,
          seatId: true,
          quantity: true,
          channel: true,
          cashierId: true,
          sessionId: true,
          orderId: true,
          createdAt: true,
          expiresAt: true,
        },
      }),
      this.prisma.inventoryBlock.findMany({
        where: { eventId, releasedAt: null },
        select: {
          id: true,
          seatId: true,
          category: true,
          label: true,
          reason: true,
          blockedBy: true,
          createdAt: true,
        },
      }),
      this.prisma.offer.findMany({
        where: { eventId },
        select: { id: true, name: true, zone: true, basePrice: true },
      }),
    ]);

    // El mismo criterio que decide al soltar. Sin orden que lo haya reclamado no hay pago que mirar.
    const pagando = new Set(
      (
        await apartadosPagando(
          this.prisma,
          holds.filter((h) => h.orderId).map((h) => h.id)
        )
      ).map((h) => h.id)
    );
    const names = await this.staffNames(
      access,
      organizationId,
      [...holds.map((h) => h.cashierId), ...blocks.map((b) => b.blockedBy)].filter(
        (id): id is string => !!id
      )
    );

    const seats: Record<'free' | 'sold' | 'held' | 'blocked', string[]> = {
      free: [],
      sold: [],
      held: [],
      blocked: [],
    };
    for (const { seatId, status } of tickets) {
      if (status === 'AVAILABLE') seats.free.push(seatId!);
      else if (status === 'HELD') seats.held.push(seatId!);
      else if (status === 'BLOCKED') seats.blocked.push(seatId!);
      else if (SOLD.includes(status)) seats.sold.push(seatId!);
    }

    return {
      eventId,
      now: new Date().toISOString(),
      access,
      holdSeconds: event.holdExpiration,
      offers: offers.map((o) => ({
        id: o.id,
        name: o.name,
        zone: o.zone,
        price: Number(o.basePrice),
      })),
      seats,
      holds: holds.map((h) => ({
        id: h.id,
        seatId: h.seatId,
        quantity: h.quantity,
        channel: h.channel,
        kind: kindOf(h),
        who: (h.cashierId && names.get(h.cashierId)) || null,
        mine: h.cashierId === viewer.userId,
        createdAt: h.createdAt,
        expiresAt: h.expiresAt,
        paying: pagando.has(h.id),
        canRelease:
          access !== 'read' &&
          !pagando.has(h.id) &&
          puedeSoltarEste({ role: viewer.role, userId: viewer.userId }, h),
      })),
      blocks: blocks.map((b) => {
        const texto = (value: string | null) =>
          access === 'read' || value == null ? null : access === 'box' ? sinContacto(value) : value;
        return {
          id: b.id,
          seatId: b.seatId,
          category: b.category,
          label: texto(b.label),
          reason: texto(b.reason),
          by: names.get(b.blockedBy) ?? null,
          createdAt: b.createdAt,
        };
      }),
    };
  }

  /** «Rosa M.», solo para quien opera y solo de personal de la misma organización. */
  private async staffNames(access: HoldMapAccess, organizationId: string, ids: string[]) {
    if (access === 'read' || !ids.length) return new Map<string, string>();
    const staff = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] }, organizationId, role: { not: 'CUSTOMER' } },
      select: { id: true, firstName: true, lastName: true },
    });
    return new Map(
      staff.map((u) => [
        u.id,
        [u.firstName.trim(), u.lastName.trim() && `${u.lastName.trim()[0]}.`]
          .filter(Boolean)
          .join(' '),
      ])
    );
  }
}
