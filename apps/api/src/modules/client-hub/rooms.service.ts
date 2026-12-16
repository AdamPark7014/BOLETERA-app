import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RoomCircle, RoomMember, RoomThread } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CLIENT_ROLES, FIELD_ROLES, hasRole, HubActor, isDirection, TEAM_ROLES } from './hub-actor';
import { HubAi } from './hub-ai';
import { ProtocolStep, PROTOCOLS, protocolByKey, stepsFor } from './protocols';
import {
  audienceFor,
  canChangeAudience,
  canManageMembers,
  canManageThread,
  canPost,
  canPostInternal,
  canSeeMessage,
  canSeeThread,
  canSetStatus,
  canStartThread,
  Circle,
  CIRCLES,
  defaultAudience,
  defaultPermissions,
  isCircle,
  isTeam,
  normalizeCircles,
  RoomViewer,
  SHARE_CHOICES,
  ShareChoice,
  shareChoiceOf,
  waitingOn,
} from './room-policy';

const NOT_FOUND = 'No encontrado';
const PRIORITY_RANK = { URGENTE: 0, ALTA: 1, NORMAL: 2, BAJA: 3 } as const;
const TOPICS = ['AVANCE', 'INCIDENCIA', 'PREGUNTA', 'PAGOS', 'ACCESO', 'AVISO'] as const;
const PRIORITIES = ['BAJA', 'NORMAL', 'ALTA', 'URGENTE'] as const;
const STATUSES = ['ABIERTO', 'EN_ATENCION', 'RESUELTO'] as const;
const MAX_BODY = 4000;

type RoomEvent = {
  id: string;
  title: string;
  startsAt: Date | null;
  organizationId: string;
  orgType: string;
  venue: string | null;
};

type Context = {
  room: { id: string; eventId: string; organizationId: string };
  event: RoomEvent;
  viewer: RoomViewer;
};

function text(value: unknown, max = MAX_BODY): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Salas por evento (docs/SALAS-Y-ACCESOS.md). Todo lo que sale pasa por room-policy: un hilo, mensaje o sala que no
 * puedes ver responde 404, igual que si no existiera.
 */
