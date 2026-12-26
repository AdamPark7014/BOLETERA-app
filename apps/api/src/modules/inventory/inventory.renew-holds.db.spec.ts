import { PrismaClient, SalesChannel } from '@prisma/client';
import { InventoryService } from './inventory.service';

/**
 * Renovar el apartado sin soltarlo (25-12-2026).
 *
 * Antes, para no perder el plazo, la caja soltaba y volvía a apartar: en ese instante otro podía ganar el lugar. Ahora el
 * MISMO apartado se alarga: solo si sigue vivo, es de quien lo pide, nadie lo está pagando y no pasa de tres plazos desde
 * que se apartó por primera vez.
 *
 * Contra Postgres de verdad. Solo corre con `HOLD_CLAIM_DB_URL` apuntando a una base DESECHABLE terminada en `_test`
 * con las migraciones aplicadas; en la corrida normal se salta.
 *
 *   HOLD_CLAIM_DB_URL=postgresql://…@127.0.0.1:5432/boletera_claim_test?schema=public \
 *     node node_modules/jest/bin/jest.js inventory.renew-holds.db
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

const TAG = 'rnv';
const MIN = 60_000;
/** Plazo del evento de estas pruebas: 10 minutos; el tope son 20 desde que se apartó. */
const PLAZO = 10 * MIN;

