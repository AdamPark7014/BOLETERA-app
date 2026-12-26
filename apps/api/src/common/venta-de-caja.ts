import { ConflictException } from '@nestjs/common';
import type { PosDevolucion, PosVenta, Prisma } from '@prisma/client';
import {
  cobroAsentado,
  cuentaDeVenta,
  enCentavos,
  enPesos,
  espejosPendientes,
  estadoDeVenta,
  opsDe,
  porDevolverPorForma,
  registraDevoluciones,
  repartoDelCobro,
  tocaCerrarOrden,
  type Cuenta,
  type EstadoDeVenta,
  type Forma,
} from './dinero-de-venta';
import { DEVOLUCION_REGISTRADA, VENTA_PENDIENTE } from '../modules/taquilla-pos/pendientes';
import { liberarBoletos } from './liberar-boleto';
import { NOTA_DE_CAJA } from './sales';

/**
 * La venta de caja en la base (26-12-2026). `PosVenta` describe lo que la caja dijo y si todavía se puede registrar;
 * `PosDevolucion`, el dinero que la caja devolvió. Cuánto se debe y en qué estado está se calculan al leer con
 * `dinero-de-venta.ts`. Quien escribe cualquiera de las dos toma primero el candado de la venta; si además bloquea órdenes
 * o lugares, lo hace después.
 */

export async function bloquearVenta(
  tx: Prisma.TransactionClient,
  organizationId: string,
  clientSaleId: string
) {
  const llave = `venta-sin-red:${organizationId}:${clientSaleId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${llave}))`;
}

/** El candado de la venta de una orden de caja, antes que el de la orden. `false` = no es venta de caja. */
export async function bloquearVentaDeOrden(tx: Prisma.TransactionClient, orderId: string) {
  const filas = await tx.$queryRaw<unknown[]>`
    SELECT pg_advisory_xact_lock(hashtext('venta-sin-red:' || "organizationId" || ':' || "clientSaleId"))::text AS candado
    FROM "Order"
    WHERE id = ${orderId} AND "clientSaleId" IS NOT NULL AND channel IN ('TAQUILLA', 'COURTESY')`;
  return Array.isArray(filas) && filas.length > 0;
}

/** Lo que la caja ya devolvió de esa venta y todavía no consta como reembolso de la orden. */
export async function devueltoSinEspejo(
  tx: Prisma.TransactionClient,
  orden: { organizationId: string; channel?: unknown; clientSaleId?: string | null }
) {
  const clientSaleId = claveDeCaja(orden);
  if (!clientSaleId) return 0;
  const suma = await tx.posDevolucion.aggregate({
    _sum: { monto: true, espejado: true },
    where: { organizationId: orden.organizationId, clientSaleId, monto: { not: null } },
  });
  return enPesos(enCentavos(suma._sum.monto ?? 0) - enCentavos(suma._sum.espejado ?? 0));
}

/** La clave de venta solo la pone la caja (una cortesía de caja cambia de canal). */
export const claveDeCaja = (orden: { channel?: unknown; clientSaleId?: string | null }) =>
  (orden.channel === 'TAQUILLA' || orden.channel === 'COURTESY') && orden.clientSaleId
    ? orden.clientSaleId
    : undefined;

export const claveDeVenta = (organizationId: string, clientSaleId: string) => ({
  organizationId_clientSaleId: { organizationId, clientSaleId },
});

/** Lo que hace falta de la orden para decidir sobre su venta. */
export const ORDEN_DE_VENTA = {
  id: true,
  publicId: true,
  clientSaleId: true,
  status: true,
  refundedAt: true,
  totalAmount: true,
  currency: true,
  channel: true,
  paymentMethod: true,
  posOps: true,
  cashierId: true,
  payment: { select: { amount: true, status: true, method: true } },
  refunds: { select: { id: true, amount: true, status: true, notes: true } },
} as const;

