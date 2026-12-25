import { TIME_ZONE, formatTicketAmount } from '@boletera/ui';
import { asRecord, formatInZone, readNumber, readString } from '../../events/_ticket/read';
import { readListPage } from '../../orders/_bt/read';
import { reasonLabel as refundReasonLabel } from '../_ticket/refunds';
import { pareceClaveTecnica, textoDeIncidente } from './incidentes.ts';

/**
 * Lectura y vocabulario de la conciliación de pagos.
 *
 * El API (`GET /payments/reconciliation`, `/reconciliation/incidents` y `GET /payments/refunds`) devuelve textos
 * técnicos («orden sin Payment asociado», `payment.late_settlement`). Aquí se leen con tolerancia y se traducen
 * a una frase que quien revisa entiende sin abrir la base de datos.
 */

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = 30;

export function parsePeriod(raw: string | null): Period {
  const days = Number(raw);
  return (PERIODS as readonly number[]).includes(days) ? (days as Period) : DEFAULT_PERIOD;
}

/** Ventana [hoy − N días, ahora]. Se calcula al pedir, para que «Actualizar» use la hora de ese momento. */
export function periodRange(days: number, now: Date = new Date()): { from: string; to: string } {
  return {
    from: new Date(now.getTime() - days * 86_400_000).toISOString(),
    to: now.toISOString(),
  };
}

// ---------------------------------------------------------------- dinero y fechas

export function money(value: number | null | undefined, currency = 'MXN'): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const text = formatTicketAmount(value);
  return currency === 'MXN' ? text : `${text} ${currency}`;
}

/** Diferencia con signo: «+$12.00», «−$12.00» y «$0.00» cuando no hay. */
export function signedMoney(value: number | null | undefined, currency = 'MXN'): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const cents = Math.round(value * 100);
  if (cents === 0) return money(0, currency);
  return cents > 0 ? `+${money(value, currency)}` : money(value, currency);
}

/** `true` si la cifra, redondeada a centavos, no es cero. */
export function isOff(value: number | null | undefined): boolean {
  return value != null && Number.isFinite(value) && Math.round(value * 100) !== 0;
}

export function shortDay(value: Date | string): string {
  return formatInZone(value, TIME_ZONE, 'daymonth');
}

/** «15 dic, 21:40». */
export function shortWhen(value: string | null): string {
  if (!value) return '—';
  const day = formatInZone(value, TIME_ZONE, 'daymonth');
  const time = formatInZone(value, TIME_ZONE, 'time');
  return day && time ? `${day}, ${time}` : '—';
}

/** Hora del corte: «00:52». */
export function clockTime(value: string | null): string {
  return value ? formatInZone(value, TIME_ZONE, 'time') || '—' : '—';
}

export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('es-MX')} ${count === 1 ? one : many}`;
}

/** Tiempo en cola de un reembolso: «5 h», «3 d». */
export function queueTime(hours: number | null): string {
  if (hours == null) return '—';
  if (hours < 1) return 'menos de 1 h';
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.floor(hours / 24)} d`;
}

// ---------------------------------------------------------------- informe

export type Bucket = {
  currency: string;
  orders: number;
  expected: number;
  settled: number;
  refunded: number;
  pendingRefunds: number;
  difference: number;
  ordersWithoutPayment: number;
  mismatchedOrders: number;
  balanced: boolean;
};

export type MismatchKind = 'sin_pago' | 'moneda' | 'monto';

export type Mismatch = {
  orderId: string;
  publicId: string;
  status: string;
  /** Cancelada cuyo dinero ya volvió. */
  devuelta?: boolean;
  kind: MismatchKind;
  reason: string;
  expected: number;
  settled: number | null;
  difference: number | null;
  expectedCurrency: string;
  settledCurrency: string | null;
  createdAt: string | null;
};

