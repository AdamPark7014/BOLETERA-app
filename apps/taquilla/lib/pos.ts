import {
  ApiError,
  getTerminalLabel,
  apiFetch,
  apiJson,
  getCashierId as getAuthCashierId,
  getOrgId,
  getOrgName,
  getTaquillaUser,
} from './auth';
import { formatDateTime } from '@boletera/ui';
import { eventZoneNote } from '@boletera/shared';
import type { PaymentPart } from './cash';
import { labelPaymentParts } from './cash';
import {
  clasificarEnvio,
  clasificarErrorDeEnvio,
  readSyncResult,
  type EnvioDeCola,
} from './sync-result';
import { availableByOffer, fetchAvailability } from './inventory';
import { saveOfflineQuota } from './offline-catalog';
import { buildEscPosReceipt, printEscPos, printViaSerial } from './thermal';
import { abreCajon } from './cajon';
import { seatTextOr } from './seat-label';
import type { DetalleDeVenta } from './queue-review';
import { leerApartado, type EstadoApartado } from './apartado-caja';

const TERMINAL_KEY = 'boletera_terminal_id';
const SESSION_KEY = 'boletera_pos_session';
const CASHIER_KEY = 'boletera_cashier_id';
const OPENING_CASH_KEY = 'boletera_opening_cash';
const LAST_RECEIPT_KEY = 'boletera_last_receipt';
const LOCAL_QUOTA_KEY = 'boletera_offline_quota';
const FAILED_SYNC_KEY = 'boletera_failed_sync';
const SALE_DRAFT_KEY = 'boletera_sale_draft';

export type PosReceipt = {
  receiptNumber: string;
  orderId?: string;
  publicId?: string;
  timestamp: string;
  /** Zona en que se imprime `timestamp` (la del evento); un API anterior no la manda y vale Ciudad de México. */
  timezone?: string;
  terminalId: string;
  eventName: string;
  quantity: number;
  subtotal: number;
  fees: number;
  taxes: number;
  total: number;
  paymentMethod: string;
  ticketCodes: { barcode: string; seatInfo: string }[];
  /** Añadidos en cliente para el ticket de efectivo / mixto. */
  cashReceived?: number;
  changeGiven?: number;
  paymentParts?: PaymentPart[];
};

export type OfflinePosPayload = {
  type: 'pos';
  /** Para reconocer la venta en «Por revisar»; no viaja en la venta al servidor. */
  detalle?: DetalleDeVenta;
  terminalId: string;
  sessionId: string;
  clientSaleId: string;
  checkoutData: {
    eventId: string;
    offerId: string;
    quantity?: number;
    seatIds?: string[];
    paymentMethod: 'CASH' | 'CARD' | 'COMP';
    cashierId?: string;
    buyerName?: string;
    buyerEmail?: string;
    buyerPhone?: string;
    clientSaleId?: string;
    isComp?: boolean;
    compReason?: string;
    paymentParts?: PaymentPart[];
    cashReceived?: number;
    changeGiven?: number;
    /**
     * El total que el cajero tenía en pantalla (en mixto, el completo). Si al subir la venta el total real es mayor, el
     * API no la registra y responde `ORDER_TOTAL_CHANGED`: queda en la cola con su aviso. Las cortesías no lo mandan.
     */
    expectedTotal?: number;
    /** Los apartados de esta venta: al subir se sueltan esos y ningún otro. */
    holdIds?: string[];
  };
};

export type SessionSummary = {
  totalTransactions: number;
  /** null con corte ciego: la caja no recibe las sumas de las que sale el esperado. */
  totalRevenue: number | null;
  byMethod: Record<string, number>;
  cashSales: number | null;
  cardSales: number;
  compCount?: number;
  openingCash: number;
  cashDrops?: Array<{ amount: number; note?: string; at?: string }>;
  dropsTotal?: number;
  expectedCash: number | null;
  /** Corte ciego (ajuste de la organización): el esperado y la diferencia se ven al cerrar. */
  blindCount?: boolean;
  /** Descuadre (MXN) a partir del cual el cierre pide PIN. Viene de settings. */
  cashVariancePinThreshold?: number;
  startTime: string;
  endTime: string;
  /** Ventas sin boletos cuyo efectivo ya está en el esperado: la caja no pide apartarlo. */
  contadasSinBoleto?: string[];
  /** Movimientos del cajón y lo que falta registrar; `null` con corte ciego. */
  efectivoSinBoleto?: number | null;
  devueltoEnCaja?: number | null;
  devolucionesSinPin?: number | null;
  devolucionesPorRegistrar?: number | null;
  recentSales: Array<{
    orderId: string;
    publicId: string;
    eventTitle: string;
    total: number;
    paymentMethod: string;
    /**
     * Cómo se pagó (21-12-2026): la venta mixta llega con `paymentMethod` CASH y aquí sus dos partes (efectivo y tarjeta).
     * Una venta normal trae una sola parte; la cortesía, ninguna. El API anterior no lo manda.
     */
    paymentParts?: Array<{ method: string; amount: number }>;
    quantity: number;
    createdAt: string;
    isComp?: boolean;
  }>;
};