export type OrdenDeVenta = Prisma.OrderGetPayload<{ select: typeof ORDEN_DE_VENTA }> & {
  cobradoSinAsiento?: boolean;
};

export type VentaLeida = {
  venta: PosVenta | null;
  orden: OrdenDeVenta | null;
  devoluciones: PosDevolucion[];
};

type Base = Prisma.TransactionClient;

/** Las órdenes «por devolver» sin asiento (antes del 25-12-2026): ¿consta el cobro en un intent? */
export async function marcarCobrosSinAsiento(
  db: Base,
  ordenes: { id: string; status: string; payment?: unknown; cobradoSinAsiento?: boolean }[]
) {
  const sinAsiento = ordenes.filter((o) => o.status === 'PENDING_REFUND' && !o.payment);
  if (!sinAsiento.length) return;
  const intents = await db.paymentIntent.findMany({
    where: {
      orderId: { in: sinAsiento.map((o) => o.id) },
      status: 'COMPLETED',
      externalId: { not: null },
    },
    select: { orderId: true },
  });
  const cobradas = new Set(intents.map((i) => i.orderId));
  for (const o of sinAsiento) o.cobradoSinAsiento = cobradas.has(o.id);
}

/** Venta, orden y devoluciones de cada clave: tres consultas en bloque, sin candados. */
export async function leerVentas(db: Base, organizationId: string, claves: string[]) {
  const leidas = new Map<string, VentaLeida>(
    claves.map((c) => [c, { venta: null, orden: null, devoluciones: [] }])
  );
  if (!leidas.size) return leidas;
  const where = { organizationId, clientSaleId: { in: [...leidas.keys()] } };
  const ventas = await db.posVenta.findMany({ where });
  for (const v of ventas) leidas.get(v.clientSaleId)!.venta = v;
  const ordenes: OrdenDeVenta[] = await db.order.findMany({ where, select: ORDEN_DE_VENTA });
  await marcarCobrosSinAsiento(db, ordenes);
  for (const o of ordenes) leidas.get(o.clientSaleId!)!.orden = o;
  const devoluciones = await db.posDevolucion.findMany({ where, orderBy: { createdAt: 'asc' } });
  for (const d of devoluciones) leidas.get(d.clientSaleId)!.devoluciones.push(d);
  return leidas;
}

export async function leerVenta(db: Base, organizationId: string, clientSaleId: string) {
  return (await leerVentas(db, organizationId, [clientSaleId])).get(clientSaleId)!;
}

