import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { HoldStatus, OrderStatus, PaymentStatus, Prisma, TicketStatus } from '@prisma/client';
import { isRealBuyerEmail } from '../../common/buyer-email';
import { withDbRetry } from '../../common/db-retry';
import {
  PaymentService,
  SettlementBlockedError,
  apartadosDeLaOrden,
  ordenQueReclamo,
} from '../payment/payment.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACCION_ENTREGA,
  ACCION_ENTREGA_FALLIDA,
  Entrega,
  LUGAR_OCUPADO,
  LugarEntrega,
  NO_CUADRA,
  Revision,
  SIN_LUGARES,
  motivoNoEntregar,
  motivoYaNoEntregada,
} from './paid-delivery';

type Db = Prisma.TransactionClient;

const INCLUDE = {
  event: true,
  payment: true,
  refunds: true,
  items: true,
} satisfies Prisma.OrderInclude;
type Orden = Prisma.OrderGetPayload<{ include: typeof INCLUDE }>;
type Apartado = Prisma.SeatHoldGetPayload<Record<string, never>>;

const soloReembolsar = (motivo: string) =>
  new ConflictException({ statusCode: 409, code: 'SOLO_REEMBOLSO', message: motivo });

/**
 * Entrega a mano de una compra cobrada sin boletos. Usa los mismos candados y la misma emisión que `completeOrder`:
 * nunca crea un cobro, nunca vende dos veces un lugar y, repetida, responde lo mismo sin otro correo.
 */
@Injectable()
export class PaidDeliveryService {
  private logger = new Logger(PaidDeliveryService.name);

  constructor(
    private prisma: PrismaService,
    private payments: PaymentService
  ) {}

  /** Qué pasaría al entregar, sin cambiar nada. */
  async revisar(organizationId: string | undefined, ref: string): Promise<Revision> {
    const db = this.prisma as unknown as Db;
    const orden = await this.buscar(db, organizationId, ref);
    const entregada = await this.yaEntregada(db, orden);
    if (entregada) {
      return {
        puedeEntregar: false,
        motivo: 'Los boletos ya se entregaron.',
        aviso: null,
        lugares: [],
        entregada,
      };
    }
    return this.revisarEn(db, orden);
  }

