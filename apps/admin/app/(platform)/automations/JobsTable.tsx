'use client';

import type { JobView } from './api';
import {
  STATUS_META,
  type Tone,
  formatCount,
  intervalLabel,
  jobTitle,
  relativeTime,
} from './format';
import styles from './automations.module.scss';

type Props = {
  jobs: JobView[];
  now: number;
  selected: string | null;
  /** Solo la plataforma ve cuántos procesó cada corrida; el ADMIN de una organización no. */
  detailVisible: boolean;
  onSelect: (name: string) => void;
  /**
   * Lo que el proceso encontró, no solo si corrió: «Chequeos de conciliación» corría bien y salía «Al día» mientras
   * el aviso de arriba decía «2 chequeos con error» (revisión r9). Clave = nombre técnico del proceso.
   */
  findings?: Record<string, { label: string; tone: Tone } | undefined>;
};

/**
 * Procesos automáticos. En escritorio es una tabla; en teléfono cada proceso se
 * vuelve una fila de 56 px (nombre, cuándo corrió y estado) por CSS, sin segunda
 * versión del marcado. Toda la fila abre el panel; el botón del nombre es el
 * camino por teclado.
 */
export function JobsTable({ jobs, now, selected, detailVisible, onSelect, findings }: Props) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>Procesos automáticos del sistema</caption>
        <thead>
          <tr>
            <th scope="col">Proceso</th>
            <th scope="col">Estado</th>
            <th scope="col" className={styles.colHidePhone}>
              Última corrida
            </th>
            <th scope="col" className={`${styles.colHidePhone} ${styles.colHideTablet}`}>
              Frecuencia
            </th>
            <th
              scope="col"
              className={`${styles.num} ${styles.colHidePhone}`}
              title="Cuántos elementos atendió la última corrida"
            >
              Procesó
            </th>
            <th
              scope="col"
              className={`${styles.num} ${styles.colHidePhone} ${styles.colHideTablet}`}
              title="Corridas que fallaron en las últimas 24 horas"
            >
              Fallas 24 h
            </th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const found = job.status === 'ok' ? findings?.[job.name] : undefined;
            // «Al día» en verde junto a «2 fallas» en rojo se contradecía (revisión r13): si falló hoy y la última
            // corrida ya salió bien, dice «Se recuperó» en ámbar.
            const meta =
              found ??
              (job.status === 'ok' && job.failures24h > 0
                ? { label: 'Se recuperó', tone: 'warn' as const }
                : STATUS_META[job.status]);
            const title = jobTitle(job.name);
            return (
              <tr
                key={job.name}
                className={styles.row}
                data-open={selected === job.name}
                onClick={() => onSelect(job.name)}
              >
                <td className={styles.cellMain}>
                  <button
                    type="button"
                    className={styles.nameButton}
                    aria-haspopup="dialog"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(job.name);
                    }}
                  >
                    <span className={styles.name}>{title}</span>
                    <span className={styles.desc}>{job.description}</span>
                    <span className={styles.phoneMeta}>
                      {job.lastRunAt ? relativeTime(job.lastRunAt, now) : 'Sin corridas'} ·{' '}
                      {intervalLabel(job.intervalSeconds)}
                    </span>
                  </button>
                </td>
                <td className={styles.cellState}>
                  <span className={styles.state} data-tone={meta.tone}>
                    {meta.label}
                  </span>
                  {/* Un proceso puede estar «Al día» (su última corrida salió bien) y aun así haber fallado hoy:
                      en teléfono y tablet no hay columna de fallas, así que la cuenta va junto al estado. */}
                  {job.failures24h > 0 ? (
                    <span className={styles.failChip}>
                      {formatCount(job.failures24h)} {job.failures24h === 1 ? 'falla' : 'fallas'}
                    </span>
                  ) : null}
                </td>
                <td className={styles.colHidePhone}>{relativeTime(job.lastRunAt, now)}</td>
                <td className={`${styles.colHidePhone} ${styles.colHideTablet}`}>
                  {intervalLabel(job.intervalSeconds)}
                </td>
                <td className={`${styles.num} ${styles.colHidePhone}`}>
                  {detailVisible && job.lastProcessed ? (
                    formatCount(job.lastProcessed)
                  ) : (
                    <span className={styles.zero}>—</span>
                  )}
                </td>
                <td className={`${styles.num} ${styles.colHidePhone} ${styles.colHideTablet}`}>
                  {job.failures24h > 0 ? (
                    <span className={styles.bad}>{formatCount(job.failures24h)}</span>
                  ) : (
                    <span className={styles.zero}>—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