export type ZReport = {
  id: string;
  createdAt?: string;
  closedAt?: string;
  cashierId?: string;
  totalRevenue?: number;
  variance?: number;
  /** Cerrado con ventas sin red sin registrar. */
  pendientes?: { cuantas: number; total: number };
  [key: string]: unknown;
};

export function getTerminalId() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TERMINAL_KEY);
}

export function getSessionId() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(SESSION_KEY);
}

export function getCashierId() {
  if (typeof window === 'undefined') return 'cashier-1';
  return localStorage.getItem(CASHIER_KEY) || getAuthCashierId() || 'cashier-1';
}

export function setCashierId(id: string) {
  localStorage.setItem(CASHIER_KEY, id);
}

export function getOpeningCash(): number {
  if (typeof window === 'undefined') return 0;
  const v = Number(localStorage.getItem(OPENING_CASH_KEY) || '0');
  return Number.isFinite(v) ? v : 0;
}

export function setOpeningCash(amount: number) {
  localStorage.setItem(OPENING_CASH_KEY, String(amount));
}

export function saveLastReceipt(receipt: PosReceipt) {
  localStorage.setItem(LAST_RECEIPT_KEY, JSON.stringify(receipt));
}

export function getLastReceipt(): PosReceipt | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(LAST_RECEIPT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PosReceipt;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Borrador de venta: si la pestaña se recarga (o el navegador mata la PWA) con
// una venta a medias y fila esperando, se recupera donde estaba.
// ---------------------------------------------------------------------------

export type SaleDraft = {
  eventId: string;
  eventTitle?: string;
  offerId: string;
  qty: number;
  seatIds: string[];
  method: 'CASH' | 'CARD' | 'COMP' | 'MIXED';
  cashReceived: string;
  /** Parte del total cobrada en efectivo cuando method === MIXED. */
  cashPart?: string;
  stage: string;
  savedAt: string;
  /** Lo apartado al recargar: se consulta en el servidor y, si sigue vivo, la venta continúa con ello. */
  holdIds?: string[];
  holdExpiresAt?: number;
  asignadas?: string[];
  pickSeats?: boolean;
  /** El apartado lo hizo la caja al confirmar o al cobrar, no la persona. */
  holdDeLaCaja?: boolean;
};

export function saveSaleDraft(draft: SaleDraft) {
  try {
    localStorage.setItem(SALE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* cuota llena: el borrador es una comodidad, no puede tumbar la venta */
  }
}

export function getSaleDraft(): SaleDraft | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(SALE_DRAFT_KEY);
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw) as SaleDraft;
    // Un borrador de hace horas es ruido, no contexto.
    if (Date.now() - new Date(draft.savedAt).getTime() > 30 * 60 * 1000) return null;
    return draft;
  } catch {
    return null;
  }
}

export function clearSaleDraft() {
  localStorage.removeItem(SALE_DRAFT_KEY);
}

// ---------------------------------------------------------------------------
// Turno
// ---------------------------------------------------------------------------

/** Error que se lanza cuando se intenta vender sin turno abierto (p. ej. tras cerrar el corte). */
export class NoShiftError extends Error {
  constructor() {
    super('No hay turno abierto. Abre turno con tu fondo para vender.');
    this.name = 'NoShiftError';
  }
}

/**
 * Turno abierto o error. Las pantallas de venta usan esto en lugar de `ensurePosSession`: así, tras cerrar el corte,
 * un toque perdido en «Venta» no abre otro turno en silencio con fondo $0 y las ventas no caen en un corte sin fondo.
 * Solo el inicio de sesión (que pide el fondo) abre turnos.
 */
export function requirePosSession(): { terminalId: string; sessionId: string } {
  const terminalId = getTerminalId();
  const sessionId = getSessionId();
  if (!terminalId || !sessionId) throw new NoShiftError();
  return { terminalId, sessionId };
}

export type PosSessionInfo = {
  terminalId: string;
  sessionId: string;
  /** `true` cuando el API devolvió un turno que ya estaba abierto (el fondo escrito no se aplicó). */
  resumed: boolean;
  openingCash: number;
  startedAt?: string;
};