export type Report = {
  /** Periodo y evento con los que se pidió: sirve para saber si lo que hay en pantalla ya es de otro filtro. */
  key: string;
  buckets: Bucket[];
  mismatches: Mismatch[];
  mismatchesTruncated: boolean;
  truncated: boolean;
  note: string | null;
  generatedAt: string | null;
  /** Órdenes de cortesía ($0.00) que el API marca «sin pago»: no hay nada que cobrar, así que no son diferencias. */
  courtesyOrders: number;
};

export function reportKey(days: number, eventId: string | null): string {
  return `${days}|${eventId ?? ''}`;
}

export function readReport(raw: unknown, key: string): Report | null {
  const body = asRecord(raw);
  if (!Array.isArray(body.byCurrency)) return null;
  const buckets: Bucket[] = [];
  for (const item of body.byCurrency) {
    const row = asRecord(item);
    const currency = readString(row.currency);
    if (!currency) continue;
    const expected = readNumber(row.expected) ?? 0;
    const settled = readNumber(row.settled) ?? 0;
    const difference = readNumber(row.difference) ?? settled - expected;
    buckets.push({
      currency: currency.toUpperCase(),
      orders: readNumber(row.orders) ?? 0,
      expected,
      settled,
      refunded: readNumber(row.refunded) ?? 0,
      pendingRefunds: readNumber(row.pendingRefunds) ?? 0,
      difference,
      ordersWithoutPayment: readNumber(row.ordersWithoutPayment) ?? 0,
      mismatchedOrders: readNumber(row.mismatchedOrders) ?? 0,
      balanced: row.balanced === true,
    });
  }
  const mismatches: Mismatch[] = [];
  const courtesyByCurrency = new Map<string, number>();
  for (const item of Array.isArray(body.mismatches) ? body.mismatches : []) {
    const row = asRecord(item);
    const orderId = readString(row.orderId);
    if (!orderId) continue;
    const expectedCurrency = (readString(row.expectedCurrency) ?? 'MXN').toUpperCase();
    const settledCurrencyRaw = readString(row.settledCurrency);
    const settledCurrency = settledCurrencyRaw ? settledCurrencyRaw.toUpperCase() : null;
    const settled = readNumber(row.settled);
    const kind: MismatchKind =
      settled == null
        ? 'sin_pago'
        : settledCurrency && settledCurrency !== expectedCurrency
          ? 'moneda'
          : 'monto';
    const expectedAmount = readNumber(row.expected) ?? 0;
    // Una orden de cortesía ($0.00) no tiene cobro que esperar: «sin pago registrado» no es una diferencia.
    if (kind === 'sin_pago' && Math.round(expectedAmount * 100) === 0) {
      courtesyByCurrency.set(expectedCurrency, (courtesyByCurrency.get(expectedCurrency) ?? 0) + 1);
      continue;
    }
    mismatches.push({
      orderId,
      publicId: readString(row.publicId) ?? orderId,
      status: readString(row.status) ?? '',
      devuelta: row.devuelta === true,
      kind,
      reason: readString(row.reason) ?? '',
      expected: expectedAmount,
      settled,
      difference: readNumber(row.difference),
      expectedCurrency,
      settledCurrency,
      createdAt: readString(row.createdAt),
    });
  }
  // Los conteos del API incluyen esas cortesías: se descuentan para que el cuadre y la tabla digan lo mismo.
  const cleanBuckets = buckets.map((bucket) => ({
    ...bucket,
    ordersWithoutPayment: Math.max(
      bucket.ordersWithoutPayment - (courtesyByCurrency.get(bucket.currency) ?? 0),
      0
    ),
  }));
  return {
    key,
    buckets: cleanBuckets,
    mismatches,
    mismatchesTruncated: body.mismatchesTruncated === true,
    truncated: body.truncated === true,
    note: readString(body.note),
    generatedAt: readString(body.generatedAt),
    courtesyOrders: [...courtesyByCurrency.values()].reduce((sum, n) => sum + n, 0),
  };
}

