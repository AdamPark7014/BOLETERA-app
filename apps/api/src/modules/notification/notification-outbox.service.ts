import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { NotificationOutbox } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Buzón de avisos (outbox).
 *
 * La cola de Bull vive en Redis. Si Redis no responde en el instante en que se
 * cobra una orden, el correo de confirmación NO puede perderse ni tumbar el
 * webhook: la intención se guarda aquí, en la misma base que la orden, y el
 * worker la reencola con retroceso (`drain-notification-outbox`).
 *
 * También guarda marcas de «ya se avisó» con llave única (`reminder:<orderId>`).
 *
 * Reglas:
 *  - el payload es el MÍNIMO para reencolar y nunca lleva credenciales de acceso
 *    (el procesador emite una nueva si falta);
 *  - los errores guardados no llevan datos personales (se limpian aquí);
 *  - reclamar una fila es una transición condicionada: dos réplicas del worker no
 *    reencolan el mismo aviso.
 */

/** Intentos antes de rendirse y dejar el aviso en FAILED (reintento manual). */
export const OUTBOX_MAX_ATTEMPTS = 8;
/** Mientras un aviso está reclamado nadie más lo toma; si el worker muere, se libera solo. */
export const OUTBOX_LEASE_MS = 2 * 60 * 1000;
const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_CAP_MS = 30 * 60 * 1000;
const MAX_ERROR_LENGTH = 200;

/** 30 s, 1 min, 2 min, 4 min… con tope de 30 min. `attempts` ya incluye el intento que falló. */
export function outboxBackoffMs(attempts: number): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** exponent);
}

/** Texto de error apto para guardarse: sin correos ni cifras largas, una línea, con tope. */
export function shortError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Error desconocido');
  const clean = raw
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[correo]')
    .replace(/\d{7,}/g, '[n]')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > MAX_ERROR_LENGTH ? `${clean.slice(0, MAX_ERROR_LENGTH - 1)}…` : clean;
}

/** Quita las credenciales que nunca deben quedar en la base. */
export function withoutSecrets<T extends Record<string, unknown>>(
  payload: T
): Omit<T, 'accessToken'> {
  const { accessToken: _accessToken, ...rest } = payload;
  void _accessToken;
  return rest;
}

export type OutboxSaveInput = {
  kind: string;
  payload: Record<string, unknown>;
  orderId?: string | null;
  organizationId?: string | null;
  /** Llave única: si ya existe, no se crea otra fila. */
  dedupeKey?: string;
  /** Por qué se guarda (el error de la cola). */
  error?: unknown;
  nextAttemptAt?: Date;
};

export type OutboxScope = { organizationId?: string | null };

export type OutboxStats = { pending: number; failed: number; sent24h: number };

@Injectable()
export class NotificationOutboxService {
  private readonly logger = new Logger(NotificationOutboxService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Guarda un aviso para reintentarlo. `created: false` = ya existía esa llave:
   * quien llama no debe contarlo como nuevo.
   */
  async save(input: OutboxSaveInput): Promise<{ id: string | null; created: boolean }> {
    try {
      const row = await this.prisma.notificationOutbox.create({
        data: {
          kind: input.kind,
          dedupeKey: input.dedupeKey ?? null,
          orderId: input.orderId ?? null,
          organizationId: input.organizationId ?? null,
          payload: withoutSecrets(input.payload) as Prisma.InputJsonValue,
          // Si se guarda porque la cola falló, ese fue el intento 1: el siguiente
          // espera el primer retroceso en vez de reintentar al instante.
          attempts: input.error === undefined ? 0 : 1,
          nextAttemptAt:
            input.nextAttemptAt ??
            (input.error === undefined ? new Date() : new Date(Date.now() + outboxBackoffMs(1))),
          lastError: input.error === undefined ? null : shortError(input.error),
        },
        select: { id: true },
      });
      return { id: row.id, created: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { id: null, created: false };
      }
      throw error;
    }
  }

  /**
   * Reclama el siguiente aviso vencido. Transición condicionada: si otra réplica
   * se lo llevó primero, se intenta con el siguiente. Devuelve `null` si no hay.
   */
  async claimNext(now: Date = new Date()): Promise<NotificationOutbox | null> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = await this.prisma.notificationOutbox.findFirst({
        where: { status: 'PENDING', nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
      });
      if (!row) return null;

      const claimed = await this.prisma.notificationOutbox.updateMany({
        where: { id: row.id, status: 'PENDING', nextAttemptAt: row.nextAttemptAt },
        data: {
          attempts: { increment: 1 },
          nextAttemptAt: new Date(now.getTime() + OUTBOX_LEASE_MS),
        },
      });
      if (claimed.count === 1) return { ...row, attempts: row.attempts + 1 };
    }
    return null;
  }

  async markSent(id: string, now: Date = new Date()): Promise<void> {
    await this.prisma.notificationOutbox.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'SENT', sentAt: now, lastError: null },
    });
  }

  /**
   * Un reintento falló. Devuelve `true` si agotó sus intentos y quedó en FAILED
   * (a la espera del reintento manual desde la pantalla).
   */
  async markAttemptFailed(
    id: string,
    attempts: number,
    error: unknown,
    now: Date = new Date()
  ): Promise<boolean> {
    const exhausted = attempts >= OUTBOX_MAX_ATTEMPTS;
    await this.prisma.notificationOutbox.updateMany({
      where: { id, status: 'PENDING' },
      data: exhausted
        ? { status: 'FAILED', lastError: shortError(error) }
        : {
            nextAttemptAt: new Date(now.getTime() + outboxBackoffMs(attempts)),
            lastError: shortError(error),
          },
    });
    if (exhausted) {
      this.logger.error(`Aviso del buzón ${id} agotó ${attempts} intentos y quedó en FAILED.`);
    }
    return exhausted;
  }

  /** Reintento manual: los FAILED (de la organización, si se acota) vuelven a PENDING. */
  async requeueFailed(scope: OutboxScope = {}, now: Date = new Date()): Promise<number> {
    const result = await this.prisma.notificationOutbox.updateMany({
      where: {
        status: 'FAILED',
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
      },
      data: { status: 'PENDING', attempts: 0, nextAttemptAt: now },
    });
    return result.count;
  }

  /** Borra los avisos ya enviados con más de `days` días (las marcas de recordatorio incluidas). */
  async purgeSent(days = 30, now: Date = new Date()): Promise<number> {
    const result = await this.prisma.notificationOutbox.deleteMany({
      where: {
        status: 'SENT',
        sentAt: { lt: new Date(now.getTime() - days * 24 * 60 * 60 * 1000) },
      },
    });
    return result.count;
  }
  /** Conteos para la pantalla. Con `organizationId` solo cuenta lo de esa organización. */
  async stats(scope: OutboxScope = {}, now: Date = new Date()): Promise<OutboxStats> {
    const org = scope.organizationId ? { organizationId: scope.organizationId } : {};
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [pending, failed, sent24h] = await Promise.all([
      this.prisma.notificationOutbox.count({ where: { ...org, status: 'PENDING' } }),
      this.prisma.notificationOutbox.count({ where: { ...org, status: 'FAILED' } }),
      this.prisma.notificationOutbox.count({
        // Las marcas de recordatorio también quedan SENT: son avisos enviados.
        where: { ...org, status: 'SENT', sentAt: { gte: since } },
      }),
    ]);
    return { pending, failed, sent24h };
  }
}
