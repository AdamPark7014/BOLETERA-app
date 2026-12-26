import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { emailEquals } from '../../common/email-match';
import {
  assertCanGrant,
  assertCanModifyMember,
  assertCatalogRole,
  type RoleActor,
} from './team-role';

const TEAM_ROLES: UserRole[] = [
  UserRole.PROMOTER,
  UserRole.VENUE_MANAGER,
  UserRole.ADMIN,
  UserRole.TAQUILLA,
  UserRole.SCANNER,
  // Solo la da de alta un administrador (`team-role`).
  UserRole.FINANCE,
];

@Injectable()
export class OrganizationService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService
  ) {}

  async getOrganization(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        tenantTheme: true,
        _count: { select: { events: true, venues: true, users: true, orders: true } },
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  /**
   * La ficha para quien solo la consulta (gerente de recinto): lo que enseña la pantalla Organización. Sin ajustes
   * internos ni cuentas de pasarelas; de la cuenta de depósito, solo los últimos cuatro.
   */
  async getOrganizationCard(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        type: true,
        website: true,
        logoUrl: true,
        bannerUrl: true,
        email: true,
        phone: true,
        country: true,
        timezone: true,
        currency: true,
        address: true,
        city: true,
        state: true,
        postalCode: true,
        taxId: true,
        verified: true,
        kycStatus: true,
        amlStatus: true,
        bankAccountName: true,
        bankCode: true,
        bankAccountNumber: true,
        tenantTheme: true,
        _count: { select: { events: true, venues: true, users: true, orders: true } },
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    const cuenta = org.bankAccountNumber?.trim();
    return {
      ...org,
      bankAccountNumber: cuenta ? `····${cuenta.length > 4 ? cuenta.slice(-4) : ''}` : null,
    };
  }

  /** Lo que Finanzas consulta en Comisiones: sin cuenta bancaria, ajustes ni datos de contacto. */
  async getOrganizationMoney(orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        name: true,
        commissionRate: true,
        resaleCommission: true,
        allowResale: true,
        feesInclusive: true,
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async updateOrganization(
    orgId: string,
    data: Partial<{
      name: string;
      description: string;
      website: string;
      email: string;
      phone: string;
      commissionRate: number;
      allowResale: boolean;
      feesInclusive: boolean;
      resaleCommission: number;
    }>,
    actorId?: string,
    actorRole?: string
  ) {
    // Auditoría 19-12-2026: el cuerpo iba crudo a `organization.update`. Un ADMIN se
    // aprobaba el KYC, cambiaba la cuenta bancaria, el slug o `settings` (PIN de gerente,
    // cargos). Solo pasan los campos de la ficha; las comisiones, solo SUPER_ADMIN.
    const raw = (data ?? {}) as Record<string, unknown>;
    const allowed: Record<string, unknown> = {};
    for (const key of ['name', 'description', 'website', 'email', 'phone'] as const) {
      if (raw[key] === undefined) continue;
      if (raw[key] !== null && typeof raw[key] !== 'string') {
        throw new BadRequestException(`${key} debe ser texto`);
      }
      allowed[key] =
        typeof raw[key] === 'string' ? (raw[key] as string).trim().slice(0, 500) : null;
    }
    for (const key of ['allowResale', 'feesInclusive'] as const) {
      if (raw[key] === undefined) continue;
      if (typeof raw[key] !== 'boolean') throw new BadRequestException(`${key} debe ser sí o no`);
      allowed[key] = raw[key];
    }
    for (const key of ['commissionRate', 'resaleCommission'] as const) {
      if (raw[key] === undefined) continue;
      if (actorRole !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Las comisiones las fija Black Ticket.');
      }
      this.assertRate(key, raw[key] as number);
      allowed[key] = raw[key];
    }
    const org = await this.prisma.organization.update({
      where: { id: orgId },
      data: allowed,
    });
    await this.audit.log({
      action: 'ORG_UPDATED',
      entityType: 'Organization',
      entityId: orgId,
      organizationId: orgId,
      userId: actorId,
      metadata: allowed,
    });
    return org;
  }

  /** Tasa 0–1. La comisión de reventa se guarda; el cobro del anuncio no la lee. */
  private assertRate(field: string, value: number | undefined) {
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new BadRequestException(`${field} tiene que estar entre 0 y 1`);
    }
  }

  /** Personas de la organización. Su rol es la columna `User.role`. */
  async listTeam(orgId: string) {
    return this.prisma.user.findMany({
      where: { organizationId: orgId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        active: true,
        lastLogin: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async inviteTeamMember(
    orgId: string,
    data: {
      email: string;
      firstName: string;
      lastName: string;
      role: UserRole;
      password: string;
    },
    actor: RoleActor
  ) {
    if (!TEAM_ROLES.includes(data.role)) {
      throw new BadRequestException('Invalid team role');
    }
    // Un PROMOTER no da de alta a un ADMIN: mismo tope que las invitaciones.
    assertCanGrant(actor, data.role);
    const email = String(data.email ?? '')
      .trim()
      .toLowerCase();
    const exists = await this.prisma.user.findFirst({
      where: { email: emailEquals(email) },
      select: { id: true },
    });
    if (exists) throw new ConflictException('Email already registered');

    const hash = await bcrypt.hash(data.password, 10);
    const user = await this.prisma.user.create({
      data: {
        email,
        password: hash,
        firstName: data.firstName,
        lastName: data.lastName,
        role: data.role,
        organizationId: orgId,
        provider: 'email',
        active: true,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        active: true,
        createdAt: true,
      },
    });

    await this.audit.log({
      action: 'TEAM_MEMBER_INVITED',
      entityType: 'User',
      entityId: user.id,
      organizationId: orgId,
      userId: actor.sub ?? undefined,
      metadata: { email: data.email, role: data.role },
    });

    return user;
  }

  async updateTeamMember(
    orgId: string,
    userId: string,
    data: { role?: UserRole; active?: boolean },
    actor: RoleActor
  ) {
    const role = assertCatalogRole(data.role);
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId: orgId },
    });
    if (!user) throw new NotFoundException('Team member not found');
    // Sin esto, un PROMOTER podía nombrarse SUPER_ADMIN o degradar al ADMIN.
    assertCanModifyMember(actor, user, { role, active: data.active });

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(role !== undefined ? { role } : {}),
        ...(data.active !== undefined ? { active: data.active } : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        active: true,
      },
    });

    await this.audit.log({
      action: 'TEAM_MEMBER_UPDATED',
      entityType: 'User',
      entityId: userId,
      organizationId: orgId,
      userId: actor.sub ?? undefined,
      metadata: data as Record<string, unknown>,
    });

    return updated;
  }

  /**
   * Bitácora con nombres legibles: `actorName` (nombre o correo de quien actuó)
   * y `entityName` (folio de la orden o título del evento). Sin esto la
   * pantalla solo podía mostrar ids crudos (cuid).
   */
  async getAuditLog(orgId: string, limit = 50, cursor?: string) {
    const rows = await this.prisma.auditEvent.findMany({
      where: { organizationId: orgId },
      take: limit,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { createdAt: 'desc' },
    });

    const idsOf = (type: string) => [
      ...new Set(
        rows
          .filter((row) => row.entityType.toLowerCase() === type && row.entityId)
          .map((row) => row.entityId as string)
      ),
    ];
    const userIds = [...new Set(rows.map((row) => row.userId).filter((id): id is string => !!id))];
    const orderIds = idsOf('order');
    const eventIds = idsOf('event');

    const [users, orders, events] = await Promise.all([
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, firstName: true, lastName: true, email: true },
          })
        : Promise.resolve(
            [] as { id: string; firstName: string | null; lastName: string | null; email: string }[]
          ),
      orderIds.length
        ? this.prisma.order.findMany({
            where: { id: { in: orderIds }, organizationId: orgId },
            select: { id: true, publicId: true },
          })
        : Promise.resolve([] as { id: string; publicId: string }[]),
      eventIds.length
        ? this.prisma.event.findMany({
            where: { id: { in: eventIds }, organizationId: orgId },
            select: { id: true, title: true },
          })
        : Promise.resolve([] as { id: string; title: string }[]),
    ]);

    const userName = new Map(
      users.map((user) => [
        user.id,
        [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email,
      ])
    );
    const entityName = new Map<string, string>([
      ...orders.map((order) => [order.id, order.publicId] as [string, string]),
      ...events.map((event) => [event.id, event.title] as [string, string]),
    ]);

    return rows.map((row) => ({
      ...row,
      actorName: row.userId ? (userName.get(row.userId) ?? null) : null,
      entityName: row.entityId ? (entityName.get(row.entityId) ?? null) : null,
    }));
  }

  async getSaasCapabilities(orgId: string) {
    const [org, events, terminals, apiKeys, waitlist, transfers, payouts] = await Promise.all([
      this.getOrganization(orgId),
      this.prisma.event.count({ where: { organizationId: orgId } }),
      this.prisma.posTerminal.count({ where: { organizationId: orgId } }),
      this.prisma.apiKey.count({ where: { organizationId: orgId, active: true } }),
      this.prisma.waitlistEntry.count({
        where: { event: { organizationId: orgId }, status: 'PENDING' },
      }),
      this.prisma.ticketTransfer.count({
        where: { ticket: { event: { organizationId: orgId } } },
      }),
      this.prisma.promoterPayout.count({ where: { organizationId: orgId } }),
    ]);

    return {
      organization: { id: org.id, name: org.name, slug: org.slug, verified: org.verified },
      metrics: {
        events,
        terminals,
        apiKeys,
        waitlistPending: waitlist,
        transfers,
        payouts,
      },
      modules: {
        multiTenant: true,
        seatMaps: true,
        posTaquilla: terminals > 0,
        resale: org.allowResale,
        dynamicPricing: true,
        fraud: true,
        campaigns: true,
        channels: true,
        reporting: true,
        waitlist: true,
        ticketTransfer: true,
        apiPartners: true,
        auditLog: true,
        teamManagement: true,
        banortePayments: true,
        settlements: payouts > 0,
        cfdiSandbox: true,
        partnerApiKeys: true,
      },
      roadmap: [
        {
          id: 'cfdi',
          label: 'Facturación CFDI 4.0',
          status: 'partial',
          priority: 'high',
          note: 'Sandbox stamp live; PAC production pending',
        },
        {
          id: 'sso',
          label: 'SSO Google / Microsoft',
          status: 'partial',
          priority: 'high',
          note: 'OAuth wired; set GOOGLE_* / MICROSOFT_* env',
        },
        {
          id: 'season',
          label: 'Abonos y temporadas',
          status: 'partial',
          priority: 'medium',
          note: 'CRUD + purchase demo',
        },
        {
          id: 'mobile',
          label: 'Scanner PWA offline',
          status: 'partial',
          priority: 'medium',
          note: 'Admin scanner queues offline scans',
        },
        {
          id: 'banorte-prod',
          label: 'Banorte Payworks producción + refunds API',
          status: 'partial',
          priority: 'high',
        },
        {
          id: 'settlements',
          label: 'Liquidaciones SPEI a promotor',
          status: 'partial',
          priority: 'high',
          note: 'PromoterPayout list + mark paid; bank rail pending',
        },
        { id: 'channels', label: 'Cuotas de canal enforced', status: 'done', priority: 'high' },
      ],
    };
  }
}
