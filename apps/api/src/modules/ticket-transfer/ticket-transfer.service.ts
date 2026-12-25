import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { TicketStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { generateTicketCode } from '@boletera/crypto';
import { deadlinesFromSettings } from '../notification/refund-policy';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { NotificationService } from '../notification/notification.service';
import { assertNotSample } from '../../common/sample-event';
import { normalizeEmail } from '../../common/email-match';
import {
  accountEmail,
  currentHolderId,
  emailNotVerifiedBody,
  HOLDER_ORDER_SELECT,
  holdersOf,
  isMine,
} from '../../common/ticket-holder';

/** Boletos por reparto en un solo paso. */
export const TRANSFER_BULK_MAX = 20;

@Injectable()
export class TicketTransferService {
  private readonly logger = new Logger(TicketTransferService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifications: NotificationService
  ) {}

  private generateCode() {
    return `TRF-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  async initiate(data: {
    ticketId: string;
    fromUserId: string;
    toEmail: string;
    message?: string;
  }) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: data.ticketId },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            transferAllowed: true,
            nonTransferable: true,
            organizationId: true,
            esMuestra: true,
          },
        },
        orderItem: { include: { order: { select: HOLDER_ORDER_SELECT } } },
      },
    });

    if (!ticket) throw new NotFoundException('Ticket not found');
    assertNotSample(ticket.event, 'transfer');
    if (ticket.status !== TicketStatus.SOLD) {
      throw new BadRequestException('Solo se pueden transferir boletos activos');
    }
    if (!ticket.event.transferAllowed || ticket.event.nonTransferable) {
      throw new BadRequestException('Este evento no permite transferencias');
    }
    const toEmail = typeof data.toEmail === 'string' ? data.toEmail.trim().toLowerCase() : '';
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(toEmail)) {
      throw new BadRequestException('Correo de destino inválido');
    }
    if (data.message != null && (typeof data.message !== 'string' || data.message.length > 300)) {
      throw new BadRequestException('El mensaje va en máximo 300 caracteres');
    }

    // Auditoría 19-12-2026: el dueño se leía de la orden original, así que quien ya
    // había regalado el boleto lo podía volver a regalar o revender. El titular es
    // quien recibió la última transferencia aceptada; sin dueño conocido, no se transfiere.
    const ownerId = await currentHolderId(
      this.prisma,
      ticket.id,
      ticket.orderItem?.order,
      ticket.buyerEmail
    );
    if (!ownerId || ownerId !== data.fromUserId) {
      throw new UnauthorizedException('No eres el dueño de este boleto');
    }

    // UNA sola transferencia pendiente por boleto.
    //
    // Sin esto se podia regalar el mismo boleto a dos personas a la vez: ambas
    // recibian su codigo, ambas lo aceptaban, y la segunda descubria en la
    // puerta que su entrada era de otro. El indice unico parcial de la
    // migracion lo garantiza tambien bajo concurrencia; esta comprobacion
    // existe para dar un mensaje util en vez de un choque de indice.
    const pendiente = await this.prisma.ticketTransfer.findFirst({
      where: {
        ticketId: data.ticketId,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
      select: { toEmail: true },
    });
    if (pendiente) {
      throw new BadRequestException(
        `Este boleto ya está ofrecido a ${pendiente.toEmail}. ` +
          'Cancela esa transferencia antes de enviarlo a otra persona.'
      );
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: ticket.event.organizationId },
      select: { settings: true },
    });
    const days = deadlinesFromSettings(org?.settings).transferDeadlineDays;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const transfer = await this.prisma.ticketTransfer.create({
      data: {
        ticketId: data.ticketId,
        fromUserId: data.fromUserId,
        toEmail,
        transferCode: this.generateCode(),
        message: data.message,
        expiresAt,
      },
    });

    const webUrl = process.env.WEB_URL || 'http://localhost:3000';
    // La transferencia ya existe: un aviso que no sale no puede responder «no se envió» (quien transfiere lo
    // intentaría otra vez y el boleto ya está ofrecido). Queda en el buzón y se reenvía.
    try {
      await this.notifications.enqueueDurableEmail(
        {
          to: toEmail,
          subject: `Te transfirieron un boleto — ${ticket.event.title}`,
          template: 'ticket-transfer',
          data: {
            eventTitle: ticket.event.title,
            transferCode: transfer.transferCode,
            acceptUrl: `${webUrl}/cuenta?transfer=${transfer.transferCode}`,
            message: data.message,
          },
        },
        { organizationId: ticket.event.organizationId }
      );
    } catch (error) {
      this.logger.error(
        `Transferencia ${transfer.id} creada, pero su aviso no se pudo encolar ni guardar: ${(error as Error)?.message}`
      );
    }

    await this.audit.log({
      action: 'TICKET_TRANSFER_INITIATED',
      entityType: 'TicketTransfer',
      entityId: transfer.id,
      organizationId: ticket.event.organizationId,
      userId: data.fromUserId,
      metadata: { ticketId: data.ticketId, toEmail: data.toEmail },
    });

    return transfer;
  }

  /**
   * Repartir varios boletos de una vez (Adam, 20-12-2026): cada uno a su correo. Cada
   * boleto pasa por las mismas reglas que `initiate`; si uno falla, los demás siguen y
   * la respuesta dice cuál y por qué.
   */
  async initiateMany(
    fromUserId: string,
    items: unknown
  ): Promise<{
    sent: number;
    failed: number;
    results: Array<{ ticketId: string; ok: boolean; transferId?: string; error?: string }>;
  }> {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Agrega al menos un boleto para repartir.');
    }
    if (items.length > TRANSFER_BULK_MAX) {
      throw new BadRequestException(`Máximo ${TRANSFER_BULK_MAX} boletos por envío.`);
    }
    const seen = new Set<string>();
    const results: Array<{ ticketId: string; ok: boolean; transferId?: string; error?: string }> =
      [];
    for (const raw of items) {
      const it = (raw ?? {}) as { ticketId?: unknown; toEmail?: unknown; message?: unknown };
      const ticketId = typeof it.ticketId === 'string' ? it.ticketId : '';
      if (!ticketId || ticketId.length > 64) {
        results.push({ ticketId, ok: false, error: 'Boleto inválido' });
        continue;
      }
      if (seen.has(ticketId)) {
        results.push({ ticketId, ok: false, error: 'Boleto repetido en la lista' });
        continue;
      }
      seen.add(ticketId);
      try {
        const t = await this.initiate({
          ticketId,
          fromUserId,
          toEmail: typeof it.toEmail === 'string' ? it.toEmail : '',
          message: typeof it.message === 'string' ? it.message : undefined,
        });
        results.push({ ticketId, ok: true, transferId: t.id });
      } catch (error) {
        results.push({
          ticketId,
          ok: false,
          error: error instanceof Error ? error.message : 'No se pudo transferir',
        });
      }
    }
    const sent = results.filter((r) => r.ok).length;
    return { sent, failed: results.length - sent, results };
  }

  /**
   * Nombre del titular del boleto (el que ve la puerta y sale en el boleto). Solo quien
   * porta hoy el boleto, mientras siga activo, antes del evento y si el evento permite
   * cambiar de dueño: en un evento intransferible el nombre es parte del control.
   */
  async setHolderName(ticketId: string, userId: string, rawName: unknown) {
    const name = String(rawName ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (name.length < 2 || name.length > 120) {
      throw new BadRequestException('Escribe el nombre completo de quien va a entrar.');
    }
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: String(ticketId ?? '') },
      select: {
        id: true,
        status: true,
        buyerName: true,
        buyerEmail: true,
        event: {
          select: {
            startsAt: true,
            transferAllowed: true,
            nonTransferable: true,
            organizationId: true,
          },
        },
        orderItem: { select: { order: { select: HOLDER_ORDER_SELECT } } },
      },
    });
    if (!ticket) throw new NotFoundException('Boleto no encontrado');
    const ownerId = await currentHolderId(
      this.prisma,
      ticket.id,
      ticket.orderItem?.order,
      ticket.buyerEmail
    );
    if (!ownerId || ownerId !== userId) {
      throw new UnauthorizedException('No eres el dueño de este boleto');
    }
    if (ticket.status !== TicketStatus.SOLD) {
      throw new BadRequestException('Solo se cambia el titular de un boleto activo.');
    }
    if (ticket.event.startsAt && ticket.event.startsAt.getTime() <= Date.now()) {
      throw new BadRequestException('El evento ya empezó: el titular ya no se cambia.');
    }
    if (!ticket.event.transferAllowed || ticket.event.nonTransferable) {
      throw new BadRequestException(
        'En este evento el boleto es nominativo y no cambia de titular.'
      );
    }
    await this.prisma.ticket.update({ where: { id: ticket.id }, data: { buyerName: name } });
    await this.audit.log({
      action: 'TICKET_HOLDER_RENAMED',
      entityType: 'Ticket',
      entityId: ticket.id,
      organizationId: ticket.event.organizationId,
      userId,
      metadata: { from: ticket.buyerName ?? null, to: name },
    });
    return { ok: true, ticketId: ticket.id, holderName: name };
  }

  async accept(transferCode: string, toUserId: string) {
    const transfer = await this.prisma.ticketTransfer.findUnique({
      where: { transferCode },
      include: { ticket: { include: { event: true } } },
    });

    if (!transfer) throw new NotFoundException('Transferencia no encontrada');
    if (transfer.status !== 'PENDING') {
      throw new BadRequestException('Esta transferencia ya fue procesada');
    }
    if (transfer.expiresAt < new Date()) {
      await this.prisma.ticketTransfer.update({
        where: { id: transfer.id },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException('La transferencia expiró');
    }

    const user = await this.prisma.user.findUnique({ where: { id: toUserId } });
    if (!user || user.email.toLowerCase() !== transfer.toEmail) {
      throw new UnauthorizedException('El email de tu cuenta no coincide con la transferencia');
    }
    // Coincidir no basta: cualquiera podía registrar el correo de la destinataria y aceptar el boleto.
    if (!user.emailVerified) {
      throw new ForbiddenException(
        emailNotVerifiedBody(
          'Confirma tu correo para aceptar el boleto: entra con un código al correo.'
        )
      );
    }

    // Auditoría 19-12-2026: aceptar ponía el boleto en SOLD sin mirar su estado, así que
    // revivía boletos ya usados, reembolsados o revendidos (entrada doble, boleto gratis).
    // Ahora solo pasa si el boleto sigue SOLD, sigue siendo de quien lo ofreció y la
    // transferencia sigue pendiente; todo o nada.
    const current = await this.prisma.ticket.findUnique({
      where: { id: transfer.ticketId },
      select: {
        buyerEmail: true,
        orderItem: { select: { order: { select: HOLDER_ORDER_SELECT } } },
      },
    });
    const fromHolder = await currentHolderId(
      this.prisma,
      transfer.ticketId,
      current?.orderItem?.order,
      current?.buyerEmail
    );
    if (!fromHolder || fromHolder !== transfer.fromUserId) {
      await this.prisma.ticketTransfer.updateMany({
        where: { id: transfer.id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      throw new BadRequestException('Este boleto ya no es de quien te lo envió');
    }
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.ticketTransfer.updateMany({
        where: { id: transfer.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', acceptedAt: new Date(), toUserId },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Esta transferencia ya fue procesada');
      }
      const moved = await tx.ticket.updateMany({
        where: { id: transfer.ticketId, status: TicketStatus.SOLD },
        data: {
          buyerEmail: user.email,
          buyerName: `${user.firstName} ${user.lastName}`,
          // Invalida la clave que el telefono de quien lo regalo ya tiene
          // descargada. Sin esto el QR sigue siendo valido para el, entran los
          // dos, y el segundo se queda fuera sin entender por que.
          keyEpoch: { increment: 1 },
          // Y el código impreso: con el viejo, quien lo regaló entraba por ventanilla.
          code: generateTicketCode(),
        },
      });
      if (moved.count !== 1) {
        throw new BadRequestException(
          'Este boleto ya no se puede transferir (usado, reembolsado o en reventa)'
        );
      }
      // Cualquier otra oferta viva de ESTE boleto queda sin efecto: quien lo
      // recibio ya es el dueño y nadie mas debe poder reclamarlo.
      await tx.ticketTransfer.updateMany({
        where: { ticketId: transfer.ticketId, status: 'PENDING', id: { not: transfer.id } },
        data: { status: 'CANCELLED' },
      });
    });

    await this.audit.log({
      action: 'TICKET_TRANSFER_ACCEPTED',
      entityType: 'TicketTransfer',
      entityId: transfer.id,
      organizationId: transfer.ticket.event.organizationId,
      userId: toUserId,
    });

    // Sin la fila del boleto: traía el código y la versión de antes de aceptar.
    return { ok: true, ticket: { id: transfer.ticketId } };
  }

  /** Cola de la organización. No incluye el código de aceptación. */
  async listForOrganization(organizationId: string | null) {
    const rows = await this.prisma.ticketTransfer.findMany({
      where: organizationId ? { ticket: { event: { organizationId } } } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        status: true,
        toEmail: true,
        expiresAt: true,
        ticket: {
          select: {
            code: true,
            keyEpoch: true,
            event: { select: { title: true } },
          },
        },
      },
    });
    return { data: rows };
  }

  /**
   * Lo que mandé y lo que me mandaron. El código del boleto solo lo ve quien lo porta hoy: quien lo regaló veía aquí
   * el código NUEVO. A lo que llegó por correo solo se accede con el correo verificado.
   */
  async listByUser(userId: string) {
    const account = await accountEmail(this.prisma, userId);
    if (!account) throw new NotFoundException('User not found');
    const include = {
      ticket: {
        select: {
          id: true,
          code: true,
          section: true,
          row: true,
          seatNumber: true,
          status: true,
          buyerEmail: true,
          event: { select: { title: true, startsAt: true, timezone: true } },
          orderItem: { select: { order: { select: HOLDER_ORDER_SELECT } } },
        },
      },
    };

    const [sent, received] = await Promise.all([
      this.prisma.ticketTransfer.findMany({
        where: { fromUserId: userId },
        include,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.ticketTransfer.findMany({
        where: account.verified
          ? { OR: [{ toEmail: normalizeEmail(account.verified) }, { toUserId: userId }] }
          : { toUserId: userId },
        include,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const holders = await holdersOf(
      this.prisma,
      [...sent, ...received]
        .filter((row) => row.ticket)
        .map((row) => ({ id: row.ticket.id, order: row.ticket.orderItem?.order }))
    );
    const visible = <T extends (typeof sent)[number]>(row: T) => {
      if (!row.ticket) return row;
      const { orderItem, buyerEmail, code, ...ticket } = row.ticket;
      const mine = isMine(
        { userId, verified: account.verified },
        holders.get(row.ticket.id),
        buyerEmail,
        orderItem?.order?.buyerEmail
      );
      return {
        ...row,
        ticket: mine
          ? { ...ticket, code }
          : // Pendiente de aceptar no es «transferido»; aceptada y en otras manos, sí.
            { ...ticket, code: null, transferred: row.status === 'ACCEPTED' },
      };
    };

    return { sent: sent.map(visible), received: received.map(visible) };
  }

  async cancel(transferId: string, userId: string) {
    const transfer = await this.prisma.ticketTransfer.findFirst({
      where: { id: transferId, fromUserId: userId, status: 'PENDING' },
    });
    if (!transfer) throw new NotFoundException('Transferencia no encontrada');

    return this.prisma.ticketTransfer.update({
      where: { id: transferId },
      data: { status: 'CANCELLED' },
    });
  }
}