  async entregar(
    organizationId: string | undefined,
    ref: string,
    actorId: string,
    { confirmado = false }: { confirmado?: boolean } = {}
  ): Promise<Entrega> {
    let hecho: { entrega: Entrega; nueva: Orden | null };
    try {
      hecho = await withDbRetry(() =>
        this.prisma.$transaction((tx) =>
          this.entregarEn(tx, organizationId, ref, actorId, confirmado)
        )
      );
    } catch (error) {
      // La emisión no se pudo: todo se deshizo, la orden sigue por reembolsar y el intento queda anotado.
      if (error instanceof SettlementBlockedError) {
        this.logger.warn(error.message);
        await this.anotarFallo(organizationId, ref, actorId, error);
        // Lugar ocupado (al retomarlo o al convertirlo); lo demás es que lo apartado no cuadra con lo pagado.
        throw soloReembolsar(
          error.action === 'payment.late_settlement' || error.metadata.ocupado
            ? LUGAR_OCUPADO
            : NO_CUADRA
        );
      }
      throw error;
    }
    // Solo quien entregó avisa: un reintento o el segundo administrador no manda otro correo. La entrega ya quedó
    // hecha: un fallo al avisar no la convierte en error.
    if (hecho.nueva) {
      try {
        await this.payments.avisarCompraEmitida(hecho.nueva);
      } catch (error) {
        this.logger.error(
          `Orden ${hecho.nueva.publicId} entregada, pero falló el aviso: ${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    }
    return hecho.entrega;
  }

  private async anotarFallo(
    organizationId: string | undefined,
    ref: string,
    actorId: string,
    fallo: SettlementBlockedError
  ): Promise<void> {
    try {
      const orden = await this.buscar(this.prisma as unknown as Db, organizationId, ref);
      await this.prisma.auditEvent.create({
        data: {
          organizationId: orden.organizationId,
          userId: actorId,
          action: ACCION_ENTREGA_FALLIDA,
          entityType: 'Order',
          entityId: orden.id,
          metadata: {
            orderPublicId: orden.publicId,
            // La liquidación lo redacta como «Pago tardío en …»; aquí fue una persona.
            motivo: fallo.message.replace(/^Pago tardío en /, 'Entrega a mano de '),
            causa: fallo.action,
          },
        },
      });
    } catch (error) {
      this.logger.error(
        `No se anotó el intento de entrega de ${ref}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  private async entregarEn(
    tx: Db,
    organizationId: string | undefined,
    ref: string,
    actorId: string,
    confirmado: boolean
  ): Promise<{ entrega: Entrega; nueva: Orden | null }> {
    const { id } = await this.buscar(tx, organizationId, ref);
    // Mismo orden de candados que `completeOrder`: la orden, el cobro del evento y los lugares.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`;
    const orden = await this.buscar(tx, organizationId, id);
    const previa = await this.yaEntregada(tx, orden);
    if (previa) return { entrega: previa, nueva: null };

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cobro:${orden.eventId}`}))`;
    const { holdIds, holdToOffer } = await this.apartados(tx, orden.id);
    if (holdIds.length) {
      await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id IN (${Prisma.join(
        [...holdIds].sort()
      )}) ORDER BY id FOR UPDATE`;
    }
    const revision = await this.revisarEn(tx, orden);
    if (!revision.puedeEntregar) throw soloReembolsar(revision.motivo ?? LUGAR_OCUPADO);
    if (revision.aviso && !confirmado) {
      throw new ConflictException({ statusCode: 409, code: 'CONFIRMAR', message: revision.aviso });
    }

    const holds = await tx.seatHold.findMany({
      where: { id: { in: holdIds }, eventId: orden.eventId },
    });
    const sueltos = holds.filter((h) => h.status !== HoldStatus.ACTIVE);
    for (const hold of [...sueltos].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      await this.payments.retomarLugar(tx, orden, hold, holdToOffer.get(hold.id) ?? hold.offerId);
    }
    const completada = await tx.order.update({
      where: { id: orden.id },
      data: { status: OrderStatus.COMPLETED, completedAt: new Date() },
      include: INCLUDE,
    });
    await this.payments.convertirApartados(tx, orden, completada.items, holds, holdToOffer);
    await tx.paymentIntent.updateMany({
      where: {
        orderId: orden.id,
        OR: [{ status: PaymentStatus.PENDING }, { externalId: orden.payment!.externalId }],
      },
      data: { status: PaymentStatus.COMPLETED },
    });
    await tx.auditEvent.create({
      data: {
        organizationId: orden.organizationId,
        userId: actorId,
        action: ACCION_ENTREGA,
        entityType: 'Order',
        entityId: orden.id,
        metadata: {
          orderPublicId: orden.publicId,
          // No es «externalId»: esa llave marca cobros con rastro de devolución.
          paidExternalId: orden.payment!.externalId,
          previousStatus: orden.status,
          holdIds,
          confirmado: Boolean(revision.aviso),
          aviso: revision.aviso,
        },
      },
    });
    return { entrega: (await this.yaEntregada(tx, completada))!, nueva: completada };
  }

  private async buscar(db: Db, organizationId: string | undefined, ref: string): Promise<Orden> {
    const orden = await db.order.findFirst({
      where: {
        ...(organizationId ? { organizationId } : {}),
        OR: [{ id: ref }, { publicId: ref }],
      },
      include: INCLUDE,
    });
    // De otra organización o inexistente: la misma respuesta.
    if (!orden) throw new NotFoundException('No encontramos esa orden');
    return orden;
  }

  private async apartados(db: Db, orderId: string) {
    const intents = await db.paymentIntent.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
    });
    return apartadosDeLaOrden(intents);
  }

  private async revisarEn(db: Db, orden: Orden): Promise<Revision> {
    const { holdIds, holdToOffer } = await this.apartados(db, orden.id);
    const holds = holdIds.length
      ? await db.seatHold.findMany({ where: { id: { in: holdIds }, eventId: orden.eventId } })
      : [];
    const completos =
      holds.length === holdIds.length &&
      holds.length === orden.items.reduce((s, i) => s + i.quantity, 0);
    // Las mismas reglas que `completeOrder`: lo ya convertido en boletos o reclamado por otra orden en curso no se toma.
    const convertido = holds.some((h) => h.status === HoldStatus.CONVERTED);
    const rival = await ordenQueReclamo(db, orden.id, holds);
    const lugares = await this.lugares(db, orden, holds, holdToOffer);
    const motivo =
      motivoNoEntregar(orden, new Date()) ??
      (!holds.length || !completos
        ? SIN_LUGARES
        : convertido || rival || lugares.some((l) => !l.libre)
          ? LUGAR_OCUPADO
          : null);
    return {
      puedeEntregar: !motivo,
      motivo,
      aviso: motivo ? null : await this.aviso(db, orden, holds),
      lugares,
      entregada: null,
    };
  }

  /** Por qué no salió sola (compra repetida): quien entrega lo confirma. */
  private async aviso(db: Db, orden: Orden, holds: Apartado[]): Promise<string | null> {
    const motivo = await this.payments.motivoParaNoEmitir(db, orden, {
      tardio: true,
      sesiones: holds.flatMap((h) => (h.sessionId && !h.cashierId ? [h.sessionId] : [])),
    });
    return motivo ? `${motivo.charAt(0).toUpperCase()}${motivo.slice(1)}.` : null;
  }

  /** Los lugares que pagó y si siguen libres. Vista previa: al entregar manda `retomarLugar` bajo candado. */
  private async lugares(
    db: Db,
    orden: Orden,
    holds: Apartado[],
    holdToOffer: Map<string, string>
  ): Promise<LugarEntrega[]> {
    const salida: LugarEntrega[] = [];
    /** Generales ya contados por oferta: dos de la misma zona necesitan dos libres. */
    const pedidos = new Map<string, number>();
    for (const hold of holds) {
      const offerId = holdToOffer.get(hold.id) ?? hold.offerId;
      // Un apartado vivo que reclamó otra orden en curso no está libre, aunque su boleto siga HELD (es de ella).
      const ajeno =
        hold.status === HoldStatus.CONVERTED ||
        Boolean(await ordenQueReclamo(db, orden.id, [hold]));
      if (hold.seatId) {
        const boleto = await db.ticket.findFirst({
          where: { eventId: orden.eventId, seatId: hold.seatId },
          include: { seat: { include: { section: true, row: true } }, offer: true },
        });
        salida.push({
          zona: boleto?.seat?.section.name ?? boleto?.offer.name ?? 'Butaca',
          fila: boleto?.seat?.row?.label ?? null,
          asiento: boleto?.seat?.label ?? null,
          libre: Boolean(
            !ajeno &&
            boleto &&
            (!offerId || boleto.offerId === offerId) &&
            (await this.butacaLibre(db, orden, hold, boleto.status))
          ),
        });
        continue;
      }
      const oferta = offerId ? await db.offer.findUnique({ where: { id: offerId } }) : null;
      let libre = hold.status === HoldStatus.ACTIVE;
      if (!libre && offerId) {
        const n = (pedidos.get(offerId) ?? 0) + 1;
        pedidos.set(offerId, n);
        const libres = await db.ticket.count({
          where: {
            eventId: orden.eventId,
            offerId,
            seatId: null,
            status: TicketStatus.AVAILABLE,
          },
        });
        libre = libres >= n;
      }
      salida.push({
        zona: oferta?.zone ?? oferta?.name ?? 'General',
        fila: null,
        asiento: null,
        libre: libre && !ajeno,
      });
    }
    return salida;
  }

  private async butacaLibre(
    db: Db,
    orden: Orden,
    hold: Apartado,
    estado: TicketStatus
  ): Promise<boolean> {
    if (hold.status === HoldStatus.ACTIVE) return estado === TicketStatus.HELD;
    const activo = await db.seatHold.findFirst({
      where: { eventId: orden.eventId, seatId: hold.seatId, status: HoldStatus.ACTIVE },
    });
    if (!activo) return estado === TicketStatus.AVAILABLE;
    const mismaPersona =
      !hold.cashierId &&
      !activo.cashierId &&
      ((!!hold.sessionId && activo.sessionId === hold.sessionId) ||
        (!!hold.userId && activo.userId === hold.userId));
    const sinOtraCompra =
      !activo.orderId ||
      activo.orderId === orden.id ||
      !!(await db.order.findFirst({
        where: { id: activo.orderId, status: { in: [OrderStatus.FAILED, OrderStatus.CANCELLED] } },
        select: { id: true },
      }));
    return mismaPersona && sinOtraCompra && estado === TicketStatus.HELD;
  }

  /** La entrega que ya se hizo, armada igual cada vez que se pregunta. */
  private async yaEntregada(db: Db, orden: Orden): Promise<Entrega | null> {
    const hecha = await db.auditEvent.findFirst({
      where: { entityType: 'Order', entityId: orden.id, action: ACCION_ENTREGA },
      orderBy: { createdAt: 'asc' },
    });
    if (!hecha) return null;
    // Devuelta después de entregarse: sus boletos ya no valen y no se presentan como entregados.
    const yaNo = motivoYaNoEntregada(orden);
    if (yaNo) throw soloReembolsar(yaNo);
    const boletos = await db.ticket.findMany({
      where: { orderItem: { orderId: orden.id } },
      include: { seat: { include: { section: true, row: true } }, offer: true },
      orderBy: { id: 'asc' },
    });
    return {
      publicId: orden.publicId,
      boletos: boletos.length,
      lugares: boletos.map((b) => ({
        zona: b.seat?.section.name ?? b.offer.zone ?? b.offer.name,
        fila: b.seat?.row?.label ?? null,
        asiento: b.seat?.label ?? null,
      })),
      correo: isRealBuyerEmail(orden.buyerEmail) ? orden.buyerEmail : null,
      entregadaEn: hecha.createdAt.toISOString(),
      entregadaPor: hecha.userId,
    };
  }
}
