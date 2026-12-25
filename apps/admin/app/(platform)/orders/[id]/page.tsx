'use client';

/**
 * Detalle de orden.
 *
 * Responde las tres preguntas que llegan a soporte:
 *  1. ¿Dónde se atoró? → línea de tiempo creada → intento → liquidada → emitida.
 *  2. ¿Cuánto se le cobró de verdad? → desglose esperado vs. liquidado, porque
 *     `Payment.amount` ya no es necesariamente `Order.totalAmount`.
 *  3. ¿Se le devolvió el dinero? → reembolsos con su segundo paso a la vista.
 */

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Field, TicketButton, formatTicketAmount } from '@boletera/ui';
import { mixedPaymentLabel } from '@boletera/shared';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability, ordersReadOnly } from '@/lib/permissions';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../../events/_shared/api-state';
import { NotFound } from '../../events/_ticket/NotFound';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { SheetSelect } from '../../events/_ticket/controls';
import styles from '../../events/_ticket/frame.module.scss';
import { formatCount, formatWhen } from '../../events/_ticket/read';
import bt from '../_bt/bt.module.scss';
import {
  REFUND_REASON_OPTIONS,
  channelWord,
  refundReasonWord,
  ticketStatusWord,
} from '../_bt/read';
import {
  formatMoney,
  formatMoneyDelta,
  paymentGatewayWord,
  paymentMethodWord,
  paymentStatusWord,
  toNumber,
} from '../_ui/format';
import {
  buildOrderTimeline,
  checkSettlement,
  isRefundOpen,
  orderStatusMeta,
  refundStatusMeta,
  type PaymentLike,
  type TimelineStep,
} from '../_ui/orderModel';
import { DEVUELTA, fraseDevolucion, type Devolucion } from '../_v4/ordenes';

type Refund = {
  id: string;
  amount: string;
  reason: string;
  status: string;
  notes: string | null;
  requestedBy: string | null;
  processedBy: string | null;
  requestedAt: string;
  processedAt: string | null;
  /** Cuenta que dejó el comprador para devolución SPEI/OXXO. */
  payoutClabe?: string | null;
  payoutAccountHolder?: string | null;
  payoutClabeAt?: string | null;
};

/** Roles que ven la CLABE completa para pagar el reembolso. El resto, últimos 4. */
const CLABE_FULL_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'FINANCE']);
const ADMIN_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

/** Últimos 4 a la vista; el resto con puntos. */
function maskClabe(clabe: string): string {
  return `${'•'.repeat(Math.max(clabe.length - 4, 0))}${clabe.slice(-4)}`;
}

type OrderDetail = {
  id: string;
  publicId: string;
  status: string;
  channel: string;
  subtotal: string | null;
  fees: string | null;
  discountAmount: string | null;
  taxAmount: string | null;
  totalAmount: string;
  commissionAmount: string | null;
  currency: string;
  buyerName: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  paymentMethod: string | null;
  /**
   * Cómo se pagó (el API lo deriva de `posOps`): la venta mixta de taquilla trae `paymentMethod` y `payment.method` en
   * CASH por el total y aquí sus dos partes. Una orden normal trae una sola parte.
   */
  paymentParts?: Array<{ method: string; amount: number }>;
  /** Cobros de más (la orden ya estaba pagada) sin cerrar. */
  cobrosDuplicados?: Array<{
    externalId: string;
    cobroDeLaVenta: string | null;
    monto: number | null;
    fecha: string;
    sinNumero: boolean;
    autorizado: { por: string; fecha: string; esMia: boolean } | null;
  }>;
  posOps?: { affiliateRef?: string; isComp?: boolean; compReason?: string } | null;
  createdAt: string;
  completedAt: string | null;
  refundedAt: string | null;
  /** Cancelada con el dinero ya devuelto: cuánto, cuándo y quién. */
  devolucion?: Devolucion | null;
  event: { id: string; title: string; slug: string };
  payment: (PaymentLike & { id?: string }) | null;
  refunds: Refund[];
  items: {
    id: string;
    quantity: number;
    unitPrice: string;
    unitFees: string | null;
    subtotal: string;
    tickets: {
      id: string;
      code: string;
      status: string;
      section: string | null;
      row: string | null;
      seatNumber: string | null;
    }[];
  }[];
};

/** Boletos que cuentan como emitidos para la línea de tiempo. */
// SOLD es el estado real de un boleto vendido en la base (enum TicketStatus): sin él, una orden completada salía
// con «0 de 1 boletos emitidos».
const ISSUED_TICKET_STATES = new Set(['VALID', 'ISSUED', 'SOLD', 'USED', 'TRANSFERRED', 'SCANNED']);

