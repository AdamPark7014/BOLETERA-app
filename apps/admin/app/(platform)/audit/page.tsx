'use client';

/**
 * Bitácora de auditoría.
 *
 * Nota sobre el API: `GET /organization/:orgId/audit` solo acepta `limit`. No
 * hay filtros de servidor ni paginación expuesta, así que el filtrado es del
 * lado del cliente sobre la ventana traída.
 */

import { NoAccess } from '@/app/(platform)/events/_ticket/NoAccess';
import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  PLATFORM_TIMEZONE,
  dayKeyInZone,
  parseLocalDateTime,
  zonedTimeToUtc,
} from '@boletera/shared';
import { Field, TicketButton } from '@boletera/ui';
import { hasCapability } from '@/lib/permissions';
import { getAuditLog } from '@/lib/platform-api';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Segment, SheetSelect } from '../events/_ticket/controls';
import styles from '../events/_ticket/frame.module.scss';
import { formatCount, formatWhen } from '../events/_ticket/read';
import { actionLabel, entityLabel } from './_lib/labels';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import { ListaAgrupada } from './ListaAgrupada';
import own from './audit.module.scss';

type AuditRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  userId?: string | null;
  /** Nombre o correo de quien actuó (el API lo une con User). */
  actorName?: string | null;
  /** Folio de la orden o título del evento. */
  entityName?: string | null;
  metadata?: Record<string, unknown> | null;
};

/** Cuántas filas se traen por ventana. */
const PAGE_SIZES = ['80', '200', '500'] as const;
type PageSize = (typeof PAGE_SIZES)[number];

/** Los que se pintan de entrada; el resto se pide con «Ver más» para no dejar una página de trece pantallas. */
const PRIMEROS = 20;
const LIMIT_OPTIONS = PAGE_SIZES.map((value) => ({ value, label: `Últimas ${value}` }));

/**
 * Acciones destacadas: las que se buscan cuando algo salió mal con el dinero o
 * con un acceso. Se listan explícitas para filtrarlas sin saber su nombre.
 */
const NOTABLE_ACTIONS: { value: string; label: string; severity: 'alert' | 'info' }[] = [
  { value: 'payment.settlement_mismatch', label: 'Cobro con monto distinto', severity: 'alert' },
  { value: 'payment.late_settlement', label: 'Pago que llegó tarde', severity: 'alert' },
  { value: 'payment.late_issued', label: 'Pago tardío con boletos entregados', severity: 'info' },
  { value: 'payment.duplicate_settlement', label: 'Se cobró dos veces', severity: 'alert' },
  { value: 'payment.duplicate_refunded', label: 'Se devolvió un cobro repetido', severity: 'info' },
  { value: 'payment.duplicate_dismissed', label: 'Cobro repetido: era el mismo', severity: 'info' },
  {
    value: 'order.settlement_failed',
    label: 'Se cobró, pero faltan los boletos',
    severity: 'alert',
  },
  { value: 'order.capture_uncertain', label: 'No sabemos si se cobró', severity: 'alert' },
  {
    value: 'order.insufficient_inventory',
    label: 'Pagó, pero ya no había boletos',
    severity: 'alert',
  },
  { value: 'order.paid_delivery', label: 'Boletos entregados', severity: 'info' },
  { value: 'order.paid_delivery_blocked', label: 'Entrega rechazada', severity: 'alert' },
  { value: 'order.comp_issued', label: 'Cortesía emitida', severity: 'info' },
  { value: 'access.qr.reissued_by_staff', label: 'QR reemitido en puerta', severity: 'info' },
];

const NOTABLE_BY_VALUE = new Map(NOTABLE_ACTIONS.map((item) => [item.value, item]));

type QuickRange = 'all' | 'today' | '7d' | '30d';

const QUICK_RANGES: { value: QuickRange; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'today', label: 'Hoy' },
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
];

const ALL_ACTIONS = '__todas__';

/** Instante en que empieza (o termina) un día de la plataforma, sin depender de la zona del navegador. */
function instantOfDay(day: string, time: string): Date {
  return zonedTimeToUtc(parseLocalDateTime(`${day}T${time}`), PLATFORM_TIMEZONE);
}

function startOfQuickRange(range: QuickRange): Date | null {
  const now = new Date();
  switch (range) {
    case 'today':
      return instantOfDay(dayKeyInZone(now, PLATFORM_TIMEZONE), '00:00:00');
    case '7d':
      return new Date(now.getTime() - 7 * 86_400_000);
    case '30d':
      return new Date(now.getTime() - 30 * 86_400_000);
    default:
      return null;
  }
}

/** Nombre que da el API; si no, el correo guardado en la acción. Nunca el id crudo. */
function actorOf(row: AuditRow): string {
  const meta = row.metadata ?? {};
  const email =
    typeof meta.actorEmail === 'string'
      ? meta.actorEmail
      : typeof meta.email === 'string'
        ? meta.email
        : null;
  if (row.actorName) return row.actorName;
  if (email) return email;
  if (row.userId) return 'Usuario';
  return 'Sistema';
}

