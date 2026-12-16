'use client';

import { useMemo, type KeyboardEvent } from 'react';
import { TicketButton, TicketState } from '@boletera/ui';
import { ApiErrorView } from '../../events/_shared/api-state';
import frame from '../../events/_ticket/frame.module.scss';
import { ReviewTable } from './ReviewTable';
import { INCIDENT_FILTERS, type ReviewRow, type TabId } from './data';
import styles from './conciliacion.module.scss';

export type Pane = {
  id: TabId;
  label: string;
  /** Nombre corto para el teléfono, donde tres pestañas no caben con el nombre largo. */
  shortLabel?: string;
  phase: 'loading' | 'error' | 'ready';
  /** Filas que se pueden pintar (ya sin filtrar). */
  rows: ReviewRow[];
  /** Cuántas hay en total según el API; puede ser mayor que `rows`. */
  count: number | null;
  /** El conteo es un mínimo: hay más en el servidor que las que se leyeron. */
  countPlus: boolean;
  /** La lista se refrescó con datos que ya estaban en pantalla. */
  refreshing: boolean;
  error: unknown;
  reload: () => void;
  /** Aviso sobre lo que la tabla no incluye. */
  note: string | null;
  emptyText: string;
};

const FILTERS: Record<TabId, { id: string; label: string }[]> = {
  diferencias: [
    { id: 'sin_pago', label: 'Sin pago' },
    { id: 'distinto', label: 'Monto distinto' },
  ],
  incidencias: INCIDENT_FILTERS,
  reembolsos: [{ id: 'urgente', label: 'Más de 24 h' }],
};

/** Pestañas, filtros y tabla de «Qué revisar». Cada pestaña trae su propia carga, vacío y error. */
export function ReviewSection({
  panes,
  tab,
  onTab,
  filter,
  onFilter,
  currency,
  onCurrency,
  selectedKey,
  onOpen,
}: {
  panes: Pane[];
  tab: TabId;
  onTab: (tab: TabId) => void;
  filter: string | null;
  onFilter: (filter: string | null) => void;
  currency: string | null;
  onCurrency: (currency: string | null) => void;
  selectedKey: string | null;
  onOpen: (row: ReviewRow) => void;
}) {
  const pane = panes.find((item) => item.id === tab) ?? panes[0]!;
  const scoped = useMemo(
    () =>
      pane.id === 'diferencias' && currency
        ? pane.rows.filter((row) => row.currency === currency)
        : pane.rows,
    [pane, currency]
  );
  const visible = filter ? scoped.filter((row) => row.filter === filter) : scoped;
  const chips = FILTERS[pane.id]
    .map((chip) => ({ ...chip, n: scoped.filter((row) => row.filter === chip.id).length }))
    .filter((chip) => chip.n > 0 || chip.id === filter);
  const showChips = chips.length > 1 || filter != null || (pane.id === 'diferencias' && currency);

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const at = panes.findIndex((item) => item.id === tab);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? panes.length - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + panes.length) % panes.length;
    const target = panes[next];
    if (!target) return;
    onTab(target.id);
    document.getElementById(`tab-${target.id}`)?.focus();
  }

  return (
    <section className={styles.review} aria-label="Qué revisar">
      <h2 className={styles.reviewTitle}>Qué revisar</h2>
      <div className={styles.tabs} role="tablist" aria-label="Qué revisar" onKeyDown={moveFocus}>
        {panes.map((item) => {
          const selected = item.id === tab;
          return (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls="panel-revisar"
              tabIndex={selected ? 0 : -1}
              className={styles.tab}
              onClick={() => onTab(item.id)}
            >
              {item.shortLabel ? (
                <>
                  <span className={styles.labelFull}>{item.label}</span>
                  <span className={styles.labelShort}>{item.shortLabel}</span>
                </>
              ) : (
                item.label
              )}
              {item.count != null ? (
                <span className={styles.tabCount} data-alert={item.count > 0 || undefined}>
                  {item.count.toLocaleString('es-MX')}
                  {item.countPlus ? '+' : ''}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        id="panel-revisar"
        role="tabpanel"
        aria-labelledby={`tab-${pane.id}`}
        aria-busy={pane.phase === 'loading' || pane.refreshing}
        className={styles.reviewBody}
        data-refreshing={pane.refreshing || undefined}
      >
        {pane.phase === 'loading' ? (
          <div className={styles.skeletonList} aria-label="Cargando">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className={frame.skeleton} style={{ height: 64 }} />
            ))}
          </div>
        ) : pane.phase === 'error' ? (
          <ApiErrorView
            error={pane.error}
            context={`abrir ${pane.label.toLowerCase()}`}
            onRetry={pane.reload}
          />
        ) : (
          <>
            {showChips ? (
              <div className={styles.chips} role="group" aria-label="Filtrar">
                <button
                  type="button"
                  className={styles.chip}
                  aria-pressed={filter == null}
                  onClick={() => onFilter(null)}
                >
                  Todas <span className={styles.chipN}>{scoped.length}</span>
                </button>
                {chips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={styles.chip}
                    aria-pressed={filter === chip.id}
                    onClick={() => onFilter(filter === chip.id ? null : chip.id)}
                  >
                    {chip.label} <span className={styles.chipN}>{chip.n}</span>
                  </button>
                ))}
                {pane.id === 'diferencias' && currency ? (
                  <button
                    type="button"
                    className={styles.chip}
                    aria-pressed="true"
                    aria-label={`Quitar el filtro ${currency}`}
                    onClick={() => onCurrency(null)}
                  >
                    {currency} <span aria-hidden="true">×</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {pane.rows.length === 0 ? (
              <p className={styles.emptyLine}>{pane.emptyText}</p>
            ) : visible.length === 0 ? (
              <TicketState
                kind="empty"
                align="start"
                title="Nada con este filtro"
                action={
                  <TicketButton
                    variant="secondary"
                    onClick={() => {
                      onFilter(null);
                      onCurrency(null);
                    }}
                  >
                    Quitar filtros
                  </TicketButton>
                }
              />
            ) : (
              <ReviewTable tab={pane.id} rows={visible} selectedKey={selectedKey} onOpen={onOpen} />
            )}

            {pane.note ? <p className={styles.note}>{pane.note}</p> : null}
          </>
        )}
      </div>
    </section>
  );
}
