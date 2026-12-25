// Lógica pura de la pantalla de Órdenes (sin React ni imports cruzados: se prueba con `node --test`).
import { lista, numero, plural, rec, texto } from '../../_listas/leer.ts';

// ------------------------------------------------------------------ cancelada con el dinero devuelto

/** Lo manda el API (`devolucion`) solo en una orden cancelada cuyo dinero ya volvió. */
export type Devolucion = { monto: number; moneda: string; fecha: string; por: string | null };

export function leerDevolucion(raw: unknown): Devolucion | null {
  const r = rec(raw);
  const monto = numero(r.monto);
  const fecha = texto(r.fecha);
  if (monto == null || !fecha) return null;
  return { monto, moneda: (texto(r.moneda) ?? 'MXN').toUpperCase(), fecha, por: texto(r.por) };
}

/** Cómo se lee esa orden, en vez de «Cancelada». */
export const DEVUELTA = {
  label: 'Cancelada · dinero devuelto',
  tone: 'neutral' as const,
  hint: 'Se cobró sin emitir boletos y ya se devolvió.',
};

export function fraseDevolucion(monto: string, fecha: string, por: string | null): string {
  return `Devueltos ${monto} el ${fecha}${por ? ` por ${por}` : ''}.`;
}

// ------------------------------------------------------------------ filas de la lista

export type Fila = {
  id: string;
  publicId: string;
  status: string;
  channel: string;
  /** Pesos; la API guarda `totalAmount` o, en el listado, `expectedAmount`. */
  total: number;
  currency: string;
  buyerName: string | null;
  buyerEmail: string | null;
  createdAt: string | null;
  eventId: string | null;
  eventTitle: string;
  devolucion: Devolucion | null;
};

export function leerFila(raw: unknown): Fila | null {
  const r = rec(raw);
  const id = texto(r.id);
  if (!id) return null;
  const evento = rec(r.event);
  return {
    id,
    publicId: texto(r.publicId) ?? id,
    status: texto(r.status) ?? '—',
    channel: texto(r.channel) ?? '—',
    total: numero(r.totalAmount) ?? numero(r.expectedAmount) ?? 0,
    currency: (texto(r.currency) ?? texto(r.expectedCurrency) ?? 'MXN').toUpperCase(),
    buyerName: texto(r.buyerName),
    buyerEmail: texto(r.buyerEmail),
    createdAt: texto(r.createdAt),
    eventId: texto(evento.id),
    eventTitle: texto(evento.title) ?? 'Sin evento',
    devolucion: leerDevolucion(r.devolucion),
  };
}

export type Pagina = {
  filas: Fila[];
  /** Total que reporta la API; hoy `GET /admin/orders` no lo manda. */
  total: number | null;
  siguiente: string | null;
  hayMas: boolean;
};

export function leerPagina(payload: unknown): Pagina {
  const caja = rec(payload);
  const siguiente = texto(caja.nextCursor);
  return {
    filas: lista(payload).flatMap((x) => {
      const f = leerFila(x);
      return f ? [f] : [];
    }),
    total: numero(caja.total) ?? numero(caja.totalCount) ?? numero(caja.count),
    siguiente,
    hayMas: caja.hasMore === true || siguiente != null,
  };
}

export type Clave = 'fecha' | 'evento' | 'comprador' | 'total';
export type Sentido = 'asc' | 'desc';

const textoDe = (f: Fila) => (f.buyerName || f.buyerEmail || '').toLowerCase();

/** Orden de la lista en pantalla. `fecha` descendente es el de la API: no se reordena. */
export function ordenar(filas: readonly Fila[], clave: Clave, sentido: Sentido): Fila[] {
  const factor = sentido === 'asc' ? 1 : -1;
  const valor = (f: Fila): string | number => {
    if (clave === 'fecha') return f.createdAt ? Date.parse(f.createdAt) : 0;
    if (clave === 'evento') return f.eventTitle.toLowerCase();
    if (clave === 'comprador') return textoDe(f);
    return f.total;
  };
  return filas
    .map((f, i) => ({ f, i }))
    .sort((a, b) => {
      const x = valor(a.f);
      const y = valor(b.f);
      const c =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'es');
      return c !== 0 ? c * factor : a.i - b.i;
    })
    .map((p) => p.f);
}

/** Los clics en un encabezado dan vueltas: nuevo → ascendente → descendente → sin orden. */
export function siguienteOrden(
  actual: { clave: Clave; sentido: Sentido } | null,
  clave: Clave
): { clave: Clave; sentido: Sentido } | null {
  if (!actual || actual.clave !== clave)
    return { clave, sentido: clave === 'total' ? 'desc' : 'asc' };
  const primero: Sentido = clave === 'total' ? 'desc' : 'asc';
  if (actual.sentido === primero) return { clave, sentido: primero === 'asc' ? 'desc' : 'asc' };
  return null;
}

