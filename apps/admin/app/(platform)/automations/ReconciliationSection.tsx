'use client';

import Link from 'next/link';
import type { ReconciliationView } from './api';
import { checkTitle, formatCount, relativeTime } from './format';
import styles from './automations.module.scss';

type Props = {
  data: ReconciliationView;
  now: number;
};

/**
 * Conciliación: que órdenes, pagos, boletos y reembolsos cuadren entre sí.
 * Solo se enlistan los chequeos con problema; si todo cuadra, una sola línea.
 */
export function ReconciliationSection({ data, now }: Props) {
  const problems = data.checks.filter((check) => check.status !== 'ok');
  const total = data.checks.length || data.summary.ok + data.summary.warn + data.summary.error;
  const okCount = Math.max(0, total - problems.length);

  return (
    <section className={styles.section} aria-labelledby="reconciliation-title">
      <header className={styles.sectionHead}>
        <h2 id="reconciliation-title" className={styles.sectionTitle}>
          Conciliación
        </h2>
        <Link href="/dinero/conciliacion" className={styles.scopeLink}>
          Ver en Conciliación
        </Link>
      </header>

      <ul className={styles.list}>
        {problems.length === 0 ? (
          <li className={styles.item}>
            <div>
              <p className={styles.itemTitle}>Todo cuadra</p>
              <p className={styles.itemMeta}>
                {formatCount(total)} {total === 1 ? 'chequeo en orden' : 'chequeos en orden'}.
              </p>
            </div>
            <span className={styles.state} data-tone="ok">
              En orden
            </span>
          </li>
        ) : (
          <>
            {problems.map((check) => (
              <li key={check.id} className={styles.item}>
                <div>
                  <p className={styles.itemTitle}>{checkTitle(check.id, check.label)}</p>
                  <p className={styles.itemMeta}>
                    <span
                      className={styles.state}
                      data-tone={check.status === 'error' ? 'danger' : 'warn'}
                    >
                      {check.status === 'error' ? 'Error' : 'Aviso'}
                    </span>{' '}
                    · sin límite de fechas
                  </p>
                </div>
                {/* Cada hallazgo lleva a donde se resuelve (revisión r10: «errores de dinero sin salida»). */}
                <Link
                  href="/dinero/conciliacion"
                  className={styles.figureLink}
                  aria-label={`Revisar ${formatCount(check.count)}: ${checkTitle(check.id, check.label)}`}
                >
                  <span
                    className={styles.figure}
                    data-tone={check.status === 'error' ? 'danger' : 'warn'}
                  >
                    {formatCount(check.count)}
                  </span>
                  <span className={styles.figureChevron} aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            ))}
            {okCount > 0 ? (
              <li className={styles.item}>
                <p className={styles.itemMeta}>
                  {formatCount(okCount)}{' '}
                  {okCount === 1 ? 'chequeo más en orden' : 'chequeos más en orden'}.
                </p>
              </li>
            ) : null}
          </>
        )}
      </ul>

      <p className={styles.scopeNote}>
        {data.source === 'worker'
          ? 'Chequeo de toda la plataforma, de cualquier fecha'
          : 'Chequeo de tu organización, de cualquier fecha'}{' '}
        · {relativeTime(data.generatedAt, now)}. La pantalla Conciliación revisa{' '}
        {data.source === 'worker' ? 'una sola organización, ' : ''}solo el periodo que elijas (30
        días al abrir) y deja fuera las cortesías de $0.00, por eso sus cifras pueden ser menores.
      </p>
    </section>
  );
}
