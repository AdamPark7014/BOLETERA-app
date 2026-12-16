import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ClientAccount, Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuditService } from '../../common/audit.service';
import { AuthService } from '../auth/auth.service';
import { invalidateUserAuthCache } from '../auth/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_BULK, normalizePlan, slug } from './bulk-plan';
import { HubActor, isDirection, TEAM_ROLES } from './hub-actor';
import { HubAi } from './hub-ai';
import { RoomsService } from './rooms.service';
import { open, seal, strongPassword, vaultKey } from './vault';

const NOT_FOUND = 'No encontrado';
/** Las cuentas de punto entran con correo; este dominio no recibe correo: se recuperan desde la bóveda. */
const ACCOUNT_DOMAIN = 'cuentas.blackticket.mx';
const REVEAL_SECONDS = 30;

type Scope = 'DIRECCION' | 'CUENTA' | 'CLIENTE' | 'PROPIA';

/**
 * Accesos del cliente (docs/SALAS-Y-ACCESOS.md §5): alta masiva con IA, habilitar/deshabilitar y bóveda.
 * Cuentas de punto: hash para entrar + copia cifrada que se ve con contraseña de administrador y queda auditada.
 * Cuentas de persona: nunca se ve ni se devuelve su contraseña; se restablece por correo.
 */
