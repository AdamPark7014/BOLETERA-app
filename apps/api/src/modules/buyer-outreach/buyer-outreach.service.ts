import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SalesChannel, TicketStatus } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { RedisService } from '../../common/redis.service';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationService } from '../notification/notification.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Candado de envío (Adam, 20-12-2026: «no enviar nada a clientes sin su OK»). Mientras
 * `BUYER_EMAILS_ENABLED` no sea `true` en el servidor, avisos y cortesías solo devuelven
 * la vista previa: cuántos y a quién, sin mandar ni crear nada.
 */
export function buyerEmailsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.BUYER_EMAILS_ENABLED?.trim().toLowerCase() === 'true';
}

/** Un aviso por evento cada 10 minutos: evita mandarlo dos veces por un doble toque. */
export const ANNOUNCEMENT_COOLDOWN_S = 10 * 60;
export const ANNOUNCEMENT_MAX_RECIPIENTS = 20_000;
export const COURTESY_MAX_RECIPIENTS = 50;
export const COURTESY_MAX_QUANTITY = 10;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Correos de mentira de la taquilla (venta sin correo): nunca reciben avisos. */
export function isRealBuyerEmail(email: string | null | undefined): boolean {
  const e = String(email ?? '')
    .trim()
    .toLowerCase();
  return EMAIL_RE.test(e) && !e.endsWith('.local') && !e.endsWith('@pos.boletera.local');
}

