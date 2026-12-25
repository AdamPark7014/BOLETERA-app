/**
 * Los dos barridos del worker sueltan EXACTAMENTE los boletos de admisión general del apartado, nunca los de otro.
 *
 * `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED LIMIT n)` no respeta `n` si Postgres elige un ciclo anidado
 * (vuelve a ejecutar la subconsulta por cada fila); aquí se le obliga a ese plan. Solo corre si `HOLD_CLAIM_DB_URL`
 * apunta a una base DESECHABLE (`_test`) con las migraciones aplicadas. Gemela de `inventory.ga-limit.db.spec.ts`.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, it } from 'node:test';

import { sweepBatch } from './jobs/expire-holds.ts';
import { cancelExpiredOrder } from './jobs/expire-pending-orders.ts';

const url = process.env.HOLD_CLAIM_DB_URL;
const skip = !url || !/_test(\?|$)/.test(url);
const require = createRequire(import.meta.url);

describe('Worker: boletos generales por cantidad exacta, contra Postgres', { skip }, () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  const orgs: string[] = [];
  const RUN = `gaw-${Date.now().toString(36)}`;
  let seq = 0;

  before(async () => {
    const { PrismaClient } = require('../../../packages/database/generated/client');
    const destino = new URL(url!);
    destino.searchParams.set('connection_limit', '1');
    db = new PrismaClient({ datasources: { db: { url: destino.toString() } } });
    for (const opcion of ['hashjoin', 'mergejoin', 'hashagg', 'material', 'sort']) {
      await db.$executeRawUnsafe(`SET enable_${opcion} = off`);
    }
  });

  after(async () => {
    for (const id of orgs) {
      const events = await db.event.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      const eventIds = events.map((e: { id: string }) => e.id);
      await db.auditEvent.deleteMany({ where: { organizationId: id } });
      await db.order.deleteMany({ where: { organizationId: id } });
      await db.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await db.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await db.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await db.event.deleteMany({ where: { organizationId: id } });
      await db.venue.deleteMany({ where: { organizationId: id } });
      await db.user.deleteMany({ where: { organizationId: id } });
      await db.organization.delete({ where: { id } });
    }
    await db.$disconnect();
  });

  /** Tres boletos retenidos y dos libres; un apartado de 2 y otro de 1 que sigue vivo. */
  async function seed(minutos: number) {
    seq += 1;
    const slug = `${RUN}-${seq}`;
    const org = await db.organization.create({
      data: { name: slug, slug, email: `${slug}@gaw.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const venue = await db.venue.create({
      data: {
        organizationId: org.id,
        name: slug,
        slug,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 5,
      },
    });
    const event = await db.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: slug,
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 5,
      },
    });
    const offer = await db.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 5,
        remainingQuantity: 5,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await db.ticket.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({
        eventId: event.id,
        offerId: offer.id,
        code: `${slug}-${i}`,
        status: i < 3 ? 'HELD' : 'AVAILABLE',
      })),
    });
    const apartado = (quantity: number, min: number) =>
      db.seatHold.create({
        data: {
          eventId: event.id,
          offerId: offer.id,
          quantity,
          channel: 'TAQUILLA',
          expiresAt: new Date(Date.now() + min * 60_000),
        },
      });
    const mio = await apartado(2, minutos);
    await apartado(1, 60);
    await db.$executeRawUnsafe('ANALYZE "Ticket"');
    return { org, event, offer, mio };
  }

  const retenidos = (eventId: string) => db.ticket.count({ where: { eventId, status: 'HELD' } });

  it('el barrido de apartados vencidos deja retenido el del apartado vivo', async () => {
    const s = await seed(-10);
    await sweepBatch(db, 500);
    assert.equal(await retenidos(s.event.id), 1);
  });

  it('cancelar una orden vencida suelta solo los boletos de su apartado', async () => {
    const s = await seed(60);
    const expiresAt = new Date(Date.now() - 48 * 3_600_000);
    const user = await db.user.create({
      data: {
        email: `${RUN}-${seq}@gaw.test`,
        firstName: 'Ana',
        lastName: 'Prueba',
        organizationId: s.org.id,
      },
    });
    const order = await db.order.create({
      data: {
        organizationId: s.org.id,
        eventId: s.event.id,
        userId: user.id,
        publicId: `${RUN}-${seq}`,
        buyerEmail: user.email,
        buyerName: 'Ana',
        subtotal: '200.00',
        fees: '0.00',
        taxAmount: '0.00',
        totalAmount: '200.00',
        commissionAmount: '0.00',
        expiresAt,
      },
    });
    await db.paymentIntent.create({
      data: {
        orderId: order.id,
        provider: 'BANORTE',
        amount: '200.00',
        currency: 'MXN',
        metadata: { holdIds: [s.mio.id] },
      },
    });
    await db.$transaction((tx: never) =>
      cancelExpiredOrder(
        tx,
        { id: order.id, publicId: order.publicId, organizationId: s.org.id, expiresAt },
        new Date()
      )
    );
    assert.equal(await retenidos(s.event.id), 1);
    await db.paymentIntent.deleteMany({ where: { orderId: order.id } });
  });
});