/** Cuadra: sin diferencia y sin órdenes sin pago ni con monto distinto. */
export function bucketIsClean(bucket: Bucket): boolean {
  return (
    !isOff(bucket.difference) && bucket.ordersWithoutPayment === 0 && bucket.mismatchedOrders === 0
  );
}

export function totalMismatches(report: Report): number {
  return report.buckets.reduce(
    (sum, bucket) => sum + bucket.ordersWithoutPayment + bucket.mismatchedOrders,
    0
  );
}

// ---------------------------------------------------------------- filas por revisar

export type TabId = 'diferencias' | 'incidencias' | 'reembolsos';
export type FilterId = string;

/**
 * Las filas con el mismo motivo se agrupan bajo un encabezado («16 órdenes cobradas sin pago registrado ·
 * $36,380.00»): el motivo se dice una vez y cada fila queda en folio, cifras y fecha.
 */
export type RowGroup = {
  /** Motivo (más la moneda en la que se suma): una fila entra al grupo que tenga su misma clave. */
  key: string;
  /** Encabezado en singular y plural, sin el número: «orden cobrada sin pago registrado». */
  one: string;
  many: string;
  /** Cifra que se suma en el encabezado; `null` si sumar no dice nada (monedas distintas, sin importe). */
  total: 'expected' | 'difference' | 'refund' | null;
  /** Lo que aclara la suma: «de diferencia». */
  totalNote?: string;
};

export type ReviewRow = {
  key: string;
  kind: 'mismatch' | 'incident' | 'refund';
  /** Hay dinero del comprador de por medio y no puede esperar: se marca «Urgente». */
  urgent?: boolean;
  group: RowGroup;
  /** Valor contra el que filtran los chips de la tabla. */
  filter: FilterId;
  folio: string;
  orderId: string | null;
  orderStatus: string | null;
  devuelta?: boolean;
  /** Motivo en una frase. */
  title: string;
  /** Qué pasó, en una o dos frases. */
  detail: string | null;
  nextStep: string;
  currency: string;
  /** Mismatch/incidencia: esperado, liquidado, diferencia. Reembolso: cobrado, a devolver, en cola (ver `refund`). */
  expected: number | null;
  settled: number | null;
  difference: number | null;
  settledCurrency: string | null;
  date: string | null;
  incident?: { action: string; origin: string | null };
  refund?: {
    id: string;
    amount: number;
    charged: number | null;
    hours: number | null;
    reason: string;
    notes: string | null;
    requestedBy: string | null;
    buyerName: string | null;
    buyerEmail: string | null;
    eventTitle: string | null;
    gatewayReference: string | null;
  };
};

export type RowCluster = {
  group: RowGroup;
  rows: ReviewRow[];
  /** «16 órdenes cobradas sin pago registrado». */
  headline: string;
  /** Suma con su moneda («$36,380.00», «−$40.00 de diferencia»); `null` si no hay cifra que sumar. */
  total: string | null;
};

function clusterTotal(group: RowGroup, rows: ReviewRow[]): string | null {
  if (!group.total) return null;
  let cents = 0;
  let seen = 0;
  for (const row of rows) {
    const value =
      group.total === 'expected'
        ? row.expected
        : group.total === 'difference'
          ? row.difference
          : (row.refund?.amount ?? null);
    if (value == null || !Number.isFinite(value)) continue;
    cents += Math.round(value * 100);
    seen += 1;
  }
  if (seen === 0) return null;
  const currency = rows[0]?.currency ?? 'MXN';
  const amount = cents / 100;
  const text =
    group.total === 'difference' ? signedMoney(amount, currency) : money(amount, currency);
  return group.totalNote ? `${text} ${group.totalNote}` : text;
}

