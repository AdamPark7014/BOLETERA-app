'use client';

import { useState } from 'react';
import { zoneCity, zoneNote } from '@boletera/shared';
import { Field, TicketButton } from '@boletera/ui';
import { addSeriesDates, type SeriesDate, type SeriesDetail } from '@/lib/scheduling-api';
import { venueOptions, type VenueOption } from '@/lib/platform-api';
import { SheetSelect } from '../../_ticket/controls';
import { formatWhen } from '../../_ticket/read';
import frame from '../../_ticket/frame.module.scss';
import { nextWeek, toLocal } from '../_lib/dates';
import styles from '../dates.module.scss';

type Row = { key: number; start: string; venueId: string };
export type { VenueOption };

function firstStart(source: SeriesDate): string {
  const local = nextWeek(toLocal(source.startsAt, source.timezone));
  const today = toLocal(new Date().toISOString(), source.timezone);
  // Repetir una fecha de hace años: no se adivina el día.
  return local > today ? local : '';
}

/** Varias fechas de una vez, cada una con su día, hora y recinto. Copian lo demás de `source`. */
export function AddDatesPanel({
  seriesId,
  source,
  venues,
  onDone,
  onClose,
}: {
  seriesId: string;
  source: SeriesDate;
  venues: VenueOption[];
  onDone: (series: SeriesDetail, message: string) => void;
  onClose: () => void;
}) {
  // La hora de cada fila se lee en la zona de SU recinto (el API la convierte igual).
  const horaDe = (venueId: string) => {
    const zona = venues.find((v) => v.id === venueId)?.timezone ?? source.timezone;
    return zoneNote(zona) ? `Hora de ${zoneCity(zona)}` : undefined;
  };
  const [rows, setRows] = useState<Row[]>([
    { key: 1, start: firstStart(source), venueId: source.venue.id },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; clash: boolean } | null>(null);

  const edit = (key: number, patch: Partial<Row>) => {
    setError(null);
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };
  const more = () =>
    setRows((list) => {
      const last = list[list.length - 1];
      return [
        ...list,
        {
          key: last.key + 1,
          start: last.start ? nextWeek(last.start) : '',
          venueId: last.venueId,
        },
      ];
    });

  async function save(force = false) {
    if (busy) return;
    if (rows.some((row) => !row.start)) {
      setError({ text: 'Indica el día y la hora de cada fecha.', clash: false });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await addSeriesDates(seriesId, {
        sourceEventId: source.id,
        dates: rows.map((row) => ({ startLocal: row.start, venueId: row.venueId })),
        ...(force ? { force } : {}),
      });
      onDone(
        result.series,
        result.added === 1
          ? 'Fecha agregada en borrador. Ajústala y publícala.'
          : `${result.added} fechas agregadas en borrador. Ajústalas y publícalas.`
      );
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : 'No se pudieron agregar.';
      setError({ text, clash: text.includes('ocupado') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="agregar-fechas">
      <div>
        <h2 id="agregar-fechas" className={styles.panelTitle}>
          Agregar fechas
        </h2>
        <p className={frame.quiet}>
          Copian precios, zonas y artistas de: {formatWhen(source.startsAt, source.timezone)}.
        </p>
      </div>
      <ol className={styles.newRows}>
        {rows.map((row, index) => (
          <li key={row.key} className={styles.newRow}>
            <Field
              label={rows.length > 1 ? `Día y hora ${index + 1}` : 'Día y hora'}
              type="datetime-local"
              hint={horaDe(row.venueId)}
              autoComplete="off"
              value={row.start}
              onChange={(event) => edit(row.key, { start: event.target.value })}
            />
            <div className={styles.pick}>
              <p className={styles.caption}>Recinto</p>
              <SheetSelect
                label={`Recinto de la fecha ${index + 1}`}
                value={row.venueId}
                placeholder="Elige un recinto"
                options={venueOptions(venues)}
                onChange={(venueId) => edit(row.key, { venueId })}
              />
            </div>
            {rows.length > 1 ? (
              <TicketButton
                variant="ghost"
                aria-label={`Quitar la fecha ${index + 1}`}
                onClick={() => setRows((list) => list.filter((item) => item.key !== row.key))}
              >
                Quitar
              </TicketButton>
            ) : null}
          </li>
        ))}
      </ol>
      {error ? (
        <p className={frame.danger} role="alert">
          {error.text}
        </p>
      ) : null}
      <div className={styles.actions}>
        <TicketButton disabled={busy} onClick={() => void save()}>
          {busy
            ? 'Agregando…'
            : rows.length === 1
              ? 'Agregar fecha'
              : `Agregar ${rows.length} fechas`}
        </TicketButton>
        {error?.clash ? (
          <TicketButton variant="secondary" disabled={busy} onClick={() => void save(true)}>
            Agregar de todos modos
          </TicketButton>
        ) : null}
        <TicketButton variant="secondary" disabled={busy || rows.length >= 60} onClick={more}>
          Otra fecha
        </TicketButton>
        <TicketButton variant="ghost" disabled={busy} onClick={onClose}>
          Cerrar
        </TicketButton>
      </div>
    </section>
  );
}
