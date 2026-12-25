import { PrismaClient } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { InventoryService } from '../inventory/inventory.service';
import { LayoutManagementService } from './layout-management.service';

/**
 * Soltar apartados desde administración (25-12-2026). Las funciones de un evento comparten plano y por tanto butacas:
 * soltar en una no puede tocar la otra. Y un lugar con pago en curso no se suelta ni por administración.
 *
 * Contra Postgres de verdad. Solo corre con `HOLD_CLAIM_DB_URL` apuntando a una base DESECHABLE terminada en `_test`
 * con las migraciones aplicadas; en la corrida normal se salta.
 *
 *   HOLD_CLAIM_DB_URL=postgresql://…@127.0.0.1:5432/boletera_claim_test?schema=public \
 *     node node_modules/jest/bin/jest.js layout-management.release.db
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

const TAG = 'rel';
const MOTIVO = { reason: 'prueba de liberación' };

suite('Soltar apartados desde administración · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const id of orgs) {
      const events = await prisma.event.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      const eventIds = events.map((e) => e.id);
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      const venues = await prisma.venue.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.venueLayout.deleteMany({ where: { venueId: { in: venues.map((v) => v.id) } } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.$disconnect();
  }, 120_000);

  /** Servicios reales sobre la base; solo Redis y la lista de espera son de mentira. */
  function services() {
    const redis = {
      getJson: jest.fn().mockResolvedValue(null),
      releaseLock: jest.fn().mockResolvedValue(true),
      del: jest.fn().mockResolvedValue(1),
      decrement: jest.fn().mockResolvedValue(0),
    };
    const inventory = new InventoryService(
      prisma as never,
      redis as never,
      {} as never,
      {} as never,
      { notifyBatch: async () => undefined } as never,
      {} as never
    );
    const layouts = new LayoutManagementService(
      prisma as never,
      {} as never,
      inventory,
      new AuditService(prisma as never)
    );
    return { inventory, layouts };
  }

  /** Dos funciones (A y B) sobre el mismo plano de dos butacas; las cuatro butacas-función apartadas. */
  async function seed() {
    seq += 1;
    const slug = `${TAG}-${Date.now().toString(36)}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@${TAG}.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const user = await prisma.user.create({
      data: {
        email: `${slug}-u@${TAG}.test`,
        firstName: 'P',
        lastName: 'P',
        organizationId: org.id,
      },
    });
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: slug,
        slug,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 2,
      },
    });
    const layout = await prisma.venueLayout.create({
      data: { venueId: venue.id, name: slug, mapData: {} },
    });
    const section = await prisma.section.create({
      data: { layoutId: layout.id, name: 'VIP', slug: `${slug}-vip` },
    });
    const [s1, s2] = await Promise.all(
      ['A1', 'A2'].map((label, i) =>
        prisma.seat.create({ data: { sectionId: section.id, label, x: i, y: 0 } })
      )
    );

    const funcion = async (name: string) => {
      const event = await prisma.event.create({
        data: {
          slug: `${slug}-${name}`,
          organizationId: org.id,
          venueId: venue.id,
          title: `Función ${name}`,
          startsAt: new Date(Date.now() + 30 * 86_400_000),
          timezone: 'America/Mexico_City',
          totalCapacity: 2,
        },
      });
      const offer = await prisma.offer.create({
        data: {
          eventId: event.id,
          name: 'VIP',
          zone: 'VIP',
          basePrice: '100.00',
          totalQuantity: 2,
          remainingQuantity: 2,
          startDate: new Date(Date.now() - 86_400_000),
          endDate: new Date(Date.now() + 30 * 86_400_000),
        },
      });
      const holds: Record<string, string> = {};
      for (const seat of [s1, s2]) {
        await prisma.ticket.create({
          data: {
            eventId: event.id,
            offerId: offer.id,
            seatId: seat.id,
            status: 'HELD',
            code: `${slug}-${name}-${seat.label}`,
          },
        });
        const hold = await prisma.seatHold.create({
          data: {
            eventId: event.id,
            seatId: seat.id,
            offerId: offer.id,
            sessionId: `${slug}-comprador`,
            expiresAt: new Date(Date.now() + 10 * 60_000),
          },
        });
        holds[seat.id] = hold.id;
      }
      return { event, holds };
    };
    const a = await funcion('a');
    const b = await funcion('b');

    /** El apartado queda reclamado por una orden en ese estado, como al abrir el pago. */
    const reclamar = async (holdId: string, eventId: string, status: 'PENDING' | 'FAILED') => {
      const order = await prisma.order.create({
        data: {
          publicId: `${slug}-${holdId}`,
          organizationId: org.id,
          eventId,
          userId: user.id,
          status,
          buyerEmail: `${slug}@${TAG}.test`,
          buyerName: 'Comprador',
          subtotal: '100.00',
          fees: '0.00',
          taxAmount: '0.00',
          totalAmount: '100.00',
          commissionAmount: '0.00',
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      });
      await prisma.seatHold.update({ where: { id: holdId }, data: { orderId: order.id } });
      return order;
    };

    const operator = { userId: user.id, organizationId: org.id, role: 'ADMIN' };
    return { org, layout, s1, s2, a, b, operator, reclamar };
  }

  const estado = async (eventId: string, seatId: string) => ({
    hold: (await prisma.seatHold.findFirstOrThrow({ where: { eventId, seatId } })).status,
    boleto: (await prisma.ticket.findFirstOrThrow({ where: { eventId, seatId } })).status,
  });
  const APARTADO = { hold: 'ACTIVE', boleto: 'HELD' };
  const LIBRE = { hold: 'RELEASED', boleto: 'AVAILABLE' };

  it('soltar en la función A no toca el apartado de la misma butaca en la función B', async () => {
    const s = await seed();
    const res = await services().layouts.releaseSeats(s.a.event.id, [s.s1.id], s.operator, MOTIVO);
    expect(res).toMatchObject({ released: 1, notActive: 0, failed: [], paying: [] });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(LIBRE);
    expect(await estado(s.b.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('sin eventId responde 400 y no suelta nada en ninguna función', async () => {
    const s = await seed();
    await expect(
      services().layouts.releaseSeats(undefined as never, [s.s1.id], s.operator, MOTIVO)
    ).rejects.toMatchObject({ status: 400 });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
    expect(await estado(s.b.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('operador de otra organización: 403 y nada se suelta', async () => {
    const s = await seed();
    const ajeno = await seed();
    await expect(
      services().layouts.releaseSeats(s.a.event.id, [s.s1.id], ajeno.operator, MOTIVO)
    ).rejects.toMatchObject({ status: 403 });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('el lugar con pago en curso no se suelta: va en `paying`; los demás sí', async () => {
    const s = await seed();
    await s.reclamar(s.a.holds[s.s1.id]!, s.a.event.id, 'PENDING');
    const res = await services().layouts.releaseSeats(
      s.a.event.id,
      [s.s1.id, s.s2.id],
      s.operator,
      MOTIVO
    );
    expect(res).toMatchObject({ released: 1, failed: [], paying: [s.s1.id] });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
    expect(await estado(s.a.event.id, s.s2.id)).toEqual(LIBRE);
  });

  it('si todos están pagando responde 409 «Está pagando»', async () => {
    const s = await seed();
    await s.reclamar(s.a.holds[s.s1.id]!, s.a.event.id, 'PENDING');
    await expect(
      services().layouts.releaseSeats(s.a.event.id, [s.s1.id], s.operator, MOTIVO)
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'SEAT_PAYING', message: 'Está pagando', paying: [s.s1.id] },
    });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('si el pago falló (orden FAILED), administración sí lo suelta', async () => {
    const s = await seed();
    await s.reclamar(s.a.holds[s.s1.id]!, s.a.event.id, 'FAILED');
    const res = await services().layouts.releaseSeats(s.a.event.id, [s.s1.id], s.operator, MOTIVO);
    expect(res).toMatchObject({ released: 1, paying: [] });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(LIBRE);
  });

  it('soltar por id como personal (DELETE staff/holds) tampoco suelta un lugar que está pagando', async () => {
    const s = await seed();
    await s.reclamar(s.a.holds[s.s1.id]!, s.a.event.id, 'PENDING');
    await expect(
      services().inventory.releaseHold(s.a.holds[s.s1.id]!, {
        staff: true,
        staffRole: 'SUPER_ADMIN',
      })
    ).resolves.toEqual({ released: false, reason: 'in_order' });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });
});