@Injectable()
export class RoomsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ai: HubAi
  ) {}

  // ─── Quién eres en la sala ───────────────────────────────────────────────────────────────────

  private async loadEvent(eventId: string): Promise<RoomEvent> {
    const e = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        startsAt: true,
        organizationId: true,
        organization: { select: { type: true } },
        venue: { select: { name: true } },
      },
    });
    if (!e) throw new NotFoundException(NOT_FOUND);
    return {
      id: e.id,
      title: e.title,
      startsAt: e.startsAt,
      organizationId: e.organizationId,
      orgType: e.organization.type,
      venue: e.venue?.name ?? null,
    };
  }

  /** Círculo con que alguien puede entrar a la sala de un evento sin que lo agreguen; null si no puede. */
  async eligibleCircle(actor: HubActor, event: RoomEvent): Promise<Circle | null> {
    if (isDirection(actor)) return 'DIRECCION';
    const sameOrg = actor.organizationId === event.organizationId;
    const platformEvent = event.orgType === 'BOLETERA';
    if (hasRole(actor, TEAM_ROLES)) {
      if (sameOrg) return platformEvent ? 'CUENTA' : 'CLIENTE';
      // Encargado de cuenta de ese cliente (lo nombraron al dar de alta sus accesos).
      const manages = await this.prisma.clientAccount.count({
        where: { organizationId: event.organizationId, managerUserId: actor.sub },
      });
      return manages > 0 ? 'CUENTA' : null;
    }
    if (actor.role === 'PROMOTER') {
      const access = await this.prisma.eventPromoterAccess.findUnique({
        where: { eventId_userId: { eventId: event.id, userId: actor.sub } },
        select: { revokedAt: true },
      });
      if (access && !access.revokedAt) return 'CLIENTE';
      return sameOrg && !platformEvent ? 'CLIENTE' : null;
    }
    if (hasRole(actor, CLIENT_ROLES)) return sameOrg ? 'CLIENTE' : null;
    if (hasRole(actor, FIELD_ROLES)) {
      if (!sameOrg) return null;
      // Cuenta de campo dada de alta para un promotor: solo los eventos de ese promotor.
      const account = await this.prisma.clientAccount.findUnique({
        where: { userId: actor.sub },
        select: { clientUserId: true, disabledAt: true },
      });
      if (account?.disabledAt) return null;
      if (account?.clientUserId) {
        const ok = await this.prisma.eventPromoterAccess.count({
          where: { eventId: event.id, userId: account.clientUserId, revokedAt: null },
        });
        return ok > 0 ? 'CAMPO' : null;
      }
      return 'CAMPO';
    }
    return null;
  }

  private viewerFrom(actor: HubActor, member: RoomMember | null, circle: Circle): RoomViewer {
    if (circle === 'DIRECCION' || isDirection(actor)) {
      return {
        userId: actor.sub,
        circle: 'DIRECCION',
        ...defaultPermissions('DIRECCION'),
        muted: false,
        active: true,
      };
    }
    return {
      userId: actor.sub,
      circle: (member?.circle as Circle) ?? circle,
      canStartThreads: member?.canStartThreads ?? true,
      canReply: member?.canReply ?? true,
      canReplyTo: (member?.canReplyTo as Circle[]) ?? defaultPermissions(circle).canReplyTo,
      muted: member?.muted ?? false,
      active: member?.active ?? true,
    };
  }

  /**
   * Sala del evento y quién eres en ella. La crea al primer uso y te agrega si te toca. Si no puedes entrar (o te
   * quitaron), 404.
   */
  async context(actor: HubActor, eventId: string): Promise<Context> {
    const event = await this.loadEvent(eventId);
    let room = await this.prisma.eventRoom.findUnique({
      where: { eventId },
      select: { id: true, eventId: true, organizationId: true },
    });
    let member = room
      ? await this.prisma.roomMember.findUnique({
          where: { roomId_userId: { roomId: room.id, userId: actor.sub } },
        })
      : null;

    if (member && !isDirection(actor)) {
      if (!member.active) throw new NotFoundException(NOT_FOUND);
      return {
        room: room!,
        event,
        viewer: this.viewerFrom(actor, member, member.circle as Circle),
      };
    }

    const circle = await this.eligibleCircle(actor, event);
    if (!circle) throw new NotFoundException(NOT_FOUND);

    if (!room) {
      room = await this.prisma.eventRoom.upsert({
        where: { eventId },
        create: { eventId, organizationId: event.organizationId, createdById: actor.sub },
        update: {},
        select: { id: true, eventId: true, organizationId: true },
      });
    }
    if (circle !== 'DIRECCION') {
      member = await this.prisma.roomMember.upsert({
        where: { roomId_userId: { roomId: room.id, userId: actor.sub } },
        create: { roomId: room.id, userId: actor.sub, circle, ...defaultPermissions(circle) },
        update: {},
      });
      if (!member.active) throw new NotFoundException(NOT_FOUND);
    }
    return { room, event, viewer: this.viewerFrom(actor, member, circle) };
  }

  private async threadContext(actor: HubActor, threadId: string) {
    const thread = await this.prisma.roomThread.findUnique({
      where: { id: threadId },
      include: { room: { select: { eventId: true } } },
    });
    if (!thread) throw new NotFoundException(NOT_FOUND);
    const ctx = await this.context(actor, thread.room.eventId);
    if (!canSeeThread(ctx.viewer, this.audienceOf(thread))) throw new NotFoundException(NOT_FOUND);
    return { ...ctx, thread };
  }

  private audienceOf(
    t: Pick<RoomThread, 'createdById' | 'creatorCircle' | 'circles' | 'private' | 'allowReplies'>
  ) {
    return {
      createdById: t.createdById,
      creatorCircle: t.creatorCircle as Circle,
      circles: t.circles as Circle[],
      private: t.private,
      allowReplies: t.allowReplies,
    };
  }

  /** Filtro SQL equivalente a canSeeThread (se vuelve a comprobar en memoria). */
  private visibleWhere(viewer: RoomViewer): Prisma.RoomThreadWhereInput {
    if (isTeam(viewer.circle)) return {};
    return {
      OR: [
        { createdById: viewer.userId },
        { private: false, circles: { has: viewer.circle as RoomCircle } },
      ],
    };
  }

  private async names(ids: (string | null | undefined)[]) {
    const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!unique.length) return new Map<string, string>();
    const users = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, firstName: true, lastName: true },
    });
    return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
  }

  private threadCard(t: RoomThread, viewer: RoomViewer, names: Map<string, string>) {
    const audience = this.audienceOf(t);
    const waiting = waitingOn({
      creatorCircle: t.creatorCircle as Circle,
      lastAuthorCircle: (t.lastAuthorCircle as Circle | null) ?? null,
      status: t.status,
    });
    const mine = t.createdById === viewer.userId;
    return {
      id: t.id,
      title: t.title,
      topic: t.topic,
      priority: t.priority,
      status: t.status,
      creatorCircle: t.creatorCircle,
      createdBy: names.get(t.createdById) ?? null,
      mine,
      circles: isTeam(viewer.circle) ? t.circles : undefined,
      private: t.private,
      share: isTeam(viewer.circle) ? shareChoiceOf(audience) : undefined,
      allowReplies: t.allowReplies,
      assigneeId: t.assigneeId,
      assignee: t.assigneeId ? (names.get(t.assigneeId) ?? null) : null,
      aiSummary: t.aiSummary,
      protocolKey: t.protocolKey,
      lastMessageAt: t.lastMessageAt,
      createdAt: t.createdAt,
      waitingOnYou:
        (waiting === 'EQUIPO' && isTeam(viewer.circle)) ||
        (waiting === 'AUTOR' && mine && !isTeam(viewer.circle)),
      canPost: canPost(viewer, audience),
    };
  }

  // ─── Salas ───────────────────────────────────────────────────────────────────────────────────

  /** La sala del evento: tú, los hilos que ves y el resumen de lo que urge. */
  async room(actor: HubActor, eventId: string) {
    const { room, event, viewer } = await this.context(actor, eventId);
    const threads = (
      await this.prisma.roomThread.findMany({
        where: { roomId: room.id, ...this.visibleWhere(viewer) },
        orderBy: { lastMessageAt: 'desc' },
        take: 300,
      })
    ).filter((t) => canSeeThread(viewer, this.audienceOf(t)));
    const names = await this.names(threads.flatMap((t) => [t.createdById, t.assigneeId]));
    const cards = threads.map((t) => this.threadCard(t, viewer, names));
    const open = cards.filter((c) => c.status !== 'RESUELTO');
    return {
      room: { id: room.id, eventId },
      event: { id: event.id, title: event.title, startsAt: event.startsAt, venue: event.venue },
      me: {
        circle: viewer.circle,
        canStartThreads: canStartThread(viewer),
        canManage: canManageThread(viewer),
        shareChoices: canChangeAudience(viewer) ? SHARE_CHOICES : [],
      },
      brief: {
        open: open.length,
        urgent: open.filter((c) => c.priority === 'URGENTE' || c.priority === 'ALTA').length,
        waitingOnYou: open.filter((c) => c.waitingOnYou).length,
        assignedToYou: open.filter((c) => c.assigneeId === actor.sub).length,
        resolved: cards.length - open.length,
      },
      threads: cards.sort(
        (a, b) =>
          Number(a.status === 'RESUELTO') - Number(b.status === 'RESUELTO') ||
          Number(b.waitingOnYou) - Number(a.waitingOnYou) ||
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          b.lastMessageAt.getTime() - a.lastMessageAt.getTime()
      ),
      protocols: PROTOCOLS.map((p) => ({ key: p.key, title: p.title })),
    };
  }

  /** Salas donde participas, con lo que te espera en cada una. */
  async rooms(actor: HubActor) {
    const where: Prisma.EventRoomWhereInput = isDirection(actor)
      ? {}
      : { members: { some: { userId: actor.sub, active: true } } };
    const rooms = await this.prisma.eventRoom.findMany({
      where,
      orderBy: { lastActivityAt: 'desc' },
      take: 100,
      select: { id: true, eventId: true, lastActivityAt: true },
    });
    const inbox = await this.inbox(actor);
    const events = await this.prisma.event.findMany({
      where: { id: { in: rooms.map((r) => r.eventId) } },
      select: { id: true, title: true, startsAt: true },
    });
    const byEvent = new Map(events.map((e) => [e.id, e]));
    return rooms.map((r) => ({
      eventId: r.eventId,
      title: byEvent.get(r.eventId)?.title ?? '',
      startsAt: byEvent.get(r.eventId)?.startsAt ?? null,
      lastActivityAt: r.lastActivityAt,
      pending: inbox.items.filter((i) => i.eventId === r.eventId).length,
    }));
  }

  // ─── Hilos ───────────────────────────────────────────────────────────────────────────────────

  async createThread(actor: HubActor, eventId: string, body: Record<string, unknown>) {
    const { room, viewer } = await this.context(actor, eventId);
    if (!canStartThread(viewer)) throw new ForbiddenException('No puedes abrir hilos en esta sala');
    const message = text(body.body);
    if (message.length < 2) throw new BadRequestException('Escribe el mensaje');

    const team = isTeam(viewer.circle);
    const choice =
      team && SHARE_CHOICES.includes(body.share as ShareChoice)
        ? (body.share as ShareChoice)
        : null;
    const allowReplies = team && body.allowReplies === false ? false : true;
    const audience = defaultAudience(viewer.circle, choice, allowReplies);

    const routing = await this.ai.route(message);
    const title = text(body.title, 160) || routing.title;
    const topic =
      team && TOPICS.includes(body.topic as never)
        ? (body.topic as (typeof TOPICS)[number])
        : routing.topic;
    const priority =
      team && PRIORITIES.includes(body.priority as never)
        ? (body.priority as (typeof PRIORITIES)[number])
        : routing.priority;
    const protocol = protocolByKey(routing.protocolKey);

    // Quien abre desde fuera queda con un responsable: el encargado de cuenta que más poco tenga abierto.
    const assigneeId = team ? null : await this.pickAssignee(room.id);
    const now = new Date();

    const thread = await this.prisma.$transaction(async (tx) => {
      const t = await tx.roomThread.create({
        data: {
          roomId: room.id,
          createdById: actor.sub,
          creatorCircle: viewer.circle as RoomCircle,
          title,
          topic,
          priority,
          circles: audience.circles as RoomCircle[],
          private: audience.private,
          allowReplies: audience.allowReplies,
          assigneeId,
          protocolKey: protocol?.key ?? null,
          protocolSteps: protocol
            ? (stepsFor(protocol.key) as unknown as Prisma.InputJsonValue)
            : undefined,
          lastMessageAt: now,
          lastAuthorCircle: viewer.circle as RoomCircle,
        },
      });
      await tx.roomMessage.create({
        data: {
          threadId: t.id,
          authorId: actor.sub,
          authorCircle: viewer.circle as RoomCircle,
          body: message,
        },
      });
      if (protocol) {
        await tx.roomMessage.create({
          data: {
            threadId: t.id,
            kind: 'AI',
            internal: true,
            body: `Protocolo sugerido: ${protocol.title}${routing.source === 'ia' ? '' : ' (por reglas)'}`,
          },
        });
      }
      await tx.eventRoom.update({ where: { id: room.id }, data: { lastActivityAt: now } });
      return t;
    });
    return this.thread(actor, thread.id);
  }

  /** Responsable por omisión: el miembro CUENTA con menos hilos abiertos asignados en esta sala. */
  private async pickAssignee(roomId: string): Promise<string | null> {
    const team = await this.prisma.roomMember.findMany({
      where: { roomId, circle: 'CUENTA', active: true },
      select: { userId: true },
    });
    if (!team.length) return null;
    const load = await this.prisma.roomThread.groupBy({
      by: ['assigneeId'],
      where: { roomId, status: { not: 'RESUELTO' }, assigneeId: { in: team.map((m) => m.userId) } },
      _count: { _all: true },
    });
    const count = new Map(load.map((l) => [l.assigneeId, l._count._all]));
    return [...team].sort((a, b) => (count.get(a.userId) ?? 0) - (count.get(b.userId) ?? 0))[0]!
      .userId;
  }

  async thread(actor: HubActor, threadId: string) {
    const { thread, viewer, event } = await this.threadContext(actor, threadId);
    const messages = (
      await this.prisma.roomMessage.findMany({
        where: { threadId, ...(isTeam(viewer.circle) ? {} : { internal: false }) },
        orderBy: { createdAt: 'asc' },
        take: 500,
      })
    ).filter((m) => canSeeMessage(viewer, m));
    const names = await this.names([
      thread.createdById,
      thread.assigneeId,
      ...messages.map((m) => m.authorId),
    ]);
    const audience = this.audienceOf(thread);
    const team = isTeam(viewer.circle);
    const assignable = team
      ? await this.prisma.roomMember.findMany({
          where: { roomId: thread.roomId, circle: { in: ['CUENTA', 'DIRECCION'] }, active: true },
          select: { userId: true },
        })
      : [];
    const assignNames = await this.names(assignable.map((a) => a.userId));
    return {
      ...this.threadCard(thread, viewer, names),
      event: { id: event.id, title: event.title },
      protocol: thread.protocolKey
        ? {
            key: thread.protocolKey,
            title: protocolByKey(thread.protocolKey)?.title ?? thread.protocolKey,
            steps: (thread.protocolSteps as unknown as ProtocolStep[] | null) ?? [],
          }
        : null,
      messages: messages.map((m) => ({
        id: m.id,
        kind: m.kind,
        body: m.body,
        internal: m.internal,
        authorId: m.authorId,
        author: m.authorId ? (names.get(m.authorId) ?? null) : null,
        authorCircle: m.authorCircle,
        mine: m.authorId === actor.sub,
        createdAt: m.createdAt,
      })),
      me: {
        circle: viewer.circle,
        canPost: canPost(viewer, audience),
        canPostInternal: canPostInternal(viewer, audience),
        canManage: canManageThread(viewer),
        canSetStatus: canSetStatus(viewer, audience),
      },
      assignable: team
        ? assignable.map((a) => ({ id: a.userId, name: assignNames.get(a.userId) ?? '' }))
        : [],
    };
  }

  async post(actor: HubActor, threadId: string, body: Record<string, unknown>) {
    const { thread, viewer, room } = await this.threadContext(actor, threadId);
    const audience = this.audienceOf(thread);
    const internal = body.internal === true;
    if (internal ? !canPostInternal(viewer, audience) : !canPost(viewer, audience)) {
      throw new ForbiddenException('No puedes responder en este hilo');
    }
    const message = text(body.body);
    if (message.length < 1) throw new BadRequestException('Escribe el mensaje');
    const now = new Date();
    const reopen = !isTeam(viewer.circle) && thread.status === 'RESUELTO';
    await this.prisma.$transaction(async (tx) => {
      await tx.roomMessage.create({
        data: {
          threadId,
          authorId: actor.sub,
          authorCircle: viewer.circle as RoomCircle,
          body: message,
          internal,
        },
      });
      if (reopen) {
        await tx.roomMessage.create({ data: { threadId, kind: 'SYSTEM', body: 'Hilo reabierto' } });
      }
      await tx.roomThread.update({
        where: { id: threadId },
        data: {
          lastMessageAt: now,
          // Una nota interna no cambia a quién le toca: la otra parte no la ve.
          ...(internal ? {} : { lastAuthorCircle: viewer.circle as RoomCircle }),
          ...(reopen ? { status: 'ABIERTO', resolvedAt: null } : {}),
          ...(isTeam(viewer.circle) && !internal && thread.status === 'ABIERTO'
            ? { status: 'EN_ATENCION' }
            : {}),
        },
      });
      await tx.eventRoom.update({ where: { id: room.id }, data: { lastActivityAt: now } });
    });
    return this.thread(actor, threadId);
  }

  /** Cambios del hilo. Audiencia, responsable, tema y prioridad: solo Black Ticket. Estado: también el autor. */
  async update(actor: HubActor, threadId: string, body: Record<string, unknown>) {
    const { thread, viewer } = await this.threadContext(actor, threadId);
    const audience = this.audienceOf(thread);
    const data: Prisma.RoomThreadUpdateInput = {};
    const log: string[] = [];
    const wantsManage = [
      'share',
      'circles',
      'allowReplies',
      'assigneeId',
      'topic',
      'priority',
      'title',
    ].some((k) => body[k] !== undefined);
    if (wantsManage && !canManageThread(viewer)) throw new ForbiddenException('Solo Black Ticket');

    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status as never))
        throw new BadRequestException('Estado no válido');
      if (!canSetStatus(viewer, audience))
        throw new ForbiddenException('No puedes cambiar el estado');
      if (body.status !== thread.status) {
        data.status = body.status as (typeof STATUSES)[number];
        data.resolvedAt = body.status === 'RESUELTO' ? new Date() : null;
        log.push(
          body.status === 'RESUELTO'
            ? 'Marcado como resuelto'
            : body.status === 'ABIERTO'
              ? 'Reabierto'
              : 'En atención'
        );
      }
    }

    if (body.share !== undefined || body.circles !== undefined) {
      let circles: Circle[];
      if (body.share !== undefined) {
        if (!SHARE_CHOICES.includes(body.share as ShareChoice))
          throw new BadRequestException('Audiencia no válida');
        circles = audienceFor(body.share as ShareChoice).circles;
      } else {
        if (!Array.isArray(body.circles) || !body.circles.every(isCircle)) {
          throw new BadRequestException('Audiencia no válida');
        }
        circles = body.circles as Circle[];
      }
      circles = normalizeCircles(circles);
      const before = shareChoiceOf(audience);
      data.circles = circles as RoomCircle[];
      data.private = false;
      const after = shareChoiceOf({ circles, private: false });
      if (before !== after || thread.private) log.push(`Audiencia: ${shareLabel(after)}`);
    }

    if (body.allowReplies !== undefined) {
      data.allowReplies = body.allowReplies === true;
      if (data.allowReplies !== thread.allowReplies) {
        log.push(data.allowReplies ? 'Se permiten respuestas' : 'Solo lectura');
      }
    }

    if (body.assigneeId !== undefined) {
      const id = body.assigneeId === null ? null : text(body.assigneeId, 40);
      if (id) {
        const ok = await this.prisma.roomMember.findFirst({
          where: {
            roomId: thread.roomId,
            userId: id,
            active: true,
            circle: { in: ['CUENTA', 'DIRECCION'] },
          },
        });
        const isCeo = await this.prisma.user.count({
          where: { id, role: 'SUPER_ADMIN', active: true },
        });
        if (!ok && !isCeo)
          throw new BadRequestException('El responsable debe ser del equipo de la sala');
      }
      if (id !== thread.assigneeId) {
        data.assigneeId = id;
        const n = await this.names([id]);
        log.push(id ? `Responsable: ${n.get(id) ?? ''}` : 'Sin responsable');
      }
    }

    if (body.topic !== undefined) {
      if (!TOPICS.includes(body.topic as never)) throw new BadRequestException('Tema no válido');
      data.topic = body.topic as (typeof TOPICS)[number];
    }
    if (body.priority !== undefined) {
      if (!PRIORITIES.includes(body.priority as never))
        throw new BadRequestException('Prioridad no válida');
      if (body.priority !== thread.priority)
        log.push(`Prioridad: ${String(body.priority).toLowerCase()}`);
      data.priority = body.priority as (typeof PRIORITIES)[number];
    }
    if (body.title !== undefined) {
      const title = text(body.title, 160);
      if (title.length < 2) throw new BadRequestException('Escribe un título');
      data.title = title;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.roomThread.update({ where: { id: threadId }, data });
      for (const line of log) {
        await tx.roomMessage.create({
          data: { threadId, kind: 'SYSTEM', body: line, authorId: actor.sub },
        });
      }
    });
    if (data.status === 'RESUELTO') await this.summarize(actor, threadId).catch(() => undefined);
    return this.thread(actor, threadId);
  }

  async setProtocol(actor: HubActor, threadId: string, body: Record<string, unknown>) {
    const { viewer } = await this.threadContext(actor, threadId);
    if (!canManageThread(viewer)) throw new ForbiddenException('Solo Black Ticket');
    const key = body.protocolKey === null ? null : text(body.protocolKey, 60);
    const protocol = key ? protocolByKey(key) : null;
    if (key && !protocol) throw new BadRequestException('Protocolo no válido');
    await this.prisma.$transaction([
      this.prisma.roomThread.update({
        where: { id: threadId },
        data: {
          protocolKey: protocol?.key ?? null,
          protocolSteps: protocol
            ? (stepsFor(protocol.key) as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
        },
      }),
      this.prisma.roomMessage.create({
        data: {
          threadId,
          kind: 'SYSTEM',
          authorId: actor.sub,
          body: protocol ? `Protocolo: ${protocol.title}` : 'Sin protocolo',
        },
      }),
    ]);
    return this.thread(actor, threadId);
  }

  async markStep(
    actor: HubActor,
    threadId: string,
    stepKey: string,
    body: Record<string, unknown>
  ) {
    const { viewer, thread } = await this.threadContext(actor, threadId);
    if (!canManageThread(viewer)) throw new ForbiddenException('Solo Black Ticket');
    const steps = ((thread.protocolSteps as unknown as ProtocolStep[] | null) ?? []).map((s) => ({
      ...s,
    }));
    const step = steps.find((s) => s.key === stepKey);
    if (!step) throw new NotFoundException(NOT_FOUND);
    step.done = body.done !== false;
    step.doneById = step.done ? actor.sub : null;
    step.doneAt = step.done ? new Date().toISOString() : null;
    await this.prisma.roomThread.update({
      where: { id: threadId },
      data: { protocolSteps: steps as unknown as Prisma.InputJsonValue },
    });
    return this.thread(actor, threadId);
  }

  /**
   * Resumen del hilo. Lo guarda el hilo y lo leen todos los que lo ven, así que nunca usa notas internas.
   */
  async summarize(actor: HubActor, threadId: string) {
    const { thread } = await this.threadContext(actor, threadId);
    const messages = await this.prisma.roomMessage.findMany({
      where: { threadId, internal: false },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const names = await this.names(messages.map((m) => m.authorId));
    const r = await this.ai.summarize({
      title: thread.title,
      status: thread.status,
      messages: messages.map((m) => ({
        author: (m.authorId && names.get(m.authorId)) || 'Alguien',
        body: m.body,
        kind: m.kind,
      })),
    });
    await this.prisma.roomThread.update({
      where: { id: threadId },
      data: { aiSummary: r.summary, summaryAt: new Date() },
    });
    return { summary: r.summary, source: r.source };
  }

  // ─── Miembros ────────────────────────────────────────────────────────────────────────────────

  async members(actor: HubActor, eventId: string) {
    const { room, viewer } = await this.context(actor, eventId);
    if (!canManageMembers(viewer)) throw new ForbiddenException('Solo Black Ticket');
    const rows = await this.prisma.roomMember.findMany({
      where: { roomId: room.id },
      orderBy: [{ circle: 'asc' }, { createdAt: 'asc' }],
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.userId) } },
      select: { id: true, firstName: true, lastName: true, email: true, role: true, active: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      name: `${byId.get(r.userId)?.firstName ?? ''} ${byId.get(r.userId)?.lastName ?? ''}`.trim(),
      email: byId.get(r.userId)?.email ?? null,
      role: byId.get(r.userId)?.role ?? null,
      accountActive: byId.get(r.userId)?.active ?? false,
      circle: r.circle,
      canStartThreads: r.canStartThreads,
      canReply: r.canReply,
      canReplyTo: r.canReplyTo,
      muted: r.muted,
      active: r.active,
    }));
  }

  async addMember(actor: HubActor, eventId: string, body: Record<string, unknown>) {
    const { room, viewer, event } = await this.context(actor, eventId);
    if (!canManageMembers(viewer)) throw new ForbiddenException('Solo Black Ticket');
    const email = text(body.email, 255).toLowerCase();
    const circle = body.circle;
    if (!isCircle(circle) || circle === 'DIRECCION')
      throw new BadRequestException('Círculo no válido');
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true, organizationId: true, active: true },
    });
    if (!user || !user.active)
      throw new NotFoundException('No hay una cuenta activa con ese correo');
    if (user.role === 'CUSTOMER' || user.role === 'AFFILIATE') {
      throw new BadRequestException('Esa cuenta es de un comprador');
    }
    // CUENTA solo para personal de una boletera; nadie de fuera entra como equipo.
    if (circle === 'CUENTA') {
      const org = user.organizationId
        ? await this.prisma.organization.findUnique({
            where: { id: user.organizationId },
            select: { type: true },
          })
        : null;
      if (
        !hasRole({ sub: user.id, role: user.role }, ['SUPER_ADMIN', ...TEAM_ROLES]) ||
        org?.type !== 'BOLETERA'
      ) {
        throw new BadRequestException('Al equipo solo entra personal de Black Ticket');
      }
    } else if (user.organizationId !== event.organizationId && circle === 'CAMPO') {
      const account = await this.prisma.clientAccount.count({
        where: { userId: user.id, organizationId: event.organizationId },
      });
      if (!account) throw new BadRequestException('Esa cuenta no es de este cliente');
    }
    const member = await this.prisma.roomMember.upsert({
      where: { roomId_userId: { roomId: room.id, userId: user.id } },
      create: {
        roomId: room.id,
        userId: user.id,
        circle,
        ...defaultPermissions(circle),
        addedById: actor.sub,
      },
      update: { circle, active: true, ...defaultPermissions(circle) },
    });
    await this.audit.log({
      action: 'room.member_added',
      entityType: 'EventRoom',
      entityId: room.id,
      organizationId: event.organizationId,
      userId: actor.sub,
      metadata: { memberUserId: user.id, circle },
    });
    return { id: member.id };
  }

  async updateMember(
    actor: HubActor,
    eventId: string,
    memberId: string,
    body: Record<string, unknown>
  ) {
    const { room, viewer, event } = await this.context(actor, eventId);
    if (!canManageMembers(viewer)) throw new ForbiddenException('Solo Black Ticket');
    const member = await this.prisma.roomMember.findFirst({
      where: { id: memberId, roomId: room.id },
    });
    if (!member) throw new NotFoundException(NOT_FOUND);
    if (member.userId === actor.sub && (body.active === false || body.circle !== undefined)) {
      throw new BadRequestException('No puedes quitarte ni cambiar tu propio círculo');
    }
    const data: Prisma.RoomMemberUpdateInput = {};
    if (body.circle !== undefined) {
      if (!isCircle(body.circle) || body.circle === 'DIRECCION')
        throw new BadRequestException('Círculo no válido');
      if (body.circle === 'CUENTA' && member.circle !== 'CUENTA') {
        throw new BadRequestException('Para sumar al equipo, agrégalo por correo');
      }
      data.circle = body.circle;
      Object.assign(data, defaultPermissions(body.circle));
    }
    for (const k of ['canStartThreads', 'canReply', 'muted', 'active'] as const) {
      if (typeof body[k] === 'boolean') data[k] = body[k] as boolean;
    }
    if (body.canReplyTo !== undefined) {
      if (!Array.isArray(body.canReplyTo) || !body.canReplyTo.every(isCircle)) {
        throw new BadRequestException('Círculos no válidos');
      }
      data.canReplyTo = CIRCLES.filter((c) =>
        (body.canReplyTo as Circle[]).includes(c)
      ) as RoomCircle[];
    }
    await this.prisma.roomMember.update({ where: { id: memberId }, data });
    await this.audit.log({
      action: 'room.member_updated',
      entityType: 'EventRoom',
      entityId: room.id,
      organizationId: event.organizationId,
      userId: actor.sub,
      metadata: { memberUserId: member.userId, changes: Object.keys(data) },
    });
    return { ok: true };
  }

  // ─── Lo tuyo ─────────────────────────────────────────────────────────────────────────────────

  /**
   * Una sola lista de lo que te toca en todas tus salas: asignado a ti, esperando respuesta tuya o (equipo) sin
   * responsable. Solo hilos abiertos que puedes ver.
   */
  async inbox(actor: HubActor) {
    const direction = isDirection(actor);
    const memberships = direction
      ? []
      : await this.prisma.roomMember.findMany({
          where: { userId: actor.sub, active: true },
          select: {
            roomId: true,
            circle: true,
            canStartThreads: true,
            canReply: true,
            canReplyTo: true,
            muted: true,
          },
        });
    const byRoom = new Map(memberships.map((m) => [m.roomId, m]));
    if (!direction && !memberships.length) return { items: [], total: 0 };

    const threads = await this.prisma.roomThread.findMany({
      where: {
        status: { not: 'RESUELTO' },
        ...(direction ? {} : { roomId: { in: [...byRoom.keys()] } }),
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 600,
      include: { room: { select: { eventId: true } } },
    });

    const items: (ReturnType<RoomsService['threadCard']> & { eventId: string; reason: string })[] =
      [];
    const names = await this.names(threads.flatMap((t) => [t.createdById, t.assigneeId]));
    for (const t of threads) {
      const m = byRoom.get(t.roomId);
      const viewer: RoomViewer = direction
        ? {
            userId: actor.sub,
            circle: 'DIRECCION',
            ...defaultPermissions('DIRECCION'),
            muted: false,
            active: true,
          }
        : {
            userId: actor.sub,
            circle: m!.circle as Circle,
            canStartThreads: m!.canStartThreads,
            canReply: m!.canReply,
            canReplyTo: m!.canReplyTo as Circle[],
            muted: m!.muted,
            active: true,
          };
      if (!canSeeThread(viewer, this.audienceOf(t))) continue;
      const card = this.threadCard(t, viewer, names);
      let reason: string | null = null;
      if (t.assigneeId === actor.sub) reason = card.waitingOnYou ? 'TE_ESCRIBIERON' : 'ASIGNADO';
      else if (isTeam(viewer.circle) && !t.assigneeId && card.waitingOnYou)
        reason = 'SIN_RESPONSABLE';
      else if (!isTeam(viewer.circle) && card.waitingOnYou) reason = 'TE_RESPONDIERON';
      else if (!isTeam(viewer.circle) && t.createdById !== actor.sub && t.topic === 'AVISO')
        reason = 'AVISO';
      else if (direction && t.priority === 'URGENTE') reason = 'URGENTE';
      if (reason) items.push({ ...card, eventId: t.room.eventId, reason });
    }
    const events = await this.prisma.event.findMany({
      where: { id: { in: [...new Set(items.map((i) => i.eventId))] } },
      select: { id: true, title: true },
    });
    const titles = new Map(events.map((e) => [e.id, e.title]));
    items.sort(
      (a, b) =>
        Number(b.waitingOnYou) - Number(a.waitingOnYou) ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        b.lastMessageAt.getTime() - a.lastMessageAt.getTime()
    );
    const list = items
      .slice(0, 200)
      .map((i) => ({ ...i, eventTitle: titles.get(i.eventId) ?? '' }));
    return { items: list, total: items.length };
  }
}

function shareLabel(choice: ShareChoice | null): string {
  switch (choice) {
    case 'CLIENTE':
      return 'equipo y cliente';
    case 'CAMPO':
      return 'equipo y campo';
    case 'TODOS':
      return 'todos';
    default:
      return 'solo equipo';
  }
}