/** Junta las filas por motivo, en el orden en que aparece cada uno. */
export function clusterRows(rows: ReviewRow[]): RowCluster[] {
  const byKey = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    const list = byKey.get(row.group.key);
    if (list) list.push(row);
    else byKey.set(row.group.key, [row]);
  }
  return [...byKey.values()].map((list) => {
    const group = list[0]!.group;
    return {
      group,
      rows: list,
      headline: plural(list.length, group.one, group.many),
      total: clusterTotal(group, list),
    };
  });
}

const MISMATCH_TITLE: Record<MismatchKind, string> = {
  sin_pago: 'Orden cobrada sin pago registrado',
  moneda: 'Moneda del cobro distinta a la de la orden',
  monto: 'Monto cobrado distinto al de la orden',
};

const MISMATCH_GROUP: Record<MismatchKind, Omit<RowGroup, 'key'>> = {
  sin_pago: {
    one: 'orden cobrada sin pago registrado',
    many: 'órdenes cobradas sin pago registrado',
    total: 'expected',
  },
  moneda: {
    one: 'orden con moneda de cobro distinta',
    many: 'órdenes con moneda de cobro distinta',
    total: null,
  },
  monto: {
    one: 'orden con monto cobrado distinto',
    many: 'órdenes con monto cobrado distinto',
    total: 'difference',
    totalNote: 'de diferencia',
  },
};

export function mismatchRow(item: Mismatch): ReviewRow {
  const { kind } = item;
  const lessOrMore =
    item.difference == null || !isOff(item.difference)
      ? null
      : item.difference < 0
        ? `Se cobró ${money(Math.abs(item.difference), item.expectedCurrency)} de menos.`
        : `Se cobró ${money(item.difference, item.expectedCurrency)} de más.`;
  const detail =
    kind === 'sin_pago'
      ? 'La orden figura como pagada, pero no tiene un cobro asociado.'
      : kind === 'moneda'
        ? `Banorte cobró en ${item.settledCurrency}; la orden está en ${item.expectedCurrency}.`
        : [
            `Banorte liquidó ${money(item.settled, item.settledCurrency ?? item.expectedCurrency)}; la orden era de ${money(item.expected, item.expectedCurrency)}.`,
            lessOrMore,
          ]
            .filter(Boolean)
            .join(' ');
  const nextStep = item.devuelta
    ? 'El cobro ya se devolvió. Confirma en el portal de pagos que salió completo.'
    : kind === 'sin_pago'
      ? 'Abre la orden y busca su folio en el portal de Banorte.'
      : kind === 'moneda'
        ? 'Abre la orden y confirma la moneda del cobro en el portal de Banorte.'
        : item.difference != null && item.difference > 0
          ? 'Abre la orden, confirma el monto en Banorte y devuelve la diferencia.'
          : 'Abre la orden y confirma el monto en el portal de Banorte.';
  return {
    key: `m-${item.orderId}`,
    kind: 'mismatch',
    group: { key: `m-${kind}-${item.expectedCurrency}`, ...MISMATCH_GROUP[kind] },
    filter: kind === 'sin_pago' ? 'sin_pago' : 'distinto',
    folio: item.publicId,
    orderId: item.orderId,
    orderStatus: item.status || null,
    devuelta: item.devuelta,
    title: MISMATCH_TITLE[kind],
    detail,
    nextStep,
    currency: item.expectedCurrency,
    expected: item.expected,
    settled: item.settled,
    // Con otra moneda, restar importes no dice nada: la diferencia no se pinta.
    difference: kind === 'moneda' ? null : item.difference,
    settledCurrency: item.settledCurrency,
    date: item.createdAt,
  };
}

// ---------------------------------------------------------------- incidencias

export type Incident = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string | null;
  meta: Record<string, unknown>;
};

export const INCIDENT_FILTERS: { id: string; label: string }[] = [
  { id: 'payment.settlement_mismatch', label: 'Pago descuadrado' },
  { id: 'payment.late_settlement', label: 'Pago tardío' },
  { id: 'order.insufficient_inventory', label: 'Sin boletos' },
  { id: 'payment.duplicate_settlement', label: 'Cobro doble' },
  { id: 'order.settlement_failed', label: 'Cobrado sin boletos' },
  { id: 'order.capture_uncertain', label: 'Cobro incierto' },
];

