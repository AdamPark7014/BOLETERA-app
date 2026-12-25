import { PrismaClient } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { AdminService } from '../admin/admin.service';
import { InventoryService } from '../inventory/inventory.service';
import { HoldsClaimedError, claimHolds } from '../orders/hold-claim';
import { PaymentService } from '../payment/payment.service';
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
      const pedidos = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: pedidos.map((o) => o.id) } },
      });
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

  /** Servicios reales sobre la base; Redis, la lista de espera y el banco (CentumPay) son de mentira. */
  function services() {
    // Lo que el banco contesta al preguntar por una venta: por omisión «aún no está pagada».
    const capture = jest.fn(
      async (): Promise<{ success: boolean; errorCode?: string }> => ({
        success: false,
        errorCode: 'AWAITING_CONFIRMATION',
      })
    );
    const payments = new PaymentService(
      prisma as never,
      {} as never,
      {} as never,
      new AuditService(prisma as never),
      undefined,
      {
        accountForWebhook: async () => ({ account: {}, organizationId: null }),
        provider: { capture },
      } as never
    );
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
      {} as never,
      undefined,
      payments
    );
    const layouts = new LayoutManagementService(
      prisma as never,
      {} as never,
      inventory,
      new AuditService(prisma as never)
    );
    const admin = new AdminService(
      prisma as never,
      payments,
      {} as never,
      new AuditService(prisma as never),
      inventory
    );
    return { inventory, layouts, payments, capture, admin };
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

    /** Intento de pago de la orden. Abierto = PENDING y sin vencer. */
    const intento = (orderId: string, status: 'PENDING' | 'FAILED' = 'PENDING', minutes = 10) =>
      prisma.paymentIntent.create({
        data: {
          orderId,
          provider: 'CENTUMPAY',
          amount: '100.00',
          currency: 'MXN',
          status,
          expiresAt: new Date(Date.now() + minutes * 60_000),
        },
      });

    /** Venta real en CentumPay (con su token): la que la conciliación consulta. */
    const venta = (orderId: string, holdId: string, minutes: number) =>
      prisma.paymentIntent.create({
        data: {
          orderId,
          provider: 'CENTUMPAY',
          externalId: `${slug}-venta-${holdId}`,
          amount: '100.00',
          currency: 'MXN',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + minutes * 60_000),
          metadata: { gatewayAccountId: 'acc-prueba', holdIds: [holdId] },
        },
      });

    const operator = { userId: user.id, organizationId: org.id, role: 'ADMIN' };
    return { org, layout, s1, s2, a, b, operator, reclamar, intento, venta };
  }

  const estado = async (eventId: string, seatId: string) => ({
    hold: (await prisma.seatHold.findFirstOrThrow({ where: { eventId, seatId } })).status,
    boleto: (await prisma.ticket.findFirstOrThrow({ where: { eventId, seatId } })).status,
  });
  const APARTADO = { hold: 'ACTIVE', boleto: 'HELD' };
  const LIBRE = { hold: 'RELEASED', boleto: 'AVAILABLE' };

  it('soltar en la función A no toca el apartado de la misma butaca en la función B', async () => {
    const s = await seed();
    const res = await services().layouts.releaseSeats(
      s.layout.id,
      s.a.event.id,
      [s.s1.id],
      s.operator,
      MOTIVO
    );
    expect(res).toMatchObject({ released: 1, notActive: 0, failed: [], paying: [] });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(LIBRE);
    expect(await estado(s.b.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('sin eventId responde 400 y no suelta nada en ninguna función', async () => {
    const s = await seed();
    await expect(
      services().layouts.releaseSeats(
        s.layout.id,
        undefined as never,
        [s.s1.id],
        s.operator,
        MOTIVO
      )
    ).rejects.toMatchObject({ status: 400 });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
    expect(await estado(s.b.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('las butacas repetidas cuentan una sola vez', async () => {
    const s = await seed();
    const res = await services().layouts.releaseSeats(
      s.layout.id,
      s.a.event.id,
      [s.s1.id, s.s1.id],
      s.operator,
      MOTIVO
    );
    expect(res).toMatchObject({ requested: 1, released: 1, notActive: 0 });
  });

  it('butacas que no son del plano de la ruta: 400 y nada se suelta', async () => {
    const s = await seed();
    const otro = await seed();
    await expect(
      services().layouts.releaseSeats(otro.layout.id, s.a.event.id, [s.s1.id], s.operator, MOTIVO)
    ).rejects.toMatchObject({ status: 400 });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('más de 500 butacas a la vez: 400', async () => {
    const s = await seed();
    const muchas = Array.from({ length: 501 }, (_, i) => `butaca-${i}`);
    await expect(
      services().layouts.releaseSeats(s.layout.id, s.a.event.id, muchas, s.operator, MOTIVO)
    ).rejects.toMatchObject({ status: 400, message: expect.stringContaining('500') });
  });

  it('operador de otra organización: 403 y nada se suelta', async () => {
    const s = await seed();
    const ajeno = await seed();
    await expect(
      services().layouts.releaseSeats(s.layout.id, s.a.event.id, [s.s1.id], ajeno.operator, MOTIVO)
    ).rejects.toMatchObject({ status: 403 });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('el lugar con pago en curso no se suelta: va en `paying`; los demás sí', async () => {
    const s = await seed();
    await s.reclamar(s.a.holds[s.s1.id]!, s.a.event.id, 'PENDING');
    const res = await services().layouts.releaseSeats(
      s.layout.id,
      s.a.event.id,
      [s.s1.id, s.s2.id],
      s.operator,
      MOTIVO
    );
    expect(res).toMatchObject({ released: 1, failed: [], paying: [s.s1.id] });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
    expect(await estado(s.a.event.id, s.s2.id)).toEqual(LIBRE);
  });

  it('plazo vigente: el 409 dice hasta cuándo (`venceEn`) y no se pregunta al banco', async () => {
    const s = await seed();
    const holdId = s.a.holds[s.s1.id]!;
    const order = await s.reclamar(holdId, s.a.event.id, 'PENDING');
    const intent = await s.venta(order.id, holdId, 10);
    const { layouts, capture } = services();
    await expect(
      layouts.releaseSeats(s.layout.id, s.a.event.id, [s.s1.id], s.operator, MOTIVO)
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'SEAT_PAYING', venceEn: intent.expiresAt!.toISOString() },
    });
    expect(capture).not.toHaveBeenCalled();
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('si todos están pagando responde 409 «Está pagando»', async () => {
    const s = await seed();
    await s.reclamar(s.a.holds[s.s1.id]!, s.a.event.id, 'PENDING');
    await expect(
      services().layouts.releaseSeats(s.layout.id, s.a.event.id, [s.s1.id], s.operator, MOTIVO)
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'SEAT_PAYING', message: 'Está pagando', paying: [s.s1.id] },
    });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('una orden FAILED con un intento de pago todavía abierto sigue «pagando»: no se suelta', async () => {
    const s = await seed();
    const holdId = s.a.holds[s.s1.id]!;
    const order = await s.reclamar(holdId, s.a.event.id, 'FAILED');
    // El reintento de tarjeta deja abiertas las ventas anteriores y `completeOrder` acepta órdenes FAILED.
    await s.intento(order.id);
    await expect(
      services().inventory.releaseHold(holdId, { sessionId: `${s.org.slug}-a-otro` })
    ).rejects.toMatchObject({ status: 403 });
    const pagando = { released: false, reason: 'in_order' };
    await expect(
      services().inventory.releaseHold(holdId, { staff: true, staffRole: 'SUPER_ADMIN' })
    ).resolves.toEqual(pagando);
    await expect(services().inventory.releaseHold(holdId)).resolves.toEqual(pagando);
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('si el pago falló y no queda venta abierta (rechazada, o vencida sin venta en el banco), sí lo suelta', async () => {
    const s = await seed();
    const holdId = s.a.holds[s.s1.id]!;
    const order = await s.reclamar(holdId, s.a.event.id, 'FAILED');
    await s.intento(order.id, 'FAILED');
    await s.intento(order.id, 'PENDING', -1);
    await expect(
      services().inventory.releaseHold(holdId, { staff: true, staffRole: 'SUPER_ADMIN' })
    ).resolves.toEqual({ released: true });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(LIBRE);
  });

  it('dos a la vez: un reintento de tarjeta que se está abriendo gana y soltar responde «está pagando»', async () => {
    const s = await seed();
    const holdId = s.a.holds[s.s1.id]!;
    const order = await s.reclamar(holdId, s.a.event.id, 'FAILED');

    let abrirPuerta!: () => void;
    const puerta = new Promise<void>((r) => (abrirPuerta = r));
    let yaReclamado!: () => void;
    const reclamado = new Promise<void>((r) => (yaReclamado = r));
    // Lo mismo que `retryCardPayment`: orden bajo candado, vuelve a PENDING, reclama el lugar y abre el intento.
    const reintento = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
        await tx.order.update({ where: { id: order.id }, data: { status: 'PENDING' } });
        await claimHolds(tx, { orderId: order.id, eventId: s.a.event.id, holdIds: [holdId] });
        yaReclamado();
        await puerta;
      },
      { timeout: 20_000 }
    );
    await reclamado;
    // Sin confirmar todavía: quien lea sin candado ve la orden FAILED y soltaría.
    const soltar = services().inventory.releaseHold(holdId, {
      staff: true,
      staffRole: 'SUPER_ADMIN',
    });
    await new Promise((r) => setTimeout(r, 500));
    abrirPuerta();
    await reintento;
    await expect(soltar).resolves.toEqual({ released: false, reason: 'in_order' });
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  it('cancelar la orden desde administración: 409 «Está pagando» mientras el plazo del comprador siga vigente', async () => {
    const s = await seed();
    const holdId = s.a.holds[s.s1.id]!;
    const order = await s.reclamar(holdId, s.a.event.id, 'FAILED');
    const intent = await s.venta(order.id, holdId, 10);
    const { admin, capture } = services();

    await expect(admin.cancelOrderForOrg(s.org.id, order.id, 'no quiso')).rejects.toMatchObject({
      status: 409,
      response: {
        code: 'ORDER_PAYING',
        message: 'Está pagando',
        venceEn: intent.expiresAt!.toISOString(),
      },
    });
    expect(capture).not.toHaveBeenCalled();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      'FAILED'
    );
    expect(await estado(s.a.event.id, s.s1.id)).toEqual(APARTADO);
  });

  describe('plazo del comprador vencido: se pregunta al banco antes de soltar o cancelar', () => {
    /** Una butaca en una orden cuya venta de CentumPay venció hace un minuto para el comprador. */
    async function vencida(status: 'PENDING' | 'FAILED' = 'PENDING') {
      const s = await seed();
      const holdId = s.a.holds[s.s1.id]!;
      const order = await s.reclamar(holdId, s.a.event.id, status);
      const intent = await s.venta(order.id, holdId, -1);
      const svc = services();
      return {
        ...svc,
        s,
        holdId,
        order,
        soltar: () =>
          svc.layouts.releaseSeats(s.layout.id, s.a.event.id, [s.s1.id], s.operator, MOTIVO),
        cancelar: () => svc.admin.cancelOrderForOrg(s.org.id, order.id, 'no quiso'),
        butaca: () => estado(s.a.event.id, s.s1.id),
        orden: async () =>
          (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
        intent: () => prisma.paymentIntent.findUniqueOrThrow({ where: { id: intent.id } }),
      };
    }

    it('no se cobró (sigue pendiente): se suelta; la venta queda marcada y se sigue conciliando', async () => {
      const v = await vencida();
      await expect(v.soltar()).resolves.toMatchObject({ released: 1, paying: [], unconfirmed: [] });
      expect(v.capture).toHaveBeenCalledTimes(1);
      expect(await v.butaca()).toEqual(LIBRE);
      const intent = await v.intent();
      expect(intent.status).toBe('PENDING');
      expect(intent.metadata).toMatchObject({ unpaidConfirmedAt: expect.any(String) });
    });

    it('no se cobró: cancelar desde administración cancela y suelta', async () => {
      const v = await vencida('FAILED');
      await expect(v.cancelar()).resolves.toMatchObject({ status: 'CANCELLED', holdsReleased: 1 });
      expect(v.capture).toHaveBeenCalledTimes(1);
      expect(await v.butaca()).toEqual(LIBRE);
    });

    it('rechazado: el intento y la orden quedan FAILED y se suelta', async () => {
      const v = await vencida();
      v.capture.mockResolvedValue({ success: false, errorCode: 'DECLINED' });
      await expect(v.soltar()).resolves.toMatchObject({ released: 1 });
      expect((await v.intent()).status).toBe('FAILED');
      expect(await v.orden()).toBe('FAILED');
      expect(await v.butaca()).toEqual(LIBRE);
    });

    it('se cobró: sigue el flujo del pago (boleto emitido) y no se suelta ni se cancela', async () => {
      const v = await vencida();
      v.capture.mockResolvedValue({ success: true });
      await expect(v.inventory.releaseHold(v.holdId)).resolves.toEqual({
        released: false,
        reason: 'paid',
      });
      await expect(v.cancelar()).rejects.toThrow('refund');
      expect(await v.orden()).toBe('COMPLETED');
      expect(await v.butaca()).toEqual({ hold: 'CONVERTED', boleto: 'SOLD' });
    });

    it('se cobró pero la orden no se puede completar: tampoco se suelta', async () => {
      const v = await vencida();
      v.capture.mockResolvedValue({ success: true });
      jest.spyOn(v.payments, 'completeOrder').mockRejectedValue(new Error('descuadre'));
      await expect(v.inventory.releaseHold(v.holdId)).resolves.toEqual({
        released: false,
        reason: 'paid',
      });
      expect(await v.butaca()).toEqual(APARTADO);
    });

    it('el banco no contesta: 409 «No pudimos confirmar» con reintento y nada cambia', async () => {
      const v = await vencida();
      v.capture.mockRejectedValue(new Error('tiempo agotado'));
      const sinConfirmar = {
        status: 409,
        response: {
          code: 'PAYMENT_UNCONFIRMED',
          message: 'No pudimos confirmar con el banco; vuelve a revisar en unos minutos',
          retryAfter: 180,
        },
      };
      await expect(v.soltar()).rejects.toMatchObject(sinConfirmar);
      await expect(v.cancelar()).rejects.toMatchObject(sinConfirmar);
      expect(await v.orden()).toBe('PENDING');
      expect((await v.intent()).status).toBe('PENDING');
      expect(await v.butaca()).toEqual(APARTADO);
    });

    it('reclamo de lugares: una FAILED cuya venta el banco aún puede aprobar es rival; confirmada sin cobro, no', async () => {
      const v = await vencida('FAILED');
      const otra = await v.s.reclamar(v.s.a.holds[v.s.s2.id]!, v.s.a.event.id, 'PENDING');
      const reclamo = () =>
        prisma.$transaction((tx) =>
          claimHolds(tx, { orderId: otra.id, eventId: v.s.a.event.id, holdIds: [v.holdId] })
        );
      await expect(reclamo()).rejects.toBeInstanceOf(HoldsClaimedError);
      await expect(v.payments.settleExpiredIntents(v.order.id)).resolves.toBe('clear');
      await reclamo();
      const hold = await prisma.seatHold.findUniqueOrThrow({ where: { id: v.holdId } });
      expect(hold.orderId).toBe(otra.id);
    });

    it('venta sin plazo: cuenta la ventana de la conciliación desde que se creó, no para siempre', async () => {
      const s = await seed();
      const holdId = s.a.holds[s.s1.id]!;
      const order = await s.reclamar(holdId, s.a.event.id, 'FAILED');
      const intent = await s.intento(order.id);
      const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000);
      await prisma.paymentIntent.update({
        where: { id: intent.id },
        data: { expiresAt: null, createdAt: hace(1) },
      });
      const { inventory } = services();
      await expect(inventory.releaseHold(holdId)).resolves.toEqual({
        released: false,
        reason: 'in_order',
      });
      const venceEn = new Date((await inventory.payingUntil(holdId))!).getTime();
      expect(Math.abs(venceEn - (Date.now() + 5 * 3_600_000))).toBeLessThan(60_000);
      await prisma.paymentIntent.update({ where: { id: intent.id }, data: { createdAt: hace(7) } });
      await expect(inventory.releaseHold(holdId)).resolves.toEqual({ released: true });
    });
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
