import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SalesChannel, TicketStatus } from '@prisma/client';
import {
  buildQrPayload,
  deriveTicketKeyHex,
  signEventManifest,
  ticketManifestDigest,
  verifyTicketSignature,
} from '@boletera/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { ticketTypeLabel } from '../../common/buyer-types';
import { requireTicketQrSecret } from '../auth/jwt-secret';
import { accountEmail, HOLDER_ORDER_SELECT, holderOf, isMine } from '../../common/ticket-holder';
import { revokedKeysFor, signedByEpoch } from './access.revoked-keys';
import { doorNamesMatch } from './access.names';
import { accessMetadata, gateSlug, planGates, type GatesInput } from './access.gates';
import { MANIFEST_KEY_ROLES, isEventDay, keysExpireAt } from './access.manifest-keys';
import {
  SCAN_REASON_ENTRY,
  SCAN_REASON_EXIT,
  SCAN_REASON_REENTRY,
  accessConfigFromTicket,
  assertGateAllows,
  buildTicketPayload,
  isEntryReason,
  lastSuccessReason,
  reentryCount,
  summarizeGateTraffic,
  ticketIsInside,
} from './access.flow';
import {
  SCAN_REASON_ENTRY_UNDONE,
  SCAN_REASON_OFFLINE_DUPLICATE,
  SCAN_REASON_UNVERIFIED,
  SCAN_REASON_UNVERIFIED_MANUAL,
  UNDO_ENTRY_WINDOW_MS,
  UNVERIFIED_REASONS,
  readAccessConfig,
} from './access.ops';
import { assertNotSample, isSample, sampleRefusal } from '../../common/sample-event';
import { escapeLike } from '../../common/email-match';

/** Identidad del solicitante. Siempre sale del JWT, nunca del cuerpo (F2-14). */
export type Requester = {
  sub: string;
  email?: string;
  role?: string;
  organizationId?: string | null;
};

/**
 * Roles de ventanilla que pueden reimprimir el QR de un cliente (F2-04).
 * Es un caso real —el comprador llega sin batería o sin el correo— pero cada uso
 * queda auditado con actor, boleto y motivo: excepción explícita, nunca silenciosa.
 */
const QR_REISSUE_ROLES = new Set(['TAQUILLA', 'ADMIN', 'SUPER_ADMIN', 'VENUE_MANAGER']);

/** Tamaño máximo del lote de conciliación offline (F2-15). */
const MAX_SYNC_BATCH = 500;

/** Página por defecto y máxima del manifiesto. 45k boletos ≈ 45 páginas de 1000. */
const MANIFEST_PAGE_SIZE = 1000;
const MANIFEST_MAX_PAGE_SIZE = 5000;

/** Estados que un boleto puede tener y aun así presentarse en puerta. */
const MANIFEST_STATUSES = [TicketStatus.SOLD, TicketStatus.USED];

/**
 * Los identificadores son cuid (25 caracteres). Se acota antes de escribirlos en
 * `TicketScan`, porque los intentos fallidos se registran con el id que venía en
 * el QR y ese id es entrada no confiable.
 */
const MAX_ID_LENGTH = 64;
/** Tope de la lista de revisión de una función. */
const REVIEW_MAX_SCANS = 2000;

function reviewKind(reason: string | null) {
  if (reason === SCAN_REASON_UNVERIFIED) return 'UNVERIFIED' as const;
  if (reason === SCAN_REASON_UNVERIFIED_MANUAL) return 'MANUAL' as const;
  if (reason === SCAN_REASON_OFFLINE_DUPLICATE) return 'DUPLICATE' as const;
  return 'VERIFIED' as const;
}

type QrPayload = { t: string; e: string; s: string };

type ScanContext = {
  zoneId?: string;
  scannedBy: string;
  channel: string;
};

/** `ana.ruiz@mail.com` → `a***@mail.com`. */
function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.indexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