export async function ensurePosSession(
  organizationId: string,
  cashierId: string,
  openingCash = 0
): Promise<PosSessionInfo> {
  let terminalId = getTerminalId();
  if (!terminalId) {
    const terminal = await apiJson<{ id: string }>('/taquilla/terminal/init-org', {
      method: 'POST',
      body: JSON.stringify({
        organizationId,
        locationName: 'Mostrador principal',
        terminalName: getTerminalLabel() || 'Caja 1',
      }),
    });
    terminalId = terminal.id;
    localStorage.setItem(TERMINAL_KEY, terminalId);
  }

  let sessionId = getSessionId();
  let resumed = false;
  let startedAt: string | undefined;
  let effectiveOpening = getOpeningCash();
  if (!sessionId) {
    const session = await apiJson<{
      sessionId: string;
      openingCash?: number;
      resumed?: boolean;
      startedAt?: string;
    }>('/taquilla/session/start', {
      method: 'POST',
      body: JSON.stringify({ terminalId, cashierId, openingCash }),
    });
    sessionId = session.sessionId;
    resumed = Boolean(session.resumed);
    startedAt = session.startedAt;
    effectiveOpening = Number(session.openingCash ?? openingCash);
    localStorage.setItem(SESSION_KEY, sessionId);
    setOpeningCash(effectiveOpening);
  }

  setCashierId(cashierId);
  return { terminalId, sessionId, resumed, openingCash: effectiveOpening, startedAt };
}

export async function openShift(opts: {
  organizationId: string;
  cashierId: string;
  openingCash: number;
  forceNew?: boolean;
}) {
  if (opts.forceNew) localStorage.removeItem(SESSION_KEY);
  setOpeningCash(opts.openingCash);
  return ensurePosSession(opts.organizationId, opts.cashierId, opts.openingCash);
}

// ---------------------------------------------------------------------------
// Holds — canal TAQUILLA por las rutas de personal (F1-13)
// ---------------------------------------------------------------------------

type StaffHoldResponse = {
  holds: Array<{ id: string; seatId?: string | null }>;
  expiresAt: string;
  ttlSeconds?: number;
};

function normalizeHold(res: StaffHoldResponse) {
  return {
    holdIds: (res.holds ?? []).map((h) => h.id),
    /** Butacas que quedaron apartadas (con plano): la caja las marca y dice fila y asiento. */
    seatIds: (res.holds ?? []).map((h) => h.seatId).filter((x): x is string => Boolean(x)),
    expiresAt: res.expiresAt,
    ttlSeconds: res.ttlSeconds ?? 0,
  };
}

/**
 * Hold de taquilla. Se usa `/inventory/staff/holds`: el canal y el `cashierId`
 * los pone el servidor a partir del JWT. Las cabeceras `x-channel` /
 * `x-cashier-id` ya no existen — las rutas públicas responden 403 si llegan.
 */
export async function createPosHold(
  params: {
    sessionId: string;
    eventId: string;
    offerId?: string;
    seatIds?: string[];
    quantity?: number;
    /** La misma llave devuelve el mismo apartado si la primera respuesta se perdió. */
    idempotencyKey?: string;
  },
  opciones: { signal?: AbortSignal } = {}
) {
  const res = await apiJson<StaffHoldResponse>('/inventory/staff/holds', {
    method: 'POST',
    signal: opciones.signal,
    ...(params.idempotencyKey ? { headers: { 'Idempotency-Key': params.idempotencyKey } } : {}),
    body: JSON.stringify({
      eventId: params.eventId,
      offerId: params.offerId,
      seatIds: params.seatIds,
      quantity: params.quantity,
      sessionId: params.sessionId,
    }),
  });
  return normalizeHold(res);
}

/** Mejor disponible para venta GA rápida: el servidor elige las butacas. */
export async function createBestAvailableHold(params: {
  sessionId: string;
  eventId: string;
  offerId: string;
  quantity: number;
  contiguous?: boolean;
}) {
  const res = await apiJson<StaffHoldResponse>('/inventory/staff/holds/best-available', {
    method: 'POST',
    body: JSON.stringify({
      eventId: params.eventId,
      offerId: params.offerId,
      quantity: params.quantity,
      sessionId: params.sessionId,
      contiguous: params.contiguous ?? true,
    }),
  });
  return normalizeHold(res);
}

/**
 * Devuelve lugares de la venta en curso, en una sola petición (todos o ninguno). No manda motivo: el servidor anota
 * «Quitado de la venta». Si falla, lanza: el lugar sigue apartado y quien llama lo dice en pantalla.
 */
export async function releasePosHolds(holdIds: string[]) {
  if (!holdIds.length) return;
  await apiJson('/taquilla/holds/release', { method: 'POST', body: JSON.stringify({ holdIds }) });
}

async function apartadoDelTurno(path: string, init?: RequestInit): Promise<EstadoApartado> {
  try {
    return leerApartado(200, await apiJson(path, init));
  } catch (err) {
    return err instanceof ApiError ? leerApartado(err.status, err.body) : leerApartado(0, null);
  }
}

/**
 * Alarga el MISMO apartado de este turno (nunca lo suelta). `paraCobrar`: la confirmación de antes de abrir la terminal,
 * que asegura el tiempo del cobro.
 */
export function renovarPosHold(
  holdIds: string[],
  sessionId: string,
  paraCobrar = false,
  signal?: AbortSignal
) {
  return apartadoDelTurno('/inventory/staff/holds/renew', {
    method: 'POST',
    signal,
    body: JSON.stringify({ holdIds, sessionId, ...(paraCobrar ? { paraCobrar: true } : {}) }),
  });
}

