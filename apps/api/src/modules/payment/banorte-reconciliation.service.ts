import { Injectable, Logger } from '@nestjs/common';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import type { PaymentIntent } from '@prisma/client';
import { getBanorteConfig, getProvider, BanorteProvider } from '@boletera/payments';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentService } from './payment.service';
import { registrarRechazoBanorte } from './banorte-rechazo';

/**
 * Tope de intentos de asentar un pago, por intent; que el banco no conteste no
 * gasta intentos. El worker llama cada 30 s: sin tope, una orden
 * que no se puede completar (reserva perdida, descuadre de importe) se
 * reprocesaría para siempre, llenando la auditoría y golpeando la API de
 * Banorte con la misma consulta cada media hora eternamente.
 */
const DEFAULT_MAX_ATTEMPTS = 5;

/** Mismo margen que `expire-pending-orders` del worker: pasado esto la orden ya no se sondea. */
const RECONCILE_GRACE_MS = 24 * 60 * 60 * 1000;
/** Tope de órdenes vigentes que se consideran por pasada (el lote real es `limit`). */
const CANDIDATE_CAP = 500;

type DueOrder = {
  order: { id: string; publicId: string };
  intent: PaymentIntent;
  externalId: string;
  meta: Record<string, unknown>;
  attempts: number;
};

