'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ParameterCard, TicketButton } from '@boletera/ui';
import { adminApi, getStoredToken } from '@/lib/api';
import { useAccessMetrics } from '@/lib/queries/metrics';
import { useSession } from '@/lib/use-session';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { Param, Segment } from '../events/_ticket/controls';
import frame from '../events/_ticket/frame.module.scss';
import own from './access.module.scss';
import { formatCount, formatPercentPoints } from './_lib/format';
import { ACCESS_RANGE_OPTIONS, buildAccessRange, type AccessRangeKey } from './_lib/range';

const RANGE_OPTIONS = ACCESS_RANGE_OPTIONS.map((key) => ({
  value: key,
  label: buildAccessRange(key).label,
}));

export function PuertaPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <PuertaBody />
      </AdminFrame>
    </Suspense>
  );
}

type DayEvent = { id: string; title: string; startsAt: string };

/** Funciones que empiezan hoy (o empezaron hace menos de 6 h y siguen en puerta). */
function todaysEvents(list: DayEvent[], now: Date): DayEvent[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86_400_000);
  const recent = now.getTime() - 6 * 3_600_000;
  return list
    .filter((e) => {
      const t = new Date(e.startsAt).getTime();
      return (t >= start.getTime() && t < end.getTime()) || (t >= recent && t < now.getTime());
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

function PuertaBody() {
  // Las funciones de hoy van primero: el modo día es para operar la puerta, no para leer métricas
  // (auditoría 20-12: la pantalla abría con «Vendidos 73» de toda la organización y sin evento).
  const [dayEvents, setDayEvents] = useState<DayEvent[] | null>(null);
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setDayEvents([]);
      return;
    }
    adminApi<DayEvent[]>('/taquilla/events', token)
      .then((list) => setDayEvents(todaysEvents(Array.isArray(list) ? list : [], new Date())))
      .catch(() => setDayEvents([]));
  }, []);
  const { organizationId, status } = useSession();
  const [rangeKey, setRangeKey] = useState<AccessRangeKey>('today');
  const range = useMemo(() => buildAccessRange(rangeKey), [rangeKey]);
  const metricsParams = useMemo(
    () => ({
      from: range.from,
      to: range.to,
      organizationId: organizationId ?? undefined,
    }),
    [organizationId, range.from, range.to]
  );
  const accessQ = useAccessMetrics(metricsParams);
  const rows = accessQ.data?.trafficByAccessPoint.rows ?? [];
  const access = accessQ.data;

  if (status !== 'loading' && !organizationId) {
    return (
      <section>
        <header className={frame.sectionHead}>
          <h1 className={frame.sectionTitle}>Acceso y puertas</h1>
          <p className={frame.quiet}>Inicia sesión con una cuenta de una organización.</p>
        </header>
      </section>
    );
  }

  return (
    <section>
      <header className={frame.sectionHead}>
        <h1 className={frame.sectionTitle}>Acceso y puertas</h1>
        <Segment label="Periodo" value={rangeKey} options={RANGE_OPTIONS} onChange={setRangeKey} />
      </header>

      <div className={frame.stack}>
        <h2 className={own.groupTitle}>Funciones de hoy</h2>
        {dayEvents === null ? (
          <p className={frame.quiet}>Cargando.</p>
        ) : dayEvents.length === 0 ? (
          <p className={frame.quiet}>
            Hoy no hay funciones. El escáner sigue disponible para cualquier fecha.
          </p>
        ) : (
          <ul className={frame.rows} aria-label="Funciones de hoy">
            {dayEvents.map((e) => (
              <li key={e.id} className={frame.row}>
                <div className={frame.rowMain}>
                  <p className={frame.rowTitle}>{e.title}</p>
                  <p className={frame.rowMeta}>
                    {new Date(e.startsAt).toLocaleTimeString('es-MX', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hourCycle: 'h23',
                    })}
                  </p>
                </div>
                <Link
                  href={`/scanner?evento=${encodeURIComponent(e.id)}`}
                  className={frame.goldLink}
                >
                  Escanear
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <h2 className={own.groupTitle}>Accesos de la organización</h2>
      {accessQ.error ? (
        <div className={frame.stack}>
          <p className={frame.danger}>No se leyeron las zonas.</p>
          <p className={frame.quiet}>
            {accessQ.error instanceof Error ? accessQ.error.message : 'Revisa la conexión.'}
          </p>
          <TicketButton variant="secondary" onClick={() => void accessQ.refetch()}>
            Reintentar
          </TicketButton>
        </div>
      ) : (
        <div className={frame.stack}>
          <Param name="Entradas">
            <ParameterCard
              name="Entradas"
              value={access ? formatCount(access.ticketsCheckedIn) : '—'}
              valueStyle="tabular"
              effect="Escaneos con éxito en el periodo."
            />
          </Param>
          <Param name="Vendidos">
            <ParameterCard
              name="Vendidos"
              value={access ? formatCount(access.ticketsSold) : '—'}
              valueStyle="tabular"
              effect="Boletos vendidos de la organización."
            />
          </Param>
          <Param name="No llegaron">
            <ParameterCard
              name="No llegaron"
              value={
                !access
                  ? '—'
                  : access.ticketsCheckedIn === 0
                    ? 'Aún nadie entra'
                    : formatPercentPoints(access.noShowRate)
              }
              valueStyle="tabular"
              effect="Vendidos que no entraron."
            />
          </Param>

          {accessQ.isPending && rows.length === 0 ? (
            <p className={frame.quiet}>Cargando.</p>
          ) : rows.length === 0 ? (
            <p className={frame.quiet}>No hay zonas de acceso.</p>
          ) : (
            <ul className={frame.rows} aria-label="Zonas de acceso">
              {rows.map((row) => (
                <li key={row.key} className={frame.row} data-param={row.label || row.key}>
                  <div className={frame.rowMain}>
                    <p className={frame.rowTitle}>{row.label || row.key}</p>
                    {row.percentOfTotal != null ? (
                      <p className={frame.rowMeta}>{formatPercentPoints(row.percentOfTotal)}</p>
                    ) : null}
                  </div>
                  <p className={frame.figure}>{formatCount(row.value)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className={frame.saveBar}>
        <p className={frame.quiet}>{range.label}</p>
        <Link href="/scanner" className={own.secondaryLink}>
          Abrir escáner
        </Link>
      </div>
    </section>
  );
}