/** Cómo está el apartado en el servidor, sin alargarlo. */
export function estadoPosHold(holdIds: string[], sessionId: string) {
  const q = new URLSearchParams({ ids: holdIds.join(','), sessionId });
  return apartadoDelTurno(`/inventory/staff/holds/status?${q}`);
}

const SIN_SOLTAR = 'bt-venta-sin-soltar';

/** Al salir de la venta ya no hay dónde avisar: lo que no se pudo devolver se guarda para avisar al volver. */
export function soltarAlSalir(holdIds: string[]) {
  void releasePosHolds(holdIds).catch(() =>
    sessionStorage.setItem(SIN_SOLTAR, JSON.stringify(holdIds))
  );
}

/** Lo que quedó sin devolver al salir (una sola vez). */
export function tomarSinSoltar(): string[] {
  const guardado = sessionStorage.getItem(SIN_SOLTAR);
  sessionStorage.removeItem(SIN_SOLTAR);
  return guardado ? (JSON.parse(guardado) as string[]) : [];
}

// ---------------------------------------------------------------------------
// Cobro
// ---------------------------------------------------------------------------

export type CheckoutResult = {
  orderId: string;
  publicId: string;
  total: number;
  subtotal?: number;
  fees?: number;
  taxes?: number;
  quantity?: number;
  processingTime: string;
  status: string;
  isComp?: boolean;
  holdExpiresAt?: string;
  paymentMethod?: string;
  paymentParts?: PaymentPart[];
  cashReceived?: number;
  changeGiven?: number;
};

export async function posCheckout(
  params: {
    terminalId: string;
    sessionId: string;
    eventId: string;
    offerId: string;
    quantity?: number;
    seatIds?: string[];
    holdIds?: string[];
    paymentMethod: 'CASH' | 'CARD' | 'COMP';
    cashierId?: string;
    buyerName?: string;
    buyerEmail?: string;
    buyerPhone?: string;
    isComp?: boolean;
    compReason?: string;
    managerPin?: string;
    discountCode?: string;
    clientSaleId?: string;
    paymentParts?: PaymentPart[];
    cashReceived?: number;
    changeGiven?: number;
    /**
     * El total que el cajero tiene en pantalla (en mixto, el completo). Si el total real es mayor, el API no cobra ni crea
     * la orden y responde 409 `ORDER_TOTAL_CHANGED`; menor o igual no pide nada. Las cortesías no lo mandan.
     */
    expectedTotal?: number;
    /** El total del ensayo, ya dado a la terminal: si la orden saldría distinta (arriba o abajo), 409. */
    totalEnsayado?: number;
    /** Boletos con tipo de comprador (INAPAM, Niño…); el resto es general. */
    buyerTypes?: { buyerTypeId: string; quantity: number }[];
  },
  opciones: { signal?: AbortSignal } = {}
) {
  const clientSaleId = params.clientSaleId || crypto.randomUUID();
  const isComp = params.isComp || params.paymentMethod === 'COMP';
  return apiJson<CheckoutResult>('/taquilla/checkout', {
    method: 'POST',
    signal: opciones.signal,
    body: JSON.stringify({
      terminalId: params.terminalId,
      sessionId: params.sessionId,
      checkoutData: {
        eventId: params.eventId,
        offerId: params.offerId,
        quantity: params.quantity,
        seatIds: params.seatIds,
        holdIds: params.holdIds,
        paymentMethod: params.paymentMethod,
        cashierId: params.cashierId ?? getCashierId(),
        buyerName: params.buyerName,
        buyerEmail: params.buyerEmail,
        buyerPhone: params.buyerPhone,
        isComp,
        compReason: params.compReason,
        managerPin: params.managerPin,
        discountCode: params.discountCode,
        clientSaleId,
        paymentParts: params.paymentParts,
        cashReceived: params.cashReceived,
        changeGiven: params.changeGiven,
        // La caja nueva anota lo que devuelve: lo cobrado sin boletos cuenta en su corte hasta entonces.
        ...(process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1' ? { registraDevoluciones: true } : {}),
        ...(params.expectedTotal != null && !isComp ? { expectedTotal: params.expectedTotal } : {}),
        ...(params.totalEnsayado != null && !isComp ? { totalEnsayado: params.totalEnsayado } : {}),
        ...(params.buyerTypes?.length ? { buyerTypes: params.buyerTypes } : {}),
      },
    }),
  });
}

export async function fetchReceipt(orderId: string, terminalId: string, signal?: AbortSignal) {
  const rec = await apiJson<PosReceipt>(
    `/taquilla/receipt/${encodeURIComponent(orderId)}?terminalId=${encodeURIComponent(terminalId)}`,
    { signal }
  );
  return { ...rec, orderId };
}

const PAYMENT_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  COMP: 'Cortesía',
  MIXED: 'Mixto',
};

