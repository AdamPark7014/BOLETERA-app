import { InjectQueue } from '@nestjs/bull';
import type { OnModuleInit } from '@nestjs/common';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import type { Queue, JobOptions } from 'bull';
import { NotificationOutboxService, shortError } from './notification-outbox.service';
import { withTimeout } from './with-timeout';

export const NOTIFICATION_QUEUE = 'notifications';

/**
 * Trabajos de la cola de notificaciones.
 *
 * `accessToken` viaja en el job (no en la base) porque de la orden solo se
 * guarda su SHA-256: el texto plano existe únicamente en el instante de crearla
 * y en el correo que lo entrega. Es la credencial que permite al comprador
 * invitado —el que compró sin cuenta— abrir sus boletos; sin ella, el correo de
 * confirmación es un callejón sin salida.
 */
export type NotificationJob =
  | {
      type: 'order.confirmation';
      orderId: string;
      email: string;
      buyerName: string;
      /** Credencial de acceso del comprador invitado. Opcional: ver arriba. */
      accessToken?: string;
    }
  | { type: 'ticket.pdf'; orderId: string; email: string; accessToken?: string }
  | { type: 'payment.pending'; orderId: string; email?: string; accessToken?: string }
  | { type: 'payment.received'; orderId: string; email?: string; accessToken?: string }
  | { type: 'fraud.alert'; orderId: string; score: number; severity: string }
  /** Se cobró y no hay boleto: el dinero está por devolver (todavía no sale). */
  | {
      type: 'order.pending_refund';
      orderId: string;
      email: string;
      amount: number;
      currency: string;
    }
  | {
      type: 'refund.notification';
      orderId: string;
      email: string;
      amount: number;
      reason?: string;
      partial?: boolean;
    }
  /** Difusión: abre un job por cada orden afectada del evento. */
  | { type: 'event.cancelled'; eventId: string; reason?: string }
  /** Aviso de cancelación para una orden concreta (lo genera el anterior). */
  | { type: 'order.event_cancelled'; orderId: string; reason?: string }
  /** Difusión de un cambio de fecha; `previousStartsAt` es la fecha que tenía (ISO). */
  | { type: 'event.rescheduled'; eventId: string; previousStartsAt: string; reason?: string }
  | {
      type: 'order.event_rescheduled';
      orderId: string;
      previousStartsAt: string;
      reason?: string;
    }
  | { type: 'resale.alert'; listingId: string; buyerEmail: string; eventTitle: string }
  | {
      type: 'payout.ready';
      organizationId: string;
      amount: number;
      email: string;
      /** Moneda de la liquidación. Sin ella el correo asume MXN (lo de antes). */
      currency?: string;
    }
  | { type: 'event.reminder'; eventId: string; userId: string; email: string; eventTitle: string }
  | {
      type: 'generic.email';
      to: string;
      subject: string;
      template: string;
      data: Record<string, unknown>;
    };

/**
 * Opciones por defecto de todos los avisos.
 *
 * - `attempts` + retroceso exponencial: un SMTP que rechaza por límite de tasa
 *   o un DNS que tarda se recuperan solos (15 s, 30 s, 1 min, 2 min, 4 min).
 * - `removeOnFail: false` es deliberado: un correo que no salió tiene que
 *   quedar en la cola de fallidos, donde `getQueueStats()` lo cuenta y
 *   `retryFailedJobs()` lo puede reintentar. Borrarlo es perder el aviso en
 *   silencio, que es exactamente lo que no queremos.
 * - `removeOnComplete: 200` conserva los últimos envíos para poder auditar
 *   "¿se mandó o no?" sin dejar que la cola crezca sin límite.
 */
const DEFAULT_JOB_OPTIONS: JobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 15_000 },
  removeOnComplete: 200,
  removeOnFail: false,
};

function jobOptions(overrides: JobOptions = {}): JobOptions {
  return { ...DEFAULT_JOB_OPTIONS, ...overrides };
}