// ------------------------------------------------------------------ por atender

export type Pendientes = {
  refundRequests: number;
  paidNotIssued: number;
  disputes: number;
  stuckPayments: number;
  total: number;
};

export function leerPendientes(payload: unknown): Pendientes | null {
  const r = rec(payload);
  const claves = ['refundRequests', 'paidNotIssued', 'disputes', 'stuckPayments'] as const;
  if (!claves.some((k) => numero(r[k]) != null)) return null;
  const n = (k: (typeof claves)[number]) => Math.max(0, Math.trunc(numero(r[k]) ?? 0));
  const p = {
    refundRequests: n('refundRequests'),
    paidNotIssued: n('paidNotIssued'),
    disputes: n('disputes'),
    stuckPayments: n('stuckPayments'),
  };
  return { ...p, total: p.refundRequests + p.paidNotIssued + p.disputes + p.stuckPayments };
}

/** «3 reembolsos · 1 sin boletos · 2 pagos atorados»: solo lo que no es cero. */
export function desglosePendientes(p: Pendientes): string {
  const partes: string[] = [];
  if (p.refundRequests > 0) partes.push(plural(p.refundRequests, 'reembolso'));
  if (p.paidNotIssued > 0) partes.push(`${p.paidNotIssued.toLocaleString('es-MX')} sin boletos`);
  if (p.stuckPayments > 0) partes.push(plural(p.stuckPayments, 'pago atorado', 'pagos atorados'));
  if (p.disputes > 0) partes.push(plural(p.disputes, 'disputa'));
  return partes.join(' · ');
}

/** Cuando el servicio de contadores no responde se cuenta con las listas de órdenes en estado de acción. */
export function pendientesDeListas(sinBoletos: number, fallidas: number): Pendientes {
  return {
    refundRequests: 0,
    paidNotIssued: sinBoletos,
    disputes: 0,
    stuckPayments: fallidas,
    total: sinBoletos + fallidas,
  };
}

// ------------------------------------------------------------------ estados

export type TonoV4 = 'ok' | 'warn' | 'bad' | 'muted';

/** Tono del modelo de órdenes (`orderStatusMeta`) a tono del sistema V4. */
export function tonoV4(tono: string): TonoV4 {
  if (tono === 'ok') return 'ok';
  if (tono === 'pending' || tono === 'attention') return 'warn';
  if (tono === 'danger') return 'bad';
  return 'muted';
}

// ------------------------------------------------------------------ detalle de una orden

export type Boleto = {
  id: string;
  codigo: string;
  status: string;
  seccion: string | null;
  fila: string | null;
  asiento: string | null;
};

export type Reembolso = {
  id: string;
  status: string;
  amount: number;
  requestedAt: string | null;
  processedAt: string | null;
};

export type Detalle = {
  id: string;
  publicId: string;
  status: string;
  channel: string;
  currency: string;
  buyerName: string | null;
  buyerEmail: string | null;
  createdAt: string | null;
  completedAt: string | null;
  refundedAt: string | null;
  eventId: string | null;
  eventTitle: string;
  subtotal: number | null;
  fees: number | null;
  descuento: number | null;
  iva: number | null;
  total: number;
  pago: {
    status: string | null;
    gateway: string | null;
    amount: number | null;
    currency: string | null;
    createdAt: string | null;
    processedAt: string | null;
  } | null;
  boletos: Boleto[];
  reembolsos: Reembolso[];
  devolucion: Devolucion | null;
};

export function leerDetalle(payload: unknown): Detalle | null {
  const r = rec(payload);
  const id = texto(r.id);
  if (!id) return null;
  const evento = rec(r.event);
  const pago = r.payment ? rec(r.payment) : null;
  const boletos = lista(r.items).flatMap((it) =>
    lista(rec(it).tickets).flatMap((t) => {
      const x = rec(t);
      const tid = texto(x.id);
      return tid
        ? [
            {
              id: tid,
              codigo: texto(x.code) ?? tid,
              status: texto(x.status) ?? '—',
              seccion: texto(x.section),
              fila: texto(x.row),
              asiento: texto(x.seatNumber),
            },
          ]
        : [];
    })
  );
  return {
    id,
    publicId: texto(r.publicId) ?? id,
    status: texto(r.status) ?? '—',
    channel: texto(r.channel) ?? '—',
    currency: (texto(r.currency) ?? 'MXN').toUpperCase(),
    buyerName: texto(r.buyerName),
    buyerEmail: texto(r.buyerEmail),
    createdAt: texto(r.createdAt),
    completedAt: texto(r.completedAt),
    refundedAt: texto(r.refundedAt),
    eventId: texto(evento.id),
    eventTitle: texto(evento.title) ?? 'Sin evento',
    subtotal: numero(r.subtotal),
    fees: numero(r.fees),
    descuento: numero(r.discountAmount),
    iva: numero(r.taxAmount),
    total: numero(r.totalAmount) ?? 0,
    pago: pago
      ? {
          status: texto(pago.status),
          gateway: texto(pago.gateway),
          amount: numero(pago.amount),
          currency: texto(pago.currency),
          createdAt: texto(pago.createdAt),
          processedAt: texto(pago.processedAt),
        }
      : null,
    boletos,
    devolucion: leerDevolucion(r.devolucion),
    reembolsos: lista(r.refunds).flatMap((x) => {
      const q = rec(x);
      const rid = texto(q.id);
      return rid
        ? [
            {
              id: rid,
              status: texto(q.status) ?? '—',
              amount: numero(q.amount) ?? 0,
              requestedAt: texto(q.requestedAt),
              processedAt: texto(q.processedAt),
            },
          ]
        : [];
    }),
  };
}