function receiptPaymentLines(receipt: PosReceipt): string[] {
  if (receipt.paymentParts?.length) {
    return [
      `Pago: Mixto`,
      `  ${labelPaymentParts(receipt.paymentParts)}`,
      ...(receipt.cashReceived != null
        ? [
            `Recibido: $${receipt.cashReceived.toFixed(2)}`,
            `Cambio: $${(receipt.changeGiven ?? 0).toFixed(2)}`,
          ]
        : []),
    ];
  }
  return [
    `Pago: ${PAYMENT_LABEL[receipt.paymentMethod] ?? receipt.paymentMethod}`,
    ...(receipt.cashReceived != null
      ? [
          `Recibido: $${receipt.cashReceived.toFixed(2)}`,
          `Cambio: $${(receipt.changeGiven ?? 0).toFixed(2)}`,
        ]
      : []),
  ];
}

/** Fecha y hora de la venta en la hora del recinto del evento; «· hora de Cancún» solo fuera de la hora de Ciudad de México. */
export function receiptWhen(receipt: Pick<PosReceipt, 'timestamp' | 'timezone'>): string {
  const when = formatDateTime(receipt.timestamp, receipt.timezone);
  const note = eventZoneNote(receipt.timezone, receipt.timestamp);
  return note ? `${when} · ${note}` : when;
}

/** Imprime el recibo; el cajón solo se abre si entró efectivo en esta venta (nunca al reimprimir). */
export async function printReceipt(receipt: PosReceipt, opciones: { reimpresion?: boolean } = {}) {
  const lines = [
    receipt.receiptNumber,
    receiptWhen(receipt),
    '',
    receipt.eventName,
    `Boletos: ${receipt.quantity}`,
    '',
    `Subtotal: $${receipt.subtotal.toFixed(2)}`,
    `Cargos: $${receipt.fees.toFixed(2)}`,
    `IVA: $${receipt.taxes.toFixed(2)}`,
    `TOTAL: $${receipt.total.toFixed(2)}`,
    ...receiptPaymentLines(receipt),
    '',
    ...receipt.ticketCodes.map((t) => `${seatTextOr(t.seatInfo, 'Boleto')} · ${t.barcode}`),
    '',
    'Gracias por su compra',
  ];
  const payload = buildEscPosReceipt(lines, getOrgName());
  const serialOk = await printViaSerial(payload, abreCajon(receipt, opciones));
  if (!serialOk) printEscPos(payload);
}