/** Con el candado de fila de la orden, como los reembolsos del panel: el dinero sale una sola vez. */
export async function leerVentaBloqueada(
  tx: Base,
  organizationId: string,
  clientSaleId: string
) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE "organizationId" = ${organizationId} AND "clientSaleId" = ${clientSaleId} FOR UPDATE`;
  return leerVenta(tx, organizationId, clientSaleId);
}

export const cuentaDe = (l: VentaLeida): Cuenta => cuentaDeVenta(l);

export const estadoDe = (l: VentaLeida, cuenta = cuentaDe(l)): EstadoDeVenta =>
  estadoDeVenta(cuenta, l.orden, l.venta, l.devoluciones);

type Cobro = { paymentMethod?: unknown; posOps?: unknown; totalAmount?: unknown };

export function formaDeVenta(orden: Cobro): Forma {
  const ops = opsDe(orden.posOps);
  const efectivo = Number(ops.cashPart) || 0;
  const tarjeta = Number(ops.cardPart) || 0;
  if (ops.mixed === true || (efectivo > 0 && tarjeta > 0)) return 'MIXED';
  return tarjeta > 0 || orden.paymentMethod === 'CARD' ? 'CARD' : 'CASH';
}

/** El efectivo que entró con esa orden, con la misma regla que el corte. */
export function efectivoDeOrden(orden: Cobro) {
  const ops = opsDe(orden.posOps);
  if (ops.isComp) return 0;
  const partes = (Array.isArray(ops.paymentParts) ? ops.paymentParts : []) as {
    method?: unknown;
    amount?: unknown;
  }[];
  const validas = partes.filter((p) => p && Number(p.amount) > 0);
  if (validas.length) {
    return validas
      .filter((p) => String(p.method || 'CASH').toUpperCase() === 'CASH')
      .reduce((s, p) => s + Number(p.amount), 0);
  }
  if (ops.cashPart != null || ops.cardPart != null) return Number(ops.cashPart) || 0;
  return orden.paymentMethod === 'CASH' ? Number(orden.totalAmount) : 0;
}

/** Quién cobró, en qué caja y en qué turno, según la orden. */
export function duenoDeOrden(orden: { cashierId?: string | null; posOps?: unknown }) {
  const ops = opsDe(orden.posOps);
  return {
    cashierId: orden.cashierId ?? null,
    terminalId: typeof ops.terminalId === 'string' ? ops.terminalId : null,
    sessionId: typeof ops.sessionId === 'string' ? ops.sessionId : null,
  };
}

/** La fila que se crea cuando de la venta solo se sabe por su orden. */
export function datosDeOrden(orden: OrdenDeVenta) {
  const dueno = duenoDeOrden(orden);
  return {
    orderId: orden.id,
    monto: Number(cobroAsentado(orden.payment) ? orden.payment!.amount : orden.totalAmount),
    ...(orden.currency ? { moneda: orden.currency } : {}),
    forma: formaDeVenta(orden),
    efectivo: efectivoDeOrden(orden),
    sinCobro: false,
    ...(registraDevoluciones(orden) ? { registraDevoluciones: true } : {}),
    ...dueno,
  };
}

export const SIN_EMITIR = 'La venta no se pudo emitir';

/** Con estos estados la venta ya no se registra. */
export const VENTA_CERRADA: readonly EstadoDeVenta[] = ['POR_DEVOLVER', 'DEVUELTA', 'ANULADA'];

const POR_QUE: Partial<Record<EstadoDeVenta, string>> = {
  ANULADA: 'El gerente liberó esta venta: no se registra. Devuelve lo cobrado.',
  POR_DEVOLVER: 'Esta venta quedó por devolver: no se registra. Devuelve lo cobrado.',
  DEVUELTA: 'El dinero de esta venta ya se devolvió: no se registra.',
};

export function ventaCerrada(estado: EstadoDeVenta, leida?: VentaLeida) {
  const debe = leida && estado === 'POR_DEVOLVER' ? cuentaDe(leida).porDevolver : null;
  return new ConflictException({
    statusCode: 409,
    code: `VENTA_${estado}`,
    message: POR_QUE[estado] ?? 'Esta venta ya no se registra.',
    ...(debe
      ? {
          refundAmount: enPesos(debe),
          paymentMethod: leida!.venta?.forma ?? 'CASH',
          currency: leida!.venta?.moneda ?? 'MXN',
          publicId: leida!.orden?.publicId ?? null,
        }
      : {}),
  });
}

/** Antes de crear la orden de una venta de caja, con el candado tomado. */
export async function exigirVentaAbierta(
  tx: Base,
  organizationId: string,
  clientSaleId: string
) {
  const fila = await tx.posVenta.findUnique({
    where: claveDeVenta(organizationId, clientSaleId),
    select: { cerradaEn: true },
  });
  if (fila?.cerradaEn) {
    const leida = await leerVenta(tx, organizationId, clientSaleId);
    throw ventaCerrada(estadoDe(leida), leida);
  }
}

/** Un reembolso pedido y sin cerrar es este mismo dinero: no sale por otro lado. */
export function exigirSinReembolsoEnCurso(cuenta: Cuenta) {
  if (!cuenta.enCurso) return;
  throw new ConflictException({
    statusCode: 409,
    code: 'REEMBOLSO_EN_CURSO',
    message:
      'Esta venta ya tiene un reembolso en curso desde el panel: no devuelvas el dinero aquí. Ciérralo en el panel.',
  });
}

/**
 * Con el cobro asentado, las devoluciones de caja pasan a ser reembolsos de la orden, y si ya no se debe nada la orden se
 * cierra (cancelada con su fecha y sus lugares libres). Se llama al devolver y cuando llega un cobro tardío.
 */
export async function saldarOrden(tx: Base, orderId: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      ...ORDEN_DE_VENTA,
      organizationId: true,
      items: { select: { id: true, offerId: true } },
    },
  });
  if (!order?.clientSaleId) return;
  const { organizationId, clientSaleId } = order;
  const devoluciones = await tx.posDevolucion.findMany({
    where: { organizationId, clientSaleId },
    orderBy: { createdAt: 'asc' },
  });
  if (!devoluciones.length) return;
  for (const { devolucion: d, monto } of espejosPendientes(order, devoluciones)) {
    const refund = await tx.refund.create({
      data: {
        orderId,
        amount: enPesos(monto),
        reason: 'TICKET_NOT_RECEIVED',
        status: 'COMPLETED',
        notes: d.referencia
          ? `${NOTA_DE_CAJA}, referencia ${d.referencia}`
          : `${NOTA_DE_CAJA}: ${d.motivo ?? 'sin referencia'}`,
        requestedBy: d.userId,
        processedBy: d.userId,
        processedAt: new Date(),
      },
      select: { id: true, amount: true, status: true, notes: true },
    });
    Object.assign(
      d,
      await tx.posDevolucion.update({
        where: { id: d.id },
        data: { refundId: refund.id, espejado: { increment: enPesos(monto) } },
      })
    );
    order.refunds.push(refund);
    await tx.auditEvent.create({
      data: {
        action: 'REFUND_MANUAL_COMPLETED',
        entityType: 'Refund',
        entityId: refund.id,
        organizationId,
        userId: d.userId,
        metadata: {
          desde: 'caja',
          processedBy: d.userId,
          banorteReference: d.referencia,
          amount: enPesos(monto),
        },
      },
    });
  }
  await marcarCobrosSinAsiento(tx, [order]);
  const venta = await tx.posVenta.findUnique({
    where: claveDeVenta(organizationId, clientSaleId),
  });
  if (!tocaCerrarOrden(order, cuentaDeVenta({ orden: order, venta, devoluciones }))) return;
  await tx.order.update({
    where: { id: orderId },
    data: { status: 'CANCELLED', refundedAt: new Date() },
  });
  for (const item of order.items) {
    const sueltos = await liberarBoletos(tx, { orderItemId: item.id });
    if (!item.offerId || !sueltos) continue;
    await tx.offer.update({
      where: { id: item.offerId },
      data: {
        soldQuantity: { decrement: sueltos },
        remainingQuantity: { increment: sueltos },
      },
    });
  }
  await tx.paymentIntent.updateMany({
    where: { orderId, status: { in: ['PENDING', 'COMPLETED'] } },
    data: { status: 'REFUNDED' },
  });
}

export type OrdenDeCaja = {
  id: string;
  organizationId: string;
  clientSaleId?: string | null;
  totalAmount: unknown;
  currency: PosVenta['moneda'];
  paymentMethod?: unknown;
  cashierId?: string | null;
  posOps?: unknown;
};

/**
 * La venta quedó: va en la misma transacción que deja cobrada la orden, ya con el candado de la venta. Una venta cerrada
 * no revive (lanza, y la orden cae en «por devolver» como cualquier liquidación fallida). El turno que la cobró no cambia
 * aunque la registre otro: su efectivo entró en aquel cajón.
 */
export async function registrarVenta(tx: Base, orden: OrdenDeCaja) {
  if (!orden.clientSaleId) return;
  const { organizationId, clientSaleId } = orden;
  const where = claveDeVenta(organizationId, clientSaleId);
  const fila = await tx.posVenta.findUnique({ where });
  const registra = registraDevoluciones(orden);
  // Solo la caja que registra lo que devuelve entiende el rechazo; a la 1.1.0 se le completa.
  if (fila?.cerradaEn && registra) {
    const leida = await leerVenta(tx, organizationId, clientSaleId);
    throw ventaCerrada(estadoDe(leida), leida);
  }
  const cobrado = {
    orderId: orden.id,
    forma: formaDeVenta(orden),
    efectivo: efectivoDeOrden(orden),
    moneda: orden.currency,
    sinCobro: false,
    ...(registra ? { registraDevoluciones: true } : {}),
  };
  const dueno = duenoDeOrden(orden);
  if (fila) {
    // Cerrada y vendida después: el dinero es de esta venta, en el turno que la cobró ahora.
    const suyo = fila.cerradaEn
      ? { ...dueno, monto: Number(orden.totalAmount) }
      : {
          ...(fila.monto == null ? { monto: Number(orden.totalAmount) } : {}),
          cashierId: fila.cashierId ?? dueno.cashierId,
          terminalId: fila.terminalId ?? dueno.terminalId,
          sessionId: fila.sessionId ?? dueno.sessionId,
        };
    await tx.posVenta.update({
      where: { id: fila.id },
      data: { ...cobrado, ...suyo },
    });
    return;
  }
  await tx.posVenta.create({
    data: {
      ...cobrado,
      ...dueno,
      organizationId,
      clientSaleId,
      monto: Number(orden.totalAmount),
      holdIds: [],
    },
  });
}

/** El cobro de la venta repartido entre efectivo y tarjeta: lo de la orden y, si no lo dice, lo anotado. */
export function repartoDeVenta(leida: VentaLeida, cuenta = cuentaDe(leida)) {
  const { venta, orden } = leida;
  const forma = orden ? formaDeVenta(orden) : ((venta?.forma as Forma | undefined) ?? 'CASH');
  const total =
    cuenta.asentado ?? (venta?.monto == null ? null : enCentavos(venta.monto));
  return repartoDelCobro(
    forma,
    total,
    ...(orden ? [enCentavos(efectivoDeOrden(orden))] : []),
    enCentavos(venta?.efectivo ?? 0)
  );
}

/** El turno que alguien tiene abierto en una caja, sin que pueda cerrarse mientras se anota. */
export async function turnoAbiertoDe(
  tx: Prisma.TransactionClient,
  terminalId: string,
  cashierId: string
) {
  const [turno] = await tx.$queryRaw<{ id: string; startedAt: Date }[]>`
    SELECT id, "startedAt" FROM "PosCashierSession"
    WHERE "terminalId" = ${terminalId} AND "cashierId" = ${cashierId} AND status = 'ACTIVE'
    ORDER BY "startedAt" DESC LIMIT 1 FOR SHARE`;
  return turno ?? null;
}

/** Ese turno si sigue abierto, sin que se pueda cerrar hasta que termine la transacción. */
export async function turnoVivo(tx: Prisma.TransactionClient, sessionId?: string | null) {
  if (!sessionId) return null;
  const [turno] = await tx.$queryRaw<{ id: string; terminalId: string }[]>`
    SELECT id, "terminalId" FROM "PosCashierSession"
    WHERE id = ${sessionId} AND status = 'ACTIVE' FOR SHARE`;
  return turno ?? null;
}

/**
 * El gerente registra lo que la caja anotó sin conexión: son las mismas devoluciones, con su llave; no se crean otras y
 * repetirlo no cambia nada. Devuelve cuántas registró.
 */
export async function registrarPendientes(
  tx: Prisma.TransactionClient,
  organizationId: string,
  clientSaleId: string,
  userId: string,
  motivo: string | null
) {
  const pendientes = await tx.posDevolucion.findMany({
    where: { organizationId, clientSaleId, porRegistrar: true },
    select: {
      id: true,
      llave: true,
      monto: true,
      motivo: true,
      sessionId: true,
      delCajon: true,
      terminalId: true,
      userId: true,
      createdAt: true,
    },
  });
  if (!pendientes.length) return 0;
  for (const d of pendientes) {
    // Lo que quedó fuera de turno porque el que cobró ya había cerrado: con el PIN, sale del turno en que se devolvió,
    // si sigue abierto.
    const turno =
      !d.sessionId && Number(d.delCajon) > 0 && d.terminalId
        ? await turnoAbiertoDe(tx, d.terminalId, d.userId)
        : null;
    await tx.posDevolucion.update({
      where: { id: d.id },
      data: {
        porRegistrar: false,
        motivo: d.motivo ?? motivo,
        ...(turno && turno.startedAt <= d.createdAt ? { sessionId: turno.id } : {}),
      },
    });
  }
  await tx.auditEvent.create({
    data: {
      organizationId,
      userId,
      action: DEVOLUCION_REGISTRADA,
      entityType: VENTA_PENDIENTE,
      entityId: clientSaleId,
      metadata: {
        llaves: pendientes.map((d) => d.llave),
        monto: pendientes.reduce((s, d) => s + Number(d.monto ?? 0), 0),
        motivo,
      },
    },
  });
  return pendientes.length;
}

/** La venta como la ven la caja y las apps. */
export function vistaDeVenta(leida: VentaLeida & { venta: PosVenta }) {
  const { venta, orden, devoluciones } = leida;
  const cuenta = cuentaDe(leida);
  const estado = estadoDe(leida, cuenta);
  const ultima = devoluciones[devoluciones.length - 1];
  const reparto = repartoDeVenta(leida, cuenta);
  const falta = porDevolverPorForma(cuenta, reparto, devoluciones);
  const pesos = (c: number | null) => (c == null ? null : enPesos(c));
  return {
    clientSaleId: venta.clientSaleId,
    estado,
    // `null` = nadie sabe cuánto se cobró: «monto por confirmar».
    monto:
      cuenta.asentado != null
        ? enPesos(cuenta.asentado)
        : venta.monto == null
          ? null
          : Number(venta.monto),
    porDevolver: cuenta.porDevolver == null ? null : enPesos(cuenta.porDevolver),
    devuelto: enPesos(cuenta.devuelto),
    // Ya salió del cajón o de la terminal y falta que el gerente lo registre.
    porRegistrar: enPesos(cuenta.porRegistrar),
    sinCobro: venta.sinCobro,
    moneda: venta.moneda,
    forma: venta.forma,
    referencia: venta.referencia,
    sinReferenciaMotivo: venta.sinReferenciaMotivo,
    motivo: venta.motivo,
    repartoConocido: reparto.conocido,
    reparto: reparto.conocido
      ? {
          efectivo: pesos(reparto.efectivo),
          tarjeta: pesos(reparto.tarjeta),
          referenciaTarjeta: venta.forma === 'CASH' ? null : venta.referencia,
          porDevolverEfectivo: pesos(falta.efectivo),
          porDevolverTarjeta: pesos(falta.tarjeta),
        }
      : null,
    devolucionReferencia: ultima?.referencia ?? null,
    devolucionMotivo: ultima?.motivo ?? null,
    terminalId: venta.terminalId,
    sessionId: venta.sessionId,
    cashierId: venta.cashierId,
    orderPublicId: orden?.publicId ?? null,
    creada: venta.createdAt,
    actualizada: venta.updatedAt,
    resueltoEn: estado === 'DEVUELTA' ? (ultima?.createdAt ?? venta.cerradaEn) : null,
  };
}

export type VistaDeVenta = ReturnType<typeof vistaDeVenta>;