const EMITIDOS = new Set(['VALID', 'ISSUED', 'SOLD', 'USED', 'TRANSFERRED', 'SCANNED']);

export function boletosEmitidos(d: Detalle): number {
  return d.boletos.filter((b) => EMITIDOS.has(b.status)).length;
}

/** «Fila F · asiento 11» o la sección sola cuando es entrada general. */
export function etiquetaBoleto(b: Boleto): { seccion: string; lugar: string } {
  const lugar = [b.fila ? `Fila ${b.fila}` : null, b.asiento ? `asiento ${b.asiento}` : null]
    .filter(Boolean)
    .join(' · ');
  return { seccion: b.seccion ?? 'Entrada general', lugar };
}

export type LineaDinero = { etiqueta: string; monto: number };

/**
 * Renglones del desglose. Las órdenes anteriores al 19-12-2026 podían traer el IVA dentro del total con
 * `taxAmount` en 0: se muestra lo que cierra la cuenta para que la suma cuadre (misma regla del detalle completo).
 */
export function lineasDinero(d: Detalle): LineaDinero[] {
  const sub = d.subtotal ?? 0;
  const cargos = d.fees ?? 0;
  const desc = d.descuento ?? 0;
  const ivaGuardado = d.iva ?? 0;
  const hueco = d.total - (sub + cargos - desc + ivaGuardado);
  const iva = ivaGuardado + (hueco > 0.009 ? hueco : 0);
  const out: LineaDinero[] = [];
  if (d.subtotal != null) out.push({ etiqueta: 'Subtotal', monto: sub });
  if (d.fees != null) out.push({ etiqueta: 'Cargos por servicio', monto: cargos });
  if (desc > 0) out.push({ etiqueta: 'Descuento', monto: -desc });
  if (iva > 0.009) out.push({ etiqueta: 'IVA', monto: iva });
  return out;
}

/** Lo realmente liquidado: lo que dice la pasarela o, sin pago, nada. */
export function cobrado(d: Detalle): number | null {
  return d.pago?.amount ?? null;
}

export function devuelto(d: Detalle): number {
  return d.reembolsos.filter((r) => r.status === 'COMPLETED').reduce((s, r) => s + r.amount, 0);
}

export function reembolsosAbiertos(d: Detalle): Reembolso[] {
  return d.reembolsos.filter((r) => r.status === 'PENDING' || r.status === 'DISPUTED');
}

/** Lo que todavía se puede devolver: lo cobrado menos lo devuelto y lo que está por cerrar (como lo cuenta la API). */
export function restanteReembolsable(d: Detalle): number {
  const abierto = reembolsosAbiertos(d).reduce((s, r) => s + r.amount, 0);
  return Math.max((cobrado(d) ?? d.total) - devuelto(d) - abierto, 0);
}

export const ESTADOS_REEMBOLSABLES = new Set(['COMPLETED', 'PARTIALLY_REFUNDED', 'PENDING_REFUND']);

/** Revisa el monto antes de pedir la confirmación: un dato inválido se dice aquí y no tras confirmar. */
export function problemaReembolso(
  escrito: string,
  restante: number,
  dinero: (n: number) => string
): string | null {
  const limpio = escrito.replace(/[$,\s]/g, '');
  const monto = limpio ? Number(limpio) : undefined;
  if (monto !== undefined && (!Number.isFinite(monto) || monto <= 0)) {
    return 'El monto a reembolsar debe ser un número mayor que cero.';
  }
  if (restante <= 0.009) return 'Ya no queda nada por devolver en esta orden.';
  if (monto !== undefined && monto - restante > 0.009) {
    return `Se pidió devolver ${dinero(monto)} y solo quedan ${dinero(restante)} por devolver de esta orden.`;
  }
  return null;
}

/** Monto que se manda a la API: vacío significa «todo lo que queda». */
export function montoDeReembolso(escrito: string): number | undefined {
  const limpio = escrito.replace(/[$,\s]/g, '');
  return limpio ? Number(limpio) : undefined;
}
