import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { OrderStatus, Prisma, ResaleStatus, TicketStatus, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuditService } from '../../common/audit.service';
import { EmailCodeLoginService } from './email-code-login.service';
import { PrismaService } from '../prisma/prisma.service';
import { emailEquals } from '../../common/email-match';
import { invalidateUserAuthCache } from './jwt.strategy';
import { SocialProofService } from './social-proof.service';
import { type SocialProvider } from './social-token.verifier';

/** Cuerpo de `DELETE /auth/me`. */
export interface DeleteAccountInput {
  /** Contraseña actual (cuentas con contraseña). */
  password?: unknown;
  /** ID token reciente de Google o Apple (cuentas sin contraseña). */
  idToken?: unknown;
  provider?: unknown;
  nonce?: unknown;
  /**
   * Código de 6 dígitos de `auth/code/request` (cuentas sin contraseña). Apple 5.1.1(v): una
   * cuenta creada solo con código también tiene que poder borrarse desde la app (20-12-2026).
   */
  code?: unknown;
  /** `true` = «sí, pierdo mis boletos de eventos futuros». */
  confirmar?: boolean;
}

/** El ID token de re-autenticación no puede tener más de 5 minutos. */
export const REAUTH_MAX_AGE_SECONDS = 300;

/** Lo que queda en vez del nombre en órdenes, reventas y reseñas conservadas. */
const DELETED_NAME = 'Cuenta eliminada';

/** Cuántos boletos se listan en el 409 (el total va aparte). */
const FUTURE_TICKETS_LISTED = 50;

/** Intentos si dos bajas o una venta chocan y la base aborta una transacción (P2034). */
const MAX_TX_ATTEMPTS = 3;

/** Lo que reemplaza a un correo dentro de la bitácora y de otros JSON conservados. */
const SCRUBBED_EMAIL = '[eliminado]';

/** Cualquier correo dentro de un texto (se usa en SQL con `regexp_replace`). */
const EMAIL_REGEX_SQL = '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}';

type Tx = Prisma.TransactionClient;

/**
 * ¿La base abortó la transacción por chocar con otra? Prisma lo reporta como P2034 en las
 * consultas normales y como P2010 con el código de Postgres en las crudas
 * (`40001` fallo de serialización, `40P01` interbloqueo).
 */
export function isTransactionConflict(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (err.code === 'P2034') return true;
  return err.code === 'P2010' && ['40001', '40P01'].includes(String(err.meta?.code));
}

/** La cuenta tal como se lee DENTRO de la transacción (ya con candado de fila). */
type LiveUser = {
  id: string;
  email: string;
  role: UserRole;
  organizationId: string | null;
  active: boolean;
  emailVerified?: boolean;
};

/** Correo único e inválido (TLD `.invalid`, RFC 2606): no se puede escribir ni entregar. */
export function deletedEmailFor(userId: string): string {
  return `deleted-${userId}@deleted.invalid`;
}

