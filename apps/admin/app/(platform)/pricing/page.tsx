'use client';

/**
 * Precios dinámicos por evento: recomendaciones por oferta, cola de aprobación
 * humana y señales del motor.
 *
 * Conserva todas las llamadas y acciones de la consola anterior: previsualizar,
 * generar y aplicar seguros, aplicar selección (con o sin aprobación), aprobar o
 * rechazar con nota, e historial por oferta. Si el API responde 404 en
 * recomendaciones o en la cola, se muestra tal cual, sin inventar paquetes.
 */

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  Field,
  ParameterCard,
  TicketButton,
  formatCurrency,
  formatDateTime,
  formatDelta,
  formatNumber,
  formatPercent,
} from '@boletera/ui';
import { HttpError, PermissionError } from '@/lib/http';
import { useEvents } from '@/lib/queries';
import { useSession as useAppSession } from '@/lib/use-session';
import { AnonymousView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Param, Segment, SheetSelect, Switch } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import { eventChoiceLabel, pickDefaultEvent } from '../events/_ticket/read';
import {
  PAGE_SIZES,
  buildPendingRows,
  filterPendingRows,
  filterRecommendations,
  generatedAgeLabel,
  isActionable,
  paginate,
  summarizeRecommendations,
  type PageSize,
  type PendingRow,
} from './_lib/derive';
import { confidenceLabel, describeHistoryReason, directionLabel, factorLabel } from './_lib/labels';
import { accionDePrecios, resultadoDePrecios } from '@/lib/accion-precio';
import { motivoDelPrecio } from '@/lib/motivo-precio';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import {
  useApplyRecommendations,
  useOfferPriceHistory,
  usePendingRecommendations,
  usePreviewRecommendations,
  useRecommendationBundle,
  useRevenueEstimate,
  useReviewRecommendation,
  useUpdateDynamicPrices,
} from './_lib/queries';
import type {
  OfferRecommendation,
  PriceHistoryEntry,
  PricingDirection,
  RecommendationBundle,
  RevenueEstimate,
} from './_lib/types';
import { toAmount } from './_lib/types';
import { usePricingUrlState, type PricingView } from './_lib/use-pricing-url-state';
import local from './pricing.module.scss';

const VIEW_OPTIONS: { value: PricingView; label: string }[] = [
  { value: 'recomendaciones', label: 'Recomendaciones' },
  { value: 'aprobaciones', label: 'Aprobaciones' },
  { value: 'senales', label: 'Señales' },
];

type DirectionChoice = 'todas' | PricingDirection;

const DIRECTION_OPTIONS: { value: DirectionChoice; label: string }[] = [
  { value: 'todas', label: 'Todas' },
  { value: 'increase', label: 'Subir' },
  { value: 'decrease', label: 'Bajar' },
  { value: 'hold', label: 'Mantener' },
];

function errorText(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Sin respuesta.';
}

function failText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export default function PricingPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <PreciosGate />
      </AdminFrame>
    </Suspense>
  );
}

/**
 * Quién aplica, aprueba o rechaza cambios de precio: solo administración
 * (decisión de Adam, 13-11-2026). Es la misma lista que WRITE_ROLES en
 * pricing.controller.ts; si cambia allá, cambia aquí.
 */
const PRICE_WRITE_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

function canWritePrices(role: string | null): boolean {
  return PRICE_WRITE_ROLES.has((role ?? '').toUpperCase());
}

const READ_ONLY_NOTE = 'Tu rol solo consulta los precios.';

function PreciosGate() {
  const session = useSession();
  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status === 'loading') return <p className={styles.quiet}>Cargando precios.</p>;
  return <PreciosBody />;
}

