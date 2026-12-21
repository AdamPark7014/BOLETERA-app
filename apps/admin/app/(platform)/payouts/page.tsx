'use client';

import { NoAccess } from '@/app/(platform)/events/_ticket/NoAccess';
import Link from 'next/link';
import { Fragment, Suspense, useEffect, useState } from 'react';
import { Field, TicketButton, TicketState, formatTicketAmount } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { SheetSelect } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import { asRecord, formatWhen, readNumber, readString } from '../events/_ticket/read';
import own from './list.module.scss';

const STATUS: Record<string, string> = {
  PENDING: 'Pendiente',
  PROCESSING: 'En proceso',
  COMPLETED: 'Completo',
  FAILED: 'Fallido',
  CANCELLED: 'Cancelado',
};

const STATUS_CHIP: Record<string, string> = {
  PENDING: styles.chipWarn,
  PROCESSING: styles.chipGold,
  COMPLETED: styles.chipOk,
  FAILED: styles.chipDanger,
  CANCELLED: styles.chip,
};

type Payout = {
  id: string;
  gross: number;
  commission: number;
  net: number;
  currency: string | null;
  ambiguous: boolean;
  status: string;
  referenceId: string | null;
  periodStart: string | null;
  periodEnd: string | null;
};

function amountLabel(value: number, currency: string | null, ambiguous: boolean): string {
  if (ambiguous || currency !== 'MXN') {
    return value.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return formatTicketAmount(value);
}

function readPayout(raw: unknown): Payout | null {
  const row = asRecord(raw);
  const id = readString(row.id);
  const gross = readNumber(row.grossRevenue);
  const commission = readNumber(row.commission);
  const net = readNumber(row.netAmount);
  if (!id || gross == null || commission == null || net == null) return null;
  return {
    id,
    gross,
    commission,
    net,
    currency: readString(row.currency),
    ambiguous: row.currencyAmbiguous === true,
    status: readString(row.status) ?? 'PENDING',
    referenceId: readString(row.referenceId),
    periodStart: readString(row.periodStart),
    periodEnd: readString(row.periodEnd),
  };
}

function readPayouts(payload: unknown): Payout[] {
  const row = asRecord(payload);
  const list = Array.isArray(row.payouts) ? row.payouts : [];
  // Sin una sola venta el API no sabe la moneda y la marca «ambigua»; con cero monedas no hay nada que mezclar.
  const noSales = Array.isArray(row.currencies) && row.currencies.length === 0;
  return list.flatMap((item) => {
    const payout = readPayout(item);
    if (!payout) return [];
    return [noSales ? { ...payout, ambiguous: false, currency: payout.currency ?? 'MXN' } : payout];
  });
}

/**
 * Lo que de verdad significa cada liquidación (regla de la API, 20-12):
 * - saldo a favor: neto mayor a cero, se paga.
 * - saldo en contra: neto negativo (las devoluciones del mes superaron las ventas). No se paga ni se pierde: se
 *   descuenta de la siguiente liquidación. Cuando ya se descontó queda COMPLETED con importe negativo y
 *   `referenceId` «ARRASTRADO:<liquidación>»: es un saldo aplicado, no un pago.
 * - sin saldo: neto en cero, no hay nada que pagar.
 */
type PayoutKind = 'favor' | 'contra' | 'aplicado' | 'cero';

function payoutKind(payout: Payout): PayoutKind {
  if (payout.net < 0) return payout.status === 'COMPLETED' ? 'aplicado' : 'contra';
  if (payout.net === 0 && payout.status !== 'COMPLETED') return 'cero';
  return 'favor';
}

function carriedTo(payout: Payout): string | null {
  const ref = payout.referenceId ?? '';
  return ref.startsWith('ARRASTRADO:') ? ref.slice('ARRASTRADO:'.length) : null;
}

/** «octubre de 2026» de una liquidación, en hora de México. */
function monthOf(payout: Payout | undefined): string | null {
  if (!payout?.periodStart) return null;
  const date = new Date(payout.periodStart);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('es-MX', {
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Mexico_City',
  });
}

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Los últimos 12 meses ya cerrados, en hora de México (el API rechaza el mes en curso). */
function closedMonths(now = new Date()): { month: number; year: number; label: string }[] {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  let year = Number(parts.find((part) => part.type === 'year')?.value);
  let month = Number(parts.find((part) => part.type === 'month')?.value);
  const list: { month: number; year: number; label: string }[] = [];
  for (let i = 0; i < 12; i += 1) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
    list.push({ month, year, label: `${MONTHS[month - 1]} ${year}` });
  }
  return list;
}