/** Recibo en navegador a 80 mm (CSS @media print en venta). */
export function printBrowserReceipt(receipt: PosReceipt) {
  if (typeof document === 'undefined') return;
  const root = document.getElementById('bt-receipt-print');
  if (!root) {
    void printReceipt(receipt);
    return;
  }
  const pay = receipt.paymentParts?.length
    ? `Mixto · ${labelPaymentParts(receipt.paymentParts)}`
    : (PAYMENT_LABEL[receipt.paymentMethod] ?? receipt.paymentMethod);
  const tickets = receipt.ticketCodes
    .map(
      (t) =>
        `<div class="r-line">${escapeHtml(seatTextOr(t.seatInfo, 'Boleto'))} · ${escapeHtml(t.barcode)}</div>`
    )
    .join('');
  root.innerHTML = `
    <div class="r-org">${escapeHtml(getOrgName() || 'Black Ticket')}</div>
    <div class="r-folio">${escapeHtml(receipt.receiptNumber)}</div>
    <div class="r-meta">${escapeHtml(receiptWhen(receipt))}</div>
    <div class="r-event">${escapeHtml(receipt.eventName)}</div>
    <div class="r-line">Boletos: ${receipt.quantity}</div>
    <div class="r-line">Subtotal: $${receipt.subtotal.toFixed(2)}</div>
    <div class="r-line">Cargos: $${receipt.fees.toFixed(2)}</div>
    <div class="r-line">IVA: $${receipt.taxes.toFixed(2)}</div>
    <div class="r-total">TOTAL: $${receipt.total.toFixed(2)}</div>
    <div class="r-line">Pago: ${escapeHtml(pay)}</div>
    ${
      receipt.cashReceived != null
        ? `<div class="r-line">Recibido: $${receipt.cashReceived.toFixed(2)}</div>
           <div class="r-line">Cambio: $${(receipt.changeGiven ?? 0).toFixed(2)}</div>`
        : ''
    }
    ${tickets}
    <div class="r-thanks">Gracias por su compra</div>
  `;
  root.setAttribute('data-ready', '1');
  window.print();
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Caja y corte
// ---------------------------------------------------------------------------

export function fetchSessionSummary(sessionId: string) {
  return apiJson<SessionSummary>(
    `/taquilla/session/summary?sessionId=${encodeURIComponent(sessionId)}`
  );
}

/**
 * Revisión con supervisor de un cobro que la caja no pudo cerrar (24-12-2026): el servidor busca la venta por su clave
 * y dice si quedó (`SOLD`), sigue en proceso (`PENDING`) o no hay venta vigente (`RELEASE`). Nada se cobra ni se cancela;
 * los montos solo quedan en el registro de quién lo revisó.
 */
export function reviewSale(data: {
  terminalId: string;
  clientSaleId: string;
  managerPin: string;
  cashToRefund: number;
  cardToRefund: number;
  /** El turno que cobró. */
  sessionId?: string;
  registraDevoluciones?: boolean;
}) {
  return apiJson<{
    decision: 'SOLD' | 'PENDING' | 'RELEASE';
    publicId: string | null;
    status: string | null;
  }>('/taquilla/sale-review', { method: 'POST', body: JSON.stringify(data) });
}

export function endSession(
  sessionId: string,
  closingCashCounted: number,
  managerPin?: string,
  /** Ventas sin red sin registrar (o lista ilegible): con ellas el API pide PIN de gerente y motivo. */
  sinRegistrar?: { pendientes: unknown[]; motivo: string; sinLeer?: boolean }
) {
  return apiJson<Record<string, unknown>>('/taquilla/session/end', {
    method: 'POST',
    body: JSON.stringify({
      sessionId,
      cashierId: getCashierId(),
      closingCashCounted,
      managerPin,
      ...(sinRegistrar ?? {}),
    }),
  });
}

/** Devolver o anular una venta sin red que no subió: con PIN de gerente y motivo; queda anotado en el servidor. */
export function resolvePendingSale(data: {
  terminalId: string;
  sessionId?: string;
  clientSaleId: string;
  total: number;
  forma: string;
  detalle?: string;
  motivo: string;
  managerPin: string;
}) {
  return apiJson<{ ok: boolean }>('/taquilla/pendientes/resolver', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function addCashDrop(amount: number, note?: string, managerPin?: string) {
  const sessionId = getSessionId();
  if (!sessionId) return Promise.reject(new Error('Sin turno abierto'));
  if (!managerPin?.trim()) return Promise.reject(new Error('PIN de gerente requerido'));
  return apiJson<SessionSummary>('/taquilla/session/cash-drop', {
    method: 'POST',
    body: JSON.stringify({
      sessionId,
      amount,
      note,
      cashierId: getCashierId(),
      managerPin,
    }),
  });
}

export function listZReports(organizationId: string) {
  return apiJson<unknown[]>(
    `/taquilla/z-reports?organizationId=${encodeURIComponent(organizationId)}`
  ).then((list) => (Array.isArray(list) ? list.map(normalizeZReport) : []));
}

function normalizeZReport(raw: unknown): ZReport {
  const row = (raw ?? {}) as Record<string, unknown>;
  const report = (row.report ?? {}) as Record<string, unknown>;
  return {
    id: String(row.sessionId ?? row.id ?? ''),
    closedAt: row.endedAt ? String(row.endedAt) : undefined,
    createdAt: row.endedAt ? String(row.endedAt) : undefined,
    cashierId: row.cashierId ? String(row.cashierId) : undefined,
    totalRevenue: Number(report.totalRevenue ?? 0),
    variance:
      report.variance == null || report.variance === ''
        ? undefined
        : Number.isFinite(Number(report.variance))
          ? Number(report.variance)
          : undefined,
    terminalName: row.terminalName ? String(row.terminalName) : undefined,
    pendientes: (report.pendientes ?? undefined) as ZReport['pendientes'],
  };
}

/**
 * Traspaso de turno. Se cierra CON EL TOKEN DEL CAJERO SALIENTE (es quien
 * responde del efectivo contado) y devuelve la sesión del entrante. Quien entra
 * debe iniciar sesión con SUS credenciales: si se reutilizara el token del
 * saliente, todas las ventas del turno nuevo quedarían firmadas por la persona
 * equivocada.
 */
export async function handoffShift(opts: {
  toCashierId: string;
  closingCashCounted: number;
  openingCash?: number;
  managerPin?: string;
}) {
  const sessionId = getSessionId();
  if (!sessionId) throw new Error('Sin turno abierto');
  const data = await apiJson<{
    closed: Record<string, unknown>;
    next: { sessionId: string; openingCash?: number };
  }>('/taquilla/session/handoff', {
    method: 'POST',
    body: JSON.stringify({
      sessionId,
      fromCashierId: getCashierId(),
      toCashierId: opts.toCashierId,
      closingCashCounted: opts.closingCashCounted,
      openingCash: opts.openingCash,
      managerPin: opts.managerPin,
    }),
  });
  if (data.next?.sessionId) {
    localStorage.setItem(SESSION_KEY, data.next.sessionId);
    setCashierId(opts.toCashierId);
    if (data.next.openingCash != null) setOpeningCash(Number(data.next.openingCash));
  }
  return data;
}

/**
 * Conserva el turno recién abierto por el traspaso mientras se cierra la sesión
 * de autenticación del cajero saliente. Sin esto, `clearTaquillaSession()`
 * borraría el `sessionId` que el API acaba de crear y el cajero entrante
 * abriría un SEGUNDO turno al identificarse: dos cortes Z para el mismo dinero.
 */
export function preserveHandoffSession(next: { sessionId: string; openingCash?: number }) {
  const terminalId = getTerminalId();
  return () => {
    localStorage.setItem(SESSION_KEY, next.sessionId);
    if (terminalId) localStorage.setItem(TERMINAL_KEY, terminalId);
    if (next.openingCash != null) setOpeningCash(Number(next.openingCash));
  };
}

// ---------------------------------------------------------------------------
// Operaciones sensibles
// ---------------------------------------------------------------------------

/** PIN de gerente contra el API (throttled a 8/min): nunca se compara en cliente. */
export async function verifyManagerPin(pin: string): Promise<boolean> {
  const organizationId = resolveOrgId();
  try {
    const data = await apiJson<{ valid?: boolean; ok?: boolean }>('/taquilla/manager-pin/verify', {
      method: 'POST',
      body: JSON.stringify({ organizationId, pin }),
    });
    return data.valid !== false && data.ok !== false;
  } catch {
    return false;
  }
}

export function voidOrder(orderId: string, reason: string, managerPin?: string) {
  return apiJson<{ orderId: string; publicId: string; status: string }>('/taquilla/void', {
    method: 'POST',
    body: JSON.stringify({
      orderId,
      sessionId: getSessionId(),
      cashierId: getCashierId(),
      reason,
      managerPin,
    }),
  });
}

export async function exchangeOrder(params: {
  orderId: string;
  newOfferId?: string;
  newSeatIds?: string[];
  quantity?: number;
  paymentMethod: 'CASH' | 'CARD';
  managerPin?: string;
}) {
  const { terminalId, sessionId } = requirePosSession();
  return apiJson<{ delta?: number; publicId?: string }>('/taquilla/exchange', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      terminalId,
      sessionId,
      cashierId: getCashierId(),
    }),
  });
}

