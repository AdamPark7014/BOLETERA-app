import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { getProvider, initDefaultProviders } from '@boletera/payments';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentService } from '../payment/payment.service';
import { OrdersService } from './orders.service';
import { runHoldClaimBackfill, type BackfillPrisma } from './hold-claim-backfill';

/**
 * Dos órdenes, mismos apartados (21-12-2026). Contra Postgres de verdad: la carrera solo existe con dos conexiones.
 *
 * Antes: `openOrder` no marcaba los holds, que seguían ACTIVE mientras la primera orden estaba PENDING. Una segunda
 * orden con OTRA llave de idempotencia (otra pestaña, la app, un reintento) los volvía a tomar; con captura inmediata
 * cobraba y reventaba en la liquidación (`El boleto … ya no está disponible`): dinero cobrado sin boleto. Ahora la
 * orden reclama sus holds en la misma transacción que la crea y la segunda recibe 409 `HOLDS_IN_ANOTHER_ORDER` sin
 * tocar la pasarela.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones
 * aplicadas (`prisma migrate deploy`); en la corrida normal se salta. Cada prueba siembra su propia organización.
 *
 *   HOLD_CLAIM_DB_URL=postgresql://postgres:…@127.0.0.1:5432/boletera_claim_test?schema=public \
 *     node node_modules/jest/bin/jest.js orders.hold-claim.db
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(64);

/**
 * Los barridos del worker son otro paquete (`apps/worker`): se cargan por ruta, sin `import`, para que `tsc` de la API no
 * los meta en su programa (`rootDir`). Es el SQL real del worker contra Postgres, no una copia.
 */
const workerJobs = (name: string) => jest.requireActual(`../../../../worker/src/jobs/${name}`);
const sweepBatch = (db: unknown, size: number): Promise<number> =>
  workerJobs('expire-holds').sweepBatch(db, size);
const cancelExpiredOrder = (tx: unknown, order: unknown, now: Date): Promise<unknown> =>
  workerJobs('expire-pending-orders').cancelExpiredOrder(tx, order, now);

const TAG = 'hcl';
/** Las llaves de idempotencia son únicas en toda la base: cada corrida usa las suyas. */
const RUN = Date.now().toString(36);
const key = (name: string) => `${RUN}-${name}`;