/**
 * Eliminar mi cuenta (lo exigen App Store y Google Play).
 *
 * No se borra la fila de `User`: las órdenes, los boletos, los escaneos y la
 * bitácora la referencian y son contabilidad. Se ANONIMIZA: la fila queda inactiva,
 * sin nombre, correo, teléfono, contraseña ni identidades, y las órdenes/boletos que
 * conserva pierden los datos de la persona. Las facturas (CFDI) NO se tocan: la
 * ley obliga a conservarlas.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private prisma: PrismaService,
    private proof: SocialProofService,
    private audit: AuditService,
    @Optional() private codeLogin?: EmailCodeLoginService
  ) {}

  async deleteAccount(userId: string, input: DeleteAccountInput = {}, now = new Date()) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        organizationId: true,
        password: true,
        provider: true,
        providerId: true,
        active: true,
        identities: { select: { provider: true, subject: true } },
      },
    });
    if (!user || !user.active) throw new NotFoundException('Cuenta no encontrada');

    // La plataforma no se queda sin su súper administrador.
    if (user.role === UserRole.SUPER_ADMIN) throw this.superAdminProtected();

    // Contraseña (bcrypt) o ID token (red): fuera de la transacción, que debe ser corta.
    const { provedEmail } = await this.reauthenticate(user, input);

    // Todas las comprobaciones de negocio se REPITEN dentro de la transacción: lo que se
    // leyó antes puede haber cambiado (otro admin se dio de baja, se publicó una reventa).
    let result: { future: number; counts: { orders: number; tickets: number } } | undefined;
    for (let attempt = 1; !result; attempt += 1) {
      try {
        result = await this.prisma.$transaction(
          (tx) => this.deleteInside(tx, user.id, input, now, provedEmail),
          {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            maxWait: 5_000,
            timeout: 30_000,
          }
        );
      } catch (err) {
        // La base abortó esta transacción por chocar con otra a la vez: se repite.
        if (!isTransactionConflict(err)) throw err;
        if (attempt >= MAX_TX_ATTEMPTS) {
          throw new ConflictException({
            statusCode: 409,
            code: 'TRY_AGAIN',
            message: 'Tu cuenta cambió mientras se eliminaba. Inténtalo de nuevo.',
          });
        }
      }
    }

    // Tira la caché del JWT de este proceso y avisa a los demás: el token deja de servir ya.
    invalidateUserAuthCache(user.id);

    await this.record(user, {
      hadPassword: !!user.password,
      providers: [...new Set(user.identities.map((i) => i.provider))],
      forfeitedFutureTickets: result.future,
      ...result.counts,
    });

    return {
      ok: true,
      deleted: true,
      forfeitedTickets: result.future,
      message: 'Tu cuenta se eliminó y tus datos personales se borraron.',
    };
  }

  /** Validaciones + anonimización en UNA transacción: o todo, o nada. */
  private async deleteInside(
    tx: Tx,
    userId: string,
    input: DeleteAccountInput,
    now: Date,
    provedEmail: boolean
  ) {
    // Candados de fila. Un ADMIN bloquea de un golpe a TODOS los administradores de su
    // organización (incluida su propia fila) en orden de id; el resto, solo su fila. Con un
    // único orden de bloqueo dos bajas simultáneas no se interbloquean: la segunda espera,
    // la base la aborta al ver el cambio de la primera (40001) y se repite viendo ya el
    // resultado de la primera.
    const peek = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, organizationId: true },
    });
    if (!peek) throw new NotFoundException('Cuenta no encontrada');
    if (peek.role === UserRole.ADMIN && peek.organizationId) {
      await tx.$queryRaw`SELECT id FROM "User" WHERE "organizationId" = ${peek.organizationId} AND role = 'ADMIN'::"UserRole" ORDER BY id FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    }

    const user = (await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        organizationId: true,
        active: true,
        emailVerified: true,
      },
    })) as LiveUser | null;
    if (!user || !user.active) throw new NotFoundException('Cuenta no encontrada');
    if (user.role === UserRole.SUPER_ADMIN) throw this.superAdminProtected();
    if (user.role !== peek.role || user.organizationId !== peek.organizationId) {
      // Cambió de rol u organización entre la lectura y el candado: se bloqueó lo equivocado.
      throw new ConflictException({
        statusCode: 409,
        code: 'TRY_AGAIN',
        message: 'Tu cuenta cambió mientras se eliminaba. Inténtalo de nuevo.',
      });
    }

    // Una organización no puede quedarse sin quien la administre.
    if (user.role === UserRole.ADMIN && user.organizationId) {
      const others = await tx.user.count({
        where: {
          organizationId: user.organizationId,
          role: UserRole.ADMIN,
          active: true,
          id: { not: user.id },
        },
      });
      if (others === 0) {
        throw new ConflictException({
          statusCode: 409,
          code: 'SOLE_ADMIN',
          message:
            'Eres el único administrador de tu organización. Nombra a otro administrador antes de eliminar tu cuenta.',
        });
      }
    }

    // Una reventa activa mueve dinero a nombre de esta cuenta: se cancela primero.
    const activeListings = await tx.resaleListing.count({
      where: { sellerId: user.id, status: ResaleStatus.ACTIVE },
    });
    if (activeListings > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'ACTIVE_RESALE',
        message:
          'Tienes boletos publicados en reventa. Cancela las publicaciones antes de eliminar tu cuenta.',
        listings: activeListings,
      });
    }

    // Dinero por depositar: la CLABE y los datos de la cuenta son lo único que permite pagarlo.
    // Se paga primero (o se espera a que finanzas lo deposite) y después se elimina.
    const [resalePayouts, refundPayouts] = await Promise.all([
      tx.resaleCheckout.count({
        where: {
          listing: { sellerId: user.id },
          payoutStatus: 'PENDING',
          OR: [
            { status: OrderStatus.COMPLETED },
            { status: OrderStatus.PENDING, expiresAt: { gt: now } },
          ],
        },
      }),
      tx.refund.count({
        where: {
          order: { userId: user.id },
          status: 'PENDING',
          payoutClabe: { not: null },
        },
      }),
    ]);
    if (resalePayouts + refundPayouts > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'PENDING_PAYOUT',
        message:
          'Tienes un depósito pendiente (venta en reventa o reembolso). Espera a que se pague y vuelve a intentarlo.',
        resalePayouts,
        refunds: refundPayouts,
      });
    }

    // Lo que está a nombre del correo solo es de esta cuenta si probó que el correo es suyo.
    const ownsEmail = !!user.emailVerified || provedEmail;
    const future = await this.futureTickets(tx, user, now, ownsEmail);
    if (future.length > 0 && input.confirmar !== true) {
      throw new ConflictException({
        statusCode: 409,
        code: 'FUTURE_TICKETS',
        message:
          'Tienes boletos de eventos que aún no pasan. Si eliminas tu cuenta los pierdes. Para continuar confirma que lo entiendes.',
        total: future.length,
        tickets: future.slice(0, FUTURE_TICKETS_LISTED).map((t) => ({
          id: t.id,
          code: t.code,
          eventId: t.eventId,
          eventTitle: t.event.title,
          startsAt: t.event.startsAt.toISOString(),
          section: t.section,
          row: t.row,
          seatNumber: t.seatNumber,
        })),
      });
    }

    const counts = await this.anonymize(tx, user, now, ownsEmail);
    return { future: future.length, counts };
  }

  private superAdminProtected() {
    return new ForbiddenException({
      statusCode: 403,
      code: 'SUPER_ADMIN_PROTECTED',
      message: 'Una cuenta de súper administrador no se puede eliminar desde la app.',
    });
  }

  /**
   * Confirma que quien pide la baja es el dueño de la cuenta, no solo quien tenga
   * el token: contraseña para las cuentas con contraseña, ID token reciente para
   * las que entran solo con Google o Apple.
   */
  private async reauthenticate(
    user: {
      email?: string | null;
      password: string | null;
      provider: string | null;
      providerId: string | null;
      identities: { provider: string; subject: string }[];
    },
    input: DeleteAccountInput
  ): Promise<{ provedEmail: boolean }> {
    if (user.password) {
      if (typeof input.password !== 'string' || input.password.length === 0) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'REAUTH_REQUIRED',
          message: 'Escribe tu contraseña para eliminar tu cuenta.',
          methods: ['password'],
        });
      }
      const ok = await bcrypt.compare(input.password, user.password);
      // 403 y no 401: las apps leen 401 como «sesión vencida» y cerrarían la sesión.
      if (!ok) throw this.reauthFailed('La contraseña no es correcta.');
      return { provedEmail: false };
    }

    // Sin contraseña: el código que llega al correo de la cuenta basta (es como entró).
    if (input.code !== undefined && input.code !== null && input.code !== '') {
      if (!this.codeLogin || !user.email) throw this.reauthFailed('No pudimos validar el código.');
      await this.codeLogin.consumeCode(user.email, input.code);
      return { provedEmail: true };
    }

    const known = new Map<string, string>();
    for (const i of user.identities) known.set(`${i.provider}:${i.subject}`, i.provider);
    if (
      user.provider &&
      user.providerId &&
      (user.provider === 'google' || user.provider === 'apple')
    ) {
      known.set(`${user.provider}:${user.providerId}`, user.provider);
    }
    const social = [...new Set(known.values())];
    const methods = this.codeLogin && user.email && social.length ? [...social, 'code'] : social;
    if (social.length === 0) {
      if (this.codeLogin && user.email) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'REAUTH_REQUIRED',
          message: 'Pide el código que llega a tu correo y escríbelo para eliminar tu cuenta.',
          methods: ['code'],
        });
      }
      throw new ForbiddenException({
        statusCode: 403,
        code: 'NO_REAUTH_METHOD',
        message:
          'No podemos confirmar tu identidad desde la app. Escribe a soporte para eliminar tu cuenta.',
      });
    }

    const provider = input.provider;
    if (provider !== 'google' && provider !== 'apple') {
      throw new BadRequestException({
        statusCode: 400,
        code: 'REAUTH_REQUIRED',
        message: 'Confirma tu identidad con tu cuenta de Google o Apple.',
        methods,
      });
    }
    if (!input.idToken) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'REAUTH_REQUIRED',
        message: 'Confirma tu identidad con tu cuenta de Google o Apple.',
        methods,
      });
    }

    let claims;
    try {
      // Mismas pruebas de un solo uso que el inicio de sesión: nonce del servidor y token
      // que no se haya usado antes.
      claims = await this.proof.verify(provider as SocialProvider, input.idToken, {
        nonce: input.nonce,
        maxAgeSeconds: REAUTH_MAX_AGE_SECONDS,
      });
    } catch (err) {
      // Aquí también 403: un 401 hace que la app crea que la sesión venció y la cierre.
      if (err instanceof UnauthorizedException) {
        const body = err.getResponse() as { code?: string; message?: string };
        throw new ForbiddenException({
          statusCode: 403,
          code: body.code ?? 'REAUTH_FAILED',
          message: body.message ?? 'No pudimos confirmar tu identidad.',
        });
      }
      throw err;
    }
    // El token tiene que ser de ESTA cuenta, no de cualquier Google válido.
    if (!known.has(`${claims.provider}:${claims.subject}`)) {
      throw this.reauthFailed(
        `Esa cuenta de ${provider === 'apple' ? 'Apple' : 'Google'} no es la de tu perfil.`
      );
    }
    return { provedEmail: false };
  }

  private reauthFailed(message: string) {
    return new ForbiddenException({ statusCode: 403, code: 'REAUTH_FAILED', message });
  }

  /**
   * Boletos vigentes que la persona tiene hoy en eventos que aún no terminan.
   * «Hoy» = comprados por ella (orden suya) o recibidos por correo (transferencia).
   */
  private async futureTickets(
    db: Tx,
    user: { id: string; email: string },
    now: Date,
    ownsEmail: boolean
  ) {
    // Un evento sin hora de fin sigue «de hoy» hasta 12 h después de su inicio.
    const startedAfter = new Date(now.getTime() - 12 * 3_600_000);
    return db.ticket.findMany({
      where: {
        status: TicketStatus.SOLD,
        event: {
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
          OR: [{ endsAt: { gt: now } }, { endsAt: null, startsAt: { gt: startedAfter } }],
        },
        OR: this.ticketsOfAccount(user, ownsEmail),
      },
      select: {
        id: true,
        code: true,
        eventId: true,
        section: true,
        row: true,
        seatNumber: true,
        event: { select: { title: true, startsAt: true } },
      },
      orderBy: { event: { startsAt: 'asc' } },
      take: 500,
    });
  }

  /**
   * Boletos a nombre del correo de la cuenta. Sin el correo probado, solo los que además son suyos por cuenta (su
   * compra o una transferencia que aceptó): registrar un correo ajeno no alcanza los boletos de nadie.
   */
  private ticketsOfAccount(
    user: { id: string; email: string },
    ownsEmail: boolean
  ): Prisma.TicketWhereInput[] {
    const buyerEmail = emailEquals(user.email);
    const bought = { orderItem: { order: { userId: user.id } } };
    const received = {
      transfers: { some: { toUserId: user.id, status: 'ACCEPTED' as const } },
    };
    return [
      ...(ownsEmail
        ? [{ buyerEmail }]
        : [
            { buyerEmail, ...bought },
            { buyerEmail, ...received },
          ]),
      { buyerEmail: null, ...bought },
    ];
  }

  /**
   * Quita a la persona de todo lo que se conserva por contabilidad o por trazabilidad.
   * Va dentro de la misma transacción que las validaciones.
   *
   * Qué se CONSERVA a propósito: las filas de órdenes, boletos, escaneos, reembolsos y
   * facturas (CFDI: la ley obliga a guardarlas), los montos y las fechas. Qué se BORRA o
   * se anula: nombre, correo, teléfono, domicilio, CLABE y titular, IP, huella del
   * dispositivo, comentarios y todo correo que aparezca en la bitácora de la persona.
   */
  private async anonymize(
    tx: Tx,
    user: { id: string; email: string; organizationId: string | null; role?: UserRole },
    now: Date,
    ownsEmail: boolean
  ): Promise<{ orders: number; tickets: number }> {
    const email = deletedEmailFor(user.id);
    const original = emailEquals(user.email);
    const byEmail = <T>(clause: T): T[] => (ownsEmail ? [clause] : []);
    // El personal firma reembolsos e invitaciones con su correo: eso es suyo aunque no lo haya verificado.
    const ownRecords = ownsEmail || (!!user.role && user.role !== UserRole.CUSTOMER);

    // Órdenes: las de la cuenta y, con el correo probado, las que de cualquier cuenta se hicieron con él.
    const orders = await tx.order.updateMany({
      where: { OR: [{ userId: user.id }, ...byEmail({ buyerEmail: original })] },
      data: {
        buyerEmail: email,
        buyerName: DELETED_NAME,
        buyerPhone: null,
        billingAddress: null,
        // El enlace de acceso sin cuenta que se mandó por correo deja de abrir la orden.
        accessTokenHash: null,
        accessTokenAt: null,
        accessTokenPrevHash: null,
      },
    });
    // Boletos: se quedan, sin nombre ni correo del titular.
    const tickets = await tx.ticket.updateMany({
      where: { OR: this.ticketsOfAccount(user, ownsEmail) },
      data: { buyerName: null, buyerEmail: null },
    });
    await tx.ticketTransfer.updateMany({
      where: ownsEmail ? { toEmail: original } : { toUserId: user.id },
      data: { toEmail: email, message: null },
    });
    await tx.ticketTransfer.updateMany({
      where: { fromUserId: user.id },
      data: { message: null },
    });

    // Reventa: como vendedora (nombre y CLABE ya cobrada) y como compradora (correo y nombre).
    await tx.resaleListing.updateMany({
      where: { sellerId: user.id },
      data: { sellerName: DELETED_NAME },
    });
    await tx.resaleCheckout.updateMany({
      where: { listing: { sellerId: user.id } },
      data: { sellerClabe: null },
    });
    await tx.resaleCheckout.updateMany({
      where: { OR: [{ buyerId: user.id }, ...byEmail({ buyerEmail: original })] },
      data: { buyerEmail: email, buyerName: DELETED_NAME },
    });
    await tx.resaleOffer.updateMany({
      where: { OR: [{ buyerId: user.id }, ...byEmail({ buyerEmail: original })] },
      data: { buyerEmail: email },
    });

    // Pases de temporada y membresías compradas.
    await tx.seasonPassPurchase.updateMany({
      where: { OR: [{ userId: user.id }, ...byEmail({ buyerEmail: original })] },
      data: { buyerEmail: email, buyerName: DELETED_NAME },
    });
    await tx.membershipCheckout.updateMany({
      where: { OR: [{ userId: user.id }, ...byEmail({ buyerEmail: original })] },
      data: { buyerEmail: email, buyerName: DELETED_NAME },
    });
    await tx.membership.updateMany({
      where: { userId: user.id, status: 'ACTIVE' },
      data: { status: 'CANCELLED', cancelledAt: now },
    });

    // Invitaciones a una organización: las pendientes se borran; las aceptadas se conservan
    // (historial de la organización) con un correo inválido distinto por fila, porque
    // (organización, correo) es único.
    if (ownRecords) {
      await tx.orgInvitation.deleteMany({ where: { email: original, acceptedAt: null } });
      const accepted = await tx.orgInvitation.findMany({
        where: { email: original },
        select: { id: true },
      });
      for (const invitation of accepted) {
        await tx.orgInvitation.update({
          where: { id: invitation.id },
          data: { email: `deleted-invitation-${invitation.id}@deleted.invalid` },
        });
      }
    }

    // Reembolsos: la cuenta de depósito del comprador y quién los pidió o procesó.
    await tx.refund.updateMany({
      where: { order: { userId: user.id } },
      data: { payoutClabe: null, payoutAccountHolder: null, payoutClabeAt: null },
    });
    for (const column of ['requestedBy', 'processedBy'] as const) {
      await tx.refund.updateMany({
        where: { OR: [...(ownRecords ? [{ [column]: original }] : []), { [column]: user.id }] },
        data: { [column]: email },
      });
    }

    // Antifraude: IP y huella del dispositivo (y los correos que traiga su JSON).
    await tx.fraudFlag.updateMany({
      where: { OR: [{ userId: user.id }, { order: { userId: user.id } }] },
      data: { ipAddress: null, deviceFingerprint: null },
    });
    await tx.$executeRaw`UPDATE "FraudFlag" SET "metadata" = regexp_replace("metadata"::text, ${EMAIL_REGEX_SQL}, ${SCRUBBED_EMAIL}, 'g')::jsonb WHERE "userId" = ${user.id} AND "metadata" IS NOT NULL AND "metadata"::text LIKE '%@%'`;

    // Bitácora: se queda (es la trazabilidad), sin IP y sin ningún correo en su JSON.
    // Aplica a lo que la persona hizo (actor) y a lo que se hizo sobre su cuenta (sujeto).
    await tx.auditEvent.updateMany({
      where: { OR: [{ userId: user.id }, { entityType: 'User', entityId: user.id }] },
      data: { ipAddress: null },
    });
    await tx.$executeRaw`UPDATE "AuditEvent" SET "metadata" = regexp_replace("metadata"::text, ${EMAIL_REGEX_SQL}, ${SCRUBBED_EMAIL}, 'g')::jsonb WHERE ("userId" = ${user.id} OR ("entityType" = 'User' AND "entityId" = ${user.id})) AND "metadata" IS NOT NULL AND "metadata"::text LIKE '%@%'`;

    if (ownsEmail) await tx.waitlistEntry.deleteMany({ where: { email: original } });
    await tx.review.updateMany({ where: { userId: user.id }, data: { comment: null } });
    await tx.wishlist.deleteMany({ where: { userId: user.id } });
    // Sus teléfonos dejan de recibir avisos (20-12-2026).
    await tx.pushDevice.deleteMany({ where: { userId: user.id } });
    await tx.follow.deleteMany({ where: { userId: user.id } });
    await tx.saleAlert.deleteMany({ where: { userId: user.id } });
    await tx.cart.deleteMany({ where: { userId: user.id } });

    // Acceso: sesiones, permisos y portal de promotor fuera.
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.userPermission.deleteMany({ where: { userId: user.id } });
    await tx.eventPromoterAccess.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.userIdentity.deleteMany({ where: { userId: user.id } });

    // La cuenta: inactiva y sin nada de la persona. `updatedAt` se mueve solo, lo
    // que además invalida cualquier token emitido antes (JwtStrategy).
    await tx.user.update({
      where: { id: user.id },
      data: {
        email,
        emailVerified: false,
        emailVerifiedAt: null,
        firstName: DELETED_NAME,
        lastName: '',
        profileImage: null,
        phone: null,
        password: null,
        passwordResetToken: null,
        passwordResetAt: null,
        provider: null,
        providerId: null,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        resalePayoutClabe: null,
        resalePayoutClabeAt: null,
        lastLogin: null,
        role: UserRole.CUSTOMER,
        organizationId: null,
        active: false,
      },
    });

    return { orders: orders.count, tickets: tickets.count };
  }

  /** Bitácora sin datos personales: ids, rol y conteos. Ni correo, ni nombre, ni IP. */
  private async record(
    user: { id: string; role: UserRole; organizationId: string | null },
    metadata: Record<string, unknown>
  ) {
    try {
      await this.audit.log({
        action: 'auth.account.deleted',
        entityType: 'User',
        entityId: user.id,
        userId: user.id,
        organizationId: user.organizationId ?? undefined,
        metadata: { role: user.role, ...metadata },
      });
    } catch (err) {
      this.logger.warn(`No se pudo registrar la baja de la cuenta: ${(err as Error).message}`);
    }
  }
}