function maxReconcileAttempts(): number {
  const raw = Number(process.env.BANORTE_RECONCILE_MAX_ATTEMPTS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_MAX_ATTEMPTS;
}

@Injectable()
export class BanorteReconciliationService {
  private readonly logger = new Logger(BanorteReconciliationService.name);
  private banorte = getProvider('banorte') as BanorteProvider;

  constructor(
    private prisma: PrismaService,
    private payments: PaymentService
  ) {}

  /** Revisa órdenes WEB pendientes con intent SPEI/OXXO y completa si Banorte confirma pago */
  async reconcilePendingSpei(limit = 50) {
    const cfg = getBanorteConfig();
    if (cfg.isDemo) {
      return { checked: 0, completed: 0, demo: true };
    }

    const maxAttempts = maxReconcileAttempts();
    const pending = await this.selectDue(limit, maxAttempts);
    let completed = 0;
    let failed = 0;
    const skipped = pending.skipped;

    for (const { order, intent, externalId, meta, attempts } of pending.due) {
      let status: Awaited<ReturnType<NonNullable<BanorteProvider['getPaymentStatus']>>> | undefined;
      try {
        status = await this.banorte.getPaymentStatus?.(externalId);
      } catch (e) {
        // No hubo respuesta (red caída, banco fuera): no dice nada de la orden y no gasta intentos. Pasa al final de la
        // fila y se vuelve a preguntar mientras siga en plazo.
        const message = e instanceof Error ? e.message : String(e);
        this.logger.warn(`Reconcile ${order.publicId}: Banorte no contestó — ${message}`);
        await this.markChecked(intent.id, { ...meta, lastReconcileError: message.slice(0, 500) });
        continue;
      }
      try {
        if (status?.status === 'completed') {
          /*
           * El importe liquidado viaja hasta completeOrder: es el único punto
           * donde se puede comparar lo cobrado con lo debido (F1-05). Si no
           * cuadra —o la reserva ya expiró— completeOrder lanza ConflictException
           * y deja la orden en PENDING_REFUND; aquí solo se cuenta el intento.
           */
          await this.payments.completeOrder(order.id, externalId, {
            amount: status.amount,
            currency: status.currency,
            rawCode: status.rawCode,
            source: 'banorte_reconcile',
          });
          completed++;
          continue;
        }

        // Rechazo explícito de Banorte (él lo llama «declined»): se cierra el ciclo en vez de sondear sin fin.
        if (status?.status === 'declined' || status?.status === 'failed') {
          await registrarRechazoBanorte(this.prisma, order.id, intent.id, {
            reconcileAttempts: attempts + 1,
            lastReconcileAt: new Date().toISOString(),
            lastReconcileCode: status.rawCode ?? null,
          });
          failed++;
          continue;
        }

        // 'pending': la referencia sigue sin pagarse; no cuenta como intento fallido,
        // pero se anota la revisión para que la siguiente pasada le toque a otra orden.
        // Lo que no sabemos leer nunca es un rechazo: se avisa (una vez por respuesta distinta) y se sigue preguntando.
        const desconocido = status?.unrecognized ? (status.rawCode ?? 'sin estado') : null;
        if (desconocido && meta.lastReconcileUnknown !== desconocido) {
          this.logger.warn(
            `Reconcile ${order.publicId}: Banorte contestó un estado desconocido («${desconocido}»); la orden sigue pendiente.`
          );
        }
        await this.markChecked(
          intent.id,
          desconocido ? { ...meta, lastReconcileUnknown: desconocido } : meta
        );
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        this.logger.warn(
          `Reconcile ${order.publicId}: intento ${attempts + 1}/${maxAttempts} falló — ${message}`
        );
        await this.prisma.paymentIntent.update({
          where: { id: intent.id },
          data: {
            metadata: {
              ...meta,
              reconcileAttempts: attempts + 1,
              lastReconcileAt: new Date().toISOString(),
              lastReconcileError: message.slice(0, 500),
            },
          },
        });
      }
    }

    return { checked: pending.due.length, completed, failed, skipped, maxAttempts };
  }

  /**
   * Elige a quién revisar en esta pasada.
   *
   * Antes se tomaban las 50 órdenes PENDING más antiguas, sin importar su
   * vencimiento. Una referencia abandonada nunca sale de PENDING por sí sola, así
   * que las primeras 50 abandonadas ocupaban el lote para siempre y los pagos
   * nuevos jamás se revisaban. Ahora:
   *  - se descartan las vencidas hace más de 24 h (las cancela `expire-pending-orders`;
   *    la gracia da margen a un SPEI que se acredita tarde);
   *  - se revisa primero a quien nunca se revisó o lleva más tiempo sin revisarse
   *    (turnos parejos), no a quien tiene la fecha de creación más vieja.
   */
  private async selectDue(limit: number, maxAttempts: number, now: Date = new Date()) {
    const orders = await this.prisma.order.findMany({
      where: {
        // Cancelada o fallida también: la referencia entregada se puede pagar igual, y ese dinero se devuelve.
        status: { in: [OrderStatus.PENDING, OrderStatus.CANCELLED, OrderStatus.FAILED] },
        channel: 'WEB',
        paymentMethod: { in: ['SPEI', 'OXXO'] },
        expiresAt: { gt: new Date(now.getTime() - RECONCILE_GRACE_MS) },
      },
      select: { id: true, publicId: true, status: true },
      orderBy: { createdAt: 'asc' },
      take: CANDIDATE_CAP,
    });
    if (orders.length === 0) return { due: [] as DueOrder[], skipped: 0 };

    const intents = await this.prisma.paymentIntent.findMany({
      where: { orderId: { in: orders.map((o) => o.id) }, status: PaymentStatus.PENDING },
      orderBy: { createdAt: 'desc' },
    });
    const latestByOrder = new Map<string, (typeof intents)[number]>();
    for (const intent of intents) {
      if (intent.orderId && !latestByOrder.has(intent.orderId)) {
        latestByOrder.set(intent.orderId, intent);
      }
    }

    let skipped = 0;
    const candidates: Array<DueOrder & { lastCheckedAt: number }> = [];
    for (const order of orders) {
      const intent = latestByOrder.get(order.id);
      const externalId = intent?.externalId ?? intent?.id;
      if (!intent || !externalId) continue;
      // Ya cerrada, solo si el banco alcanzó a dar referencia: sin ella no hay nada que alguien pueda pagar.
      const conReferencia = !!intent.externalId && !intent.externalId.startsWith('pending_');
      if (order.status !== OrderStatus.PENDING && !conReferencia) continue;

      const meta = (intent.metadata as Record<string, unknown> | null) ?? {};
      const attempts = Number(meta.reconcileAttempts ?? 0);
      if (attempts >= maxAttempts) {
        skipped++;
        continue;
      }
      const last = typeof meta.lastReconcileAt === 'string' ? Date.parse(meta.lastReconcileAt) : 0;
      candidates.push({
        order,
        intent,
        externalId,
        meta,
        attempts,
        lastCheckedAt: Number.isFinite(last) ? last : 0,
      });
    }

    // Array.prototype.sort es estable: a igual marca se conserva el orden por antigüedad.
    candidates.sort((a, b) => a.lastCheckedAt - b.lastCheckedAt);
    return { due: candidates.slice(0, limit), skipped };
  }

  /** Anota que la referencia se revisó (y sigue pendiente). No pisa a un pago que entró entre tanto. */
  private async markChecked(intentId: string, meta: Record<string, unknown>) {
    try {
      await this.prisma.paymentIntent.updateMany({
        where: { id: intentId, status: PaymentStatus.PENDING },
        data: { metadata: { ...meta, lastReconcileAt: new Date().toISOString() } },
      });
    } catch (error) {
      // La marca es solo para repartir turnos: no vale la pena fallar la pasada por ella.
      this.logger.warn(
        `No se pudo anotar la revisión del intent ${intentId}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }
}
