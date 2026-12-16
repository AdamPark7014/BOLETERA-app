'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { TicketState } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import {
  AnonymousView,
  ApiErrorView,
  NoOrgView,
  useApiResource,
  useSession,
} from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { NoAccess } from '../../events/_ticket/NoAccess';
import frame from '../../events/_ticket/frame.module.scss';
import { MoneyTabs } from '../_ticket/MoneyTabs';
import { CuadreCard, type CuadreFocus } from './CuadreCard';
import { DetailPanel } from './DetailPanel';
import { ReviewSection, type Pane } from './ReviewSection';
import {
  PERIODS,
  bucketIsClean,
  incidentRow,
  mismatchRow,
  parsePeriod,
  periodRange,
  queryString,
  readIncidents,
  readPendingRefunds,
  readReport,
  reportKey,
  clockTime,
  shortDay,
  totalMismatches,
  type Period,
  type ReviewRow,
  type TabId,
} from './data';
import styles from './conciliacion.module.scss';

/** MoneyTabs aún no lista «Conciliación» en su tipo; el cast se quita cuando la pestaña exista ahí. */
const CURRENT_TAB = 'conciliacion' as const;

export function ConciliacionView() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <MoneyTabs current={CURRENT_TAB} />
        <Body />
      </AdminFrame>
    </Suspense>
  );
}

type Phase = 'loading' | 'error' | 'ready';

function phaseOf(resource: { data: { key: string } | null; error: unknown }, key: string): Phase {
  if (resource.error) return 'error';
  return resource.data && resource.data.key === key ? 'ready' : 'loading';
}

function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.isForbidden && !error.isOrgDenied;
}

