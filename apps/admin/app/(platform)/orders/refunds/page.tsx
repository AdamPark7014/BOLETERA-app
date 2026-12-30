'use client';

/**
 * Cola de reembolsos abiertos.
 *
 * Usa `GET /payments/refunds` con filtro `status=PENDING` — el endpoint
 * dedicado reemplaza el escaneo N+1 de órdenes recientes.
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Field, TicketButton } from '@boletera/ui';
import { Glifo } from '@boletera/ui/src/sistema';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../../events/_shared/api-state';
import { usePanelNuevo } from '../../../sistema/_panel/contexto';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import styles from '../../events/_ticket/frame.module.scss';
import {
  asRecord,
  formatCount,
  formatWhen,
  readNumber,
  readString,
} from '../../events/_ticket/read';
import bt from '../_bt/bt.module.scss';
import { readListPage, refundReasonWord } from '../_bt/read';
import { formatMoney } from '../_ui/format';
import { refundStatusMeta } from '../_ui/orderModel';
import { CobrosExternos } from './CobrosExternos';

type RefundRow = {
  id: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  notes: string | null;
  requestedAt: string;
  pendingForHours: number | null;
  orderId: string | null;
  publicId: string;
  buyerName: string | null;
  buyerEmail: string | null;
  eventTitle: string | null;
  /** Referencia del cobro en el banco: con ella se busca en su portal. */
  cobro: string | null;
  cobrado: number | null;
};

function readRefund(raw: unknown): RefundRow | null {
  const row = asRecord(raw);
  const id = readString(row.id);
  if (!id) return null;
  const order = asRecord(row.order);
  return {
    id,
    amount: readNumber(row.amount) ?? 0,
    currency: (readString(row.currency) ?? 'MXN').toUpperCase(),
    reason: readString(row.reason) ?? '—',
    status: readString(row.status) ?? 'PENDING',
    notes: readString(row.notes),
    requestedAt: readString(row.requestedAt) ?? '',
    pendingForHours: readNumber(row.pendingForHours),
    orderId: readString(order.id),
    publicId: readString(order.publicId) ?? '—',
    buyerName: readString(order.buyerName),
    buyerEmail: readString(order.buyerEmail),
    eventTitle: readString(asRecord(order.event).title),
    cobro: readString(order.gatewayReference),
    cobrado: readNumber(order.chargedAmount),
  };
}

/** Cuánto lleva esperando, en la unidad que se entiende: «412 h» no le dice nada a nadie. */
function esperaDe(horas: number | null): { texto: string; tarde: boolean } | null {
  if (horas == null) return null;
  if (horas < 1) return { texto: 'hace menos de 1 h', tarde: false };
  if (horas < 24) return { texto: `hace ${Math.floor(horas)} h`, tarde: false };
  const dias = Math.floor(horas / 24);
  return { texto: `hace ${dias} ${dias === 1 ? 'día' : 'días'}`, tarde: true };
}

export default function RefundsQueuePage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ColaBody />
      </AdminFrame>
    </Suspense>
  );
}

function ColaBody() {
  const session = useSession();
  const [rows, setRows] = useState<RefundRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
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
    adminApi<unknown>('/payments/refunds?status=PENDING&limit=100&sort=oldest', token)
      .then((payload) => {
        if (!alive) return;
        const page = readListPage(payload);
        const next = page.items
          .flatMap((item) => {
            const refund = readRefund(item);
            return refund ? [refund] : [];
          })
          .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
        setRows(next);
        setHasMore(page.hasMore);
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
  }, [token, canSee, session.status, nonce]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Por reembolsar</h1>
          <p className={styles.quiet}>Tu rol no ve órdenes.</p>
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir los reembolsos"
        onRetry={() => setNonce((n) => n + 1)}
      />
    );
  }
  if (loading || !token) return <p className={styles.quiet}>Cargando reembolsos.</p>;

  return (
    <>
      <QueueView
        token={token}
        rows={rows}
        hasMore={hasMore}
        reload={() => setNonce((n) => n + 1)}
      />
      <CobrosExternos token={token} role={session.role} organizationId={session.orgId} />
    </>
  );
}

function Copiar({ texto }: { texto: string }) {
  const [listo, setListo] = useState(false);
  return (
    <button
      type="button"
      className={bt.copiar}
      onClick={() =>
        void navigator.clipboard?.writeText(texto).then(
          () => setListo(true),
          () => setListo(false)
        )
      }
    >
      {listo ? 'Copiada' : 'Copiar'}
    </button>
  );
}

