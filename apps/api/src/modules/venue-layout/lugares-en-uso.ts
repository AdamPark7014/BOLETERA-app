import { ConflictException } from '@nestjs/common';
import { HoldStatus, Prisma, TicketStatus } from '@prisma/client';
import { generateTicketCode } from '@boletera/crypto';
import { apartadosPagando, bloquearApartados } from '../../common/seat-paying';

/**
 * Republicar un plano nunca borra un lugar vendido, apartado, bloqueado o que se está pagando (25-12-2026): o se
 * conserva, o la publicación se rechaza con 409 diciendo cuáles.
 */
export const SEATS_IN_USE_CODE = 'SEATS_IN_USE';

/** Un boleto así ya no ocupa su lugar. En cualquier otro estado, el lugar es de alguien. */
export const BOLETO_SIN_DUENO: TicketStatus[] = [
  TicketStatus.AVAILABLE,
  TicketStatus.REFUNDED,
  TicketStatus.EXPIRED,
];

/** Cuántos lugares viajan en el cuerpo del 409 y cuántos se nombran en el mensaje. */
const EN_CUERPO = 500;
const EN_MENSAJE = 8;
/** Postgres admite 32,767 parámetros por consulta y un estadio tiene más butacas: las listas van por partes. */
const POR_CONSULTA = 10_000;

function enPartes<T>(lista: T[]): T[][] {
  const partes: T[][] = [];
  for (let i = 0; i < lista.length; i += POR_CONSULTA) {
    partes.push(lista.slice(i, i + POR_CONSULTA));
  }
  return partes;
}

export type EstadoLugar = 'vendido' | 'pagando' | 'bloqueado' | 'apartado';

export type LugarEnUso = {
  seatId: string | null;
  label: string;
  estado: EstadoLugar;
  eventId: string;
};

export function estadoDeBoleto(status: TicketStatus): EstadoLugar {
  if (status === TicketStatus.BLOCKED) return 'bloqueado';
  if (status === TicketStatus.HELD) return 'apartado';
  return 'vendido';
}

/** El más fuerte manda cuando el mismo lugar tiene varias ataduras (boleto y apartado, por ejemplo). */
const PESO: Record<EstadoLugar, number> = { apartado: 1, bloqueado: 2, pagando: 3, vendido: 4 };

/**
 * De estas butacas, las que alguien tiene (en un evento o, sin `eventId`, en cualquiera). Toma los candados en el orden
 * de la liquidación (apartado → boleto) y luego la butaca: un comprador que entra a la vez espera o ya se ve aquí.
 */
export async function lugaresEnUso(
  tx: Prisma.TransactionClient,
  seatIds: string[],
  eventId?: string
): Promise<LugarEnUso[]> {
  const lugares: LugarEnUso[] = [];
  for (const parte of enPartes(seatIds)) {
    lugares.push(...(await lugaresDeParte(tx, parte, eventId)));
  }
  return lugares.sort((a, b) => a.label.localeCompare(b.label, 'es', { numeric: true }));
}

async function lugaresDeParte(
  tx: Prisma.TransactionClient,
  seatIds: string[],
  eventId: string | undefined
): Promise<LugarEnUso[]> {
  const donde = { seatId: { in: seatIds }, ...(eventId ? { eventId } : {}) };
  const activos = { ...donde, status: HoldStatus.ACTIVE };

  const antes = await tx.seatHold.findMany({ where: activos, select: { id: true } });
  await bloquearApartados(
    tx,
    antes.map((h) => h.id)
  );
  const delEvento = eventId ? Prisma.sql`AND "eventId" = ${eventId}` : Prisma.empty;
  await tx.$queryRaw`SELECT id FROM "Ticket" WHERE "seatId" = ANY(${seatIds}) ${delEvento} ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Seat" WHERE id = ANY(${seatIds}) ORDER BY id FOR UPDATE`;

  // Ya con los candados: lo que haya confirmado un comprador mientras se esperaba.
  const boletos = await tx.ticket.findMany({
    where: { ...donde, status: { notIn: BOLETO_SIN_DUENO } },
    select: { seatId: true, eventId: true, status: true },
  });
  const apartados = await tx.seatHold.findMany({
    where: activos,
    select: { id: true, seatId: true, eventId: true, expiresAt: true },
  });
  const bloqueos = await tx.inventoryBlock.findMany({
    where: { ...donde, releasedAt: null },
    select: { seatId: true, eventId: true },
  });
  const pagando = new Set(
    (
      await apartadosPagando(
        tx,
        apartados.map((h) => h.id)
      )
    ).map((h) => h.id)
  );

  const porLugar = new Map<string, { seatId: string; eventId: string; estado: EstadoLugar }>();
  const marcar = (seatId: string | null, evento: string, estado: EstadoLugar) => {
    if (!seatId) return;
    const llave = `${evento}:${seatId}`;
    const previo = porLugar.get(llave);
    if (!previo || PESO[estado] > PESO[previo.estado]) {
      porLugar.set(llave, { seatId, eventId: evento, estado });
    }
  };
  for (const b of boletos) marcar(b.seatId, b.eventId, estadoDeBoleto(b.status));
  for (const b of bloqueos) marcar(b.seatId, b.eventId, 'bloqueado');
  const ahora = new Date();
  for (const h of apartados) {
    if (pagando.has(h.id)) marcar(h.seatId, h.eventId, 'pagando');
    else if (h.expiresAt > ahora) marcar(h.seatId, h.eventId, 'apartado');
  }
  if (!porLugar.size) return [];

  const butacas = await tx.seat.findMany({
    where: { id: { in: [...new Set([...porLugar.values()].map((l) => l.seatId))] } },
    select: { id: true, label: true, section: { select: { name: true } } },
  });
  const nombre = new Map(butacas.map((s) => [s.id, `${s.section.name} ${s.label}`]));
  return [...porLugar.values()].map((l) => ({ ...l, label: nombre.get(l.seatId) ?? l.seatId }));
}

