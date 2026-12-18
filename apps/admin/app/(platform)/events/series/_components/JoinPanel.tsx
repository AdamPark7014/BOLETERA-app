'use client';

import { useEffect, useState } from 'react';
import { TicketButton } from '@boletera/ui';
import {
  attachSeriesDates,
  listDateCandidates,
  type DateCandidate,
  type SeriesDetail,
} from '@/lib/scheduling-api';
import { CheckField } from '../../_ticket/fields';
import frame from '../../_ticket/frame.module.scss';
import { formatWhen, statusLabel } from '../../_ticket/read';
import styles from '../dates.module.scss';

/** Eventos sueltos con el mismo cartel: aparece solo cuando hay alguno que juntar. */
export function JoinPanel({
  seriesId,
  version,
  onDone,
}: {
  seriesId: string;
  /** Cambia cuando cambian las fechas, para volver a buscar. */
  version: number;
  onDone: (series: SeriesDetail, message: string) => void;
}) {
  const [rows, setRows] = useState<DateCandidate[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // Es una sugerencia: si falla, la pantalla sigue completa sin ella.
    listDateCandidates(seriesId)
      .then((list) => {
        if (!alive) return;
        setRows(list);
        setPicked(new Set());
      })
      .catch(() => {
        if (alive) setRows([]);
      });
    return () => {
      alive = false;
    };
  }, [seriesId, version]);

  if (!rows.length) return null;

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const series = await attachSeriesDates(seriesId, [...picked]);
      onDone(series, picked.size === 1 ? 'Fecha juntada.' : `${picked.size} fechas juntadas.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron juntar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="juntar-fechas">
      <h2 id="juntar-fechas" className={styles.panelTitle}>
        Hay eventos sueltos con el mismo cartel
      </h2>
      {rows.map((row) => (
        <CheckField
          key={row.id}
          label={`${formatWhen(row.startsAt, row.timezone)} · ${row.venue.name}`}
          hint={`${row.title} · ${statusLabel(row.status)}`}
          checked={picked.has(row.id)}
          onChange={(on) =>
            setPicked((current) => {
              const next = new Set(current);
              if (on) next.add(row.id);
              else next.delete(row.id);
              return next;
            })
          }
        />
      ))}
      {error ? (
        <p className={frame.danger} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <TicketButton
          variant="secondary"
          disabled={busy || picked.size === 0}
          onClick={() => void join()}
        >
          {busy ? 'Juntando…' : 'Juntar como fechas de este evento'}
        </TicketButton>
      </div>
    </section>
  );
}