export function readIncidents(raw: unknown): { rows: Incident[]; hasMore: boolean } {
  const page = readListPage(raw);
  const rows: Incident[] = [];
  for (const item of page.items) {
    const row = asRecord(item);
    const id = readString(row.id);
    const action = readString(row.action);
    if (!id || !action) continue;
    rows.push({
      id,
      action,
      entityType: readString(row.entityType) ?? '',
      entityId: readString(row.entityId),
      createdAt: readString(row.createdAt),
      meta: asRecord(row.metadata),
    });
  }
  return { rows, hasMore: page.hasMore };
}

export function incidentRow(item: Incident): ReviewRow {
  const { meta } = item;
  const isOrder = item.entityType === 'Order';
  const isMembership = item.entityType === 'MembershipCheckout';
  const folio =
    readString(meta.orderPublicId) ??
    readString(meta.publicId) ??
    readString(meta.chargePublicId) ??
    (item.entityId ? item.entityId.slice(-8) : '—');
  const currency = (readString(meta.expectedCurrency) ?? 'MXN').toUpperCase();
  const settledCurrencyRaw = readString(meta.settledCurrency);
  let expected = readNumber(meta.expectedAmount);
  let settled = readNumber(meta.settledAmount);
  let difference = expected != null && settled != null ? settled - expected : null;
  let urgent = false;
  const observation = meta.observationMode === true;
  const rawReason = readString(meta.reason) ?? '';
  const rawMessage = readString(meta.message);
  const message = rawMessage && !pareceClaveTecnica(rawMessage) ? rawMessage : null;

  let title: string;
  let detail: string | null;
  let nextStep: string;
  let group: Omit<RowGroup, 'key'>;
  if (item.action === 'payment.settlement_mismatch') {
    const byCurrency = /^moneda/i.test(rawReason);
    group = byCurrency ? MISMATCH_GROUP.moneda : MISMATCH_GROUP.monto;
    title = byCurrency
      ? 'Moneda del cobro distinta a la de la orden'
      : 'Monto cobrado distinto al de la orden';
    const figures =
      !byCurrency && expected != null && settled != null
        ? `Banorte liquidó ${money(settled, currency)}; se esperaban ${money(expected, currency)}. `
        : byCurrency && settledCurrencyRaw
          ? `Banorte cobró en ${settledCurrencyRaw.toUpperCase()}; se esperaba ${currency}. `
          : '';
    detail =
      figures +
      (observation
        ? 'La venta se emitió de todos modos.'
        : 'No se emitieron boletos y la orden quedó por reembolsar.');
    nextStep = observation
      ? 'Abre la orden y confirma el cobro en el portal de Banorte.'
      : 'Abre la orden y devuelve el cobro; luego márcalo como hecho en «Reembolsos por completar».';
  } else if (item.action === 'payment.late_settlement') {
    title = 'Pago tardío: la reserva ya había vencido';
    group = {
      one: 'pago tardío con la reserva vencida',
      many: 'pagos tardíos con la reserva vencida',
      total: 'expected',
    };
    const expectedHolds = readNumber(meta.expectedHolds);
    const activeHolds = readNumber(meta.activeHolds);
    const lost =
      expectedHolds != null && activeHolds != null
        ? Math.max(expectedHolds - activeHolds, 0)
        : null;
    detail =
      (lost != null && expectedHolds != null
        ? `El pago llegó cuando ${lost} de ${expectedHolds} lugares ya no estaban reservados. `
        : 'El pago llegó cuando la reserva ya no estaba activa. ') + 'No se emitieron boletos.';
    nextStep =
      'Abre la orden y devuelve el cobro; luego márcalo como hecho en «Reembolsos por completar».';
  } else if (item.action === 'order.insufficient_inventory') {
    title = 'Pagó, pero ya no había boletos';
    group = {
      one: 'orden pagada sin boletos disponibles',
      many: 'órdenes pagadas sin boletos disponibles',
      total: 'expected',
    };
    const asked = readNumber(meta.requestedQuantity);
    const issued = readNumber(meta.issuedQuantity);
    detail =
      'El pago entró y el inventario ya no alcanzaba. No se emitieron boletos.' +
      (asked != null && issued != null ? ` Pidió ${asked}, había ${issued}.` : '');
    nextStep =
      'Abre la orden y devuelve el cobro; luego márcalo como hecho en «Reembolsos por completar».';
  } else {
    const texto = textoDeIncidente(item.action, meta, message);
    title = texto.title;
    detail = texto.detail;
    nextStep = texto.nextStep;
    group = texto.group;
    urgent = texto.urgent;
    if (texto.cifras) {
      expected = texto.cifras.expected;
      settled = texto.cifras.settled;
      difference = texto.cifras.difference;
    }
  }

  return {
    key: `i-${item.id}`,
    kind: 'incident',
    urgent: urgent || undefined,
    group: { key: `i-${item.action}-${title}-${currency}`, ...group },
    filter: item.action,
    folio,
    orderId: isOrder ? item.entityId : null,
    orderStatus: null,
    title,
    detail,
    nextStep: isMembership ? 'Revisa el cobro en el portal de Banorte.' : nextStep,
    currency,
    expected,
    settled,
    difference,
    settledCurrency: settledCurrencyRaw ? settledCurrencyRaw.toUpperCase() : null,
    date: item.createdAt,
    incident: { action: item.action, origin: isMembership ? 'Compra de membresía' : null },
  };
}

