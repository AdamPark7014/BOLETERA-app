import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { eventTimeZone } from '@boletera/shared';
import { OrderStatus, Prisma, type PaymentMethod } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../../common/audit.service';
import { paymentDeadline } from '../../common/payment-window';
import {
  ExternalChargeBlockedError,
  PaymentService,
  type ExternalCharge,
  type ExternalChargeHandler,
} from '../payment/payment.service';
import { PrismaService } from '../prisma/prisma.service';

const BUYER_METHODS = ['CARD', 'SPEI', 'OXXO'] as const;
type BuyerMethod = (typeof BUYER_METHODS)[number];

/** Tope por compra en línea; un grupo mayor se compra en varias. */
export const MAX_SEASON_PASSES_ONLINE = 10;

type CheckoutRow = {
  id: string;
  publicId: string;
  organizationId: string;
  status: OrderStatus;
  amount: Prisma.Decimal;
  currency: ExternalCharge['currency'];
  paymentMethod: PaymentMethod;
};

function toCharge(row: CheckoutRow): ExternalCharge {
  return {
    id: row.id,
    publicId: row.publicId,
    organizationId: row.organizationId,
    status: row.status,
    amount: Number(row.amount),
    currency: row.currency,
    paymentMethod: row.paymentMethod,
  };
}

/**
 * Compra de abono por el comprador en la web o la app.
 *
 * Antes solo existía la venta en mostrador (la ruta pública que marcaba el abono como pagado sin
 * cobro se quitó en 1878e90). Aquí el abono se cobra por el mismo camino que las órdenes y las
 * membresías: `SeasonPassCheckout` + intent del `PaymentService` (Banorte, IPN y confirmación
 * demo). Al confirmarse el cobro, `activate` ocupa el cupo con un incremento condicionado y crea
 * el `SeasonPassPurchase` en la misma transacción que el `Payment`. Si otro se llevó el último
 * lugar mientras se pagaba, el cobro queda para devolución (PENDING_REFUND).
 */