function PreciosBody() {
  const { role } = useAppSession();
  const canWrite = canWritePrices(role);
  const readOnlyNote = canWrite ? null : READ_ONLY_NOTE;
  const url = usePricingUrlState();
  const eventsQ = useEvents();

  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [now] = useState(() => Date.now());
  const [previewMode, setPreviewMode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Primer evento disponible si la URL no trae uno.
  useEffect(() => {
    if (url.eventId || !eventsQ.data?.length) return;
    url.setEventId((pickDefaultEvent(eventsQ.data) ?? eventsQ.data[0]).id);
  }, [eventsQ.data, url.eventId, url.setEventId]);

  const eventExists = Boolean(
    url.eventId && eventsQ.data?.some((event) => event.id === url.eventId)
  );
  const activeEventId = eventExists ? url.eventId : '';

  const bundleQ = useRecommendationBundle(activeEventId);
  const pendingQ = usePendingRecommendations(activeEventId);
  const revenueQ = useRevenueEstimate(activeEventId);
  const applyMutation = useApplyRecommendations(activeEventId);
  const reviewMutation = useReviewRecommendation(activeEventId);
  const previewMutation = usePreviewRecommendations(activeEventId);
  const updateMutation = useUpdateDynamicPrices(activeEventId);

  const recommendations = useMemo(() => bundleQ.data?.recommendations ?? [], [bundleQ.data]);
  const openRecommendation = useMemo(
    () =>
      url.offerId ? (recommendations.find((item) => item.offerId === url.offerId) ?? null) : null,
    [recommendations, url.offerId]
  );
  const historyQ = useOfferPriceHistory(openRecommendation?.offerId ?? null);

  const nuevo = usePanelNuevo();
  const accionElegidas = accionDePrecios(
    recommendations.filter((item) => selectedKeys.includes(item.offerId))
  );
  const summary = useMemo(() => summarizeRecommendations(recommendations), [recommendations]);
  // Si todo cambio pide aprobación no hay nada que «aplicar»: el botón principal los manda juntos a la cola.
  const porCambiar = recommendations.filter(isActionable);
  const pedirTodos =
    nuevo && canWrite && porCambiar.length > 0 && porCambiar.every((item) => item.requiresApproval);
  const filtered = useMemo(
    () =>
      filterRecommendations(recommendations, {
        query: url.query,
        directions: url.directions,
        approvalOnly: url.approvalOnly,
        clampedOnly: url.clampedOnly,
      }),
    [recommendations, url.approvalOnly, url.clampedOnly, url.directions, url.query]
  );
  const page = useMemo(
    () => paginate(filtered, url.page, url.pageSize),
    [filtered, url.page, url.pageSize]
  );

  // Si los filtros dejan la página fuera de rango, corrige la URL.
  useEffect(() => {
    if (page.page !== url.page) url.setPage(page.page);
  }, [page.page, url.page, url.setPage]);

  const pendingRows = useMemo(
    () => buildPendingRows(pendingQ.data ?? [], recommendations, now),
    [now, pendingQ.data, recommendations]
  );
  const filteredPending = useMemo(
    () => filterPendingRows(pendingRows, url.query),
    [pendingRows, url.query]
  );

  const forbidden =
    bundleQ.error instanceof PermissionError || pendingQ.error instanceof PermissionError;

  function setMarks(next: { approval?: boolean; clamped?: boolean }) {
    const approval = next.approval ?? url.approvalOnly;
    const clamped = next.clamped ?? url.clampedOnly;
    const marks = [approval ? 'aprobacion' : null, clamped ? 'banda' : null].filter(
      (mark): mark is string => mark != null
    );
    url.setFilterSelection({ direccion: url.directions, marca: marks });
  }

  function setDirection(choice: DirectionChoice) {
    url.setFilterSelection({
      direccion: choice === 'todas' ? [] : [choice],
      marca: [url.approvalOnly ? 'aprobacion' : null, url.clampedOnly ? 'banda' : null].filter(
        (mark): mark is string => mark != null
      ),
    });
  }

  async function refreshAll() {
    setActionError(null);
    await Promise.all([
      eventsQ.refetch(),
      bundleQ.refetch(),
      pendingQ.refetch(),
      revenueQ.refetch(),
    ]);
    setPreviewMode(false);
  }

  async function onPreview() {
    if (!activeEventId) return;
    setActionError(null);
    try {
      await previewMutation.mutateAsync();
      setPreviewMode(true);
      url.setView('recomendaciones');
      setNotice('Revisa los precios y confírmalos para aplicarlos.');
    } catch (error) {
      setActionError(failText(error, 'No se pudieron calcular los precios sugeridos.'));
    }
  }

  async function onGenerate() {
    if (!activeEventId) return;
    setActionError(null);
    try {
      const result = await updateMutation.mutateAsync();
      setPreviewMode(false);
      setSelectedKeys([]);
      setNotice(
        result.message ||
          `Aplicadas ${result.applied} · pendientes ${result.pendingApproval} · retenidas ${result.held}`
      );
      if (result.pendingApproval > 0) url.setView('aprobaciones');
    } catch (error) {
      setActionError(failText(error, 'No se pudieron aplicar los precios.'));
    }
  }

  async function applyOffers(offerIds: readonly string[], confirmApproval: boolean) {
    if (!activeEventId || offerIds.length === 0) return;
    setActionError(null);
    try {
      const result = await applyMutation.mutateAsync({ offerIds, confirmApproval });
      setSelectedKeys([]);
      setPreviewMode(false);
      setNotice(resultadoDePrecios(result));
    } catch (error) {
      setActionError(failText(error, 'No se pudo aplicar.'));
    }
  }

  async function review(recommendationId: string, decision: 'approve' | 'reject', note: string) {
    setActionError(null);
    try {
      await reviewMutation.mutateAsync({ recommendationId, decision, note });
      setNotice(decision === 'approve' ? 'Recomendación aprobada.' : 'Recomendación rechazada.');
    } catch (error) {
      setActionError(failText(error, 'No se pudo revisar.'));
    }
  }

  const head = (
    <header className={styles.sectionHead}>
      <h1 className={styles.sectionTitle}>Precios</h1>
    </header>
  );

  if (eventsQ.error) {
    return (
      <section>
        {head}
        <div className={styles.stack}>
          <p className={styles.danger} role="alert">
            No se pudo cargar el catálogo de eventos. {errorText(eventsQ.error)}
          </p>
          <div>
            <TicketButton variant="secondary" onClick={() => void eventsQ.refetch()}>
              Reintentar
            </TicketButton>
          </div>
        </div>
      </section>
    );
  }
  if (eventsQ.isPending) {
    return (
      <section>
        {head}
        <p className={styles.quiet}>Cargando eventos.</p>
      </section>
    );
  }
  if (!eventsQ.data?.length) {
    return (
      <section>
        {head}
        <div className={styles.stack}>
          <p className={styles.quiet}>Sin eventos. Crea o publica uno para evaluar precios.</p>
          <Link href="/events/new" className={local.link}>
            Crear evento
          </Link>
        </div>
      </section>
    );
  }

  const busy = previewMutation.isPending || updateMutation.isPending;
  const refreshing = bundleQ.isFetching || pendingQ.isFetching || revenueQ.isFetching;

  return (
    <section>
      {head}

      <div className={styles.stack}>
        <div className={local.eventPick}>
          <SheetSelect
            label="Evento"
            value={activeEventId}
            placeholder="Elige un evento"
            options={eventsQ.data.map((event) => ({
              value: event.id,
              label: eventChoiceLabel(event),
            }))}
            onChange={(value) => {
              setSelectedKeys([]);
              setPreviewMode(false);
              setNotice(null);
              url.setEventId(value);
            }}
          />
        </div>
        {activeEventId ? (
          <Link href={`/events/${activeEventId}`} className={local.link}>
            Abrir la ficha del evento
          </Link>
        ) : null}
        <div className={local.toolbar}>
          {/* Aplicar siempre pasa por la vista previa: primero se ven los precios, luego se confirman. */}
          {pedirTodos && !previewMode ? (
            <TicketButton
              disabled={applyMutation.isPending}
              onClick={() =>
                void applyOffers(
                  porCambiar.map((item) => item.offerId),
                  false
                )
              }
            >
              {porCambiar.length === 1
                ? 'Pedir aprobación del cambio'
                : `Pedir aprobación de los ${formatNumber(porCambiar.length)} cambios`}
            </TicketButton>
          ) : !previewMode ? (
            <TicketButton
              variant={canWrite ? 'primary' : 'secondary'}
              disabled={!activeEventId || busy}
              onClick={() => void onPreview()}
            >
              {previewMutation.isPending
                ? 'Calculando'
                : nuevo && recommendations.length > 0
                  ? 'Revisar y aplicar'
                  : 'Ver precios sugeridos'}
            </TicketButton>
          ) : null}
          <TicketButton
            variant="ghost"
            disabled={!activeEventId || refreshing}
            onClick={() => void refreshAll()}
          >
            {refreshing ? 'Actualizando' : 'Actualizar'}
          </TicketButton>
        </div>
        {nuevo && bundleQ.data ? (
          <p className={styles.quiet}>
            {[
              `${formatNumber(bundleQ.data.signals.soldTickets)} de ${formatNumber(bundleQ.data.signals.totalCapacity)} boletos vendidos`,
              summary.increases ? `${formatNumber(summary.increases)} por subir` : null,
              summary.decreases ? `${formatNumber(summary.decreases)} por bajar` : null,
              bundleQ.data.enableDynamic === false ? 'los precios no cambian solos' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : null}
        {readOnlyNote ? (
          <p className={styles.quiet} role="note">
            {readOnlyNote}
          </p>
        ) : null}
        {previewMode && bundleQ.data ? (
          <div className={local.toolbar}>
            <p className={styles.quiet} role="status">
              Vista previa sin guardar · {generatedAgeLabel(bundleQ.data, now)}
            </p>
            {canWrite ? (
              <TicketButton disabled={busy} onClick={() => void onGenerate()}>
                {updateMutation.isPending ? 'Aplicando' : 'Aplicar precios sugeridos'}
              </TicketButton>
            ) : null}
            <TicketButton
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setNotice(null);
                void refreshAll();
              }}
            >
              Cancelar
            </TicketButton>
          </div>
        ) : null}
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
      </div>

      {!activeEventId ? (
        <p className={`${styles.quiet} ${local.block}`}>Elige un evento.</p>
      ) : forbidden ? (
        <p className={`${styles.danger} ${local.block}`} role="alert">
          No tienes acceso a los precios de este evento.
        </p>
      ) : (
        <>
          {nuevo ? null : (
            <div
              className={`${styles.kpis} ${local.block}`}
              role="group"
              aria-label="Resumen de precios"
            >
              <div className={styles.kpi}>
                <p className={styles.kpiLabel}>Zonas evaluadas</p>
                <p className={styles.kpiValue}>
                  {bundleQ.data ? formatNumber(summary.total) : '—'}
                </p>
                <p className={styles.kpiNote}>
                  <span className={styles.up}>{formatNumber(summary.increases)} subir</span>
                  <span className={styles.down}>{formatNumber(summary.decreases)} bajar</span>
                  <span>{formatNumber(summary.holds)} igual</span>
                </p>
              </div>
              <div className={styles.kpi}>
                <p className={styles.kpiLabel}>
                  {nuevo ? 'Ya en la cola de aprobación' : 'Esperan aprobación'}
                </p>
                <p
                  className={styles.kpiValue}
                  style={pendingRows.length > 0 ? { color: 'var(--gold)' } : undefined}
                >
                  {pendingQ.data ? formatNumber(pendingRows.length) : '—'}
                </p>
                {pendingRows.some((row) => row.expired) ? (
                  <p className={styles.kpiNote}>
                    <span className={styles.down}>hay vencidas</span>
                  </p>
                ) : null}
              </div>
              <div className={styles.kpi}>
                <p className={styles.kpiLabel}>
                  {nuevo ? 'Necesitan aprobación' : 'Se aplican sin aprobación'}
                </p>
                <p className={styles.kpiValue}>
                  {bundleQ.data
                    ? formatNumber(nuevo ? summary.requiresApproval : summary.autoApplicable)
                    : '—'}
                </p>
              </div>
              <div className={styles.kpi}>
                <p className={styles.kpiLabel}>Ocupación</p>
                <p className={styles.kpiValue}>
                  {bundleQ.data ? formatPercent(bundleQ.data.signals.occupancyPercent / 100) : '—'}
                </p>
                {bundleQ.data ? (
                  <p className={styles.kpiNote}>
                    {formatNumber(bundleQ.data.signals.soldTickets)} /{' '}
                    {formatNumber(bundleQ.data.signals.totalCapacity)}
                  </p>
                ) : null}
              </div>
            </div>
          )}

          <div className={`${styles.stack} ${local.block}`}>
            {nuevo ? (
              <Segment
                label="Vista de precios"
                value={url.view}
                options={VIEW_OPTIONS.map((o) =>
                  o.value === 'aprobaciones' && pendingRows.length > 0
                    ? { ...o, label: `${o.label} · ${formatNumber(pendingRows.length)}` }
                    : o
                )}
                onChange={url.setView}
              />
            ) : (
              <div role="radiogroup" aria-label="Vista de precios" className={local.viewTabs}>
                {VIEW_OPTIONS.map((option) => {
                  const selected = url.view === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={selected ? local.viewTabOn : local.viewTab}
                      onClick={() => url.setView(option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            )}
            {url.view !== 'senales' && !(nuevo && !url.query && recommendations.length < 10) ? (
              <Field
                label="Buscar"
                kind="search"
                value={url.query}
                placeholder={url.view === 'aprobaciones' ? 'Buscar oferta' : 'Buscar oferta o zona'}
                onChange={(event) => url.setQuery(event.target.value)}
              />
            ) : null}
          </div>

          {url.view === 'recomendaciones' ? (
            <div className={local.block}>
              {bundleQ.error ? (
                <BundleUnavailable error={bundleQ.error} onRetry={() => void bundleQ.refetch()} />
              ) : bundleQ.isPending ? (
                <p className={styles.quiet}>Cargando recomendaciones.</p>
              ) : (
                <div className={styles.stack}>
                  {recommendations.length >= 10 ? (
                    <>
                      <Segment
                        label="Dirección"
                        value={url.directions.length === 1 ? url.directions[0] : 'todas'}
                        options={DIRECTION_OPTIONS}
                        onChange={setDirection}
                      />
                      <div className={local.toolbar}>
                        <Switch
                          label="Solo las que piden aprobación"
                          on={url.approvalOnly}
                          onChange={(on) => setMarks({ approval: on })}
                        />
                        <p className={styles.quiet}>
                          Piden aprobación · {formatNumber(summary.requiresApproval)}
                        </p>
                        <Switch
                          label="Solo acotadas por banda"
                          on={url.clampedOnly}
                          onChange={(on) => setMarks({ clamped: on })}
                        />
                        <p className={styles.quiet}>Acotadas · {formatNumber(summary.clamped)}</p>
                      </div>
                    </>
                  ) : null}
                  {!nuevo && bundleQ.data?.enableDynamic === false ? (
                    <p className={styles.tertiary}>Precio dinámico apagado.</p>
                  ) : null}

                  {selectedKeys.length > 0 ? (
                    <div className={local.toolbar} role="status">
                      <p className={styles.quiet}>
                        {formatNumber(selectedKeys.length)} seleccionada
                        {selectedKeys.length === 1 ? '' : 's'}
                      </p>
                      <TicketButton
                        variant="secondary"
                        disabled={!canWrite || applyMutation.isPending}
                        onClick={() => void applyOffers(selectedKeys, false)}
                      >
                        {accionElegidas.enviar}
                      </TicketButton>
                      {accionElegidas.firmar ? (
                        <TicketButton
                          variant="secondary"
                          disabled={!canWrite || applyMutation.isPending}
                          onClick={() => void applyOffers(selectedKeys, true)}
                        >
                          {accionElegidas.firmar}
                        </TicketButton>
                      ) : null}
                      <TicketButton
                        variant="ghost"
                        disabled={applyMutation.isPending}
                        onClick={() => setSelectedKeys([])}
                      >
                        Limpiar
                      </TicketButton>
                    </div>
                  ) : null}

                  {recommendations.length === 0 ? (
                    <p className={styles.quiet}>El motor no evaluó ofertas para este evento.</p>
                  ) : filtered.length === 0 ? (
                    <div className={styles.stack}>
                      <p className={styles.quiet}>Ninguna oferta con ese criterio.</p>
                      <div>
                        <TicketButton variant="ghost" onClick={url.clearFilters}>
                          Limpiar filtros
                        </TicketButton>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div
                        className={`${styles.tableWrap} ${local.lista}`}
                        data-scroll-x
                        style={{ maxHeight: 'none' }}
                      >
                        <table className={styles.table}>
                          <thead>
                            <tr>
                              <th scope="col">Zona</th>
                              <th scope="col" className={styles.num}>
                                Vigente
                              </th>
                              <th scope="col" className={styles.num}>
                                Sugerido
                              </th>
                              <th scope="col">Cambio</th>
                              {nuevo ? null : <th scope="col">Condición</th>}
                              <th scope="col">
                                <span className={styles.srOnly}>Detalle</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {page.rows.map((item) => (
                              <RecommendationItem
                                key={item.offerId}
                                item={item}
                                open={url.offerId === item.offerId}
                                canWrite={canWrite}
                                applying={applyMutation.isPending}
                                selected={selectedKeys.includes(item.offerId)}
                                history={historyQ.data ?? []}
                                historyPending={historyQ.isPending}
                                historyError={historyQ.error}
                                onToggle={() =>
                                  url.setOfferId(url.offerId === item.offerId ? null : item.offerId)
                                }
                                onSelect={(on) =>
                                  setSelectedKeys((current) =>
                                    on
                                      ? [...current, item.offerId]
                                      : current.filter((key) => key !== item.offerId)
                                  )
                                }
                                onApply={() => void applyOffers([item.offerId], false)}
                                onRetryHistory={() => void historyQ.refetch()}
                              />
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {filtered.length >= 10 ? (
                        <div className={local.toolbar}>
                          <p className={styles.tertiary}>
                            {formatNumber(page.from)}–{formatNumber(page.to)} de{' '}
                            {formatNumber(page.total)}
                          </p>
                          <TicketButton
                            variant="ghost"
                            disabled={page.page <= 1}
                            onClick={() => url.setPage(page.page - 1)}
                          >
                            Anterior
                          </TicketButton>
                          <TicketButton
                            variant="ghost"
                            disabled={page.page >= page.pageCount}
                            onClick={() => url.setPage(page.page + 1)}
                          >
                            Siguiente
                          </TicketButton>
                          <Segment
                            label="Por página"
                            value={String(url.pageSize)}
                            options={PAGE_SIZES.map((size) => ({
                              value: String(size),
                              label: String(size),
                            }))}
                            onChange={(value) => url.setPageSize(Number(value) as PageSize)}
                          />
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </div>
          ) : null}

          {url.view === 'aprobaciones' ? (
            <div className={local.block}>
              {pendingQ.error ? (
                <div className={styles.stack}>
                  <Param name="Cola de aprobación">
                    <ParameterCard
                      name="Cola de aprobación"
                      value="No disponible"
                      effect="Cambios de precio que esperan aprobación."
                    />
                  </Param>
                  <p className={styles.danger} role="alert">
                    {errorText(pendingQ.error)}
                  </p>
                  <div>
                    <TicketButton variant="secondary" onClick={() => void pendingQ.refetch()}>
                      Reintentar
                    </TicketButton>
                  </div>
                </div>
              ) : pendingQ.isPending ? (
                <p className={styles.quiet}>Cargando la cola.</p>
              ) : filteredPending.length === 0 ? (
                <div className={styles.stack}>
                  <p className={styles.quiet}>
                    {url.query.trim() && pendingRows.length > 0
                      ? 'Ninguna recomendación pendiente coincide con la búsqueda.'
                      : 'No hay cambios por aprobar.'}
                  </p>
                  {url.query.trim() && pendingRows.length > 0 ? (
                    <div>
                      <TicketButton variant="ghost" onClick={url.clearFilters}>
                        Limpiar búsqueda
                      </TicketButton>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className={local.queue}>
                  <div className={styles.panelHead}>
                    <div>
                      <h2 className={styles.panelTitle}>Esperan aprobación</h2>
                    </div>
                    <span className={styles.chipGold}>
                      {formatNumber(filteredPending.length)} en cola
                    </span>
                  </div>
                  <div
                    className={styles.tableWrap}
                    data-scroll-x
                    style={{ border: 0, maxHeight: 'none' }}
                  >
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th scope="col">Zona</th>
                          <th scope="col">Cambio de precio</th>
                          <th scope="col">Variación</th>
                          <th scope="col">Vence</th>
                          <th scope="col">
                            <span className={styles.srOnly}>Revisar</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...filteredPending]
                          .sort(
                            (a, b) =>
                              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                          )
                          .map((row) => (
                            <PendingItem
                              key={row.id}
                              row={row}
                              canWrite={canWrite}
                              reviewing={
                                reviewMutation.isPending &&
                                reviewMutation.variables?.recommendationId === row.id
                              }
                              onReview={(decision, note) => void review(row.id, decision, note)}
                            />
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {url.view === 'senales' ? (
            <SignalsBlock
              bundle={bundleQ.data}
              bundleError={bundleQ.error}
              revenue={revenueQ.data}
              revenuePending={revenueQ.isPending}
              revenueError={revenueQ.error}
              onRetryRevenue={() => void revenueQ.refetch()}
            />
          ) : null}
        </>
      )}
    </section>
  );
}

function BundleUnavailable({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className={styles.stack}>
      <Param name="Recomendaciones">
        <ParameterCard
          name="Recomendaciones"
          value="No disponible"
          effect="Precios sugeridos para cada zona del evento."
        />
      </Param>
      <p className={styles.danger} role="alert">
        {errorText(error)}
      </p>
      <div>
        <TicketButton variant="secondary" onClick={onRetry}>
          Reintentar
        </TicketButton>
      </div>
    </div>
  );
}

function RecommendationItem({
  item,
  open,
  canWrite,
  applying,
  selected,
  history,
  historyPending,
  historyError,
  onToggle,
  onSelect,
  onApply,
  onRetryHistory,
}: {
  item: OfferRecommendation;
  open: boolean;
  canWrite: boolean;
  applying: boolean;
  selected: boolean;
  history: readonly PriceHistoryEntry[];
  historyPending: boolean;
  historyError: unknown;
  onToggle: () => void;
  onSelect: (on: boolean) => void;
  onApply: () => void;
  onRetryHistory: () => void;
}) {
  const nuevo = usePanelNuevo();
  const motivo = nuevo ? motivoDelPrecio(item.direction, item.factors) : null;
  const actionable = isActionable(item);
  // «preferente · Preferente»: la zona y la oferta se llaman igual, se dice una vez.
  const mismoNombre = item.zone.localeCompare(item.name, 'es', { sensitivity: 'base' }) === 0;
  const label =
    item.zone === item.name || (nuevo && mismoNombre) ? item.name : `${item.zone} · ${item.name}`;
  const delta = item.deltaPercent;
  const width = Math.min(100, (Math.abs(delta) / 0.3) * 100);
  // En el panel nuevo la acción ya dice si pide aprobación: aquí solo va lo que el botón no cuenta.
  const conBoton = nuevo && canWrite && actionable && item.requiresApproval;
  const marcas =
    conBoton && !item.guardrail.clamped ? null : (
      <div className={local.marks}>
        {conBoton ? null : item.requiresApproval ? (
          <span className={styles.chipGold}>Pide aprobación</span>
        ) : actionable ? (
          <span className={styles.chipOk}>Se aplica solo</span>
        ) : (
          <span className={styles.chip}>Sin cambio</span>
        )}
        {item.guardrail.clamped ? <span className={styles.chipWarn}>Acotada</span> : null}
      </div>
    );
  return (
    <>
      <tr className={open ? local.rowOpen : undefined}>
        <td>
          <strong>{label}</strong>
          <p className={styles.rowMeta}>
            {motivo ?? `Confianza ${confidenceLabel(item.confidence).toLowerCase()}`}
          </p>
          {nuevo ? marcas : null}
        </td>
        <td className={styles.num} data-etiqueta="Vigente">
          {formatCurrency(item.currentPrice)}
        </td>
        <td className={styles.num} data-etiqueta="Sugerido">
          <strong>{formatCurrency(item.recommendedPrice)}</strong>
        </td>
        <td style={{ minWidth: nuevo ? 88 : 160 }}>
          <div className={local.delta}>
            {nuevo ? null : (
              <span className={local.deltaTrack} aria-hidden="true">
                <span
                  className={
                    item.direction === 'increase'
                      ? local.deltaUp
                      : item.direction === 'decrease'
                        ? local.deltaDown
                        : local.deltaHold
                  }
                  style={{ width: `${Math.max(width, item.direction === 'hold' ? 0 : 4)}%` }}
                />
              </span>
            )}
            <span
              className={
                item.direction === 'increase'
                  ? styles.up
                  : item.direction === 'decrease'
                    ? styles.down
                    : styles.quiet
              }
            >
              {item.direction === 'hold' ? 'Igual' : formatDelta(delta)}
            </span>
          </div>
        </td>
        {nuevo ? null : <td>{marcas}</td>}
        <td className={nuevo ? `${styles.num} ${local.acciones}` : styles.num}>
          {/* Pedir la aprobación no cambia el precio: va a la vista. Aplicarlo se decide en el detalle. */}
          {conBoton ? (
            <TicketButton variant="secondary" disabled={applying} onClick={onApply}>
              Pedir aprobación
            </TicketButton>
          ) : null}
          <button
            type="button"
            className={styles.panelLinkButton}
            aria-expanded={open}
            onClick={onToggle}
          >
            {open ? 'Cerrar' : 'Detalle'}
          </button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={nuevo ? 5 : 6} className={styles.detailCell}>
            <div className={local.detail}>
              <ul className={styles.rows}>
                <DetailRow name="Precio vigente" value={formatCurrency(item.currentPrice)} />
                <DetailRow name="Recomendado" value={formatCurrency(item.recommendedPrice)} />
                <DetailRow name="Precio base" value={formatCurrency(item.basePrice)} />
                <DetailRow name="Variación" value={formatDelta(item.deltaPercent)} />
                <DetailRow
                  name="Multiplicador"
                  value={`×${formatNumber(item.recommendedMultiplier, 3)}`}
                />
                <DetailRow name="Confianza" value={confidenceLabel(item.confidence)} />
                <DetailRow
                  name="Banda"
                  value={`${item.guardrail.bandLabel}${item.guardrail.clamped ? ' · acotado' : ''}`}
                />
              </ul>
              <p className={styles.quiet}>{item.explanation}</p>
              <p className={styles.tertiary}>
                {item.guardrail.clamped
                  ? `El candidato era ${formatCurrency(item.guardrail.preClampPrice)}; el motor lo recortó a ${formatCurrency(item.guardrail.floor)} – ${formatCurrency(item.guardrail.ceiling)}.`
                  : `Dentro de ${formatCurrency(item.guardrail.floor)} – ${formatCurrency(item.guardrail.ceiling)}.`}
              </p>

              <p className={local.subTitle}>Factores</p>
              {item.factors.length === 0 ? (
                <p className={styles.quiet}>El motor no adjuntó factores para esta oferta.</p>
              ) : (
                <ul className={styles.rows}>
                  {item.factors.map((factor) => (
                    <li key={`${factor.code}-${factor.detail}`} className={styles.row}>
                      <div className={styles.rowMain}>
                        <p className={styles.rowTitle}>{factorLabel(factor.code)}</p>
                        <p className={styles.rowMeta}>{factor.detail}</p>
                      </div>
                      <p className={styles.tertiary}>
                        {factor.threshold !== undefined
                          ? `umbral ${formatNumber(factor.threshold, 2)}`
                          : ''}
                      </p>
                      <p className={styles.figure}>×{formatNumber(factor.contribution, 3)}</p>
                    </li>
                  ))}
                </ul>
              )}

              <p className={local.subTitle}>Historial de precios</p>
              {historyError ? (
                <div className={styles.stack}>
                  <p className={styles.danger} role="alert">
                    {errorText(historyError)}
                  </p>
                  <div>
                    <TicketButton variant="ghost" onClick={onRetryHistory}>
                      Reintentar
                    </TicketButton>
                  </div>
                </div>
              ) : historyPending ? (
                <p className={styles.quiet}>Cargando historial.</p>
              ) : history.length === 0 ? (
                <p className={styles.quiet}>Sin cambios de precio registrados.</p>
              ) : (
                <ul className={styles.rows}>
                  {history.map((entry) => {
                    const reason = describeHistoryReason(entry.reason);
                    return (
                      <li key={entry.id} className={styles.row}>
                        <div className={styles.rowMain}>
                          <p className={styles.rowTitle}>{reason.label}</p>
                          <p className={styles.rowMeta}>
                            {[formatDateTime(entry.createdAt), reason.detail || null]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <p className={styles.tertiary}>×{formatNumber(entry.priceMultiplier, 3)}</p>
                        <p className={styles.figure}>
                          {formatCurrency(toAmount(entry.adjustedPrice))}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}

              {actionable && canWrite ? (
                <div className={local.toolbar}>
                  <Switch label={`Seleccionar ${label}`} on={selected} onChange={onSelect} />
                  <p className={styles.quiet}>Incluir en la selección</p>
                  <TicketButton variant="secondary" disabled={applying} onClick={onApply}>
                    {item.requiresApproval ? 'Pedir aprobación' : 'Aplicar precio'}
                  </TicketButton>
                </div>
              ) : null}
              {!actionable ? (
                <p className={styles.tertiary}>Sin cambio: no hay nada que aplicar.</p>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function DetailRow({ name, value }: { name: string; value: string }) {
  return (
    <li className={styles.row}>
      <p className={styles.rowTitle}>{name}</p>
      <span />
      <p className={styles.figure}>{value}</p>
    </li>
  );
}

function PendingItem({
  row,
  canWrite,
  reviewing,
  onReview,
}: {
  row: PendingRow;
  canWrite: boolean;
  reviewing: boolean;
  onReview: (decision: 'approve' | 'reject', note: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return (
    <>
      <tr className={open ? local.rowOpen : undefined}>
        <td>
          <strong>{row.offerName}</strong>
          <p className={styles.rowMeta}>{row.zone}</p>
        </td>
        <td style={{ whiteSpace: 'nowrap' }}>
          <span className={styles.quiet}>{formatCurrency(row.currentPrice)}</span> →{' '}
          <strong>{formatCurrency(row.adjustedPrice)}</strong>
        </td>
        <td>
          <span className={row.direction === 'increase' ? styles.up : styles.down}>
            {directionLabel(row.direction)} {formatDelta(row.deltaPercent)}
          </span>
        </td>
        <td>
          {row.expired ? (
            <span className={styles.chipDanger}>Vencida</span>
          ) : (
            <span className={styles.quiet}>{formatDateTime(row.expiresAt)}</span>
          )}
        </td>
        <td className={styles.num}>
          <button
            type="button"
            className={styles.panelLinkButton}
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? 'Cerrar' : canWrite ? 'Revisar' : 'Ver'}
          </button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={5} className={styles.detailCell}>
            <div className={local.detail}>
              <p className={styles.quiet}>
                {row.payload?.explanation ?? 'Sin explicación adjunta; revisa el paquete vigente.'}
              </p>
              <p className={styles.tertiary}>
                Creada {formatDateTime(row.createdAt)} ·{' '}
                {row.expired
                  ? 'vencida: genera un paquete nuevo'
                  : `vence ${formatDateTime(row.expiresAt)}`}
              </p>
              {canWrite ? (
                <>
                  <Field
                    label="Nota"
                    hint="Queda en la bitácora. En un rechazo, es el motivo."
                    value={note}
                    maxLength={500}
                    onChange={(event) => setNote(event.target.value)}
                  />
                  <div className={local.toolbar}>
                    <TicketButton
                      variant="secondary"
                      disabled={row.expired || reviewing}
                      onClick={() => onReview('approve', note)}
                    >
                      Aprobar
                    </TicketButton>
                    <TicketButton
                      variant="danger"
                      disabled={reviewing}
                      onClick={() => onReview('reject', note)}
                    >
                      Rechazar
                    </TicketButton>
                  </div>
                </>
              ) : (
                <p className={styles.tertiary}>Revisar la cola lo hace administración.</p>
              )}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function SignalsBlock({
  bundle,
  bundleError,
  revenue,
  revenuePending,
  revenueError,
  onRetryRevenue,
}: {
  bundle: RecommendationBundle | undefined;
  bundleError: unknown;
  revenue: RevenueEstimate | undefined;
  revenuePending: boolean;
  revenueError: unknown;
  onRetryRevenue: () => void;
}) {
  return (
    <>
      <div className={local.block}>
        <p className={local.subTitle}>Señales del evento</p>
        {bundle ? (
          <ul className={styles.rows}>
            <DetailRow
              name="Días al evento"
              value={formatNumber(bundle.signals.daysUntilEvent, 1)}
            />
            <DetailRow
              name="Ocupación"
              value={formatPercent(bundle.signals.occupancyPercent / 100)}
            />
            <DetailRow name="Ritmo esperado" value={formatPercent(bundle.signals.expectedPace)} />
            <DetailRow name="Ritmo real" value={formatPercent(bundle.signals.actualPace)} />
            <DetailRow
              name="Diferencia de ritmo"
              value={`${formatNumber(bundle.signals.paceDelta * 100, 1)} pp`}
            />
            <DetailRow
              name="Vendidos / aforo"
              value={`${formatNumber(bundle.signals.soldTickets)} / ${formatNumber(bundle.signals.totalCapacity)}`}
            />
          </ul>
        ) : (
          <p
            className={bundleError ? styles.danger : styles.quiet}
            role={bundleError ? 'alert' : undefined}
          >
            {bundleError
              ? `Las señales vienen con las recomendaciones. ${errorText(bundleError)}`
              : 'Sin señales todavía.'}
          </p>
        )}
      </div>
      <div className={local.block}>
        <p className={local.subTitle}>Estimación de ingreso</p>
        <p className={styles.tertiary}>Ingreso bruto a precio base.</p>
        {revenueError ? (
          <div className={styles.stack}>
            <p className={styles.danger} role="alert">
              {errorText(revenueError)}
            </p>
            <div>
              <TicketButton variant="ghost" onClick={onRetryRevenue}>
                Reintentar
              </TicketButton>
            </div>
          </div>
        ) : revenuePending ? (
          <p className={styles.quiet}>Cargando estimación.</p>
        ) : !revenue ? (
          <p className={styles.quiet}>Todavía no hay estimación de ingresos para este evento.</p>
        ) : (
          <ul className={styles.rows}>
            <DetailRow name="Ingreso bruto" value={formatCurrency(revenue.grossRevenue, 0)} />
            <DetailRow name="Comisión" value={formatCurrency(revenue.commission, 0)} />
            <DetailRow name="Ingreso neto" value={formatCurrency(revenue.netRevenue, 0)} />
            <DetailRow name="Ocupación reportada" value={`${revenue.occupancyPercent}%`} />
          </ul>
        )}
      </div>
    </>
  );
}