// ---------------------------------------------------------------------------
// Búsqueda / will-call
// ---------------------------------------------------------------------------

export function scanTicket(barcode: string) {
  const terminalId = getTerminalId() || 'unknown';
  return apiJson<Record<string, unknown>>('/taquilla/scan', {
    method: 'POST',
    body: JSON.stringify({ terminalId, barcode }),
  });
}

export function willcallLookup(q: string) {
  return apiJson<unknown>('/taquilla/willcall/lookup', {
    method: 'POST',
    body: JSON.stringify({ q, organizationId: resolveOrgId() }),
  });
}

export function willcallFulfill(orderId: string) {
  return apiJson<unknown>('/taquilla/willcall/fulfill', {
    method: 'POST',
    body: JSON.stringify({
      orderId,
      cashierId: getCashierId(),
      terminalId: getTerminalId(),
    }),
  });
}

// ---------------------------------------------------------------------------
// Offline
// ---------------------------------------------------------------------------

/** Lo que contesta el API al sincronizar; `failures` es aditivo y un API anterior no lo manda. */
export type OfflineSyncResponse = {
  synced: number;
  failed?: number;
  errors?: unknown;
  failures?: unknown;
};

/**
 * Sube UNA venta de la cola y dice qué pasó (ver `EnvioDeCola`): solo `SUBIDA` autoriza a borrarla. Si el API la rechazó
 * (por devolver, fallida, total cambiado…) vuelve `RECHAZADA` con el cuerpo del 409; `ORDER_PENDING` es `EN_PROCESO` (se
 * reenvía con la misma clave en su calendario); la red caída, un 5xx o una respuesta ilegible son `SIN_RESPUESTA`.
 * Nunca lanza: la venta ya está cobrada al cliente y el que llama decide, con el resultado, qué le pasa a su fila.
 */
export async function sendQueuedSale(payload: OfflinePosPayload): Promise<EnvioDeCola> {
  try {
    const res = await syncOfflineSales([payload]);
    return clasificarEnvio(readSyncResult(res, 1), payload.clientSaleId);
  } catch (e) {
    if (e instanceof ApiError) return clasificarErrorDeEnvio(e.status, e.message, e.body);
    return clasificarErrorDeEnvio(undefined, e instanceof Error ? e.message : '');
  }
}

export async function syncOfflineSales(
  transactions: OfflinePosPayload[]
): Promise<OfflineSyncResponse> {
  // La venta sube a la terminal donde se hizo, aunque después se haya cerrado la sesión.
  const terminalId = transactions[0]?.terminalId || getTerminalId();
  if (!terminalId || !transactions.length) return { synced: 0 };
  return apiJson<OfflineSyncResponse>(`/taquilla/offline/sync/${encodeURIComponent(terminalId)}`, {
    method: 'POST',
    body: JSON.stringify({
      transactions: transactions.map((t) => ({
        sessionId: t.sessionId,
        clientSaleId: t.clientSaleId,
        checkoutData: {
          ...t.checkoutData,
          clientSaleId: t.clientSaleId,
          ...(process.env.NEXT_PUBLIC_SISTEMA_UNICO === '1' ? { registraDevoluciones: true } : {}),
        },
      })),
    }),
  });
}

