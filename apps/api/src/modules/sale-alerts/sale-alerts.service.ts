import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventStatus } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { isPublicCatalogEvent } from '../../common/event-visibility';
import { NotificationService } from '../notification/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { assertNotSample } from '../../common/sample-event';

export const SALE_ALERTS_LIMIT = 200;

/** Candado del correo: apagado salvo SALE_ALERT_EMAILS_ENABLED=true (Adam, 20-12-2026). */
export function saleAlertEmailsEnabled(): boolean {
  return process.env.SALE_ALERT_EMAILS_ENABLED === 'true';
}

/** La venta está abierta si ya pasó `salesStartAt` (o no hay) y no ha cerrado. */
export function saleIsOpen(
  e: { salesStartAt: Date | null; salesEndAt: Date | null; status: string },
  now = new Date()
): boolean {
  if (e.status === EventStatus.DRAFT || e.status === EventStatus.CANCELLED) return false;
  if (e.salesStartAt && e.salesStartAt > now) return false;
  if (e.salesEndAt && e.salesEndAt <= now) return false;
  return true;
}

/**
 * «Avísame cuando abra la venta». Se guarda en `SaleAlert`; el aviso por correo queda
 * apagado por omisión y push se conecta cuando existan Firebase y APNs.
 */
@Injectable()
export class SaleAlertsService {
  private readonly logger = new Logger(SaleAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService
  ) {}

  async list(userId: string) {
    const rows = await this.prisma.saleAlert.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: SALE_ALERTS_LIMIT,
      select: {
        eventId: true,
        createdAt: true,
        notifiedAt: true,
        event: {
          select: {
            id: true,
            slug: true,
            title: true,
            image: true,
            startsAt: true,
            timezone: true,
            salesStartAt: true,
            salesEndAt: true,
            status: true,
            metadata: true,
          },
        },
      },
    });
    return {
      items: rows
        .filter(
          (r) => r.event.status !== EventStatus.DRAFT && isPublicCatalogEvent(r.event.metadata)
        )
        .map((r) => ({
          eventId: r.eventId,
          createdAt: r.createdAt,
          notifiedAt: r.notifiedAt,
          saleOpen: saleIsOpen(r.event),
          event: {
            id: r.event.id,
            slug: r.event.slug,
            title: r.event.title,
            image: r.event.image,
            startsAt: r.event.startsAt,
            timezone: r.event.timezone,
            salesStartAt: r.event.salesStartAt,
          },
        })),
    };
  }

  async add(userId: string, eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: String(eventId ?? '') },
      select: { id: true, status: true, metadata: true, salesStartAt: true, salesEndAt: true },
    });
    if (!event || event.status === EventStatus.DRAFT || !isPublicCatalogEvent(event.metadata)) {
      throw new NotFoundException('Evento no encontrado');
    }
    if (event.status === EventStatus.CANCELLED) {
      throw new BadRequestException('Este evento se canceló.');
    }
    if (saleIsOpen(event)) {
      return { ok: true, eventId: event.id, alert: false, saleOpen: true };
    }
    const count = await this.prisma.saleAlert.count({ where: { userId } });
    if (count >= SALE_ALERTS_LIMIT) {
      const exists = await this.prisma.saleAlert.findUnique({
        where: { userId_eventId: { userId, eventId: event.id } },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Tienes demasiados avisos. Quita alguno.');
    }
    await this.prisma.saleAlert.upsert({
      where: { userId_eventId: { userId, eventId: event.id } },
      create: { userId, eventId: event.id },
      update: { notifiedAt: null },
    });
    return {
      ok: true,
      eventId: event.id,
      alert: true,
      saleOpen: false,
      salesStartAt: event.salesStartAt,
    };
  }

  async remove(userId: string, eventId: string) {
    await this.prisma.saleAlert.deleteMany({ where: { userId, eventId } });
    return { ok: true, eventId, alert: false };
  }

  /** Para el panel: cuántos esperan y si el correo está activo. */
  async audience(eventId: string) {
    const waiting = await this.prisma.saleAlert.count({ where: { eventId, notifiedAt: null } });
    return { waiting, sendingEnabled: saleAlertEmailsEnabled() };
  }

  /**
   * Avisar a quienes esperan. Solo con la venta abierta y, por correo, solo con el candado
   * encendido y `send: true`; si no, regresa la vista previa sin tocar nada. Cada persona
   * recibe un solo aviso: `notifiedAt` se marca en el mismo paso.
   */
  async notify(
    eventId: string,
    body: { send?: boolean },
    actor: { userId: string },
    now = new Date()
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        slug: true,
        status: true,
        salesStartAt: true,
        salesEndAt: true,
        esMuestra: true,
      },
    });
    if (!event) throw new NotFoundException('Evento no encontrado');
    assertNotSample(event, 'notice');
    const waiting = await this.prisma.saleAlert.findMany({
      where: { eventId, notifiedAt: null },
      select: { id: true, user: { select: { email: true, active: true } } },
      take: 5000,
    });
    const reachable = waiting.filter((w) => w.user.active && isRealBuyerEmail(w.user.email));
    const preview = {
      eventTitle: event.title,
      waiting: waiting.length,
      reachable: reachable.length,
    };
    if (!saleIsOpen(event, now))
      return { sent: false, reason: 'SALE_NOT_OPEN' as const, ...preview };
    if (body?.send !== true || !saleAlertEmailsEnabled()) {
      return {
        sent: false,
        reason: body?.send === true ? ('SENDING_DISABLED' as const) : ('PREVIEW' as const),
        ...preview,
      };
    }
    const webUrl = (process.env.WEB_URL || '').replace(/\/$/, '');
    const eventUrl = webUrl ? `${webUrl}/events/${event.slug}` : null;
    let sent = 0;
    for (const w of reachable) {
      // Marca primero y solo si sigue pendiente: dos clics seguidos no mandan dos correos.
      const claimed = await this.prisma.saleAlert.updateMany({
        where: { id: w.id, notifiedAt: null },
        data: { notifiedAt: now },
      });
      if (!claimed.count) continue;
      await this.notifications.enqueueEmail({
        to: w.user.email,
        subject: `Ya abrió la venta · ${event.title}`,
        template: 'event-announcement',
        data: {
          eventTitle: event.title,
          subject: 'Ya abrió la venta',
          message: `Pediste que te avisáramos: ya puedes comprar tus boletos para ${event.title}.`,
          eventUrl,
        },
      });
      sent += 1;
    }
    await this.audit.log({
      action: 'event.sale_alerts_sent',
      entityType: 'Event',
      entityId: eventId,
      userId: actor.userId,
      metadata: { sent },
    });
    this.logger.log(`Avisos de venta del evento ${eventId}: ${sent}`);
    return { sent: true, delivered: sent, ...preview };
  }
}
