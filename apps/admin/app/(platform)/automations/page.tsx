'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { TicketButton, TicketState } from '@boletera/ui';
import {
  AnonymousView,
  ApiErrorView,
  NoOrgView,
  useApiResource,
  useSession,
} from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { NoAccess } from '../events/_ticket/NoAccess';
import frame from '../events/_ticket/frame.module.scss';
import { fetchAutomations, type AutomationsOverview } from './api';
import { JobPanel } from './JobPanel';
import { JobsTable } from './JobsTable';
import { NoticesSection } from './NoticesSection';
import { ReconciliationSection } from './ReconciliationSection';
import { jobTitle, relativeTime, sortJobs, stripHeadline } from './format';
import styles from './automations.module.scss';

/** Quién entra: el ADMIN de una organización y la plataforma. El resto ve «sin acceso». */
const ALLOWED_ROLES = ['ADMIN', 'SUPER_ADMIN'];
/** La pantalla se refresca sola: lo que importa es verlo antes de que alguien pregunte. */
const REFRESH_MS = 30_000;

/**
 * Automatizaciones: lo que el sistema hace solo (liberar apartados, cancelar
 * órdenes sin pago, reenviar avisos, vencer turnos, recordatorios, conciliación),
 * si está al día y qué necesita una mano. El worker deja su latido en la base y
 * esta pantalla solo lo lee: no hay reglas que se editen aquí.
 */
export default function AutomationsPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <AutomationsBody />
      </AdminFrame>
    </Suspense>
  );
}

function AutomationsBody() {
  const session = useSession();

  if (session.status === 'anonymous') return <AnonymousView />;
  // La plataforma (SUPER_ADMIN) no necesita organización para ver sus procesos.
  if (session.status === 'no-org' && session.role !== 'SUPER_ADMIN') return <NoOrgView />;
  if (session.status === 'loading') return <Shell>{<LoadingSkeleton />}</Shell>;
  if (!session.role || !ALLOWED_ROLES.includes(session.role)) return <NoAccess />;

  return <Overview token={session.token} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className={styles.root}>
      <header className={styles.head}>
        <h1 className={frame.sectionTitle}>Automatizaciones</h1>
        <p className={styles.lede}>
          Lo que el sistema hace solo: liberar apartados, cancelar órdenes sin pago, avisar a los
          compradores y revisar que las cuentas cuadren.
        </p>
      </header>
      {children}
    </section>
  );
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

function Overview({ token }: { token: string }) {
  const { data, error, loading, reload } = useApiResource<AutomationsOverview>(
    (signal) => fetchAutomations(token, signal),
    [token]
  );
  const now = useNow(5_000);
  const [selected, setSelected] = useState<string | null>(null);

  // Refresco automático, solo con la pestaña a la vista.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [reload]);

  const jobs = useMemo(() => (data ? sortJobs(data.jobs) : []), [data]);

  // Primera carga fallida: pantalla de error con reintento. Si ya había datos, se
  // conservan y se avisa que lo mostrado puede estar atrasado.
  if (!data && error) {
    return (
      <Shell>
        <ApiErrorView error={error} context="las automatizaciones" onRetry={reload} />
      </Shell>
    );
  }
  if (!data) {
    return (
      <Shell>
        <LoadingSkeleton />
      </Shell>
    );
  }

  const neverRan = data.summary.total === 0 || data.summary.never === data.summary.total;
  const headline = stripHeadline(data.summary);
  const selectedJob = selected ? (jobs.find((job) => job.name === selected) ?? null) : null;

  return (
    <Shell>
      {error ? (
        <p className={styles.stale} role="alert">
          No se pudo actualizar; esto es lo último que se recibió.
          <TicketButton variant="ghost" onClick={reload}>
            Reintentar
          </TicketButton>
        </p>
      ) : null}

      {neverRan ? (
        <TicketState
          kind="empty"
          title="El worker aún no ha corrido"
          body="Los procesos aparecen aquí en cuanto el worker termina su primera pasada, que es cada 30 segundos."
          action={
            <TicketButton variant="secondary" onClick={reload} disabled={loading}>
              {loading ? 'Revisando…' : 'Revisar de nuevo'}
            </TicketButton>
          }
        />
      ) : (
        <>
          <div className={styles.strip} data-tone={headline.tone} role="status">
            <div className={styles.stripMain}>
              <h2 className={styles.stripTitle}>{headline.title}</h2>
              <p className={styles.stripDetail}>{stripDetail(data, jobs)}</p>
            </div>
            <div className={styles.stripSide}>
              <span>Actualizado {relativeTime(data.generatedAt, now)}</span>
              <TicketButton variant="secondary" onClick={reload} disabled={loading}>
                {loading ? 'Actualizando…' : 'Actualizar'}
              </TicketButton>
            </div>
          </div>

          <section className={styles.section} aria-labelledby="jobs-title">
            <header className={styles.sectionHead}>
              <h2 id="jobs-title" className={styles.sectionTitle}>
                Procesos
              </h2>
              <p className={styles.sectionNote}>Toca uno para ver sus últimas corridas.</p>
            </header>
            <JobsTable
              jobs={jobs}
              now={now}
              selected={selected}
              detailVisible={data.detailVisible}
              onSelect={setSelected}
            />
          </section>
        </>
      )}

      <NoticesSection token={token} notifications={data.notifications} onRetried={reload} />

      {data.reconciliation ? <ReconciliationSection data={data.reconciliation} now={now} /> : null}

      <JobPanel
        job={selectedJob}
        now={now}
        detailVisible={data.detailVisible}
        onClose={() => setSelected(null)}
      />
    </Shell>
  );
}

/** Una línea bajo el titular: qué falla, o cuántos procesos corren con normalidad. */
function stripDetail(data: AutomationsOverview, sortedJobs: AutomationsOverview['jobs']): string {
  const { summary } = data;
  if (summary.attention > 0) {
    const names = sortedJobs
      .filter((job) => job.status === 'error' || job.status === 'late')
      .map((job) => jobTitle(job.name));
    const shown = names.slice(0, 3).join(', ');
    return names.length > 3 ? `${shown} y ${names.length - 3} más.` : `${shown}.`;
  }
  const running = `${summary.upToDate} de ${summary.total} procesos corren con normalidad`;
  return summary.never > 0
    ? `${running}; ${summary.never} esperan su primera corrida.`
    : `${running}.`;
}

function LoadingSkeleton() {
  return (
    <div className={styles.tableWrap} role="status" aria-label="Cargando procesos">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          <span className={styles.skeleton} style={{ width: `${48 - (index % 3) * 8}%` }} />
          <span className={styles.skeleton} style={{ width: `${72 - (index % 4) * 6}%` }} />
        </div>
      ))}
    </div>
  );
}