@Injectable()
export class AccessService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService
  ) {}

  /**
   * Escaneo en puerta (entrada, salida o reingreso).
   *
   * F2-06: antes esto era leer-validar-escribir. Con varias puertas abiertas y
   * ~500 escaneos/minuto, dos escáneres leían `SOLD` antes de que ninguno
   * escribiera, ambos pasaban la validación y ambos devolvían `success: true`:
   * el mismo boleto entraba dos veces. La rotación del QR cada 15 s no lo impide
   * porque las dos puertas ven la misma firma vigente.
   *
   * La transición `SOLD → USED` es ahora un único `updateMany` condicionado al
   * estado: la base decide el ganador y el perdedor obtiene `count === 0`.
   *
   * Salida y reingreso se distinguen en `TicketScan.reason` (EXIT / REENTRY /
   * ENTRY) sin migración. La config vive en `event.metadata.access`.
   */
  async scanTicket(params: {
    ticketCode?: string;
    qrPayload?: string;
    zoneId?: string;
    scannedBy: string;
    channel: string;
    /** Hora real del escaneo. Solo la usa la conciliación offline. */
    scannedAt?: Date;
    /**
     * Función que controla esta puerta. Si viene, un boleto de otra función se
     * rechaza ANTES de marcarlo usado: sin esto, un boleto de otro evento
     * entraba («Éxito») y además quedaba quemado para su propia función.
     */
    eventId?: string;
    /** Organización y rol del escáner (del JWT) para acotar `eventId`. */
    scannerOrganizationId?: string | null;
    scannerRole?: string;
    /** ENTRY (omisión) o EXIT para registrar una salida. */
    mode?: 'ENTRY' | 'EXIT';
    /** El personal ya vio el aviso «Ya entró una vez sin comprobar» y decide dejarlo pasar. */
    confirmUnverified?: boolean;
    /** Conciliación de un escaneo hecho sin red: no avisa, solo anota. */
    offline?: boolean;
  }) {
    // Auditoría 19-12-2026: `ticketCode` llegaba tal cual a Prisma; un objeto como
    // {"startsWith":"BLT-"} sacaba boletos ajenos. Solo texto corto.
    if (
      params.ticketCode !== undefined &&
      (typeof params.ticketCode !== 'string' || params.ticketCode.length > 64)
    ) {
      throw new BadRequestException('ticketCode inválido');
    }
    if (
      params.qrPayload !== undefined &&
      (typeof params.qrPayload !== 'string' || params.qrPayload.length > 2048)
    ) {
      throw new BadRequestException('qrPayload inválido');
    }
    if (params.eventId) {
      await this.assertGateEvent(params.eventId, params.scannerOrganizationId, params.scannerRole);
    }
    const scannedAt = params.scannedAt ?? new Date();
    const mode = params.mode === 'EXIT' ? 'EXIT' : 'ENTRY';
    // Se valida antes de tocar el boleto: `TicketScan.zoneId` es clave foránea y
    // una zona inventada convertiría el registro del escaneo en un 500.
    const zoneId = await this.resolveZoneId(params.zoneId);
    const context: ScanContext = {
      zoneId,
      scannedBy: params.scannedBy,
      channel: params.channel,
    };

    let ticketId: string | undefined;
    if (params.qrPayload) {
      const parsed = this.parseQrPayload(params.qrPayload);

      // La version de la clave se lee de la BASE, no del QR: si viniera en el
      // payload, quien regalo el boleto solo tendria que mandar la suya para
      // seguir entrando. Es el dato que invalida su copia.
      const version = await this.prisma.ticket.findUnique({
        where: { id: parsed.t },
        select: { keyEpoch: true },
      });

      const valid = verifyTicketSignature(
        parsed.t,
        parsed.e,
        parsed.s,
        requireTicketQrSecret(),
        version?.keyEpoch ?? 0
      );
      if (!valid) {
        // Se registra con el id que venía en el QR: un mismo id apareciendo con
        // firmas inválidas en varias puertas es la señal de un intento de clonado.
        // Un id que no existe no se puede anotar (llave foránea).
        if (version) {
          await this.recordScan(
            parsed.t,
            context,
            false,
            'Invalid or expired QR signature',
            scannedAt
          );
        }
        throw new BadRequestException('Invalid or expired QR');
      }
      ticketId = parsed.t;
    }

    if (!ticketId && !params.ticketCode) {
      throw new BadRequestException('ticketCode or qrPayload is required');
    }

    // Se prefiere el id del QR ya verificado; `ticketCode` es la entrada manual
    // de ventanilla y no lleva firma.
    const ticket = await this.prisma.ticket.findFirst({
      where: ticketId ? { id: ticketId } : { code: params.ticketCode },
      include: {
        event: { select: { title: true, metadata: true, organizationId: true, esMuestra: true } },
        offer: { select: { name: true, zone: true } },
        orderItem: { select: { buyerTypeName: true, buyerTypeDoorNote: true } },
      },
    });

    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    // Auditoría 19-12-2026: sin `eventId` cualquier escáner de cualquier organización
    // quemaba boletos de otra. La puerta solo ve boletos de su propia organización.
    if (
      params.scannerRole !== 'SUPER_ADMIN' &&
      ticket.event.organizationId !== params.scannerOrganizationId
    ) {
      await this.recordScan(ticket.id, context, false, 'Other organization', scannedAt);
      throw new NotFoundException('Ticket not found');
    }

    // Un boleto de muestra no abre la puerta, con o sin función elegida; no se marca como usado.
    if (isSample(ticket.event)) {
      await this.recordScan(ticket.id, context, false, 'Sample ticket', scannedAt);
      throw sampleRefusal('gate');
    }

    if (params.eventId && ticket.eventId !== params.eventId) {
      await this.recordScan(ticket.id, context, false, 'Wrong event', scannedAt);
      throw new BadRequestException({
        statusCode: 400,
        code: 'WRONG_EVENT',
        message: `El boleto es de otra función: ${ticket.event.title}`,
        ticketCode: ticket.code,
        ticketEventTitle: ticket.event.title,
      });
    }

    // El rechazo también dice de quién es el boleto y dónde se sienta: la puerta lo necesita
    // para orientar a la persona sin volver a buscarla.
    const payload = buildTicketPayload(ticket);
    const accessCfg = accessConfigFromTicket(ticket);
    const gateCheck = assertGateAllows(zoneId, ticket, accessCfg);
    if (gateCheck.ok === false) {
      await this.recordScan(ticket.id, context, false, 'Wrong gate', scannedAt);
      throw new BadRequestException({
        statusCode: 400,
        code: 'WRONG_GATE',
        message: `Este boleto entra por la puerta ${gateCheck.label.replace(/^puerta\s+/i, '')}`,
        correctGateLabel: gateCheck.label,
        ticketCode: ticket.code,
        ticket: payload,
      });
    }

    if (mode === 'EXIT') {
      const left = await this.passOnce(ticket.id, async (tx) => {
        if (!(await ticketIsInside(tx, ticket.id, ticket.status))) return false;
        await this.recordScan(ticket.id, context, true, SCAN_REASON_EXIT, scannedAt, tx);
        return true;
      });
      if (!left) {
        await this.recordScan(ticket.id, context, false, 'Not inside', scannedAt);
        throw new BadRequestException({
          statusCode: 400,
          code: 'NOT_INSIDE',
          message: 'Este boleto no está dentro del recinto',
          ticketCode: ticket.code,
        });
      }
      await this.audit.log({
        action: 'ticket.exit',
        entityType: 'Ticket',
        entityId: ticket.id,
        userId: params.scannedBy,
        metadata: { zoneId, channel: params.channel },
      });
      return { success: true, action: 'EXIT' as const, ticket: payload };
    }

    // Reingreso: ya USED, última acción fue salida, y el evento lo permite.
    if (ticket.status === TicketStatus.USED && accessCfg.reentryAllowed) {
      const reentry = await this.passOnce(ticket.id, async (tx) => {
        if ((await lastSuccessReason(tx, ticket.id)) !== SCAN_REASON_EXIT) return 0;
        const used = await reentryCount(tx, ticket.id);
        if (used >= accessCfg.maxReentries) return 0;
        await this.recordScan(ticket.id, context, true, SCAN_REASON_REENTRY, scannedAt, tx);
        return used + 1;
      });
      if (reentry) {
        await this.audit.log({
          action: 'ticket.reentry',
          entityType: 'Ticket',
          entityId: ticket.id,
          userId: params.scannedBy,
          metadata: { zoneId, channel: params.channel, reentry },
        });
        return { success: true, action: 'REENTRY' as const, ticket: payload };
      }
    }

    // Con un QR firmado y vigente (ya verificado arriba) es el titular: entra como siempre. El aviso es para lo que
    // no lleva firma: el código del PDF o del boleto impreso, escrito o leído.
    const unsigned = !params.qrPayload;
    if (
      unsigned &&
      ticket.status === TicketStatus.SOLD &&
      !params.offline &&
      !params.confirmUnverified
    ) {
      await this.warnIfEnteredUnverified(ticket.id, ticket.code, payload);
    }

    const claimed = await this.claimTicket(ticket.id, scannedAt);

    if (!claimed) {
      const failure = await this.describeFailedClaim(ticket.id);
      const reason =
        params.offline && failure.alreadyUsed ? SCAN_REASON_OFFLINE_DUPLICATE : failure.reason;
      await this.recordScan(ticket.id, context, false, reason, scannedAt);

      if (failure.alreadyUsed) {
        // 409, no 400: para el operador de puerta "ya escaneado" es información
        // distinta de "no válido" — uno se resuelve llamando a supervisión, el
        // otro rechazando al portador.
        throw new ConflictException({
          statusCode: 409,
          code: 'TICKET_ALREADY_SCANNED',
          message: failure.message,
          ticketCode: ticket.code,
          firstScanAt: failure.firstScanAt,
          firstScanZoneId: failure.firstScanZoneId,
          firstScanBy: failure.firstScanBy,
          firstScanZoneName: failure.firstScanZoneName,
          firstScanByName: failure.firstScanByName,
          ticket: payload,
        });
      }

      throw new BadRequestException(failure.message);
    }

    await this.recordScan(ticket.id, context, true, SCAN_REASON_ENTRY, scannedAt);

    await this.audit.log({
      action: 'ticket.scan',
      entityType: 'Ticket',
      entityId: ticket.id,
      userId: params.scannedBy,
      metadata: { zoneId, channel: params.channel },
    });

    return {
      success: true,
      action: 'ENTRY' as const,
      ticket: payload,
    };
  }

  /**
   * Búsqueda manual por nombre, correo o folio para quien no trae el teléfono.
   */
  async searchTickets(
    eventId: string,
    q: string,
    scope: { organizationId?: string | null; role?: string }
  ) {
    await this.assertGateEvent(eventId, scope.organizationId, scope.role);
    const needle = q.trim();
    if (needle.length < 2) {
      throw new BadRequestException('Escribe al menos 2 caracteres para buscar');
    }
    const rows = await this.prisma.ticket.findMany({
      where: {
        eventId,
        status: { in: [TicketStatus.SOLD, TicketStatus.USED, TicketStatus.RESOLD] },
        OR: [
          { code: { equals: needle, mode: 'insensitive' } },
          { code: { contains: needle, mode: 'insensitive' } },
          { buyerName: { contains: needle, mode: 'insensitive' } },
          { buyerEmail: { contains: escapeLike(needle), mode: 'insensitive' } },
        ],
      },
      take: 20,
      orderBy: { buyerName: 'asc' },
      include: {
        offer: { select: { name: true, zone: true } },
        orderItem: { select: { buyerTypeName: true, buyerTypeDoorNote: true } },
      },
    });
    // 19-12-2026: la puerta pedía saber cuándo y por cuál puerta entró cada boleto.
    const scans = rows.length
      ? await this.prisma.ticketScan.findMany({
          where: { ticketId: { in: rows.map((t) => t.id) }, success: true },
          orderBy: { scannedAt: 'asc' },
          select: {
            ticketId: true,
            scannedAt: true,
            reason: true,
            zone: { select: { name: true } },
          },
        })
      : [];
    const history = new Map<
      string,
      {
        firstEntry?: { at: Date; gate: string | null };
        last?: { action: string; at: Date; gate: string | null };
      }
    >();
    for (const scan of scans) {
      const entry = history.get(scan.ticketId) ?? {};
      const action = scan.reason === 'EXIT' ? 'EXIT' : 'ENTRY';
      const gate = scan.zone?.name ?? null;
      if (action === 'ENTRY' && !entry.firstEntry) entry.firstEntry = { at: scan.scannedAt, gate };
      entry.last = { action, at: scan.scannedAt, gate };
      history.set(scan.ticketId, entry);
    }
    return {
      tickets: rows.map((t) => ({
        id: t.id,
        code: t.code,
        buyerName: t.buyerName,
        // Enmascarado: un escáner no necesita el correo completo de cada asistente.
        buyerEmail: maskEmail(t.buyerEmail),
        enteredAt: history.get(t.id)?.firstEntry?.at ?? null,
        enteredGate: history.get(t.id)?.firstEntry?.gate ?? null,
        lastScan: history.get(t.id)?.last ?? null,
        section: t.section,
        row: t.row,
        seatNumber: t.seatNumber,
        status: t.status,
        holderName: t.buyerName?.trim() || null,
        ticketType: ticketTypeLabel(
          t.offer?.name || t.offer?.zone || null,
          t.orderItem?.buyerTypeName
        ),
        doorNote: t.orderItem?.buyerTypeName ? t.orderItem.buyerTypeDoorNote?.trim() || null : null,
      })),
    };
  }

  /**
   * Admisión (o salida) tras confirmar el nombre del titular. Queda en bitácora.
   */
  async confirmManualAdmit(params: {
    eventId: string;
    ticketId: string;
    confirmedName: string;
    scannedBy: string;
    zoneId?: string;
    channel: string;
    scannerOrganizationId?: string | null;
    scannerRole?: string;
    mode?: 'ENTRY' | 'EXIT';
  }) {
    await this.assertGateEvent(params.eventId, params.scannerOrganizationId, params.scannerRole);
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: params.ticketId, eventId: params.eventId },
      select: { id: true, code: true, buyerName: true },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    // Sin acentos ni mayúsculas: «José Pérez» y «JOSE PEREZ» son la misma persona (ver access.names.ts).
    if (!doorNamesMatch(ticket.buyerName, params.confirmedName)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CONFIRMED_NAME_MISMATCH',
        message: 'El nombre no coincide con el titular del boleto',
      });
    }

    await this.audit.log({
      action: 'access.manual_lookup_admit',
      entityType: 'Ticket',
      entityId: ticket.id,
      userId: params.scannedBy,
      metadata: {
        confirmedName: params.confirmedName.trim(),
        mode: params.mode ?? 'ENTRY',
        zoneId: params.zoneId,
        channel: params.channel,
      },
    });

    return this.scanTicket({
      ticketCode: ticket.code,
      zoneId: params.zoneId,
      scannedBy: params.scannedBy,
      channel: params.channel,
      eventId: params.eventId,
      scannerOrganizationId: params.scannerOrganizationId,
      scannerRole: params.scannerRole,
      mode: params.mode === 'EXIT' ? 'EXIT' : 'ENTRY',
      confirmUnverified: true,
    });
  }

  /**
   * QR rotativo de un boleto.
   *
   * F2-04: este endpoint solo pedía sesión iniciada y devolvía el payload firmado
   * —exactamente el que acepta `scanTicket`— de cualquier boleto. Como el primer
   * escaneo marca `USED`, bastaba pedir el QR ajeno y entrar antes que el
   * comprador para dejarle fuera. Ahora se exige propiedad, con una excepción de
   * ventanilla auditada.
   */
  async getQrForTicket(
    ticketId: string,
    requester: Requester,
    opts: { reason?: string; ipAddress?: string } = {}
  ) {
    if (!requester?.sub) throw new ForbiddenException('Authenticated user required');

    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        orderItem: {
          select: { order: { select: HOLDER_ORDER_SELECT } },
        },
        event: { select: { organizationId: true } },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');

    const order = ticket.orderItem?.order;
    // El titular es quien tiene el boleto HOY, no quien pagó la orden: al transferir o revender cambia. Misma regla
    // que la cartera (`common/ticket-holder`); el correo solo vale verificado.
    const [holder, account] = await Promise.all([
      holderOf(this.prisma, ticket.id, order),
      accountEmail(this.prisma, requester.sub),
    ]);
    const isOwner = isMine(
      { userId: requester.sub, verified: account?.verified ?? null },
      holder,
      ticket.buyerEmail,
      order?.buyerEmail
    );

    if (!isOwner) {
      if (!QR_REISSUE_ROLES.has(requester.role ?? '')) {
        // Mismo mensaje que un boleto inexistente daría pistas de enumeración;
        // aquí el boleto sí existe, así que se responde 403 sin más detalle.
        throw new ForbiddenException('You are not the holder of this ticket');
      }
      // Auditoría 19-12-2026: la reimpresión de ventanilla no cotejaba organización.
      if (
        requester.role !== 'SUPER_ADMIN' &&
        ticket.event?.organizationId !== requester.organizationId
      ) {
        throw new ForbiddenException('You are not the holder of this ticket');
      }

      await this.audit.log({
        action: 'access.qr.reissued_by_staff',
        entityType: 'Ticket',
        entityId: ticket.id,
        userId: requester.sub,
        ipAddress: opts.ipAddress,
        metadata: {
          actorRole: requester.role,
          actorEmail: requester.email,
          reason: opts.reason ?? 'not provided',
          orderUserId: order?.userId ?? null,
        },
      });
    }

    return {
      // Con la época del boleto: sin ella, el QR de un boleto transferido nunca validaba.
      payload: buildQrPayload(
        ticket.id,
        ticket.eventId,
        requireTicketQrSecret(),
        ticket.keyEpoch ?? 0
      ),
      reissuedByStaff: !isOwner,
    };
  }

  /**
   * Manifiesto firmado del evento (F2-15, primer escalón).
   *
   * Sin esto, cada escaneo es un viaje a la base y una caída de la red del recinto
   * detiene la fila entera. Con el manifiesto descargado antes de abrir puertas, el
   * dispositivo puede decidir sin red si un id pertenece al evento y en qué estado
   * estaba, y encolar el escaneo para `syncOfflineScans`.
   *
   * Se devuelven solo `id`, estado abreviado y una huella de 12 hex: 45k boletos
   * caben en ~2 MB de JSON, que con gzip de transporte baja a unos cientos de KB.
   *
   * CLAVES DE FIRMA (`k`, opcional): con `withKeys` cada entrada trae la clave por
   * boleto con la que se firma su QR rotativo (la misma que ya recibe el comprador
   * en su cartera, `deriveTicketKeyHex`), para que el teléfono de la puerta valide la
   * firma SIN señal. Decisión de Adam (13-12-2026): solo si el evento es de hoy, solo
   * a roles de puerta de la organización del evento, y la app las borra al terminar.
   * Sin `withKeys` la respuesta es la de siempre (la taquilla web guarda cada entrada
   * tal cual en IndexedDB y no debe acabar con claves ahí). `k` no entra en `signature`:
   * el teléfono no tiene el secreto para verificarla de todos modos; el canal es TLS
   * más el token de sesión.
   */
  async getEventManifest(
    eventId: string,
    scope: { organizationId?: string | null; role?: string; userId?: string },
    opts: { cursor?: string; limit?: number; withKeys?: boolean } = {},
    now: Date = new Date()
  ) {
    // Defensa en profundidad: el controlador ya filtra por rol, el servicio no confía en él.
    if (!MANIFEST_KEY_ROLES.has(scope.role ?? '')) {
      throw new ForbiddenException('Tu rol no puede descargar la lista de la puerta');
    }

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        organizationId: true,
        startsAt: true,
        endsAt: true,
        timezone: true,
        status: true,
        esMuestra: true,
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    // Misma regla que el resto de la puerta (assertGateEvent): solo SUPER_ADMIN cruza organizaciones.
    if (scope.role !== 'SUPER_ADMIN') {
      if (!scope.organizationId || event.organizationId !== scope.organizationId) {
        throw new ForbiddenException('Esta función es de otra organización');
      }
    }
    assertNotSample(event, 'gate');

    // Las claves salen solo para el personal de puerta de la organización DUEÑA del
    // evento (un SUPER_ADMIN ajeno ve la lista pero no recibe ninguna clave), solo el
    // día del evento y nunca de uno cancelado.
    let keys: { included: boolean; expiresAt: string | null; reason?: string } = {
      included: false,
      expiresAt: null,
    };
    if (opts.withKeys) {
      if (!scope.organizationId || event.organizationId !== scope.organizationId) {
        keys = { included: false, expiresAt: null, reason: 'OTHER_ORGANIZATION' };
      } else if (event.status === 'CANCELLED') {
        keys = { included: false, expiresAt: null, reason: 'EVENT_CANCELLED' };
      } else if (!isEventDay(event, now)) {
        keys = { included: false, expiresAt: null, reason: 'NOT_EVENT_DAY' };
      } else {
        keys = { included: true, expiresAt: keysExpireAt(event).toISOString() };
      }
    }

    const limit = Math.min(
      Math.max(Number(opts.limit) || MANIFEST_PAGE_SIZE, 1),
      MANIFEST_MAX_PAGE_SIZE
    );

    // Se pide un elemento de más para saber si hay página siguiente sin contar.
    const rows = await this.prisma.ticket.findMany({
      where: { eventId, status: { in: MANIFEST_STATUSES } },
      select: { id: true, status: true, keyEpoch: true },
      orderBy: { id: 'asc' },
      take: limit + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    });

    const page = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? (page[page.length - 1]?.id ?? null) : null;

    const secret = requireTicketQrSecret();
    const issuedAt = now.toISOString();
    const entries = page.map((t) => ({
      id: t.id,
      st: t.status === TicketStatus.USED ? 'U' : 'S',
      h: ticketManifestDigest(t.id, eventId, t.status, secret),
    }));
    // Claves que ya no abren (boletos regalados o vendidos): la puerta sin red rechaza el QR de quien lo dio. No van
    // en `signature`, como `k`.
    const listed = entries.map((e, i) => {
      const revoked = revokedKeysFor(e.id, eventId, secret, page[i].keyEpoch);
      return revoked.length ? { ...e, rk: revoked } : e;
    });

    if (keys.included) {
      await this.audit.log({
        action: 'access.manifest.keys_issued',
        entityType: 'Event',
        entityId: eventId,
        organizationId: event.organizationId,
        userId: scope.userId,
        metadata: {
          role: scope.role,
          count: page.length,
          firstPage: !opts.cursor,
          expiresAt: keys.expiresAt,
        },
      });
    }

    return {
      v: 1,
      eventId,
      issuedAt,
      count: entries.length,
      nextCursor,
      // La época de la clave sale de la base (cambia al transferir el boleto): con otra
      // época el teléfono validaría un código que la puerta online rechaza.
      entries: keys.included
        ? listed.map((e, i) => ({
            ...e,
            k: deriveTicketKeyHex(e.id, eventId, secret, page[i].keyEpoch ?? 0),
          }))
        : listed,
      signature: signEventManifest(eventId, issuedAt, entries, secret),
      // Solo se anuncia cuando se pidieron las claves, para no cambiar la forma de siempre.
      ...(opts.withKeys ? { keys } : {}),
    };
  }

  /**
   * Conciliación de escaneos hechos sin red (F2-15, primer escalón).
   *
   * Aplica la misma transición atómica que la puerta online, conservando la hora
   * real del escaneo. Un boleto escaneado en dos puertas distintas mientras había
   * corte NO invalida el lote: se registran ambos intentos en `TicketScan` y el
   * segundo sale en `conflicts` para que operaciones lo revise. Fallar el lote
   * entero por un duplicado dejaría sin registrar cientos de entradas legítimas.
   */
  async syncOfflineScans(params: {
    scannedBy: string;
    channel: string;
    scannerOrganizationId?: string | null;
    scannerRole?: string;
    scans: {
      ticketId: string;
      /** Para lo leído sin `ticketId`: el código del PDF o impreso, leído o escrito. No trae firma. */
      ticketCode?: string;
      /** La función de la puerta que leyó: un boleto de otra no se quema ni se anota como entrada. */
      eventId?: string;
      scannedAt?: string | Date;
      zoneId?: string;
      mode?: string;
      /** Firma del QR leído sin red (`v2.…`). Los escáneres sin actualizar no la mandan. */
      signature?: string;
      /** El personal de la puerta lo dejó pasar a mano («Sin comprobar»). */
      manual?: boolean;
    }[];
  }) {
    const scans = params.scans;
    if (!Array.isArray(scans) || scans.length === 0) {
      throw new BadRequestException('scans must be a non-empty array');
    }
    if (scans.length > MAX_SYNC_BATCH) {
      throw new BadRequestException(`Batch too large: at most ${MAX_SYNC_BATCH} scans per request`);
    }

    const knownZones = await this.loadKnownZones(scans.map((s) => s.zoneId));

    const accepted: { ticketId: string; scannedAt: string }[] = [];
    const conflicts: {
      ticketId: string;
      attemptedAt: string;
      attemptedZoneId?: string;
      firstScanAt: string | null;
      firstScanZoneId: string | null;
      firstScanBy: string | null;
      firstScanZoneName: string | null;
      firstScanByName: string | null;
    }[] = [];
    const rejected: { ticketId: string; reason: string }[] = [];
    const unverified: { ticketId: string; scannedAt: string }[] = [];

    // Secuencial a propósito: 500 escrituras en paralelo agotarían el pool de
    // conexiones justo cuando las puertas que sí tienen red están en su pico.
    for (const scan of scans) {
      let ticketId = typeof scan.ticketId === 'string' ? scan.ticketId.trim() : '';
      const code = !ticketId && typeof scan.ticketCode === 'string' ? scan.ticketCode.trim() : '';
      const allOrgs = params.scannerRole === 'SUPER_ADMIN';
      if (code && code.length <= MAX_ID_LENGTH) {
        // Un código de otra organización no existe para esta puerta: ni se anota ni se dice de qué boleto es.
        const byCode = await this.prisma.ticket.findFirst({
          where: {
            code,
            ...(allOrgs ? {} : { event: { organizationId: params.scannerOrganizationId ?? '' } }),
          },
          select: { id: true },
        });
        if (!byCode) {
          rejected.push({ ticketId: '', reason: 'Ticket not found' });
          continue;
        }
        ticketId = byCode.id;
      }
      if (!ticketId || ticketId.length > MAX_ID_LENGTH) {
        rejected.push({ ticketId: '', reason: 'Missing or malformed ticketId' });
        continue;
      }

      if (scan.zoneId && !knownZones.has(scan.zoneId)) {
        rejected.push({ ticketId, reason: `Unknown zone: ${scan.zoneId}` });
        continue;
      }

      // Un reloj desajustado en el dispositivo no debe descartar una entrada real.
      const scannedAt = this.parseScanDate(scan.scannedAt) ?? new Date();
      const context: ScanContext = {
        zoneId: scan.zoneId,
        scannedBy: params.scannedBy,
        channel: params.channel,
      };
      const mode = scan.mode?.toUpperCase() === 'EXIT' ? 'EXIT' : 'ENTRY';

      const ticket = await this.prisma.ticket.findUnique({
        where: { id: ticketId },
        include: {
          event: {
            select: { title: true, metadata: true, organizationId: true, esMuestra: true },
          },
          offer: { select: { name: true, zone: true } },
        },
      });
      // Sin boleto no hay a qué colgar el registro: anotarlo violaba la llave foránea y tumbaba el lote entero.
      if (!ticket) {
        rejected.push({ ticketId, reason: 'Ticket not found' });
        continue;
      }

      const ownOrg = allOrgs || ticket.event.organizationId === params.scannerOrganizationId;
      if (ownOrg && scan.eventId && ticket.eventId !== scan.eventId) {
        await this.recordScan(ticketId, context, false, 'Wrong event', scannedAt);
        rejected.push({ ticketId, reason: 'WRONG_EVENT' });
        continue;
      }

      // Sin red solo quema el boleto la firma de la clave que tenía su titular a esa hora. Sin firma, con una vieja o
      // inválida (QR inventado con el id público, captura de quien lo dio, escáner sin actualizar) la entrada queda
      // anotada como «sin comprobar» y el boleto sigue siendo de quien lo compró.
      const holder = await this.holderProof(ticket, scan.signature, scannedAt);
      if (!holder.proven) {
        // Un pase a mano se anota aunque el boleto ya haya entrado bien por otra puerta: el panel enseña los dos.
        const claimable =
          mode === 'ENTRY' &&
          (ticket.status === TicketStatus.SOLD ||
            (scan.manual === true && ticket.status === TicketStatus.USED)) &&
          !isSample(ticket.event) &&
          ownOrg;
        if (claimable) {
          await this.recordUnverified(ticketId, context, scan.manual === true, scannedAt);
          unverified.push({ ticketId, scannedAt: scannedAt.toISOString() });
          continue;
        }
        // La firma de quien ya no tiene el boleto tampoco lo saca ni lo hace reingresar.
        if (ownOrg && holder.transferred && (mode === 'ENTRY' || scan.signature)) {
          await this.recordScan(ticketId, context, false, 'Transferred ticket (old QR)', scannedAt);
          rejected.push({ ticketId, reason: 'TICKET_TRANSFERRED' });
          continue;
        }
      }

      // La puerta vuelve a mandar lo que no supo si llegó: el mismo escaneo no es otra persona.
      const repeated = await this.prisma.ticketScan.findFirst({
        where: {
          ticketId,
          scannedAt,
          scannedBy: params.scannedBy,
          OR: [{ success: true }, { reason: SCAN_REASON_OFFLINE_DUPLICATE }],
        },
        select: { success: true },
      });
      if (repeated?.success) {
        accepted.push({ ticketId, scannedAt: scannedAt.toISOString() });
        continue;
      }

      try {
        // Sin eventId: el lote offline ya se acotó al descargar el manifiesto;
        // assertGateEvent pediría organización y rompería la conciliación.
        await this.scanTicket({
          ticketCode: ticket.code,
          zoneId: scan.zoneId,
          scannedBy: params.scannedBy,
          channel: params.channel,
          scannedAt,
          mode,
          scannerOrganizationId: params.scannerOrganizationId ?? null,
          scannerRole: params.scannerRole,
          offline: true,
        });
        accepted.push({ ticketId, scannedAt: scannedAt.toISOString() });
        if (scan.manual === true) {
          await this.audit.log({
            action: 'ticket.manual_let_in',
            entityType: 'Ticket',
            entityId: ticketId,
            userId: params.scannedBy,
            metadata: { zoneId: scan.zoneId, scannedAt: scannedAt.toISOString() },
          });
        }
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'getResponse' in err
            ? ((err as { getResponse: () => unknown }).getResponse() as { code?: string })?.code
            : undefined;
        if (code === 'TICKET_ALREADY_SCANNED') {
          const failure = await this.describeFailedClaim(ticketId);
          conflicts.push({
            ticketId,
            attemptedAt: scannedAt.toISOString(),
            attemptedZoneId: scan.zoneId,
            firstScanAt: failure.firstScanAt,
            firstScanZoneId: failure.firstScanZoneId,
            firstScanBy: failure.firstScanBy,
            firstScanZoneName: failure.firstScanZoneName,
            firstScanByName: failure.firstScanByName,
          });
        } else {
          const reason =
            err instanceof Error
              ? err.message
              : typeof err === 'object' && err && 'message' in err
                ? String((err as { message: unknown }).message)
                : 'Rejected';
          rejected.push({ ticketId, reason });
        }
      }
    }

    // Un evento de auditoría por lote, no por escaneo: 500 filas por sincronización
    // ahogarían la bitácora justo cuando hay que leerla.
    await this.audit.log({
      action: 'access.scans.sync',
      entityType: 'TicketScan',
      userId: params.scannedBy,
      metadata: {
        channel: params.channel,
        received: scans.length,
        accepted: accepted.length,
        conflicts: conflicts.length,
        rejected: rejected.length,
        unverified: unverified.length,
        unverifiedTicketIds: unverified.map((u) => u.ticketId),
        conflictTicketIds: conflicts.map((c) => c.ticketId),
      },
    });

    return {
      received: scans.length,
      accepted,
      conflicts,
      rejected,
      unverified,
    };
  }

  /**
   * Candado real de la entrada: la condición `status: SOLD` viaja dentro del
   * `UPDATE`, así que la base serializa a los competidores y solo una puerta
   * obtiene `count === 1`.
   */
  /** Entradas sin red que hay que revisar: sin comprobar, a mano o repetidas, con todas las del mismo boleto. */
  async listForReview(eventId: string, scope: { organizationId?: string | null; role?: string }) {
    await this.assertGateEvent(eventId, scope.organizationId, scope.role);
    const flagged = await this.prisma.ticketScan.findMany({
      where: {
        reason: { in: [...UNVERIFIED_REASONS, SCAN_REASON_OFFLINE_DUPLICATE] },
        ticket: { eventId },
      },
      select: { ticketId: true },
      orderBy: { scannedAt: 'desc' },
      take: REVIEW_MAX_SCANS,
    });
    const ticketIds = [...new Set(flagged.map((f) => f.ticketId))];
    if (!ticketIds.length) return { eventId, items: [] };

    const [tickets, scans] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { id: { in: ticketIds } },
        select: {
          id: true,
          code: true,
          status: true,
          section: true,
          row: true,
          seatNumber: true,
          buyerName: true,
        },
      }),
      this.prisma.ticketScan.findMany({
        where: {
          ticketId: { in: ticketIds },
          OR: [
            { success: true, reason: SCAN_REASON_ENTRY },
            { reason: { in: [...UNVERIFIED_REASONS, SCAN_REASON_OFFLINE_DUPLICATE] } },
          ],
        },
        select: {
          ticketId: true,
          scannedAt: true,
          scannedBy: true,
          success: true,
          reason: true,
          zone: { select: { name: true } },
        },
        orderBy: { scannedAt: 'asc' },
      }),
    ]);
    const staff = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(scans.map((s) => s.scannedBy))] } },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    const staffName = new Map(
      staff.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email])
    );
    const byId = new Map(tickets.map((t) => [t.id, t]));

    return {
      eventId,
      items: ticketIds.map((ticketId) => {
        const seen = new Set<string>();
        const ticket = byId.get(ticketId);
        return {
          ticketId,
          code: ticket?.code ?? null,
          buyerName: ticket?.buyerName ?? null,
          section: ticket?.section ?? null,
          row: ticket?.row ?? null,
          seatNumber: ticket?.seatNumber ?? null,
          ticketStatus: ticket?.status ?? null,
          entries: scans
            .filter((s) => s.ticketId === ticketId)
            // El mismo lote mandado dos veces no es otra persona.
            .filter((s) => {
              const key = `${s.scannedAt.getTime()}:${s.scannedBy}`;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            })
            .map((s) => ({
              at: s.scannedAt.toISOString(),
              gate: s.zone?.name ?? null,
              staff: staffName.get(s.scannedBy) ?? null,
              kind: reviewKind(s.reason),
            })),
        };
      }),
    };
  }

  private async recordUnverified(
    ticketId: string,
    context: ScanContext,
    manual: boolean,
    scannedAt: Date
  ) {
    const already = await this.prisma.ticketScan.findFirst({
      where: {
        ticketId,
        scannedAt,
        scannedBy: context.scannedBy,
        reason: { in: UNVERIFIED_REASONS },
      },
      select: { id: true },
    });
    if (already) return;
    const reason = manual ? SCAN_REASON_UNVERIFIED_MANUAL : SCAN_REASON_UNVERIFIED;
    await this.recordScan(ticketId, context, false, reason, scannedAt);
  }

  /** Alguien ya pasó sin red con este boleto y no se pudo comprobar: se avisa y decide el personal. */
  private async warnIfEnteredUnverified(ticketId: string, ticketCode: string, ticket: unknown) {
    const first = await this.prisma.ticketScan.findFirst({
      where: { ticketId, reason: { in: UNVERIFIED_REASONS } },
      orderBy: { scannedAt: 'asc' },
      select: { scannedAt: true, zoneId: true, scannedBy: true },
    });
    if (!first) return;
    const names = await this.scanNames(first.zoneId, first.scannedBy);
    // 400 y no 409: los escáneres ya publicados pintan cualquier 409 como «YA ENTRÓ» sin leer `message`.
    throw new BadRequestException({
      statusCode: 400,
      code: 'TICKET_ENTERED_UNVERIFIED',
      message: 'Ya entró una vez sin comprobar. Revisa al cliente y decide',
      ticketCode,
      firstScanAt: first.scannedAt.toISOString(),
      firstScanZoneId: first.zoneId,
      firstScanBy: first.scannedBy,
      firstScanZoneName: names.zone,
      firstScanByName: names.staff,
      ticket,
    });
  }

  /** Nombre de la puerta y de quien escaneó. Es cortesía para el personal: si no se puede leer, el veredicto no cambia. */
  private async scanNames(
    zoneId?: string | null,
    userId?: string | null
  ): Promise<{ zone: string | null; staff: string | null }> {
    try {
      const [zone, user] = await Promise.all([
        zoneId
          ? this.prisma.accessZone.findUnique({ where: { id: zoneId }, select: { name: true } })
          : null,
        userId
          ? this.prisma.user.findUnique({
              where: { id: userId },
              select: { firstName: true, lastName: true },
            })
          : null,
      ]);
      return {
        zone: zone?.name ?? null,
        staff: [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || null,
      };
    } catch {
      return { zone: null, staff: null };
    }
  }

  /**
   * Salida y reingreso no cambian el estado del boleto (sigue USED), así que no hay `updateMany` que decida al ganador:
   * se bloquea su renglón y lo que se lee para decidir ya incluye lo que anotó la otra puerta.
   */
  private passOnce<T>(ticketId: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${ticketId} FOR UPDATE`;
      return work(tx);
    });
  }

  private async claimTicket(ticketId: string, scannedAt: Date): Promise<boolean> {
    const claimed = await this.prisma.ticket.updateMany({
      where: { id: ticketId, status: TicketStatus.SOLD },
      data: { status: TicketStatus.USED, usedAt: scannedAt, checkedInAt: scannedAt },
    });
    return claimed.count > 0;
  }

  /**
   * Por qué falló la reclamación. Solo se ejecuta en la rama de rechazo, así que
   * las dos consultas extra no pesan en el camino feliz.
   */
  private async describeFailedClaim(ticketId: string) {
    const [current, firstScan] = await Promise.all([
      this.prisma.ticket.findUnique({
        where: { id: ticketId },
        select: { status: true, usedAt: true, checkedInAt: true },
      }),
      this.prisma.ticketScan.findFirst({
        where: { ticketId, success: true },
        orderBy: { scannedAt: 'asc' },
        select: { scannedAt: true, zoneId: true, scannedBy: true },
      }),
    ]);

    const alreadyUsed = current?.status === TicketStatus.USED;
    const firstScanAt = firstScan?.scannedAt ?? current?.usedAt ?? current?.checkedInAt ?? null;

    if (alreadyUsed) {
      const names = await this.scanNames(firstScan?.zoneId, firstScan?.scannedBy);
      const at = firstScanAt ? firstScanAt.toISOString() : 'an earlier time';
      const gate = firstScan?.zoneId ? ` at gate ${firstScan.zoneId}` : '';
      return {
        alreadyUsed: true,
        reason: 'Already used',
        message: `Ticket already scanned${gate} on ${at}`,
        firstScanAt: firstScanAt ? firstScanAt.toISOString() : null,
        firstScanZoneId: firstScan?.zoneId ?? null,
        firstScanBy: firstScan?.scannedBy ?? null,
        firstScanZoneName: names.zone,
        firstScanByName: names.staff,
      };
    }

    const status = current?.status ?? 'UNKNOWN';
    return {
      alreadyUsed: false,
      reason: `Invalid status: ${status}`,
      message: 'Ticket not valid for entry',
      firstScanAt: firstScanAt ? firstScanAt.toISOString() : null,
      firstScanZoneId: firstScan?.zoneId ?? null,
      firstScanBy: firstScan?.scannedBy ?? null,
      firstScanZoneName: null,
      firstScanByName: null,
    };
  }

  /**
   * Totales en vivo: entraron, faltan, aforo dentro (entradas − salidas),
   * por puerta y por minuto en los últimos 10 minutos.
   */
  async getLiveStats(
    eventId: string,
    scope: { organizationId?: string | null; role?: string },
    now = new Date()
  ) {
    await this.assertGateEvent(eventId, scope.organizationId, scope.role);
    const since = new Date(now.getTime() - 10 * 60_000);
    const [admitted, expected, allScans, recent, wrongGate] = await Promise.all([
      this.prisma.ticket.count({ where: { eventId, status: 'USED' } }),
      this.prisma.ticket.count({
        where: { eventId, status: { in: ['SOLD', 'USED', 'RESOLD'] } },
      }),
      this.prisma.ticketScan.findMany({
        where: { success: true, ticket: { eventId } },
        select: { zoneId: true, reason: true },
      }),
      this.prisma.ticketScan.findMany({
        where: {
          success: true,
          ticket: { eventId },
          scannedAt: { gte: since },
          OR: [{ reason: null }, { reason: SCAN_REASON_ENTRY }, { reason: SCAN_REASON_REENTRY }],
        },
        select: { scannedAt: true, reason: true },
      }),
      // Rebotes por puerta equivocada: dicen qué letrero o qué fila está mal puesto.
      this.prisma.ticketScan.groupBy({
        by: ['zoneId'],
        where: { success: false, reason: 'Wrong gate', ticket: { eventId } },
        _count: { _all: true },
      }),
    ]);
    const wrongByZone = new Map(
      (wrongGate as Array<{ zoneId: string | null; _count: { _all: number } }>).map((w) => [
        w.zoneId ?? null,
        w._count._all,
      ])
    );
    const traffic = summarizeGateTraffic(
      allScans.map((s) => ({ zoneId: s.zoneId, reason: s.reason }))
    );
    const zoneIds = [...traffic.byZone.keys()].filter((id): id is string => Boolean(id));
    const zones = zoneIds.length
      ? await this.prisma.accessZone.findMany({
          where: { id: { in: zoneIds } },
          select: { id: true, name: true },
        })
      : [];
    const zoneName = new Map(zones.map((z) => [z.id, z.name]));
    const perMinute = Array.from({ length: 10 }, () => 0);
    for (const r of recent) {
      if (!isEntryReason(r.reason)) continue;
      const ago = Math.floor((now.getTime() - r.scannedAt.getTime()) / 60_000);
      if (ago >= 0 && ago < 10) perMinute[9 - ago] += 1;
    }
    return {
      eventId,
      admitted,
      expected,
      remaining: Math.max(0, expected - admitted),
      insideNow: traffic.insideNow,
      exited: traffic.exited,
      lastTenMinutes: recent.length,
      wrongGateTotal: [...wrongByZone.values()].reduce((a, b) => a + b, 0),
      perMinute,
      byGate: [...traffic.byZone.entries()]
        .map(([zoneId, row]) => ({
          zoneId,
          name: zoneId ? (zoneName.get(zoneId) ?? 'Puerta') : 'Sin puerta asignada',
          admitted: row.entries,
          exited: row.exited,
          inside: row.inside,
          wrongGate: wrongByZone.get(zoneId ?? null) ?? 0,
        }))
        .sort((a, b) => b.inside - a.inside || b.admitted - a.admitted),
      at: now.toISOString(),
    };
  }

  /**
   * Puertas de la función: las zonas de acceso del recinto con su regla del evento
   * (`metadata.access.gates`). La app las muestra para que el portero elija «mi puerta»
   * y mande `zoneId` al escanear (Adam, 20-12-2026).
   */
  async listGates(eventId: string, scope: { organizationId?: string | null; role?: string }) {
    await this.assertGateEvent(eventId, scope.organizationId, scope.role);
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { venueId: true, metadata: true },
    });
    const zones = event
      ? await this.prisma.accessZone.findMany({
          where: { venueId: event.venueId },
          select: { id: true, name: true, slug: true, capacity: true },
          orderBy: { name: 'asc' },
        })
      : [];
    const cfg = readAccessConfig(event?.metadata);
    return {
      eventId,
      reentryAllowed: cfg.reentryAllowed,
      maxReentries: cfg.maxReentries,
      /** Zonas que vende la función, con el nombre que se lee en el boleto: de aquí se elige quién entra por cada puerta. */
      zones: await this.soldZones(eventId),
      /** true si el evento tiene reglas por puerta: entonces conviene mandar `zoneId`. */
      gateRules: Object.keys(cfg.gates).length > 0,
      gates: zones.map((z) => {
        const rule = cfg.gates[z.id];
        return {
          id: z.id,
          name: z.name,
          slug: z.slug,
          capacity: z.capacity,
          label: rule?.label ?? z.name,
          allowedZones: rule?.allowedZones ?? [],
          allowedTicketTypes: rule?.allowedTicketTypes ?? [],
          allowedSections: rule?.allowedSections ?? [],
        };
      }),
    };
  }

  private async soldZones(eventId: string): Promise<{ zone: string; name: string }[]> {
    const offers = await this.prisma.offer.findMany({
      where: { eventId },
      select: { zone: true, name: true },
      orderBy: [{ basePrice: 'desc' }, { name: 'asc' }],
    });
    const byZone = new Map<string, { zone: string; name: string }>();
    for (const o of offers) {
      const key = o.zone.trim().toLowerCase();
      if (key && !byZone.has(key)) byZone.set(key, { zone: o.zone, name: o.name });
    }
    return [...byZone.values()];
  }

  /**
   * Guarda las puertas de una función: cuáles hay, qué zonas entran por cada una y si se puede salir y volver.
   * Las puertas son del recinto (las comparten sus eventos); qué zona entra por cada una es de este evento.
   */
  async saveGates(
    eventId: string,
    input: GatesInput,
    actor: { userId: string; organizationId?: string | null; role?: string }
  ) {
    await this.assertGateEvent(eventId, actor.organizationId, actor.role);
    const plan = planGates(input, await this.soldZones(eventId));

    await this.prisma.$transaction(async (tx) => {
      // Dos personas guardando a la vez no se pisan: la segunda lee lo que dejó la primera.
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const event = await tx.event.findUniqueOrThrow({
        where: { id: eventId },
        select: {
          venueId: true,
          metadata: true,
          organizationId: true,
          venue: { select: { organizationId: true } },
        },
      });
      const now = await tx.accessZone.findMany({
        where: { venueId: event.venueId },
        select: { id: true, name: true, slug: true },
      });
      const kept = new Map(now.map((z) => [z.id, z]));
      if (plan.gates.some((g) => g.id && !kept.has(g.id))) {
        throw new ConflictException(
          'Una puerta cambió mientras editabas. Vuelve a abrir la lista.'
        );
      }
      const removed = now.filter((z) => !plan.gates.some((g) => g.id === z.id));
      const renamed = plan.gates.filter((g) => g.id && kept.get(g.id)?.name !== g.name);
      const added = plan.gates.filter((g) => !g.id);
      if (
        event.venue.organizationId !== event.organizationId &&
        (removed.length || renamed.length || added.length)
      ) {
        throw new ForbiddenException(
          'El recinto es de otra organización: aquí solo eliges qué zona entra por cada puerta.'
        );
      }

      if (removed.length) await this.assertGatesUnused(tx, eventId, event.venueId, removed);
      if (removed.length) {
        await tx.accessZone.deleteMany({ where: { id: { in: removed.map((z) => z.id) } } });
      }
      for (const g of renamed) {
        await tx.accessZone.update({ where: { id: g.id! }, data: { name: g.name } });
      }
      const slugs = new Set(
        now.filter((z) => !removed.some((r) => r.id === z.id)).map((z) => z.slug)
      );
      const gates: { id: string; name: string; allowedZones: string[] }[] = [];
      for (const g of plan.gates) {
        if (g.id) {
          gates.push({ ...g, id: g.id });
          continue;
        }
        const base = gateSlug(g.name);
        let slug = base;
        for (let n = 2; slugs.has(slug); n += 1) slug = `${base}-${n}`;
        slugs.add(slug);
        const zone = await tx.accessZone.create({
          data: { venueId: event.venueId, name: g.name, slug },
          select: { id: true },
        });
        gates.push({ ...g, id: zone.id });
      }

      const metadata = (event.metadata ?? {}) as Prisma.JsonObject;
      const access = accessMetadata({ ...plan, gates }, readAccessConfig(metadata));
      await tx.event.update({
        where: { id: eventId },
        data: { metadata: { ...metadata, access } as Prisma.InputJsonValue },
      });
    });

    await this.audit.log({
      action: 'access.gates.updated',
      entityType: 'Event',
      entityId: eventId,
      userId: actor.userId,
      metadata: {
        reentryAllowed: plan.reentryAllowed,
        maxReentries: plan.maxReentries,
        gates: plan.gates.map((g) => ({ name: g.name, zones: g.allowedZones })),
      },
    });
    return this.listGates(eventId, actor);
  }

  /** Una puerta con entradas o que otro evento por venir usa no se quita: se perdería por dónde entró cada quien. */
  private async assertGatesUnused(
    tx: Prisma.TransactionClient,
    eventId: string,
    venueId: string,
    gates: readonly { id: string; name: string }[]
  ) {
    const scanned = await tx.ticketScan.findFirst({
      where: { zoneId: { in: gates.map((g) => g.id) } },
      select: { zoneId: true },
    });
    if (scanned) {
      const name = gates.find((g) => g.id === scanned.zoneId)?.name;
      throw new ConflictException(`«${name}» ya tiene entradas registradas y no se puede quitar.`);
    }
    const others = await tx.event.findMany({
      where: {
        venueId,
        id: { not: eventId },
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
        startsAt: { gte: new Date(Date.now() - 86_400_000) },
      },
      select: { title: true, metadata: true },
    });
    for (const other of others) {
      const rules = readAccessConfig(other.metadata).gates;
      const used = gates.find((g) => rules[g.id]);
      if (used) {
        throw new ConflictException(`«${used.name}» también la usa «${other.title}».`);
      }
    }
  }

  /**
   * Deshacer una entrada marcada por error (Adam, 20-12-2026). Solo la última acción
   * del boleto, solo si fue entrada o reingreso, dentro de 10 minutos y por quien la
   * marcó (o un ADMIN de la organización). El escaneo no se borra: queda como
   * `ENTRY_UNDONE` sin éxito, así los conteos lo ignoran y la historia se conserva.
   */
  async undoEntry(params: {
    eventId: string;
    ticketId: string;
    reason?: string;
    userId: string;
    scannerOrganizationId?: string | null;
    scannerRole?: string;
    now?: Date;
  }) {
    if (typeof params.ticketId !== 'string' || !params.ticketId || params.ticketId.length > 64) {
      throw new BadRequestException('ticketId inválido');
    }
    await this.assertGateEvent(params.eventId, params.scannerOrganizationId, params.scannerRole);
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: params.ticketId },
      select: { id: true, eventId: true, status: true, code: true },
    });
    if (!ticket || ticket.eventId !== params.eventId) {
      throw new NotFoundException('Boleto no encontrado en esta función');
    }
    const last = await this.prisma.ticketScan.findFirst({
      where: { ticketId: ticket.id, success: true },
      orderBy: { scannedAt: 'desc' },
      select: { id: true, reason: true, scannedAt: true, scannedBy: true },
    });
    if (!last || !isEntryReason(last.reason)) {
      throw new ConflictException('La última acción de este boleto no es una entrada.');
    }
    const now = params.now ?? new Date();
    if (now.getTime() - last.scannedAt.getTime() > UNDO_ENTRY_WINDOW_MS) {
      throw new ConflictException(
        'Solo se puede deshacer en los primeros 10 minutos. Pide a un supervisor que lo revise.'
      );
    }
    const isAdmin = params.scannerRole === 'ADMIN' || params.scannerRole === 'SUPER_ADMIN';
    if (!isAdmin && last.scannedBy && last.scannedBy !== params.userId) {
      throw new ForbiddenException('Solo quien marcó la entrada o un administrador la deshace.');
    }

    const reentry = last.reason === SCAN_REASON_REENTRY;
    await this.prisma.$transaction(async (tx) => {
      // Candado: si otro ya lo deshizo, esta llamada no encuentra el escaneo con éxito.
      const undone = await tx.ticketScan.updateMany({
        where: { id: last.id, success: true },
        data: { success: false, reason: SCAN_REASON_ENTRY_UNDONE },
      });
      if (undone.count === 0) {
        throw new ConflictException('Esta entrada ya se deshizo.');
      }
      if (!reentry) {
        await tx.ticket.updateMany({
          where: { id: ticket.id, status: TicketStatus.USED },
          data: { status: TicketStatus.SOLD, usedAt: null, checkedInAt: null },
        });
      }
    });
    await this.audit.log({
      action: 'ticket.entry_undone',
      entityType: 'Ticket',
      entityId: ticket.id,
      userId: params.userId,
      metadata: {
        scanId: last.id,
        was: last.reason ?? SCAN_REASON_ENTRY,
        reason: String(params.reason ?? '').slice(0, 200) || null,
      },
    });
    return {
      ok: true,
      ticketId: ticket.id,
      ticketCode: ticket.code,
      status: reentry ? TicketStatus.USED : TicketStatus.SOLD,
      undone: reentry ? ('REENTRY' as const) : ('ENTRY' as const),
    };
  }

  private async assertGateEvent(
    eventId: string,
    organizationId: string | null | undefined,
    role: string | undefined
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { organizationId: true, esMuestra: true },
    });
    if (!event) throw new NotFoundException('Función no encontrada');
    if (role !== 'SUPER_ADMIN' && (!organizationId || event.organizationId !== organizationId)) {
      throw new ForbiddenException('Esta función es de otra organización');
    }
    assertNotSample(event, 'gate');
  }

  /** El QR debe ser JSON compacto `{v,t,e,s}`; `v` es opcional para los QR v1. */
  private parseQrPayload(raw: string): QrPayload {
    let parsed: Partial<QrPayload>;
    try {
      parsed = JSON.parse(raw) as Partial<QrPayload>;
    } catch {
      throw new BadRequestException('Malformed QR payload');
    }
    if (
      typeof parsed?.t !== 'string' ||
      typeof parsed?.e !== 'string' ||
      typeof parsed?.s !== 'string' ||
      parsed.t.length > MAX_ID_LENGTH ||
      parsed.e.length > MAX_ID_LENGTH ||
      parsed.s.length > MAX_ID_LENGTH
    ) {
      throw new BadRequestException('Malformed QR payload');
    }
    return { t: parsed.t, e: parsed.e, s: parsed.s };
  }

  /** `zoneId` inexistente se rechaza en vez de guardarse: si no, rompe la FK (F2-14). */
  private async resolveZoneId(zoneId?: string): Promise<string | undefined> {
    if (!zoneId) return undefined;
    const zone = await this.prisma.accessZone.findUnique({
      where: { id: zoneId },
      select: { id: true },
    });
    if (!zone) throw new BadRequestException(`Unknown access zone: ${zoneId}`);
    return zone.id;
  }

  /** Una sola consulta para todas las zonas del lote, no una por escaneo. */
  private async loadKnownZones(zoneIds: (string | undefined)[]): Promise<Set<string>> {
    const ids = [...new Set(zoneIds.filter((z): z is string => !!z))];
    if (ids.length === 0) return new Set<string>();
    const zones = await this.prisma.accessZone.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return new Set(zones.map((z) => z.id));
  }

  private parseScanDate(value?: string | Date): Date | undefined {
    if (!value) return undefined;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  /**
   * ¿El QR leído sin red lo firmó la clave que tenía el titular del boleto a la hora del escaneo? Esa clave solo la
   * tiene él (sube `keyEpoch` al regalar o vender). `transferred` = a esa hora ya había cambiado de dueño.
   */
  private async holderProof(
    ticket: { id: string; eventId: string; keyEpoch?: number | null },
    signature: unknown,
    scannedAt: Date
  ): Promise<{ proven: boolean; transferred: boolean }> {
    let epoch = ticket.keyEpoch ?? 0;
    if (epoch) {
      const [transfers, resales] = await Promise.all([
        this.prisma.ticketTransfer.count({
          where: { ticketId: ticket.id, status: 'ACCEPTED', acceptedAt: { gt: scannedAt } },
        }),
        this.prisma.resaleListing.count({
          where: { ticketId: ticket.id, soldAt: { gt: scannedAt } },
        }),
      ]);
      epoch = Math.max(0, epoch - transfers - resales);
    }
    const proven =
      typeof signature === 'string' &&
      signature.length <= 64 &&
      signedByEpoch(
        ticket.id,
        ticket.eventId,
        signature,
        requireTicketQrSecret(),
        epoch,
        scannedAt
      );
    return { proven, transferred: epoch > 0 };
  }

  private async recordScan(
    ticketId: string,
    params: ScanContext,
    success: boolean,
    reason?: string,
    scannedAt?: Date,
    client: Pick<Prisma.TransactionClient, 'ticketScan'> = this.prisma
  ) {
    if (!ticketId) return;
    await client.ticketScan.create({
      data: {
        ticketId,
        zoneId: params.zoneId,
        scannedBy: params.scannedBy,
        channel: this.toSalesChannel(params.channel),
        success,
        reason,
        ...(scannedAt ? { scannedAt } : {}),
      },
    });
  }

  private toSalesChannel(channel?: string): SalesChannel {
    const key = channel?.toUpperCase();
    switch (key) {
      case 'TAQUILLA':
      case 'POS':
        return SalesChannel.TAQUILLA;
      case 'API':
        return SalesChannel.API;
      case 'ADMIN':
        return SalesChannel.ADMIN;
      case 'PROMOTER':
        return SalesChannel.PROMOTER;
      case 'COURTESY':
        return SalesChannel.COURTESY;
      case 'CORPORATE':
        return SalesChannel.CORPORATE;
      case 'MOBILE':
        return SalesChannel.MOBILE;
      case 'PHONE':
        return SalesChannel.PHONE;
      case 'INVITATION':
        return SalesChannel.INVITATION;
      case 'AFFILIATE':
        return SalesChannel.AFFILIATE;
      case 'VIP':
        return SalesChannel.VIP;
      case 'RESALE':
        return SalesChannel.RESALE;
      default:
        return SalesChannel.WEB;
    }
  }
}