// ---------------------------------------------------------------- reembolsos por completar

export const URGENT_HOURS = 24;

export function readPendingRefunds(raw: unknown): { rows: ReviewRow[]; hasMore: boolean } {
  const page = readListPage(raw);
  const rows: ReviewRow[] = [];
  for (const item of page.items) {
    const row = asRecord(item);
    const id = readString(row.id);
    if (!id) continue;
    const order = asRecord(row.order);
    const amount = readNumber(row.amount) ?? 0;
    const currency = (readString(row.currency) ?? 'MXN').toUpperCase();
    const hours = readNumber(row.pendingForHours);
    const reason = readString(row.reason) ?? '';
    const eventTitle = readString(asRecord(order.event).title);
    const reasonText = refundReasonLabel(reason) || 'Reembolso pendiente';
    rows.push({
      key: `r-${id}`,
      kind: 'refund',
      group: {
        key: `r-${reason}-${currency}`,
        one: `reembolso: ${reasonText.toLowerCase()}`,
        many: `reembolsos: ${reasonText.toLowerCase()}`,
        total: 'refund',
      },
      filter: hours != null && hours >= URGENT_HOURS ? 'urgente' : 'reciente',
      folio: readString(order.publicId) ?? id,
      orderId: readString(order.id),
      orderStatus: readString(order.status),
      title: reasonText,
      detail: eventTitle,
      nextStep:
        'Devuelve el dinero en el portal de Banorte y marca aquí el reembolso como hecho, con su referencia.',
      currency,
      expected: null,
      settled: null,
      difference: null,
      settledCurrency: null,
      date: readString(row.requestedAt),
      refund: {
        id,
        amount,
        charged: readNumber(order.chargedAmount),
        hours,
        reason,
        notes: readString(row.notes),
        requestedBy: readString(row.requestedBy),
        buyerName: readString(order.buyerName),
        buyerEmail: readString(order.buyerEmail),
        eventTitle,
        gatewayReference: readString(order.gatewayReference),
      },
    });
  }
  return { rows, hasMore: page.hasMore };
}

export function queryString(params: Record<string, string | number | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') query.set(key, String(value));
  }
  return query.toString();
}