const STEP_LABEL: Record<TimelineStep['state'], string> = {
  done: 'Listo',
  current: 'En curso',
  pending: 'Pendiente',
  failed: 'Falló',
};

function failMessage(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError) return cause.userMessage;
  if (cause instanceof Error && cause.message) return cause.message;
  return fallback;
}

export default function OrderDetailPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <OrdenBody />
      </AdminFrame>
    </Suspense>
  );
}

function OrdenBody() {
  const params = useParams();
  const id = String(params.id);
  const session = useSession();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const token = session.token;
  const canSee = hasCapability(session.role, 'orders.view');

  useEffect(() => {
    if (!token || !canSee) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    let alive = true;
    setError(null);
    adminApi<OrderDetail>(`/admin/orders/${encodeURIComponent(id)}`, token)
      .then((payload) => {
        if (alive) setOrder(payload);
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, token, canSee, session.status, nonce]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Orden</h1>
          <p className={styles.quiet}>Tu rol no ve órdenes.</p>
        </header>
      </section>
    );
  }
  const missing =
    (error instanceof ApiError && error.isNotFound) || (!loading && token && !error && !order);
  if (missing) {
    return <NotFound title="No encontramos esta orden" href="/orders" linkLabel="Ver órdenes" />;
  }
  if (error) {
    return (
      <ApiErrorView error={error} context="abrir la orden" onRetry={() => setNonce((n) => n + 1)} />
    );
  }
  if (loading || !token || !order) return <p className={styles.quiet}>Cargando orden.</p>;

  return (
    <OrderView
      order={order}
      token={token}
      role={session.role}
      reload={() => setNonce((n) => n + 1)}
    />
  );
}

function OrderView({
  order,
  token,
  role,
  reload,
}: {
  order: OrderDetail;
  token: string;
  role: string | null;
  reload: () => void;
}) {
  const seesFullClabe = CLABE_FULL_ROLES.has(String(role ?? '').toUpperCase());
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('CUSTOMER_REQUEST');
  const [refundNotes, setRefundNotes] = useState('');
  const [references, setReferences] = useState<Record<string, string>>({});
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRefund, setConfirmRefund] = useState(false);
  /** Qué cobro repetido pide confirmación y de qué. */
  const [askDuplicate, setAskDuplicate] = useState<{
    externalId: string;
    paso: 'autorizar' | 'devuelto' | 'mismo';
  } | null>(null);
  const [duplicateReferences, setDuplicateReferences] = useState<Record<string, string>>({});
  /** Instrucción del backend cuando el reembolso queda a medias. */
  const [nextStep, setNextStep] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const currency = (order.currency || 'MXN').toUpperCase();
  /** En pesos va sin el «MXN» en cada renglón (el título de la sección ya lo dice); otra moneda sí lleva su código. */
  const money = (value: string | number | null | undefined, code: string = currency) =>
    code === 'MXN' ? formatTicketAmount(toNumber(value)) : formatMoney(value, code);
  const meta = order.devolucion ? DEVUELTA : orderStatusMeta(order.status);
  const settlement = checkSettlement(order.totalAmount, order.payment, order.currency);
  const tickets = order.items.flatMap((i) => i.tickets);
  const issued = tickets.filter((t) => ISSUED_TICKET_STATES.has(t.status)).length;
  const openRefunds = order.refunds.filter((r) => isRefundOpen(r.status));
  const refundedTotal = order.refunds
    .filter((r) => r.status === 'COMPLETED')
    .reduce((s, r) => s + toNumber(r.amount), 0);

  const timeline = buildOrderTimeline({
    status: order.status,
    createdAt: order.createdAt,
    completedAt: order.completedAt,
    refundedAt: order.refundedAt,
    payment: order.payment,
    refunds: order.refunds,
    ticketCount: tickets.length,
    issuedTicketCount: issued,
  });

  /** Lo que aún se le debe al cliente si la orden quedó en reembolso obligado. */
  const owedToCustomer = Math.max((settlement.settled ?? 0) - refundedTotal, 0);
  /** Lo que todavía se puede devolver: lo cobrado menos lo ya devuelto y lo que está por cerrar (como lo cuenta el API). */
  const openRefundsTotal = openRefunds.reduce((s, r) => s + toNumber(r.amount), 0);
  const refundable = Math.max(
    (settlement.settled ?? toNumber(order.totalAmount)) - refundedTotal - openRefundsTotal,
    0
  );
  const affiliateRef =
    typeof order.posOps?.affiliateRef === 'string' ? order.posOps.affiliateRef : null;
  /** Finanzas abre la ficha solo para leer. */
  const soloLectura = ordersReadOnly(role);
  const canRefund =
    order.status === 'COMPLETED' ||
    order.status === 'PARTIALLY_REFUNDED' ||
    order.status === 'PENDING_REFUND';

  /** El correo es la acción de siempre solo si hay boletos que reenviar; en una orden cerrada es secundaria. */
  const mainIsResend = ['COMPLETED', 'PARTIALLY_REFUNDED', 'PENDING'].includes(order.status);

  function begin(key: string) {
    setBusy(key);
    setActionError(null);
    setNotice(null);
  }

  /** Revisa el monto antes de pedir la confirmación: un dato inválido se dice aquí y no tras confirmar. */
  function refundInputProblem(): string | null {
    const amount = refundAmount.trim() ? Number(refundAmount.replace(/[$,\s]/g, '')) : undefined;
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) {
      return 'El monto a reembolsar debe ser un número mayor que cero.';
    }
    if (amount !== undefined && amount - refundable > 0.009) {
      return `Se pidió devolver ${formatMoney(amount, currency)} y solo quedan ${formatMoney(refundable, currency)} por devolver de esta orden.`;
    }
    if (refundable <= 0.009) return 'Ya no queda nada por devolver en esta orden.';
    return null;
  }

  function prepareRefund() {
    const problem = refundInputProblem();
    setNotice(null);
    setActionError(problem);
    setConfirmRefund(problem === null);
  }

  async function requestRefund() {
    const problem = refundInputProblem();
    if (problem) {
      setActionError(problem);
      return;
    }
    const amount = refundAmount.trim() ? Number(refundAmount.replace(/[$,\s]/g, '')) : undefined;
    begin('refund');
    setNextStep(null);
    try {
      const res = await adminApi<{
        refund: { id: string; status: string; amount: string };
        nextStep?: string | null;
      }>(`/admin/orders/${order.id}/refund`, token, {
        method: 'POST',
        body: JSON.stringify({
          reason: refundReason,
          amount,
          notes: refundNotes.trim() || undefined,
        }),
      });
      if (res.refund?.status === 'COMPLETED') {
        setNotice('Reembolso completado por la pasarela.');
      } else {
        // Camino normal en producción: Banorte no reembolsa por API.
        setNextStep(res.nextStep ?? 'Devuelve el dinero y márcalo como completado aquí.');
        setNotice('Reembolso registrado. Falta devolver el dinero y marcarlo como devuelto.');
      }
      setRefundAmount('');
      setRefundNotes('');
      reload();
    } catch (e) {
      setActionError(failMessage(e, 'No se pudo registrar el reembolso.'));
    } finally {
      setBusy(null);
    }
  }

  async function completeRefund(refundId: string) {
    begin(refundId);
    const ref = (references[refundId] ?? '').trim();
    try {
      await adminApi(`/payments/refunds/${refundId}/complete`, token, {
        method: 'POST',
        body: JSON.stringify({ banorteReference: ref || undefined }),
      });
      setNotice('Reembolso cerrado · inventario liberado.');
      setNextStep(null);
      reload();
    } catch (e) {
      setActionError(failMessage(e, 'No se pudo cerrar el reembolso.'));
    } finally {
      setBusy(null);
    }
  }

  async function resend() {
    begin('resend');
    try {
      await adminApi(`/admin/orders/${order.id}/resend-email`, token, {
        method: 'POST',
        body: '{}',
      });
      setNotice(`Correo reenviado a ${order.buyerEmail ?? 'el comprador'}.`);
    } catch (e) {
      setActionError(failMessage(e, 'No se pudo reenviar el correo.'));
    } finally {
      setBusy(null);
    }
  }

  /** El dinero se devuelve en el portal del banco; aquí queda quién lo apartó y quién lo cerró. */
  async function duplicateStep(externalId: string, paso: 'autorizar' | 'devuelto' | 'mismo') {
    begin('duplicate');
    try {
      await adminApi(`/admin/orders/${order.id}/duplicate-charges`, token, {
        method: 'POST',
        body: JSON.stringify({
          externalId,
          paso,
          reference: duplicateReferences[externalId]?.trim() || undefined,
        }),
      });
      setNotice(
        paso === 'autorizar'
          ? 'Devolución autorizada. Hazla en el portal del banco y márcala aquí.'
          : paso === 'devuelto'
            ? 'El cobro repetido quedó como devuelto.'
            : 'El aviso quedó cerrado: era el mismo cobro.'
      );
      setAskDuplicate(null);
    } catch (e) {
      setActionError(failMessage(e, 'No se pudo registrar.'));
    } finally {
      reload();
      setBusy(null);
    }
  }

  async function cancel() {
    begin('cancel');
    try {
      await adminApi(`/admin/orders/${order.id}/cancel`, token, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelada desde el panel de administración' }),
      });
      setNotice('Orden cancelada. Se liberó el inventario apartado.');
      setConfirmCancel(false);
      reload();
    } catch (e) {
      setActionError(failMessage(e, 'No se pudo cancelar la orden.'));
    } finally {
      setBusy(null);
    }
  }

  // «Mixto · $50 efectivo + $450 tarjeta»: sin esto la venta mixta de taquilla se leía «Efectivo» por el total.
  const mixedPayment = mixedPaymentLabel(order.paymentParts);
  const paymentMethod = order.payment
    ? (mixedPayment ??
      ([
        order.payment.brand,
        order.payment.method ? paymentMethodWord(order.payment.method) : null,
        order.payment.lastFourDigits ? `•••• ${order.payment.lastFourDigits}` : null,
      ]
        .filter(Boolean)
        .join(' · ') ||
        order.paymentMethod ||
        '—'))
    : null;

  // Órdenes guardadas antes del 19-12-2026 podían traer el IVA dentro del total con
  // `taxAmount` en 0: se muestra lo que cierra la cuenta para que la suma cuadre.
  const taxStored = toNumber(order.taxAmount);
  const taxGap =
    toNumber(order.totalAmount) -
    (toNumber(order.subtotal) + toNumber(order.fees) - toNumber(order.discountAmount) + taxStored);
  const taxShown = taxStored + (taxGap > 0.009 ? taxGap : 0);

  const moneyLines = [
    { label: 'Subtotal', amount: toNumber(order.subtotal) },
    { label: 'Cargos por servicio', amount: toNumber(order.fees) },
    ...(toNumber(order.discountAmount) > 0
      ? [{ label: 'Descuento', amount: -toNumber(order.discountAmount) }]
      : []),
    ...(taxShown > 0.009 ? [{ label: 'IVA', amount: taxShown }] : []),
  ];

  return (
    <section>
      <header className={styles.sectionHead}>
        <div className={bt.actions}>
          <TicketButton variant="ghost" onClick={() => router.push('/orders')}>
            Órdenes
          </TicketButton>
        </div>
        <h1 className={styles.sectionTitle}>
          Orden <span className={styles.mono}>{order.publicId}</span>
        </h1>
        <p className={styles.quiet}>
          {order.event.title} · {order.buyerName || 'Sin nombre'}
        </p>
      </header>

      {order.status === 'PENDING_REFUND' ? (
        <p className={styles.danger} role="alert">
          Cobrado sin boleto, por reembolsar: el cobro se liquidó pero no se emitieron boletos. Hay
          que devolver {formatMoney(owedToCustomer, settlement.currency)}
          {refundedTotal > 0
            ? ` (ya se devolvieron ${formatMoney(refundedTotal, settlement.currency)})`
            : ''}
          .
        </p>
      ) : null}
      {(order.cobrosDuplicados ?? []).map((cobro) => {
        const cuanto = cobro.monto === null ? 'el cobro repetido' : money(cobro.monto);
        const pregunta = askDuplicate?.externalId === cobro.externalId ? askDuplicate.paso : null;
        // Apartada por otra persona: solo ella o un administrador la cierran.
        const ajena = !!cobro.autorizado && !cobro.autorizado.esMia;
        const puedeTomar = ajena && ADMIN_ROLES.has(String(role ?? '').toUpperCase());
        const pide = (paso: 'autorizar' | 'devuelto' | 'mismo') =>
          setAskDuplicate({ externalId: cobro.externalId, paso });
        return (
          <div key={cobro.externalId} className={styles.danger} role="alert">
            <p>
              Posible cobro doble: llegó un segundo cobro por {cuanto} (referencia{' '}
              {cobro.externalId}, {formatWhen(cobro.fecha)}).{' '}
              {cobro.cobroDeLaVenta ? `La venta se pagó con ${cobro.cobroDeLaVenta}.` : null}{' '}
              {cobro.sinNumero
                ? 'El aviso del banco llegó sin número: puede ser el mismo cobro.'
                : null}
            </p>
            {cobro.autorizado ? (
              <p>
                Devolución autorizada por {cobro.autorizado.por} (
                {formatWhen(cobro.autorizado.fecha)}).{' '}
                {ajena ? 'No la devuelvas tú: ya la tiene esa persona.' : null}
              </p>
            ) : null}
            {cobro.autorizado && !ajena && !soloLectura ? (
              <Field
                label="Referencia del banco"
                hint="Opcional."
                value={duplicateReferences[cobro.externalId] ?? ''}
                onChange={(e) =>
                  setDuplicateReferences((all) => ({ ...all, [cobro.externalId]: e.target.value }))
                }
              />
            ) : null}
            {pregunta === 'autorizar' ? (
              <p>
                {cobro.autorizado
                  ? `Tómala solo si ya confirmaste con ${cobro.autorizado.por} que no la ha pagado.`
                  : 'Comprueba antes en el portal del banco que hay dos cargos. Al autorizar queda apartada a tu nombre para que nadie más la pague.'}
              </p>
            ) : null}
            {pregunta === 'devuelto' ? (
              <p>Confirma solo si el dinero ya salió en el banco: el aviso se cierra.</p>
            ) : null}
            {pregunta === 'mismo' ? (
              <p>Solo si en el banco hay un único cargo. El aviso se cierra sin devolver dinero.</p>
            ) : null}
            {!soloLectura && (!ajena || puedeTomar) ? (
              <div className={bt.actions}>
                {pregunta ? (
                  <>
                    <TicketButton
                      variant="danger"
                      disabled={busy !== null}
                      onClick={() => void duplicateStep(cobro.externalId, pregunta)}
                    >
                      {pregunta === 'autorizar'
                        ? `${cobro.autorizado ? 'Tomar la' : 'Autorizar'} devolución de ${cuanto}`
                        : pregunta === 'devuelto'
                          ? `Confirmar: ya devolví ${cuanto}`
                          : 'Confirmar: es el mismo cobro'}
                    </TicketButton>
                    <TicketButton
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => setAskDuplicate(null)}
                    >
                      Cancelar
                    </TicketButton>
                  </>
                ) : puedeTomar ? (
                  <TicketButton
                    variant="secondary"
                    disabled={busy !== null}
                    onClick={() => pide('autorizar')}
                  >
                    Tomar la devolución
                  </TicketButton>
                ) : (
                  <>
                    <TicketButton
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() => pide(cobro.autorizado ? 'devuelto' : 'autorizar')}
                    >
                      {cobro.autorizado ? `Ya devolví ${cuanto}` : 'Devolver'}
                    </TicketButton>
                    <TicketButton
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => pide('mismo')}
                    >
                      Es el mismo cobro
                    </TicketButton>
                  </>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
      {settlement.mismatch ? (
        <p className={styles.danger} role="alert">
          Lo liquidado no coincide con el total. La orden esperaba{' '}
          {formatMoney(settlement.expected, settlement.currency)} y la pasarela liquidó{' '}
          {formatMoney(settlement.settled ?? 0, settlement.currency)} (
          {formatMoneyDelta(settlement.difference, settlement.currency)}). Concilia contra el estado
          de cuenta antes de liquidar al promotor.
        </p>
      ) : null}
      {openRefunds.length > 0 ? (
        <p className={styles.quiet}>
          {formatCount(openRefunds.length)}{' '}
          {openRefunds.length === 1 ? 'reembolso por cerrar' : 'reembolsos por cerrar'}.
        </p>
      ) : null}

      <div className={bt.summary}>
        <div className={bt.summaryCell}>
          <p className={bt.summaryLabel}>Estado</p>
          <p className={`${bt.summaryValue} ${bt[`tone_${meta.tone}`] ?? ''}`}>{meta.label}</p>
          <p className={bt.summaryHint}>
            {order.devolucion
              ? fraseDevolucion(
                  money(order.devolucion.monto, order.devolucion.moneda),
                  formatWhen(order.devolucion.fecha),
                  order.devolucion.por ?? null
                )
              : meta.hint}
          </p>
        </div>
        <div className={bt.summaryCell}>
          <p className={bt.summaryLabel}>Total de la orden · {currency}</p>
          <p className={`${bt.summaryValue} ${bt.summaryMoney}`}>{money(order.totalAmount)}</p>
          <p className={bt.summaryHint}>
            {settlement.settled === null
              ? 'Sin pago registrado'
              : `Cobrado ${money(settlement.settled, settlement.currency)}`}
            {refundedTotal > 0 ? ` · devuelto ${money(refundedTotal)}` : ''}
          </p>
        </div>
        <div className={bt.summaryActions}>
          {soloLectura ? null : (
            <TicketButton
              variant={mainIsResend ? 'primary' : 'secondary'}
              disabled={busy !== null}
              onClick={() => void resend()}
            >
              {busy === 'resend' ? 'Reenviando' : 'Reenviar correo'}
            </TicketButton>
          )}
          {canRefund && !soloLectura ? (
            <TicketButton
              variant="secondary"
              disabled={busy !== null}
              onClick={() =>
                document.getElementById('reembolsos')?.scrollIntoView({ behavior: 'smooth' })
              }
            >
              Reembolsar
            </TicketButton>
          ) : null}
          {order.status === 'PENDING' && !soloLectura ? (
            confirmCancel ? (
              <>
                <TicketButton
                  variant="danger"
                  disabled={busy !== null}
                  onClick={() => void cancel()}
                >
                  {busy === 'cancel'
                    ? 'Cancelando'
                    : `Cancelar ${order.publicId} y liberar inventario`}
                </TicketButton>
                <TicketButton
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => setConfirmCancel(false)}
                >
                  No cancelar
                </TicketButton>
              </>
            ) : (
              <TicketButton
                variant="danger"
                disabled={busy !== null}
                onClick={() => setConfirmCancel(true)}
              >
                Cancelar orden
              </TicketButton>
            )
          ) : null}
        </div>
      </div>

      <div className={bt.ficha}>
        <div className={bt.col}>
          <div className={bt.block}>
            <p className={styles.rowTitle}>Comprador y evento</p>
            <div className={styles.rows}>
              <div className={bt.pair}>
                <p className={bt.pairLabel}>Comprador</p>
                <p className={bt.pairValue}>{order.buyerName || 'Sin nombre'}</p>
              </div>
              <div className={bt.pair}>
                <p className={bt.pairLabel}>Correo</p>
                <p className={bt.pairValue}>{order.buyerEmail || 'Sin correo'}</p>
              </div>
              {order.buyerPhone ? (
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Teléfono</p>
                  <p className={bt.pairValue}>{order.buyerPhone}</p>
                </div>
              ) : null}
              <div className={bt.pair}>
                <p className={bt.pairLabel}>Evento</p>
                <p className={bt.pairValue}>{order.event.title}</p>
              </div>
              <div className={bt.pair}>
                <p className={bt.pairLabel}>Canal</p>
                <p className={bt.pairValue}>{channelWord(order.channel)}</p>
              </div>
              {affiliateRef ? (
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Ref. afiliado</p>
                  <p className={bt.pairValue}>{affiliateRef}</p>
                </div>
              ) : null}
              <div className={bt.pair}>
                <p className={bt.pairLabel}>Creada</p>
                <p className={bt.pairValue}>{formatWhen(order.createdAt)}</p>
              </div>
            </div>
          </div>

          <div className={bt.block}>
            <p className={styles.rowTitle}>Línea de tiempo</p>
            <ol className={styles.rows}>
              {timeline.map((step) => (
                <li key={step.key} className={styles.row}>
                  <div className={styles.rowMain}>
                    <p className={styles.rowTitle}>{step.label}</p>
                    <p className={styles.rowMeta}>
                      {[step.at ? formatWhen(step.at) : null, step.detail]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </p>
                  </div>
                  <span />
                  <p
                    className={
                      step.state === 'failed'
                        ? styles.danger
                        : step.state === 'done'
                          ? styles.quiet
                          : styles.tertiary
                    }
                  >
                    {STEP_LABEL[step.state]}
                  </p>
                </li>
              ))}
            </ol>
          </div>

          <div className={bt.block}>
            <p className={styles.rowTitle}>
              Boletos · {formatCount(tickets.length)}
              {tickets.length > 0 ? ` (${formatCount(issued)} emitidos)` : ''}
            </p>
            {tickets.length === 0 ? (
              <p className={styles.quiet}>
                Esta orden no tiene boletos emitidos.
                {order.status === 'PENDING_REFUND'
                  ? ' Se cobró y no se emitieron: falta reembolsar.'
                  : order.status === 'REFUNDED'
                    ? ' Se anularon con el reembolso y los lugares quedaron libres.'
                    : ''}
              </p>
            ) : (
              <ul className={styles.rows}>
                {tickets.map((t) => (
                  <li key={t.id} className={styles.row}>
                    <div className={styles.rowMain}>
                      {t.code ? <p className={styles.mono}>{t.code}</p> : null}
                      <p className={styles.rowMeta}>
                        {[
                          t.section,
                          t.row && `Fila ${t.row}`,
                          t.seatNumber && `Asiento ${t.seatNumber}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'General'}
                      </p>
                    </div>
                    <span />
                    <p className={styles.quiet}>{ticketStatusWord(t.status)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className={bt.col}>
          <div className={bt.block}>
            <p className={styles.rowTitle}>Dinero · {currency}</p>
            <div className={styles.rows}>
              {moneyLines.map((line) => (
                <div key={line.label} className={bt.pair}>
                  <p className={bt.pairLabel}>{line.label}</p>
                  <p className={bt.pairValue}>{money(line.amount)}</p>
                </div>
              ))}
              <div className={`${bt.pair} ${bt.pairTotal}`}>
                <p className={bt.pairLabel}>Total de la orden</p>
                <p className={bt.pairValue}>{money(order.totalAmount)}</p>
              </div>
              <div className={bt.pair}>
                <p className={bt.pairLabel}>Cobrado (liquidado por la pasarela)</p>
                <p className={bt.pairValue}>
                  {settlement.settled === null
                    ? 'Sin pago registrado'
                    : money(settlement.settled, settlement.currency)}
                </p>
              </div>
              {settlement.mismatch ? (
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Diferencia</p>
                  <p className={`${bt.pairValue} ${styles.danger}`}>
                    {formatMoneyDelta(settlement.difference, settlement.currency)}
                  </p>
                </div>
              ) : null}
              {refundedTotal > 0 ? (
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Reembolsado (completado)</p>
                  <p className={`${bt.pairValue} ${styles.out}`}>
                    −{money(refundedTotal, settlement.currency)}
                  </p>
                </div>
              ) : null}
              {canRefund && refundedTotal > 0 ? (
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Aún se puede devolver</p>
                  <p className={bt.pairValue}>{money(refundable)}</p>
                </div>
              ) : null}
              {toNumber(order.commissionAmount) > 0 ? (
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Comisión de la plataforma</p>
                  <p className={bt.pairValue}>{money(order.commissionAmount)}</p>
                </div>
              ) : null}
            </div>
          </div>

          <div className={bt.block}>
            <p className={styles.rowTitle}>Pago</p>
            {order.payment ? (
              <div className={styles.rows}>
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Pasarela</p>
                  <p className={bt.pairValue}>{paymentGatewayWord(order.payment.gateway)}</p>
                </div>
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Estado</p>
                  <p className={bt.pairValue}>{paymentStatusWord(order.payment.status)}</p>
                </div>
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Método</p>
                  <p className={bt.pairValue}>{paymentMethod}</p>
                </div>
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Referencia</p>
                  <p className={`${bt.pairValue} ${styles.mono}`}>
                    {order.payment.externalId ?? '—'}
                  </p>
                </div>
                <div className={bt.pair}>
                  <p className={bt.pairLabel}>Liquidado</p>
                  <p className={bt.pairValue}>{formatWhen(order.payment.processedAt)}</p>
                </div>
                {order.payment.errorMessage ? (
                  <div className={bt.pair}>
                    <p className={bt.pairLabel}>Error de la pasarela</p>
                    <p className={`${bt.pairValue} ${styles.danger}`}>
                      {order.payment.errorMessage}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className={styles.quiet}>
                No hay registro de pago para esta orden
                {order.paymentMethod ? ` (método declarado: ${order.paymentMethod})` : ''}. Si el
                cliente asegura haber pagado, revisa la conciliación SPEI antes de reembolsar.
              </p>
            )}
          </div>

          <div className={bt.block} id="reembolsos">
            <p className={styles.rowTitle}>Reembolsos</p>
            {order.devolucion ? (
              <p className={styles.quiet}>El dinero ya se devolvió.</p>
            ) : order.status === 'CANCELLED' || order.status === 'EXPIRED' ? (
              <p className={styles.quiet}>
                Esta orden se cerró antes de cobrarse, así que no hay nada que reembolsar.
              </p>
            ) : soloLectura ? null : (
              <p className={styles.quiet}>
                Dos pasos. Paso 1: registrar la solicitud aquí. Paso 2: devolver el dinero (en
                efectivo o en el portal del banco) y marcarlo como devuelto. Sin el paso 2 no consta
                que el dinero haya salido.
              </p>
            )}

            {canRefund && !soloLectura ? (
              <div className={styles.stack}>
                <Field
                  label="Monto"
                  kind="money"
                  hint={
                    refundable > 0
                      ? `Vacío = lo que falta por devolver (${money(refundable)}).`
                      : 'Ya no queda nada por devolver en esta orden.'
                  }
                  placeholder={refundable.toFixed(2)}
                  value={refundAmount}
                  onChange={(e) => {
                    setRefundAmount(e.target.value);
                    setConfirmRefund(false);
                  }}
                />
                <div>
                  <p className={bt.filterLabel}>Motivo</p>
                  <SheetSelect
                    label="Motivo"
                    value={refundReason}
                    placeholder="Motivo"
                    options={REFUND_REASON_OPTIONS}
                    onChange={setRefundReason}
                  />
                </div>
                <Field
                  label="Nota interna"
                  hint="Opcional."
                  value={refundNotes}
                  onChange={(e) => setRefundNotes(e.target.value)}
                />
                {confirmRefund ? (
                  <p className={styles.quiet} role="status">
                    {(() => {
                      const typed = refundAmount.trim()
                        ? Number(refundAmount.replace(/[$,\s]/g, ''))
                        : null;
                      const asked = typed != null && Number.isFinite(typed) ? typed : refundable;
                      const total = asked >= refundable - 0.009;
                      return `Se registrará un reembolso ${total ? 'del resto' : 'parcial'} de ${formatMoney(asked, currency)}${
                        total
                          ? ''
                          : `; quedarán ${formatMoney(Math.max(refundable - asked, 0), currency)} por devolver`
                      }.`;
                    })()}
                  </p>
                ) : null}
                <div className={bt.actions}>
                  {confirmRefund ? (
                    <>
                      <TicketButton
                        variant="secondary"
                        disabled={busy !== null}
                        onClick={() => {
                          setConfirmRefund(false);
                          void requestRefund();
                        }}
                      >
                        {busy === 'refund' ? 'Registrando' : 'Confirmar reembolso'}
                      </TicketButton>
                      <TicketButton
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => setConfirmRefund(false)}
                      >
                        Cancelar
                      </TicketButton>
                    </>
                  ) : (
                    <TicketButton
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={prepareRefund}
                    >
                      Registrar reembolso
                    </TicketButton>
                  )}
                </div>
              </div>
            ) : null}

            {nextStep ? <p className={styles.quiet}>Siguiente paso: {nextStep}</p> : null}

            {order.refunds.length === 0 ? (
              <p className={styles.quiet}>Sin reembolsos registrados para esta orden.</p>
            ) : (
              <ul className={styles.rows}>
                {order.refunds.map((r) => {
                  const rmeta = refundStatusMeta(r.status);
                  const open = isRefundOpen(r.status);
                  return (
                    <li key={r.id} className={styles.stack}>
                      <div className={styles.row}>
                        <div className={styles.rowMain}>
                          <p className={styles.rowTitle}>
                            {rmeta.label} · {refundReasonWord(r.reason)}
                          </p>
                          <p className={styles.rowMeta}>
                            {[
                              `Solicitado ${formatWhen(r.requestedAt)}${r.requestedBy ? ` por ${r.requestedBy}` : ''}`,
                              r.processedAt
                                ? `cerrado ${formatWhen(r.processedAt)}${r.processedBy ? ` por ${r.processedBy}` : ''}`
                                : null,
                              r.notes ? `Nota: ${r.notes}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <p className={styles.rowMeta}>{rmeta.hint}</p>
                          {r.payoutClabe ? (
                            <p className={styles.rowMeta}>
                              Cuenta del cliente:{' '}
                              <span className={styles.mono}>
                                {seesFullClabe ? r.payoutClabe : maskClabe(r.payoutClabe)}
                              </span>
                              {r.payoutAccountHolder ? ` · ${r.payoutAccountHolder}` : ''}
                              {r.payoutClabeAt
                                ? ` · registrada ${formatWhen(r.payoutClabeAt)}`
                                : ''}
                              {seesFullClabe ? '' : ' · Finanzas ve la CLABE completa'}
                            </p>
                          ) : null}
                        </div>
                        <span />
                        <p className={`${styles.figure} ${styles.out}`}>{money(r.amount)}</p>
                      </div>
                      {open && !soloLectura ? (
                        <div className={styles.stack}>
                          <Field
                            label="Referencia de la devolución"
                            hint="Opcional, pero ayuda a conciliar."
                            value={references[r.id] ?? ''}
                            onChange={(e) =>
                              setReferences((current) => ({ ...current, [r.id]: e.target.value }))
                            }
                          />
                          <div className={bt.actions}>
                            <TicketButton
                              variant="secondary"
                              disabled={busy !== null}
                              onClick={() => void completeRefund(r.id)}
                            >
                              {busy === r.id ? 'Cerrando' : 'Paso 2 · Marcar como devuelto'}
                            </TicketButton>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>

      {actionError || notice ? (
        <div className={styles.saveBar}>
          {actionError ? (
            <p className={styles.danger} role="alert">
              {actionError}
            </p>
          ) : (
            <p className={styles.quiet} aria-live="polite">
              {notice}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