function labelOf(action: string): string {
  return NOTABLE_BY_VALUE.get(action)?.label ?? actionLabel(action);
}

export default function AuditPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <AuditoriaBody />
      </AdminFrame>
    </Suspense>
  );
}

function AuditoriaBody() {
  const session = useSession();
  const nuevo = usePanelNuevo();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [limit, setLimit] = useState<PageSize>('80');
  const [nonce, setNonce] = useState(0);
  const [actor, setActor] = useState('');
  const [action, setAction] = useState('');
  const [quick, setQuick] = useState<QuickRange>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [masFiltros, setMasFiltros] = useState(false);
  const [visibles, setVisibles] = useState(PRIMEROS);
  const token = session.token;
  const orgId = session.status === 'ready' ? session.orgId : null;
  const canSee = hasCapability(session.role, 'audit.view');

  useEffect(() => {
    if (!token || !orgId || !canSee) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    getAuditLog(token, orgId, Number(limit))
      .then((payload) => {
        if (alive) setRows(Array.isArray(payload) ? payload : []);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setRows([]);
        setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, orgId, canSee, session.status, limit, nonce]);

  const actionOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.action, (counts.get(row.action) ?? 0) + 1);
    const notable = NOTABLE_ACTIONS.map((item) => ({
      value: item.value,
      label: `${item.label} · ${formatCount(counts.get(item.value) ?? 0)}`,
    }));
    const others = [...counts.keys()]
      .filter((value) => !NOTABLE_BY_VALUE.has(value))
      .sort()
      .map((value) => ({
        value,
        label: `${actionLabel(value)} · ${formatCount(counts.get(value) ?? 0)}`,
      }));
    return [{ value: ALL_ACTIONS, label: 'Todas las acciones' }, ...notable, ...others];
  }, [rows]);

  const filtered = useMemo(() => {
    const quickStart = startOfQuickRange(quick);
    const fromDate = from ? instantOfDay(from, '00:00:00') : quickStart;
    // El día "hasta" se incluye entero.
    const toDate = to ? new Date(instantOfDay(to, '23:59:59').getTime() + 999) : null;
    const needle = actor.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (action && row.action !== action) return false;
        const when = new Date(row.createdAt);
        if (fromDate && when < fromDate) return false;
        if (toDate && when > toDate) return false;
        if (needle) {
          const haystack = `${actorOf(row)} ${row.userId ?? ''}`.toLowerCase();
          if (!haystack.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [rows, actor, action, quick, from, to]);

  const alerts = useMemo(
    () => filtered.filter((row) => NOTABLE_BY_VALUE.get(row.action)?.severity === 'alert').length,
    [filtered]
  );
  const otrosFiltros = [action, from || to, quick !== 'all'].filter(Boolean).length;
  const anyFilter = Boolean(actor || action || from || to || quick !== 'all');

  function clearFilters() {
    setActor('');
    setAction('');
    setQuick('all');
    setFrom('');
    setTo('');
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canSee && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Bitácora</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir la auditoría"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }
  if (!token || (loading && rows.length === 0)) {
    return (
      <div className={styles.stack} aria-busy="true" aria-label="Cargando bitácora">
        <div className={styles.skeleton} style={{ height: 48, maxWidth: 320 }} />
        <div className={styles.skeleton} style={{ height: 120 }} />
        <div className={styles.skeleton} style={{ height: 320 }} />
      </div>
    );
  }

  return (
    <section className={styles.page}>
      <header className={styles.sectionHead} style={{ marginBottom: 0 }}>
        <h1 className={styles.sectionTitle}>Bitácora</h1>
      </header>

      {alerts > 0 ? (
        <div className={own.alert}>
          <p className={styles.danger} role="alert">
            {formatCount(alerts)} {alerts === 1 ? 'evento' : 'eventos'} de pago o inventario por
            revisar: descuadres, liquidaciones fallidas o inventario insuficiente.
          </p>
        </div>
      ) : null}

      <div className={own.filters} data-abiertos={masFiltros}>
        <div className={own.line}>
          <div className={own.grow}>
            <Field
              label="Quién"
              kind="search"
              placeholder="Nombre o correo"
              value={actor}
              onChange={(event) => setActor(event.target.value)}
            />
          </div>
          <div className={own.abrir}>
            <TicketButton
              variant="secondary"
              aria-expanded={masFiltros}
              onClick={() => setMasFiltros((v) => !v)}
            >
              {otrosFiltros > 0 ? `Filtros · ${otrosFiltros}` : 'Filtros'}
            </TicketButton>
          </div>
          <div className={`${own.grow} ${own.extra}`}>
            <p className={own.label}>Acción</p>
            <SheetSelect
              label="Acción"
              value={action || ALL_ACTIONS}
              placeholder="Todas las acciones"
              options={actionOptions}
              onChange={(next) => setAction(next === ALL_ACTIONS ? '' : next)}
            />
          </div>
        </div>
        <div className={`${own.line} ${own.extra}`}>
          <div className={own.fixed}>
            <p className={own.label}>Rango</p>
            <div className={own.seg}>
              <Segment
                label="Rango"
                value={quick}
                options={QUICK_RANGES}
                onChange={(next) => {
                  setQuick(next);
                  setFrom('');
                  setTo('');
                }}
              />
            </div>
          </div>
          <div className={own.date}>
            <Field
              label="Desde"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => {
                setFrom(event.target.value);
                setQuick('all');
              }}
            />
          </div>
          <div className={own.date}>
            <Field
              label="Hasta"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                setQuick('all');
              }}
            />
          </div>
          {nuevo ? null : (
            <div className={own.fixed}>
              <p className={own.label}>Filas a traer</p>
              <div className={own.seg}>
                <Segment
                  label="Filas a traer"
                  value={limit}
                  options={LIMIT_OPTIONS}
                  onChange={setLimit}
                />
              </div>
            </div>
          )}
        </div>
        <div className={`${own.line} ${own.cuenta}`}>
          <p className={styles.tertiary}>
            {loading
              ? 'Actualizando.'
              : filtered.length === rows.length
                ? `${formatCount(rows.length)} movimientos`
                : `${formatCount(filtered.length)} de ${formatCount(rows.length)} movimientos`}
          </p>
          {anyFilter ? (
            <TicketButton variant="ghost" onClick={clearFilters}>
              Limpiar filtros
            </TicketButton>
          ) : null}
          <TicketButton
            variant="secondary"
            disabled={loading}
            onClick={() => setNonce((current) => current + 1)}
          >
            Actualizar
          </TicketButton>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>
            {rows.length === 0 ? 'La bitácora está vacía' : 'Ningún movimiento coincide'}
          </p>
          <p className={styles.quiet}>
            {rows.length === 0
              ? 'Aquí quedarán los cambios de precios, reembolsos, accesos y equipo.'
              : nuevo
                ? 'Amplía el rango o quita un filtro.'
                : 'Amplía el rango, trae más filas o quita un filtro.'}
          </p>
          {anyFilter ? (
            <TicketButton variant="ghost" onClick={clearFilters}>
              Limpiar filtros
            </TicketButton>
          ) : null}
        </div>
      ) : nuevo ? (
        <>
          <ListaAgrupada
            hoy={dayKeyInZone(new Date(), PLATFORM_TIMEZONE)}
            movimientos={filtered.map((row) => ({
              id: row.id,
              cuando: row.createdAt,
              dia: dayKeyInZone(new Date(row.createdAt), PLATFORM_TIMEZONE),
              accion: labelOf(row.action),
              alerta: NOTABLE_BY_VALUE.get(row.action)?.severity === 'alert',
              quien: actorOf(row),
              // Sin folio ni nombre, el tipo a secas («Apartado») no dice nada.
              sobre: row.entityName ?? '',
            }))}
          />
          {rows.length >= Number(limit) && limit !== '500' ? (
            <div className={own.mas}>
              <TicketButton
                variant="secondary"
                disabled={loading}
                onClick={() => setLimit(limit === '80' ? '200' : '500')}
              >
                {loading ? 'Cargando' : 'Ver más antiguos'}
              </TicketButton>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className={`${styles.tableWrap} ${own.tabla}`} data-scroll-x>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Cuándo</th>
                  <th scope="col">Acción</th>
                  <th scope="col">Quién</th>
                  <th scope="col">Sobre</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, visibles).map((row) => {
                  const notable = NOTABLE_BY_VALUE.get(row.action);
                  return (
                    <tr key={row.id}>
                      <td style={{ whiteSpace: 'nowrap' }} className={styles.quiet}>
                        {formatWhen(row.createdAt)}
                      </td>
                      <td>
                        {notable ? (
                          <span
                            className={
                              notable.severity === 'alert' ? styles.chipDanger : styles.chipGold
                            }
                          >
                            {labelOf(row.action)}
                          </span>
                        ) : (
                          <strong>{labelOf(row.action)}</strong>
                        )}
                      </td>
                      <td className={own.actor}>{actorOf(row)}</td>
                      <td>
                        {/* «Registro» a secas no dice nada: sin tipo ni nombre conocidos, el renglón se queda limpio. */}
                        {row.entityName || entityLabel(row.entityType) !== 'Registro' ? (
                          <span className={own.sobre}>{entityLabel(row.entityType)}</span>
                        ) : null}
                        {row.entityName ? (
                          <span className={own.code}> {row.entityName}</span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length > visibles ? (
            <div className={own.mas}>
              <TicketButton variant="secondary" onClick={() => setVisibles((v) => v + PRIMEROS)}>
                Ver más movimientos
              </TicketButton>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
