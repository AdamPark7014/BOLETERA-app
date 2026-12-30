import { PrismaClient, SalesChannel, TicketStatus } from '@prisma/client';
import type { SeatMapData } from '@boletera/shared';
import { InventoryService } from '../inventory/inventory.service';
import { LayoutManagementService } from '../layout-management/layout-management.service';
import { lugaresEnUso, quitarButacas } from './lugares-en-uso';
import { VenueLayoutService } from './venue-layout.service';

/**
 * Republicar un plano contra Postgres de verdad (25-12-2026): los lugares vendidos, apartados, bloqueados o que se están
 * pagando se conservan; un plano que los quita se rechaza con 409 y dice cuáles.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones
 * aplicadas, igual que `orders.hold-claim.db.spec.ts`.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;

jest.setTimeout(60_000);

const TAG = 'rpb';
const RUN = Date.now().toString(36);
const EN_USO = 'SEATS_IN_USE';

suite('Republicar un plano · contra Postgres', () => {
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
      const orders = await prisma.order.findMany({
        where: { organizationId: id },
        select: { id: true },
      });
      await prisma.paymentIntent.deleteMany({
        where: { orderId: { in: orders.map((o) => o.id) } },
      });
      await prisma.order.deleteMany({ where: { organizationId: id } });
      await prisma.inventoryBlock.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.ticket.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.seatHold.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.offer.deleteMany({ where: { eventId: { in: eventIds } } });
      await prisma.eventSeatMap.deleteMany({ where: { eventId: { in: eventIds } } });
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

  const layouts = () =>
    new VenueLayoutService(
      prisma as never,
      { allocateInventoryToChannels: jest.fn() } as never,
      { log: jest.fn() } as never,
      {} as never
    );

  /**
   * Recinto con plano VIP de 6 butacas y pista de pie, y un evento ya publicado con:
   * A-1 vendido, A-2 apartado, A-3 bloqueado, A-4 pagándose (apartado vencido, orden en curso), A-5 y A-6 libres,
   * y dos boletos generales (uno libre y uno apartado).
   */
  async function seed() {
    seq += 1;
    const slug = `${TAG}-${RUN}-${seq}`;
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
    const layout = await prisma.venueLayout.create({
      data: { venueId: venue.id, name: slug, mapData: {} },
    });
    const vip = await prisma.section.create({
      data: { layoutId: layout.id, name: 'VIP', slug: 'vip', sortOrder: 0 },
    });
    const pista = await prisma.section.create({
      data: {
        layoutId: layout.id,
        name: 'Pista',
        slug: 'pista',
        sortOrder: 1,
        // Zona de pie con su contorno: sin él, publicar la rechaza por «zona sin butacas».
        metadata: {
          capacity: 50,
          shape: {
            points: [
              [100, 320],
              [500, 320],
              [500, 460],
              [100, 460],
            ],
          },
        },
      },
    });
    const fila = await prisma.seatRow.create({ data: { sectionId: vip.id, label: 'A' } });
    const seats = [];
    for (let n = 1; n <= 6; n += 1) {
      seats.push(
        await prisma.seat.create({
          data: {
            sectionId: vip.id,
            rowId: fila.id,
            label: `A-${n}`,
            x: 100 + n * 60,
            y: 200,
            tier: 'standard',
          },
        })
      );
    }
    const [vendido, apartado, bloqueado, pagando, libre, libre2] = seats as [
      (typeof seats)[number],
      (typeof seats)[number],
      (typeof seats)[number],
      (typeof seats)[number],
      (typeof seats)[number],
      (typeof seats)[number],
    ];

    const user = await prisma.user.create({
      data: {
        organizationId: org.id,
        email: `u-${slug}@${TAG}.test`,
        firstName: 'Ana',
        lastName: 'Prueba',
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
        totalCapacity: 56,
        minPrice: '100.00',
        maxPrice: '100.00',
      },
    });
    const base = {
      eventId: event.id,
      basePrice: '100.00',
      startDate: new Date(Date.now() - 86_400_000),
      endDate: new Date(Date.now() + 30 * 86_400_000),
    };
    const ofertaVip = await prisma.offer.create({
      data: { ...base, name: 'VIP', zone: 'vip', totalQuantity: 6, remainingQuantity: 2 },
    });
    const ofertaPista = await prisma.offer.create({
      data: { ...base, name: 'Pista', zone: 'pista', totalQuantity: 2, remainingQuantity: 1 },
    });
    const boleto = (code: string, seatId: string | null, status: TicketStatus, offerId: string) =>
      prisma.ticket.create({
        data: {
          eventId: event.id,
          offerId,
          seatId,
          status,
          code: `${slug}-${code}`,
          ...(seatId ? { section: 'VIP', row: 'A', seatNumber: code } : {}),
        },
      });
    const tVendido = await boleto('1', vendido.id, 'SOLD', ofertaVip.id);
    const tApartado = await boleto('2', apartado.id, 'HELD', ofertaVip.id);
    const tBloqueado = await boleto('3', bloqueado.id, 'BLOCKED', ofertaVip.id);
    const tPagando = await boleto('4', pagando.id, 'HELD', ofertaVip.id);
    const tLibre = await boleto('5', libre.id, 'AVAILABLE', ofertaVip.id);
    await boleto('6', libre2.id, 'AVAILABLE', ofertaVip.id);
    const gaLibre = await boleto('g1', null, 'AVAILABLE', ofertaPista.id);
    const gaApartado = await boleto('g2', null, 'HELD', ofertaPista.id);

    await prisma.inventoryBlock.create({
      data: {
        eventId: event.id,
        ticketId: tBloqueado.id,
        seatId: bloqueado.id,
        reason: 'Producción de la gira',
        blockedBy: user.id,
      },
    });
    const apartar = (seatId: string | null, offerId: string, expiresIn: number) =>
      prisma.seatHold.create({
        data: {
          eventId: event.id,
          offerId,
          seatId,
          channel: SalesChannel.WEB,
          sessionId: `s-${slug}`,
          expiresAt: new Date(Date.now() + expiresIn),
        },
      });
    const hApartado = await apartar(apartado.id, ofertaVip.id, 10 * 60_000);
    // Vencido pero con la venta abierta en la pasarela: sigue siendo de quien está pagando.
    const hPagando = await apartar(pagando.id, ofertaVip.id, -60_000);
    const orden = await prisma.order.create({
      data: {
        publicId: `${slug}-o`,
        organizationId: org.id,
        eventId: event.id,
        userId: user.id,
        buyerEmail: user.email!,
        buyerName: 'Ana',
        subtotal: '100.00',
        fees: '0.00',
        taxAmount: '0.00',
        totalAmount: '100.00',
        commissionAmount: '0.00',
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    await prisma.seatHold.update({ where: { id: hPagando.id }, data: { orderId: orden.id } });
    await prisma.paymentIntent.create({
      data: {
        orderId: orden.id,
        provider: 'CENTUMPAY',
        amount: '100.00',
        currency: 'MXN',
        metadata: { holdIds: [hPagando.id] },
      },
    });
    await prisma.eventSeatMap.create({
      data: { eventId: event.id, layoutId: layout.id, snapshotData: { antes: true } },
    });

    return {
      org,
      venue,
      layout,
      vip,
      pista,
      event,
      seats: { vendido, apartado, bloqueado, pagando, libre, libre2 },
      tickets: { tVendido, tApartado, tBloqueado, tPagando, tLibre, gaLibre, gaApartado },
      holds: { hApartado, hPagando },
    };
  }
  type Seed = Awaited<ReturnType<typeof seed>>;

  /** El plano tal cual lo lee el editor. */
  async function mapa(s: Seed): Promise<SeatMapData> {
    const leido = await layouts().getActiveLayout(s.venue.id, s.org.id);
    return leido.layout.mapData as SeatMapData;
  }

  const sin = (map: SeatMapData, ids: string[]): SeatMapData => ({
    ...map,
    sections: map.sections.map((sec) => ({
      ...sec,
      seats: sec.seats.filter((seat) => !ids.includes(seat.id)),
    })),
  });

  /** Todo lo que no debe moverse: boletos en uso con su butaca, apartados activos y el bloqueo. */
  async function foto(s: Seed) {
    const ids = Object.values(s.tickets).map((t) => t.id);
    const tickets = await prisma.ticket.findMany({
      where: { id: { in: ids }, status: { not: 'AVAILABLE' } },
      orderBy: { code: 'asc' },
      select: { code: true, status: true, seatId: true },
    });
    const holds = await prisma.seatHold.findMany({
      where: { eventId: s.event.id },
      // Por id y no por `createdAt`: dos apartados del mismo milisegundo empatan y Postgres los da en cualquier orden.
      orderBy: { id: 'asc' },
      select: { seatId: true, status: true },
    });
    const butacas = await prisma.seat.count({
      where: { id: { in: Object.values(s.seats).map((x) => x.id) } },
    });
    return { tickets, holds, butacas };
  }

  const rechazo = async (p: Promise<unknown>, codigo: string = EN_USO) => {
    const error = await p.then(
      () => null,
      (e: { getStatus?: () => number; getResponse?: () => unknown }) => e
    );
    expect(error).not.toBeNull();
    expect(error!.getStatus?.()).toBe(409);
    const body = error!.getResponse?.() as {
      code: string;
      message: string;
      asientos: Array<{ label: string; estado: string }>;
    };
    expect(body.code).toBe(codigo);
    return body;
  };

  const resumen = (asientos: Array<{ label: string; estado: string }>) =>
    asientos.map((a) => `${a.label}:${a.estado}`).sort();

  it('republicar el mismo plano conserva vendidos, apartados, bloqueados y lo que se está pagando', async () => {
    const s = await seed();
    const antes = await foto(s);

    await layouts().publishToEvent(s.event.id, s.org.id);

    expect(await foto(s)).toEqual(antes);
    const vivos = await prisma.ticket.findMany({
      where: { eventId: s.event.id, seatId: { not: null } },
    });
    expect(vivos).toHaveLength(6);
  });

  it('republicar no borra los boletos generales de la zona de pie', async () => {
    const s = await seed();

    await layouts().publishToEvent(s.event.id, s.org.id);

    const ga = await prisma.ticket.findMany({
      where: { id: { in: [s.tickets.gaLibre.id, s.tickets.gaApartado.id] } },
      orderBy: { code: 'asc' },
      select: { id: true, status: true },
    });
    expect(ga).toEqual([
      { id: s.tickets.gaLibre.id, status: 'AVAILABLE' },
      { id: s.tickets.gaApartado.id, status: 'HELD' },
    ]);
    const pista = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'pista' },
    });
    // Como en el resto del sistema: apartar y bloquear no descuentan; cobrar sí.
    expect(pista).toMatchObject({ remainingQuantity: 50, totalQuantity: 50 });
    const vip = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'vip' },
    });
    expect(vip).toMatchObject({ remainingQuantity: 5, totalQuantity: 6 });
  });

  /** La caja, la web y las apps apartan por aquí; solo cambia el canal. */
  function inventario() {
    const redis = {
      getJson: async () => null,
      setJson: async () => undefined,
      acquireLock: async () => 'ACQUIRED',
      releaseLock: async () => true,
      existingKeys: async () => new Set<string>(),
      incrementWithTtl: async () => 0,
      decrement: async () => 0,
      del: async () => 0,
    };
    return new InventoryService(
      prisma as never,
      redis as never,
      {
        getOrSet: async (_k: string, _t: number, load: () => unknown) => load(),
        invalidate: async () => undefined,
        availabilityKey: (id: string) => id,
      } as never,
      { assertAvailable: async () => undefined } as never,
      { notifyBatch: async () => undefined } as never,
      {
        assertSaleWindowOpenAndReserve: async () => ({ quota: null }),
        releasePhaseQuota: async () => undefined,
      } as never
    );
  }

  const auditoria = { log: jest.fn() };
  const conBitacora = () =>
    new VenueLayoutService(
      prisma as never,
      { allocateInventoryToChannels: jest.fn() } as never,
      auditoria as never,
      {} as never
    );

  /**
   * La pista publicada con cupo 100 y sus 100 generales: 79 en uso (78 vendidos y el apartado de la semilla) y 21
   * libres.
   */
  async function pistaDe100() {
    const s = await seed();
    const offerId = s.tickets.gaLibre.offerId;
    await prisma.ticket.createMany({
      data: Array.from({ length: 98 }, (_, i) => ({
        eventId: s.event.id,
        offerId,
        code: `${s.event.slug}-c${i}`,
        status: i < 78 ? TicketStatus.SOLD : TicketStatus.AVAILABLE,
      })),
    });
    const zona = await prisma.section.findUniqueOrThrow({ where: { id: s.pista.id } });
    await prisma.section.update({
      where: { id: s.pista.id },
      data: {
        metadata: { ...(zona.metadata as Record<string, unknown>), capacity: 100 } as object,
      },
    });
    await layouts().publishToEvent(s.event.id, s.org.id);
    return { ...s, offerId };
  }
  type Pista = Awaited<ReturnType<typeof pistaDe100>>;

  /** Guarda el plano con ese cupo en la pista, como el editor. */
  async function guardaCupo(s: Pista, capacity: number, confirmaRetiro = true) {
    const map = await mapa(s);
    return conBitacora().saveMap(
      s.venue.id,
      s.org.id,
      {
        ...map,
        sections: map.sections.map((sec) => (sec.slug === 'pista' ? { ...sec, capacity } : sec)),
      },
      { confirmaRetiro, userId: 'quien-guarda' }
    );
  }

  async function pista(s: Pista) {
    const porEstado = await prisma.ticket.groupBy({
      by: ['status'],
      where: { offerId: s.offerId },
      _count: { _all: true },
    });
    const oferta = await prisma.offer.findUniqueOrThrow({
      where: { id: s.offerId },
      select: { totalQuantity: true, remainingQuantity: true },
    });
    return {
      ...Object.fromEntries(porEstado.map((g) => [g.status, g._count._all])),
      ...oferta,
    } as Record<string, number>;
  }

  const vende = (s: Pista, channel: SalesChannel, quien: string) =>
    inventario().createHold({
      eventId: s.event.id,
      offerId: s.offerId,
      quantity: 1,
      channel,
      ...(channel === SalesChannel.TAQUILLA
        ? { cashierId: quien, skipSessionLimit: true }
        : { sessionId: quien }),
    });

  it('cupo de 100 a 80: los 20 que sobran salen de la venta y el lugar 81 no se vende por web, caja ni app', async () => {
    const s = await pistaDe100();
    expect(await pista(s)).toMatchObject({ AVAILABLE: 21, totalQuantity: 100 });
    auditoria.log.mockClear();

    await guardaCupo(s, 80);

    expect(await pista(s)).toEqual({
      AVAILABLE: 1,
      BLOCKED: 20,
      HELD: 1,
      SOLD: 78,
      totalQuantity: 80,
      remainingQuantity: 2,
    });
    // El 80 sí se vende; el 81 no, se pida por donde se pida.
    await vende(s, SalesChannel.WEB, 'web-80');
    for (const canal of [SalesChannel.WEB, SalesChannel.TAQUILLA, SalesChannel.MOBILE]) {
      await expect(vende(s, canal, `${canal}-81`)).rejects.toMatchObject({ status: 409 });
    }
    // Lo que la caja guarda para vender sin red: cero libres en la pista.
    const disponible = await inventario().getAvailability(s.event.id);
    expect(disponible.byOffer.find((o) => o.offerId === s.offerId)?.counts.AVAILABLE ?? 0).toBe(0);
    expect(auditoria.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EVENT_STANDING_STOCK_BLOCKED',
        userId: 'quien-guarda',
        entityId: s.event.id,
        metadata: { zona: 'pista', cupo: 80, lugares: 20 },
      })
    );
  });

  it('sin confirmación no sale nada de la venta: responde 409 con cuántos sobran', async () => {
    const s = await pistaDe100();

    const body = await rechazo(guardaCupo(s, 80, false), 'CUPO_SACA_DE_LA_VENTA');

    expect(body).toMatchObject({
      code: 'CUPO_SACA_DE_LA_VENTA',
      zonas: [{ eventId: s.event.id, zona: 'Pista', cupo: 80, sobran: 20 }],
    });
    expect(await pista(s)).toMatchObject({ AVAILABLE: 21, totalQuantity: 100 });
    const zona = await prisma.section.findUniqueOrThrow({ where: { id: s.pista.id } });
    expect(zona.metadata).toMatchObject({ capacity: 100 });
  });

  it('el cupo no puede quedar por debajo de lo vendido, apartado y bloqueado', async () => {
    const s = await pistaDe100();

    const body = await rechazo(guardaCupo(s, 78), 'CUPO_BAJO_LO_EN_USO');

    expect(body.message).toContain('79');
    expect(await pista(s)).toMatchObject({ AVAILABLE: 21, totalQuantity: 100 });
    // Justo lo que está en uso sí: se cierran los libres.
    await guardaCupo(s, 79);
    expect(await pista(s)).toMatchObject({ BLOCKED: 21, totalQuantity: 79 });
  });

  it('subir el cupo devuelve a la venta los que sobraban', async () => {
    const s = await pistaDe100();
    await guardaCupo(s, 80);

    await guardaCupo(s, 90, false);
    expect(await pista(s)).toMatchObject({ AVAILABLE: 11, BLOCKED: 10, totalQuantity: 90 });

    await guardaCupo(s, 100, false);
    expect(await pista(s)).toMatchObject({
      AVAILABLE: 21,
      totalQuantity: 100,
      remainingQuantity: 22,
    });
    expect(
      await prisma.inventoryBlock.count({
        where: { eventId: s.event.id, category: 'SOBRA_CUPO', releasedAt: null },
      })
    ).toBe(0);
  });

  it('publicar un plano con menos cupo también pide confirmación', async () => {
    const s = await pistaDe100();
    const zona = await prisma.section.findUniqueOrThrow({ where: { id: s.pista.id } });
    await prisma.section.update({
      where: { id: s.pista.id },
      data: { metadata: { ...(zona.metadata as Record<string, unknown>), capacity: 80 } as object },
    });

    await rechazo(layouts().publishToEvent(s.event.id, s.org.id), 'CUPO_SACA_DE_LA_VENTA');

    await layouts().publishToEvent(s.event.id, s.org.id, { confirmaRetiro: true });
    expect(await pista(s)).toMatchObject({ AVAILABLE: 1, BLOCKED: 20, totalQuantity: 80 });
    // Volver a publicar lo mismo ya no pregunta ni cambia nada.
    await layouts().publishToEvent(s.event.id, s.org.id);
    expect(await pista(s)).toMatchObject({ AVAILABLE: 1, BLOCKED: 20, totalQuantity: 80 });
  });

  it('lo que sobra por cupo no se libera a mano desde Inventario', async () => {
    const s = await pistaDe100();
    await guardaCupo(s, 80);
    const bloqueo = await prisma.inventoryBlock.findFirstOrThrow({
      where: { eventId: s.event.id, category: 'SOBRA_CUPO' },
    });
    const usuario = await prisma.user.findFirstOrThrow({ where: { organizationId: s.org.id } });

    await expect(
      new LayoutManagementService(
        prisma as never,
        {} as never,
        {} as never,
        { log: jest.fn() } as never
      ).unblockSeats(
        s.event.id,
        { blockIds: [bloqueo.id] },
        { userId: usuario.id, role: 'ADMIN', organizationId: s.org.id },
        { reason: 'Quiero venderlos de todos modos', category: 'OTRO' }
      )
    ).rejects.toMatchObject({ status: 409 });
    expect(await pista(s)).toMatchObject({ BLOCKED: 20 });
  });

  it('publicar a la vez que alguien baja el cupo no devuelve a la venta lo que salió', async () => {
    const s = await pistaDe100();
    // La publicación ya leyó el plano con cupo 100; el guardado con 80 entra antes de que escriba.
    let entro = false;
    const conGuardadoEnMedio = new Proxy(prisma, {
      get(target, key) {
        if (key !== '$transaction') return Reflect.get(target, key) as unknown;
        return async (fn: never, opciones: never) => {
          if (!entro) {
            entro = true;
            await guardaCupo(s, 80);
          }
          return target.$transaction(fn, opciones);
        };
      },
    });

    await new VenueLayoutService(
      conGuardadoEnMedio as never,
      { allocateInventoryToChannels: jest.fn() } as never,
      { log: jest.fn() } as never,
      {} as never
    ).publishToEvent(s.event.id, s.org.id);

    expect(await pista(s)).toMatchObject({ BLOCKED: 20, AVAILABLE: 1, totalQuantity: 80 });
  });

  it('un plano viejo con el cupo solo en el mapa no pide confirmación si el cupo no cambia', async () => {
    const s = await pistaDe100();
    const map = await mapa(s);
    const zona = await prisma.section.findUniqueOrThrow({ where: { id: s.pista.id } });
    const { capacity: _, ...sinCupo } = zona.metadata as Record<string, unknown>;
    await prisma.section.update({
      where: { id: s.pista.id },
      data: { metadata: sinCupo as object },
    });
    const conCupo80 = {
      ...map,
      sections: map.sections.map((sec) => (sec.slug === 'pista' ? { ...sec, capacity: 80 } : sec)),
    };
    await prisma.venueLayout.update({
      where: { id: s.layout.id },
      data: { mapData: conCupo80 as object },
    });

    await layouts().saveMap(s.venue.id, s.org.id, conCupo80);

    expect(await pista(s)).toMatchObject({ AVAILABLE: 21, totalQuantity: 100 });
  });

  it('restaurar una versión con menos cupo pide confirmación y con ella se restaura', async () => {
    const s = await pistaDe100();
    // Con ventas pagadas no se restaura ninguna versión: aquí solo hay apartados.
    await prisma.ticket.updateMany({
      where: { eventId: s.event.id, status: TicketStatus.SOLD },
      data: { status: TicketStatus.HELD },
    });
    const map = await mapa(s);
    const version = await prisma.venueLayoutSnapshot.create({
      data: {
        layoutId: s.layout.id,
        version: 1,
        publishStatus: 'DRAFT',
        mapData: {
          ...map,
          sections: map.sections.map((sec) =>
            sec.slug === 'pista' ? { ...sec, capacity: 80 } : sec
          ),
        } as object,
      },
    });
    const restaura = (confirmaRetiro?: boolean) =>
      conBitacora().rollbackToSnapshot(
        s.venue.id,
        s.org.id,
        version.id,
        'quien-restaura',
        confirmaRetiro
      );

    await rechazo(restaura(), 'CUPO_SACA_DE_LA_VENTA');
    await restaura(true);

    expect(await pista(s)).toMatchObject({ BLOCKED: 20, totalQuantity: 80 });
  });

  it('Inventario no lista lo que sobra por cupo: liberar «todos» sigue liberando los bloqueos de la gente', async () => {
    const s = await pistaDe100();
    await guardaCupo(s, 80);
    const usuario = await prisma.user.findFirstOrThrow({ where: { organizationId: s.org.id } });

    const lista = await new LayoutManagementService(
      prisma as never,
      {} as never,
      {} as never,
      { log: jest.fn() } as never
    ).listBlocks(s.event.id, { userId: usuario.id, role: 'ADMIN', organizationId: s.org.id });

    expect(lista.blocks.map((b) => b.ticketId)).toEqual([s.tickets.tBloqueado.id]);
    expect(lista.active).toBe(1);
  });

  it('«Quitar» borra solo lo que sobra por cupo: nunca vendidos, apartados ni libres con historia', async () => {
    const s = await pistaDe100();
    await guardaCupo(s, 80);
    const sobrante = await prisma.ticket.findFirstOrThrow({
      where: { offerId: s.offerId, status: TicketStatus.BLOCKED },
    });
    await prisma.ticketScan.create({
      data: {
        ticketId: sobrante.id,
        scannedBy: 'puerta',
        channel: SalesChannel.WEB,
        success: true,
      },
    });
    expect(await conBitacora().sobrantesDeCupo(s.event.id, s.org.id)).toEqual([
      { offerId: s.offerId, zona: 'Pista', cupo: 80, sobran: 20 },
    ]);
    auditoria.log.mockClear();

    // Quien vio menos de los que hoy sobran no los borra: se le enseña la cifra nueva.
    const cambio = await rechazo(
      conBitacora().quitarSobrantes(s.event.id, s.org.id, 5, 'quien-quita'),
      'SOBRANTES_CAMBIARON'
    );
    expect(cambio.message).toContain('20');
    expect(await pista(s)).toMatchObject({ BLOCKED: 20 });

    expect(await conBitacora().quitarSobrantes(s.event.id, s.org.id, 20, 'quien-quita')).toEqual({
      quitados: 19,
    });

    // El escaneado se queda bloqueado: borrarlo se llevaría sus lecturas.
    expect(await pista(s)).toEqual({
      AVAILABLE: 1,
      BLOCKED: 1,
      HELD: 1,
      SOLD: 78,
      totalQuantity: 80,
      remainingQuantity: 2,
    });
    expect(auditoria.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EVENT_STANDING_STOCK_REMOVED',
        userId: 'quien-quita',
        metadata: { lugares: 19 },
      })
    );
    expect(await conBitacora().quitarSobrantes(s.event.id, s.org.id, 1, 'quien-quita')).toEqual({
      quitados: 0,
    });
    await expect(
      conBitacora().quitarSobrantes(s.event.id, 'otra-organizacion', 1, 'ajeno')
    ).rejects.toMatchObject({ status: 404 });
  });

  it('una zona de pie con sobrantes se puede quitar del plano: no cuentan como lugares de alguien', async () => {
    const s = await seed();
    await layouts().publishToEvent(s.event.id, s.org.id);
    // Sin nadie en la pista: el apartado general de la semilla queda libre.
    await prisma.ticket.update({
      where: { id: s.tickets.gaApartado.id },
      data: { status: 'AVAILABLE' },
    });
    const zona = await prisma.section.findUniqueOrThrow({ where: { id: s.pista.id } });
    await prisma.section.update({
      where: { id: s.pista.id },
      data: { metadata: { ...(zona.metadata as Record<string, unknown>), capacity: 1 } as object },
    });
    await layouts().publishToEvent(s.event.id, s.org.id, { confirmaRetiro: true });
    const map = await mapa(s);

    await layouts().saveMap(s.venue.id, s.org.id, {
      ...map,
      sections: map.sections.filter((sec) => sec.slug !== 'pista'),
    });
    await layouts().publishToEvent(s.event.id, s.org.id);

    expect(await prisma.ticket.count({ where: { eventId: s.event.id, seatId: null } })).toBe(0);
  });

  /** Un evento recién creado, sin boletos todavía, con un precio por zona. */
  async function eventoNuevo(s: Seed) {
    const zona = { startDate: new Date(), endDate: new Date(Date.now() + 40 * 86_400_000) };
    return prisma.event.create({
      data: {
        slug: `${s.org.slug}-nuevo-pie`,
        organizationId: s.org.id,
        venueId: s.venue.id,
        title: 'Nuevo de pie',
        startsAt: zona.endDate,
        timezone: 'America/Mexico_City',
        totalCapacity: 56,
        minPrice: 300,
        maxPrice: 500,
        offers: {
          create: [
            {
              ...zona,
              name: 'VIP',
              zone: 'vip',
              basePrice: 500,
              totalQuantity: 6,
              remainingQuantity: 6,
            },
            // Como nacía antes del arreglo: la pista en 0.
            {
              ...zona,
              name: 'Pista',
              zone: 'pista',
              basePrice: 300,
              totalQuantity: 0,
              remainingQuantity: 0,
            },
          ],
        },
      },
    });
  }

  it('publicar un evento nuevo pone a la venta el cupo entero de la zona de pie, y se vende', async () => {
    const s = await seed();
    const evento = await eventoNuevo(s);

    const r = await layouts().publishToEvent(evento.id, s.org.id);

    expect(r.totalSeats).toBe(56);
    const pistaNueva = await prisma.offer.findFirstOrThrow({
      where: { eventId: evento.id, zone: 'pista' },
    });
    expect(pistaNueva).toMatchObject({ totalQuantity: 50, remainingQuantity: 50 });
    const generales = await prisma.ticket.findMany({
      where: { offerId: pistaNueva.id },
      select: { seatId: true, status: true, section: true, code: true },
    });
    expect(generales).toHaveLength(50);
    expect(new Set(generales.map((t) => t.code)).size).toBe(50);
    expect(
      generales.every((t) => !t.seatId && t.status === 'AVAILABLE' && t.section === 'Pista')
    ).toBe(true);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: evento.id } })).totalCapacity).toBe(
      56
    );
    await inventario().createHold({
      eventId: evento.id,
      offerId: pistaNueva.id,
      quantity: 2,
      channel: SalesChannel.WEB,
      sessionId: 'compra-de-pie',
    });

    // Volver a publicar no duplica nada.
    await layouts().publishToEvent(evento.id, s.org.id);
    expect(await prisma.ticket.count({ where: { offerId: pistaNueva.id } })).toBe(50);
  });

  it('dos publicaciones a la vez no generan más generales que el cupo', async () => {
    const s = await seed();
    const evento = await eventoNuevo(s);

    await Promise.allSettled([
      layouts().publishToEvent(evento.id, s.org.id),
      layouts().publishToEvent(evento.id, s.org.id),
    ]);

    expect(await prisma.ticket.count({ where: { eventId: evento.id, seatId: null } })).toBe(50);
  });

  it('un recinto solo de pie también se publica', async () => {
    const s = await seed();
    const evento = await eventoNuevo(s);
    const otra = await prisma.venue.create({
      data: {
        organizationId: s.org.id,
        name: 'Explanada',
        slug: `${s.org.slug}-explanada`,
        address: 'Calle 2',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 2500,
      },
    });
    const pistaDelPlano = await prisma.section.findUniqueOrThrow({ where: { id: s.pista.id } });
    await prisma.venueLayout.create({
      data: {
        venueId: otra.id,
        name: 'Explanada',
        mapData: {},
        sections: {
          create: {
            name: 'Pista',
            slug: 'pista',
            sortOrder: 0,
            metadata: { ...(pistaDelPlano.metadata as object), capacity: 2500 },
          },
        },
      },
    });
    await prisma.event.update({ where: { id: evento.id }, data: { venueId: otra.id } });

    const r = await layouts().publishToEvent(evento.id, s.org.id);

    expect(r.totalSeats).toBe(2500);
    expect(await prisma.ticket.count({ where: { eventId: evento.id, status: 'AVAILABLE' } })).toBe(
      2500
    );
  });

  it('republicar un plano que ya no trae lugares en uso responde 409, dice cuáles y no cambia nada', async () => {
    const s = await seed();
    const antes = await foto(s);
    // Otro plano activo del recinto que solo conserva A-5: los demás desaparecen de la publicación.
    await prisma.venueLayout.update({ where: { id: s.layout.id }, data: { isActive: false } });
    const nuevo = await prisma.venueLayout.create({
      data: { venueId: s.venue.id, name: 'nuevo', mapData: {} },
    });
    const vip = await prisma.section.create({
      data: { layoutId: nuevo.id, name: 'VIP', slug: 'vip' },
    });
    await prisma.seat.create({ data: { sectionId: vip.id, label: 'A-5', x: 100, y: 200 } });

    const body = await rechazo(layouts().publishToEvent(s.event.id, s.org.id));

    expect(resumen(body.asientos)).toEqual(
      [
        'VIP A-1:vendido',
        'VIP A-2:apartado',
        'VIP A-3:bloqueado',
        'VIP A-4:pagando',
        'Pista (boletos generales: 1):apartado',
      ].sort()
    );
    expect(body.message).toContain('VIP A-1');
    expect(await foto(s)).toEqual(antes);
    expect(await prisma.ticket.count({ where: { eventId: s.event.id } })).toBe(8);
    const snapshot = await prisma.eventSeatMap.findUniqueOrThrow({
      where: { eventId: s.event.id },
    });
    expect(snapshot.snapshotData).toEqual({ antes: true });
  });

  it('guardar un plano que quita lugares en uso responde 409 y dice cuáles, aunque el plano esté en borrador', async () => {
    const s = await seed();
    const antes = await foto(s);
    const map = await mapa(s);
    const { vendido, apartado, bloqueado, pagando } = s.seats;

    const body = await rechazo(
      layouts().saveMap(
        s.venue.id,
        s.org.id,
        sin(map, [vendido.id, apartado.id, bloqueado.id, pagando.id])
      )
    );

    expect(resumen(body.asientos)).toEqual([
      'VIP A-1:vendido',
      'VIP A-2:apartado',
      'VIP A-3:bloqueado',
      'VIP A-4:pagando',
    ]);
    expect(await foto(s)).toEqual(antes);
  });

  it('quitar la zona entera con lugares en uso también se rechaza', async () => {
    const s = await seed();
    const antes = await foto(s);
    const map = await mapa(s);

    const body = await rechazo(
      layouts().saveMap(s.venue.id, s.org.id, {
        ...map,
        sections: map.sections.filter((sec) => sec.id !== s.vip.id),
      })
    );

    expect(body.asientos).toHaveLength(4);
    expect(await foto(s)).toEqual(antes);
  });

  it('pasar un lugar en uso a otra zona lo conserva (misma butaca, mismo boleto y apartado)', async () => {
    const s = await seed();
    const antes = await foto(s);
    const map = await mapa(s);
    const vip = map.sections.find((sec) => sec.id === s.vip.id)!;
    const mudadas = vip.seats.filter(
      (seat) => seat.id === s.seats.apartado.id || seat.id === s.seats.vendido.id
    );
    const palco = {
      ...vip,
      id: `tmp-palco-${s.org.id}`,
      name: 'Palco',
      slug: 'palco',
      seats: mudadas,
    };

    await layouts().saveMap(s.venue.id, s.org.id, {
      ...map,
      // La zona nueva va al final: la vieja se procesa antes de que las butacas lleguen a su destino.
      sections: [...sin(map, [s.seats.apartado.id, s.seats.vendido.id]).sections, palco],
    });

    expect(await foto(s)).toEqual(antes);
    const movida = await prisma.seat.findUniqueOrThrow({
      where: { id: s.seats.apartado.id },
      include: { section: true, row: true },
    });
    expect(movida.section.slug).toBe('palco');
    expect(movida.row?.sectionId).toBe(movida.sectionId);
  });

  it('quitar solo lugares libres sí se guarda', async () => {
    const s = await seed();
    const antes = await foto(s);
    const map = await mapa(s);

    await layouts().saveMap(s.venue.id, s.org.id, sin(map, [s.seats.libre.id]));

    expect(await prisma.seat.findUnique({ where: { id: s.seats.libre.id } })).toBeNull();
    expect((await foto(s)).tickets).toEqual(antes.tickets);
  });

  it('el alta de plano de /layouts (layout-management) tampoco reemplaza lugares en uso', async () => {
    const s = await seed();
    const antes = await foto(s);
    const service = new LayoutManagementService(
      prisma as never,
      layouts(),
      {} as never,
      { log: jest.fn() } as never
    );

    const body = await rechazo(
      service.createVenueLayout(
        s.venue.id,
        {
          name: 'Otro',
          totalCapacity: 4,
          sections: [{ sectionId: `gral-${s.org.id}`, name: 'General', capacity: 4 }],
        },
        s.org.id
      )
    );

    // Las cuatro butacas en uso y los generales de la pista, que ese alta también quita.
    expect(body.asientos).toHaveLength(5);
    expect(await foto(s)).toEqual(antes);
  });

  it('un apartado que entra mientras se guarda el plano gana: 409 y la butaca sigue', async () => {
    const s = await seed();
    const map = await mapa(s);
    const service = layouts();

    let soltar!: () => void;
    const puerta = new Promise<void>((resolve) => (soltar = resolve));
    let tomado!: () => void;
    const listo = new Promise<void>((resolve) => (tomado = resolve));
    const comprador = prisma.$transaction(
      async (tx) => {
        await tx.ticket.update({
          where: { id: s.tickets.tLibre.id },
          data: { status: 'HELD' },
        });
        await tx.seatHold.create({
          data: {
            eventId: s.event.id,
            seatId: s.seats.libre.id,
            sessionId: 'otro',
            expiresAt: new Date(Date.now() + 10 * 60_000),
          },
        });
        tomado();
        await puerta;
      },
      { timeout: 30_000 }
    );
    await listo;
    const guardado = service.saveMap(s.venue.id, s.org.id, sin(map, [s.seats.libre.id]));
    guardado.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 700));
    soltar();
    await comprador;

    const body = await rechazo(guardado);
    expect(resumen(body.asientos)).toEqual(['VIP A-5:apartado']);
    expect(await prisma.seat.findUnique({ where: { id: s.seats.libre.id } })).not.toBeNull();
    expect(
      await prisma.seatHold.count({ where: { seatId: s.seats.libre.id, status: 'ACTIVE' } })
    ).toBe(1);
  });

  /** El mapa con las butacas dadas mudadas a una zona nueva «Palco», al final. */
  const aPalco = (map: SeatMapData, s: Seed, ids: string[]): SeatMapData => {
    const vip = map.sections.find((sec) => sec.id === s.vip.id)!;
    const palco = {
      ...vip,
      id: `tmp-palco-${s.org.id}`,
      name: 'Palco',
      slug: 'palco',
      seats: vip.seats.filter((seat) => ids.includes(seat.id)),
    };
    return { ...map, sections: [...sin(map, ids).sections, palco] };
  };

  it('guardar un plano no se lleva butacas del plano de otro recinto', async () => {
    const dueno = await seed();
    const ajeno = await seed();
    const antes = await foto(dueno);
    const map = await mapa(ajeno);
    const copia = (await mapa(dueno)).sections
      .find((sec) => sec.id === dueno.vip.id)!
      .seats.find((seat) => seat.id === dueno.seats.vendido.id)!;

    await layouts().saveMap(ajeno.venue.id, ajeno.org.id, {
      ...map,
      sections: map.sections.map((sec) =>
        sec.id === ajeno.vip.id
          ? { ...sec, seats: [...sec.seats, { ...copia, label: 'A-99' }] }
          : sec
      ),
    });

    expect(await foto(dueno)).toEqual(antes);
    const butaca = await prisma.seat.findUniqueOrThrow({
      where: { id: dueno.seats.vendido.id },
    });
    expect(butaca).toMatchObject({ sectionId: dueno.vip.id, label: 'A-1' });
    expect(await prisma.seat.count({ where: { section: { layoutId: ajeno.layout.id } } })).toBe(7);
  });

  it('quitar una butaca libre se lleva su boleto libre: no queda a la venta sin butaca', async () => {
    const s = await seed();
    const map = await mapa(s);

    await layouts().saveMap(s.venue.id, s.org.id, sin(map, [s.seats.libre.id]));

    expect(await prisma.ticket.findUnique({ where: { id: s.tickets.tLibre.id } })).toBeNull();
    const vip = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'vip' },
    });
    expect(vip).toMatchObject({ remainingQuantity: 1, totalQuantity: 5 });
    await layouts().publishToEvent(s.event.id, s.org.id);
  });

  it('un vendido que ya se había quedado sin butaca en una zona numerada no impide publicar', async () => {
    const s = await seed();
    const oferta = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'vip' },
    });
    const suelto = await prisma.ticket.create({
      data: {
        eventId: s.event.id,
        offerId: oferta.id,
        status: 'SOLD',
        code: `${s.org.slug}-suelto`,
      },
    });
    await prisma.eventSeatMap.update({
      where: { eventId: s.event.id },
      data: {
        snapshotData: {
          sections: [
            { slug: 'vip', seats: [{ id: s.seats.vendido.id }] },
            { slug: 'pista', seats: [] },
          ],
        },
      },
    });

    await layouts().publishToEvent(s.event.id, s.org.id);

    expect(await prisma.ticket.findUnique({ where: { id: suelto.id } })).not.toBeNull();
  });

  it('quitar una zona de pie con boletos en uso se rechaza aunque ya hubiera un plano publicado', async () => {
    const s = await seed();
    await layouts().publishToEvent(s.event.id, s.org.id);
    // Un plano que ya se había guardado sin la zona: publicar también lo cuida.
    await prisma.section.delete({ where: { id: s.pista.id } });

    const body = await rechazo(layouts().publishToEvent(s.event.id, s.org.id));

    expect(resumen(body.asientos)).toEqual(['Pista (boletos generales: 1):apartado']);
  });

  it('una zona que antes era numerada y ahora es de pie no deja sus libres como generales', async () => {
    const s = await seed();
    const gradas = await prisma.section.create({
      data: {
        layoutId: s.layout.id,
        name: 'Gradas',
        slug: 'gradas',
        sortOrder: 2,
        metadata: {
          capacity: 10,
          shape: {
            points: [
              [600, 320],
              [700, 320],
              [700, 460],
            ],
          },
        },
      },
    });
    const oferta = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: gradas.name,
        zone: gradas.slug,
        basePrice: '100.00',
        totalQuantity: 1,
        remainingQuantity: 1,
        startDate: new Date(),
        endDate: s.event.startsAt,
      },
    });
    const viejo = await prisma.ticket.create({
      data: { eventId: s.event.id, offerId: oferta.id, code: `${s.org.slug}-viejo` },
    });
    await prisma.eventSeatMap.update({
      where: { eventId: s.event.id },
      data: { snapshotData: { sections: [{ slug: 'gradas', seats: [{ id: 'x' }] }] } },
    });

    await layouts().publishToEvent(s.event.id, s.org.id);

    expect(await prisma.ticket.findUnique({ where: { id: viejo.id } })).toBeNull();
    expect(await prisma.ticket.findUnique({ where: { id: s.tickets.gaLibre.id } })).not.toBeNull();
  });

  it('si la zona de un apartado desaparece, su oferta sigue viva para que se pueda pagar', async () => {
    const s = await seed();
    const map = await mapa(s);
    const todas = Object.values(s.seats).map((x) => x.id);
    const mudado = aPalco(map, s, todas);
    await layouts().saveMap(s.venue.id, s.org.id, {
      ...mudado,
      sections: mudado.sections.filter((sec) => sec.id !== s.vip.id),
    });

    await layouts().publishToEvent(s.event.id, s.org.id);

    const vip = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'vip' },
    });
    expect(vip).toMatchObject({ isAvailable: true, remainingQuantity: 2 });
    const palco = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'palco' },
    });
    expect(palco).toMatchObject({ remainingQuantity: 3, totalQuantity: 6 });
  });

  it('no publica un plano que le da a otra butaca el lugar impreso de un boleto en uso', async () => {
    const s = await seed();
    const antes = await foto(s);
    const mudado = aPalco(await mapa(s), s, [s.seats.vendido.id]);
    const nueva = { ...mudado.sections[0]!.seats[0]!, id: `tmp-a1-${s.org.id}`, label: 'A-1' };
    await layouts().saveMap(s.venue.id, s.org.id, {
      ...mudado,
      sections: mudado.sections.map((sec) =>
        sec.id === s.vip.id ? { ...sec, seats: [{ ...nueva, x: 130 }, ...sec.seats] } : sec
      ),
    });

    const body = await rechazo(layouts().publishToEvent(s.event.id, s.org.id));

    expect(resumen(body.asientos)).toEqual(['VIP A-1:vendido']);
    expect(await foto(s)).toEqual({ ...antes, butacas: antes.butacas });
  });

  it('un plano de estadio (más de 32,767 butacas quitadas) no truena', async () => {
    const ids = Array.from({ length: 40_000 }, (_, i) => `nada-${i}`);
    await expect(prisma.$transaction((tx) => lugaresEnUso(tx, ids))).resolves.toEqual([]);
  });

  it('quitar 10,000 butacas libres con 4 fechas publicadas (40,000 boletos) no truena', async () => {
    const s = await seed();
    const ids = Array.from({ length: 10_000 }, (_, i) => `${s.org.slug}-m${i}`);
    await prisma.seat.createMany({
      data: ids.map((id, i) => ({ id, sectionId: s.vip.id, label: `M-${i}`, x: i, y: 900 })),
    });
    for (let fecha = 0; fecha < 4; fecha += 1) {
      const otra = await prisma.event.create({
        data: {
          slug: `${s.org.slug}-f${fecha}`,
          organizationId: s.org.id,
          venueId: s.venue.id,
          title: `Fecha ${fecha}`,
          startsAt: new Date(Date.now() + 30 * 86_400_000),
          timezone: 'America/Mexico_City',
          totalCapacity: 10_000,
        },
      });
      const oferta = await prisma.offer.create({
        data: {
          eventId: otra.id,
          name: 'VIP',
          zone: 'vip',
          basePrice: '100.00',
          totalQuantity: 10_000,
          remainingQuantity: 10_000,
          startDate: new Date(),
          endDate: otra.startsAt,
        },
      });
      await prisma.ticket.createMany({
        data: ids.map((seatId) => ({
          eventId: otra.id,
          offerId: oferta.id,
          seatId,
          code: `${seatId}-${fecha}`,
        })),
      });
    }

    await prisma.$transaction((tx) => quitarButacas(tx, ids), { timeout: 60_000 });

    expect(await prisma.seat.count({ where: { id: { startsWith: `${s.org.slug}-m` } } })).toBe(0);
    expect(await prisma.ticket.count({ where: { code: { startsWith: `${s.org.slug}-m` } } })).toBe(
      0
    );
  }, 120_000);

  /** Una zona numerada publicada antes («Gradas») con un vendido que ya se había quedado sin butaca. */
  async function gradasConSuelto(s: Seed) {
    const oferta = await prisma.offer.create({
      data: {
        eventId: s.event.id,
        name: 'Gradas',
        zone: 'gradas',
        basePrice: '100.00',
        totalQuantity: 1,
        remainingQuantity: 0,
        startDate: new Date(),
        endDate: s.event.startsAt,
      },
    });
    await prisma.ticket.create({
      data: { eventId: s.event.id, offerId: oferta.id, status: 'SOLD', code: `${s.org.slug}-gr` },
    });
    await prisma.eventSeatMap.update({
      where: { eventId: s.event.id },
      data: {
        snapshotData: {
          sections: [
            { slug: 'gradas', seats: [{ id: 'x' }] },
            { slug: 'vip', seats: [{ id: s.seats.vendido.id }] },
            { slug: 'pista', seats: [] },
          ],
        },
      },
    });
  }

  it('quitar del plano una zona numerada con generales sueltos en uso se rechaza', async () => {
    const s = await seed();
    await gradasConSuelto(s);

    const body = await rechazo(layouts().publishToEvent(s.event.id, s.org.id));

    expect(resumen(body.asientos)).toEqual(['Gradas (boletos generales: 1):vendido']);
  });

  it('un vendido que quedó sin butaca recupera la suya: su lugar no se vuelve a vender', async () => {
    const s = await seed();
    const oferta = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'vip' },
    });
    const suelto = await prisma.ticket.create({
      data: {
        eventId: s.event.id,
        offerId: oferta.id,
        status: 'SOLD',
        code: `${s.org.slug}-suelto5`,
        section: 'VIP',
        row: 'A',
        seatNumber: '5',
      },
    });

    await layouts().publishToEvent(s.event.id, s.org.id);

    const conEseLugar = await prisma.ticket.findMany({
      where: { eventId: s.event.id, section: 'VIP', row: 'A', seatNumber: '5' },
      select: { id: true, seatId: true },
    });
    expect(conEseLugar).toEqual([{ id: suelto.id, seatId: s.seats.libre.id }]);
  });

  it('un bloqueado que cambia de zona pasa a la oferta de su zona nueva', async () => {
    const s = await seed();
    await layouts().saveMap(s.venue.id, s.org.id, aPalco(await mapa(s), s, [s.seats.bloqueado.id]));

    await layouts().publishToEvent(s.event.id, s.org.id);

    const boleto = await prisma.ticket.findUniqueOrThrow({
      where: { id: s.tickets.tBloqueado.id },
      include: { offer: true },
    });
    expect(boleto).toMatchObject({ status: 'BLOCKED', section: 'Palco' });
    expect(boleto.offer.zone).toBe('palco');
  });

  it('guardar el plano no toca el inventario de un evento que ya pasó', async () => {
    const s = await seed();
    const pasado = await prisma.event.create({
      data: {
        slug: `${s.org.slug}-pasado`,
        organizationId: s.org.id,
        venueId: s.venue.id,
        title: 'Ya pasó',
        startsAt: new Date(Date.now() - 30 * 86_400_000),
        timezone: 'America/Mexico_City',
        totalCapacity: 1,
      },
    });
    const oferta = await prisma.offer.create({
      data: {
        eventId: pasado.id,
        name: 'VIP',
        zone: 'vip',
        basePrice: '100.00',
        totalQuantity: 1,
        remainingQuantity: 1,
        startDate: new Date(Date.now() - 60 * 86_400_000),
        endDate: pasado.startsAt,
      },
    });
    const viejo = await prisma.ticket.create({
      data: {
        eventId: pasado.id,
        offerId: oferta.id,
        seatId: s.seats.libre.id,
        code: `${s.org.slug}-ayer`,
      },
    });

    await layouts().saveMap(s.venue.id, s.org.id, sin(await mapa(s), [s.seats.libre.id]));

    expect(await prisma.ticket.findUnique({ where: { id: viejo.id } })).not.toBeNull();
    expect(await prisma.offer.findUniqueOrThrow({ where: { id: oferta.id } })).toMatchObject({
      totalQuantity: 1,
    });
  });

  it('un apartado que ya se había quedado sin butaca no la recupera: su lugar sale a la venta', async () => {
    const s = await seed();
    const oferta = await prisma.offer.findFirstOrThrow({
      where: { eventId: s.event.id, zone: 'vip' },
    });
    const muerto = await prisma.ticket.create({
      data: {
        eventId: s.event.id,
        offerId: oferta.id,
        status: 'HELD',
        code: `${s.org.slug}-muerto`,
        section: 'VIP',
        row: 'A',
        seatNumber: '5',
      },
    });

    await layouts().publishToEvent(s.event.id, s.org.id);

    expect(await prisma.ticket.findUnique({ where: { id: muerto.id } })).toMatchObject({
      seatId: null,
    });
    expect(
      await prisma.ticket.findFirst({ where: { eventId: s.event.id, seatId: s.seats.libre.id } })
    ).toMatchObject({ status: 'AVAILABLE' });
  });

  it('no publica un plano que le pone a un bloqueado el lugar impreso de un vendido', async () => {
    const s = await seed();
    const map = await mapa(s);
    const { vendido, bloqueado } = s.seats;
    // Se renumera: la butaca vendida deja de ser A-1 y la bloqueada (A-3) toma ese número.
    const etiquetas = new Map([
      [vendido.id, 'A-30'],
      [bloqueado.id, 'A-1'],
    ]);
    await layouts().saveMap(s.venue.id, s.org.id, {
      ...map,
      sections: map.sections.map((sec) => ({
        ...sec,
        seats: sec.seats.map((seat) => ({
          ...seat,
          label: etiquetas.get(seat.id!) ?? seat.label,
        })),
      })),
    });

    const body = await rechazo(layouts().publishToEvent(s.event.id, s.org.id));

    expect(resumen(body.asientos)).toEqual(['VIP A-1:vendido']);
  });

  it('guardar un plano que quita una zona de pie con boletos en uso responde 409', async () => {
    const s = await seed();
    await layouts().publishToEvent(s.event.id, s.org.id);
    const map = await mapa(s);

    const body = await rechazo(
      layouts().saveMap(s.venue.id, s.org.id, {
        ...map,
        sections: map.sections.filter((sec) => sec.slug !== 'pista'),
      })
    );

    expect(resumen(body.asientos)).toEqual(['Pista (boletos generales: 1):apartado']);
    expect(await prisma.section.count({ where: { id: s.pista.id, slug: 'pista' } })).toBe(1);
  });

  describe('precios al publicar por primera vez', () => {
    /** Otro evento en el mismo recinto, con todas sus butacas en la categoría más barata del plano. */
    async function publicar(ofertas: Array<{ zone: string; precio: number }>) {
      const s = await seed();
      await prisma.seat.updateMany({ where: { sectionId: s.vip.id }, data: { tier: 'economy' } });
      const precios = ofertas.map((o) => o.precio);
      const evento = await prisma.event.create({
        data: {
          slug: `${s.org.slug}-nuevo`,
          organizationId: s.org.id,
          venueId: s.venue.id,
          title: 'Nuevo',
          startsAt: new Date(Date.now() + 40 * 86_400_000),
          timezone: 'America/Mexico_City',
          totalCapacity: 6,
          minPrice: precios.length ? Math.min(...precios) : 0,
          maxPrice: precios.length ? Math.max(...precios) : 0,
          offers: {
            create: ofertas.map((o) => ({
              name: o.zone,
              zone: o.zone,
              basePrice: o.precio,
              totalQuantity: 6,
              remainingQuantity: 6,
              startDate: new Date(),
              endDate: new Date(Date.now() + 40 * 86_400_000),
            })),
          },
        },
      });
      await layouts().publishToEvent(evento.id, s.org.id);
      const alaVenta = await prisma.offer.findMany({
        where: { eventId: evento.id, isAvailable: true },
        orderBy: { zone: 'asc' },
      });
      const { minPrice, maxPrice } = await prisma.event.findUniqueOrThrow({
        where: { id: evento.id },
      });
      return {
        zonas: Object.fromEntries(alaVenta.map((o) => [o.zone, Number(o.basePrice)])),
        rango: [Number(minPrice), Number(maxPrice)],
      };
    }

    it('un precio general vale para todo el plano: ninguna zona sale con descuento', async () => {
      const r = await publicar([{ zone: 'General', precio: 650 }]);
      expect(r).toEqual({ zonas: { vip: 650, pista: 650 }, rango: [650, 650] });
    });

    it('cada zona conserva el precio que se le escribió, aunque venga con su nombre', async () => {
      const r = await publicar([
        { zone: 'VIP', precio: 1200 },
        { zone: 'pista', precio: 450 },
      ]);
      expect(r).toEqual({ zonas: { vip: 1200, pista: 450 }, rango: [450, 1200] });
    });

    it('sin ningún precio no publica', async () => {
      await expect(publicar([])).rejects.toThrow('Falta el precio');
    });
  });
});