/** De estos ids de butaca (que no son de este plano), los que ya existen: son de otro recinto y no se toman. */
export async function butacasDeOtroPlano(tx: Prisma.TransactionClient, seatIds: string[]) {
  const ajenas = new Set<string>();
  for (const parte of enPartes(seatIds)) {
    const hay = await tx.seat.findMany({ where: { id: { in: parte } }, select: { id: true } });
    for (const s of hay) ajenas.add(s.id);
  }
  return ajenas;
}

/** Cuánto después de empezar se sigue considerando vivo un evento sin hora de fin. */
const SIN_HORA_DE_FIN_MS = 86_400_000;

/** Eventos que todavía no terminan. El inventario de uno que ya pasó no se toca. */
export function eventoSinTerminar(ahora = Date.now()): Prisma.EventWhereInput {
  return {
    OR: [
      { endsAt: { gte: new Date(ahora) } },
      { endsAt: null, startsAt: { gte: new Date(ahora - SIN_HORA_DE_FIN_MS) } },
    ],
  };
}

/**
 * Borra butacas que nadie tiene (llamar después de `lugaresEnUso`, que dejó los candados). Sus boletos libres de los
 * eventos que no han terminado se van con ellas: sin butaca quedarían a la venta por cantidad, cobrando un lugar que no
 * existe.
 */
export async function quitarButacas(tx: Prisma.TransactionClient, seatIds: string[]) {
  const sinTerminar = eventoSinTerminar();
  for (const parte of enPartes(seatIds)) {
    // Por condición y no por lista de ids: con varias fechas, los boletos pasan el tope de parámetros de Postgres.
    const libres: Prisma.TicketWhereInput = {
      seatId: { in: parte },
      status: TicketStatus.AVAILABLE,
      event: sinTerminar,
    };
    const porOferta = await tx.ticket.groupBy({
      by: ['offerId'],
      where: libres,
      _count: { _all: true },
    });
    if (porOferta.length) {
      await tx.ticket.deleteMany({ where: libres });
      for (const { offerId, _count } of porOferta) {
        await tx.offer.update({
          where: { id: offerId },
          data: {
            totalQuantity: { decrement: _count._all },
            remainingQuantity: { decrement: _count._all },
          },
        });
      }
    }
    await tx.seat.deleteMany({ where: { id: { in: parte } } });
  }
}

/** 409 con los lugares que el plano nuevo quitaría. No se guarda ni se publica nada. */
export function planoQuitaLugaresEnUso(
  lugares: LugarEnUso[],
  motivo = 'El plano nuevo quita lugares vendidos, apartados, bloqueados o pagándose'
) {
  const nombres = [...new Set(lugares.map((l) => l.label))];
  const resto = nombres.length - EN_MENSAJE;
  const lista = nombres.slice(0, EN_MENSAJE).join(', ') + (resto > 0 ? ` y ${resto} más` : '');
  return new ConflictException({
    statusCode: 409,
    code: SEATS_IN_USE_CODE,
    message: `${motivo}: ${lista}. Déjalos como estaban en el plano y vuelve a intentar.`,
    total: lugares.length,
    asientos: lugares.slice(0, EN_CUERPO),
  });
}

