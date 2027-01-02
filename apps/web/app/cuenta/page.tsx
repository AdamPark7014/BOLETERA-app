'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  NamedStatus,
  TicketButton,
  TicketState,
  formatDayMonth,
  formatEventDateTime,
} from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { ArteEvento } from '@/components/tienda/ArteEvento';
import { Icono, type NombreIcono } from '@/components/tienda/Icono';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import tienda from '@/components/tienda/tienda.module.scss';
import { tonoDe, type ArteEvento as ArteDelEvento } from '@/lib/tienda/arte';
import { claveDia, diasEntre } from '@/lib/inicio/fechas';
import { authHeaders, clearSession, getStoredUser, getToken } from '@/lib/auth';
import { formatDeadline } from '@/lib/payment-window';
import { formatMoney } from '@/lib/pricing';
import { zonaDelEvento } from '@/lib/tienda/zona';
import { notaDeHora } from '@/lib/tienda/zona-nota';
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
import v from './cuenta-v5.module.scss';
import { ResendTicketButton } from '@/app/orders/[publicId]/ResendTicketButton';
import { MySalesSection } from './MySalesSection';
import { MyDataSection } from './MyDataSection';
import { FollowingSection } from './FollowingSection';
import { ReceivedTickets } from './ReceivedTickets';
import { ConfirmEmailNotice, pideConfirmarCorreo } from './ConfirmEmailNotice';
import { SaleAlertsSection } from './SaleAlertsSection';
import { leerMensaje, mensajeEnEspanol } from '@/lib/api-message';
import { DeleteAccountSection } from './DeleteAccountSection';
import { DEVUELTA, fraseDevolucion, type Devolucion } from '@/lib/tienda/devolucion';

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
  /** Hasta cuándo se puede pagar una orden pendiente. */
  expiresAt?: string | null;
  event: {
    title: string;
    slug: string;
    startsAt: string;
    /** Zona IANA del evento, si la API la manda; sin ella, la hora de México. */
    timezone?: string | null;
    venue?: { name: string; city: string; timezone?: string | null } | null;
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
  /** Cancelada con el dinero ya devuelto. */
  devolucion?: Devolucion | null;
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

/** «Nivel 300, fila A, asiento 17» a partir de lo que traiga el boleto; sin lugar, «Entrada general». */
function seatLabel(t: {
  section?: string | null;
  row?: string | null;
  seatNumber?: string | null;
}): string {
  const parts = [
    t.section || null,
    t.row ? `fila\u00a0${t.row}` : null,
    t.seatNumber ? `asiento\u00a0${t.seatNumber}` : null,
  ].filter(Boolean);
  return parts.length ? capitalizar(parts.join(', ')) : 'Entrada general';
}

function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Una orden pendiente cuyo plazo ya pasó: no se puede pagar aunque siga diciendo «pendiente». */
function pagoVencido(o: OrderRow): boolean {
  return !o.expiresAt || new Date(o.expiresAt).getTime() <= Date.now();
}

function eventoPasado(o: OrderRow): boolean {
  return new Date(o.event.startsAt).getTime() < Date.now() - 6 * 60 * 60 * 1000;
}

/** «Vie 1 de ene» a media frase: «vence el vie 1 de ene». */
const minuscula = (fecha: string | null) =>
  fecha ? fecha.charAt(0).toLowerCase() + fecha.slice(1) : '';

const FORMA_DE_PAGO: Record<string, string> = {
  SPEI: 'Transferencia SPEI',
  OXXO: 'Efectivo en OXXO',
};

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

type CuentaTab = 'proximos' | 'pasados' | 'ventas' | 'membresia' | 'datos' | 'transferir';

/** El título dice dónde estás (antes todas las pestañas decían «Mis boletos»). */
const TAB_TITLE: Record<CuentaTab, string> = {
  proximos: 'Mis boletos',
  pasados: 'Compras anteriores',
  ventas: 'Mis ventas',
  membresia: 'Mi membresía',
  datos: 'Mi cuenta',
  transferir: 'Transferir y facturar',
};

const CUENTA_TABS: { id: CuentaTab; label: string; icono: NombreIcono }[] = [
  { id: 'proximos', label: 'Próximos', icono: 'boleto' },
  { id: 'pasados', label: 'Pasados', icono: 'reloj' },
  { id: 'ventas', label: 'Ventas', icono: 'etiqueta' },
  { id: 'membresia', label: 'Membresía', icono: 'sello' },
  { id: 'datos', label: 'Datos', icono: 'persona' },
];

/** «Transferir y facturar» no es una pestaña: se abre desde Próximos o por `?tab=transferir` (lo dicen el correo y los boletos). */
const VALID_TABS: readonly string[] = [...CUENTA_TABS.map((t) => t.id), 'transferir'];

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
  const [tab, setTab] = useState<CuentaTab>('proximos');
  const [membership, setMembership] = useState<MembershipState>({ kind: 'loading' });
  /** El API dice que falta confirmar el correo: se ven las compras propias y un aviso. */
  const [needsEmail, setNeedsEmail] = useState(false);

  // En el teléfono las pestañas se desplazan: la activa siempre queda a la vista (antes «Datos» quedaba fuera).
  useEffect(() => {
    document
      .querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tab, state]);

  // La barra inferior abre «Boletos» o «Cuenta» (?tab=datos) en esta misma página.
  useEffect(() => {
    const valid = (v: string | null): v is CuentaTab => VALID_TABS.includes(v ?? '');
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
      const [ordersRes, transfersRes, membershipRes, meRes] = await Promise.all([
        fetch(`${API}/orders/mine`, { headers, cache: 'no-store' }),
        fetch(`${API}/tickets/transfer/mine`, { headers, cache: 'no-store' }),
        fetch(`${API}/memberships/mine`, { headers, cache: 'no-store' }).catch(() => null),
        fetch(`${API}/auth/me`, { headers, cache: 'no-store' }).catch(() => null),
      ]);

      if (meRes?.ok) {
        const me = (await meRes.json()) as { emailVerificationRequired?: boolean };
        setNeedsEmail(me.emailVerificationRequired === true);
      }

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
      setTab('transferir');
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
            eventSlug: o.event.slug,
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

  /** Por pagar y a tiempo, de un evento que no ha pasado: van en «Próximos», no en el historial. */
  const porPagar = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'PENDING' && !pagoVencido(o) && !eventoPasado(o))
        .sort((a, b) => Date.parse(a.expiresAt ?? '') - Date.parse(b.expiresAt ?? '')),
    [orders]
  );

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

  /** Imagen y arte de cada evento próximo (la lista de órdenes no los trae): se piden a la ficha pública. */
  const [imagenes, setImagenes] = useState<
    Record<string, { image: string | null; arte: ArteDelEvento | null }>
  >({});
  const pedidas = useRef(new Set<string>());
  const slugsVisibles = useMemo(
    () =>
      [
        ...new Set(
          [...upcomingGroups.map((g) => g.orders[0]), ...porPagar]
            .map((o) => o.event.slug)
            .filter(Boolean)
        ),
      ].slice(0, 8),
    [upcomingGroups, porPagar]
  );
  useEffect(() => {
    const faltan = slugsVisibles.filter((slug) => !pedidas.current.has(slug));
    if (!faltan.length) return;
    const controller = new AbortController();
    // Las que siguen en camino: si la lista cambia y se cancelan, se vuelven a pedir (antes el evento se quedaba sin foto).
    const enCamino = new Set(faltan);
    for (const slug of faltan) {
      pedidas.current.add(slug);
      fetch(`${API}/discovery/events/${encodeURIComponent(slug)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            d: {
              image?: string | null;
              bannerImage?: string | null;
              artwork?: ArteDelEvento | null;
            } | null
          ) => {
            enCamino.delete(slug);
            if (!d) return;
            setImagenes((prev) => ({
              ...prev,
              [slug]: { image: d.image || d.bannerImage || null, arte: d.artwork ?? null },
            }));
          }
        )
        .catch(() => {
          // Una cancelada ya la soltó la limpieza de abajo; aquí solo cuenta el fallo de red.
          if (!controller.signal.aborted) pedidas.current.delete(slug);
        });
    }
    return () => {
      controller.abort();
      for (const slug of enCamino) pedidas.current.delete(slug);
    };
  }, [slugsVisibles]);

  const past = useMemo(() => {
    const upcomingIds = new Set([...upcoming, ...porPagar].map((o) => o.publicId));
    return orders.filter((o) => !upcomingIds.has(o.publicId));
  }, [orders, upcoming, porPagar]);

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
  async function handleAuthFailure(res: Response) {
    // Falta confirmar el correo: la sesión sigue viva y se dice cómo resolverlo.
    if (await pideConfirmarCorreo(res)) {
      setNeedsEmail(true);
      showToast('err', 'Confirma tu correo para continuar: usa el aviso «Confirma tu correo».');
      return true;
    }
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
    if (await handleAuthFailure(res)) return;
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
    if (await handleAuthFailure(res)) return;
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
      if (await handleAuthFailure(res)) return;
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
    if (await handleAuthFailure(res)) return;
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

  const refundsBloque = refunds.length > 0 && (tab === 'proximos' || tab === 'pasados') && (
    <section className={v.refunds} aria-labelledby="refunds-title">
      <h2 id="refunds-title">
        Tu dinero de vuelta ({refunds.length}
        {refunds.length === 1 ? ' orden' : ' órdenes'})
      </h2>
      <ul className={v.refundList}>
        {refunds.map(({ order, headline, tone, amount, compensation, when }) => (
          <li key={order.publicId}>
            <div className={v.refundMain}>
              <p className={v.refundEvent}>{order.event.title}</p>
              {/*
                          El estado va en palabras, no solo en color: el tono es
                          apoyo visual y nunca el único portador del significado
                          (WCAG 1.4.1).
                        */}
              <p
                className={
                  tone === 'alert' ? `${v.refundState} ${v.refundStateAlert}` : v.refundState
                }
              >
                {headline}
              </p>
              <p className={v.refundWhen}>{when}</p>
            </div>
            <div className={v.refundSide}>
              {/* Sin importe conocido no se escribe una cifra falsa. */}
              {amount ? <strong>{amount}</strong> : <strong aria-hidden="true">—</strong>}
              {compensation && (
                <span className={v.refundBonus}>+ {compensation} de bonificación</span>
              )}
              <Link href={`/orders/${order.publicId}`} className={v.refundLink}>
                Ver detalle
                <span className="sr-only"> del reembolso de {order.event.title}</span>
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  const proximo = upcomingGroups[0]?.orders[0];
  const proximoImg = proximo ? imagenes[proximo.event.slug] : undefined;
  const tono = tonoDe(proximoImg?.arte ?? null);
  // Días de calendario, no bloques de 24 h redondeados hacia arriba: del 1 de enero al 3 de marzo son 61, no 62.
  const diasPara = (cuando: string, zona?: string | null) => {
    const n = diasEntre(claveDia(new Date()), claveDia(cuando, zona));
    return n <= 0 ? 'Hoy' : n === 1 ? 'Mañana' : `En ${n} días`;
  };
  const botonLinea = ({
    label,
    onClick,
    busy,
  }: {
    label: string;
    onClick: () => void;
    busy: boolean;
  }) => (
    <button type="button" className={v.btnLinea} onClick={onClick} disabled={busy}>
      {label}
    </button>
  );

  /** «Transferir y facturar»: tres tarjetas, cada una con una sola acción. */
  const herramientas = (
    <div className={v.formas}>
      <section className={v.forma} aria-labelledby="transfer-title">
        <div className={v.formaCab}>
          <i className={v.ib}>
            <Icono nombre="avion" tam={24} />
          </i>
          <h2 id="transfer-title">Transferir boleto</h2>
          <p>Se lo mandas por correo; al aceptar, el boleto pasa a su cuenta.</p>
        </div>
        {myTickets.length === 0 ? (
          <p className={v.hint}>Todavía no tienes boletos que puedas transferir.</p>
        ) : (
          <form onSubmit={sendTransfer} className={v.formaStack}>
            <fieldset className={v.elige}>
              <legend>Boleto</legend>
              {myTickets.map((t) => {
                const img = imagenes[t.eventSlug];
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={v.opcion}
                    aria-pressed={transferForm.ticketId === t.id}
                    onClick={() => setTransferForm({ ...transferForm, ticketId: t.id })}
                  >
                    <i className={v.opcionMini}>
                      {img?.arte || img?.image ? (
                        <ArteEvento
                          arte={img.arte}
                          variante="card"
                          respaldo={img.image}
                          alt=""
                          sizes="112px"
                        />
                      ) : (
                        <Icono nombre="boleto" tam={22} />
                      )}
                    </i>
                    <span className={v.opcionTxt}>
                      <strong>{t.eventTitle}</strong>
                      <small>{seatLabel(t)}</small>
                    </span>
                    <i className={v.marca}>
                      <Icono nombre="check" tam={16} />
                    </i>
                  </button>
                );
              })}
            </fieldset>
            <label className={v.campo}>
              <span>Correo de destino</span>
              <input
                type="email"
                value={transferForm.toEmail}
                onChange={(e) => setTransferForm({ ...transferForm, toEmail: e.target.value })}
                autoComplete="off"
                required
              />
            </label>
            <label className={v.campo}>
              <span>Mensaje</span>
              <textarea
                value={transferForm.message}
                onChange={(e) => setTransferForm({ ...transferForm, message: e.target.value })}
                maxLength={280}
              />
            </label>
            <p className={v.nota}>Cuando lo acepte, tu QR deja de servir.</p>
            <button
              type="submit"
              className={`${v.btnInk} ${v.btnAncho}`}
              disabled={!transferForm.ticketId}
            >
              Enviar transferencia
            </button>
          </form>
        )}
      </section>

      <div className={v.der}>
        <section className={`${v.forma} ${v.formaChamp}`} aria-labelledby="accept-title">
          <div className={v.formaCab}>
            <i className={v.ib}>
              <Icono nombre="boleto" tam={24} />
            </i>
            <h2 id="accept-title">Aceptar boleto</h2>
            <p>Escribe el código que llegó a tu correo.</p>
          </div>
          <form onSubmit={acceptTransfer} className={v.formaStack}>
            <label className={v.campo}>
              <span>Código</span>
              <input
                value={transferCode}
                onChange={(e) => setTransferCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                required
              />
            </label>
            <button type="submit" className={v.btnChampAncho} disabled={!transferCode.trim()}>
              Aceptar boleto
            </button>
          </form>
        </section>

        <section className={v.forma} aria-labelledby="cfdi-title">
          <div className={v.formaCab}>
            <i className={v.ib}>
              <Icono nombre="recibo" tam={24} />
            </i>
            <h2 id="cfdi-title">Pedir factura</h2>
            <p>Elige una compra pagada y escribe los datos fiscales de quien factura.</p>
          </div>
          {completedOrders.length === 0 ? (
            <p className={v.hint}>
              Cuando tengas una orden pagada podrás pedir su factura desde aquí.
            </p>
          ) : (
            <form onSubmit={requestCfdi} className={v.formaStack}>
              <label className={v.campo} htmlFor="cfdi-order">
                <span>Orden a facturar</span>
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
              </label>
              <label className={v.campo}>
                <span>RFC</span>
                <input
                  value={cfdiForm.rfc}
                  onChange={(e) => setCfdiForm({ ...cfdiForm, rfc: e.target.value.toUpperCase() })}
                  placeholder="12 o 13 caracteres"
                  autoCapitalize="characters"
                  required
                  minLength={12}
                  maxLength={13}
                />
              </label>
              <label className={v.campo}>
                <span>Nombre o razón social</span>
                <input
                  value={cfdiForm.nombre}
                  onChange={(e) => setCfdiForm({ ...cfdiForm, nombre: e.target.value })}
                  required
                />
              </label>
              <button
                type="submit"
                className={`${v.btnInk} ${v.btnAncho}`}
                disabled={cfdiBusy || !cfdiOrderId}
              >
                {cfdiBusy ? 'Pidiendo factura…' : 'Pedir factura'}
              </button>
            </form>
          )}
        </section>

        {transfers.length > 0 && (
          <section className={v.tarjeta} aria-labelledby="mine-title">
            <h2 id="mine-title">Mis transferencias</h2>
            <ul className={v.lista}>
              {transfers.map((t) => (
                <li key={`${t.direction ?? 'x'}-${t.id}`}>
                  <strong>{t.ticket.event.title}</strong>
                  <p>
                    {t.direction === 'received' ? 'Te la enviaron' : `Enviada a ${t.toEmail}`} ·{' '}
                    {TRANSFER_STATUS_LABEL[t.status] ?? 'En proceso'}
                    {t.direction !== 'received' && t.status === 'PENDING'
                      ? ` · Código ${t.transferCode}`
                      : ''}
                  </p>
                  {t.direction !== 'received' && t.status === 'PENDING' ? (
                    <div className={v.enlaces}>
                      <button type="button" onClick={() => void cancelTransfer(t.id)}>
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
    </div>
  );

  /** «Próximos»: el evento que sigue y la cartera; lo que llegó o se sigue va aparte, a la derecha. */
  const avisoCorreo =
    state === 'ready' && needsEmail && user?.email ? (
      <ConfirmEmailNotice
        email={user.email}
        onVerified={() => {
          setUser(getStoredUser());
          setNeedsEmail(false);
          showToast('ok', 'Correo confirmado. Ya ves tus compras y boletos recibidos.');
          void reload();
        }}
      />
    ) : null;

  const proximosIzq = (
    <>
      {/* Lo que vence va primero: abajo del próximo evento no se veía en el teléfono. */}
      {porPagar.length > 0 ? (
        <section className={v.cartera} aria-labelledby="por-pagar-title">
          <h2 id="por-pagar-title">Falta pagar</h2>
          <ul className={v.carteraLista}>
            {porPagar.map((o) => {
              const [dia, mes] = formatDayMonth(o.event.startsAt, zonaDelEvento(o.event)).split(
                ' '
              );
              const img = imagenes[o.event.slug];
              const forma = FORMA_DE_PAGO[String(o.paymentMethod ?? '').toUpperCase()];
              return (
                <li key={o.publicId} className={v.fila}>
                  <div className={v.dia} aria-hidden="true">
                    <strong>{dia}</strong>
                    <span>{mes}</span>
                  </div>
                  <span className={v.mini} aria-hidden="true">
                    {img?.arte || img?.image ? (
                      <ArteEvento
                        arte={img.arte}
                        variante="card"
                        respaldo={img.image}
                        alt=""
                        sizes="176px"
                      />
                    ) : (
                      <Icono nombre="boleto" tam={28} />
                    )}
                  </span>
                  <div className={v.filaCuerpo}>
                    <p className={v.plazo}>Vence el {minuscula(formatDeadline(o.expiresAt))}</p>
                    <strong>{o.event.title}</strong>
                    <p>
                      {formatMoney(o.totalAmount, o.currency ?? 'MXN')}
                      {forma ? ` · ${forma}` : ''}
                    </p>
                  </div>
                  <div className={v.filaAcc}>
                    <Link href={`/orders/${o.publicId}`} className={v.btnInk}>
                      {forma ? 'Ver cómo pagar' : 'Completar pago'}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {state === 'ready' && proximo ? (
        <section className={v.proximo} aria-labelledby="next-title">
          <div className={v.proximoArte}>
            <ArteEvento
              arte={proximoImg?.arte ?? null}
              variante="banner"
              varianteTelefono="card"
              respaldo={proximoImg?.image ?? null}
              alt=""
              sizes="(max-width: 720px) 100vw, 620px"
            />
          </div>
          <div className={v.proximoTxt}>
            <div className={v.pildoras}>
              <span className={v.pildora}>Próximo evento</span>
              <span className={v.pildora}>
                {diasPara(
                  proximo.event.startsAt,
                  proximo.event.timezone ?? proximo.event.venue?.timezone
                )}
              </span>
            </div>
            <h2 id="next-title" className={v.proximoTit}>
              {proximo.event.title}
            </h2>
            <p className={v.proximoDatos}>
              <span>
                <Icono nombre="calendario" tam={18} />
                {formatEventDateTime(proximo.event.startsAt, zonaDelEvento(proximo.event))}
                {notaDeHora(proximo.event) ? ` · ${notaDeHora(proximo.event)}` : ''}
              </span>
              {proximo.event.venue?.name ? (
                <span>
                  <Icono nombre="lugar" tam={18} />
                  {proximo.event.venue.name}
                </span>
              ) : null}
            </p>
            <Link href={`/orders/${proximo.publicId}`} className={v.btnChamp}>
              <Icono nombre="qr" tam={22} />
              Ver QR
            </Link>
          </div>
        </section>
      ) : null}

      {/* Debajo del próximo evento: arriba empujaba «Ver QR» fuera de la pantalla del teléfono. */}
      {proximo ? avisoCorreo : null}

      {/* Sin compras propias y con boletos recibidos, esta sección iría vacía y solo sumaría un hueco. */}
      {state !== 'ready' || upcomingGroups.length > 0 || receivedCount === 0 ? (
        <section className={v.cartera} aria-labelledby="wallet-title">
          <h2 id="wallet-title">Tu cartera</h2>

          {state === 'loading' && (
            <p className={v.cargando} role="status">
              Cargando tus boletos…
            </p>
          )}

          {state === 'ready' && upcomingGroups.length === 0 && receivedCount === 0 && (
            <TicketState
              icon={<IconoModulo id="boletos" tam={96} />}
              title="Aún no tienes boletos próximos"
              body="Cuando compres, tus boletos aparecen aquí, listos para la puerta."
              action={
                <Link href="/" className="bt-action">
                  Ver la cartelera
                </Link>
              }
            />
          )}

          <ul className={v.carteraLista}>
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
              const img = imagenes[o.event.slug];
              return (
                <li key={group.key} className={v.fila}>
                  <div className={v.dia} aria-hidden="true">
                    <strong>{formatDayMonth(when, zonaDelEvento(o.event)).split(' ')[0]}</strong>
                    <span>{formatDayMonth(when, zonaDelEvento(o.event)).split(' ')[1]}</span>
                  </div>
                  {/* El mismo arte que la tarjeta de arriba; si el evento no trae ninguno, su icono. */}
                  <span className={v.mini} aria-hidden="true">
                    {img?.arte || img?.image ? (
                      <ArteEvento
                        arte={img.arte}
                        variante="card"
                        respaldo={img.image}
                        alt=""
                        prioridad={index < 2}
                        sizes="176px"
                      />
                    ) : (
                      <Icono nombre="boleto" tam={28} />
                    )}
                  </span>
                  <div className={v.filaCuerpo}>
                    <p className={v.filaFecha}>
                      {formatEventDateTime(when, zonaDelEvento(o.event))}
                      {notaDeHora(o.event) ? ` · ${notaDeHora(o.event)}` : ''}
                    </p>
                    <strong>{o.event.title}</strong>
                    <p>
                      {o.event.venue?.name}
                      {count ? ` · ${count}\u00a0boleto${count === 1 ? '' : 's'}` : ''}
                    </p>
                    {/*
                      Si el evento se cayó, esa es la noticia. Sin este aviso la tarjeta seguía anunciándolo como
                      próximo y el comprador solo se enteraba entrando orden por orden —o el día del evento, en la
                      puerta.
                    */}
                    {cancelled && (
                      <p className={v.avisoCancelado}>
                        Evento cancelado
                        {o.event.cancelledAt ? ` el ${formatShortDate(o.event.cancelledAt)}` : ''}.
                        Te devolvemos tu dinero sin que hagas ningún trámite.
                      </p>
                    )}
                  </div>
                  {/*
                    De un evento cancelado no se ofrece «Ver QR» ni el PDF: invitar a preparar la entrada de algo
                    que no se va a celebrar contradice el aviso de arriba y manda al comprador a la puerta con un
                    código muerto.
                  */}
                  <div className={v.filaAcc}>
                    {group.orders.length === 1 ? (
                      <>
                        <Link
                          href={`/orders/${o.publicId}`}
                          className={index === 0 && !proximo ? v.btnInk : v.btnLinea}
                        >
                          {actionLabel}
                        </Link>
                        {o.status === 'COMPLETED' && !cancelled ? (
                          <ResendTicketButton
                            apiBase={API}
                            publicId={o.publicId}
                            render={botonLinea}
                            msgClassName={v.msgReenvio}
                          />
                        ) : null}
                      </>
                    ) : (
                      <details className={v.multi}>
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
    </>
  );

  return (
    <>
      <SiteHeader />
      <TiendaRaiz tono={tono}>
        <main id="contenido" tabIndex={-1} className={v.pagina}>
          {toast && (
            // Flotante: el aviso salía arriba de todo y quien pedía factura o transfería, 1,700 px más abajo, no lo veía.
            <p
              className={`${toast.type === 'ok' ? v.toastOk : v.toastErr} ${v.toastFloat}`}
              role={toast.type === 'ok' ? 'status' : 'alert'}
            >
              {toast.text}
            </p>
          )}

          <div className={tienda.envoltura}>
            <h1 className={v.titulo}>{TAB_TITLE[tab]}</h1>

            {(state === 'ready' || state === 'loading') && (
              <nav className={v.tabs} aria-label="Secciones de tu cuenta" role="tablist">
                {CUENTA_TABS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    className={v.tab}
                    // «Transferir y facturar» se abre desde Próximos: esa pestaña sigue marcada.
                    aria-selected={
                      tab === item.id || (tab === 'transferir' && item.id === 'proximos')
                    }
                    onClick={() => setTab(item.id)}
                  >
                    <Icono nombre={item.icono} tam={20} />
                    {item.label}
                  </button>
                ))}
              </nav>
            )}

            {tab === 'proximos' && proximo ? null : avisoCorreo}

            {state === 'expired' ? (
              <section
                className={`${v.aviso} ${v.sola}`}
                role="alert"
                aria-labelledby="expired-title"
              >
                <h2 id="expired-title">Tu sesión terminó</h2>
                <Link href={LOGIN_BACK} className={v.btnInk}>
                  Volver a entrar
                </Link>
              </section>
            ) : state === 'error' ? (
              <section
                className={`${v.aviso} ${v.avisoError} ${v.sola}`}
                role="alert"
                aria-labelledby="error-title"
              >
                <h2 id="error-title">No pudimos cargar tus boletos</h2>
                <p>
                  Puede ser tu conexión o algo temporal de nuestro lado. Tus compras no se pierden:
                  vuelve a intentarlo.
                </p>
                <button
                  type="button"
                  className={v.btnInk}
                  onClick={() => {
                    setState('loading');
                    void reload();
                  }}
                >
                  Reintentar
                </button>
              </section>
            ) : tab === 'proximos' ? (
              <div className={v.cols}>
                <div className={v.izq}>
                  {refundsBloque}
                  {proximosIzq}
                </div>
                <aside className={v.der} aria-label="Avisos y boletos recibidos">
                  {state === 'ready' ? (
                    <ReceivedTickets
                      ownCodes={ownCodes}
                      refreshKey={walletKey}
                      onLoaded={setReceivedCount}
                    />
                  ) : null}
                  {state === 'ready' ? <SaleAlertsSection /> : null}
                  {state === 'ready' ? <FollowingSection /> : null}
                  {state === 'ready' ? (
                    <button
                      type="button"
                      className={v.herramientas}
                      onClick={() => setTab('transferir')}
                    >
                      <Icono nombre="transferir" tam={20} />
                      Transferir boleto o pedir factura
                    </button>
                  ) : null}
                </aside>
              </div>
            ) : (
              <div className={v.sola}>
                {refundsBloque}
                {tab === 'ventas' ? <MySalesSection /> : null}

                {tab === 'membresia' ? (
                  <section className={styles.section} aria-labelledby="membership-title">
                    <h2 id="membership-title" className="sr-only">
                      Mi membresía
                    </h2>
                    {membership.kind === 'loading' && (
                      <p className={v.cargando} role="status">
                        Cargando tu membresía…
                      </p>
                    )}
                    {membership.kind === 'error' && (
                      <p className={styles.hint} role="alert">
                        No pudimos cargar tu membresía. Tus boletos no se ven afectados; recarga
                        para intentarlo de nuevo.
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
                          <Link href="/membresias" className={v.btnInk}>
                            Ver planes
                          </Link>
                        </div>
                      )}
                    {membership.kind === 'ready' && membership.pending.length > 0 && (
                      <ul className={v.porPagar}>
                        {membership.pending.map((p) => (
                          <li key={p.publicId}>
                            <div>
                              <strong>{p.planName}</strong>
                              <span>Pendiente de pago</span>
                            </div>
                            <p>
                              {formatMoney(p.amount, p.currency)} · vence el{' '}
                              {minuscula(formatDeadline(p.expiresAt))}
                            </p>
                            <Link href={`/membresias/pago/${p.publicId}`} className={v.btnInk}>
                              Continuar pago
                            </Link>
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
                            <p className={styles.hint}>
                              Este plan aún no tiene beneficios publicados.
                            </p>
                          )}
                          {m.canRenew && (
                            <Link href="/membresias" className={v.btnInk}>
                              {m.status === 'ACTIVE' ? 'Renovar membresía' : 'Volver a contratar'}
                            </Link>
                          )}
                        </article>
                      ))}
                  </section>
                ) : null}

                {state === 'loading' && tab === 'pasados' ? (
                  <p className={v.cargando} role="status">
                    Cargando tus compras…
                  </p>
                ) : null}
                {state === 'ready' && tab === 'pasados' && past.length === 0 ? (
                  <TicketState
                    kind="empty"
                    icon={<IconoModulo id="compras" tam={96} />}
                    title="Aún no tienes compras anteriores"
                    body="Aquí verás tus compras pasadas, canceladas o vencidas."
                    action={
                      <Link href="/" className="bt-action">
                        Ver la cartelera
                      </Link>
                    }
                  />
                ) : null}
                {state === 'ready' && tab === 'pasados' && past.length > 0 && (
                  <section className={v.section}>
                    <h2>Historial</h2>
                    <ul className={v.lista}>
                      {past.map((o) => (
                        <li key={o.publicId}>
                          <div>
                            <strong>{o.event.title}</strong>
                            <span className={v.estado}>
                              {o.devolucion
                                ? DEVUELTA
                                : o.status === 'PENDING'
                                  ? 'Vencida sin pagar'
                                  : (ORDER_STATUS_LABEL[o.status] ?? o.status)}
                            </span>
                          </div>
                          <p>{formatMoney(o.totalAmount, o.currency ?? 'MXN')}</p>
                          {o.devolucion ? (
                            <p>
                              {fraseDevolucion(
                                formatMoney(o.devolucion.monto, o.devolucion.moneda),
                                formatPolicyDate(new Date(o.devolucion.fecha))
                              )}
                            </p>
                          ) : null}
                          <div className={v.enlaces}>
                            <Link href={`/orders/${o.publicId}`}>Ver detalle</Link>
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
                                <ResendTicketButton
                                  apiBase={API}
                                  publicId={o.publicId}
                                  render={botonLinea}
                                  msgClassName={v.msgReenvio}
                                />
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {tab === 'transferir' ? herramientas : null}

                {tab === 'datos' ? (
                  <MyDataSection user={user} onUserChange={(next) => setUser(next)} />
                ) : null}
                {state === 'ready' && tab === 'datos' ? (
                  <>
                    <section className={v.sesion} aria-label="Sesión">
                      <TicketButton type="button" variant="secondary" onClick={logout}>
                        Cerrar sesión
                      </TicketButton>
                    </section>
                    <DeleteAccountSection />
                  </>
                ) : null}
              </div>
            )}
          </div>
        </main>
      </TiendaRaiz>
    </>
  );
}