@Injectable()
export class SeasonCheckoutService implements ExternalChargeHandler, OnModuleInit {
  readonly kind = 'season';

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private payments: PaymentService
  ) {}

  onModuleInit() {
    this.payments.registerExternalCharge(this);
  }

  // ==================== LECTURAS PÚBLICAS Y DEL COMPRADOR ===================

  /** Abonos a la venta de la organización del sitio, sin sesión ni datos internos. */
  async publicPasses(orgSlug: string, now = new Date()) {
    const slug = typeof orgSlug === 'string' ? orgSlug.trim().toLowerCase().slice(0, 80) : '';
    if (!slug) throw new NotFoundException('Organización no encontrada');
    const org = await this.prisma.organization.findUnique({
      where: { slug },
      select: { id: true, name: true },
    });
    if (!org) throw new NotFoundException('Organización no encontrada');
    const passes = await this.prisma.seasonPass.findMany({
      where: { organizationId: org.id, active: true, endsAt: { gt: now } },
      orderBy: [{ startsAt: 'asc' }, { price: 'asc' }],
      include: {
        venue: { select: { name: true, city: true, timezone: true } },
        events: {
          include: {
            event: {
              select: {
                id: true,
                slug: true,
                title: true,
                startsAt: true,
                timezone: true,
                image: true,
              },
            },
          },
        },
      },
    });
    // Un abono sin funciones, o con todas ya pasadas, no se ofrece: comprarlo no da nada (auditoría 20-12-2026:
    // la tienda mostraba un abono de «0 funciones» y otro con funciones de la semana anterior).
    const sellable = passes.filter((p) => p.events.some((e) => e.event.startsAt > now));
    return {
      organization: { name: org.name },
      passes: sellable.map((p) => {
        const events = p.events
          .map((e) => e.event)
          .filter((e) => e.startsAt > now)
          .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
        return {
          id: p.id,
          slug: p.slug,
          name: p.name,
          description: p.description,
          seasonLabel: p.seasonLabel,
          startsAt: p.startsAt.toISOString(),
          endsAt: p.endsAt.toISOString(),
          price: p.price.toString(),
          currency: p.currency,
          benefits: Array.isArray(p.benefits) ? p.benefits : [],
          venue: p.venue,
          soldOut: p.soldQuantity >= p.maxQuantity,
          eventCount: events.length,
          events: events.map((e) => ({
            slug: e.slug,
            title: e.title,
            startsAt: e.startsAt.toISOString(),
            // Zona del evento (IANA): la hora de cada función se muestra donde ocurre.
            timezone: eventTimeZone({ timezone: e.timezone, venue: p.venue }),
            image: e.image,
          })),
        };
      }),
    };
  }

  /** «Mis abonos»: lo pagado, con sus funciones. */
  async mine(userId: string) {
    if (!userId) return { purchases: [] };
    const rows = await this.prisma.seasonPassPurchase.findMany({
      where: { userId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
      include: {
        seasonPass: {
          select: {
            name: true,
            seasonLabel: true,
            startsAt: true,
            endsAt: true,
            venue: { select: { name: true, city: true, timezone: true } },
          },
        },
      },
    });
    return {
      purchases: rows.map((r) => ({
        id: r.id,
        quantity: r.quantity,
        totalAmount: r.totalAmount.toString(),
        createdAt: r.createdAt.toISOString(),
        pass: {
          name: r.seasonPass.name,
          seasonLabel: r.seasonPass.seasonLabel,
          startsAt: r.seasonPass.startsAt.toISOString(),
          endsAt: r.seasonPass.endsAt.toISOString(),
          venue: r.seasonPass.venue,
        },
      })),
    };
  }

  /** Estado de una compra propia (la página de pago lo sondea). */
  async status(userId: string, publicId: string) {
    const row = await this.prisma.seasonPassCheckout.findUnique({
      where: { publicId: String(publicId ?? '').slice(0, 64) },
      include: { seasonPass: { select: { name: true } } },
    });
    // Mismo 404 para lo ajeno y lo inexistente.
    if (!row || row.userId !== userId) throw new NotFoundException('Compra no encontrada');
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { idempotencyKey: `${this.kind}:${row.id}` },
      select: { metadata: true },
    });
    const meta = (intent?.metadata ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      publicId: row.publicId,
      status: row.status,
      passName: row.seasonPass.name,
      quantity: row.quantity,
      amount: row.amount.toString(),
      currency: row.currency,
      paymentMethod: row.paymentMethod,
      expiresAt: row.expiresAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      payment: {
        reference: typeof meta.reference === 'string' ? meta.reference : null,
        clabe: typeof meta.clabe === 'string' ? meta.clabe : null,
        concept: typeof meta.concept === 'string' ? meta.concept : null,
        demo: meta.demo === true,
      },
    };
  }

  // ==================== INICIO DE COMPRA ====================================

  /**
   * Inicia la compra: valida el abono y el cupo (pagados más compras ajenas en curso), crea el
   * checkout y su intent. Un checkout pendiente del mismo abono se reutiliza (no se cobra dos veces).
   */
  async start(
    userId: string | undefined,
    body: { seasonPassId?: unknown; quantity?: unknown; paymentMethod?: unknown },
    now = new Date()
  ) {
    if (!userId) throw new BadRequestException('Inicia sesión para comprar');
    const seasonPassId =
      typeof body?.seasonPassId === 'string' ? body.seasonPassId.trim().slice(0, 64) : '';
    if (!seasonPassId) throw new BadRequestException('seasonPassId es obligatorio');
    const quantity = body?.quantity === undefined ? 1 : body.quantity;
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_SEASON_PASSES_ONLINE
    ) {
      throw new BadRequestException(
        `La cantidad debe ser un número entero de 1 a ${MAX_SEASON_PASSES_ONLINE}`
      );
    }
    const rawMethod =
      typeof body?.paymentMethod === 'string' ? body.paymentMethod.trim().toUpperCase() : 'CARD';
    if (!(BUYER_METHODS as readonly string[]).includes(rawMethod)) {
      throw new BadRequestException('Método de pago inválido: CARD, SPEI u OXXO');
    }
    const method = rawMethod as BuyerMethod;

    const pass = await this.prisma.seasonPass.findUnique({ where: { id: seasonPassId } });
    if (!pass || !pass.active || pass.endsAt <= now) {
      throw new NotFoundException('Abono no disponible');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (!user) throw new NotFoundException('Cuenta no encontrada');

    const pending = await this.prisma.seasonPassCheckout.findFirst({
      where: {
        userId,
        seasonPassId,
        quantity,
        status: OrderStatus.PENDING,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (pending) {
      const intent = await this.payments.createExternalPaymentIntent(this, toCharge(pending), {
        email: pending.buyerEmail,
        name: pending.buyerName,
      });
      return this.startResponse(pending, pass.name, intent);
    }

    const inFlight = await this.prisma.seasonPassCheckout.aggregate({
      where: {
        seasonPassId,
        status: OrderStatus.PENDING,
        expiresAt: { gt: now },
        userId: { not: userId },
      },
      _sum: { quantity: true },
    });
    if (pass.soldQuantity + Number(inFlight._sum.quantity ?? 0) + quantity > pass.maxQuantity) {
      throw new ConflictException('Ya no quedan abonos suficientes');
    }

    const buyerName = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email;
    const checkout = await this.prisma.seasonPassCheckout.create({
      data: {
        publicId: `ABO-${randomBytes(9).toString('base64url').toUpperCase()}`,
        organizationId: pass.organizationId,
        seasonPassId,
        userId,
        quantity,
        amount: new Prisma.Decimal(pass.price).mul(quantity),
        currency: pass.currency,
        paymentMethod: method,
        buyerEmail: user.email,
        buyerName,
        expiresAt: paymentDeadline(method, now.getTime()),
      },
    });
    let intent;
    try {
      intent = await this.payments.createExternalPaymentIntent(this, toCharge(checkout), {
        email: user.email,
        name: buyerName,
      });
    } catch (error) {
      // Sin intent no hay nada que pagar: el checkout no debe ocupar cupo.
      await this.prisma.seasonPassCheckout.update({
        where: { id: checkout.id },
        data: { status: OrderStatus.FAILED },
      });
      throw error;
    }
    await this.audit
      .log({
        action: 'SEASON_PASS_CHECKOUT_STARTED',
        entityType: 'SeasonPassCheckout',
        entityId: checkout.id,
        organizationId: pass.organizationId,
        userId,
        metadata: { seasonPassId, quantity, method, amount: checkout.amount.toString() },
      })
      .catch(() => undefined);
    return this.startResponse(checkout, pass.name, intent);
  }

  private startResponse(
    checkout: CheckoutRow & { quantity: number; expiresAt: Date },
    passName: string,
    intent: { redirectUrl?: string; reference?: string; metadata?: unknown }
  ) {
    const meta = (intent.metadata ?? {}) as Record<string, unknown>;
    return {
      id: checkout.id,
      publicId: checkout.publicId,
      status: checkout.status,
      passName,
      quantity: checkout.quantity,
      amount: checkout.amount.toString(),
      currency: checkout.currency,
      paymentMethod: checkout.paymentMethod,
      expiresAt: checkout.expiresAt.toISOString(),
      payment: {
        redirectUrl: intent.redirectUrl ?? null,
        reference: intent.reference ?? null,
        clabe: typeof meta.clabe === 'string' ? meta.clabe : null,
        concept: typeof meta.concept === 'string' ? meta.concept : null,
        demo: meta.demo === true,
      },
    };
  }

  // ==================== HANDLER DEL CAMINO DE PAGO ==========================

  async find(reference: string): Promise<ExternalCharge | null> {
    const ref = String(reference ?? '').trim();
    if (!ref) return null;
    const row =
      (await this.prisma.seasonPassCheckout.findUnique({ where: { id: ref } })) ??
      (ref.startsWith('ABO-')
        ? await this.prisma.seasonPassCheckout.findUnique({ where: { publicId: ref } })
        : null);
    return row ? toCharge(row) : null;
  }

  /** Update condicional por estado: el segundo IPN concurrente ve 0 filas. */
  async claim(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
    const res = await tx.seasonPassCheckout.updateMany({
      where: { id, status: { in: [OrderStatus.PENDING, OrderStatus.FAILED] } },
      data: { status: OrderStatus.COMPLETED, completedAt: new Date() },
    });
    return res.count === 1;
  }

  /** Ocupa el cupo y registra la compra. Sin cupo, el cobro queda para devolución. */
  async activate(
    tx: Prisma.TransactionClient,
    charge: ExternalCharge,
    paymentId: string
  ): Promise<void> {
    const checkout = await tx.seasonPassCheckout.findUnique({
      where: { id: charge.id },
      include: { seasonPass: true },
    });
    if (!checkout) throw new NotFoundException('Compra no encontrada');
    const pass = checkout.seasonPass;
    const taken = await tx.seasonPass.updateMany({
      where: {
        id: pass.id,
        active: true,
        soldQuantity: { lte: pass.maxQuantity - checkout.quantity },
      },
      data: { soldQuantity: { increment: checkout.quantity } },
    });
    if (taken.count !== 1) {
      throw new ExternalChargeBlockedError(
        'season_pass.sold_out',
        `El abono ${pass.name} se agotó antes de confirmarse ${checkout.publicId}. No se activa; el cobro debe devolverse.`,
        { checkoutPublicId: checkout.publicId, seasonPassId: pass.id }
      );
    }
    const purchase = await tx.seasonPassPurchase.create({
      data: {
        seasonPassId: pass.id,
        userId: checkout.userId,
        buyerEmail: checkout.buyerEmail,
        buyerName: checkout.buyerName,
        quantity: checkout.quantity,
        totalAmount: checkout.amount,
        status: 'COMPLETED',
      },
    });
    await tx.seasonPassCheckout.update({
      where: { id: checkout.id },
      data: { paymentId, purchaseId: purchase.id },
    });
    await tx.auditEvent.create({
      data: {
        action: 'SEASON_PASS_PURCHASED',
        entityType: 'SeasonPass',
        entityId: pass.id,
        organizationId: pass.organizationId,
        userId: checkout.userId,
        metadata: {
          checkoutPublicId: checkout.publicId,
          paymentId,
          purchaseId: purchase.id,
          quantity: checkout.quantity,
          amount: checkout.amount.toString(),
        },
      },
    });
  }

  async markFailed(id: string): Promise<void> {
    await this.prisma.seasonPassCheckout.updateMany({
      where: { id, status: OrderStatus.PENDING },
      data: { status: OrderStatus.FAILED },
    });
  }

  async markPendingRefund(
    id: string,
    action: string,
    metadata: Record<string, unknown>
  ): Promise<void> {
    const row = await this.prisma.seasonPassCheckout.update({
      where: { id },
      data: { status: OrderStatus.PENDING_REFUND },
      select: { id: true, organizationId: true },
    });
    await this.audit.log({
      action,
      entityType: 'SeasonPassCheckout',
      entityId: row.id,
      organizationId: row.organizationId,
      metadata,
    });
  }
}