/**
 * Publicar no quita lugares que alguien tiene: butacas del evento en uso que el plano nuevo ya no trae, o boletos
 * generales en uso de una zona de pie que desaparece (`zonasQueSeVan`). Lanza el 409 y la transacción se deshace entera.
 */
export async function assertPlanoConservaLoEnUso(
  tx: Prisma.TransactionClient,
  eventId: string,
  plano: Set<string>,
  zonasQueSeVan: Prisma.StringFilter
) {
  const conButaca = { eventId, seatId: { not: null } };
  const usadas = [
    ...(await tx.ticket.findMany({
      where: { ...conButaca, status: { notIn: BOLETO_SIN_DUENO } },
      select: { seatId: true },
    })),
    ...(await tx.seatHold.findMany({
      where: { ...conButaca, status: HoldStatus.ACTIVE },
      select: { seatId: true },
    })),
    ...(await tx.inventoryBlock.findMany({
      where: { ...conButaca, releasedAt: null },
      select: { seatId: true },
    })),
  ];
  const fuera = [...new Set(usadas.map((u) => u.seatId as string))].filter((id) => !plano.has(id));
  const lugares = await lugaresEnUso(tx, fuera, eventId);

  lugares.push(...(await generalesEnUso(tx, { eventId, offer: { zone: zonasQueSeVan } })));

  if (lugares.length) throw planoQuitaLugaresEnUso(lugares);
}

/** Boletos sin butaca que alguien tiene, contados por evento y zona (`donde` dice de qué eventos y zonas). */
export async function generalesEnUso(
  tx: Prisma.TransactionClient,
  donde: Prisma.TicketWhereInput
): Promise<LugarEnUso[]> {
  const boletos = await tx.ticket.findMany({
    where: { ...donde, seatId: null, status: { notIn: BOLETO_SIN_DUENO }, NOT: SOBRA_POR_CUPO },
    select: { eventId: true, status: true, offer: { select: { name: true } } },
  });
  const porZona = new Map<
    string,
    { eventId: string; nombre: string; n: number; estado: EstadoLugar }
  >();
  for (const boleto of boletos) {
    const estado = estadoDeBoleto(boleto.status);
    const llave = `${boleto.eventId}:${boleto.offer.name}`;
    const zona = porZona.get(llave) ?? {
      eventId: boleto.eventId,
      nombre: boleto.offer.name,
      n: 0,
      estado,
    };
    zona.n += 1;
    if (PESO[estado] > PESO[zona.estado]) zona.estado = estado;
    porZona.set(llave, zona);
  }
  return [...porZona.values()].map((z) => ({
    seatId: null,
    label: `${z.nombre} (boletos generales: ${z.n})`,
    estado: z.estado,
    eventId: z.eventId,
  }));
}

/**
 * Categoría de los bloqueos que sacan de la venta los generales que exceden el cupo de su zona de pie (25-12-2026). No
 * son un bloqueo de nadie: no se liberan a mano, no traban el plano ni el cambio de recinto y vuelven al subir el cupo.
 */
export const SOBRA_CUPO = 'SOBRA_CUPO';

export const SOBRA_POR_CUPO: Prisma.TicketWhereInput = {
  inventoryBlocks: { some: { category: SOBRA_CUPO, releasedAt: null } },
};

export const CUPO_SACA_CODE = 'CUPO_SACA_DE_LA_VENTA';

export type ZonaSobrante = {
  eventId: string;
  evento: string;
  zona: string;
  cupo: number;
  sobran: number;
};

/** Nada sale de la venta sin que alguien lo confirme: 409 con cuántos, y no se guarda ni se publica nada. */
export function cupoSacaDeLaVenta(zonas: ZonaSobrante[]) {
  const total = zonas.reduce((n, z) => n + z.sobran, 0);
  return new ConflictException({
    statusCode: 409,
    code: CUPO_SACA_CODE,
    // El panel cambia por otro cualquier mensaje de más de 160 caracteres.
    message:
      total === 1
        ? '1 lugar general saldría de la venta por el cupo nuevo (no se borra). Confírmalo en el panel web.'
        : `${total} lugares generales saldrían de la venta por el cupo nuevo (no se borran). Confírmalo en el panel web.`,
    zonas,
  });
}

export type OfertaDePie = { id: string; eventId: string; name: string };

/**
 * Hace que una zona de pie no pueda vender más que su cupo: los generales libres que sobran quedan BLOQUEADOS, no
 * borrados, y subir el cupo los devuelve. Como lo que queda sin bloquear cabe en el cupo, ni la web, ni la caja, ni las
 * apps pueden vender de más: solo apartan boletos libres. Si lo vendido, apartado y bloqueado (o lo que una venta está
 * tomando en este instante) no cabe, responde 409 y no cambia nada.
 */