suite('OrdersService · reclamo de apartados por orden · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  let seq = 0;

  beforeAll(() => {
    initDefaultProviders();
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
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true, paymentId: true },
      });
      const orderIds = orders.map((o) => o.id);
      await prisma.ticket.updateMany({
        where: { eventId: { in: eventIds } },
        data: { orderItemId: null },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orderIds } },
      });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId: id } } });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.payment.deleteMany({
        where: { id: { in: orders.map((o) => o.paymentId).filter((p): p is string => !!p) } },
      });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.auditEvent.deleteMany({ where: { organizationId: id } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.user.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    // Intents de relleno de las pruebas de conciliación (órdenes que no existen).
    await prisma.paymentIntent.deleteMany({
      where: { externalId: { startsWith: `hcl-fill-${RUN}` } },
    });
    await prisma.$disconnect();
    // Una organización por prueba y borrado una por una: con decenas de pruebas pasa de los 5 s por omisión.
  }, 180_000);

  /** Evento de admisión general con `n` lugares ya apartados (hold ACTIVE + boleto HELD, 1 a 1). */
  async function seed(n: number, opts: { guestSession?: string; quoted?: boolean } = {}) {
    seq += 1;
    const slug = `${TAG}-${Date.now().toString(36)}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@${TAG}.test`, country: 'MX' },
    });
    orgs.push(org.id);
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
        totalCapacity: 100,
      },
    });
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: `Evento ${slug}`,
        startsAt: new Date(Date.now() + 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    const holdIds: string[] = [];
    for (let i = 0; i < n; i += 1) {
      await prisma.ticket.create({
        data: {
          code: `${slug}-t${i}`,
          eventId: event.id,
          offerId: offer.id,
          status: 'HELD',
        },
      });
      const hold = await prisma.seatHold.create({
        data: {
          eventId: event.id,
          offerId: offer.id,
          quantity: 1,
          expiresAt: new Date(Date.now() + 10 * 60_000),
          sessionId: opts.guestSession,
          // Un apartado viejo o parcial no trae cotización: sin ella no hay tope.
          ...(opts.quoted === false
            ? {}
            : {
                quotedSubtotal: '100.00',
                quotedFees: '15.00',
                quotedTaxes: '2.40',
                quotedTotal: '117.40',
              }),
        },
      });
      holdIds.push(hold.id);
    }
    return { org, event, offer, holdIds };
  }

  function makeService() {
    const audit = { log: jest.fn(async (_entry: { action: string }) => undefined) };
    const createIntent = jest.fn(async (ctx: { orderId: string }) => ({
      intentId: `ci-${ctx.orderId}`,
      externalId: `ci-${ctx.orderId}`,
      redirectUrl: `https://pay.centum.test/${ctx.orderId}`,
      metadata: { redirectUrl: `https://pay.centum.test/${ctx.orderId}` },
    }));
    // Lo que CentumPay contesta al preguntar por una venta: por omisión «aún sin confirmar» (nadie ha pagado).
    const capture = jest.fn(async (_id: string, _x?: unknown, _acc?: unknown) => ({
      success: false as boolean,
      errorCode: 'AWAITING_CONFIRMATION',
    }));
    const gateways = {
      accountForSale: jest.fn(async () => ({ id: 'acc-prueba' })),
      accountForWebhook: jest.fn(async () => ({ account: {}, organizationId: null })),
      provider: { createIntent, capture },
    };
    const service = new OrdersService(
      prisma as never,
      {
        // Los meses (`installments` > 1) suman $20 por boleto de cargo a cargo del comprador.
        calculatePrice: jest.fn(
          async ({ quantity, installments }: { quantity: number; installments?: number }) => {
            const msi = installments && installments > 1 ? 20 * quantity : 0;
            return {
              subtotal: 100 * quantity,
              fees: 15 * quantity + msi,
              taxes: 2.4 * quantity,
              total: 117.4 * quantity + msi,
              discount: 0,
              lines: [],
              breakdown: { appliedRules: [] },
            };
          }
        ),
      } as never,
      {
        analyzeFraud: jest.fn(async () => ({ recommendedAction: 'ALLOW', flags: [], score: 0 })),
      } as never,
      {
        enqueueOrderConfirmation: jest.fn(async () => undefined),
        enqueuePaymentPending: jest.fn(async () => undefined),
        enqueueFraudAlert: jest.fn(async () => undefined),
      } as never,
      audit as never,
      {
        loyaltyChargeCode: jest.fn(async () => null),
        recordPromotionUse: jest.fn(async () => undefined),
        awardLoyaltyForPaidOrder: jest.fn(async () => undefined),
      } as never,
      { assertAvailable: jest.fn(async () => undefined), consume: jest.fn() } as never,
      {} as never,
      {} as never,
      { assertCanBuy: jest.fn(async () => undefined) } as never,
      { holdsHaveQueuePass: jest.fn(async () => true) } as never,
      { isSaleClosed: jest.fn(async () => false), isGated: jest.fn(async () => false) } as never,
      gateways as never
    );
    return { service, audit, createIntent, capture, gateways };
  }

  /**
   * Espera a que `count` conexiones estén bloqueadas esperando un candado (pg_stat_activity). Así las pruebas de carrera
   * no dependen de un `sleep`: sueltan el candado SOLO cuando el otro lado ya está esperándolo.
   */
  async function waitUntilBlocked(count: number, timeoutMs = 10_000) {
    const t0 = Date.now();
    for (;;) {
      const rows = await prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(*)::bigint AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`;
      if (Number(rows[0]?.n ?? 0) >= count) return;
      if (Date.now() - t0 > timeoutMs)
        throw new Error(`Nadie quedó esperando un candado (${count})`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }

  /** `PaymentService` real sobre la misma base: el que recibe el aviso de pago y emite o manda a devolución. */
  const makePayments = (gateways: unknown, audit?: unknown) =>
    new PaymentService(
      prisma as never,
      {} as never,
      {} as never,
      (audit ?? { log: jest.fn(async () => undefined) }) as never,
      undefined,
      gateways as never
    );

  /** Respuesta de creación tal como la ve el cliente. */
  type Created = {
    id: string;
    publicId: string;
    status: string;
    totalAmount?: unknown;
    accessToken?: string;
    deviceToken?: string;
    replayed?: boolean;
    tickets?: unknown;
    accessTokenHash?: string;
    paymentAction?: { gateway?: string; reference?: string; redirectUrl?: string };
    resume?: Created;
  };
  const create = (service: OrdersService, dto: unknown) =>
    service.createOrder(dto as never) as unknown as Promise<Created>;

  const buyer = (n: string) => ({
    buyerName: 'Ana Pérez',
    buyerEmail: `ana-${n}@${TAG}.test`,
  });

  /** Compra pública en línea: tarjeta con CentumPay (la orden queda PENDING hasta el aviso de la pasarela). */
  function online(
    s: { event: { id: string }; offer: { id: string }; holdIds: string[] },
    key: string,
    extra: Record<string, unknown> = {}
  ) {
    return {
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: s.holdIds,
      ...buyer(s.event.id),
      paymentMethod: 'CARD',
      untrustedRequest: true,
      idempotencyKey: key,
      ...extra,
    };
  }

  /** Venta de taquilla con captura inmediata: la que cobraba y reventaba en la liquidación. */
  function counter(
    s: { event: { id: string }; offer: { id: string }; holdIds: string[] },
    key: string
  ) {
    return {
      eventId: s.event.id,
      offerId: s.offer.id,
      holdIds: s.holdIds,
      ...buyer(s.event.id),
      paymentMethod: 'CASH',
      channel: 'TAQUILLA' as never,
      idempotencyKey: key,
    };
  }

  const holdsCode = (e: unknown) =>
    (e as { getResponse?: () => { code?: string } }).getResponse?.().code;

  it('dos llaves, mismos holds, EN SECUENCIA (tarjeta en línea): la segunda es 409 y no toca la pasarela', async () => {
    const s = await seed(2);
    const { service, createIntent } = makeService();

    const first = await create(service, online(s, key('k-seq-1')));
    expect(first.paymentAction?.gateway).toBe('CENTUMPAY');

    const second = await create(service, online(s, key('k-seq-2'))).catch((e) => e);
    expect(second).toMatchObject({ status: 409 });
    expect(holdsCode(second)).toBe('HOLDS_IN_ANOTHER_ORDER');

    expect(createIntent).toHaveBeenCalledTimes(1);
    expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(1);
    const claims = await prisma.seatHold.findMany({ where: { id: { in: s.holdIds } } });
    expect(claims.map((h) => h.orderId)).toEqual([first.id, first.id]);
  });

  it('dos llaves, mismos holds, SIMULTÁNEAS (tarjeta en línea): solo una orden nace', async () => {
    const s = await seed(2);
    const { service, createIntent } = makeService();

    const results = await Promise.allSettled([
      create(service, online(s, key('k-par-1'))),
      create(service, online(s, key('k-par-2'))),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ status: 409 });
    expect(holdsCode(lost.reason)).toBe('HOLDS_IN_ANOTHER_ORDER');
    expect(createIntent).toHaveBeenCalledTimes(1);
    expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(1);
  });

  it('dos llaves SIMULTÁNEAS con captura inmediata (taquilla): una sola cobra, la otra no llega a cobrar', async () => {
    const s = await seed(2);
    const { service, audit } = makeService();

    const results = await Promise.allSettled([
      create(service, counter(s, key('k-cash-1'))),
      create(service, counter(s, key('k-cash-2'))),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    // Según quién llegue primero a la base, la perdedora choca con el reclamo (409) o ya encuentra los
    // lugares convertidos (400). Las dos salidas son antes de cobrar; lo que no puede ser es la liquidación rota.
    const reason = lost.reason as { message?: string };
    expect(
      holdsCode(reason) === 'HOLDS_IN_ANOTHER_ORDER' ||
        /Invalid or expired holds/.test(String(reason.message))
    ).toBe(true);
    // Lo que fallaba: cobro hecho y liquidación rota.
    expect(
      audit.log.mock.calls.filter(([a]) => a.action === 'order.settlement_failed')
    ).toHaveLength(0);
    expect(
      await prisma.payment.count({ where: { orders: { some: { eventId: s.event.id } } } })
    ).toBe(1);
    expect(await prisma.order.count({ where: { eventId: s.event.id, status: 'COMPLETED' } })).toBe(
      1
    );
    expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(2);
  });

  it('pago rechazado: la persona puede intentar con otra tarjeta en una orden nueva (el reclamo se suelta solo)', async () => {
    const s = await seed(1);
    const { service, createIntent } = makeService();

    const first = await create(service, online(s, key('k-rej-1')));
    // Lo que hace PaymentService cuando CentumPay rechaza.
    await prisma.order.update({ where: { id: first.id }, data: { status: 'FAILED' } });

    const second = await create(service, online(s, key('k-rej-2')));
    expect(second.id).not.toBe(first.id);
    expect(createIntent).toHaveBeenCalledTimes(2);
    const hold = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } });
    expect(hold.orderId).toBe(second.id);
  });

  it('un cobro aprobado DESPUÉS a una orden FAILED cuyos lugares ya tomó otra orden: no se los quita, queda a devolver', async () => {
    const s = await seed(1);
    const { service, gateways } = makeService();
    const first = await create(service, online(s, key('k-late-failed-1')));
    await prisma.order.update({ where: { id: first.id }, data: { status: 'FAILED' } });
    const second = await create(service, online(s, key('k-late-failed-2')));

    // La venta de la primera (que se vio rechazada) llega aprobada.
    const err = await makePayments(gateways)
      .completeOrder(first.id, `ci-${first.id}`, { amount: 117.4, currency: 'MXN' })
      .catch((e) => e);
    expect(err).toMatchObject({ status: 409 });

    expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
      'PENDING_REFUND'
    );
    const trail = await prisma.auditEvent.findFirst({
      where: { action: 'payment.late_settlement', entityId: first.id },
    });
    expect(trail?.metadata).toMatchObject({ takenByOrderPublicId: second.publicId });
    // La segunda sigue viva, con sus lugares, y no se emitió nada.
    expect((await prisma.order.findUniqueOrThrow({ where: { id: second.id } })).status).toBe(
      'PENDING'
    );
    const hold = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } });
    expect(hold).toMatchObject({ status: 'ACTIVE', orderId: second.id });
    expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(0);
  });

  it('una orden abierta ANTES del despliegue (lugares sin reclamar): el script de relleno los reclama y la segunda orden recibe 409', async () => {
    const s = await seed(2);
    const { service } = makeService();
    const first = await create(service, online(s, key('k-backfill-1')));
    // Como si la orden la hubiera creado el código viejo: nadie marcó los lugares.
    await prisma.seatHold.updateMany({ where: { id: { in: s.holdIds } }, data: { orderId: null } });

    const dry = await runHoldClaimBackfill(prisma as unknown as BackfillPrisma, { apply: false });
    expect(dry.dryRun).toBe(true);
    expect(dry.rows.find((r) => r.orderPublicId === first.publicId)?.holdIds.sort()).toEqual(
      [...s.holdIds].sort()
    );
    expect(
      (await prisma.seatHold.findMany({ where: { id: { in: s.holdIds } } })).map((h) => h.orderId)
    ).toEqual([null, null]);

    await runHoldClaimBackfill(prisma as unknown as BackfillPrisma, { apply: true });
    expect(
      (await prisma.seatHold.findMany({ where: { id: { in: s.holdIds } } })).map((h) => h.orderId)
    ).toEqual([first.id, first.id]);

    const err = await create(service, online(s, key('k-backfill-2'))).catch((e) => e);
    expect(holdsCode(err)).toBe('HOLDS_IN_ANOTHER_ORDER');
  });

  it('soltar lugares que otra orden reclamó entre la lectura y el CAS: no se sueltan (contra la base real)', async () => {
    const s = await seed(1);
    const { service } = makeService();
    const first = await create(service, online(s, key('k-release-cas-1')));
    const real = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } });
    expect(real.orderId).toBe(first.id);

    const inventory = Object.create(InventoryService.prototype) as InventoryService;
    Object.assign(inventory, {
      prisma: {
        // La lectura vio el lugar libre (justo antes de que la orden lo reclamara); el CAS corre contra la base real.
        seatHold: {
          findUnique: async () => ({ ...real, orderId: null }),
          updateMany: (args: never) => prisma.seatHold.updateMany(args),
        },
        order: prisma.order,
      },
      redis: {
        getJson: async () => null,
        del: async () => 0,
        releaseLock: async () => 0,
        decrement: async () => 0,
      },
      waitlist: { notifyBatch: async () => undefined },
      assertHoldOwnership: () => undefined,
    });
    await expect(inventory.releaseHold(s.holdIds[0], { sessionId: 'x' })).resolves.toEqual({
      released: false,
      reason: 'not_active',
    });
    const after = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } });
    expect(after).toMatchObject({ status: 'ACTIVE', orderId: first.id });
  });

  it('taquilla: si crear el intent falla, la orden falla y suelta el reclamo (el cajero puede volver a vender los lugares)', async () => {
    const cash = getProvider('cash', 'TAQUILLA' as never);
    const spy = jest
      .spyOn(cash as unknown as { createIntent: () => Promise<never> }, 'createIntent')
      .mockRejectedValueOnce(new Error('proveedor caído'));
    try {
      const s = await seed(1);
      const { service } = makeService();
      const err = await create(service, counter(s, key('k-sync-fail-1'))).catch((e) => e);
      expect(String(err)).toContain('proveedor caído');
      expect((await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } })).status).toBe(
        'FAILED'
      );
      const again = await create(service, counter(s, key('k-sync-fail-2')));
      expect(again.status).toBe('COMPLETED');
    } finally {
      spy.mockRestore();
    }
  });

  it('orden CANCELLED o vencida: sus holds, si siguen vivos, se pueden reclamar de nuevo', async () => {
    const s = await seed(1);
    const { service } = makeService();
    const first = await create(service, online(s, key('k-can-1')));
    await prisma.order.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
    const second = await create(service, online(s, key('k-can-2')));
    expect(second.id).not.toBe(first.id);
  });

  it('apartado vencido: no se reclama (el comprador debe volver a elegir)', async () => {
    const s = await seed(1);
    await prisma.seatHold.updateMany({
      where: { id: { in: s.holdIds } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const { service, createIntent } = makeService();
    await expect(create(service, online(s, key('k-exp-1')))).rejects.toMatchObject({
      status: 400,
    });
    expect(createIntent).not.toHaveBeenCalled();
  });

  it('la misma llave NO es una segunda orden: se devuelve la que ya existe y no se reclama otra vez', async () => {
    const s = await seed(1);
    const { service, createIntent } = makeService();
    const first = await create(service, online(s, key('k-same')));
    const again = await create(service, online(s, key('k-same')));
    expect(again.publicId).toBe(first.publicId);
    expect(createIntent).toHaveBeenCalledTimes(1);
    expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(1);
  });

  it('SPEI: el apartado se extiende al plazo de pago y otra orden sigue sin poder tomarlo', async () => {
    const env = { ...process.env };
    process.env.PAYMENTS_DEMO = '1'; // Banorte sin credenciales: la referencia se arma en demo
    try {
      const s = await seed(1);
      const { service } = makeService();
      // Sin cuenta propia de CentumPay la compra cae en Banorte (SPEI/OXXO son de Banorte).
      (service as unknown as { gateways: { accountForSale: jest.Mock } }).gateways.accountForSale =
        jest.fn(async () => null);
      const first = await service.createOrder(
        online(s, key('k-spei-1'), { paymentMethod: 'SPEI' }) as never
      );
      const hold = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } });
      expect(hold.orderId).toBe(first.id);
      expect(hold.expiresAt.getTime()).toBeGreaterThan(Date.now() + 60 * 60_000);
      const second = await create(
        service,
        online(s, key('k-spei-2'), { paymentMethod: 'SPEI' })
      ).catch((e) => e);
      expect(holdsCode(second)).toBe('HOLDS_IN_ANOTHER_ORDER');
    } finally {
      process.env = env;
    }
  });
  // ---------------------------------------------------------------------------------------------------------------
  // Retomar una orden: la llave repetida y el 409 con `resume` solo para su dueño comprobado.
  // ---------------------------------------------------------------------------------------------------------------
  describe('retomar sin abrir un hueco', () => {
    const SESSION = 'sess-dueno';
    const owner = (s: { event: { id: string } }) => ({
      guestSessionId: SESSION,
      ...buyer(s.event.id),
    });

    it('adivinar la llave NO da credencial: solo lo mínimo para saber en qué quedó', async () => {
      const s = await seed(2, { guestSession: SESSION });
      const { service } = makeService();
      const first = await create(service, online(s, key('k-rep-1'), owner(s)));
      expect(first.accessToken).toBeTruthy();

      // Quien solo conoce la llave (y hasta los ids de los lugares y el correo) no es el dueño.
      const guesser = await create(service, online(s, key('k-rep-1')));
      expect(guesser).toMatchObject({ publicId: first.publicId, replayed: true });
      // Ni el id interno: junto con la llave abriría otras rutas de pago.
      expect(guesser.id).toBeUndefined();
      expect(guesser.accessToken).toBeUndefined();
      expect(guesser.deviceToken).toBeUndefined();
      expect(guesser.paymentAction).toBeUndefined();
      expect(guesser.tickets).toBeUndefined();
      expect(guesser.accessTokenHash).toBeUndefined();
      expect(Object.keys(guesser)).not.toContain('items');
    });

    it('otra sesión, otro correo o una cuenta ajena tampoco: mínima', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service } = makeService();
      await create(service, online(s, key('k-rep-2'), owner(s)));
      const other = await prisma.user.create({
        data: { email: `otra-${RUN}@${TAG}.test`, firstName: 'Otra', lastName: 'Persona' },
      });
      const attempts = [
        online(s, key('k-rep-2'), { guestSessionId: 'sess-de-otro', ...buyer(s.event.id) }),
        online(s, key('k-rep-2'), { guestSessionId: SESSION, buyerEmail: `otro@${TAG}.test` }),
        online(s, key('k-rep-2'), { actorUserId: other.id, userId: other.id }),
      ];
      for (const dto of attempts) {
        const r = await create(service, dto);
        expect(r.replayed).toBe(true);
        expect(r.accessToken).toBeUndefined();
      }
    });

    it('el dueño (sesión firmada que apartó los lugares + su correo) recibe lo mismo que al crear, con credencial nueva', async () => {
      const s = await seed(2, { guestSession: SESSION });
      const { service, createIntent } = makeService();
      const first = await create(service, online(s, key('k-rep-3'), owner(s)));

      const again = await create(service, online(s, key('k-rep-3'), owner(s)));
      expect(again.id).toBe(first.id);
      expect(again.accessToken).toBeTruthy();
      expect(again.accessToken).not.toBe(first.accessToken);
      expect(again.deviceToken).toBeTruthy();
      expect(again.replayed).toBe(true);
      expect(again.paymentAction).toMatchObject({ gateway: 'CENTUMPAY' });
      expect(again.paymentAction?.redirectUrl).toContain('pay.centum.test');
      expect(again.accessTokenHash).toBeUndefined();
      expect(createIntent).toHaveBeenCalledTimes(1);

      // La credencial nueva abre la orden; la anterior sigue valiendo durante la rotación (24 h).
      const row = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
      await expect(
        service.assertOrderAccess(row, { accessToken: again.accessToken })
      ).resolves.toBe('link');
      await expect(
        service.assertOrderAccess(row, { accessToken: first.accessToken })
      ).resolves.toBe('link');
    });

    it('la cuenta dueña de la orden también la retoma; una cuenta ajena no', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const me = await prisma.user.create({
        data: { email: `yo-${RUN}@${TAG}.test`, firstName: 'Yo', lastName: 'Mismo' },
      });
      const dto = online(s, key('k-rep-4'), {
        userId: me.id,
        actorUserId: me.id,
        buyerEmail: me.email,
      });
      const first = await create(service, dto);
      const again = await create(service, dto);
      expect(again.id).toBe(first.id);
      expect(again.accessToken).toBeTruthy();
      expect(again.paymentAction).toMatchObject({ gateway: 'CENTUMPAY' });
    });

    it('una orden cerrada no se retoma ni con prueba: CANCELLED y FAILED responden mínima, con su estado', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service } = makeService();
      const first = await create(service, online(s, key('k-rep-5'), owner(s)));
      await prisma.order.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
      const again = await create(service, online(s, key('k-rep-5'), owner(s)));
      expect(again).toMatchObject({
        publicId: first.publicId,
        status: 'CANCELLED',
        replayed: true,
      });
      expect(again.accessToken).toBeUndefined();
      await prisma.order.update({ where: { id: first.id }, data: { status: 'FAILED' } });
      // El comprador público conserva su respuesta de siempre (la web y las apps leen el estado y sueltan la llave): un 409
      // nuevo dejaba la compra atorada, porque no lo conocen. El 409 ORDER_FAILED es solo para la taquilla (prueba abajo).
      const failed = await create(service, online(s, key('k-rep-5'), owner(s)));
      expect(failed).toMatchObject({ publicId: first.publicId, status: 'FAILED', replayed: true });
      expect(failed.accessToken).toBeUndefined();
    });

    it('un llamador interno (taquilla) recibe la orden de siempre, sin las huellas del enlace', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const first = await create(service, counter(s, key('k-rep-6')));
      const again = await create(service, counter(s, key('k-rep-6')));
      expect(again.id).toBe(first.id);
      expect(again.accessTokenHash).toBeUndefined();
      expect(again).toHaveProperty('subtotal');
    });

    it('409 de lugares ocupados: con `resume` solo para el dueño; a un tercero, nada de la orden ajena', async () => {
      const env = { ...process.env };
      process.env.PAYMENTS_DEMO = '1';
      try {
        const s = await seed(1, { guestSession: SESSION });
        const { service, gateways } = makeService();
        gateways.accountForSale = jest.fn(async () => null as never); // SPEI es de Banorte
        const first = await create(
          service,
          online(s, key('k-409-1'), { paymentMethod: 'SPEI', ...owner(s) })
        );
        expect(first.paymentAction?.reference).toBeTruthy();

        const mine = await create(
          service,
          online(s, key('k-409-2'), { paymentMethod: 'SPEI', ...owner(s) })
        ).catch((e) => e);
        expect(holdsCode(mine)).toBe('HOLDS_IN_ANOTHER_ORDER');
        const body = mine.getResponse() as { resume?: Created };
        expect(body.resume).toMatchObject({
          publicId: first.publicId,
          status: 'PENDING',
          currency: 'MXN',
        });
        expect(Number(body.resume?.totalAmount)).toBe(117.4);
        expect(body.resume?.accessToken).toBeTruthy();
        expect(body.resume?.deviceToken).toBeTruthy();
        // La referencia ya entregada sigue siendo la misma: no hay segundo cobro.
        expect(body.resume?.paymentAction?.reference).toBe(first.paymentAction?.reference);

        const stranger = await create(
          service,
          online(s, key('k-409-3'), { paymentMethod: 'SPEI', guestSessionId: 'sess-de-otro' })
        ).catch((e) => e);
        expect(holdsCode(stranger)).toBe('HOLDS_IN_ANOTHER_ORDER');
        expect(stranger.getResponse()).not.toHaveProperty('resume');
        expect(JSON.stringify(stranger.getResponse())).not.toContain(first.publicId);
        const anonymous = await create(
          service,
          online(s, key('k-409-4'), { paymentMethod: 'SPEI' })
        ).catch((e) => e);
        expect(anonymous.getResponse()).not.toHaveProperty('resume');
      } finally {
        process.env = env;
      }
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  // El comprador cambia método, meses o cupón con los mismos lugares: no se queda atrapado hasta que venza.
  // ---------------------------------------------------------------------------------------------------------------
  describe('reemplazar una orden PENDING propia sin cobro iniciado', () => {
    const SESSION = 'sess-reemplazo';
    const owner = (s: { event: { id: string } }) => ({
      guestSessionId: SESSION,
      ...buyer(s.event.id),
    });

    it('dueño + pasarela dice «sin pagar»: la vieja se cancela y la nueva nace en la misma transacción', async () => {
      const s = await seed(2, { guestSession: SESSION });
      const { service, createIntent, capture } = makeService();
      const first = await create(service, online(s, key('k-rem-1'), owner(s)));

      const second = await create(service, online(s, key('k-rem-2'), owner(s)));
      expect(second.id).not.toBe(first.id);
      expect(second.status).toBe('PENDING');
      expect(createIntent).toHaveBeenCalledTimes(2);
      expect(capture).toHaveBeenCalledWith(`ci-${first.id}`, undefined, expect.anything());

      const old = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
      expect(old.status).toBe('CANCELLED');
      const claims = await prisma.seatHold.findMany({ where: { id: { in: s.holdIds } } });
      expect(claims.map((h) => h.orderId)).toEqual([second.id, second.id]);
      // El intent viejo NO se toca: si lo pagan de todos modos, la conciliación aún lo encuentra.
      const oldIntent = await prisma.paymentIntent.findFirstOrThrow({
        where: { orderId: first.id },
      });
      expect(oldIntent.status).toBe('PENDING');
      const audit = await prisma.auditEvent.findFirst({
        where: { action: 'order.replaced', entityId: first.id },
      });
      expect(audit?.metadata).toMatchObject({
        replacedByOrderId: second.id,
        reason: 'buyer_changed_payment',
      });
    });

    it('un pago tardío a la orden reemplazada NO se pierde: queda PENDING_REFUND con rastro', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, gateways, capture } = makeService();
      const first = await create(service, online(s, key('k-rem-late-1'), owner(s)));
      await create(service, online(s, key('k-rem-late-2'), owner(s)));

      // El comprador pagó la venta vieja de todos modos: CentumPay ahora dice «pagada».
      capture.mockImplementation(async (id: string) =>
        id === `ci-${first.id}`
          ? ({ success: true } as never)
          : { success: false, errorCode: 'AWAITING_CONFIRMATION' }
      );
      const payments = new PaymentService(
        prisma as never,
        {} as never,
        {} as never,
        { log: jest.fn() } as never,
        undefined,
        gateways as never
      );
      await payments.reconcileCentumPay(50);

      const late = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
      expect(late.status).toBe('PENDING_REFUND');
      const trail = await prisma.auditEvent.findFirst({
        where: { action: 'payment.late_settlement', entityId: first.id },
      });
      expect(trail?.metadata).toMatchObject({
        previousStatus: 'CANCELLED',
        externalId: `ci-${first.id}`,
      });
      // Y no emitió boletos ni tocó la orden nueva.
      expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(0);
    });

    it('si la pasarela ya la tiene PAGADA: no se reemplaza, 409 con cómo retomarla', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, createIntent, capture } = makeService();
      const first = await create(service, online(s, key('k-rem-pag-1'), owner(s)));
      capture.mockResolvedValue({ success: true } as never);

      const err = await create(service, online(s, key('k-rem-pag-2'), owner(s))).catch((e) => e);
      expect(holdsCode(err)).toBe('HOLDS_IN_ANOTHER_ORDER');
      expect((err.getResponse() as { resume?: Created }).resume?.publicId).toBe(first.publicId);
      expect(createIntent).toHaveBeenCalledTimes(1);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'PENDING'
      );
    });

    it('si no se puede VERIFICAR con la pasarela: no se reemplaza (se protege el dinero)', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, capture } = makeService();
      const first = await create(service, online(s, key('k-rem-ver-1'), owner(s)));
      capture.mockRejectedValue(new Error('CentumPay no respondió'));

      const err = await create(service, online(s, key('k-rem-ver-2'), owner(s))).catch((e) => e);
      expect(holdsCode(err)).toBe('HOLDS_IN_ANOTHER_ORDER');
      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'PENDING'
      );
    });

    it('no es el dueño (otra sesión, anónimo o cuenta ajena): nunca se cancela la orden ajena', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service } = makeService();
      const first = await create(service, online(s, key('k-rem-aj-1'), owner(s)));
      const other = await prisma.user.create({
        data: { email: `ajeno-${RUN}@${TAG}.test`, firstName: 'Ajeno', lastName: 'Total' },
      });
      for (const extra of [
        { guestSessionId: 'sess-de-otro', ...buyer(s.event.id) },
        {},
        { actorUserId: other.id, userId: other.id, buyerEmail: other.email },
        // Ojo: la sesión firmada que apartó los lugares con OTRO correo SÍ reemplaza (corregir un correo mal escrito);
        // por eso ese caso no está aquí sino en «corregir un correo mal escrito no atrapa al dueño».
      ]) {
        const err = await create(service, online(s, key(`k-rem-aj-${Math.random()}`), extra)).catch(
          (e) => e
        );
        expect(holdsCode(err)).toBe('HOLDS_IN_ANOTHER_ORDER');
        expect(err.getResponse()).not.toHaveProperty('resume');
      }
      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'PENDING'
      );
    });

    it('SPEI con referencia ya entregada = pago en curso: 409 con cómo retomarla, no se cancela', async () => {
      const env = { ...process.env };
      process.env.PAYMENTS_DEMO = '1';
      try {
        const s = await seed(1, { guestSession: SESSION });
        const { service, gateways } = makeService();
        gateways.accountForSale = jest.fn(async () => null as never);
        const first = await create(
          service,
          online(s, key('k-rem-spei-1'), { paymentMethod: 'SPEI', ...owner(s) })
        );
        const err = await create(
          service,
          online(s, key('k-rem-spei-2'), { paymentMethod: 'SPEI', ...owner(s) })
        ).catch((e) => e);
        expect(holdsCode(err)).toBe('HOLDS_IN_ANOTHER_ORDER');
        expect((err.getResponse() as { resume?: Created }).resume?.paymentAction?.reference).toBe(
          first.paymentAction?.reference
        );
        expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
          'PENDING'
        );
      } finally {
        process.env = env;
      }
    });

    it('SPEI sin referencia entregada (el cobro nunca empezó): se reemplaza', async () => {
      const env = { ...process.env };
      process.env.PAYMENTS_DEMO = '1';
      try {
        const s = await seed(1, { guestSession: SESSION });
        const { service, gateways } = makeService();
        gateways.accountForSale = jest.fn(async () => null as never);
        const first = await create(
          service,
          online(s, key('k-rem-spei0-1'), { paymentMethod: 'SPEI', ...owner(s) })
        );
        // Como si la llamada a Banorte hubiera caído antes de guardar la referencia.
        // Pasado el plazo de gracia: antes de eso podría seguir en la red y NO se reemplaza (prueba aparte).
        await prisma.paymentIntent.updateMany({
          where: { orderId: first.id },
          data: {
            externalId: null,
            metadata: { holdIds: s.holdIds },
            createdAt: new Date(Date.now() - 10 * 60_000),
          },
        });
        const second = await create(
          service,
          online(s, key('k-rem-spei0-2'), { paymentMethod: 'SPEI', ...owner(s) })
        );
        expect(second.id).not.toBe(first.id);
        expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
          'CANCELLED'
        );
      } finally {
        process.env = env;
      }
    });

    it('dos pestañas del mismo dueño a la vez: nacen una sola orden viva, nunca dos cobros', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, createIntent } = makeService();
      await create(service, online(s, key('k-rem-par-0'), owner(s)));
      const results = await Promise.allSettled([
        create(service, online(s, key('k-rem-par-1'), owner(s))),
        create(service, online(s, key('k-rem-par-2'), owner(s))),
      ]);
      // Depende del orden de llegada: la segunda puede encontrar a la primera ya completa y reemplazarla (legítimo) o ser
      // rechazada. Lo que NO puede pasar es que queden dos órdenes vivas ni que una rechazada abra una venta.
      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      expect(fulfilled.length).toBeGreaterThanOrEqual(1);
      const live = await prisma.order.count({ where: { eventId: s.event.id, status: 'PENDING' } });
      expect(live).toBe(1);
      // Ventas abiertas en la pasarela: la primera orden más una por cada petición que sí abrió orden.
      expect(createIntent).toHaveBeenCalledTimes(1 + fulfilled.length);
    });

    it('un pago que llega MIENTRAS el reemplazo cancela la orden espera su candado y la deja a devolver: no la revive', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, gateways } = makeService();
      const first = await create(service, online(s, key('k-rem-lock-1'), owner(s)));

      let paying!: Promise<unknown>;
      await prisma.$transaction(
        async (tx) => {
          // Lo que hace el reemplazo: bloquea la orden y la cancela, sin confirmar todavía.
          await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${first.id} FOR UPDATE`;
          await tx.order.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
          // El aviso de pago llega ahora: sin candado leería PENDING, cobraría y pisaría la cancelación al confirmar.
          paying = makePayments(gateways)
            .completeOrder(first.id, `ci-${first.id}`, { amount: 117.4, currency: 'MXN' })
            .catch((e) => e);
          await waitUntilBlocked(1);
        },
        { timeout: 20_000 }
      );
      expect(await paying).toMatchObject({ status: 409 });

      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'PENDING_REFUND'
      );
      const trail = await prisma.auditEvent.findFirst({
        where: { action: 'payment.late_settlement', entityId: first.id },
      });
      expect(trail?.metadata).toMatchObject({ previousStatus: 'CANCELLED' });
      expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(0);
    });

    it('un cobro aprobado tarde mientras OTRA orden reclama los lugares espera el candado de los lugares y no se los quita', async () => {
      const s = await seed(1);
      const other = await seed(1);
      const { service, gateways } = makeService();
      const first = await create(service, online(s, key('k-lock-seat-1')));
      const second = await create(service, online(other, key('k-lock-seat-2')));

      // La primera ya se vio rechazada (FAILED): su reclamo está liberado y la otra orden puede tomar los lugares.
      await prisma.order.update({ where: { id: first.id }, data: { status: 'FAILED' } });
      let paying!: Promise<unknown>;
      await prisma.$transaction(
        async (tx) => {
          // La otra orden reclama los lugares de la primera (lo hace `claimHolds`: candado + orderId).
          await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id = ${s.holdIds[0]} FOR UPDATE`;
          await tx.seatHold.update({ where: { id: s.holdIds[0] }, data: { orderId: second.id } });
          // Llega el cobro de la primera: sin candado de los lugares leería el reclamo viejo y los convertiría encima.
          paying = makePayments(gateways)
            .completeOrder(first.id, `ci-${first.id}`, { amount: 117.4, currency: 'MXN' })
            .catch((e) => e);
          await waitUntilBlocked(1);
        },
        { timeout: 20_000 }
      );
      expect(await paying).toMatchObject({ status: 409 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'PENDING_REFUND'
      );
      expect(
        (await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } })).status
      ).toBe('ACTIVE');
      expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(0);
    });

    it('admisión general: dos liquidaciones simultáneas de la misma oferta se reparten boletos distintos (no se quitan el boleto)', async () => {
      for (let round = 0; round < 4; round += 1) {
        const s = await seed(2);
        const { service, gateways } = makeService();
        const a = await create(
          service,
          online(s, key(`k-ga-${round}-a`), { holdIds: [s.holdIds[0]] })
        );
        const b = await create(
          service,
          online(s, key(`k-ga-${round}-b`), { holdIds: [s.holdIds[1]] })
        );
        const payments = makePayments(gateways);
        const settle = (id: string) =>
          payments
            .completeOrder(id, `ci-${id}`, { amount: 117.4, currency: 'MXN' })
            .catch((e) => e);

        let settling!: Promise<unknown[]>;
        await prisma.$transaction(
          async (tx) => {
            // Los dos avisos de pago llegan juntos: ambos esperan el mismo candado y arrancan a la vez al soltarse.
            await tx.$queryRaw`SELECT id FROM "SeatHold" WHERE id IN (${s.holdIds[0]}, ${s.holdIds[1]}) ORDER BY id FOR UPDATE`;
            settling = Promise.all([settle(a.id), settle(b.id)]);
            await waitUntilBlocked(2);
          },
          { timeout: 20_000 }
        );
        await settling;

        const orders = await prisma.order.findMany({ where: { id: { in: [a.id, b.id] } } });
        expect(orders.map((o) => o.status)).toEqual(['COMPLETED', 'COMPLETED']);
        // Un boleto SOLD por orden, y distintos: ninguna quedó pagada sin boleto.
        for (const id of [a.id, b.id]) {
          const mine = await prisma.ticket.count({
            where: { status: 'SOLD', orderItem: { orderId: id } },
          });
          expect(mine).toBe(1);
        }
        expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(
          2
        );
      }
    });

    it('un SEGUNDO cobro distinto a una orden que ya espera devolución deja su propio rastro; el mismo cobro repetido no', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, gateways } = makeService();
      const first = await create(service, online(s, key('k-late-2x-1'), owner(s)));
      await prisma.order.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
      // Auditoría que SÍ escribe en la base (la real pasa por AuditService; aquí basta con guardar el evento).
      const payments = makePayments(gateways, {
        log: async (e: {
          action: string;
          entityType: string;
          entityId: string;
          organizationId?: string;
          metadata?: unknown;
        }) =>
          prisma.auditEvent.create({
            data: {
              action: e.action,
              entityType: e.entityType,
              entityId: e.entityId,
              organizationId: e.organizationId,
              metadata: e.metadata as never,
            },
          }),
      });
      const pay = (ext: string) =>
        payments.completeOrder(first.id, ext, { amount: 117.4, currency: 'MXN' }).catch((e) => e);

      await pay('venta-a'); // CANCELLED -> PENDING_REFUND con su rastro
      await pay('venta-a'); // la conciliación vuelve a ver la misma
      await pay('venta-b'); // otra venta de la misma orden, también pagada
      await pay('venta-b');

      const trail = await prisma.auditEvent.findMany({
        where: {
          entityId: first.id,
          action: { in: ['payment.late_settlement', 'payment.duplicate_settlement'] },
        },
      });
      const externals = trail.map((t) => (t.metadata as { externalId?: string }).externalId).sort();
      expect(externals).toEqual(['venta-a', 'venta-b']);
    });

    it('las ventas de más de 6 h se concilian: la reemplazada queda a devolver y la normal se completa', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, gateways, capture } = makeService();
      const first = await create(service, online(s, key('k-rem-36-1'), owner(s)));
      await create(service, online(s, key('k-rem-36-2'), owner(s)));
      const second = await prisma.order.findFirstOrThrow({
        where: { eventId: s.event.id, status: 'PENDING' },
      });
      const tenHoursAgo = new Date(Date.now() - 10 * 3_600_000);
      await prisma.paymentIntent.updateMany({
        where: { orderId: { in: [first.id, second.id] } },
        data: { createdAt: tenHoursAgo },
      });
      capture.mockImplementation(async () => ({ success: true }) as never);
      await makePayments(gateways).reconcileCentumPay(500);

      // Las dos se ven mientras viva el token (24 h): la reemplazada queda a devolver y la normal, con su apartado, emite.
      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'PENDING_REFUND'
      );
      expect((await prisma.order.findUniqueOrThrow({ where: { id: second.id } })).status).toBe(
        'COMPLETED'
      );
    });

    it('muchas ventas viejas reemplazadas no impiden ver un pago nuevo ni el de una reemplazada más reciente en la fila (rotan)', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service, gateways, capture } = makeService();
      const first = await create(service, online(s, key('k-rem-rot-1'), owner(s)));
      const second = await create(service, online(s, key('k-rem-rot-2'), owner(s)));
      const tenHoursAgo = new Date(Date.now() - 10 * 3_600_000);
      // 25 ventas de relleno de órdenes que no existen, más viejas en turno que la real.
      for (let i = 0; i < 25; i += 1) {
        await prisma.paymentIntent.create({
          data: {
            orderId: `hcl-fill-order-${i}`,
            provider: 'CENTUMPAY',
            externalId: `hcl-fill-${RUN}-${i}`,
            amount: '1.00',
            currency: 'MXN',
            status: 'PENDING',
            createdAt: tenHoursAgo,
            updatedAt: new Date(Date.now() - 3_600_000 - i * 1000),
            metadata: { gatewayAccountId: 'acc-prueba', replacedByOrderId: 'x' },
          },
        });
      }
      await prisma.paymentIntent.updateMany({
        where: { orderId: first.id },
        data: { createdAt: tenHoursAgo, updatedAt: new Date() },
      });
      capture.mockImplementation(async (id: string) =>
        id === `ci-${first.id}`
          ? ({ success: true } as never)
          : id === `ci-${second.id}`
            ? ({ success: true } as never)
            : { success: false, errorCode: 'AWAITING_CONFIRMATION' }
      );
      const payments = makePayments(gateways);
      // 12 ventas normales sin pagar, más viejas que la de la orden nueva: con `createdAt asc` y un lote chico llenaban
      // la consulta siempre y el pago de la orden nueva nunca se veía.
      for (let i = 0; i < 12; i += 1) {
        await prisma.paymentIntent.create({
          data: {
            orderId: `hcl-fill-order-n${i}`,
            provider: 'CENTUMPAY',
            externalId: `hcl-fill-${RUN}-n${i}`,
            amount: '1.00',
            currency: 'MXN',
            status: 'PENDING',
            createdAt: new Date(Date.now() - 3_600_000),
            updatedAt: new Date(Date.now() - 3_600_000),
            metadata: { gatewayAccountId: 'acc-prueba' },
          },
        });
      }
      // Lote chico (5) para que el relleno no quepa en una corrida: tienen que ROTAR y llegar a las dos.
      let runs = 0;
      const status = async (id: string) =>
        (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
      while (
        runs < 60 &&
        !(
          (await status(second.id)) === 'COMPLETED' && (await status(first.id)) === 'PENDING_REFUND'
        )
      ) {
        await payments.reconcileCentumPay(5);
        runs += 1;
      }
      expect(await status(second.id)).toBe('COMPLETED');
      expect(await status(first.id)).toBe('PENDING_REFUND');
    });

    it('la llamada a la pasarela de la primera sigue en curso (sin externalId, recién creada): NO se reemplaza', async () => {
      const env = { ...process.env };
      process.env.PAYMENTS_DEMO = '1';
      try {
        const s = await seed(1, { guestSession: SESSION });
        const { service, gateways } = makeService();
        gateways.accountForSale = jest.fn(async () => null as never);
        const first = await create(
          service,
          online(s, key('k-rem-start-1'), { paymentMethod: 'SPEI', ...owner(s) })
        );
        await prisma.paymentIntent.updateMany({
          where: { orderId: first.id },
          data: { externalId: null, metadata: { holdIds: s.holdIds } },
        });
        const err = await create(
          service,
          online(s, key('k-rem-start-2'), { paymentMethod: 'SPEI', ...owner(s) })
        ).catch((e) => e);
        expect(holdsCode(err)).toBe('HOLDS_IN_ANOTHER_ORDER');
        // Sin referencia ni enlace todavía: no hay `paymentAction` vacío que confunda al cliente.
        const resume = (err.getResponse() as { resume?: Created }).resume;
        expect(resume?.publicId).toBe(first.publicId);
        expect(resume?.paymentAction).toBeUndefined();
        expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
          'PENDING'
        );
      } finally {
        process.env = env;
      }
    });

    it('Banorte no entrega referencia (error al crear el intent): la orden falla, suelta el reclamo y acorta el apartado extendido', async () => {
      const env = { ...process.env };
      process.env.PAYMENTS_DEMO = '1';
      const banorte = getProvider('banorte', 'WEB' as never);
      const spy = jest
        .spyOn(banorte as unknown as { createIntent: () => Promise<never> }, 'createIntent')
        .mockRejectedValueOnce(new Error('SPEI sin CLABE configurada'));
      try {
        const s = await seed(1, { guestSession: SESSION });
        const { service, gateways } = makeService();
        gateways.accountForSale = jest.fn(async () => null as never);
        const err = await create(
          service,
          online(s, key('k-banorte-fail-1'), { paymentMethod: 'SPEI', ...owner(s) })
        ).catch((e) => e);
        expect(String(err)).toContain('SPEI sin CLABE');

        const order = await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } });
        expect(order.status).toBe('FAILED');
        const hold = await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } });
        // Se había extendido a la fecha límite del SPEI (12-24 h): vuelve al apartado corto.
        expect(hold.expiresAt.getTime()).toBeLessThan(Date.now() + 20 * 60_000);
        // Y el comprador puede intentar de nuevo sin esperar: el reclamo ya no lo detiene.
        gateways.accountForSale = jest.fn(async () => ({ id: 'acc-prueba' }));
        const again = await create(service, online(s, key('k-banorte-fail-2'), owner(s)));
        expect(again.status).toBe('PENDING');
      } finally {
        spy.mockRestore();
        process.env = env;
      }
    });

    it('corregir un correo mal escrito no atrapa al dueño: la sesión firmada con todos los lugares basta para reemplazar', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service } = makeService();
      const first = await create(service, online(s, key('k-rem-mail-1'), owner(s)));
      const second = await create(
        service,
        online(s, key('k-rem-mail-2'), {
          guestSessionId: SESSION,
          buyerName: 'Ana Pérez',
          buyerEmail: `corregido-${s.event.id}@${TAG}.test`,
        })
      );
      expect(second.id).not.toBe(first.id);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
        'CANCELLED'
      );
    });

    it('el intent de la orden reemplazada queda marcado para que la conciliación lo siga buscando', async () => {
      const s = await seed(1, { guestSession: SESSION });
      const { service } = makeService();
      const first = await create(service, online(s, key('k-rem-mark-1'), owner(s)));
      const second = await create(service, online(s, key('k-rem-mark-2'), owner(s)));
      const intent = await prisma.paymentIntent.findFirstOrThrow({ where: { orderId: first.id } });
      expect(intent.metadata).toMatchObject({ replacedByOrderId: second.id });
    });
  });
  // ---------------------------------------------------------------------------------------------------------------
  // «El total cambió»: nunca se cobra más de lo que el comprador aprobó en pantalla.
  // ---------------------------------------------------------------------------------------------------------------
  describe('expectedTotal · el total cambió', () => {
    const totalCode = (e: unknown) =>
      (e as { getResponse?: () => { code?: string } }).getResponse?.().code;

    it('el total aprobado es el de la orden: la compra sigue', async () => {
      const s = await seed(2);
      const { service } = makeService();
      const order = await create(service, online(s, key('k-tot-1'), { expectedTotal: 234.8 }));
      expect(order.status).toBe('PENDING');
    });

    it('los meses suman un cargo que la pantalla no cotizó y el apartado no tiene tope: 409 con el total nuevo, sin apartar ni cobrar', async () => {
      const s = await seed(2, { quoted: false });
      const { service, createIntent } = makeService();
      const err = await create(
        service,
        online(s, key('k-tot-2'), { installments: 3, expectedTotal: 234.8 })
      ).catch((e) => e);
      expect(err).toMatchObject({ status: 409 });
      expect(totalCode(err)).toBe('ORDER_TOTAL_CHANGED');
      expect(err.getResponse()).toMatchObject({
        statusCode: 409,
        expectedTotal: 234.8,
        total: 274.8,
        currency: 'MXN',
      });
      expect(createIntent).not.toHaveBeenCalled();
      expect(await prisma.order.count({ where: { eventId: s.event.id } })).toBe(0);
      const holds = await prisma.seatHold.findMany({ where: { id: { in: s.holdIds } } });
      expect(holds.map((h) => h.orderId)).toEqual([null, null]);
    });

    it('el comprador confirma el total nuevo y reenvía: ahora sí se abre la orden', async () => {
      const s = await seed(2, { quoted: false });
      const { service } = makeService();
      const order = await create(
        service,
        online(s, key('k-tot-3'), { installments: 3, expectedTotal: 274.8 })
      );
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(Number(row.totalAmount)).toBe(274.8);
    });

    it('con apartados cotizados el tope protege: se cobra la cotización y no hay 409', async () => {
      const s = await seed(2);
      const { service } = makeService();
      const order = await create(
        service,
        online(s, key('k-tot-4'), { installments: 3, expectedTotal: 234.8 })
      );
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(Number(row.totalAmount)).toBe(234.8);
    });

    it('repetir la llave con un total aprobado MENOR al de la orden abierta: 409 con el total, sin credenciales', async () => {
      const s = await seed(2, { quoted: false, guestSession: 'sess-total' });
      const { service } = makeService();
      const owner = { guestSessionId: 'sess-total', ...buyer(s.event.id) };
      const first = await create(
        service,
        online(s, key('k-tot-rep-1'), { installments: 3, expectedTotal: 274.8, ...owner })
      );
      expect(first.status).toBe('PENDING');

      // El comprador cambió de idea y la pantalla ahora aprobó 234.80: no se le deja seguir con la orden de 274.80.
      const err = await create(
        service,
        online(s, key('k-tot-rep-1'), { installments: 3, expectedTotal: 234.8, ...owner })
      ).catch((e) => e);
      expect(totalCode(err)).toBe('ORDER_TOTAL_CHANGED');
      expect(err.getResponse()).toMatchObject({ expectedTotal: 234.8, total: 274.8 });
      expect(JSON.stringify(err.getResponse())).not.toContain('accessToken');

      // Con el total aprobado correcto, sigue como siempre.
      const again = await create(
        service,
        online(s, key('k-tot-rep-1'), { installments: 3, expectedTotal: 274.8, ...owner })
      );
      expect(again.id).toBe(first.id);
      expect(again.replayed).toBe(true);
    });

    it('el 409 de lugares ocupados no ofrece retomar una orden más cara que el total aprobado: pide confirmar el total', async () => {
      const s = await seed(2, { quoted: false, guestSession: 'sess-total2' });
      const { service, capture } = makeService();
      const owner = { guestSessionId: 'sess-total2', ...buyer(s.event.id) };
      // La primera lleva meses (274.80) y la pasarela ya la tiene pagada: no se puede reemplazar, solo retomar.
      await create(service, online(s, key('k-tot-res-1'), { installments: 3, ...owner }));
      capture.mockImplementation(async () => ({ success: true }) as never);
      const err = await create(
        service,
        online(s, key('k-tot-res-2'), { expectedTotal: 234.8, ...owner })
      ).catch((e) => e);
      expect(totalCode(err)).toBe('ORDER_TOTAL_CHANGED');
      expect(err.getResponse()).toMatchObject({ expectedTotal: 234.8, total: 274.8 });
      expect(JSON.stringify(err.getResponse())).not.toContain('accessToken');
      // Y NO rotó la credencial de la orden ajena a medias (rotar y tirar el token mataba el enlace del correo).
      const row = await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } });
      expect(row.accessTokenPrevHash).toBeNull();
    });

    it('un total menor que el aprobado no pide confirmación: nunca paga más', async () => {
      const s = await seed(2);
      const { service } = makeService();
      const order = await create(service, online(s, key('k-tot-5'), { expectedTotal: 999 }));
      expect(order.status).toBe('PENDING');
    });
  });

  /** Evento con DOS ofertas (A y B) y, por orden, un apartado en cada una (boleto HELD + hold ACTIVE, 1 a 1). */
  async function seedCross(orderCount: number) {
    const s = await seed(0);
    const offerB = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'VIP',
        zone: 'VIP',
        basePrice: '100.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    const mk = async (offerId: string, tag: string) => {
      await prisma.ticket.create({
        data: { code: `${s.event.slug}-${tag}`, eventId: s.event.id, offerId, status: 'HELD' },
      });
      const hold = await prisma.seatHold.create({
        data: {
          eventId: s.event.id,
          offerId,
          quantity: 1,
          expiresAt: new Date(Date.now() + 10 * 60_000),
          quotedSubtotal: '100.00',
          quotedFees: '15.00',
          quotedTaxes: '2.40',
          quotedTotal: '117.40',
        },
      });
      return hold.id;
    };
    const holds: Array<{ a: string; b: string }> = [];
    for (let i = 0; i < orderCount; i += 1) {
      // Las órdenes impares crean primero el apartado de B: el id (y el orden físico en que la base los devuelve) queda
      // en orden CRUZADO respecto de las pares, que es lo que desordenaba la liquidación.
      if (i % 2 === 1) {
        const b = await mk(offerB.id, `b${i}`);
        holds.push({ a: await mk(s.offer.id, `a${i}`), b });
      } else {
        holds.push({ a: await mk(s.offer.id, `a${i}`), b: await mk(offerB.id, `b${i}`) });
      }
    }
    return { ...s, offerA: s.offer, offerB, holds };
  }

  /** Venta de taquilla con partidas EXPLÍCITAS (el orden de `items` es el orden en que se liquida). */
  function counterItems(
    s: { event: { id: string } },
    key: string,
    items: Array<{ offerId: string; holdIds: string[] }>
  ) {
    return {
      eventId: s.event.id,
      items,
      ...buyer(`${s.event.id}-${key}`),
      paymentMethod: 'CASH',
      channel: 'TAQUILLA' as never,
      idempotencyKey: key,
    };
  }

  /** Candado de fila sobre las dos ofertas, como el de una venta que ya las está actualizando. */
  async function holdingOfferLocks(offerIds: string[], whileHeld: () => Promise<void>) {
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Offer" WHERE id IN (${Prisma.join(offerIds)}) FOR NO KEY UPDATE`;
        await whileHeld();
      },
      { timeout: 30_000 }
    );
  }

  describe('liquidación con el dinero ya cobrado: ofertas cruzadas, lugares perdidos y reintento de la base', () => {
    const retryWarnings = (spy: jest.SpyInstance) =>
      spy.mock.calls.filter((c) => String(c[0]).includes('la base abortó la transacción'));

    it('taquilla: dos ventas de las mismas ofertas en orden CRUZADO (A,B contra B,A) no se interbloquean', async () => {
      const s = await seedCross(2);
      const { service } = makeService();
      const warn = jest.spyOn(Logger.prototype, 'warn');
      try {
        let both!: Promise<Created[]>;
        await holdingOfferLocks([s.offerA.id, s.offerB.id], async () => {
          both = Promise.all([
            create(
              service,
              counterItems(s, key('k-cross-1'), [
                { offerId: s.offerA.id, holdIds: [s.holds[0].a] },
                { offerId: s.offerB.id, holdIds: [s.holds[0].b] },
              ])
            ),
            create(
              service,
              counterItems(s, key('k-cross-2'), [
                { offerId: s.offerB.id, holdIds: [s.holds[1].b] },
                { offerId: s.offerA.id, holdIds: [s.holds[1].a] },
              ])
            ),
          ]);
          // Las dos llegan a actualizar ofertas y esperan el candado: se sueltan JUNTAS.
          await waitUntilBlocked(2);
        });
        const [x, y] = await both;
        expect([x.status, y.status]).toEqual(['COMPLETED', 'COMPLETED']);
        expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(
          4
        );
        // El orden fijo EVITA el interbloqueo: no hizo falta ni un solo reintento de la base.
        expect(retryWarnings(warn)).toHaveLength(0);
      } finally {
        warn.mockRestore();
      }
    });

    it('en línea (aviso de pago): dos órdenes de las mismas ofertas en orden cruzado tampoco se interbloquean', async () => {
      const s = await seedCross(2);
      const { service, gateways } = makeService();
      const first = await create(
        service,
        online(s, key('k-xweb-1'), {
          holdIds: undefined,
          items: [
            { offerId: s.offerA.id, holdIds: [s.holds[0].a] },
            { offerId: s.offerB.id, holdIds: [s.holds[0].b] },
          ],
        })
      );
      const second = await create(
        service,
        online(s, key('k-xweb-2'), {
          holdIds: undefined,
          items: [
            { offerId: s.offerB.id, holdIds: [s.holds[1].b] },
            { offerId: s.offerA.id, holdIds: [s.holds[1].a] },
          ],
        })
      );
      const payments = makePayments(gateways);
      const warn = jest.spyOn(Logger.prototype, 'warn');
      try {
        let both!: Promise<unknown[]>;
        await holdingOfferLocks([s.offerA.id, s.offerB.id], async () => {
          both = Promise.all(
            [first, second].map((o) =>
              payments.completeOrder(o.id, `ci-${o.id}`, { amount: 234.8, currency: 'MXN' })
            )
          );
          await waitUntilBlocked(2);
        });
        await both;
        const rows = await prisma.order.findMany({ where: { id: { in: [first.id, second.id] } } });
        expect(rows.map((o) => o.status)).toEqual(['COMPLETED', 'COMPLETED']);
        expect(retryWarnings(warn)).toHaveLength(0);
      } finally {
        warn.mockRestore();
      }
    });

    it('un interbloqueo pasajero de la base se reintenta: la venta sale y el cobro NO se repite', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const cash = getProvider('cash', 'TAQUILLA' as never);
      const capture = jest.spyOn(cash, 'capture');
      const claim = jest
        .spyOn(
          service as unknown as { claimGeneralAdmissionTicket: () => Promise<void> },
          'claimGeneralAdmissionTicket'
        )
        .mockRejectedValueOnce(
          new Prisma.PrismaClientKnownRequestError('deadlock', {
            code: 'P2034',
            clientVersion: 'test',
          })
        );
      try {
        const sale = await create(service, counter(s, key('k-retry-ok')));
        expect(sale.status).toBe('COMPLETED');
        expect(claim).toHaveBeenCalledTimes(2); // un intento abortado y el que salió
        expect(capture).toHaveBeenCalledTimes(1); // el cobro, una sola vez
        expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(
          1
        );
      } finally {
        claim.mockRestore();
        capture.mockRestore();
      }
    });

    it('si la base sigue fallando tras los reintentos: orden «por devolver» con rastro, mensaje claro y sin segundo cobro', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const cash = getProvider('cash', 'TAQUILLA' as never);
      const capture = jest.spyOn(cash, 'capture');
      const deadlock = () =>
        new Prisma.PrismaClientKnownRequestError('deadlock', {
          code: 'P2034',
          clientVersion: 'test',
        });
      const claim = jest
        .spyOn(
          service as unknown as { claimGeneralAdmissionTicket: () => Promise<void> },
          'claimGeneralAdmissionTicket'
        )
        .mockImplementation(async () => {
          throw deadlock();
        });
      try {
        const err = await create(service, counter(s, key('k-retry-bad'))).catch((e) => e);
        expect(err).toMatchObject({ status: 409 });
        expect(err.getResponse()).toMatchObject({
          code: 'SETTLEMENT_REFUND_REQUIRED',
          refundAmount: 117.4,
          currency: 'MXN',
          paymentMethod: 'CASH',
        });
        // Al cajero se le dice qué hacer con el dinero.
        expect(err.getResponse().message).toMatch(/Devuelve .*117\.40.* en efectivo/);
        expect(claim).toHaveBeenCalledTimes(3); // acotado
        expect(capture).toHaveBeenCalledTimes(1); // nunca se vuelve a cobrar

        const order = await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } });
        expect(order.status).toBe('PENDING_REFUND');
        const intent = await prisma.paymentIntent.findFirstOrThrow({
          where: { orderId: order.id },
        });
        expect(intent.status).toBe('COMPLETED'); // el dinero SÍ entró y el intent lo dice
        const trace = await prisma.auditEvent.findFirstOrThrow({
          where: { entityId: order.id, action: 'order.settlement_failed' },
        });
        expect(trace.metadata).toMatchObject({ refundRequired: true, reasonCode: 'technical' });
        expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(
          0
        );

        // La misma llave vuelve a decir «por devolver», no «vendido».
        const again = await create(service, counter(s, key('k-retry-bad'))).catch((e) => e);
        expect(again.getResponse()).toMatchObject({ code: 'SETTLEMENT_REFUND_REQUIRED' });
        expect(capture).toHaveBeenCalledTimes(1);
      } finally {
        claim.mockRestore();
        capture.mockRestore();
      }
    });

    it('si el cobro LANZA un error (el cargo pudo hacerse): la orden queda PENDING pero con rastro para conciliar', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const cash = getProvider('cash', 'TAQUILLA' as never);
      const capture = jest
        .spyOn(cash, 'capture')
        .mockRejectedValueOnce(new Error('la terminal no contestó'));
      try {
        const err = await create(service, counter(s, key('k-capture-throws'))).catch((e) => e);
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).message).toBe('la terminal no contestó');
        const order = await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } });
        expect(order.status).toBe('PENDING'); // incierto: no se marca devolver ni cancelar a ciegas
        const trace = await prisma.auditEvent.findFirstOrThrow({
          where: { entityId: order.id, action: 'order.capture_uncertain' },
        });
        expect(trace.metadata).toMatchObject({
          publicId: order.publicId,
          reason: 'la terminal no contestó',
        });
      } finally {
        capture.mockRestore();
      }
    });

    it('un fallo pasajero de la base al MARCAR «por devolver» se reintenta: la orden no queda PENDING con el dinero cobrado', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const cash = getProvider('cash', 'TAQUILLA' as never);
      const deadlock = () =>
        new Prisma.PrismaClientKnownRequestError('deadlock', {
          code: 'P2034',
          clientVersion: 'test',
        });
      const claim = jest
        .spyOn(
          service as unknown as { claimGeneralAdmissionTicket: () => Promise<void> },
          'claimGeneralAdmissionTicket'
        )
        .mockImplementation(async () => {
          throw deadlock();
        });
      // Tras el cobro: 3 transacciones de liquidación (abortadas) y la 4.ª es la que marca «por devolver»: esa cae una vez.
      let afterCapture = false;
      let txCalls = 0;
      const realCapture = cash.capture.bind(cash);
      const capture = jest.spyOn(cash, 'capture').mockImplementationOnce(async (...args) => {
        const out = await realCapture(...args);
        afterCapture = true;
        return out;
      });
      const realTx = prisma.$transaction.bind(prisma);
      const tx = jest.spyOn(prisma, '$transaction').mockImplementation(((...args: unknown[]) => {
        if (afterCapture && ++txCalls === 4) return Promise.reject(deadlock());
        return (realTx as (...a: unknown[]) => unknown)(...args);
      }) as never);
      try {
        const err = await create(service, counter(s, key('k-mark-retry'))).catch((e) => e);
        expect(err.getResponse()).toMatchObject({ code: 'SETTLEMENT_REFUND_REQUIRED' });
        expect(txCalls).toBeGreaterThanOrEqual(5); // 3 liquidaciones + 1 marca caída + 1 marca reintentada
        const order = await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } });
        expect(order.status).toBe('PENDING_REFUND');
        expect(capture).toHaveBeenCalledTimes(1);
      } finally {
        tx.mockRestore();
        claim.mockRestore();
        capture.mockRestore();
      }
    });

    it('un apartado que venció y se soltó mientras cobraba el proveedor NO le quita el boleto a otra orden', async () => {
      const s = await seed(2); // holds h0 (esta venta) y h1 (otra orden, aún apartado)
      const { service } = makeService();
      const cash = getProvider('cash', 'TAQUILLA' as never);
      const realCapture = cash.capture.bind(cash);
      const capture = jest.spyOn(cash, 'capture').mockImplementationOnce(async (...args) => {
        // Entre abrir la venta y liquidar: el barrido soltó el apartado de ESTA venta.
        await prisma.seatHold.update({ where: { id: s.holdIds[0] }, data: { status: 'EXPIRED' } });
        const mine = await prisma.ticket.findFirstOrThrow({
          where: { eventId: s.event.id, offerId: s.offer.id, status: 'HELD' },
          orderBy: { code: 'asc' },
        });
        await prisma.ticket.update({ where: { id: mine.id }, data: { status: 'AVAILABLE' } });
        return realCapture(...args);
      });
      try {
        const err = await create(service, {
          ...counter(s, key('k-lost-hold')),
          holdIds: [s.holdIds[0]],
        }).catch((e) => e);
        expect(err.getResponse()).toMatchObject({
          code: 'SETTLEMENT_REFUND_REQUIRED',
          reason: 'holds_lost',
        });
        const order = await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } });
        expect(order.status).toBe('PENDING_REFUND');
        // El boleto apartado de la OTRA orden sigue apartado: no se vendió a esta.
        expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(
          0
        );
        expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'HELD' } })).toBe(
          1
        );
        expect(
          await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[1] } })
        ).toMatchObject({
          status: 'ACTIVE',
        });
      } finally {
        capture.mockRestore();
      }
    });

    it('si la orden se canceló mientras cobraba el proveedor, el dinero queda «por devolver», no perdido', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const cash = getProvider('cash', 'TAQUILLA' as never);
      const realCapture = cash.capture.bind(cash);
      const capture = jest.spyOn(cash, 'capture').mockImplementationOnce(async (...args) => {
        await prisma.order.updateMany({
          where: { eventId: s.event.id },
          data: { status: 'CANCELLED' },
        });
        return realCapture(...args);
      });
      try {
        const err = await create(service, counter(s, key('k-cancel-mid'))).catch((e) => e);
        expect(err.getResponse()).toMatchObject({
          code: 'SETTLEMENT_REFUND_REQUIRED',
          reason: 'order_not_pending',
        });
        expect(
          (await prisma.order.findFirstOrThrow({ where: { eventId: s.event.id } })).status
        ).toBe('PENDING_REFUND');
      } finally {
        capture.mockRestore();
      }
    });
  });

  describe('cobros que llegan a una orden que ya no espera pago', () => {
    /** Auditoría que SÍ escribe en la base. */
    const dbAudit = {
      log: async (e: {
        action: string;
        entityType: string;
        entityId: string;
        organizationId?: string;
        metadata?: unknown;
      }) =>
        prisma.auditEvent.create({
          data: {
            action: e.action,
            entityType: e.entityType,
            entityId: e.entityId,
            organizationId: e.organizationId,
            metadata: e.metadata as never,
          },
        }),
    };
    const blocked = (action: string) => ({ action, message: 'bloqueado', metadata: {} }) as never;
    const duplicates = (orderId: string) =>
      prisma.auditEvent.findMany({
        where: { entityId: orderId, action: 'payment.duplicate_settlement' },
      });

    it('un cobro bloqueado que llega cuando OTRO aviso ya completó la orden NO la degrada a «por devolver»: queda su rastro de cobro de más', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-mark-done'), {}));
      const payments = makePayments(gateways, dbAudit);
      await payments.completeOrder(order.id, 'cobro-bueno', { amount: 117.4, currency: 'MXN' });
      expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(1);

      // El aviso malo (descuadre) termina de revertirse DESPUÉS de que la orden se completó.
      await (
        payments as unknown as {
          markOrderPendingRefund: (id: string, ext: string, e: unknown) => Promise<void>;
        }
      ).markOrderPendingRefund(order.id, 'cobro-malo', blocked('payment.settlement_mismatch'));

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'COMPLETED'
      );
      expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'SOLD' } })).toBe(1);
      const trail = await duplicates(order.id);
      expect(trail.map((t) => (t.metadata as { externalId?: string }).externalId)).toEqual([
        'cobro-malo',
      ]);
    });

    it('marcar «por devolver» deja la marca y su rastro juntos, y el mismo cobro repetido no se anota como segundo cobro', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-mark-twice'), {}));
      await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
      const payments = makePayments(gateways, dbAudit);
      const mark = () =>
        (
          payments as unknown as {
            markOrderPendingRefund: (id: string, ext: string, e: unknown) => Promise<void>;
          }
        ).markOrderPendingRefund(order.id, 'cobro-x', blocked('payment.late_settlement'));
      // Dos avisos del MISMO cobro a la vez (webhook y conciliación): una sola marca y un solo rastro.
      await Promise.all([mark(), mark()]);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'PENDING_REFUND'
      );
      const trail = await prisma.auditEvent.findMany({ where: { entityId: order.id } });
      expect(trail.filter((t) => t.action === 'payment.late_settlement')).toHaveLength(1);
      expect(await duplicates(order.id)).toHaveLength(0);
    });

    it('un SEGUNDO cobro sobre una orden ya REEMBOLSADA deja rastro; el aviso repetido del cobro original no', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-refunded-2x'), {}));
      const payments = makePayments(gateways, dbAudit);
      await payments.completeOrder(order.id, 'cobro-original', { amount: 117.4, currency: 'MXN' });
      await prisma.order.update({ where: { id: order.id }, data: { status: 'REFUNDED' } });

      const pay = (ext: string) =>
        payments.completeOrder(order.id, ext, { amount: 117.4, currency: 'MXN' }).catch((e) => e);
      await pay('cobro-original'); // el aviso del cobro que ya se devolvió
      expect(await duplicates(order.id)).toHaveLength(0);
      await pay('cobro-extra');
      await pay('cobro-extra');
      const trail = await duplicates(order.id);
      expect(trail.map((t) => (t.metadata as { externalId?: string }).externalId)).toEqual([
        'cobro-extra',
      ]);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'REFUNDED'
      );
    });

    const markPending = (payments: unknown, orderId: string, ext: string, action: string) =>
      (
        payments as {
          markOrderPendingRefund: (id: string, ext: string, e: unknown) => Promise<void>;
        }
      ).markOrderPendingRefund(orderId, ext, blocked(action));

    it('el MISMO cobro que completó la orden, llegando después como «descuadre», no se anota como cobro de más', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-same-pay'), {}));
      const payments = makePayments(gateways, dbAudit);
      const mismo = key('cobro-mismo');
      await payments.completeOrder(order.id, mismo, { amount: 117.4, currency: 'MXN' });

      // Estricto: el aviso con otro importe se bloquea y termina de revertirse DESPUÉS de que la consulta del comprador
      // (que no manda importe) ya completó la orden con ese mismo cobro. Antes: «se cobró dos veces, devuelve uno».
      await markPending(payments, order.id, mismo, 'payment.settlement_mismatch');
      expect(await duplicates(order.id)).toHaveLength(0);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'COMPLETED'
      );

      // Un cobro DISTINTO sí es dinero de más.
      await markPending(payments, order.id, 'cobro-otro', 'payment.settlement_mismatch');
      expect(
        (await duplicates(order.id)).map((t) => (t.metadata as { externalId?: string }).externalId)
      ).toEqual(['cobro-otro']);
    });

    it('un fallo pasajero de la base (db_conflict) NO cuenta como rastro de devolución: el cobro duplicado real que llega después sí lo deja', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-db-conflict-trace'), {}));
      await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
      const payments = makePayments(gateways, dbAudit);
      // El cobro X dejó la orden «por devolver».
      await markPending(payments, order.id, 'cobro-x', 'payment.late_settlement');
      // El cobro Y agotó los reintentos de la base: solo quedó el aviso de fallo pasajero (no hay nada que devolver aún).
      await prisma.auditEvent.create({
        data: {
          action: 'order.settlement_failed',
          entityType: 'Order',
          entityId: order.id,
          organizationId: s.org.id,
          metadata: { externalId: 'cobro-y', reasonCode: 'db_conflict', refundRequired: false },
        },
      });

      // Y vuelve a llegar sobre la orden ya «por devolver»: es un cobro de MÁS y debe quedar anotado, una sola vez.
      const pay = () =>
        payments
          .completeOrder(order.id, 'cobro-y', { amount: 117.4, currency: 'MXN' })
          .catch((e) => e);
      expect(await pay()).toMatchObject({ status: 409 });
      await pay();
      expect(
        (await duplicates(order.id)).map((t) => (t.metadata as { externalId?: string }).externalId)
      ).toEqual(['cobro-y']);
    });

    /** Un asiento numerado que otro comprador eligió: boleto HELD con asiento y su apartado. */
    async function seatedHoldOfAnotherBuyer(s: Awaited<ReturnType<typeof seed>>) {
      const layout = await prisma.venueLayout.create({
        data: { venueId: s.event.venueId, name: `L-${s.event.slug}`, mapData: {} },
      });
      const section = await prisma.section.create({
        data: { layoutId: layout.id, name: 'Platea', slug: 'platea' },
      });
      const seat = await prisma.seat.create({
        data: { sectionId: section.id, label: 'A1', x: 0, y: 0 },
      });
      const ticket = await prisma.ticket.create({
        data: {
          code: `${s.event.slug}-seat`,
          eventId: s.event.id,
          offerId: s.offer.id,
          seatId: seat.id,
          status: 'HELD',
        },
      });
      await prisma.seatHold.create({
        data: {
          eventId: s.event.id,
          offerId: s.offer.id,
          seatId: seat.id,
          quantity: 1,
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      });
      return ticket;
    }

    /** El apartado real (InventoryService) contra la base; solo Redis y la ventana de venta son de mentira. */
    function realInventory() {
      const locks = new Set<string>();
      const inventory = Object.create(InventoryService.prototype) as InventoryService;
      Object.assign(inventory, {
        prisma,
        redis: {
          getJson: async () => null,
          setJson: async () => undefined,
          acquireLock: async (k: string) => (locks.has(k) ? 'TAKEN' : (locks.add(k), 'ACQUIRED')),
          releaseLock: async (k: string) => (locks.delete(k) ? 1 : 0),
          existingKeys: async (keys: string[]) => new Set(keys.filter((k) => locks.has(k))),
          incrementWithTtl: async () => 0,
          decrement: async () => 0,
          del: async () => 0,
        },
        saleWindow: {
          assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
          releasePhaseQuota: async () => undefined,
        },
        quotas: { assertAvailable: async () => undefined },
        waitlist: { notifyBatch: async () => undefined },
        readCache: {},
        holdIdempotencyInflight: new Map(),
      });
      return inventory;
    }

    /** Asientos numerados de la oferta del evento: un boleto por etiqueta, con el estado dado. */
    async function addSeated(
      s: Awaited<ReturnType<typeof seed>>,
      labels: string[],
      status: 'AVAILABLE' | 'HELD' = 'AVAILABLE'
    ) {
      const layout = await prisma.venueLayout.create({
        data: { venueId: s.event.venueId, name: `L-${s.event.slug}-${labels[0]}`, mapData: {} },
      });
      const section = await prisma.section.create({
        data: { layoutId: layout.id, name: 'Platea', slug: 'platea' },
      });
      const out: Array<{ label: string; seatId: string; ticketId: string }> = [];
      for (const [i, label] of labels.entries()) {
        const seat = await prisma.seat.create({
          data: { sectionId: section.id, label, x: i, y: 0 },
        });
        const ticket = await prisma.ticket.create({
          data: {
            code: `${s.event.slug}-${label}`,
            eventId: s.event.id,
            offerId: s.offer.id,
            seatId: seat.id,
            section: 'Platea',
            row: 'A',
            seatNumber: label,
            status,
          },
        });
        out.push({ label, seatId: seat.id, ticketId: ticket.id });
      }
      return out;
    }

    async function addSeatless(s: Awaited<ReturnType<typeof seed>>, n: number) {
      const out: string[] = [];
      for (let i = 0; i < n; i += 1) {
        const t = await prisma.ticket.create({
          data: {
            code: `${s.event.slug}-ga${i}-${out.length}`,
            eventId: s.event.id,
            offerId: s.offer.id,
            status: 'AVAILABLE',
          },
        });
        out.push(t.id);
      }
      return out;
    }

    /** Cuadrícula de asientos numerados LIBRES (filas A, B, C…; asiento 1, 2, 3…) en una sola sección de la oferta. */
    async function addSeatGrid(s: Awaited<ReturnType<typeof seed>>, rows: number, cols: number) {
      const layout = await prisma.venueLayout.create({
        data: { venueId: s.event.venueId, name: `G-${s.event.slug}`, mapData: {} },
      });
      const section = await prisma.section.create({
        data: { layoutId: layout.id, name: 'Platea', slug: 'platea' },
      });
      for (let r = 0; r < rows; r += 1) {
        const row = String.fromCharCode(65 + r);
        for (let c = 1; c <= cols; c += 1) {
          const seat = await prisma.seat.create({
            data: { sectionId: section.id, label: `${row}${c}`, x: c, y: r },
          });
          await prisma.ticket.create({
            data: {
              code: `${s.event.slug}-${row}${c}`,
              eventId: s.event.id,
              offerId: s.offer.id,
              seatId: seat.id,
              section: 'Platea',
              row,
              seatNumber: String(c),
              status: 'AVAILABLE',
            },
          });
        }
      }
    }

    it('30 compradores a la vez por CANTIDAD en la misma zona numerada: todos reciben lugar mientras haya, sin repetir asiento', async () => {
      const s = await seed(0);
      await addSeatGrid(s, 8, 10); // 80 asientos libres; 30 compradores × 2 = 60
      const inv = realInventory();

      const results = await Promise.allSettled(
        Array.from({ length: 30 }, (_, i) => quantityHold(inv, s, 2, `comprador-${i}`, 'WEB'))
      );
      const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(failed.map((f) => String(f.reason?.message ?? f.reason))).toEqual([]);

      const seatIds = results.flatMap((r) =>
        r.status === 'fulfilled' ? r.value.holds.map((h) => h.seatId) : []
      );
      expect(seatIds).toHaveLength(60);
      expect(new Set(seatIds).size).toBe(60); // ningún asiento se vendió dos veces
      expect(await prisma.ticket.count({ where: { eventId: s.event.id, status: 'HELD' } })).toBe(
        60
      );
    });

    const quantityHold = (
      inv: InventoryService,
      s: Awaited<ReturnType<typeof seed>>,
      quantity: number,
      sessionId: string,
      channel: 'TAQUILLA' | 'WEB' = 'TAQUILLA'
    ) =>
      inv.createHold({
        eventId: s.event.id,
        offerId: s.offer.id,
        quantity,
        sessionId,
        channel: channel as never,
        ...(channel === 'TAQUILLA' ? { cashierId: 'cajero' } : {}),
      });

    it('por CANTIDAD en una zona numerada se reparte en asientos LIBRES; el asiento que eligió otro comprador no se toca', async () => {
      const s = await seed(0);
      const [a1, a2, a3] = await addSeated(s, ['A1', 'A2', 'A3'], 'AVAILABLE');
      // Otro comprador ya eligió A1 (candado vigente y boleto retenido).
      await prisma.ticket.update({ where: { id: a1.ticketId }, data: { status: 'HELD' } });
      const other = await prisma.seatHold.create({
        data: {
          eventId: s.event.id,
          offerId: s.offer.id,
          seatId: a1.seatId,
          quantity: 1,
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      });

      const result = await quantityHold(realInventory(), s, 2, 'caja-1');
      expect(result.holds).toHaveLength(2);
      expect(result.holds.map((h) => h.seatId).sort()).toEqual([a2.seatId, a3.seatId].sort());
      expect(
        (
          await prisma.ticket.findMany({ where: { eventId: s.event.id }, orderBy: { code: 'asc' } })
        ).map((t) => t.status)
      ).toEqual(['HELD', 'HELD', 'HELD']);
      expect((await prisma.seatHold.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
        'ACTIVE'
      );
      // Y no queda nada para una tercera: dice cuántos hay, no se roba el asiento ajeno.
      const none = await quantityHold(realInventory(), s, 1, 'caja-2').catch((e) => e);
      expect(none).toMatchObject({ status: 409 });
      expect(String(none.message)).toMatch(/Only 0 of 1 tickets available/);
      expect((await prisma.seatHold.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
        'ACTIVE'
      );
    });

    it('admisión general (boletos sin asiento): se aparta por cantidad igual que siempre y no toca asientos', async () => {
      const s = await seed(0);
      // El asiento se crea PRIMERO: si el apartado general mirara también boletos con asiento, por orden de id lo tomaría.
      const [seat] = await addSeated(s, ['Z1'], 'AVAILABLE');
      const ga = await addSeatless(s, 3);

      const result = await quantityHold(realInventory(), s, 2, 'caja-3');
      expect(result.holds).toHaveLength(2);
      expect(result.holds.every((h) => h.seatId === null)).toBe(true);
      const seatless = await prisma.ticket.findMany({ where: { id: { in: ga } } });
      expect(seatless.filter((t) => t.status === 'HELD')).toHaveLength(2);
      // El asiento de la misma oferta queda libre: la admisión general no lo tomó.
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: seat.ticketId } })).status).toBe(
        'AVAILABLE'
      );
      // Y la tienda (web y apps mandan `quantity` con canal WEB) vende igual la que queda.
      const web = await quantityHold(realInventory(), s, 1, 'web-1', 'WEB');
      expect(web.holds.map((h) => h.seatId)).toEqual([null]);
      expect(
        (await prisma.ticket.findMany({ where: { id: { in: ga } } })).filter(
          (t) => t.status === 'HELD'
        )
      ).toHaveLength(3);
    });

    it('zona mixta: primero los boletos sin asiento; cuando se acaban, el reparto sigue en los asientos libres', async () => {
      const s = await seed(0);
      const [ga] = await addSeatless(s, 1);
      const seats = await addSeated(s, ['M1', 'M2'], 'AVAILABLE');

      const first = await quantityHold(realInventory(), s, 1, 'caja-4');
      expect(first.holds.map((h) => h.seatId)).toEqual([null]);
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ga } })).status).toBe('HELD');

      const second = await quantityHold(realInventory(), s, 2, 'caja-5');
      expect(second.holds.map((h) => h.seatId).sort()).toEqual(seats.map((x) => x.seatId).sort());
    });

    /** Zona mixta: el asiento HELD de otro comprador, MÁS ANTIGUO que el boleto sin asiento que se va a soltar. */
    async function mixedZoneWithOlderSeatedHold(s: Awaited<ReturnType<typeof seed>>) {
      const [seat] = await addSeated(s, ['W1'], 'HELD');
      await prisma.$executeRaw`UPDATE "Ticket" SET "updatedAt" = now() - interval '1 hour' WHERE id = ${seat.ticketId}`;
      return seat;
    }

    it('worker, barrido de apartados vencidos: en una zona mixta suelta el boleto sin asiento y NO el asiento de otro comprador', async () => {
      const s = await seed(1); // un boleto sin asiento HELD con su apartado ACTIVE
      const seat = await mixedZoneWithOlderSeatedHold(s);
      await prisma.seatHold.update({
        where: { id: s.holdIds[0] },
        // Un día atrás: el barrido compara con `now()` de la sesión de Postgres, y la zona de la base local no es UTC.
        data: { expiresAt: new Date(Date.now() - 24 * 3_600_000) },
      });

      expect(await sweepBatch(prisma, 1000)).toBeGreaterThan(0);

      expect(
        (await prisma.seatHold.findUniqueOrThrow({ where: { id: s.holdIds[0] } })).status
      ).toBe('EXPIRED');
      expect(
        (await prisma.ticket.findMany({ where: { eventId: s.event.id, seatId: null } })).map(
          (t) => t.status
        )
      ).toEqual(['AVAILABLE']);
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: seat.ticketId } })).status).toBe(
        'HELD'
      );
    });

    it('worker, orden PENDING abandonada: en una zona mixta suelta el boleto sin asiento y NO el asiento de otro comprador', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const order = await create(service, online(s, key('k-sweep-mixed'), {}));
      const seat = await mixedZoneWithOlderSeatedHold(s);

      const res = await prisma.$transaction((tx) =>
        cancelExpiredOrder(
          tx,
          {
            id: order.id,
            publicId: order.publicId,
            organizationId: s.org.id,
            expiresAt: new Date(Date.now() - 48 * 3_600_000),
          },
          new Date()
        )
      );

      expect(res).toMatchObject({ cancelled: true, releasedHolds: 1 });
      expect(
        (await prisma.ticket.findMany({ where: { eventId: s.event.id, seatId: null } })).map(
          (t) => t.status
        )
      ).toEqual(['AVAILABLE']);
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: seat.ticketId } })).status).toBe(
        'HELD'
      );
    });

    it('la admisión general NUNCA toma el boleto de un asiento numerado que otro comprador eligió (taquilla)', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const seated = await seatedHoldOfAnotherBuyer(s);
      // El boleto general de esta venta ya no está (otra liquidación se lo llevó): solo queda el asiento del otro comprador.
      await prisma.ticket.updateMany({
        where: { eventId: s.event.id, seatId: null },
        data: { status: 'AVAILABLE' },
      });

      const err = await create(service, counter(s, key('k-seat-theft'))).catch((e) => e);
      expect(err.getResponse()).toMatchObject({
        code: 'SETTLEMENT_REFUND_REQUIRED',
        reason: 'no_inventory',
      });
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: seated.id } })).status).toBe(
        'HELD'
      );
    });

    it('lo mismo al liquidar un cobro en línea (completeOrder): el asiento del otro comprador no se toma', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-seat-theft-web'), {}));
      const seated = await seatedHoldOfAnotherBuyer(s);
      await prisma.ticket.updateMany({
        where: { eventId: s.event.id, seatId: null },
        data: { status: 'AVAILABLE' },
      });
      const payments = makePayments(gateways, dbAudit);
      const err = await payments
        .completeOrder(order.id, 'cobro-seat', { amount: 117.4, currency: 'MXN' })
        .catch((e) => e);
      expect(err).toMatchObject({ status: 409 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'PENDING_REFUND'
      );
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: seated.id } })).status).toBe(
        'HELD'
      );
    });

    it('un SEGUNDO cobro sobre una orden ya COMPLETADA deja UN solo rastro aunque el aviso se repita', async () => {
      const s = await seed(1);
      const { service, gateways } = makeService();
      const order = await create(service, online(s, key('k-completed-2x'), {}));
      const payments = makePayments(gateways, dbAudit);
      const original = key('cobro-orig');
      const extra = key('cobro-dup');
      await payments.completeOrder(order.id, original, { amount: 117.4, currency: 'MXN' });
      const pay = (ext: string) =>
        payments.completeOrder(order.id, ext, { amount: 117.4, currency: 'MXN' }).catch((e) => e);
      await pay(original); // el aviso repetido del cobro que sí salió
      await pay(extra);
      await pay(extra); // webhook repetido / conciliación / reintento de la transacción
      expect(
        (await duplicates(order.id)).map(
          (t) => (t.metadata as { duplicateExternalId?: string }).duplicateExternalId
        )
      ).toEqual([extra]);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'COMPLETED'
      );
    });

    it('la misma llave sobre una orden FALLIDA no la «vende» en taquilla: 409 ORDER_FAILED; el comprador recibe su estado', async () => {
      const s = await seed(1);
      const { service } = makeService();
      const first = await create(service, online(s, key('k-failed-replay'), {}));
      await prisma.order.update({ where: { id: first.id }, data: { status: 'FAILED' } });
      // Taquilla / cola sin señal: el cajero no ve «vendido» una venta que no salió; se le pide empezar de nuevo.
      const internal = await create(service, counter(s, key('k-failed-replay'))).catch((e) => e);
      expect(internal).toMatchObject({ status: 409 });
      expect(internal.getResponse()).toMatchObject({
        code: 'ORDER_FAILED',
        publicId: first.publicId,
      });
      // El comprador público (web y apps, que no conocen ese código) recibe la orden con su estado FAILED y suelta la llave.
      const buyer = await create(service, online(s, key('k-failed-replay'), {}));
      expect(buyer).toMatchObject({ publicId: first.publicId, status: 'FAILED', replayed: true });
    });
  });
});
