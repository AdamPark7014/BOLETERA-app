'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Field,
  NamedStatus,
  TicketButton,
  TicketState,
  formatDayMonth,
  formatEventDateTime,
} from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { authHeaders, clearSession, getStoredUser, getToken } from '@/lib/auth';
import { formatMoney } from '@/lib/pricing';
import {
  type OrderRefund,
  formatPolicyDate,
  formatShortDate,
  orderHasRefund,
  buyerRefundPolicy,
  refundDeadlines,
  refundFallbackCopy,
  refundMethodLabel,
  refundStatusCopy,
  summarizeRefunds,
} from '@/lib/refund-policy';
import styles from './cuenta.module.scss';
import tabStyles from './cuenta-tabs.module.scss';
import { ResendTicketButton } from '@/app/orders/[publicId]/ResendTicketButton';
import { MySalesSection } from './MySalesSection';
import { MyDataSection } from './MyDataSection';
import { FollowingSection } from './FollowingSection';
import { ReceivedTickets } from './ReceivedTickets';
import { SaleAlertsSection } from './SaleAlertsSection';
import { leerMensaje, mensajeEnEspanol } from '@/lib/api-message';
import { DeleteAccountSection } from './DeleteAccountSection';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
const LOGIN_BACK = '/login?next=%2Fcuenta';

type TicketRow = {
  id: string;
  code: string;
  status: string;
  section?: string | null;
  row?: string | null;
  seatNumber?: string | null;
  /** Ya es de otra persona (transferido o revendido); llega sin código. */
  transferred?: boolean;
};

type OrderRow = {
  id: string;
  publicId: string;
  status: string;
  totalAmount: string;
  createdAt: string;
  event: {
    title: string;
    slug: string;
    startsAt: string;
    venue?: { name: string; city: string } | null;
    /** Un evento caído no puede seguir anunciándose como «próximo». */
    status?: string | null;
    cancelledAt?: string | null;
  };
  organizationId?: string;
  items?: { tickets?: TicketRow[]; quantity?: number }[];
  currency?: string;
  paymentMethod?: string | null;
  /** Momento en que se asentó la devolución: de ahí sale el plazo prometido. */
  refundedAt?: string | null;
  /**
   * Filas de `Refund` de la orden. Con ellas se dice el importe devuelto de
   * verdad —y se separa la bonificación—; sin ellas solo se puede hablar del
   * estado, nunca inventar una cifra.
   */
  refunds?: OrderRefund[] | null;
  settlementBusinessDays?: number | null;
  bankBusinessDays?: number | null;
};

type TransferRow = {
  id: string;
  transferCode: string;
  toEmail: string;
  status: string;
  /** `sent`: la hice yo; `received`: me la mandaron a mi correo. */
  direction?: 'sent' | 'received';
  ticket: { code: string; event: { title: string } };
};

/** Estados de una transferencia en español: el API devuelve constantes en inglés. */
const TRANSFER_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Esperando que la acepten',
  ACCEPTED: 'Aceptada',
  CANCELLED: 'Cancelada',
  EXPIRED: 'Vencida',
};

/** «Nivel 300 · Fila A · Asiento 17» a partir de lo que traiga el boleto; sin lugar, «Entrada general». */
function seatLabel(t: {
  section?: string | null;
  row?: string | null;
  seatNumber?: string | null;
}): string {
  const parts = [
    t.section || null,
    t.row ? `Fila ${t.row}` : null,
    t.seatNumber ? `Asiento ${t.seatNumber}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Entrada general';
}

/** Etiquetas de estado en español: la API devuelve constantes en inglés. */
const ORDER_STATUS_LABEL: Record<string, string> = {
  COMPLETED: 'Pagado',
  PENDING: 'Pendiente',
  PROCESSING: 'Pendiente',
  CANCELLED: 'Cancelada',
  REFUNDED: 'Reembolsado',
  PARTIALLY_REFUNDED: 'Reembolsado',
  PENDING_REFUND: 'Pendiente',
  EXPIRED: 'Vencida',
  FAILED: 'Falló',
};

type MembershipRow = {
  id: string;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | string;
  organizationName: string;
  plan: {
    id: string;
    name: string;
    tier: string;
    description: string | null;
    price: string;
    currency: string;
    billingPeriod: string;
  };
  startedAt: string;
  expiresAt: string;
  canRenew: boolean;
  benefits: {
    id: string;
    name: string;
    description: string | null;
    redemptionLimit: number | null;
  }[];
};

type PendingMembership = {
  publicId: string;
  planName: string;
  amount: string;
  currency: string;
  expiresAt: string;
};

/** «Mi membresía» se carga aparte: si falla, el resto de la cuenta sigue. */
type MembershipState =
  | { kind: 'loading' }
  | { kind: 'ready'; memberships: MembershipRow[]; pending: PendingMembership[] }
  | { kind: 'error' };

const MEMBERSHIP_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Vigente',
  EXPIRED: 'Vencida',
  CANCELLED: 'Cancelada',
};

function billingLabel(period: string) {
  if (period === 'MONTHLY') return 'Mensual';
  if (period === 'SEASON') return 'Temporada';
  return 'Anual';
}

type LoadState = 'loading' | 'ready' | 'expired' | 'error';

type CuentaTab = 'proximos' | 'pasados' | 'ventas' | 'membresia' | 'datos';

/** El título dice dónde estás (antes todas las pestañas decían «Mis boletos»). */
const TAB_TITLE: Record<CuentaTab, string> = {
  proximos: 'Mis boletos',
  pasados: 'Compras anteriores',
  ventas: 'Mis ventas',
  membresia: 'Mi membresía',
  datos: 'Mi cuenta',
};

const CUENTA_TABS: { id: CuentaTab; label: string }[] = [
  { id: 'proximos', label: 'Próximos' },
  { id: 'pasados', label: 'Pasados' },
  { id: 'ventas', label: 'Ventas' },
  { id: 'membresia', label: 'Membresía' },
  { id: 'datos', label: 'Datos' },
];

/**
 * PDF de boletos con la sesión. Un `<a href>` no manda la cabecera
 * `Authorization` y el API respondía 403 al propio comprador; se pide por
 * `fetch` y se entrega el archivo. Si falla, se abre la orden, que tiene su
 * propia descarga y explica qué pasó.
 */
async function downloadTicketsPdf(publicId: string) {
  try {
    const res = await fetch(`${API}/orders/${encodeURIComponent(publicId)}/tickets.pdf`, {
      headers: { ...authHeaders() },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(String(res.status));
    const url = URL.createObjectURL(await res.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `boletos-${publicId}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    window.location.href = `/orders/${encodeURIComponent(publicId)}`;
  }
}