/**
 * Cupo local para vender sin red.
 *
 * `POST /taquilla/sync-inventory` devuelve ahora el agregado nuevo (sin
 * `tickets[]`): el cupo sale de `totals.AVAILABLE` por oferta. Antes se contaba
 * `data.tickets`, que ya no existe → el cupo quedaba en 0 y la terminal
 * rechazaba TODA venta offline.
 */
export async function syncInventoryCache(eventId: string) {
  const terminalId = getTerminalId();
  try {
    if (terminalId) {
      await apiFetch('/taquilla/sync-inventory', {
        method: 'POST',
        body: JSON.stringify({ terminalId, eventId }),
      });
    }
    const snapshot = await fetchAvailability(eventId);
    const quotas = getLocalQuotas();
    quotas[eventId] = snapshot.totals.AVAILABLE ?? 0;
    localStorage.setItem(LOCAL_QUOTA_KEY, JSON.stringify(quotas));
    const byOffer = availableByOffer(snapshot);
    localStorage.setItem(`${LOCAL_QUOTA_KEY}:${eventId}`, JSON.stringify(byOffer));
    await saveOfflineQuota(eventId, quotas[eventId], byOffer).catch(() => undefined);
    return snapshot;
  } catch {
    return null;
  }
}

export function getLocalQuotas(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(localStorage.getItem(LOCAL_QUOTA_KEY) || '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

export function reserveLocalQuota(eventId: string, qty: number): boolean {
  const quotas = getLocalQuotas();
  const avail = quotas[eventId] ?? 0;
  if (avail < qty) return false;
  quotas[eventId] = avail - qty;
  localStorage.setItem(LOCAL_QUOTA_KEY, JSON.stringify(quotas));
  return true;
}

export type FailedSyncItem = {
  clientSaleId: string;
  /** El motivo, con el consejo para el cajero cuando el servidor rechazó la venta. */
  error: string;
  at: string;
  /** `true`: el servidor la rechazó y alguien debe revisarla. Sin esto está en proceso o fue solo la red. */
  review?: boolean;
};

/** Apunta el fallo de una venta; si ya estaba apuntada (mismo `clientSaleId`) se actualiza, no se repite. */
export function pushFailedSync(item: { clientSaleId: string; error: string; review?: boolean }) {
  const list = getFailedSync().filter((f) => f.clientSaleId !== item.clientSaleId);
  list.push({ ...item, at: new Date().toISOString() });
  localStorage.setItem(FAILED_SYNC_KEY, JSON.stringify(list.slice(-20)));
}

export function getFailedSync(): FailedSyncItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const list = JSON.parse(localStorage.getItem(FAILED_SYNC_KEY) || '[]') as FailedSyncItem[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Esa venta ya subió: deja de estar apuntada. Las demás siguen apuntadas. */
export function dropFailedSync(clientSaleId: string) {
  const list = getFailedSync();
  const next = list.filter((f) => f.clientSaleId !== clientSaleId);
  if (next.length === list.length) return;
  localStorage.setItem(FAILED_SYNC_KEY, JSON.stringify(next));
}

/** Deja apuntadas solo las ventas que siguen en la cola local (las que ya no están, ya se resolvieron). */
export function keepFailedSync(stillQueued: string[]) {
  const keep = new Set(stillQueued);
  const list = getFailedSync();
  const next = list.filter((f) => keep.has(f.clientSaleId));
  if (next.length === list.length) return;
  localStorage.setItem(FAILED_SYNC_KEY, JSON.stringify(next));
}

export function clearFailedSync() {
  localStorage.removeItem(FAILED_SYNC_KEY);
}

export function resolveOrgId() {
  return getOrgId() || getTaquillaUser()?.organizationId || 'org-demo';
}

export type PosOrgSettingsDto = {
  cashVariancePinThreshold: number;
  eventsLookbackHours: number;
  /** Corte ciego de la organización (apagado por omisión; el API anterior no lo manda). */
  blindCount?: boolean;
};

/**
 * Quién prende o apaga el corte ciego (el API lo vuelve a revisar): solo el administrador de la organización y el
 * superadministrador. Quien administra la taquilla o el recinto no apaga el control que lo vigila.
 */
export const ROLES_CORTE_CIEGO = new Set(['ADMIN', 'SUPER_ADMIN']);

export async function fetchPosSettings(): Promise<PosOrgSettingsDto> {
  return apiJson<PosOrgSettingsDto>('/taquilla/settings');
}

export async function updatePosSettings(patch: {
  posCashVariancePinThreshold?: number;
  posEventsLookbackHours?: number;
  posBlindCount?: boolean;
}): Promise<PosOrgSettingsDto> {
  return apiJson<PosOrgSettingsDto>('/taquilla/settings', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
}