function QueueView({
  token,
  rows,
  hasMore,
  reload,
}: {
  token: string;
  rows: RefundRow[];
  hasMore: boolean;
  reload: () => void;
}) {
  const nuevo = usePanelNuevo();
  const [openId, setOpenId] = useState<string | null>(rows[0]?.id ?? null);
  const [references, setReferences] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  // Cerrar el reembolso libera los lugares y no se deshace: se confirma con el monto.
  const [seguro, setSeguro] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const totals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const row of rows)
      byCurrency.set(row.currency, (byCurrency.get(row.currency) ?? 0) + row.amount);
    return Array.from(byCurrency.entries());
  }, [rows]);
  const staleCount = useMemo(
    () => rows.filter((row) => (row.pendingForHours ?? 0) >= 24).length,
    [rows]
  );

  async function complete(refund: RefundRow) {
    if (busy) return;
    setBusy(refund.id);
    setActionError(null);
    setNotice(null);
    const ref = (references[refund.id] ?? '').trim();
    try {
      await adminApi(`/payments/refunds/${refund.id}/complete`, token, {
        method: 'POST',
        body: JSON.stringify({ banorteReference: ref || undefined }),
      });
      setNotice(`Reembolso cerrado · ${refund.publicId} · inventario liberado.`);
      reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.userMessage : 'No se pudo cerrar el reembolso.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Por reembolsar</h1>
        {rows.length > 0 ? (
          <p className={styles.quiet}>
            {rows.length === 1 ? '1 reembolso' : `${formatCount(rows.length)} reembolsos`} ·{' '}
            {totals.map(([cur, amount]) => formatMoney(amount, cur)).join(' · ')}
            {staleCount > 0 ? (
              <span className={styles.danger}>
                {' · '}
                {staleCount === rows.length && staleCount > 1
                  ? 'todos con más de un día'
                  : `${formatCount(staleCount)} con más de un día`}
              </span>
            ) : null}
          </p>
        ) : null}
        {hasMore ? (
          <p className={styles.tertiary}>
            Se muestran las 100 más antiguas; hay más en el servidor.
          </p>
        ) : null}
      </header>

      <div className={bt.block}>
        {rows.length === 0 ? (
          <div className={bt.alDia}>
            <Glifo nombre="check-circle" peso="fill" tam={28} />
            <p>
              <b>Ningún reembolso pendiente</b>
              <span>
                Los ya devueltos se ven en el detalle de cada {nuevo ? 'venta' : 'orden'}.
              </span>
            </p>
          </div>
        ) : null}
        {rows.map((refund) => {
          const open = openId === refund.id;
          const rmeta = refundStatusMeta(refund.status);
          const espera = esperaDe(refund.pendingForHours);
          return (
            <div key={refund.id} className={bt.caso}>
              <button
                type="button"
                className={bt.casoBoton}
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : refund.id)}
              >
                <span className={bt.casoTexto}>
                  <b>{refund.eventTitle ?? refund.buyerName ?? 'Reembolso'}</b>
                  <span>{refund.publicId}</span>
                </span>
                <span className={bt.casoCifra}>
                  <b>{formatMoney(refund.amount, refund.currency)}</b>
                  {espera ? (
                    <span className={espera.tarde ? styles.danger : undefined}>{espera.texto}</span>
                  ) : null}
                </span>
              </button>
              {open ? (
                <div className={bt.casoDetalle}>
                  <div>
                    <div className={bt.pair}>
                      <p className={bt.pairLabel}>Comprador</p>
                      <p className={bt.pairValue}>
                        {refund.buyerName || 'Sin nombre'}
                        {refund.buyerEmail ? (
                          <>
                            <br />
                            {refund.buyerEmail}
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className={bt.pair}>
                      <p className={bt.pairLabel}>Motivo</p>
                      <p className={bt.pairValue}>{refundReasonWord(refund.reason)}</p>
                    </div>
                    <div className={bt.pair}>
                      <p className={bt.pairLabel}>Solicitado</p>
                      <p className={bt.pairValue}>{formatWhen(refund.requestedAt)}</p>
                    </div>
                    {refund.cobro ? (
                      <div className={bt.pair}>
                        <p className={bt.pairLabel}>Referencia del cobro</p>
                        <p className={bt.pairValue}>
                          {refund.cobro} <Copiar texto={refund.cobro} />
                        </p>
                      </div>
                    ) : null}
                    {refund.cobrado != null && refund.cobrado !== refund.amount ? (
                      <div className={bt.pair}>
                        <p className={bt.pairLabel}>Se cobró</p>
                        <p className={bt.pairValue}>
                          {formatMoney(refund.cobrado, refund.currency)}
                        </p>
                      </div>
                    ) : null}
                    {refund.status !== 'PENDING' ? (
                      <div className={bt.pair}>
                        <p className={bt.pairLabel}>Estado</p>
                        <p className={bt.pairValue}>{rmeta.label}</p>
                      </div>
                    ) : null}
                    {refund.notes ? (
                      <div className={bt.pair}>
                        <p className={bt.pairLabel}>Nota</p>
                        <p className={bt.pairValue}>{refund.notes}</p>
                      </div>
                    ) : null}
                  </div>
                  {refund.orderId ? (
                    <Link href={`/orders/${refund.orderId}`} className={bt.link}>
                      Abrir la orden
                    </Link>
                  ) : null}
                  {nuevo ? (
                    <ol className={bt.pasos}>
                      <li>
                        Devuelve <b>{formatMoney(refund.amount, refund.currency)}</b> en el portal
                        del banco con la referencia del cobro.
                      </li>
                      <li>Regístralo aquí. Black Ticket no mueve el dinero.</li>
                    </ol>
                  ) : (
                    <p className={styles.quiet}>
                      Primero devuelve el dinero en el portal del banco. Aquí solo queda registrado.
                    </p>
                  )}
                  <Field
                    label="Referencia de la devolución"
                    hint="Opcional, pero ayuda a conciliar."
                    value={references[refund.id] ?? ''}
                    onChange={(e) =>
                      setReferences((current) => ({ ...current, [refund.id]: e.target.value }))
                    }
                  />
                  <div className={bt.actions}>
                    {seguro === refund.id ? (
                      <>
                        <TicketButton
                          disabled={busy !== null}
                          onClick={() => void complete(refund)}
                        >
                          {busy === refund.id
                            ? 'Registrando'
                            : `Sí, devolví ${formatMoney(refund.amount, refund.currency)}`}
                        </TicketButton>
                        <TicketButton
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() => setSeguro(null)}
                        >
                          Todavía no
                        </TicketButton>
                      </>
                    ) : (
                      <TicketButton disabled={busy !== null} onClick={() => setSeguro(refund.id)}>
                        Ya lo devolví
                      </TicketButton>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {actionError ? (
        <p className={styles.danger} role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? (
        <p className={styles.quiet} aria-live="polite">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