function Body() {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const days = parsePeriod(search.get('dias'));
  const eventId = search.get('evento');
  const token = session.token;
  const canSee = hasCapability(session.role, 'finance.view');
  const canRefund = hasCapability(session.role, 'orders.refund');
  const ready = Boolean(token) && canSee;

  const [userTab, setUserTab] = useState<TabId | null>(null);
  const [filters, setFilters] = useState<Partial<Record<TabId, string | null>>>({});
  const [currency, setCurrency] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReviewRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const key = reportKey(days, eventId);
  const rangeKey = String(days);
  const refundKey = eventId ?? '';

  const report = useApiResource(
    ready && token
      ? async (signal) => {
          const { from, to } = periodRange(days);
          const raw = await adminApi<unknown>(
            `/payments/reconciliation?${queryString({ from, to, eventId })}`,
            token,
            { signal }
          );
          const parsed = readReport(raw, key);
          if (!parsed) throw new Error('No se leyó la conciliación.');
          return parsed;
        }
      : null,
    [token, ready, key]
  );

  const incidents = useApiResource(
    ready && token
      ? async (signal) => {
          const { from, to } = periodRange(days);
          const raw = await adminApi<unknown>(
            `/payments/reconciliation/incidents?${queryString({ from, to, limit: 200 })}`,
            token,
            { signal }
          );
          return { key: rangeKey, ...readIncidents(raw) };
        }
      : null,
    [token, ready, rangeKey]
  );

  const refunds = useApiResource(
    ready && canRefund && token
      ? async (signal) => {
          const raw = await adminApi<unknown>(
            `/payments/refunds?${queryString({ status: 'PENDING', limit: 100, sort: 'oldest', eventId })}`,
            token,
            { signal }
          );
          return { key: refundKey, ...readPendingRefunds(raw) };
        }
      : null,
    [token, ready, canRefund, refundKey]
  );

  const incidentRows = useMemo(
    () => (incidents.data ? incidents.data.rows.map(incidentRow) : []),
    [incidents.data]
  );
  const mismatchRows = useMemo(
    () => (report.data ? report.data.mismatches.map(mismatchRow) : []),
    [report.data]
  );
  const refundRows = refunds.data?.rows ?? [];

  // Con otro periodo o evento, los filtros de antes ya no significan lo mismo.
  useEffect(() => {
    setFilters({});
    setCurrency(null);
  }, [key]);

  // El aviso de «reembolso marcado» se va solo.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function go(next: { dias?: Period; evento?: string | null }) {
    const params = new URLSearchParams(search.toString());
    if (next.dias != null) params.set('dias', String(next.dias));
    if (next.evento === null) params.delete('evento');
    const text = params.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  }

  function reloadAll() {
    report.reload();
    incidents.reload();
    if (canRefund) refunds.reload();
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status === 'loading') return <PageSkeleton />;
  if (!canSee) {
    return (
      <section className={styles.page}>
        <h1 className={frame.sectionTitle}>Conciliación</h1>
        <NoAccess />
      </section>
    );
  }

  const reportPhase = phaseOf(report, key);
  const incidentPhase = phaseOf(incidents, rangeKey);
  const refundPhase: Phase = !canRefund ? 'ready' : phaseOf(refunds, refundKey);
  const data = reportPhase === 'ready' ? report.data : null;
  const from = periodRange(days).from;
  const to = data?.generatedAt ?? new Date().toISOString();
  const refreshing = report.loading || incidents.loading || (canRefund && refunds.loading);

  const diffTotal = data ? totalMismatches(data) : null;
  const incidentTotal = incidentPhase === 'ready' ? incidentRows.length : null;
  const refundTotal = refundPhase === 'ready' && canRefund ? refundRows.length : null;

  const panes: Pane[] = [
    {
      id: 'diferencias',
      label: 'Diferencias',
      phase: reportPhase,
      rows: mismatchRows,
      count: diffTotal,
      countPlus: false,
      refreshing: report.loading && reportPhase === 'ready',
      error: report.error,
      reload: report.reload,
      note:
        data?.mismatchesTruncated && diffTotal != null
          ? `Se muestran las primeras ${mismatchRows.length} de ${diffTotal.toLocaleString('es-MX')} diferencias; acota el periodo para ver el resto.`
          : null,
      emptyText: 'Sin diferencias en este periodo.',
    },
    {
      id: 'incidencias',
      label: 'Incidencias',
      phase: incidentPhase,
      rows: incidentRows,
      count: incidentTotal,
      countPlus: incidents.data?.hasMore ?? false,
      refreshing: incidents.loading && incidentPhase === 'ready',
      error: incidents.error,
      reload: incidents.reload,
      note:
        [
          incidents.data?.hasMore
            ? `Se muestran las ${incidentRows.length} más recientes; acota el periodo para ver el resto.`
            : null,
          eventId ? 'Las incidencias no se filtran por evento: son de toda la organización.' : null,
        ]
          .filter(Boolean)
          .join(' ') || null,
      emptyText: 'Sin incidencias en este periodo.',
    },
    ...(canRefund
      ? [
          {
            id: 'reembolsos' as const,
            label: 'Reembolsos por completar',
            shortLabel: 'Reembolsos',
            phase: refundPhase,
            rows: refundRows,
            count: refundTotal,
            countPlus: refunds.data?.hasMore ?? false,
            refreshing: refunds.loading && refundPhase === 'ready',
            error: refunds.error,
            reload: refunds.reload,
            note: refunds.data?.hasMore
              ? `Se muestran los ${refundRows.length} más antiguos; completa algunos para ver el resto.`
              : 'Son todos los pendientes, sin importar el periodo.',
            emptyText: 'No hay reembolsos por completar.',
          },
        ]
      : []),
  ];

  const firstWithRows = panes.find((pane) => (pane.count ?? 0) > 0)?.id ?? 'diferencias';
  const tab: TabId = panes.some((pane) => pane.id === userTab) ? (userTab as TabId) : firstWithRows;

  const allSettled = panes.every((pane) => pane.phase === 'ready');
  const allClear =
    allSettled && data != null && !data.truncated && panes.every((pane) => (pane.count ?? 0) === 0);

  function openTab(next: TabId, filter: string | null = null, nextCurrency: string | null = null) {
    setUserTab(next);
    setFilters((current) => ({ ...current, [next]: filter }));
    setCurrency(nextCurrency);
    document.getElementById('panel-revisar')?.scrollIntoView({ block: 'nearest' });
  }

  function focusFromCard(focus: CuadreFocus) {
    openTab('diferencias', focus.filter, focus.currency);
  }

  if (reportPhase === 'error' && isForbidden(report.error)) {
    return (
      <section className={styles.page}>
        <h1 className={frame.sectionTitle}>Conciliación</h1>
        <NoAccess />
      </section>
    );
  }

  const multiCurrency = (data?.buckets.length ?? 0) > 1;

  return (
    <section className={styles.page} aria-busy={refreshing}>
      <header className={styles.head}>
        <h1 className={frame.sectionTitle}>Conciliación</h1>
        <p className={styles.lede}>
          ¿Todo lo que se cobró en Banorte llegó y cuadra con las órdenes?
        </p>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.segment} role="radiogroup" aria-label="Periodo">
          {PERIODS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={option === days}
              className={styles.segBtn}
              onClick={() => go({ dias: option })}
            >
              {option} días
            </button>
          ))}
        </div>
        <p className={styles.range}>
          {shortDay(from)} – {shortDay(to)}
          {data?.generatedAt ? (
            <span className={styles.muted}> · corte {clockTime(data.generatedAt)}</span>
          ) : null}
        </p>
        <button
          type="button"
          className={styles.refresh}
          onClick={reloadAll}
          disabled={refreshing}
          aria-label="Actualizar la conciliación"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path
              d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Actualizar
        </button>
        {eventId ? (
          <Link
            href={days === 30 ? pathname : `${pathname}?dias=${days}`}
            className={styles.scopeChip}
            aria-label="Quitar el filtro de evento"
          >
            Un solo evento <span aria-hidden="true">×</span>
          </Link>
        ) : null}
      </div>

      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      {reportPhase === 'error' ? (
        <ApiErrorView error={report.error} context="abrir la conciliación" onRetry={reloadAll} />
      ) : reportPhase === 'loading' ? (
        <>
          <div className={frame.skeleton} style={{ height: 232 }} aria-label="Cargando el cuadre" />
          <div className={frame.skeleton} style={{ height: 320 }} aria-hidden="true" />
        </>
      ) : data ? (
        <>
          {data.buckets.length > 0 ? (
            <div className={styles.cuadres} data-refreshing={report.loading || undefined}>
              {data.buckets.map((bucket, index) => (
                <CuadreCard
                  key={bucket.currency}
                  bucket={bucket}
                  compact={multiCurrency && index > 0 && bucketIsClean(bucket)}
                  currencyFilter={multiCurrency ? bucket.currency : null}
                  canSeeRefunds={canRefund}
                  onFocus={focusFromCard}
                  onRefunds={() => openTab('reembolsos')}
                />
              ))}
            </div>
          ) : null}

          {data.truncated && data.note ? <p className={styles.warn}>{data.note}</p> : null}

          {allClear ? (
            <TicketState
              kind={data.buckets.length > 0 ? 'done' : 'empty'}
              align="start"
              title={
                data.buckets.length > 0
                  ? 'Todo cuadra en este periodo'
                  : 'Sin cobros en este periodo'
              }
              body={
                data.buckets.length > 0
                  ? `Del ${shortDay(from)} al ${shortDay(to)}: sin diferencias, incidencias ni reembolsos por completar.`
                  : `Del ${shortDay(from)} al ${shortDay(to)} no hay órdenes pagadas.${days < 90 ? ' Prueba con un periodo más largo.' : ''}`
              }
            />
          ) : (
            <ReviewSection
              panes={panes}
              tab={tab}
              onTab={(next) => {
                setUserTab(next);
              }}
              filter={filters[tab] ?? null}
              onFilter={(next) => setFilters((current) => ({ ...current, [tab]: next }))}
              currency={currency}
              onCurrency={setCurrency}
              selectedKey={selected?.key ?? null}
              onOpen={setSelected}
            />
          )}
        </>
      ) : null}

      {selected && token ? (
        <DetailPanel
          row={selected}
          token={token}
          canRefund={canRefund}
          onClose={() => setSelected(null)}
          onCompleted={(row) => {
            setSelected(null);
            setNotice(`Reembolso de ${row.folio} marcado como hecho. Se avisó al comprador.`);
            report.reload();
            refunds.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function PageSkeleton() {
  return (
    <section className={styles.page}>
      <header className={styles.head}>
        <h1 className={frame.sectionTitle}>Conciliación</h1>
        <p className={styles.lede}>
          ¿Todo lo que se cobró en Banorte llegó y cuadra con las órdenes?
        </p>
      </header>
      <div className={frame.skeleton} style={{ height: 232 }} aria-label="Cargando" />
      <div className={frame.skeleton} style={{ height: 320 }} aria-hidden="true" />
    </section>
  );
}