suite('InventoryService · renovar el apartado · contra Postgres', () => {
  let prisma: PrismaClient;
  const orgs: string[] = [];
  const users: string[] = [];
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
      await prisma.posCashierSession.deleteMany({ where: { terminal: { organizationId: id } } });
      await prisma.posTerminal.deleteMany({ where: { organizationId: id } });
      const orders = await prisma.order.findMany({
        where: { eventId: { in: eventIds } },
        select: { id: true },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
      });
      await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.event.deleteMany({ where: { organizationId: id } });
      await prisma.venue.deleteMany({ where: { organizationId: id } });
      await prisma.organization.delete({ where: { id } });
    }
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  }, 120_000);

  const redis = {
    acquireLock: jest.fn().mockResolvedValue('ACQUIRED'),
    releaseLock: jest.fn().mockResolvedValue(true),
    refreshLock: jest.fn().mockResolvedValue(true),
    expire: jest.fn().mockResolvedValue(undefined),
    setJson: jest.fn().mockResolvedValue(true),
    getJson: jest.fn().mockResolvedValue(null),
  };

  function service() {
    return new InventoryService(
      prisma as never,
      redis as never,
      {} as never,
      { assertAvailable: async () => undefined } as never,
      {} as never,
      {
        assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
        releasePhaseQuota: async () => undefined,
      } as never
    );
  }

  async function seed() {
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
        totalCapacity: 10,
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
        totalCapacity: 10,
        holdExpiration: PLAZO / 1000,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 8,
        remainingQuantity: 8,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    for (let i = 0; i < 8; i++) {
      await prisma.ticket.create({
        data: { eventId: event.id, offerId: offer.id, code: `${slug}-${i}` },
      });
    }
    return { slug, org, event, offer };
  }

  type Semilla = Awaited<ReturnType<typeof seed>>;

  /** Apartado real (por el servicio), de un comprador sin cuenta por defecto. */
  async function apartar(s: Semilla, dueno: Record<string, unknown> = {}, quantity = 2) {
    const r = await service().createHold({
      eventId: s.event.id,
      offerId: s.offer.id,
      quantity,
      channel: SalesChannel.WEB,
      sessionId: `${s.slug}-comprador`,
      skipSessionLimit: true,
      ...dueno,
    });
    return r.holds.map((h) => h.id);
  }

  const filas = (ids: string[]) =>
    prisma.seatHold.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } });

  /** Reescribe el reloj del apartado: «se apartó hace `hace`» y «le quedan `queda`». */
  const reloj = (ids: string[], hace: number, queda: number) =>
    prisma.seatHold.updateMany({
      where: { id: { in: ids } },
      data: {
        createdAt: new Date(Date.now() - hace),
        expiresAt: new Date(Date.now() + queda),
      },
    });

  const rechazo = async (promesa: Promise<unknown>) => {
    const error = await promesa.then(
      () => null,
      (e: { getResponse?: () => unknown }) => e
    );
    expect(error).not.toBeNull();
    return (error!.getResponse?.() ?? {}) as { code?: string; expiresAt?: string };
  };

  const yo = (s: Semilla) => ({ comprador: { sessionId: `${s.slug}-comprador` } });

  it('dentro del tope: alarga el MISMO apartado un plazo desde ahora', async () => {
    const s = await seed();
    const ids = await apartar(s);
    const [antes] = await filas(ids);
    // `createdAt` sirve de «apartado por primera vez»: tiene que ser la hora real, no la local de la base.
    expect(Math.abs(Date.now() - antes!.createdAt.getTime())).toBeLessThan(MIN);
    await reloj(ids, 9 * MIN, MIN);

    const r = await service().renewHolds(ids, yo(s));

    expect(r.holdIds.sort()).toEqual([...ids].sort());
    expect(r.ttlSeconds).toBeGreaterThan(590);
    expect(r.ttlSeconds).toBeLessThanOrEqual(600);
    const despues = await filas(ids);
    expect(despues.map((h) => h.id).sort()).toEqual([...ids].sort());
    for (const h of despues) {
      expect(h.status).toBe('ACTIVE');
      expect(h.expiresAt.getTime()).toBe(r.expiresAt.getTime());
    }
  });

  it('cerca del tope alarga solo hasta el tope, y después ya no', async () => {
    const s = await seed();
    const ids = await apartar(s);
    await reloj(ids, 15 * MIN, MIN);

    const r = await service().renewHolds(ids, yo(s));
    expect(r.ttlSeconds).toBeGreaterThan(290);
    expect(r.ttlSeconds).toBeLessThanOrEqual(300);
    expect(r.renewableUntil.getTime()).toBe(r.expiresAt.getTime());

    const no = await rechazo(service().renewHolds(ids, yo(s)));
    expect(no.code).toBe('HOLD_RENEW_LIMIT');
    const [fila] = await filas(ids);
    expect(fila!.expiresAt.getTime()).toBe(r.expiresAt.getTime());
  });

  it('vencido no revive, aunque nadie lo haya barrido; soltado tampoco', async () => {
    const s = await seed();
    const ids = await apartar(s);
    await reloj(ids, 11 * MIN, -1000);
    expect((await rechazo(service().renewHolds(ids, yo(s)))).code).toBe('HOLD_EXPIRED');
    expect((await rechazo(service().holdStatus(ids, yo(s)))).code).toBe('HOLD_EXPIRED');
    for (const h of await filas(ids)) expect(h.expiresAt.getTime()).toBeLessThan(Date.now());

    await reloj(ids, MIN, 5 * MIN);
    await prisma.seatHold.updateMany({
      where: { id: { in: ids } },
      data: { status: 'RELEASED' },
    });
    expect((await rechazo(service().renewHolds(ids, yo(s)))).code).toBe('HOLD_EXPIRED');
    expect((await rechazo(service().renewHolds(['no-existe'], yo(s)))).code).toBe('HOLD_EXPIRED');
  });

  it('ya comprado se dice distinto que vencido: el checkout no debe pedir que se compre otra vez', async () => {
    const s = await seed();
    const ids = await apartar(s);
    await prisma.seatHold.updateMany({ where: { id: { in: ids } }, data: { status: 'CONVERTED' } });
    expect((await rechazo(service().holdStatus(ids, yo(s)))).code).toBe('HOLD_CONVERTED');
    expect((await rechazo(service().renewHolds(ids, yo(s)))).code).toBe('HOLD_CONVERTED');
  });

  it('ajeno no: ni otra sesión, ni sin identidad, ni uno de caja por la vía del comprador', async () => {
    const s = await seed();
    const ids = await apartar(s);
    const [antes] = await filas(ids);
    for (const otro of [{ comprador: { sessionId: 'otra' } }, { comprador: {} }]) {
      expect((await rechazo(service().renewHolds(ids, otro))).code).toBe('HOLD_NOT_YOURS');
      expect((await rechazo(service().holdStatus(ids, otro))).code).toBe('HOLD_NOT_YOURS');
    }
    // Uno solo ajeno en la lista basta para no tocar ninguno.
    const ajeno = await apartar(s, { sessionId: 'otra' }, 1);
    expect((await rechazo(service().renewHolds([...ids, ...ajeno], yo(s)))).code).toBe(
      'HOLD_NOT_YOURS'
    );
    const deCaja = await apartar(s, { cashierId: 'cajera', channel: SalesChannel.TAQUILLA }, 1);
    expect((await rechazo(service().renewHolds(deCaja, yo(s)))).code).toBe('HOLD_NOT_YOURS');
    expect((await filas(ids))[0]!.expiresAt).toEqual(antes!.expiresAt);
  });

  it('con cuenta basta la cuenta, aunque la sesión ya sea otra', async () => {
    const s = await seed();
    const user = await prisma.user.create({
      data: {
        email: `${s.slug}@${TAG}.test`,
        password: 'sin-acceso',
        firstName: 'P',
        lastName: 'P',
      },
    });
    users.push(user.id);
    const ids = await apartar(s, { userId: user.id });
    await reloj(ids, 9 * MIN, MIN);
    const r = await service().renewHolds(ids, { comprador: { userId: user.id } });
    expect(r.ttlSeconds).toBeGreaterThan(590);
  });

  async function caja(s: Semilla) {
    seq += 1;
    const user = await prisma.user.create({
      data: {
        email: `caja-${seq}-${s.slug}@${TAG}.test`,
        password: 'sin-acceso',
        firstName: 'C',
        lastName: 'C',
        role: 'TAQUILLA',
      },
    });
    users.push(user.id);
    const terminal = await prisma.posTerminal.create({
      data: { organizationId: s.org.id, name: `T${seq}`, locationName: s.slug },
    });
    const turno = await prisma.posCashierSession.create({
      data: { terminalId: terminal.id, cashierId: user.id },
    });
    return { cashierId: user.id, sessionId: turno.id };
  }

  it('caja: la misma cajera en su turno abierto sí; otra cajera, otro turno o turno cerrado no', async () => {
    const s = await seed();
    const a = await caja(s);
    const b = await caja(s);
    const ids = await apartar(s, { ...a, channel: SalesChannel.TAQUILLA });
    await reloj(ids, 9 * MIN, MIN);

    const r = await service().renewHolds(ids, { caja: a });
    expect(r.ttlSeconds).toBeGreaterThan(590);

    for (const otro of [b, { ...a, sessionId: b.sessionId }, { ...b, sessionId: a.sessionId }]) {
      expect((await rechazo(service().renewHolds(ids, { caja: otro }))).code).toBe(
        'HOLD_NOT_YOURS'
      );
    }
    await prisma.posCashierSession.update({
      where: { id: a.sessionId },
      data: { status: 'CLOSED' },
    });
    expect((await rechazo(service().renewHolds(ids, { caja: a }))).code).toBe('HOLD_NOT_YOURS');
  });

  it('uno que se está pagando no se alarga; con el pago rechazado en firme, sí', async () => {
    const s = await seed();
    const ids = await apartar(s);
    await reloj(ids, 9 * MIN, MIN);
    const comprador = await prisma.user.create({
      data: {
        email: `o-${s.slug}@${TAG}.test`,
        password: 'sin-acceso',
        firstName: 'O',
        lastName: 'O',
      },
    });
    users.push(comprador.id);
    const order = await prisma.order.create({
      data: {
        publicId: `${s.slug}-o`,
        organizationId: s.org.id,
        eventId: s.event.id,
        userId: comprador.id,
        buyerEmail: comprador.email,
        buyerName: 'P',
        subtotal: '200.00',
        fees: '0',
        taxAmount: '0',
        commissionAmount: '0',
        totalAmount: '200.00',
        expiresAt: new Date(Date.now() + PLAZO),
        status: 'PENDING',
      },
    });
    await prisma.seatHold.updateMany({ where: { id: { in: ids } }, data: { orderId: order.id } });

    expect((await rechazo(service().renewHolds(ids, yo(s)))).code).toBe('SEAT_PAYING');
    expect((await service().holdStatus(ids, yo(s))).paying).toBe(true);

    await prisma.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
    await prisma.paymentIntent.create({
      data: {
        orderId: order.id,
        provider: 'STRIPE',
        currency: 'MXN',
        amount: '200.00',
        status: 'FAILED',
      },
    });
    expect((await service().renewHolds(ids, yo(s))).ttlSeconds).toBeGreaterThan(590);
  });

  it('un cobro lo alargó más allá del tope de renovar: se contesta vivo, sin «ya no se puede alargar»', async () => {
    const s = await seed();
    const a = await caja(s);
    const ids = await apartar(s, { ...a, channel: SalesChannel.TAQUILLA });
    // El tope de renovar son 20 min: queda 1 y la confirmación para cobrar lo lleva a 5.
    await reloj(ids, 19 * MIN, 30_000);
    const cobrando = await service().renewHolds(ids, { caja: a }, { paraCobrar: true });
    expect(cobrando.ttlSeconds).toBeGreaterThan(290);

    const r = await service().renewHolds(ids, { caja: a });

    expect(r.expiresAt.getTime()).toBe(cobrando.expiresAt.getTime());
    expect(r.renewableUntil.getTime()).toBe(r.expiresAt.getTime());
    expect((await filas(ids))[0]!.expiresAt.getTime()).toBe(cobrando.expiresAt.getTime());
  });

  describe('volver a apartar heredando el reloj (`heredaDe`)', () => {
    /** La caja aparta, pasan `hace` ms y vuelve a apartar diciendo cuáles reemplaza. */
    async function reapartar(hace: number, quien: 'la misma' | 'otra' = 'la misma') {
      const s = await seed();
      const a = await caja(s);
      const viejos = await apartar(s, { ...a, channel: SalesChannel.TAQUILLA });
      await reloj(viejos, hace, -1000);
      const [viejo] = await filas(viejos);
      const pide = quien === 'otra' ? await caja(s) : a;
      const nuevo = () => apartar(s, { ...pide, channel: SalesChannel.TAQUILLA, heredaDe: viejos });
      return { s, viejo: viejo!, nuevo };
    }

    it('los apartados nuevos nacen con la hora del primero, y no pasan de 45 min desde ella', async () => {
      const { viejo, nuevo } = await reapartar(40 * MIN);

      const despues = await filas(await nuevo());

      for (const h of despues) {
        expect(h.createdAt.getTime()).toBe(viejo.createdAt.getTime());
        expect(h.expiresAt.getTime()).toBeLessThanOrEqual(viejo.createdAt.getTime() + 45 * MIN);
      }
    });

    it('sin tiempo para la terminal no se aparta: 409 HOLD_RENEW_LIMIT y no queda nada apartado', async () => {
      const { s, nuevo } = await reapartar(44 * MIN);
      const antes = await prisma.seatHold.count({ where: { eventId: s.event.id } });

      expect((await rechazo(nuevo())).code).toBe('HOLD_RENEW_LIMIT');

      expect(await prisma.seatHold.count({ where: { eventId: s.event.id } })).toBe(antes);
    });

    it('los de otra cajera no heredan nada: reloj nuevo', async () => {
      const { nuevo } = await reapartar(44 * MIN, 'otra');

      const [h] = await filas(await nuevo());

      expect(Math.abs(Date.now() - h!.createdAt.getTime())).toBeLessThan(MIN);
    });
  });

  it('consultar no alarga nada', async () => {
    const s = await seed();
    const ids = await apartar(s);
    await reloj(ids, 9 * MIN, MIN);
    const [antes] = await filas(ids);

    const r = await service().holdStatus(ids, yo(s));

    expect(r.expiresAt).toEqual(antes!.expiresAt);
    expect(r.ttlSeconds).toBeGreaterThan(55);
    expect(r.ttlSeconds).toBeLessThanOrEqual(60);
    expect(r.paying).toBe(false);
    expect((await filas(ids))[0]!.expiresAt).toEqual(antes!.expiresAt);
  });
});
