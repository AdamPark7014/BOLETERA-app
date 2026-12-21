import {
  runHoldClaimBackfill,
  holdIdsOfMetadata,
  type BackfillPrisma,
} from './hold-claim-backfill';

type Hold = { id: string; eventId: string; orderId: string | null; status: string };

function fake(
  orders: Array<{ id: string; publicId: string; eventId: string }>,
  intents: Array<{ orderId: string; metadata: unknown }>,
  holds: Hold[]
) {
  const updateMany = jest.fn(
    async (args: { where: { id: { in: string[] }; orderId: null }; data: { orderId: string } }) => {
      let count = 0;
      for (const h of holds) {
        if (args.where.id.in.includes(h.id) && h.orderId === null && h.status === 'ACTIVE') {
          h.orderId = args.data.orderId;
          count += 1;
        }
      }
      return { count };
    }
  );
  const prisma = {
    order: { findMany: jest.fn(async () => orders.map((o) => ({ ...o, createdAt: new Date() }))) },
    paymentIntent: { findMany: jest.fn(async () => intents) },
    seatHold: {
      findMany: jest.fn(async (args: { where: { id: { in: string[] } } }) =>
        holds.filter((h) => args.where.id.in.includes(h.id))
      ),
      updateMany,
    },
  } as unknown as BackfillPrisma;
  return { prisma, updateMany, holds };
}

const O1 = { id: 'o1', publicId: 'BT-1', eventId: 'e1' };
const O2 = { id: 'o2', publicId: 'BT-2', eventId: 'e1' };

describe('runHoldClaimBackfill', () => {
  it('lee los holdIds del metadata del intent', () => {
    expect(holdIdsOfMetadata({ holdIds: ['a', 'b', 3] })).toEqual(['a', 'b']);
    expect(holdIdsOfMetadata(null)).toEqual([]);
    expect(holdIdsOfMetadata({ holdIds: 'a' })).toEqual([]);
  });

  it('dry-run: cuenta lo que haría y no cambia nada', async () => {
    const { prisma, updateMany, holds } = fake(
      [O1],
      [{ orderId: 'o1', metadata: { holdIds: ['h1', 'h2'] } }],
      [
        { id: 'h1', eventId: 'e1', orderId: null, status: 'ACTIVE' },
        { id: 'h2', eventId: 'e1', orderId: null, status: 'ACTIVE' },
      ]
    );
    const report = await runHoldClaimBackfill(prisma, { apply: false });
    expect(report).toMatchObject({ dryRun: true, openOrders: 1, assigned: 2, conflicts: [] });
    expect(updateMany).not.toHaveBeenCalled();
    expect(holds.map((h) => h.orderId)).toEqual([null, null]);
  });

  it('--apply reclama los lugares sin orden y es idempotente', async () => {
    const { prisma, holds } = fake(
      [O1],
      [{ orderId: 'o1', metadata: { holdIds: ['h1'] } }],
      [{ id: 'h1', eventId: 'e1', orderId: null, status: 'ACTIVE' }]
    );
    expect(await runHoldClaimBackfill(prisma, { apply: true })).toMatchObject({ assigned: 1 });
    expect(holds[0].orderId).toBe('o1');
    const again = await runHoldClaimBackfill(prisma, { apply: true });
    expect(again).toMatchObject({ assigned: 0, alreadyClaimed: 1 });
  });

  it('no toca lugares vencidos, convertidos, de otro evento ni ya reclamados por otra orden', async () => {
    const { prisma, holds } = fake(
      [O1],
      [{ orderId: 'o1', metadata: { holdIds: ['h1', 'h2', 'h3', 'h4'] } }],
      [
        { id: 'h1', eventId: 'e1', orderId: null, status: 'EXPIRED' },
        { id: 'h2', eventId: 'e1', orderId: null, status: 'CONVERTED' },
        { id: 'h3', eventId: 'otro', orderId: null, status: 'ACTIVE' },
        { id: 'h4', eventId: 'e1', orderId: 'ya-otra', status: 'ACTIVE' },
      ]
    );
    const report = await runHoldClaimBackfill(prisma, { apply: true });
    expect(report).toMatchObject({ assigned: 0, notActive: 3, alreadyClaimed: 1 });
    expect(holds.map((h) => h.orderId)).toEqual([null, null, null, 'ya-otra']);
  });

  it('un lugar que listan dos órdenes abiertas NO se asigna: se reporta como conflicto', async () => {
    const { prisma, holds } = fake(
      [O1, O2],
      [
        { orderId: 'o1', metadata: { holdIds: ['h1', 'h2'] } },
        { orderId: 'o2', metadata: { holdIds: ['h2'] } },
      ],
      [
        { id: 'h1', eventId: 'e1', orderId: null, status: 'ACTIVE' },
        { id: 'h2', eventId: 'e1', orderId: null, status: 'ACTIVE' },
      ]
    );
    const report = await runHoldClaimBackfill(prisma, { apply: true });
    expect(report.conflicts).toEqual([{ holdId: 'h2', orderPublicIds: ['BT-1', 'BT-2'] }]);
    expect(report.assigned).toBe(1);
    expect(holds.map((h) => h.orderId)).toEqual(['o1', null]);
  });

  it('sin órdenes abiertas no consulta nada más', async () => {
    const { prisma } = fake([], [], []);
    expect(await runHoldClaimBackfill(prisma, { apply: true })).toMatchObject({
      openOrders: 0,
      assigned: 0,
    });
  });
});