type SettlementResult = {
  period: string;
  periodNet: number;
  carriedBalance: number;
  netAmount: number;
  grossRevenue: number;
  refunds: number;
  commission: number;
};

function readSettlement(raw: unknown): SettlementResult | null {
  const row = asRecord(raw);
  const summary = asRecord(row.summary);
  const periodNet = readNumber(summary.periodNet);
  const netAmount = readNumber(summary.netAmount);
  if (periodNet == null || netAmount == null) return null;
  return {
    period: readString(row.period) ?? '',
    periodNet,
    carriedBalance: readNumber(summary.carriedBalance) ?? 0,
    netAmount,
    grossRevenue: readNumber(summary.grossRevenue) ?? 0,
    refunds: readNumber(summary.refunds) ?? 0,
    commission: readNumber(summary.commission) ?? 0,
  };
}

function failMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.userMessage;
  return 'No se guardó. Revisa la conexión.';
}

export default function PayoutsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <LiquidacionesBody />
      </AdminFrame>
    </Suspense>
  );
}

function LiquidacionesBody() {
  const session = useSession();
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const months = closedMonths();
  const [monthKey, setMonthKey] = useState(`${months[0]!.year}-${months[0]!.month}`);
  const [settlement, setSettlement] = useState<SettlementResult | null>(null);
  const token = session.token;
  const canSee = hasCapability(session.role, 'finance.view');
  const canSettle = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';

  useEffect(() => {
    if (!token || !canSee) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    let alive = true;
    setError(null);
    adminApi<unknown>('/admin/payouts', token)
      .then((payload) => {
        if (!alive) return;
        const next = readPayouts(payload);
        setPayouts(next);
        setRefs(Object.fromEntries(next.map((item) => [item.id, item.referenceId ?? ''])));
        setOpenId((current) =>
          current && next.some((item) => item.id === current) ? current : (next[0]?.id ?? null)
        );
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, canSee, session.status, nonce]);

  async function act(payout: Payout, action: 'process' | 'complete') {
    if (!token || busy) return;
    const reference = (refs[payout.id] ?? '').trim();
    if (action === 'complete' && !reference) return;
    setBusy(payout.id);
    setActionError(null);
    try {
      await adminApi(`/admin/payouts/${payout.id}/${action}`, token, {
        method: 'POST',
        body: JSON.stringify(reference ? { referenceId: reference } : {}),
      });
      setNotice(
        action === 'complete'
          ? `Liquidación completa · ${amountLabel(payout.net, payout.currency, payout.ambiguous)} · ${reference}`
          : 'Liquidación en proceso'
      );
      setNonce((current) => current + 1);
    } catch (cause) {
      setActionError(failMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function generate() {
    if (!token || busy || !session.orgId) return;
    const [year, month] = monthKey.split('-').map(Number);
    setBusy('generate');
    setActionError(null);
    setNotice(null);
    setSettlement(null);
    try {
      const raw = await adminApi<unknown>(
        `/analytics/promoters/${session.orgId}/settlement`,
        token,
        { method: 'POST', body: JSON.stringify({ month, year }) }
      );
      const parsed = readSettlement(raw);
      if (parsed) setSettlement(parsed);
      setNonce((current) => current + 1);
    } catch (cause) {
      // 400 (el mes no termina) y 409 (ya hay una liquidación de ese periodo) traen su explicación en español.
      setActionError(failMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Liquidaciones</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir liquidaciones"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }
  if (loading || !token) {
    return (
      <div className={styles.stack} aria-busy="true" aria-label="Cargando liquidaciones">
        <div className={styles.skeleton} style={{ height: 48, maxWidth: 360 }} />
        <div className={styles.skeleton} style={{ height: 120 }} />
        <div className={styles.skeleton} style={{ height: 320 }} />
      </div>
    );
  }

  const ambiguous = payouts.some((item) => item.ambiguous);
  const sameCurrency = !ambiguous && payouts.every((item) => item.currency === 'MXN');
  // Solo lo que de verdad se paga: un saldo en contra no es «por pagar» ni un saldo aplicado es «pagado».
  const pending = payouts.filter(
    (item) => (item.status === 'PENDING' || item.status === 'PROCESSING') && item.net > 0
  );
  const done = payouts.filter((item) => item.status === 'COMPLETED' && item.net > 0);
  const against = payouts.filter((item) => payoutKind(item) === 'contra');
  const sum = (list: Payout[]) => list.reduce((total, item) => total + item.net, 0);

  return (
    <section className={styles.stack} style={{ gap: 20 }}>
      <header className={styles.sectionHead} style={{ marginBottom: 0 }}>
        <h1 className={styles.sectionTitle}>Liquidaciones</h1>
        {ambiguous ? (
          <p className={styles.tertiary}>
            Hay ventas en varias monedas: los importes no se suman entre sí.
          </p>
        ) : null}
      </header>

      <div className={styles.kpis}>
        <div className={styles.kpi}>
          <p className={styles.kpiLabel}>Por pagar</p>
          <p className={styles.kpiValue}>{sameCurrency ? formatTicketAmount(sum(pending)) : '—'}</p>
          <p className={styles.kpiNote}>
            <span className={pending.length > 0 ? styles.down : undefined}>
              {pending.length}{' '}
              {pending.length === 1 ? 'liquidación abierta' : 'liquidaciones abiertas'}
            </span>
            {against.length > 0 && sameCurrency ? (
              <span style={{ display: 'block' }}>
                Saldo en contra por descontar {formatTicketAmount(Math.abs(sum(against)))}
              </span>
            ) : null}
          </p>
        </div>
        <div className={styles.kpi}>
          <p className={styles.kpiLabel}>Pagado</p>
          <p className={styles.kpiValue}>{sameCurrency ? formatTicketAmount(sum(done)) : '—'}</p>
          <p className={styles.kpiNote}>
            <span className={done.length > 0 ? styles.up : undefined}>
              {done.length} {done.length === 1 ? 'completada' : 'completadas'}
            </span>
          </p>
        </div>
        <div className={styles.kpi}>
          <p className={styles.kpiLabel}>Aviso automático</p>
          <p className={styles.kpiValue}>Apagado</p>
        </div>
      </div>

      {canSettle ? (
        <div className={styles.detailRow} style={{ alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 220px', display: 'grid', gap: 6 }}>
            <SheetSelect
              label="Generar la liquidación de un mes cerrado"
              value={monthKey}
              placeholder="Elige el mes"
              options={months.map((item) => ({
                value: `${item.year}-${item.month}`,
                label: item.label,
              }))}
              onChange={(next) => {
                setMonthKey(next);
                setActionError(null);
                setSettlement(null);
              }}
            />
          </div>
          <TicketButton
            variant="ghost"
            disabled={busy === 'generate'}
            onClick={() => void generate()}
          >
            {busy === 'generate' ? 'Generando' : 'Generar liquidación'}
          </TicketButton>
        </div>
      ) : null}
      {settlement ? (
        <div className={styles.chipOk} role="status" style={{ display: 'grid', gap: 4 }}>
          <strong>Liquidación de {settlement.period.replace('/', ' / ')} generada</strong>
          <span>
            Neto del periodo {formatTicketAmount(settlement.periodNet)}
            {settlement.carriedBalance !== 0
              ? ` · saldo en contra arrastrado ${formatTicketAmount(settlement.carriedBalance)}`
              : ''}{' '}
            · {settlement.netAmount > 0 ? 'por pagar' : 'saldo'}{' '}
            {formatTicketAmount(settlement.netAmount)}
          </span>
          {settlement.carriedBalance !== 0 ? (
            <span>
              Se restaron {formatTicketAmount(Math.abs(settlement.carriedBalance))} de saldos en
              contra de meses anteriores (devoluciones por encima de las ventas). No se pagan por
              separado.
            </span>
          ) : null}
          {settlement.netAmount < 0 ? (
            <span>
              Queda un saldo en contra de {formatTicketAmount(Math.abs(settlement.netAmount))}: no
              se paga y se resta de la siguiente liquidación.
            </span>
          ) : null}
        </div>
      ) : null}
      {payouts.length === 0 ? (
        <TicketState
          kind="empty"
          title="Todavía no hay liquidaciones"
          action={
            <Link href="/reports" className={styles.ghostLink}>
              Ver reportes
            </Link>
          }
        />
      ) : (
        <div className={styles.tableWrap} data-scroll-x>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Periodo</th>
                <th scope="col" className={styles.num}>
                  Bruto
                </th>
                <th scope="col" className={styles.num}>
                  Comisión
                </th>
                <th scope="col" className={styles.num}>
                  Neto
                </th>
                <th scope="col">Estado</th>
                <th scope="col">Referencia</th>
              </tr>
            </thead>
            <tbody>
              {payouts.map((payout) => {
                const open = openId === payout.id;
                const kind = payoutKind(payout);
                const status =
                  kind === 'aplicado'
                    ? 'Saldo aplicado'
                    : kind === 'contra'
                      ? 'Saldo en contra'
                      : kind === 'cero'
                        ? 'Sin saldo'
                        : (STATUS[payout.status] ?? payout.status);
                const chip =
                  kind === 'aplicado' || kind === 'cero'
                    ? styles.chip
                    : kind === 'contra'
                      ? styles.chipWarn
                      : (STATUS_CHIP[payout.status] ?? styles.chip);
                const reference = refs[payout.id] ?? payout.referenceId ?? '';
                // Solo se paga un saldo a favor: el API rechaza pasar a proceso uno en contra o en cero.
                const actionable =
                  canSettle &&
                  kind === 'favor' &&
                  (payout.status === 'PENDING' || payout.status === 'PROCESSING');
                return (
                  <Fragment key={payout.id}>
                    <tr className={own.row}>
                      <td className={own.cellPeriod}>
                        <button
                          type="button"
                          className={styles.rowToggle}
                          aria-expanded={open}
                          onClick={() => setOpenId(open ? null : payout.id)}
                        >
                          {formatWhen(payout.periodStart)} – {formatWhen(payout.periodEnd)}
                        </button>
                        {kind === 'contra' ? (
                          <p className={styles.rowMeta}>
                            Las devoluciones superaron las ventas del periodo. No se paga: se resta
                            de la siguiente liquidación.
                          </p>
                        ) : kind === 'aplicado' ? (
                          <p className={styles.rowMeta}>
                            Saldo en contra que ya se restó de una liquidación posterior. No es un
                            pago.
                          </p>
                        ) : kind === 'cero' ? (
                          <p className={styles.rowMeta}>
                            Sin ventas ni devoluciones: no hay nada que pagar.
                          </p>
                        ) : null}
                        {payout.ambiguous ? (
                          <p className={styles.rowMeta}>Varias monedas</p>
                        ) : payout.currency && payout.currency !== 'MXN' ? (
                          <p className={styles.rowMeta}>{payout.currency}</p>
                        ) : null}
                      </td>
                      <td className={`${styles.num} ${own.cellGross}`} data-label="Bruto">
                        {amountLabel(payout.gross, payout.currency, payout.ambiguous)}
                      </td>
                      <td
                        className={`${styles.num} ${own.cellComm}`}
                        data-label="Comisión"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        − {amountLabel(payout.commission, payout.currency, payout.ambiguous)}
                      </td>
                      <td className={`${styles.num} ${own.cellNet}`} data-label="Neto">
                        <strong>
                          {amountLabel(payout.net, payout.currency, payout.ambiguous)}
                        </strong>
                      </td>
                      <td className={own.cellStatus}>
                        <span className={chip}>{status}</span>
                      </td>
                      <td className={own.cellRef}>
                        {kind === 'aplicado' ? (
                          <span className={styles.quiet}>
                            Descontado en la liquidación de{' '}
                            {monthOf(payouts.find((item) => item.id === carriedTo(payout))) ??
                              'después'}
                          </span>
                        ) : kind === 'contra' ? (
                          <span className={styles.quiet}>Se descuenta en la siguiente</span>
                        ) : payout.referenceId ? (
                          <span className={styles.mono}>{payout.referenceId}</span>
                        ) : actionable ? (
                          <button
                            type="button"
                            className={styles.panelLinkButton}
                            onClick={() => setOpenId(payout.id)}
                          >
                            Capturar y liquidar
                          </button>
                        ) : (
                          <span className={styles.quiet}>—</span>
                        )}
                      </td>
                    </tr>
                    {open && actionable ? (
                      <tr>
                        <td colSpan={6} className={styles.detailCell}>
                          <div className={styles.detailRow}>
                            <div style={{ flex: '1 1 260px' }}>
                              <Field
                                label="Referencia de la transferencia"
                                hint="Obligatoria para completar."
                                placeholder="Clave de rastreo SPEI"
                                value={reference}
                                onChange={(event) => {
                                  setRefs((current) => ({
                                    ...current,
                                    [payout.id]: event.target.value,
                                  }));
                                  setNotice(null);
                                }}
                              />
                            </div>
                            {payout.status === 'PENDING' ? (
                              <TicketButton
                                variant="ghost"
                                disabled={busy === payout.id}
                                onClick={() => void act(payout, 'process')}
                              >
                                Pasar a proceso
                              </TicketButton>
                            ) : null}
                            <TicketButton
                              disabled={busy === payout.id || !reference.trim()}
                              onClick={() => void act(payout, 'complete')}
                            >
                              Completar liquidación
                            </TicketButton>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {actionError ? (
        <p className={styles.danger} role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? (
        <p className={styles.chipOk} role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
