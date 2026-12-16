'use client';

import { Drawer, TicketButton } from '@boletera/ui';
import type { JobView } from './api';
import {
  RUN_META,
  STATUS_META,
  clockTime,
  dayAndTime,
  formatCount,
  intervalLabel,
  jobTitle,
  relativeTime,
} from './format';
import styles from './automations.module.scss';

type Props = {
  job: JobView | null;
  now: number;
  detailVisible: boolean;
  onClose: () => void;
};

/**
 * Detalle de un proceso: cuándo corrió, cuándo falló y sus últimas 20 corridas.
 * Solo se guarda una corrida cuando procesó algo o falló; las que no tuvieron
 * trabajo no ensucian la lista (el «corrió hace X» sale del latido del proceso).
 */
export function JobPanel({ job, now, detailVisible, onClose }: Props) {
  const status = job ? STATUS_META[job.status] : null;

  return (
    <Drawer
      open={job !== null}
      onClose={onClose}
      title={job ? jobTitle(job.name) : 'Proceso'}
      description={job?.description}
      size="md"
      className={styles.drawerPanel}
      footer={
        <TicketButton variant="secondary" onClick={onClose}>
          Cerrar
        </TicketButton>
      }
    >
      {job && status ? (
        <>
          <p className={styles.panelState}>
            <span className={styles.state} data-tone={status.tone}>
              {status.label}
            </span>
          </p>

          <dl className={styles.facts}>
            <dt>Frecuencia</dt>
            <dd>{intervalLabel(job.intervalSeconds)}</dd>
            <dt>Última corrida</dt>
            <dd>
              {job.lastRunAt
                ? `${relativeTime(job.lastRunAt, now)} · ${dayAndTime(job.lastRunAt)}`
                : 'Nunca'}
            </dd>
            <dt>Último resultado correcto</dt>
            <dd>{job.lastOkAt ? relativeTime(job.lastOkAt, now) : 'Nunca'}</dd>
            <dt>Última falla</dt>
            <dd>{job.lastErrorAt ? relativeTime(job.lastErrorAt, now) : 'Ninguna'}</dd>
            <dt>Corridas</dt>
            <dd>{formatCount(job.runs)}</dd>
            <dt>Fallas</dt>
            <dd>
              {formatCount(job.failures)} en total · {formatCount(job.failures24h)} en 24 h
            </dd>
          </dl>

          {detailVisible ? (
            <>
              {job.lastError ? (
                <>
                  <h3 className={styles.panelHeading}>Último error</h3>
                  <p className={styles.errorBox}>{job.lastError}</p>
                </>
              ) : null}

              <h3 className={styles.panelHeading}>Últimas corridas</h3>
              {job.recentRuns.length === 0 ? (
                <p className={styles.note}>
                  Sin corridas registradas. Un proceso solo deja registro cuando procesa algo o
                  falla.
                </p>
              ) : (
                <ol className={styles.runs}>
                  {job.recentRuns.map((run) => {
                    const meta = RUN_META[run.status];
                    return (
                      <li key={run.id} className={styles.run}>
                        <span className={styles.runTime}>{clockTime(run.startedAt)}</span>
                        <span className={styles.state} data-tone={meta.tone}>
                          {meta.label}
                        </span>
                        <span className={styles.num}>{formatCount(run.processed)}</span>
                        {run.message ? (
                          <span className={styles.runMessage}>{run.message}</span>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          ) : (
            <p className={styles.note}>
              El detalle de cada corrida muestra cifras de toda la plataforma, por eso solo lo ve el
              equipo de la plataforma.
            </p>
          )}
        </>
      ) : null}
    </Drawer>
  );
}
