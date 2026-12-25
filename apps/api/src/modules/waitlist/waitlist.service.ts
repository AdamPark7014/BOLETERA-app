import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { NotificationService } from '../notification/notification.service';
import { isSample } from '../../common/sample-event';

/** Apartado de lista de espera estilo DICE: 60 minutos a precio original. */
export const CLAIM_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationService
  ) {}

  async join(data: {
    eventId: string;
    email: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
    quantity?: number;
    offerId?: string;
  }) {
    const event = await this.prisma.event.findUnique({
      where: { id: data.eventId },
      select: { id: true, title: true, organizationId: true },
    });
    if (!event) throw new NotFoundException('No encontramos ese evento');

    try {
      const entry = await this.prisma.waitlistEntry.create({
        data: {
          eventId: data.eventId,
          email: data.email.toLowerCase(),
          phone: data.phone,
          firstName: data.firstName,
          lastName: data.lastName,
          quantity: data.quantity ?? 1,
          offerId: data.offerId,
        },
      });

      await this.audit.log({
        action: 'WAITLIST_JOIN',
        entityType: 'WaitlistEntry',
        entityId: entry.id,
        organizationId: event.organizationId,
        metadata: { eventId: data.eventId, email: data.email },
      });

      return { ...entry, message: 'Te avisaremos cuando haya disponibilidad.' };
    } catch {
      throw new ConflictException('Ya estás en la lista de espera para este evento');
    }
  }

  async listByEvent(eventId: string, status?: string) {
    return this.prisma.waitlistEntry.findMany({
      where: {
        eventId,
        ...(status ? { status: status as 'PENDING' | 'NOTIFIED' | 'CONVERTED' } : {}),
      },
      // Sin `claimToken`: con él cualquiera del staff quemaba el turno de otra persona.
      omit: { claimToken: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async listByOrganization(orgId: string) {
    return this.prisma.waitlistEntry.findMany({
      where: { event: { organizationId: orgId } },
      include: {
        event: { select: { id: true, title: true, slug: true, startsAt: true, timezone: true } },
      },
      omit: { claimToken: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /**
   * Ofrece el boleto liberado al primero de la cola (uno a la vez).
   * Si ya hay un claim vigente, no abre otro.
   */
  async offerNext(
    eventId: string,
    opts?: {
      ticketId?: string;
      offerId?: string;
      facePrice?: number;
      holdId?: string;
      source?: string;
    }
  ) {
    const active = await this.prisma.waitlistEntry.findFirst({
      where: {
        eventId,
        status: 'NOTIFIED',
        claimExpiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (active) return null;

    const pending = await this.prisma.waitlistEntry.findFirst({
      where: { eventId, status: 'PENDING' },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    });
    if (!pending) return null;

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, title: true, slug: true, organizationId: true, esMuestra: true },
    });
    // De un evento de muestra no sale ningún correo.
    if (!event || isSample(event)) return null;

    const claimToken = randomBytes(24).toString('hex');
    const now = new Date();
    const claimExpiresAt = new Date(now.getTime() + CLAIM_TTL_MS);

    const entry = await this.prisma.waitlistEntry.update({
      where: { id: pending.id },
      data: {
        status: 'NOTIFIED',
        notifiedAt: now,
        claimToken,
        claimExpiresAt,
        reservedTicketId: opts?.ticketId ?? null,
        reservedHoldId: opts?.holdId ?? null,
        offerId: opts?.offerId ?? pending.offerId,
        facePrice:
          opts?.facePrice != null && Number.isFinite(opts.facePrice)
            ? new Decimal(opts.facePrice)
            : null,
      },
    });

    const webUrl = process.env.WEB_URL || 'http://localhost:3000';
    const claimUrl = `${webUrl}/espera/${claimToken}`;

    await this.notifications.enqueueEmail({
      to: entry.email,
      subject: `Hay boleto para ti — ${event.title}`,
      template: 'waitlist-available',
      data: {
        eventTitle: event.title,
        eventUrl: `${webUrl}/events/${event.slug}`,
        claimUrl,
        quantity: entry.quantity,
        expiresAt: claimExpiresAt.toISOString(),
        facePrice: opts?.facePrice ?? null,
      },
    });

    await this.audit.log({
      action: 'WAITLIST_OFFER',
      entityType: 'WaitlistEntry',
      entityId: entry.id,
      organizationId: event.organizationId,
      metadata: {
        eventId,
        source: opts?.source ?? 'offerNext',
        claimExpiresAt: claimExpiresAt.toISOString(),
      },
    });

    return entry;
  }

  async getByClaimToken(token: string) {
    const raw = token?.trim();
    if (!raw) throw new NotFoundException('No encontramos ese enlace de espera');

    const entry = await this.prisma.waitlistEntry.findUnique({
      where: { claimToken: raw },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            timezone: true,
            organizationId: true,
            image: true,
          },
        },
      },
    });
    if (!entry) throw new NotFoundException('No encontramos ese enlace de espera');

    if (entry.status !== 'NOTIFIED' || !entry.claimExpiresAt) {
      throw new BadRequestException('Este enlace de espera ya no está activo');
    }
    if (entry.claimExpiresAt.getTime() <= Date.now()) {
      await this.expireClaim(entry.id);
      throw new BadRequestException('El enlace de espera venció');
    }

    const email = entry.email;
    const at = email.indexOf('@');
    const maskedEmail =
      at > 1 ? `${email[0]}${'•'.repeat(Math.min(at - 1, 6))}${email.slice(at)}` : email;

    return {
      id: entry.id,
      status: entry.status,
      quantity: entry.quantity,
      offerId: entry.offerId,
      reservedTicketId: entry.reservedTicketId,
      facePrice: entry.facePrice != null ? Number(entry.facePrice) : null,
      claimExpiresAt: entry.claimExpiresAt.toISOString(),
      /** Cuánto dura el turno de compra (la app dibuja el reloj contra esto). */
      claimWindowSeconds: Math.round(CLAIM_TTL_MS / 1000),
      email: maskedEmail,
      event: entry.event,
    };
  }

  async expireClaim(entryId: string) {
    const current = await this.prisma.waitlistEntry.findUnique({
      where: { id: entryId },
      select: { id: true, eventId: true, status: true },
    });
    if (!current) return { expired: false, offered: false };
    // Un turno ya canjeado (o en otro estado final) no libera nada: no se avisa al siguiente.
    if (current.status !== 'NOTIFIED' && current.status !== 'EXPIRED') {
      return { expired: false, offered: false };
    }

    if (current.status === 'NOTIFIED') {
      // Transición condicionada: el barrido automático y quien abre el enlace
      // vencido pueden llegar al mismo tiempo. Solo el que logra la transición
      // ofrece el turno al siguiente; el otro sale sin duplicar el aviso.
      const claimed = await this.prisma.waitlistEntry.updateMany({
        where: { id: entryId, status: 'NOTIFIED' },
        data: {
          status: 'EXPIRED',
          claimToken: null,
          claimExpiresAt: null,
          reservedTicketId: null,
          reservedHoldId: null,
          facePrice: null,
        },
      });
      if (claimed.count === 0) return { expired: false, offered: false };
    }

    const next = await this.offerNext(current.eventId, { source: 'expireClaim' });
    return { expired: true, offered: next !== null };
  }

  /**
   * Barrido de turnos vencidos (lo llama el worker cada minuto).
   *
   * Antes un turno NOTIFIED que nadie abría se quedaba así hasta que alguien
   * abría su enlace: mientras tanto el boleto liberado estaba retenido y el
   * siguiente de la fila no recibía aviso. Usa `expireClaim`, así que cada
   * turno vence una sola vez y avisa al siguiente con la lógica de siempre.
   */
  async expireOverdueClaims(
    limit = 100
  ): Promise<{ expired: number; offered: number; errors: number }> {
    const overdue = await this.prisma.waitlistEntry.findMany({
      where: { status: 'NOTIFIED', claimExpiresAt: { lt: new Date() } },
      select: { id: true },
      orderBy: { claimExpiresAt: 'asc' },
      take: limit,
    });

    let expired = 0;
    let offered = 0;
    let errors = 0;
    for (const entry of overdue) {
      try {
        const result = await this.expireClaim(entry.id);
        if (result.expired) expired++;
        if (result.offered) offered++;
      } catch (error) {
        // Un turno que no se pudo procesar (p. ej. el aviso al siguiente) no frena a los demás.
        errors++;
        this.logger.warn(
          `No se pudo vencer el turno ${entry.id}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    return { expired, offered, errors };
  }

  async convertClaim(token: string) {
    const entry = await this.prisma.waitlistEntry.findUnique({
      where: { claimToken: token.trim() },
    });
    if (!entry) throw new NotFoundException('No encontramos ese enlace de espera');
    if (entry.status !== 'NOTIFIED' || !entry.claimExpiresAt) {
      throw new BadRequestException('Este enlace de espera ya no está activo');
    }
    if (entry.claimExpiresAt.getTime() <= Date.now()) {
      await this.expireClaim(entry.id);
      throw new BadRequestException('El enlace de espera venció');
    }

    return this.prisma.waitlistEntry.update({
      where: { id: entry.id },
      data: {
        status: 'CONVERTED',
        convertedAt: new Date(),
        claimToken: null,
      },
    });
  }

  /** Estilo DICE: solo el primero de la cola recibe el enlace. */
  async notifyBatch(eventId: string, _limit = 50, actorId?: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizationId: true },
    });
    if (!event) throw new NotFoundException('No encontramos ese evento');

    const offered = await this.offerNext(eventId, { source: 'notifyBatch' });

    await this.audit.log({
      action: 'WAITLIST_NOTIFY_BATCH',
      entityType: 'Event',
      entityId: eventId,
      organizationId: event.organizationId,
      userId: actorId,
      metadata: { notified: offered ? 1 : 0 },
    });

    return { notified: offered ? 1 : 0, total: offered ? 1 : 0 };
  }

  async stats(eventId: string) {
    const grouped = await this.prisma.waitlistEntry.groupBy({
      by: ['status'],
      where: { eventId },
      _count: true,
    });
    const total = grouped.reduce((s, g) => s + g._count, 0);
    return { total, byStatus: grouped };
  }
}
