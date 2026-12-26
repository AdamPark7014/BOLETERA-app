import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { AdminController } from '../modules/admin/admin.controller';
import { AdminService } from '../modules/admin/admin.service';
import { RolesGuard } from '../modules/auth/roles.guard';
import { PaymentService } from '../modules/payment/payment.service';
import { SeasonCheckoutService } from '../modules/season/season-checkout.service';
import { AuditService } from './audit.service';

/**
 * Abono, membresía y reventa cobrados que no se pudieron entregar: salen en «por devolver» y una persona los cierra.
 * Contra Postgres: solo corre con `HOLD_CLAIM_DB_URL` en una base DESECHABLE (`_test`).
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;
const RUN = Date.now().toString(36);

describe('quién ve y cierra los cobros por devolver', () => {
  const guard = new RolesGuard(new Reflector());
  const pide = (handler: 'cobrosExternos' | 'cobroExternoDevuelto', role: string) => () =>
    guard.canActivate({
      getHandler: () => AdminController.prototype[handler],
      getClass: () => AdminController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role, organizationId: 'org-a' } }) }),
    } as unknown as ExecutionContext);

  it.each(['cobrosExternos', 'cobroExternoDevuelto'] as const)('%s', (handler) => {
    expect(pide(handler, 'FINANCE')()).toBe(true);
    expect(pide(handler, 'ADMIN')()).toBe(true);
    for (const role of ['VENUE_MANAGER', 'TAQUILLA', 'MARKETING', 'CUSTOMER'])
      expect(pide(handler, role)()).toBe(false);
  });
});

suite('Cobros externos por devolver · contra Postgres', () => {
  let prisma: PrismaClient;
  let admin: AdminService;
  let pagos: PaymentService;
  let abonos: SeasonCheckoutService;
  let n = 0;
  const orgs: string[] = [];
  const users: string[] = [];

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    admin = Object.assign(Object.create(AdminService.prototype) as AdminService, { prisma });
    pagos = new PaymentService(
      prisma as never,
      {} as never,
      {} as never,
      new AuditService(prisma as never)
    );
    abonos = new SeasonCheckoutService(prisma as never, new AuditService(prisma as never), pagos);
  });
  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditEvent.deleteMany({ where: { organizationId: { in: orgs } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  /** Un abono agotado mientras se pagaba, por el camino real del cobro. */
  async function abonoCobradoSinEntregar(cobrado?: number) {
    const slug = `ext-${RUN}-${(n += 1)}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@ext.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const user = await prisma.user.create({
      data: { email: `cliente-${slug}@ext.test`, firstName: 'Ana', lastName: 'Pérez' },
    });
    users.push(user.id);
    const pass = await prisma.seasonPass.create({
      data: {
        organizationId: org.id,
        name: 'Abono Demo',
        slug,
        seasonLabel: '2027',
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 90 * 86_400_000),
        price: '900',
        maxQuantity: 1,
        soldQuantity: 1,
      },
    });
    const checkout = await prisma.seasonPassCheckout.create({
      data: {
        publicId: slug.toUpperCase(),
        organizationId: org.id,
        seasonPassId: pass.id,
        userId: user.id,
        amount: '900',
        buyerEmail: user.email,
        buyerName: 'Ana Pérez',
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const charge = (await abonos.find(checkout.id))!;
    await expect(
      pagos.settleExternalCharge(abonos, charge, `banco-${slug}`, {
        amount: cobrado,
        currency: 'MXN',
      })
    ).rejects.toMatchObject({ status: 409 });
    return { org, checkout, slug };
  }

  it('se cuenta con su monto, dice qué es y su referencia, y aparece en las incidencias', async () => {
    const s = await abonoCobradoSinEntregar();
    expect(await admin.porDevolver(s.org.id)).toMatchObject({
      count: 1,
      amounts: [{ currency: 'MXN', amount: 900 }],
      since: expect.any(String),
    });
    expect(await admin.cobrosExternos(s.org.id)).toEqual([
      expect.objectContaining({
        tipo: 'abono',
        concepto: 'Abono Demo',
        folio: s.checkout.publicId,
        monto: 900,
        referencia: `banco-${s.slug}`,
        motivo: expect.stringContaining('se agotó'),
      }),
    ]);
    const { data } = await pagos.listSettlementIncidents({ organizationId: s.org.id });
    expect(data.map((d) => d.action)).toEqual(['season_pass.sold_out']);
  });

  it('se cierra una vez, con referencia, y deja quién; otra organización no lo ve ni lo cierra', async () => {
    const s = await abonoCobradoSinEntregar();
    const ajena = await abonoCobradoSinEntregar();
    const cierra = (orgId: string, referencia?: string) =>
      admin.cerrarCobroExterno(orgId, {
        tipo: 'abono',
        id: s.checkout.id,
        referencia,
        por: 'finanzas@ext.test',
      });
    await expect(cierra(s.org.id, '  ')).rejects.toMatchObject({ status: 400 });
    await expect(cierra(ajena.org.id, 'DEV-1')).rejects.toMatchObject({ status: 404 });
    expect((await admin.porDevolver(s.org.id)).count).toBe(1);

    const dos = await Promise.allSettled([cierra(s.org.id, 'DEV-1'), cierra(s.org.id, 'DEV-2')]);
    expect(dos.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await admin.porDevolver(s.org.id)).count).toBe(0);
    expect(
      (await prisma.seasonPassCheckout.findUniqueOrThrow({ where: { id: s.checkout.id } })).status
    ).toBe('REFUNDED');
    const rastro = await prisma.auditEvent.findMany({
      where: { entityId: s.checkout.id, action: 'payment.external_refunded' },
    });
    expect(rastro).toHaveLength(1);
    expect(rastro[0].metadata).toMatchObject({ amount: 900, processedBy: 'finanzas@ext.test' });
  });

  it('el aviso repetido del banco no lo revive después de devuelto', async () => {
    const s = await abonoCobradoSinEntregar();
    await prisma.seasonPassCheckout.update({
      where: { id: s.checkout.id },
      data: { status: 'REFUNDED' },
    });
    await prisma.$transaction(async (tx) =>
      expect(await abonos.claim(tx, s.checkout.id)).toBe(false)
    );
  });

  it('la membresía también se cuenta y se cierra; el importe es el que cobró el banco', async () => {
    const s = await abonoCobradoSinEntregar();
    const plan = await prisma.membershipPlan.create({
      data: { organizationId: s.org.id, name: 'Oro', slug: s.slug, tier: 'ORO', price: '100' },
    });
    const m = await prisma.membershipCheckout.create({
      data: {
        publicId: `${s.slug}-M`,
        organizationId: s.org.id,
        planId: plan.id,
        userId: users[users.length - 1],
        status: 'PENDING_REFUND',
        amount: '100',
        buyerEmail: 'ana@ext.test',
        buyerName: 'Ana Pérez',
        expiresAt: new Date(),
      },
    });
    await prisma.auditEvent.create({
      data: {
        action: 'payment.settlement_mismatch',
        entityType: 'MembershipCheckout',
        entityId: m.id,
        organizationId: s.org.id,
        metadata: { settledAmount: 80, externalId: 'banco-m' },
      },
    });
    expect(await admin.porDevolver(s.org.id)).toMatchObject({
      count: 2,
      amounts: [{ currency: 'MXN', amount: 980 }],
    });
    await admin.cerrarCobroExterno(s.org.id, {
      tipo: 'membresia',
      id: m.id,
      referencia: 'DEV-9',
      por: 'finanzas@ext.test',
    });
    expect((await admin.cobrosExternos(s.org.id)).map((c) => c.tipo)).toEqual(['abono']);
  });
});