export async function ajustarCupoDePie(
  tx: Prisma.TransactionClient,
  offer: OfertaDePie,
  cupo: number,
  userId: string
): Promise<{ sacados: number; devueltos: number }> {
  // La oferta primero: dos ajustes a la vez se forman. `NO KEY`: un apartado o una orden que la referencian no esperan.
  await tx.$queryRaw`SELECT id FROM "Offer" WHERE id = ${offer.id} FOR NO KEY UPDATE`;
  const generales = { offerId: offer.id, seatId: null };
  const vivos = await tx.ticket.count({
    where: { ...generales, status: { notIn: [TicketStatus.REFUNDED, TicketStatus.EXPIRED] } },
  });
  const bloqueos = await tx.inventoryBlock.findMany({
    where: { category: SOBRA_CUPO, releasedAt: null, ticket: generales },
    select: { id: true, ticketId: true },
    orderBy: { ticketId: 'asc' },
  });
  const sobran = Math.max(0, vivos - cupo);

  if (sobran < bloqueos.length) {
    const vuelven = bloqueos.slice(0, bloqueos.length - sobran);
    for (const parte of enPartes(vuelven)) {
      await tx.ticket.updateMany({
        where: { id: { in: parte.map((b) => b.ticketId) }, status: TicketStatus.BLOCKED },
        data: { status: TicketStatus.AVAILABLE },
      });
      await tx.inventoryBlock.updateMany({
        where: { id: { in: parte.map((b) => b.id) } },
        data: { releasedAt: new Date(), releasedBy: userId, releaseReason: 'El cupo subió' },
      });
    }
    return { sacados: 0, devueltos: vuelven.length };
  }

  const faltan = sobran - bloqueos.length;
  if (!faltan) return { sacados: 0, devueltos: 0 };
  const tomados = await tx.$queryRaw<Array<{ id: string }>>`
    WITH elegidos AS MATERIALIZED (
      SELECT id FROM "Ticket"
       WHERE "offerId" = ${offer.id} AND "seatId" IS NULL AND status = 'AVAILABLE'::"TicketStatus"
       ORDER BY id DESC
         FOR UPDATE SKIP LOCKED
       LIMIT ${faltan}::int
    )
    UPDATE "Ticket" AS t
       SET status = 'BLOCKED'::"TicketStatus", "updatedAt" = (now() AT TIME ZONE 'UTC')
      FROM elegidos
     WHERE t.id = elegidos.id
    RETURNING t.id`;
  if (tomados.length < faltan) {
    const enUso = vivos - bloqueos.length - tomados.length;
    throw new ConflictException({
      statusCode: 409,
      code: 'CUPO_BAJO_LO_EN_USO',
      message: `${offer.name}: hay ${enUso} lugares vendidos, apartados o bloqueados; el cupo no puede ser menor.`,
    });
  }
  for (const parte of enPartes(tomados)) {
    await tx.inventoryBlock.createMany({
      data: parte.map((boleto) => ({
        eventId: offer.eventId,
        ticketId: boleto.id,
        category: SOBRA_CUPO,
        reason: 'Sobra por cupo del plano',
        blockedBy: userId,
      })),
    });
  }
  return { sacados: faltan, devueltos: 0 };
}

/** Boletos por inserción: cada uno lleva varios parámetros y Postgres admite 32,767. */
const POR_INSERCION = 2_000;

/**
 * Genera los boletos generales que le faltan a una zona de pie para llegar a su cupo, así como publicar crea uno por
 * butaca. Sin esto un evento nuevo salía a la venta con la pista en 0. Llamar después de `ajustarCupoDePie`, que deja la
 * oferta con candado (dos publicaciones a la vez no generan de más) y devuelve a la venta lo que ya cabe.
 */
export async function completarCupoDePie(
  tx: Prisma.TransactionClient,
  offer: OfertaDePie,
  cupo: number
): Promise<number> {
  const vivos = await tx.ticket.count({
    where: {
      offerId: offer.id,
      seatId: null,
      status: { notIn: [TicketStatus.REFUNDED, TicketStatus.EXPIRED] },
    },
  });
  const faltan = Math.max(0, cupo - vivos);
  for (let hechos = 0; hechos < faltan; hechos += POR_INSERCION) {
    await tx.ticket.createMany({
      data: Array.from({ length: Math.min(POR_INSERCION, faltan - hechos) }, () => ({
        code: generateTicketCode(),
        eventId: offer.eventId,
        offerId: offer.id,
        status: TicketStatus.AVAILABLE,
        section: offer.name,
      })),
    });
  }
  return faltan;
}
