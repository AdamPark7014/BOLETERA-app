import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  NotificationOutboxService,
  OUTBOX_LEASE_MS,
} from '../notification/notification-outbox.service';
import { NotificationService } from '../notification/notification.service';

/** Ventana de «faltan unas 24 h»: de 23 a 25 horas antes del inicio. */
export const REMINDER_WINDOW_FROM_MS = 23 * 60 * 60 * 1000;
export const REMINDER_WINDOW_TO_MS = 25 * 60 * 60 * 1000;
/** Eventos por pasada y órdenes por evento: tope para que una pasada nunca se eternice. */
const MAX_EVENTS = 100;
const MAX_ORDERS_PER_EVENT = 5000;

export type EventRemindersResult = {
  /** Eventos dentro de la ventana. */
  events: number;
  /** Órdenes COMPLETED revisadas. */
  orders: number;
  /** Recordatorios que llegaron a la cola en esta pasada. */
  queued: number;
  /** Recordatorios que no se pudieron encolar: quedan en el buzón para el siguiente reintento. */
  pending: number;
};

/**
 * Recordatorio de evento, una sola vez por comprador.
 *
 * Antes `enqueueEventReminder` encolaba con `delay` fijo de 24 h: el aviso salía
 * 24 h DESPUÉS de pedirlo (y nadie lo pedía). Ahora el worker llama a esto cada
 * 10 minutos y se avisa a quien tiene un evento que empieza en 23–25 horas.
 *
 * Idempotencia: cada recordatorio es una fila del buzón con llave única
 * `reminder:<orderId>`. Una segunda pasada (o dos réplicas a la vez) encuentra la
 * llave y no avisa de nuevo. Un comprador con varias órdenes en el mismo evento
 * recibe UN recordatorio: la llave usa su orden más antigua, y el procesador de
 * avisos junta las demás.
 */
@Injectable()
export class EventRemindersService {
  private readonly logger = new Logger(EventRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: NotificationOutboxService,
    private readonly notifications: NotificationService
  ) {}

  async run(now: Date = new Date()): Promise<EventRemindersResult> {
    const result: EventRemindersResult = { events: 0, orders: 0, queued: 0, pending: 0 };

    const events = await this.prisma.event.findMany({
      where: {
        // La muestra no manda correos.
        esMuestra: false,
        status: { in: ['SCHEDULED', 'RESCHEDULED'] },
        startsAt: {
          gte: new Date(now.getTime() + REMINDER_WINDOW_FROM_MS),
          lte: new Date(now.getTime() + REMINDER_WINDOW_TO_MS),
        },
      },
      select: { id: true, title: true, organizationId: true },
      orderBy: { startsAt: 'asc' },
      take: MAX_EVENTS,
    });
    result.events = events.length;

    for (const event of events) {
      const orders = await this.prisma.order.findMany({
        where: { eventId: event.id, status: 'COMPLETED' },
        select: { id: true, userId: true, buyerEmail: true },
        orderBy: { createdAt: 'asc' },
        take: MAX_ORDERS_PER_EVENT,
      });
      result.orders += orders.length;

      // Una por comprador: la orden más antigua de cada correo da la llave.
      const byBuyer = new Map<string, (typeof orders)[number]>();
      for (const order of orders) {
        const email = order.buyerEmail?.trim().toLowerCase();
        if (!email || byBuyer.has(email)) continue;
        byBuyer.set(email, order);
      }

      for (const order of byBuyer.values()) {
        try {
          const outcome = await this.remind(event, order, now);
          if (outcome === 'queued') result.queued++;
          else if (outcome === 'pending') result.pending++;
        } catch (error) {
          // Un comprador con problemas no frena al resto; la llave no se creó, se reintenta en la siguiente pasada.
          this.logger.warn(
            `Recordatorio de la orden ${order.id} no se pudo preparar: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      }
    }

    if (result.queued || result.pending) {
      this.logger.log(
        `Recordatorios: ${result.queued} a la cola, ${result.pending} en el buzón (${result.events} eventos)`
      );
    }
    return result;
  }

  private async remind(
    event: { id: string; title: string; organizationId: string },
    order: { id: string; userId: string; buyerEmail: string },
    now: Date
  ): Promise<'queued' | 'pending' | 'already'> {
    const payload = {
      type: 'event.reminder' as const,
      eventId: event.id,
      userId: order.userId,
      email: order.buyerEmail,
      eventTitle: event.title,
    };

    // La fila nace con un arriendo corto: el reenvío del buzón no la toma mientras
    // esta pasada intenta encolarla (evita un doble envío entre las dos vías).
    const saved = await this.outbox.save({
      kind: 'event.reminder',
      dedupeKey: `reminder:${order.id}`,
      orderId: order.id,
      organizationId: event.organizationId,
      payload,
      nextAttemptAt: new Date(now.getTime() + OUTBOX_LEASE_MS),
    });
    if (!saved.created || !saved.id) return 'already';

    try {
      await this.notifications.dispatchStored(payload);
    } catch {
      // Sigue PENDING: el buzón la reintenta con retroceso cuando venza el arriendo.
      return 'pending';
    }
    await this.outbox.markSent(saved.id);
    return 'queued';
  }
}