@Injectable()
export class AccountsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ai: HubAi,
    private rooms: RoomsService,
    private auth: AuthService
  ) {}

  // ─── Quién puede ─────────────────────────────────────────────────────────────────────────────

  private async org(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, slug: true, type: true, city: true, logoUrl: true },
    });
    if (!org) throw new NotFoundException(NOT_FOUND);
    return org;
  }

  /** Black Ticket que administra los accesos de este cliente: CEO, su propio personal o su encargado de cuenta. */
  private async isManager(actor: HubActor, orgId: string): Promise<boolean> {
    if (isDirection(actor)) return true;
    if (!TEAM_ROLES.includes(actor.role as never)) return false;
    if (actor.organizationId === orgId) return true;
    return (
      (await this.prisma.clientAccount.count({
        where: { organizationId: orgId, managerUserId: actor.sub },
      })) > 0
    );
  }

  /** Filtro de las cuentas que un promotor administra: las de su organización si es suya, o las que le dieron. */
  private async promoterWhere(actor: HubActor): Promise<Prisma.ClientAccountWhereInput | null> {
    if (actor.role !== 'PROMOTER' || !actor.organizationId) return null;
    const org = await this.prisma.organization.findUnique({
      where: { id: actor.organizationId },
      select: { type: true },
    });
    return org?.type === 'BOLETERA'
      ? { organizationId: actor.organizationId, clientUserId: actor.sub }
      : { organizationId: actor.organizationId };
  }

  private async scopeFor(actor: HubActor, account: ClientAccount): Promise<Scope | null> {
    if (isDirection(actor)) return 'DIRECCION';
    if (account.userId === actor.sub) return 'PROPIA';
    if (account.managerUserId === actor.sub) return 'CUENTA';
    if (await this.isManager(actor, account.organizationId)) return 'CUENTA';
    const where = await this.promoterWhere(actor);
    if (where) {
      const ok = await this.prisma.clientAccount.count({
        where: { AND: [where, { id: account.id }] },
      });
      if (ok) return 'CLIENTE';
    }
    return null;
  }

  private async account(actor: HubActor, id: string) {
    const account = await this.prisma.clientAccount.findUnique({
      where: { id },
      include: { vault: true },
    });
    if (!account) throw new NotFoundException(NOT_FOUND);
    const scope = await this.scopeFor(actor, account);
    if (!scope) throw new NotFoundException(NOT_FOUND);
    return { account, scope };
  }

  private async checkAdminPassword(
    actor: HubActor,
    password: unknown,
    accountId: string,
    orgId: string
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      select: { password: true, active: true },
    });
    const ok =
      typeof password === 'string' &&
      password.length > 0 &&
      Boolean(user?.password) &&
      user!.active &&
      (await bcrypt.compare(password, user!.password!));
    if (!ok) {
      await this.audit.log({
        action: 'vault.reveal_denied',
        entityType: 'ClientAccount',
        entityId: accountId,
        organizationId: orgId,
        userId: actor.sub,
      });
      throw new ForbiddenException('Contraseña incorrecta');
    }
  }

  // ─── Clientes ────────────────────────────────────────────────────────────────────────────────

  /** Clientes cuyos accesos y salas administras (Black Ticket). */
  async clients(actor: HubActor) {
    let where: Prisma.OrganizationWhereInput;
    if (isDirection(actor)) where = {};
    else if (TEAM_ROLES.includes(actor.role as never)) {
      const managed = await this.prisma.clientAccount.findMany({
        where: { managerUserId: actor.sub },
        select: { organizationId: true },
        distinct: ['organizationId'],
      });
      where = { id: { in: [actor.organizationId ?? '', ...managed.map((m) => m.organizationId)] } };
    } else throw new ForbiddenException('Solo Black Ticket');

    const orgs = await this.prisma.organization.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 300,
      select: { id: true, name: true, type: true, city: true, logoUrl: true },
    });
    const ids = orgs.map((o) => o.id);
    const [accounts, disabled, events, rooms] = await Promise.all([
      this.prisma.clientAccount.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.clientAccount.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: ids }, disabledAt: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.event.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.eventRoom.findMany({
        where: { organizationId: { in: ids } },
        select: { id: true, organizationId: true },
      }),
    ]);
    const open = rooms.length
      ? await this.prisma.roomThread.groupBy({
          by: ['roomId'],
          where: { roomId: { in: rooms.map((r) => r.id) }, status: { not: 'RESUELTO' } },
          _count: { _all: true },
        })
      : [];
    const roomOrg = new Map(rooms.map((r) => [r.id, r.organizationId]));
    const openByOrg = new Map<string, number>();
    for (const o of open) {
      const org = roomOrg.get(o.roomId)!;
      openByOrg.set(org, (openByOrg.get(org) ?? 0) + o._count._all);
    }
    const count = (rows: { organizationId: string; _count: { _all: number } }[], id: string) =>
      rows.find((r) => r.organizationId === id)?._count._all ?? 0;
    return orgs.map((o) => ({
      ...o,
      accounts: count(accounts, o.id),
      disabled: count(disabled, o.id),
      events: count(events, o.id),
      openThreads: openByOrg.get(o.id) ?? 0,
    }));
  }

  /** Ficha del cliente: eventos (cada uno con su sala) y promotores. */
  async client(actor: HubActor, orgId: string) {
    if (!(await this.isManager(actor, orgId))) throw new NotFoundException(NOT_FOUND);
    const org = await this.org(orgId);
    const events = await this.prisma.event.findMany({
      where: { organizationId: orgId },
      orderBy: { startsAt: 'desc' },
      take: 100,
      select: {
        id: true,
        title: true,
        startsAt: true,
        status: true,
        venue: { select: { name: true } },
      },
    });
    const rooms = await this.prisma.eventRoom.findMany({
      where: { eventId: { in: events.map((e) => e.id) } },
      select: { id: true, eventId: true, lastActivityAt: true },
    });
    const open = rooms.length
      ? await this.prisma.roomThread.groupBy({
          by: ['roomId'],
          where: { roomId: { in: rooms.map((r) => r.id) }, status: { not: 'RESUELTO' } },
          _count: { _all: true },
        })
      : [];
    const roomByEvent = new Map(rooms.map((r) => [r.eventId, r]));
    const promoters =
      org.type === 'BOLETERA'
        ? await this.prisma.user.findMany({
            where: { organizationId: orgId, role: 'PROMOTER', active: true },
            select: { id: true, firstName: true, lastName: true, email: true },
            take: 200,
          })
        : [];
    return {
      ...org,
      events: events.map((e) => {
        const room = roomByEvent.get(e.id);
        return {
          id: e.id,
          title: e.title,
          startsAt: e.startsAt,
          status: e.status,
          venue: e.venue?.name ?? null,
          openThreads: room ? (open.find((o) => o.roomId === room.id)?._count._all ?? 0) : 0,
          lastActivityAt: room?.lastActivityAt ?? null,
        };
      }),
      promoters: promoters.map((p) => ({
        id: p.id,
        name: `${p.firstName} ${p.lastName}`.trim(),
        email: p.email,
      })),
    };
  }

  // ─── Cuentas ─────────────────────────────────────────────────────────────────────────────────

  private async present(rows: (ClientAccount & { vault?: { rotatedAt: Date } | null })[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.userId) } },
      select: { id: true, email: true, role: true, active: true, lastLogin: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      type: r.type,
      kind: r.kind,
      branch: r.branch,
      username: r.username,
      email: byId.get(r.userId)?.email ?? null,
      role: byId.get(r.userId)?.role ?? null,
      active: Boolean(byId.get(r.userId)?.active) && !r.disabledAt,
      lastLogin: byId.get(r.userId)?.lastLogin ?? null,
      recoveryEmail: r.recoveryEmail,
      inVault: r.kind === 'PUNTO' && Boolean(r.vault),
      passwordChangedAt: r.vault?.rotatedAt ?? null,
      createdAt: r.createdAt,
    }));
  }

  async listForClient(actor: HubActor, orgId: string) {
    if (!(await this.isManager(actor, orgId))) throw new NotFoundException(NOT_FOUND);
    const rows = await this.prisma.clientAccount.findMany({
      where: { organizationId: orgId },
      orderBy: [{ branch: 'asc' }, { label: 'asc' }],
      take: 1000,
      include: { vault: { select: { rotatedAt: true } } },
    });
    return this.present(rows);
  }

  /** Portal del promotor: solo las cuentas de su organización (o las que le dieron). */
  async listMine(actor: HubActor) {
    const where = await this.promoterWhere(actor);
    if (!where) throw new NotFoundException(NOT_FOUND);
    const rows = await this.prisma.clientAccount.findMany({
      where,
      orderBy: [{ branch: 'asc' }, { label: 'asc' }],
      take: 1000,
      include: { vault: { select: { rotatedAt: true } } },
    });
    return this.present(rows);
  }

  /** Vista previa del alta masiva. No crea nada. */
  async preview(actor: HubActor, orgId: string, body: Record<string, unknown>) {
    if (!(await this.isManager(actor, orgId))) throw new NotFoundException(NOT_FOUND);
    const org = await this.org(orgId);
    const description = typeof body.text === 'string' ? body.text.trim().slice(0, 6000) : '';
    if (description.length < 3) throw new BadRequestException('Describe las cuentas que necesitas');
    const { accounts, source } = await this.ai.planAccounts(description, org.name);
    if (!accounts.length)
      throw new BadRequestException('No encontré cuentas en ese texto. Prueba con una lista.');
    return { accounts, source, vaultReady: Boolean(vaultKey()) };
  }

  /** Crea las cuentas confirmadas. Todo o nada. Las contraseñas de punto salen una vez y quedan en la bóveda. */
  async confirm(actor: HubActor, orgId: string, body: Record<string, unknown>) {
    if (!(await this.isManager(actor, orgId))) throw new NotFoundException(NOT_FOUND);
    const org = await this.org(orgId);
    if (!Array.isArray(body.accounts) || !body.accounts.length)
      throw new BadRequestException('No hay cuentas');
    if (body.accounts.length > MAX_BULK)
      throw new BadRequestException(`Máximo ${MAX_BULK} cuentas por alta`);
    const plan = normalizePlan(body.accounts);
    if (!plan.length) throw new BadRequestException('No hay cuentas válidas');
    const key = vaultKey();
    if (plan.some((p) => p.kind === 'PUNTO') && !key) {
      throw new ServiceUnavailableException('La bóveda no tiene llave configurada (VAULT_KEY)');
    }
    const personWithoutEmail = plan.find((p) => p.kind === 'PERSONA' && !p.email);
    if (personWithoutEmail) {
      throw new BadRequestException(
        `«${personWithoutEmail.label}» es una persona: necesita su correo`
      );
    }

    let clientUserId: string | null = null;
    if (typeof body.clientUserId === 'string' && body.clientUserId) {
      const promoter = await this.prisma.user.findFirst({
        where: { id: body.clientUserId, organizationId: orgId, role: 'PROMOTER' },
        select: { id: true },
      });
      if (!promoter) throw new BadRequestException('Ese promotor no es de este cliente');
      clientUserId = promoter.id;
    }
    const managerUserId =
      isDirection(actor) && typeof body.managerUserId === 'string' ? body.managerUserId : actor.sub;
    const eventIds = Array.isArray(body.eventIds)
      ? body.eventIds.filter((x): x is string => typeof x === 'string')
      : [];
    if (eventIds.length) {
      const owned = await this.prisma.event.count({
        where: { id: { in: eventIds }, organizationId: orgId },
      });
      if (owned !== new Set(eventIds).size)
        throw new BadRequestException('Algún evento no es de este cliente');
    }

    // Usuarios y correos únicos contra lo que ya existe.
    const taken = new Set(
      (
        await this.prisma.clientAccount.findMany({
          where: { organizationId: orgId },
          select: { username: true },
        })
      ).map((a) => a.username)
    );
    const prepared = [];
    for (const p of plan) {
      let username = p.username || slug(p.label) || 'cuenta';
      for (let n = 2; taken.has(username); n++) username = `${p.username.slice(0, 36)}-${n}`;
      taken.add(username);
      const email = p.kind === 'PERSONA' ? p.email! : `${username}@${org.slug}.${ACCOUNT_DOMAIN}`;
      prepared.push({ ...p, username, email });
    }
    const clash = await this.prisma.user.findMany({
      where: { email: { in: prepared.map((p) => p.email) } },
      select: { email: true },
    });
    if (clash.length) {
      throw new ConflictException(
        `Ya existe una cuenta con ${clash
          .map((c) => c.email)
          .slice(0, 3)
          .join(', ')}`
      );
    }

    // Hash y sellado fuera de la transacción (bcrypt es lento).
    const withSecrets = await Promise.all(
      prepared.map(async (p) => {
        const password = strongPassword();
        return {
          ...p,
          password,
          hash: await bcrypt.hash(password, 10),
          sealed: p.kind === 'PUNTO' ? seal(password, key) : null,
        };
      })
    );

    const created = await this.prisma.$transaction(
      async (tx) => {
        const out: { id: string; userId: string }[] = [];
        for (const p of withSecrets) {
          const user = await tx.user.create({
            data: {
              email: p.email,
              firstName: p.label.slice(0, 80),
              // La etiqueta ya dice el tipo («Sucursal 03 · Puerta 02»): repetirlo daba «Puerta 02 Puerta».
              lastName: '',
              role: p.role,
              organizationId: orgId,
              password: p.hash,
              provider: 'email',
              emailVerified: p.kind === 'PUNTO',
              emailVerifiedAt: p.kind === 'PUNTO' ? new Date() : null,
            },
            select: { id: true },
          });
          const account = await tx.clientAccount.create({
            data: {
              organizationId: orgId,
              userId: user.id,
              kind: p.kind,
              type: p.type,
              label: p.label,
              branch: p.branch,
              username: p.username,
              managerUserId,
              clientUserId,
              createdById: actor.sub,
              ...(p.sealed ? { vault: { create: { ...p.sealed, rotatedById: actor.sub } } } : {}),
            },
            select: { id: true },
          });
          out.push({ id: account.id, userId: user.id });
        }
        return out;
      },
      { timeout: 60_000, maxWait: 10_000 }
    );

    // Salas: como CAMPO en los eventos elegidos (sus permisos por omisión).
    for (const eventId of eventIds) {
      const { room } = await this.rooms.context(actor, eventId);
      await this.prisma.roomMember.createMany({
        data: created.map((c) => ({
          roomId: room.id,
          userId: c.userId,
          circle: 'CAMPO' as const,
          canStartThreads: true,
          canReply: true,
          canReplyTo: ['DIRECCION', 'CUENTA'],
          addedById: actor.sub,
        })),
        skipDuplicates: true,
      });
    }

    // Personas: correo para que pongan su propia contraseña.
    for (const p of withSecrets.filter((x) => x.kind === 'PERSONA')) {
      await this.auth.forgotPassword(p.email).catch(() => undefined);
    }

    await this.audit.log({
      action: 'client_accounts.created',
      entityType: 'Organization',
      entityId: orgId,
      organizationId: orgId,
      userId: actor.sub,
      metadata: {
        count: created.length,
        points: withSecrets.filter((p) => p.kind === 'PUNTO').length,
        people: withSecrets.filter((p) => p.kind === 'PERSONA').length,
        eventIds,
      },
    });

    return {
      created: withSecrets.map((p, i) => ({
        id: created[i]!.id,
        label: p.label,
        type: p.type,
        kind: p.kind,
        username: p.username,
        email: p.email,
        // Solo las de punto, una vez; las de persona reciben su correo.
        password: p.kind === 'PUNTO' ? p.password : null,
      })),
    };
  }

  /** Habilitar o deshabilitar al instante. */
  async setActive(actor: HubActor, id: string, body: Record<string, unknown>) {
    const { account, scope } = await this.account(actor, id);
    if (scope === 'PROPIA') throw new ForbiddenException('No puedes cambiar tu propio acceso');
    if (typeof body.active !== 'boolean') throw new BadRequestException('Falta active');
    const active = body.active;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: account.userId }, data: { active } }),
      this.prisma.clientAccount.update({
        where: { id },
        data: { disabledAt: active ? null : new Date() },
      }),
    ]);
    invalidateUserAuthCache(account.userId);
    await this.audit.log({
      action: active ? 'client_account.enabled' : 'client_account.disabled',
      entityType: 'ClientAccount',
      entityId: id,
      organizationId: account.organizationId,
      userId: actor.sub,
      metadata: { accountUserId: account.userId, scope },
    });
    return { id, active };
  }

  async setRecoveryEmail(actor: HubActor, id: string, body: Record<string, unknown>) {
    await this.account(actor, id);
    const email =
      typeof body.recoveryEmail === 'string' ? body.recoveryEmail.trim().toLowerCase() : '';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))
      throw new BadRequestException('Correo no válido');
    await this.prisma.clientAccount.update({
      where: { id },
      data: { recoveryEmail: email || null },
    });
    return { id, recoveryEmail: email || null };
  }

  /** Ver una contraseña de la bóveda: exige volver a escribir la contraseña de quien pide y queda auditado. */
  async reveal(actor: HubActor, id: string, body: Record<string, unknown>) {
    const { account, scope } = await this.account(actor, id);
    if (account.kind !== 'PUNTO' || !account.vault) {
      throw new BadRequestException('Las cuentas de persona no se pueden ver: restablécela');
    }
    await this.checkAdminPassword(actor, body.adminPassword, id, account.organizationId);
    let password: string;
    try {
      password = open(account.vault);
    } catch {
      throw new ServiceUnavailableException(
        'No se pudo abrir la bóveda (llave distinta o ausente)'
      );
    }
    await this.audit.log({
      action: 'vault.revealed',
      entityType: 'ClientAccount',
      entityId: id,
      organizationId: account.organizationId,
      userId: actor.sub,
      metadata: { accountUserId: account.userId, scope, keyVersion: account.vault.keyVersion },
    });
    return { id, password, visibleSeconds: REVEAL_SECONDS };
  }

  /**
   * Cambiar la contraseña de una cuenta. Punto: la nueva (dada o generada) entra a la bóveda y Black Ticket la
   * sigue viendo. Persona: solo se manda el correo para restablecer.
   */
  async resetPassword(actor: HubActor, id: string, body: Record<string, unknown>) {
    const { account, scope } = await this.account(actor, id);
    if (scope === 'PROPIA') throw new ForbiddenException('Usa «Cambiar mi contraseña»');
    if (account.kind === 'PERSONA') {
      const user = await this.prisma.user.findUnique({
        where: { id: account.userId },
        select: { email: true },
      });
      await this.auth.forgotPassword(user!.email);
      await this.audit.log({
        action: 'client_account.reset_link_sent',
        entityType: 'ClientAccount',
        entityId: id,
        organizationId: account.organizationId,
        userId: actor.sub,
      });
      return { id, sent: true, password: null };
    }
    const given = typeof body.password === 'string' ? body.password : '';
    if (given) assertStrong(given);
    const password = given || strongPassword();
    await this.storePointPassword(account, password, actor.sub);
    await this.audit.log({
      action: 'vault.rotated',
      entityType: 'ClientAccount',
      entityId: id,
      organizationId: account.organizationId,
      userId: actor.sub,
      metadata: { accountUserId: account.userId, scope, generated: !given },
    });
    return { id, sent: false, password: given ? null : password };
  }

  private async storePointPassword(account: ClientAccount, password: string, byId: string) {
    const key = vaultKey();
    if (!key)
      throw new ServiceUnavailableException('La bóveda no tiene llave configurada (VAULT_KEY)');
    const sealed = seal(password, key);
    const hash = await bcrypt.hash(password, 10);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: account.userId }, data: { password: hash } }),
      this.prisma.vaultSecret.upsert({
        where: { accountId: account.id },
        create: { accountId: account.id, ...sealed, rotatedById: byId },
        update: { ...sealed, rotatedAt: new Date(), rotatedById: byId },
      }),
    ]);
    invalidateUserAuthCache(account.userId);
  }

  // ─── Mi cuenta (sucursal, taquilla, puerta) ─────────────────────────────────────────────────

  async me(actor: HubActor) {
    const account = await this.prisma.clientAccount.findUnique({
      where: { userId: actor.sub },
      include: { vault: { select: { rotatedAt: true } } },
    });
    if (!account) return { account: null };
    return { account: (await this.present([account]))[0] };
  }

  /** La sucursal cambia su contraseña; si es de punto, la bóveda se actualiza sola. */
  async changeMine(actor: HubActor, body: Record<string, unknown>) {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      select: { password: true },
    });
    const current = typeof body.current === 'string' ? body.current : '';
    if (!user?.password || !(await bcrypt.compare(current, user.password))) {
      throw new ForbiddenException('Contraseña actual incorrecta');
    }
    const next = typeof body.next === 'string' ? body.next : '';
    assertStrong(next);
    const account = await this.prisma.clientAccount.findUnique({ where: { userId: actor.sub } });
    if (account?.kind === 'PUNTO') await this.storePointPassword(account, next, actor.sub);
    else {
      await this.prisma.user.update({
        where: { id: actor.sub },
        data: { password: await bcrypt.hash(next, 10) },
      });
      invalidateUserAuthCache(actor.sub);
    }
    await this.audit.log({
      action: 'client_account.self_password',
      entityType: 'ClientAccount',
      entityId: account?.id,
      organizationId: account?.organizationId,
      userId: actor.sub,
    });
    return { ok: true };
  }
}

export function assertStrong(password: string) {
  if (password.length < 10) throw new BadRequestException('Mínimo 10 caracteres');
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw new BadRequestException('Usa letras y números');
  }
}