/**
 * Avisos que NO pueden perderse si la cola no responde: confirman dinero (compra,
 * pago, reembolso, liquidación) o una decisión del organizador (evento
 * cancelado). Si encolarlos falla, se guardan en el buzón (`NotificationOutbox`)
 * y el worker los reencola. El resto (alerta de fraude, correos genéricos con
 * enlaces que vencen) conserva su comportamiento: fallar a la vista de quien llama.
 */
const OUTBOX_KINDS: ReadonlySet<NotificationJob['type']> = new Set([
  'order.confirmation',
  'ticket.pdf',
  'payment.pending',
  'payment.received',
  'refund.notification',
  'event.cancelled',
  'event.rescheduled',
  'payout.ready',
  'event.reminder',
]);

/** Opciones con las que se encola cada tipo de aviso, también al reencolar desde el buzón. */
export function jobOptionsFor(type: NotificationJob['type']): JobOptions {
  switch (type) {
    case 'ticket.pdf':
      return jobOptions({ delay: 5000 });
    case 'event.cancelled':
    case 'event.rescheduled':
      return jobOptions({ attempts: 3 });
    case 'event.reminder':
      return jobOptions({ attempts: 3 });
    case 'fraud.alert':
      return jobOptions({ priority: 1 });
    default:
      return jobOptions();
  }
}

/**
 * Plazo para que la cola acepte un aviso. Con Redis caído `queue.add` tardaba ~30 s
 * en fallar: un webhook de pago no puede esperar eso para enterarse de que debe
 * usar el buzón.
 */
export const ENQUEUE_TIMEOUT_MS = 3000;

/** A quién pertenece el aviso, para guardarlo en el buzón con su organización. */
export type OutboxOwner = { orderId?: string | null; organizationId?: string | null };

/** Conteos de la cola de Bull, o el motivo por el que no se pudieron leer. */
export type QueueSnapshot =
  | {
      available: true;
      waiting: number;
      active: number;
      completed: number;
      failed: number;
      delayed: number;
    }
  | { available: false; reason: string };

/** Resultado de una pasada del buzón. */
export type OutboxDrainResult = { claimed: number; sent: number; retry: number; failed: number };