export default function CuentaPage() {
  const router = useRouter();
  const [user, setUser] = useState<ReturnType<typeof getStoredUser>>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  /** Boletos que llegaron por transferencia o reventa (cartera); null = aún no se lee. */
  const [receivedCount, setReceivedCount] = useState<number | null>(null);
  /** Sube con cada lectura de la cuenta (aceptar, transferir…) para que la cartera se vuelva a leer. */
  const [walletKey, setWalletKey] = useState(0);
  const [transferCode, setTransferCode] = useState('');
  const [transferForm, setTransferForm] = useState({ ticketId: '', toEmail: '', message: '' });
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [cfdiOrderId, setCfdiOrderId] = useState('');
  const [cfdiForm, setCfdiForm] = useState({ rfc: '', nombre: '' });
  const [cfdiBusy, setCfdiBusy] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [tab, setTab] = useState<CuentaTab>('proximos');
  const [membership, setMembership] = useState<MembershipState>({ kind: 'loading' });

  // En el teléfono las pestañas se desplazan: la activa siempre queda a la vista (antes «Datos» quedaba fuera).
  useEffect(() => {
    document
      .querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tab, state]);

  // La barra inferior abre «Boletos» o «Cuenta» (?tab=datos) en esta misma página.
  useEffect(() => {
    const valid = (v: string | null): v is CuentaTab => CUENTA_TABS.some((t) => t.id === v);
    const initial = new URLSearchParams(window.location.search).get('tab');
    if (valid(initial)) setTab(initial);
    const on = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      if (valid(next)) setTab(next);
    };
    window.addEventListener('bt:cuenta-tab', on);
    return () => window.removeEventListener('bt:cuenta-tab', on);
  }, []);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 6000);
  }

  /*
   * El JWT dura 2 h y se revoca al cambiar el usuario, así que un 401 aquí es
   * rutina. Antes se tragaba el error y la lista quedaba vacía: parecía que no
   * habías comprado nada. Ahora se distingue sesión caducada de fallo de red y
   * cada caso dice qué hacer.
   */
  const reload = useCallback(async () => {
    const headers = authHeaders();
    try {
      const [ordersRes, transfersRes, membershipRes] = await Promise.all([
        fetch(`${API}/orders/mine`, { headers, cache: 'no-store' }),
        fetch(`${API}/tickets/transfer/mine`, { headers, cache: 'no-store' }),
        fetch(`${API}/memberships/mine`, { headers, cache: 'no-store' }).catch(() => null),
      ]);

      if (membershipRes?.ok) {
        const m = (await membershipRes.json()) as {
          memberships?: MembershipRow[];
          pending?: PendingMembership[];
        };
        setMembership({
          kind: 'ready',
          memberships: m.memberships ?? [],
          pending: m.pending ?? [],
        });
      } else {
        setMembership({ kind: 'error' });
      }

      if (ordersRes.status === 401 || ordersRes.status === 403) {
        clearSession();
        setState('expired');
        return;
      }
      if (!ordersRes.ok) {
        setState('error');
        return;
      }

      // Un boleto transferido o revendido ya no es de esta persona: no cuenta ni se ofrece aquí.
      const rows = (await ordersRes.json()) as OrderRow[];
      setOrders(
        rows.map((order) => ({
          ...order,
          items: order.items?.map((item) => ({
            ...item,
            tickets: item.tickets?.filter((ticket) => !ticket.transferred),
          })),
        }))
      );

      if (transfersRes.ok) {
        const t = (await transfersRes.json()) as {
          sent?: TransferRow[];
          received?: TransferRow[];
        };
        setTransfers([
          ...(t.sent ?? []).map((x) => ({ ...x, direction: 'sent' as const })),
          ...(t.received ?? []).map((x) => ({ ...x, direction: 'received' as const })),
        ]);
      } else {
        setTransfers([]);
      }
      setState('ready');
      setWalletKey((k) => k + 1);
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      router.replace(LOGIN_BACK);
      return;
    }
    setUser(getStoredUser());
    const p = new URLSearchParams(window.location.search);
    const code = p.get('transfer');
    if (code) {
      setTransferCode(code);
      setTab('proximos');
      setShowTools(true);
    }
    if (p.get('membresia') === 'activa') {
      showToast('ok', 'Pago confirmado: tu membresía ya está activa.');
    }
    void reload();
  }, [router, reload]);

  /*
   * Solo lo que el API deja transferir: boleto activo (`SOLD`) y sin otra
   * transferencia pendiente. Antes salían también los publicados en reventa
   * (`RESOLD`), los usados y los ya ofrecidos a alguien, y el comprador se
   * topaba con un error genérico al enviarlos.
   */
  const pendingTransferCodes = new Set(
    transfers.filter((t) => t.status === 'PENDING').map((t) => t.ticket?.code)
  );
  const myTickets = orders.flatMap(
    (o) =>
      o.items?.flatMap((i) =>
        (i.tickets ?? [])
          .filter((t) => (!t.status || t.status === 'SOLD') && !pendingTransferCodes.has(t.code))
          .map((t) => ({
            ...t,
            eventTitle: o.event.title,
          }))
      ) ?? []
  );

  const completedOrders = orders.filter((o) => o.status === 'COMPLETED');

  /** Códigos de los boletos que ya salen en mis propias órdenes: la cartera no los repite. */
  const ownCodes = useMemo(
    () =>
      new Set(
        orders.flatMap((o) => o.items?.flatMap((i) => (i.tickets ?? []).map((t) => t.code)) ?? [])
      ),
    [orders]
  );

  const upcoming = useMemo(() => {
    const now = Date.now();
    return completedOrders
      .filter((o) => new Date(o.event.startsAt).getTime() >= now - 6 * 60 * 60 * 1000)
      .sort((a, b) => new Date(a.event.startsAt).getTime() - new Date(b.event.startsAt).getTime());
  }, [completedOrders]);

  /** Una tarjeta por función: varias compras del mismo evento se agrupan. */
  const upcomingGroups = useMemo(() => {
    const groups = new Map<string, { key: string; orders: typeof upcoming }>();
    for (const order of upcoming) {
      const key = `${order.event.slug ?? order.event.title}|${order.event.startsAt}`;
      const group = groups.get(key);
      if (group) group.orders.push(order);
      else groups.set(key, { key, orders: [order] });
    }
    return Array.from(groups.values());
  }, [upcoming]);

  const past = useMemo(() => {
    const upcomingIds = new Set(upcoming.map((o) => o.publicId));
    return orders.filter((o) => !upcomingIds.has(o.publicId));
  }, [orders, upcoming]);

  /*
   * Reembolsos en curso, arriba y sin abrir orden por orden.
   *
   * Es la pregunta que el comprador viene a hacerse ("¿y mi dinero?") y hasta
   * ahora obligaba a entrar en cada orden a leer un estado en inglés.
   *
   * Manda el estado de la DEVOLUCIÓN, no el de la orden. Son cosas distintas y
   * confundirlas se notaba: una orden `REFUNDED` cuyo envío al banco falló
   * salía aquí como «Reembolso aprobado», que es exactamente lo contrario de
   * lo que había pasado. Y el importe sale de las filas de `Refund`, no del
   * total de la orden, que en una devolución parcial es sencillamente otra
   * cifra.
   */
  const refunds = useMemo(
    () =>
      orders
        .filter((o) => orderHasRefund(o.status) || (o.refunds?.length ?? 0) > 0)
        .map((o) => {
          const currency = o.currency ?? 'MXN';
          const methodLabel = refundMethodLabel(o.paymentMethod);
          const summary = summarizeRefunds(o.refunds);

          // Sin filas de `Refund` no hay importe ni fecha que afirmar: se dice
          // lo que se sabe y se remite al detalle, en vez de fabricar una
          // promesa. (Con el API al día esto es ya el caso raro.)
          if (!summary) {
            const fallback = refundFallbackCopy(o.status);
            return {
              order: o,
              headline: fallback?.headline ?? 'Devolución en proceso',
              tone: fallback?.tone ?? ('progress' as const),
              // En una devolución PARCIAL el total de la orden no es lo que se
              // devuelve: enseñarlo sería afirmar una cifra que nadie calculó.
              amount:
                o.status === 'PARTIALLY_REFUNDED' ? null : formatMoney(o.totalAmount, currency),
              compensation: null,
              when:
                `Vuelve por ${methodLabel}. Te avisamos por correo en cuanto quede ` +
                'autorizado, con el importe y la fecha.',
            };
          }

          // El plazo cuenta desde que se asentó la devolución, no desde hoy:
          // si contara desde el render, la fecha se correría en cada recarga.
          const anchor = summary.requestedAt ?? (o.refundedAt ? new Date(o.refundedAt) : null);
          const deadlines = anchor
            ? refundDeadlines(
                anchor,
                buyerRefundPolicy(o.settlementBusinessDays, o.bankBusinessDays)
              )
            : null;
          const copy = refundStatusCopy(summary.status, {
            methodLabel,
            sentBy: deadlines ? formatPolicyDate(deadlines.sentBy) : '—',
            visibleBy: deadlines ? formatPolicyDate(deadlines.visibleBy) : '—',
          });

          return {
            order: o,
            headline: copy.headline,
            tone: copy.tone,
            amount: formatMoney(summary.refundedTotal, currency),
            // La bonificación del art. 92 Bis se cuenta aparte: sumarla al
            // reembolso borraría la distinción que la ley establece —una repara
            // el cobro, la otra indemniza— y abultaría la devolución.
            compensation:
              summary.compensationTotal > 0
                ? formatMoney(summary.compensationTotal, currency)
                : null,
            when:
              // Con el envío fallado o en aclaración no hay fecha que prometer.
              copy.tone === 'alert'
                ? `Vuelve por ${methodLabel}. Te escribimos en cuanto haya novedad.`
                : deadlines
                  ? `Lo verás abonado a más tardar el ${formatPolicyDate(deadlines.visibleBy)}, ` +
                    `por ${methodLabel}.`
                  : `Vuelve por ${methodLabel}.`,
          };
        }),
    [orders]
  );

  /** Cualquier mutación puede toparse con la sesión caducada a mitad de camino. */
  function handleAuthFailure(res: Response) {
    if (res.status === 401 || res.status === 403) {
      clearSession();
      setState('expired');
      return true;
    }
    return false;
  }

  async function acceptTransfer(e: FormEvent) {
    e.preventDefault();
    const res = await fetch(`${API}/tickets/transfer/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ transferCode }),
    });
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      showToast(
        'err',
        await leerMensaje(
          res,
          'No pudimos aceptar la transferencia. Revisa que el código sea correcto.'
        )
      );
      return;
    }
    setTransferCode('');
    showToast('ok', 'Transferencia aceptada. El boleto ya está en tu cuenta.');
    void reload();
  }

  async function sendTransfer(e: FormEvent) {
    e.preventDefault();
    if (!transferForm.ticketId) return;
    const res = await fetch(`${API}/tickets/transfer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(transferForm),
    });
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      showToast(
        'err',
        await leerMensaje(res, 'No pudimos enviar la transferencia. Inténtalo de nuevo.')
      );
      return;
    }
    setTransferForm({ ticketId: '', toEmail: '', message: '' });
    showToast('ok', 'Transferencia enviada: el destinatario recibirá un código por correo.');
    void reload();
  }

  async function requestCfdi(e: FormEvent) {
    e.preventDefault();
    if (!cfdiOrderId) return;
    setCfdiBusy(true);
    try {
      const order = orders.find((o) => o.publicId === cfdiOrderId);
      const res = await fetch(`${API}/orders/${cfdiOrderId}/cfdi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          receptorRfc: cfdiForm.rfc,
          receptorNombre: cfdiForm.nombre,
          orderId: order?.id,
        }),
      });
      if (handleAuthFailure(res)) return;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(
          'err',
          mensajeEnEspanol(data.message, 'No pudimos pedir la factura. Inténtalo más tarde.')
        );
        return;
      }
      showToast('ok', data.sandbox ? `CFDI de prueba: ${data.uuid}` : `CFDI: ${data.uuid}`);
      setCfdiForm({ rfc: '', nombre: '' });
    } finally {
      setCfdiBusy(false);
    }
  }

  async function cancelTransfer(id: string) {
    const res = await fetch(`${API}/tickets/transfer/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: { ...authHeaders() },
    });
    if (handleAuthFailure(res)) return;
    if (!res.ok) {
      showToast(
        'err',
        await leerMensaje(res, 'No pudimos cancelar la transferencia. Inténtalo de nuevo.')
      );
      return;
    }
    showToast('ok', 'Transferencia cancelada. El boleto sigue siendo tuyo.');
    void reload();
  }

  function logout() {
    // El token no tiene estado en el servidor (`POST /auth/logout` solo responde ok): salir es borrarlo aquí.
    clearSession();
    router.push('/');
  }

  // Sesión vencida: se limpia la local (el encabezado deja de mostrar la cuenta)
  // y se va directo a entrar; al volver, regresa aquí.
  useEffect(() => {
    if (state !== 'expired') return;
    clearSession();
    router.replace(LOGIN_BACK);
  }, [state, router]);

  return (
    <div className={styles.shell}>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        {toast && (
          // Flotante: el aviso salía arriba de todo y quien pedía factura o transfería, 1,700 px más abajo, no lo veía.
          <p
            className={`${toast.type === 'ok' ? styles.toastOk : styles.toastErr} ${styles.toastFloat}`}
            role={toast.type === 'ok' ? 'status' : 'alert'}
          >
            {toast.text}
          </p>
        )}

        <header className={styles.hero}>
          <h1>{TAB_TITLE[tab]}</h1>
        </header>

        {(state === 'ready' || state === 'loading') && (
          <nav className={tabStyles.cuentaTabs} aria-label="Secciones de tu cuenta" role="tablist">
            {CUENTA_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                className={tabStyles.cuentaTab}
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}

        {state === 'ready' && tab === 'proximos' && upcomingGroups[0] ? (
          <section className={tabStyles.featuredNext} aria-labelledby="next-title">
            <p className={styles.eyebrow}>Próximo evento</p>
            <h2 id="next-title" className={styles.walletTitle}>
              {upcomingGroups[0].orders[0].event.title}
            </h2>
            <p className={styles.hint}>
              {formatEventDateTime(upcomingGroups[0].orders[0].event.startsAt)}
              {upcomingGroups[0].orders[0].event.venue?.name
                ? ` · ${upcomingGroups[0].orders[0].event.venue.name}`
                : ''}
            </p>
            <TicketButton
              type="button"
              onClick={() => router.push(`/orders/${upcomingGroups[0].orders[0].publicId}`)}
            >
              Ver QR
            </TicketButton>
          </section>
        ) : null}

        {state === 'expired' ? (
          <section className={styles.sessionExpired} role="alert" aria-labelledby="expired-title">
            <h2 id="expired-title">Tu sesión terminó</h2>
            <Link href={LOGIN_BACK} className={styles.browse}>
              Volver a entrar
            </Link>
          </section>
        ) : state === 'error' ? (
          <section className={styles.loadError} role="alert" aria-labelledby="error-title">
            <h2 id="error-title">No pudimos cargar tus boletos</h2>
            <p>
              Puede ser tu conexión o algo temporal de nuestro lado. Tus compras no se pierden:
              vuelve a intentarlo.
            </p>
            <button
              type="button"
              className={styles.retry}
              onClick={() => {
                setState('loading');
                void reload();
              }}
            >
              Reintentar
            </button>
          </section>
        ) : (
          <>
            {refunds.length > 0 && (tab === 'proximos' || tab === 'pasados') && (
              <section className={styles.refunds} aria-labelledby="refunds-title">
                <h2 id="refunds-title">
                  Tu dinero de vuelta ({refunds.length}
                  {refunds.length === 1 ? ' orden' : ' órdenes'})
                </h2>
                <ul className={styles.refundList}>
                  {refunds.map(({ order, headline, tone, amount, compensation, when }) => (
                    <li key={order.publicId}>
                      <div className={styles.refundMain}>
                        <p className={styles.refundEvent}>{order.event.title}</p>
                        {/*
                          El estado va en palabras, no solo en color: el tono es
                          apoyo visual y nunca el único portador del significado
                          (WCAG 1.4.1).
                        */}
                        <p
                          className={
                            tone === 'alert'
                              ? `${styles.refundState} ${styles.refundStateAlert}`
                              : styles.refundState
                          }
                        >
                          {headline}
                        </p>
                        <p className={styles.refundWhen}>{when}</p>
                      </div>
                      <div className={styles.refundSide}>
                        {/* Sin importe conocido no se escribe una cifra falsa. */}
                        {amount ? <strong>{amount}</strong> : <strong aria-hidden="true">—</strong>}
                        {compensation && (
                          <span className={styles.refundBonus}>
                            + {compensation} de bonificación
                          </span>
                        )}
                        <Link href={`/orders/${order.publicId}`} className={styles.refundLink}>
                          Ver detalle
                          <span className={styles.srOnly}>
                            {' '}
                            del reembolso de {order.event.title}
                          </span>
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {tab === 'ventas' ? <MySalesSection /> : null}

            {tab === 'membresia' ? (
              <section className={styles.section} aria-labelledby="membership-title">
                <h2 id="membership-title" className={styles.srOnly}>
                  Mi membresía
                </h2>
                {membership.kind === 'loading' && (
                  <p className={styles.loading} role="status">
                    Cargando tu membresía…
                  </p>
                )}
                {membership.kind === 'error' && (
                  <p className={styles.hint} role="alert">
                    No pudimos cargar tu membresía. Tus boletos no se ven afectados; recarga para
                    intentarlo de nuevo.
                  </p>
                )}
                {membership.kind === 'ready' &&
                  membership.memberships.length === 0 &&
                  membership.pending.length === 0 && (
                    <div className={styles.membershipEmpty}>
                      <p className={styles.hint}>
                        No tienes membresía. Con un plan tienes preventa y beneficios en cada
                        evento.
                      </p>
                      <Link href="/membresias" className={styles.browse}>
                        Ver planes
                      </Link>
                    </div>
                  )}
                {membership.kind === 'ready' && membership.pending.length > 0 && (
                  <ul className={styles.list}>
                    {membership.pending.map((p) => (
                      <li key={p.publicId}>
                        <div>
                          <strong>{p.planName}</strong>
                          <span className={styles.status}>Pendiente de pago</span>
                        </div>
                        <p>
                          {formatMoney(p.amount, p.currency)} · paga antes del{' '}
                          {formatShortDate(p.expiresAt)}
                        </p>
                        <div className={styles.orderLinks}>
                          <Link href={`/membresias/pago/${p.publicId}`}>Continuar pago</Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {membership.kind === 'ready' &&
                  membership.memberships.map((m) => (
                    <article key={m.id} className={styles.membershipCard}>
                      <div className={styles.membershipHead}>
                        <div>
                          <p className={styles.eyebrow}>
                            {m.organizationName} · {m.plan.tier} ·{' '}
                            {billingLabel(m.plan.billingPeriod)}
                          </p>
                          <strong className={styles.walletTitle}>{m.plan.name}</strong>
                        </div>
                        {m.status === 'ACTIVE' ? (
                          <NamedStatus status="pagado" />
                        ) : (
                          <span className={styles.status}>
                            {MEMBERSHIP_STATUS_LABEL[m.status] ?? m.status}
                          </span>
                        )}
                      </div>
                      <p className={styles.membershipFacts}>
                        <span>
                          {m.status === 'ACTIVE' ? 'Vigente hasta' : 'Venció el'}{' '}
                          {formatShortDate(m.expiresAt)}
                        </span>
                        <span>{formatMoney(m.plan.price, m.plan.currency)}</span>
                      </p>
                      {m.benefits.length > 0 ? (
                        <ul className={styles.membershipBenefits} aria-label="Beneficios">
                          {m.benefits.map((b) => (
                            <li key={b.id}>
                              <span>{b.name}</span>
                              {b.redemptionLimit != null && (
                                <small>
                                  {b.redemptionLimit} {b.redemptionLimit === 1 ? 'uso' : 'usos'}
                                </small>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.hint}>Este plan aún no tiene beneficios publicados.</p>
                      )}
                      {m.canRenew && (
                        <Link href="/membresias" className={styles.browse}>
                          {m.status === 'ACTIVE' ? 'Renovar membresía' : 'Volver a contratar'}
                        </Link>
                      )}
                    </article>
                  ))}
              </section>
            ) : null}

            {/* Sin compras propias y con boletos recibidos, esta sección iría vacía y solo sumaría un hueco. */}
            {tab === 'proximos' &&
            (state !== 'ready' || upcomingGroups.length > 0 || receivedCount === 0) ? (
              <section className={styles.wallet} aria-labelledby="wallet-title">
                {/* Ya lo dice la pestaña «Próximos»: el título queda para lectores de pantalla. */}
                <h2 id="wallet-title" className={styles.srOnly}>
                  Próximos boletos
                </h2>

                {state === 'loading' && (
                  <p className={styles.loading} role="status">
                    Cargando tus boletos…
                  </p>
                )}

                {state === 'ready' && upcomingGroups.length === 0 && receivedCount === 0 && (
                  <TicketState
                    title="Aún no tienes boletos próximos"
                    action={
                      <Link href="/" className="bt-action">
                        Ver cartelera
                      </Link>
                    }
                  />
                )}

                <ul className={styles.walletList}>
                  {upcomingGroups.map((group, index) => {
                    const o = group.orders[0];
                    const when = new Date(o.event.startsAt);
                    const tickets = group.orders.flatMap(
                      (order) => order.items?.flatMap((i) => i.tickets ?? []) ?? []
                    );
                    const count =
                      tickets.length ||
                      group.orders.reduce(
                        (sum, order) =>
                          sum + (order.items?.reduce((s, i) => s + (i.quantity ?? 0), 0) ?? 0),
                        0
                      );
                    const cancelled = o.event.status === 'CANCELLED';
                    const actionLabel = cancelled ? 'Ver reembolso' : 'Ver boletos';
                    return (
                      <li key={group.key} className={styles.walletCard}>
                        <div className={styles.walletDateBlock} aria-hidden="true">
                          <strong>{formatDayMonth(when).split(' ')[0]}</strong>
                          <span>{formatDayMonth(when).split(' ')[1]}</span>
                        </div>
                        <div className={styles.walletBody}>
                          <p className={styles.walletDate}>{formatEventDateTime(when)}</p>
                          <strong className={styles.walletTitle}>{o.event.title}</strong>
                          <p className={styles.walletMeta}>
                            {o.event.venue?.name}
                            {count ? ` · ${count} boleto${count === 1 ? '' : 's'}` : ''}
                          </p>
                          {/*
                          Si el evento se cayó, esa es la noticia. Sin este
                          aviso la tarjeta seguía anunciándolo como próximo y el
                          comprador solo se enteraba entrando orden por orden
                          —o el día del evento, en la puerta.
                        */}
                          {cancelled && (
                            <p className={styles.walletCancelled}>
                              Evento cancelado
                              {o.event.cancelledAt
                                ? ` el ${formatShortDate(o.event.cancelledAt)}`
                                : ''}
                              . Te devolvemos tu dinero sin que hagas ningún trámite.
                            </p>
                          )}
                        </div>
                        {/*
                        De un evento cancelado no se ofrece «Ver QR» ni el PDF:
                        invitar a preparar la entrada de algo que no se va a
                        celebrar contradice el aviso de arriba y manda al
                        comprador a la puerta con un código muerto.
                      */}
                        <div className={styles.walletActions}>
                          {group.orders.length === 1 ? (
                            <>
                              {index === 0 ? (
                                <TicketButton
                                  type="button"
                                  onClick={() => router.push(`/orders/${o.publicId}`)}
                                >
                                  {actionLabel}
                                </TicketButton>
                              ) : (
                                <TicketButton
                                  type="button"
                                  variant="secondary"
                                  onClick={() => router.push(`/orders/${o.publicId}`)}
                                >
                                  {actionLabel}
                                </TicketButton>
                              )}
                              {o.status === 'COMPLETED' ? (
                                <ResendTicketButton apiBase={API} publicId={o.publicId} />
                              ) : null}
                            </>
                          ) : (
                            <details className={styles.walletOrders}>
                              <summary>
                                {actionLabel} · {group.orders.length} compras
                              </summary>
                              <ul>
                                {group.orders.map((order) => {
                                  const n =
                                    order.items?.flatMap((i) => i.tickets ?? []).length ||
                                    order.items?.reduce((s, i) => s + (i.quantity ?? 0), 0) ||
                                    0;
                                  return (
                                    <li key={order.publicId}>
                                      <Link href={`/orders/${order.publicId}`}>
                                        {n} boleto{n === 1 ? '' : 's'}
                                        <span>{order.publicId}</span>
                                      </Link>
                                    </li>
                                  );
                                })}
                              </ul>
                            </details>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {state === 'ready' && tab === 'proximos' ? (
              <ReceivedTickets
                ownCodes={ownCodes}
                refreshKey={walletKey}
                onLoaded={setReceivedCount}
              />
            ) : null}

            {state === 'ready' && tab === 'proximos' ? <SaleAlertsSection /> : null}

            {state === 'ready' && tab === 'proximos' ? <FollowingSection /> : null}

            {tab === 'datos' ? (
              <MyDataSection user={user} onUserChange={(next) => setUser(next)} />
            ) : null}

            {state === 'loading' && tab === 'pasados' ? (
              <p className={styles.loading} role="status">
                Cargando tus compras…
              </p>
            ) : null}
            {state === 'ready' && tab === 'pasados' && past.length === 0 ? (
              <TicketState
                kind="empty"
                title="Aún no tienes compras anteriores"
                body="Aquí verás tus compras pasadas, canceladas o por pagar."
                action={
                  <Link href="/" className="bt-action">
                    Ver cartelera
                  </Link>
                }
              />
            ) : null}
            {state === 'ready' && tab === 'pasados' && past.length > 0 && (
              <section className={styles.section}>
                <h2>Historial</h2>
                <ul className={styles.list}>
                  {past.map((o) => (
                    <li key={o.publicId}>
                      <div>
                        <strong>{o.event.title}</strong>
                        <span className={styles.status}>
                          {ORDER_STATUS_LABEL[o.status] ?? o.status}
                        </span>
                      </div>
                      <p>{formatMoney(o.totalAmount, o.currency ?? 'MXN')}</p>
                      <div className={styles.orderLinks}>
                        {o.status === 'PENDING' ? (
                          <Link href={`/orders/${o.publicId}`} className="bt-action">
                            Completar pago
                          </Link>
                        ) : (
                          <Link href={`/orders/${o.publicId}`}>Ver detalle</Link>
                        )}
                        {o.status === 'COMPLETED' && (
                          <>
                            <a
                              href={`${API}/orders/${o.publicId}/tickets.pdf`}
                              onClick={(event) => {
                                event.preventDefault();
                                void downloadTicketsPdf(o.publicId);
                              }}
                            >
                              PDF de boletos
                            </a>
                            <ResendTicketButton apiBase={API} publicId={o.publicId} />
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {state === 'ready' && (tab === 'proximos' || tab === 'pasados') ? (
              <button
                type="button"
                className={styles.toolsToggle}
                onClick={() => setShowTools((v) => !v)}
                aria-expanded={showTools}
                aria-controls="cuenta-tools"
              >
                {showTools ? 'Ocultar transferir y factura' : 'Transferir boleto o pedir factura'}
              </button>
            ) : null}
            <div
              id="cuenta-tools"
              className={styles.tools}
              hidden={!showTools || (tab !== 'proximos' && tab !== 'pasados')}
            >
              {transferCode && (
                <section className={styles.section}>
                  <h2>Aceptar boleto</h2>
                  <form onSubmit={acceptTransfer} className={styles.formRow}>
                    <Field
                      label="Código"
                      value={transferCode}
                      onChange={(e) => setTransferCode(e.target.value)}
                      required
                    />
                    <TicketButton type="submit" variant="secondary">
                      Aceptar boleto
                    </TicketButton>
                  </form>
                </section>
              )}

              <section className={styles.section}>
                <h2>Transferir boleto</h2>
                {myTickets.length === 0 ? (
                  <p className={styles.hint}>Todavía no tienes boletos que puedas transferir.</p>
                ) : (
                  <form onSubmit={sendTransfer} className={styles.formStack}>
                    <div className={styles.formStack} role="group" aria-label="Boleto">
                      {myTickets.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={transferForm.ticketId === t.id}
                          onClick={() => setTransferForm({ ...transferForm, ticketId: t.id })}
                        >
                          {t.eventTitle} · {seatLabel(t)}
                        </button>
                      ))}
                    </div>
                    <Field
                      label="Correo de destino"
                      type="email"
                      value={transferForm.toEmail}
                      onChange={(e) =>
                        setTransferForm({ ...transferForm, toEmail: e.target.value })
                      }
                      required
                    />
                    <Field
                      label="Mensaje"
                      value={transferForm.message}
                      onChange={(e) =>
                        setTransferForm({ ...transferForm, message: e.target.value })
                      }
                    />
                    <p>Al aceptar, el QR de este teléfono deja de servir.</p>
                    <TicketButton type="submit" variant="secondary">
                      Enviar transferencia
                    </TicketButton>
                  </form>
                )}
              </section>

              <section className={styles.section}>
                <h2>Pedir factura</h2>
                {completedOrders.length === 0 ? (
                  <p className={styles.hint}>
                    Cuando tengas una orden pagada podrás pedir su factura desde aquí.
                  </p>
                ) : (
                  <>
                    <p className={styles.hint}>
                      Elige una compra pagada y escribe los datos fiscales de quien factura.
                    </p>
                    <form onSubmit={requestCfdi} className={styles.formStack}>
                      <label htmlFor="cfdi-order" className={styles.fieldLabel}>
                        Orden a facturar
                      </label>
                      <select
                        id="cfdi-order"
                        value={cfdiOrderId}
                        onChange={(e) => setCfdiOrderId(e.target.value)}
                        required
                      >
                        <option value="">Selecciona una orden pagada</option>
                        {completedOrders.map((o) => (
                          <option key={o.publicId} value={o.publicId}>
                            {o.event.title} · {formatMoney(o.totalAmount, o.currency ?? 'MXN')} ·{' '}
                            {new Date(o.createdAt).toLocaleDateString('es-MX', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </option>
                        ))}
                      </select>
                      <Field
                        label="RFC"
                        value={cfdiForm.rfc}
                        onChange={(e) => setCfdiForm({ ...cfdiForm, rfc: e.target.value })}
                        required
                        minLength={12}
                        maxLength={13}
                      />
                      <Field
                        label="Nombre o razón social"
                        value={cfdiForm.nombre}
                        onChange={(e) => setCfdiForm({ ...cfdiForm, nombre: e.target.value })}
                        required
                      />
                      <TicketButton type="submit" variant="secondary" disabled={cfdiBusy}>
                        {cfdiBusy ? 'Pidiendo factura…' : 'Pedir factura'}
                      </TicketButton>
                    </form>
                  </>
                )}
              </section>

              {transfers.length > 0 && (
                <section className={styles.section}>
                  <h2>Mis transferencias</h2>
                  <ul className={styles.list}>
                    {transfers.map((t) => (
                      <li key={`${t.direction ?? 'x'}-${t.id}`}>
                        <strong>{t.ticket.event.title}</strong>
                        <br />
                        <small>
                          {t.direction === 'received' ? 'Te la enviaron' : `Enviada a ${t.toEmail}`}{' '}
                          · {TRANSFER_STATUS_LABEL[t.status] ?? 'En proceso'}
                          {t.direction !== 'received' && t.status === 'PENDING'
                            ? ` · Código ${t.transferCode}`
                            : ''}
                        </small>
                        {t.direction !== 'received' && t.status === 'PENDING' ? (
                          <div className={styles.orderLinks}>
                            <button
                              type="button"
                              className={styles.retry}
                              onClick={() => void cancelTransfer(t.id)}
                            >
                              Cancelar transferencia
                            </button>
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>

            {state === 'ready' && tab === 'datos' ? (
              <>
                <section className={styles.section} aria-label="Sesión">
                  <TicketButton type="button" variant="secondary" onClick={logout}>
                    Cerrar sesión
                  </TicketButton>
                </section>
                <DeleteAccountSection />
              </>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