export function maskRecipient(email: string): string {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 1)}***@${domain}`;
}

function tooMany(message: string) {
  return new HttpException(
    { statusCode: HttpStatus.TOO_MANY_REQUESTS, message, error: 'Too Many Requests' },
    HttpStatus.TOO_MANY_REQUESTS
  );
}

type Actor = { userId: string; role?: string };

@Injectable()
export class BuyerOutreachService {
  private readonly logger = new Logger(BuyerOutreachService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
    private readonly inventory: InventoryService
  ) {}

  /** Correos únicos de quienes tienen hoy boletos válidos del evento. */
  async recipients(eventId: string): Promise<string[]> {
    const rows = await this.prisma.ticket.findMany({
      where: { eventId, status: { in: [TicketStatus.SOLD, TicketStatus.USED] } },
      select: { buyerEmail: true },
      distinct: ['buyerEmail'],
      take: ANNOUNCEMENT_MAX_RECIPIENTS * 2,
    });
    const set = new Set<string>();
    for (const r of rows) {
      const e = String(r.buyerEmail ?? '')
        .trim()
        .toLowerCase();
      if (isRealBuyerEmail(e)) set.add(e);
    }
    return [...set].slice(0, ANNOUNCEMENT_MAX_RECIPIENTS);
  }

  /**
   * Aviso por correo a los compradores (cambio de hora, puerta, recomendaciones).
   * Sin `send: true`, o con el candado cerrado, es solo la vista previa.
   */
  async announce(
    eventId: string,
    body: { subject?: unknown; message?: unknown; send?: unknown },
    actor: Actor
  ) {
    const subject = String(body.subject ?? '').trim();
    const message = String(body.message ?? '').trim();
    if (subject.length < 3 || subject.length > 120) {
      throw new BadRequestException('El asunto lleva entre 3 y 120 caracteres.');
    }
    if (message.length < 10 || message.length > 4000) {
      throw new BadRequestException('El mensaje lleva entre 10 y 4,000 caracteres.');
    }
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, title: true, slug: true },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');
    const to = await this.recipients(eventId);
    const preview = {
      eventTitle: event.title,
      subject: `${subject} · ${event.title}`,
      recipients: to.length,
      sample: to.slice(0, 5).map(maskRecipient),
    };
    const wantsSend = body.send === true;
    if (!wantsSend || !buyerEmailsEnabled()) {
      return {
        sent: false,
        reason: wantsSend ? ('SENDING_DISABLED' as const) : ('PREVIEW' as const),
        ...preview,
      };
    }
    if (!to.length) throw new ConflictException('Este evento no tiene compradores con correo.');

    const lock = await this.redis.acquireLock(
      `outreach:announce:${eventId}`,
      actor.userId,
      ANNOUNCEMENT_COOLDOWN_S
    );
    if (lock === 'TAKEN') {
      throw tooMany('Ya mandaste un aviso de este evento hace poco. Espera 10 minutos.');
    }

    const webUrl = (process.env.WEB_URL || '').replace(/\/$/, '');
    const eventUrl = webUrl ? `${webUrl}/events/${event.slug}` : null;
    for (const email of to) {
      await this.notifications.enqueueEmail({
        to: email,
        subject: preview.subject,
        template: 'event-announcement',
        data: { eventTitle: event.title, subject, message, eventUrl },
      });
    }
    await this.audit.log({
      action: 'event.announcement_sent',
      entityType: 'Event',
      entityId: eventId,
      userId: actor.userId,
      metadata: { subject, recipients: to.length },
    });
    this.logger.log(`Aviso del evento ${eventId} a ${to.length} compradores`);
    return { sent: true, ...preview };
  }

  /**
   * Cortesías por correo, sin pasar por la taquilla. Cada invitado recibe su orden de
   * cortesía (canal COURTESY, total 0) y el correo de boletos de siempre.
   */
  async courtesies(
    eventId: string,
    body: { offerId?: unknown; reason?: unknown; recipients?: unknown; send?: unknown },
    actor: Actor
  ) {
    const offerId = String(body.offerId ?? '');
    const reason =
      String(body.reason ?? '')
        .trim()
        .slice(0, 120) || 'Invitación';
    if (!Array.isArray(body.recipients) || body.recipients.length === 0) {
      throw new BadRequestException('Agrega al menos un invitado.');
    }
    if (body.recipients.length > COURTESY_MAX_RECIPIENTS) {
      throw new BadRequestException(`Máximo ${COURTESY_MAX_RECIPIENTS} invitados por envío.`);
    }
    const guests = body.recipients.map((raw, i) => {
      const r = (raw ?? {}) as { name?: unknown; email?: unknown; quantity?: unknown };
      const email = String(r.email ?? '')
        .trim()
        .toLowerCase();
      const name = String(r.name ?? '')
        .trim()
        .slice(0, 120);
      const quantity = Math.floor(Number(r.quantity ?? 1));
      if (!isRealBuyerEmail(email))
        throw new BadRequestException(`Invitado ${i + 1}: correo inválido.`);
      if (!name) throw new BadRequestException(`Invitado ${i + 1}: falta el nombre.`);
      if (!(quantity >= 1 && quantity <= COURTESY_MAX_QUANTITY)) {
        throw new BadRequestException(
          `Invitado ${i + 1}: de 1 a ${COURTESY_MAX_QUANTITY} boletos.`
        );
      }
      return { name, email, quantity };
    });
    const offer = await this.prisma.offer.findFirst({
      where: { id: offerId, eventId },
      select: { id: true, name: true },
    });
    if (!offer) throw new BadRequestException('Elige una zona de este evento.');

    const total = guests.reduce((s, g) => s + g.quantity, 0);
    const preview = {
      offer: offer.name,
      guests: guests.length,
      tickets: total,
      sample: guests
        .slice(0, 5)
        .map((g) => ({ name: g.name, email: maskRecipient(g.email), quantity: g.quantity })),
    };
    const wantsSend = body.send === true;
    if (!wantsSend || !buyerEmailsEnabled()) {
      return {
        sent: false,
        reason: wantsSend ? ('SENDING_DISABLED' as const) : ('PREVIEW' as const),
        ...preview,
      };
    }

    const results: Array<{ email: string; ok: boolean; publicId?: string; error?: string }> = [];
    for (const [i, g] of guests.entries()) {
      // La misma invitación repetida no crea otra orden (doble toque, reintento).
      const key = `courtesy:${eventId}:${offer.id}:${g.email}:${g.quantity}:${actor.userId}`;
      try {
        const holds = await this.inventory.createHold({
          eventId,
          offerId: offer.id,
          quantity: g.quantity,
          sessionId: `courtesy-${actor.userId}`,
          channel: SalesChannel.COURTESY,
          skipSessionLimit: true,
          idempotencyKey: `${key}:hold`,
        });
        const order = await this.orders.createOrder({
          eventId,
          offerId: offer.id,
          holdIds: holds.holds.map((h) => h.id),
          buyerName: g.name,
          buyerEmail: g.email,
          paymentMethod: 'COMP',
          channel: SalesChannel.COURTESY,
          isComp: true,
          compReason: reason,
          idempotencyKey: key,
          actorUserId: actor.userId,
          actorRole: actor.role,
          posOps: { courtesyBatch: true, invitedBy: actor.userId, row: i + 1 },
        });
        results.push({ email: maskRecipient(g.email), ok: true, publicId: order?.publicId });
      } catch (error) {
        results.push({
          email: maskRecipient(g.email),
          ok: false,
          error: error instanceof Error ? error.message : 'No se pudo emitir',
        });
      }
    }
    await this.audit.log({
      action: 'event.courtesies_issued',
      entityType: 'Event',
      entityId: eventId,
      userId: actor.userId,
      metadata: {
        offerId: offer.id,
        reason,
        ok: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
      },
    });
    return { sent: true, ...preview, results };
  }
}