@Injectable()
export class NotificationService implements OnModuleInit {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectQueue(NOTIFICATION_QUEUE) private readonly queue: Queue,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly outbox: NotificationOutboxService
  ) {}

  /**
   * Bull deja que los errores de su worker suban como rechazos sin capturar.
   *
   * Con `enableOfflineQueue: false` —necesario para que encolar falle rápido en
   * vez de secuestrar la petición de compra— el worker sondea Redis y cada
   * sondeo falla mientras esté caído. Sin este manejador, el primero de esos
   * rechazos tumba el proceso entero: el API se moría a los pocos segundos de
   * arrancar sin Redis.
   *
   * Con él, la cola queda inservible pero el API sigue vendiendo. Los avisos se
   * pierden y se registran; la venta, que es lo que no se puede perder, no.
   */
  onModuleInit(): void {
    this.queue.on('error', (error: Error) => {
      const message = error?.message ?? String(error);
      if (message === this.lastQueueError) return; // no inundar el log
      this.lastQueueError = message;
      this.logger.error(
        `Cola de notificaciones no disponible (${message}). ` +
          'Las compras siguen funcionando; los avisos quedan sin enviar.'
      );
    });
  }

  /** Último error de cola registrado, para no repetir la misma línea sin fin. */
  private lastQueueError: string | null = null;

  // ==================== ORDER NOTIFICATIONS ====================

  /**
   * Confirmación de compra.
   *
   * El cuarto parámetro es aditivo a propósito: `admin.service` sigue llamando
   * con tres argumentos. Cuando llega `accessToken`, el correo enlaza a
   * `{WEB_URL}/orders/{publicId}?t=…` y el comprador sin cuenta puede abrir sus
   * boletos; cuando no llega, el procesador emite una credencial nueva (ver
   * `notification.processor.ts`).
   */
  async enqueueOrderConfirmation(
    orderId: string,
    email: string,
    buyerName: string,
    options?: { accessToken?: string }
  ) {
    const where = await this.add({
      type: 'order.confirmation',
      orderId,
      email,
      buyerName,
      accessToken: options?.accessToken,
    });
    this.logger.log(
      `Queued order confirmation for ${orderId}${options?.accessToken ? ' (con credencial de acceso)' : ''}${where === 'outbox' ? ' [en el buzón]' : ''}`
    );
  }

  async enqueueTicketPDF(orderId: string, email: string, options?: { accessToken?: string }) {
    await this.add({
      type: 'ticket.pdf',
      orderId,
      email,
      accessToken: options?.accessToken,
    });
    this.logger.log(`Queued ticket PDF generation for ${orderId}`);
  }

  /**
   * Aviso de pago pendiente (OXXO/SPEI): referencia y fecha límite real.
   *
   * El procesador lee la referencia y el vencimiento del `PaymentIntent`, así
   * que quien dispara esto solo necesita el id de la orden. Falta el disparador
   * en el flujo de creación de órdenes diferidas (ver entrega).
   */
  async enqueuePaymentPending(orderId: string, email?: string, options?: { accessToken?: string }) {
    await this.add({
      type: 'payment.pending',
      orderId,
      email,
      accessToken: options?.accessToken,
    });
    this.logger.log(`Queued pending-payment notice for ${orderId}`);
  }

  /** Acuse de pago recibido. */
  async enqueuePaymentReceived(
    orderId: string,
    email?: string,
    options?: { accessToken?: string }
  ) {
    await this.add({
      type: 'payment.received',
      orderId,
      email,
      accessToken: options?.accessToken,
    });
    this.logger.log(`Queued payment-received notice for ${orderId}`);
  }

  // ==================== FRAUD NOTIFICATIONS ====================

  async enqueueFraudAlert(orderId: string, score: number, severity: string) {
    await this.add({ type: 'fraud.alert', orderId, score, severity });
    this.logger.warn(`Queued fraud alert for ${orderId} (score: ${score}, severity: ${severity})`);
  }

  // ==================== REFUND NOTIFICATIONS ====================

  async enqueuePendingRefund(orderId: string, email: string, amount: number, currency: string) {
    await this.add({ type: 'order.pending_refund', orderId, email, amount, currency });
    this.logger.log(`Queued pending-refund notice for ${orderId}`);
  }

  async enqueueRefundNotification(
    orderId: string,
    email: string,
    amount: number,
    options?: { reason?: string; partial?: boolean }
  ) {
    await this.add({
      type: 'refund.notification',
      orderId,
      email,
      amount,
      reason: options?.reason,
      partial: options?.partial,
    });
    this.logger.log(`Queued refund notification for ${orderId}`);
  }

  // ==================== EVENT CANCELLATION ====================

  /**
   * Cancelación de evento: un solo job de difusión que abre uno por orden.
   *
   * Se hace en dos etapas para que el reintento de un correo no reenvíe el
   * aviso a todo el aforo. Falta el disparador en el módulo de eventos (ver
   * entrega).
   */
  async enqueueEventCancelled(eventId: string, reason?: string) {
    await this.add({ type: 'event.cancelled', eventId, reason });
    this.logger.warn(`Queued cancellation broadcast for event ${eventId}`);
  }

  /** Cambio de fecha: el boleto sigue valiendo. No es una cancelación y no lleva su correo. */
  async enqueueEventRescheduled(eventId: string, previousStartsAt: Date, reason?: string) {
    await this.add({
      type: 'event.rescheduled',
      eventId,
      previousStartsAt: previousStartsAt.toISOString(),
      reason,
    });
    this.logger.warn(`Queued reschedule broadcast for event ${eventId}`);
  }

  // ==================== RESALE NOTIFICATIONS ====================

  async enqueueResaleAlert(listingId: string, buyerEmail: string, eventTitle: string) {
    await this.add({ type: 'resale.alert', listingId, buyerEmail, eventTitle });
    this.logger.log(`Queued resale alert for ${listingId}`);
  }

  // ==================== PAYOUT NOTIFICATIONS ====================

  async enqueuePayoutReady(
    organizationId: string,
    amount: number,
    email: string,
    options?: { currency?: string }
  ) {
    await this.add(
      {
        type: 'payout.ready',
        organizationId,
        amount,
        email,
        ...(options?.currency ? { currency: options.currency } : {}),
      },
      { organizationId }
    );
    this.logger.log(`Queued payout notification for org ${organizationId}`);
  }

  // ==================== EVENT REMINDERS ====================

  /**
   * Recordatorio del evento. Ya NO lleva `delay` de 24 h: quien lo dispara es el
   * proceso `event-reminders`, que lo llama cuando faltan unas 24 h (y una sola
   * vez por orden). Con el retraso fijo de antes, el aviso salía 24 h después de
   * pedirlo, que es la hora a la que el evento ya empezó.
   */
  async enqueueEventReminder(eventId: string, userId: string, email: string, eventTitle: string) {
    await this.add({ type: 'event.reminder', eventId, userId, email, eventTitle });
    this.logger.log(`Queued event reminder for ${eventId}`);
  }

  async enqueueEmail(payload: {
    to: string;
    subject: string;
    template: string;
    data: Record<string, unknown>;
  }) {
    await this.queue.add(
      'dispatch',
      {
        type: 'generic.email',
        to: payload.to,
        subject: payload.subject,
        template: payload.template,
        data: payload.data,
      } satisfies NotificationJob,
      jobOptions()
    );
    this.logger.log(`Queued generic email to ${payload.to} (${payload.template})`);
  }

  /**
   * Correo de algo que YA quedó hecho (p. ej. una transferencia creada): si la cola no responde se guarda en el
   * buzón y se reenvía, en vez de fallar y hacer creer a la persona que su acción no se realizó.
   */
  async enqueueDurableEmail(
    payload: { to: string; subject: string; template: string; data: Record<string, unknown> },
    owner: OutboxOwner = {}
  ): Promise<'queued' | 'outbox'> {
    const job = { type: 'generic.email', ...payload } satisfies NotificationJob;
    try {
      await this.enqueue(job);
      return 'queued';
    } catch (error) {
      return this.saveInOutbox(job, owner, error);
    }
  }

  // ==================== BUZÓN (OUTBOX) ====================

  /**
   * Encola un aviso. Si la cola no responde y el aviso es de los que no pueden
   * perderse (`OUTBOX_KINDS`), queda en el buzón y NO lanza: la compra, el cobro
   * o el reembolso que lo disparó ya ocurrió y no se puede deshacer por un
   * Redis caído. Si tampoco se puede guardar en el buzón (la base está caída),
   * sí se relanza el error original: no hay dónde dejarlo.
   *
   * Devuelve dónde quedó el aviso.
   */
  private async add(
    payload: NotificationJob,
    owner: OutboxOwner = {}
  ): Promise<'queued' | 'outbox' | 'skipped'> {
    if (await this.isSampleNotice(payload)) {
      this.logger.log(`Aviso ${payload.type} de un evento de muestra: no se manda`);
      return 'skipped';
    }
    try {
      await this.enqueue(payload);
      return 'queued';
    } catch (error) {
      if (!OUTBOX_KINDS.has(payload.type)) throw error;
      return this.saveInOutbox(payload, owner, error);
    }
  }

  /**
   * Evento de muestra (common/sample-event): ni confirmación ni avisos. Se mira en la base por la orden o el evento del
   * aviso, así que cubre a quien lo pida. Si la consulta falla, el aviso sigue su camino de siempre.
   */
  private async isSampleNotice(payload: NotificationJob): Promise<boolean> {
    try {
      if ('eventId' in payload && payload.eventId) {
        const where = { id: payload.eventId, esMuestra: true };
        return (await this.prisma.event.count({ where })) > 0;
      }
      if ('orderId' in payload && payload.orderId) {
        const where = { id: payload.orderId, event: { esMuestra: true } };
        return (await this.prisma.order.count({ where })) > 0;
      }
    } catch {
      return false;
    }
    return false;
  }

  private async saveInOutbox(
    payload: NotificationJob,
    owner: OutboxOwner,
    cause: unknown
  ): Promise<'outbox'> {
    try {
      const orderId = owner.orderId ?? ('orderId' in payload ? payload.orderId : null);
      await this.outbox.save({
        kind: payload.type,
        payload: payload as unknown as Record<string, unknown>,
        orderId,
        organizationId: await this.resolveOrganization(payload, owner),
        error: cause,
      });
    } catch (saveError) {
      this.logger.error(
        `Aviso ${payload.type} perdido: la cola falló (${shortError(cause)}) y tampoco se pudo ` +
          `guardar en el buzón (${shortError(saveError)}).`
      );
      throw cause;
    }
    this.logger.warn(
      `Cola de avisos no disponible (${shortError(cause)}): ${payload.type} guardado en el buzón para reintento.`
    );
    return 'outbox';
  }

  /** Organización dueña del aviso, para que el buzón se pueda ver por organización. Mejor esfuerzo. */
  private async resolveOrganization(
    payload: NotificationJob,
    owner: OutboxOwner
  ): Promise<string | null> {
    if (owner.organizationId) return owner.organizationId;
    if ('organizationId' in payload && payload.organizationId) return payload.organizationId;
    try {
      if ('orderId' in payload && payload.orderId) {
        const order = await this.prisma.order.findUnique({
          where: { id: payload.orderId },
          select: { organizationId: true },
        });
        return order?.organizationId ?? null;
      }
      if ('eventId' in payload && payload.eventId) {
        const event = await this.prisma.event.findUnique({
          where: { id: payload.eventId },
          select: { organizationId: true },
        });
        return event?.organizationId ?? null;
      }
    } catch {
      // Sin organización el aviso igual se reintenta; solo se ve en la vista de plataforma.
    }
    return null;
  }

  /**
   * Encola un aviso ya guardado (buzón, recordatorios). Lanza si la cola falla:
   * quien llama decide si reintenta o lo deja para la siguiente pasada.
   */
  async dispatchStored(payload: NotificationJob): Promise<void> {
    await this.enqueue(payload);
  }

  /** `queue.add` acotado en el tiempo (ver `ENQUEUE_TIMEOUT_MS`). */
  private enqueue(payload: NotificationJob): Promise<unknown> {
    return withTimeout(
      this.queue.add('dispatch', payload, jobOptionsFor(payload.type)),
      ENQUEUE_TIMEOUT_MS
    );
  }

  /**
   * Una pasada del buzón: reencola los avisos vencidos, de uno en uno.
   *
   * Cada aviso se reclama con una transición condicionada, así que varias
   * réplicas del worker no mandan el mismo. A la primera falla se corta la
   * pasada: con la cola caída, seguir solo gastaría intentos de todo el lote.
   */
  async drainOutbox(limit = 50): Promise<OutboxDrainResult> {
    const result: OutboxDrainResult = { claimed: 0, sent: 0, retry: 0, failed: 0 };

    for (let i = 0; i < limit; i++) {
      const row = await this.outbox.claimNext();
      if (!row) break;
      result.claimed++;

      try {
        const payload = row.payload as unknown as NotificationJob;
        if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') {
          throw new Error('El aviso guardado no tiene un formato válido');
        }
        await this.dispatchStored(payload);
        await this.outbox.markSent(row.id);
        result.sent++;
      } catch (error) {
        const exhausted = await this.outbox.markAttemptFailed(row.id, row.attempts, error);
        if (exhausted) result.failed++;
        else result.retry++;
        break;
      }
    }

    if (result.claimed) {
      this.logger.log(
        `Buzón de avisos: ${result.sent} reenviados, ${result.retry} a reintento, ${result.failed} agotados`
      );
    }
    return result;
  }

  // ==================== QUEUE MANAGEMENT ====================

  async getQueueStats() {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      this.queue.getWaitingCount(),
      this.queue.getActiveCount(),
      this.queue.getCompletedCount(),
      this.queue.getFailedCount(),
      this.queue.getDelayedCount(),
    ]);

    return { waiting, active, completed, failed, delayed };
  }

  /**
   * Conteos de la cola para la pantalla de Automatizaciones. Con Redis caído los
   * contadores de Bull se quedan esperando; aquí se acota el tiempo y se dice
   * «no disponible» en vez de colgar la pantalla.
   */
  async getQueueSnapshot(timeoutMs = 2500): Promise<QueueSnapshot> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const stats = await Promise.race([
        this.getQueueStats(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Redis no respondió a tiempo')), timeoutMs);
        }),
      ]);
      return { available: true, ...stats };
    } catch (error) {
      return { available: false, reason: shortError(error) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Reintenta los avisos fallidos. Es una acción manual de operación, así que
   * se reintentan todos: antes se filtraba por `attemptsMade < 3` y, como los
   * jobs agotan 5 intentos antes de fallar, el filtro no reintentaba nunca nada.
   *
   * Con `organizationId` solo se reintentan los de esa organización (los de su
   * orden, su evento o su liquidación): la cola es compartida y un administrador
   * de una organización no debe mover los avisos de otra.
   */
  async retryFailedJobs(scope: { organizationId?: string | null } = {}) {
    const all = await this.queue.getFailed(0, -1);
    const failed = scope.organizationId ? await this.failedJobsOf(all, scope.organizationId) : all;
    let retried = 0;

    for (const job of failed) {
      try {
        await job.retry();
        retried++;
      } catch (error) {
        this.logger.warn(
          `No se pudo reintentar el job ${job.id}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }

    this.logger.log(`Retried ${retried} failed jobs`);
    return { retried };
  }

  /** Filtra los jobs fallidos que pertenecen a la organización (por orden, evento o liquidación). */
  private async failedJobsOf<T extends { data?: unknown }>(
    jobs: T[],
    organizationId: string
  ): Promise<T[]> {
    const orderIds = new Set<string>();
    const eventIds = new Set<string>();
    for (const job of jobs) {
      const data = (job.data ?? {}) as { orderId?: unknown; eventId?: unknown };
      if (typeof data.orderId === 'string') orderIds.add(data.orderId);
      if (typeof data.eventId === 'string') eventIds.add(data.eventId);
    }

    const [orders, events] = await Promise.all([
      orderIds.size
        ? this.prisma.order.findMany({
            where: { id: { in: [...orderIds] }, organizationId },
            select: { id: true },
          })
        : [],
      eventIds.size
        ? this.prisma.event.findMany({
            where: { id: { in: [...eventIds] }, organizationId },
            select: { id: true },
          })
        : [],
    ]);
    const ownOrders = new Set(orders.map((o) => o.id));
    const ownEvents = new Set(events.map((e) => e.id));

    return jobs.filter((job) => {
      const data = (job.data ?? {}) as {
        orderId?: unknown;
        eventId?: unknown;
        organizationId?: unknown;
      };
      return (
        data.organizationId === organizationId ||
        (typeof data.orderId === 'string' && ownOrders.has(data.orderId)) ||
        (typeof data.eventId === 'string' && ownEvents.has(data.eventId))
      );
    });
  }
  async clearQueue() {
    await this.queue.empty();
    this.logger.log('Queue cleared');
  }
}
