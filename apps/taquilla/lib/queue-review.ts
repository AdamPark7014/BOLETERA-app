/**
 * La cola de ventas sin señal: estados, calendario de reintentos, «Por revisar» y cuándo el Corte puede cerrar el turno.
 *
 * Una venta guardada sin red ya está cobrada al cliente: nunca se descarta ni se reenvía con otra clave. Vive en uno de tres
 * estados (misma lógica que Android, ver `TaquillaCola.kt`):
 *  - EN_CAMINO: espera señal o respuesta; se reenvía sola.
 *  - EN_PROCESO: el servidor contestó `ORDER_PENDING`; se reenvía SOLO con la misma clave a 15 s, 30 s, 1 min, 2 min y luego
 *    cada 5 min. No se rechaza, no se devuelve nada y nunca se «resuelve a mano».
 *  - POR_REVISAR: el servidor la rechazó (por devolver, fallida, total cambiado…); no se reintenta sola, solo el cajero la
 *    resuelve. Se guarda el motivo ESTRUCTURADO (el cuerpo del 409) para pintarlo tras recargar la página.
 *
 * Todo aquí es puro: se prueba con `node --test --experimental-strip-types` (los helpers de `@boletera/shared` se piden a
 * quien llama; aquí solo `import type`).
 */
import type { SaleSnapshot, SaleTender } from '@boletera/shared';
import type { EnvioDeCola } from './sync-result.ts';
import { reenvioConTotalNuevo, type IntentoCobro, type TotalConfirmado } from './sale-conflict.ts';

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function num(value: unknown): number | undefined {
  const n = typeof value === 'string' && value.trim() ? Number(value) : (value as number);
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

// ---------------------------------------------------------------------------
// La venta de la cola
// ---------------------------------------------------------------------------

/** Por qué el servidor no registró la venta, con las mismas llaves del API (`checkoutConflictFromBody` lo lee tal cual). */
export interface RevisionDeVenta {
  code?: string;
  message: string;
  publicId?: string;
  refundAmount?: number;
  expectedTotal?: number;
  total?: number;
  currency?: string;
  paymentMethod?: string;
  markedAt: string;
}

/** El servidor dijo `ORDER_PENDING`: lleva la cuenta para el calendario y para el cierre con supervisor. */
export interface EnProceso {
  /** La primera vez que el servidor la dijo en proceso. */
  since: string;
  /** Reenvíos hechos desde entonces (también cuentan los que fallaron por red o 5xx). */
  retries: number;
  publicId?: string;
  expiresAt?: string;
}

/** Una fila de la cola local (IndexedDB). Los campos de seguimiento son aditivos: una venta vieja no los trae. */
export interface VentaEnCola {
  id: string;
  payload: unknown;
  createdAt: string;
  /** Envíos que llegaron a intentarse. */
  attempts?: number;
  lastAttemptAt?: string;
  revision?: RevisionDeVenta;
  pending?: EnProceso;
  /** Lo último que falló sin que el servidor la rechazara (sin red, 5xx…), para decírselo al cajero. */
  sendError?: string;
  /** Un supervisor cerró el turno con esta venta aún en proceso: sigue en la lista, ya no bloquea. */
  supervisorClosedAt?: string;
  /** Otros cajeros que ya la reportaron en su corte: a ellos no los detiene más; a quien la vendió, sí. */
  avisadaEn?: string[];
}

/** El servidor dice que ya se resolvió: no se va a registrar. Solo falta quitarla de la lista. */
export function yaResuelta(v: Pick<VentaEnCola, 'revision'>): boolean {
  return v.revision?.code === 'SALE_ALREADY_RESOLVED';
}

/** ¿Esta venta todavía tiene que salir en el corte de este cajero? */
export function cuentaParaElCorte(v: VentaEnCola, cajeroId?: string | null): boolean {
  if (v.supervisorClosedAt || yaResuelta(v)) return false;
  return !(cajeroId && v.avisadaEn?.includes(cajeroId));
}

export type EstadoDeVenta = 'EN_CAMINO' | 'EN_PROCESO' | 'POR_REVISAR';

export function estadoDeVenta(v: Pick<VentaEnCola, 'revision' | 'pending'>): EstadoDeVenta {
  if (v.revision) return 'POR_REVISAR';
  if (v.pending) return 'EN_PROCESO';
  return 'EN_CAMINO';
}

/** El motivo estructurado que dejó el rechazo (`body` de la falla de `offline/sync`). */
export function revisionDeCuerpo(
  body: Record<string, unknown>,
  message: string,
  nowIso: string
): RevisionDeVenta {
  const r: RevisionDeVenta = { message: str(body.message) ?? message, markedAt: nowIso };
  const code = str(body.code);
  if (code) r.code = code;
  const publicId = str(body.publicId);
  if (publicId) r.publicId = publicId;
  for (const k of ['refundAmount', 'expectedTotal', 'total'] as const) {
    const n = num(body[k]);
    if (n != null) r[k] = n;
  }
  const currency = str(body.currency);
  if (currency) r.currency = currency;
  const paymentMethod = str(body.paymentMethod);
  if (paymentMethod) r.paymentMethod = paymentMethod;
  return r;
}

/** «En proceso»: conserva desde cuándo y cuenta este reenvío si ya estaba en proceso. */
export function enProcesoDeCuerpo(
  prev: EnProceso | undefined,
  body: Record<string, unknown>,
  nowIso: string
): EnProceso {
  const publicId = str(body.publicId) ?? prev?.publicId;
  const expiresAt = str(body.expiresAt) ?? prev?.expiresAt;
  return {
    since: prev?.since ?? nowIso,
    retries: prev ? prev.retries + 1 : 0,
    ...(publicId ? { publicId } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

/**
 * La fila tras un envío (null = subió: se borra de la cola). Cada envío cuenta un intento. Un rechazo reemplaza el motivo
 * anterior; «en proceso» quita el motivo; «sin respuesta» no cambia el estado y solo anota qué falló.
 */
export function aplicarEnvio(
  v: VentaEnCola,
  envio: EnvioDeCola,
  nowIso: string
): VentaEnCola | null {
  if (envio.kind === 'SUBIDA') return null;
  const base: VentaEnCola = { ...v, attempts: (v.attempts ?? 0) + 1, lastAttemptAt: nowIso };
  delete base.sendError;
  switch (envio.kind) {
    case 'EN_PROCESO': {
      delete base.revision;
      return { ...base, pending: enProcesoDeCuerpo(v.pending, envio.body, nowIso) };
    }
    case 'RECHAZADA': {
      delete base.pending;
      return { ...base, revision: revisionDeCuerpo(envio.body, envio.message, nowIso) };
    }
    case 'SIN_RESPUESTA': {
      const next: VentaEnCola = { ...base, sendError: envio.message };
      // Una venta en proceso que falla por red también cuenta como reintento: espera su turno.
      if (v.pending) next.pending = { ...v.pending, retries: v.pending.retries + 1 };
      return next;
    }
  }
}

// ---------------------------------------------------------------------------
// Calendario de reintentos
// ---------------------------------------------------------------------------

/** Espera antes de cada reenvío de una venta en proceso: 15 s, 30 s, 1 min, 2 min y luego cada 5 min. */
export const REINTENTOS_MS = [15_000, 30_000, 60_000, 120_000] as const;
export const REINTENTO_FIJO_MS = 300_000;
/** «Reintentar ahora» respeta este mínimo entre envíos de la misma venta. */
export const REINTENTO_MANUAL_MIN_MS = 5_000;
/** Una venta en proceso más de 15 min y con al menos 3 reintentos deja cerrar el turno con un supervisor. */
export const SUPERVISOR_EN_PROCESO_MS = 15 * 60_000;
export const SUPERVISOR_MIN_REINTENTOS = 3;

/** Espera tras `hechos` reenvíos ya hechos (0 → 15 s, 1 → 30 s, 2 → 1 min, 3 → 2 min, 4 o más → 5 min). */
export function esperaTrasReintentos(hechos: number): number {
  const i = Math.max(0, Math.floor(hechos));
  return REINTENTOS_MS[i] ?? REINTENTO_FIJO_MS;
}

function ms(iso: string | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/**
 * ¿Le toca reenviarse ahora?
 *  - Por revisar: nunca sola.
 *  - En proceso: solo en su calendario (`forzar` no lo adelanta: vuelve la red y el servidor sigue con ella).
 *  - En camino: sin intentos, de inmediato; con `forzar` (arranque, vuelve la red) también; si no, por el mismo calendario.
 */
export function tocaReenviar(
  v: Pick<VentaEnCola, 'revision' | 'pending' | 'attempts' | 'lastAttemptAt'>,
  nowMs: number,
  forzar: boolean
): boolean {
  const estado = estadoDeVenta(v);
  if (estado === 'POR_REVISAR') return false;
  const last = ms(v.lastAttemptAt);
  if (estado === 'EN_PROCESO') {
    if (last == null) return true;
    return nowMs >= last + esperaTrasReintentos(v.pending?.retries ?? 0);
  }
  const attempts = v.attempts ?? 0;
  if (attempts === 0 || forzar || last == null) return true;
  return nowMs >= last + esperaTrasReintentos(attempts - 1);
}

/** «Reintentar ahora»: no antes de 5 s del último envío de esa venta. */
export function puedeReintentarAhora(
  v: Pick<VentaEnCola, 'lastAttemptAt'>,
  nowMs: number
): boolean {
  const last = ms(v.lastAttemptAt);
  return last == null || nowMs - last >= REINTENTO_MANUAL_MIN_MS;
}

/** ¿Esta venta en proceso ya justifica cerrar el turno con un supervisor? Más de 15 min y al menos 3 reintentos. */
export function puedeCerrarConSupervisor(pending: EnProceso | undefined, nowMs: number): boolean {
  if (!pending) return false;
  const since = ms(pending.since);
  return (
    since != null &&
    nowMs - since > SUPERVISOR_EN_PROCESO_MS &&
    pending.retries >= SUPERVISOR_MIN_REINTENTOS
  );
}

// ---------------------------------------------------------------------------
// Cierre del turno
// ---------------------------------------------------------------------------

export interface BloqueoDeCierre {
  /** LIBRE: nada en la cola. BLOQUEADO: no se puede cerrar. SUPERVISOR: solo ventas en proceso muy atoradas. */
  kind: 'LIBRE' | 'BLOQUEADO' | 'SUPERVISOR';
  porRevisar: number;
  porEnviar: number;
  /** En proceso que todavía no justifican cerrar con supervisor. */
  enProceso: number;
  /** En proceso que sí: más de 15 min y al menos 3 reintentos. */
  atascadas: number;
  /** Los `id` de las atascadas: lo que el supervisor deja «cerrado con supervisor». */
  idsAtascadas: string[];
}

/**
 * El Corte no cierra con ventas por revisar, por enviar ni en proceso. Salvo las que llevan más de 15 min en proceso con al
 * menos 3 reintentos: esas piden un supervisor. Las que un supervisor ya dejó así en un cierre anterior no vuelven a bloquear.
 */
export function bloqueoDeCierre(
  ventas: VentaEnCola[],
  nowMs: number,
  cajeroId?: string | null
): BloqueoDeCierre {
  const b: BloqueoDeCierre = {
    kind: 'LIBRE',
    porRevisar: 0,
    porEnviar: 0,
    enProceso: 0,
    atascadas: 0,
    idsAtascadas: [],
  };
  for (const v of ventas) {
    if (!cuentaParaElCorte(v, cajeroId)) continue;
    const estado = estadoDeVenta(v);
    if (estado === 'POR_REVISAR') b.porRevisar += 1;
    else if (estado === 'EN_CAMINO') b.porEnviar += 1;
    else if (puedeCerrarConSupervisor(v.pending, nowMs)) {
      b.atascadas += 1;
      b.idsAtascadas.push(v.id);
    } else b.enProceso += 1;
  }
  if (b.porRevisar || b.porEnviar || b.enProceso) b.kind = 'BLOQUEADO';
  else if (b.atascadas) b.kind = 'SUPERVISOR';
  return b;
}

/** Los mismos textos de Android (`VentaSinSenal`): una venta por revisar o por enviar no deja cerrar el turno. */
export function textoNoCerrarPorRevisar(n: number): string {
  return n === 1
    ? 'Hay 1 venta por revisar. Resuélvela aquí antes de cerrar el turno.'
    : `Hay ${n} ventas por revisar. Resuélvelas aquí antes de cerrar el turno.`;
}

export function textoNoCerrarPorEnviar(n: number): string {
  return n === 1
    ? 'Hay 1 venta sin enviar. Espera a que se envíe antes de cerrar el turno.'
    : `Hay ${n} ventas sin enviar. Espera a que se envíen antes de cerrar el turno.`;
}

export function textoNoCerrarEnProceso(n: number): string {
  return n === 1
    ? 'Hay 1 venta en proceso. Espera a que se resuelva antes de cerrar el turno.'
    : `Hay ${n} ventas en proceso. Espera a que se resuelvan antes de cerrar el turno.`;
}

export function textoCerrarConSupervisor(n: number): string {
  return n === 1
    ? '1 venta sigue en proceso hace más de 15 minutos. Un supervisor puede cerrar el turno con su PIN: la venta queda por revisar con su folio.'
    : `${n} ventas siguen en proceso hace más de 15 minutos. Un supervisor puede cerrar el turno con su PIN: las ventas quedan por revisar con su folio.`;
}

/** Las líneas que explican por qué «Cerrar corte» está apagado (o pide supervisor). Vacío si se puede cerrar. */
export function textosDeBloqueo(b: BloqueoDeCierre): string[] {
  const lines: string[] = [];
  if (b.porRevisar) lines.push(textoNoCerrarPorRevisar(b.porRevisar));
  if (b.porEnviar) lines.push(textoNoCerrarPorEnviar(b.porEnviar));
  if (b.enProceso) lines.push(textoNoCerrarEnProceso(b.enProceso));
  if (b.kind === 'SUPERVISOR') lines.push(textoCerrarConSupervisor(b.atascadas));
  return lines;
}

// ---------------------------------------------------------------------------
// Lo que se lee de la venta guardada
// ---------------------------------------------------------------------------

/** El `checkoutData` de la venta guardada, o `{}`. */
export function checkoutDeVenta(payload: unknown): Record<string, unknown> {
  const co =
    payload && typeof payload === 'object'
      ? (payload as { checkoutData?: unknown }).checkoutData
      : null;
  return co && typeof co === 'object' ? (co as Record<string, unknown>) : {};
}

/** Cómo pagó el cliente: con partes de pago, mixto; si no, tarjeta o efectivo. */
export function tenderDePayload(payload: unknown): SaleTender {
  const co = checkoutDeVenta(payload);
  if (Array.isArray(co.paymentParts) && co.paymentParts.length > 0) return 'MIXED';
  return str(co.paymentMethod)?.toUpperCase() === 'CARD' ? 'CARD' : 'CASH';
}

/** Nombre o correo del comprador; «Sin nombre» si la venta no lo trae. */
export function clienteDePayload(payload: unknown): string {
  const co = checkoutDeVenta(payload);
  return str(co.buyerName) ?? str(co.buyerEmail) ?? 'Sin nombre';
}

export function boletosDePayload(payload: unknown): number {
  const co = checkoutDeVenta(payload);
  if (Array.isArray(co.seatIds) && co.seatIds.length) return co.seatIds.length;
  const q = num(co.quantity);
  return q != null && q > 0 ? Math.floor(q) : 0;
}

/** El monto de la venta: el total que el cajero vio; una venta vieja sin él usa la cifra del servidor, si la dio. */
export function montoDeVenta(v: Pick<VentaEnCola, 'payload' | 'revision'>): number | null {
  const expected = num(checkoutDeVenta(v.payload).expectedTotal);
  if (expected != null && expected > 0) return round2(expected);
  const fromServer = v.revision?.total ?? v.revision?.refundAmount;
  return fromServer != null && fromServer > 0 ? round2(fromServer) : null;
}

/** HH:mm de 24 horas en la hora de Ciudad de México (la de la taquilla). */
export function hora24(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'America/Mexico_City',
  }).format(new Date(t));
}

/** Lo que `@boletera/shared` necesita saber de la venta para repartir y reenviar. */
export function snapshotDePayload(payload: unknown): SaleSnapshot {
  const co = checkoutDeVenta(payload);
  const tender = tenderDePayload(payload);
  const expectedTotal = round2(num(co.expectedTotal) ?? 0);
  const cashReceived = num(co.cashReceived);
  let cardAmount: number | undefined;
  if (tender === 'CARD') cardAmount = expectedTotal;
  if (tender === 'MIXED' && Array.isArray(co.paymentParts)) {
    cardAmount = round2(
      (co.paymentParts as Array<{ method?: unknown; amount?: unknown }>)
        .filter((p) => p.method === 'CARD')
        .reduce((sum, p) => sum + (num(p.amount) ?? 0), 0)
    );
  }
  return {
    tender,
    expectedTotal,
    ...(cardAmount != null ? { cardAmount } : {}),
    ...(cashReceived != null ? { cashReceived } : {}),
  };
}

function intentoDePayload(payload: unknown, clientSaleId: string): IntentoCobro {
  const co = checkoutDeVenta(payload);
  const received = num(co.cashReceived);
  return {
    clientSaleId,
    sale: snapshotDePayload(payload),
    paymentParts: Array.isArray(co.paymentParts)
      ? (co.paymentParts as IntentoCobro['paymentParts'])
      : undefined,
    cash: received != null ? { received, change: num(co.changeGiven) ?? 0 } : null,
  };
}

/**
 * La misma venta con el total nuevo ya confirmado con el cliente: `expectedTotal` = el total que pide el servidor, en mixto
 * el efectivo sube y la tarjeta queda igual, y si la venta guardaba el efectivo recibido, este sube y el cambio se recalcula.
 * La `clientSaleId` no cambia: es la misma venta, no una nueva.
 */
export function payloadConTotalConfirmado<P>(payload: P, confirmado: TotalConfirmado): P {
  const clientSaleId = str((payload as { clientSaleId?: unknown })?.clientSaleId) ?? '';
  const co = checkoutDeVenta(payload);
  const next = reenvioConTotalNuevo(intentoDePayload(payload, clientSaleId), confirmado);
  const checkoutData: Record<string, unknown> = { ...co, expectedTotal: next.sale.expectedTotal };
  if (next.paymentParts) checkoutData.paymentParts = next.paymentParts;
  if (num(co.cashReceived) != null && next.cash) {
    checkoutData.cashReceived = next.cash.received;
    checkoutData.changeGiven = next.cash.change;
  }
  return { ...(payload as object), checkoutData } as P;
}

// ---------------------------------------------------------------------------
// La lista «Por revisar» y lo que se reporta al cerrar el corte
// ---------------------------------------------------------------------------

/** Lo que la caja apunta de la venta para reconocerla después (no viaja en la venta al servidor). */
export interface DetalleDeVenta {
  evento?: string;
  zona?: string;
  lugares?: string[];
}

/** «2 boletos · VIP · Fila A 12, Fila A 13 · Noche de gala». */
export function detalleDeVenta(payload: unknown): string {
  const d = ((payload as { detalle?: DetalleDeVenta } | null)?.detalle ?? {}) as DetalleDeVenta;
  const n = boletosDePayload(payload);
  return [
    n ? (n === 1 ? '1 boleto' : `${n} boletos`) : '',
    str(d.zona),
    Array.isArray(d.lugares) ? d.lugares.filter((l) => str(l)).join(', ') : '',
    str(d.evento),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * La venta la hizo otra persona en esta caja: se queda guardada y la sube ella al entrar (el servidor no deja registrar
 * en un turno ajeno, y mandarla con otra sesión la marcaba «por revisar» sin motivo real).
 */
export function esDeOtroCajero(payload: unknown, cajeroId: string | null | undefined): boolean {
  const de = str(checkoutDeVenta(payload).cashierId);
  return Boolean(de && cajeroId && de !== cajeroId);
}

/** Por qué no está registrada, en palabras de ventanilla (algunos textos del servidor vienen en inglés y con ids). */
export function motivoEnPalabras(
  v: Pick<VentaEnCola, 'revision' | 'pending' | 'sendError'>
): string {
  if (v.pending) return 'El servidor todavía la está procesando.';
  const r = v.revision;
  if (!r) {
    return v.sendError ? 'Todavía no hay respuesta del servidor.' : 'Espera a que vuelva la red.';
  }
  if (r.code === 'SETTLEMENT_REFUND_REQUIRED') return 'No se pudieron emitir los boletos.';
  if (r.code === 'ORDER_TOTAL_CHANGED') return 'El precio cambió desde que se cobró.';
  if (r.code === 'ORDER_FAILED') return 'La venta falló en el servidor.';
  if (/not available/i.test(r.message)) {
    return 'El lugar ya no está disponible: otro lo apartó o lo compró.';
  }
  if (/only \d+ of \d+ tickets|not enough tickets/i.test(r.message)) {
    return 'Ya no quedan boletos suficientes en esa zona.';
  }
  const enEspanol = /[áéíóúñ¿]|\b(el|la|los|las|del|turno|caja|venta)\b/i.test(r.message);
  return enEspanol ? r.message : 'El servidor no aceptó la venta.';
}

/**
 * Efectivo cobrado que el servidor aún no tiene: está en el cajón y no entra en «Esperado en caja». Solo el de quien
 * cierra: lo que vendió otra persona se apartó (o se debe apartar) con su turno, no con este.
 */
export function efectivoSinRegistrar(ventas: VentaEnCola[], cajeroId?: string | null): number {
  const suma = ventas
    .filter((v) => cuentaParaElCorte(v, cajeroId) && !esDeOtroCajero(v.payload, cajeroId))
    .reduce((total, v) => {
      const forma = tenderDePayload(v.payload);
      if (forma === 'CASH') return total + (montoDeVenta(v) ?? 0);
      if (forma !== 'MIXED') return total;
      const partes = checkoutDeVenta(v.payload).paymentParts as Array<Record<string, unknown>>;
      return (
        total +
        partes
          .filter((p) => str(p.method)?.toUpperCase() === 'CASH')
          .reduce((s, p) => s + (num(p.amount) ?? 0), 0)
      );
    }, 0);
  return round2(suma);
}

/** Lo que el corte manda al API: las ventas sin registrar que hoy no dejan cerrar, con quién las vendió. */
export function pendientesDeCierre(ventas: VentaEnCola[], cajeroId?: string | null) {
  return ventas
    .filter((v) => cuentaParaElCorte(v, cajeroId))
    .map((v) => ({
      ...(str(checkoutDeVenta(v.payload).cashierId)
        ? { vendedorId: str(checkoutDeVenta(v.payload).cashierId) }
        : {}),
      clientSaleId: v.id,
      total: montoDeVenta(v) ?? 0,
      forma: tenderDePayload(v.payload),
      creada: v.createdAt,
      cliente: clienteDePayload(v.payload),
      detalle: detalleDeVenta(v.payload),
      razon: motivoEnPalabras(v),
    }));
}
