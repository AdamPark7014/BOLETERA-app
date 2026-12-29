'use client';

import Link from 'next/link';
import { useState } from 'react';
import { parseLocalDateTime, zoneCity, zoneNote, zonedTimeToUtc } from '@boletera/shared';
import { Field, TicketButton } from '@boletera/ui';
import {
  detachSeriesDate,
  removeSeriesDate,
  rescheduleSoldDate,
  updateSeriesDate,
  type SeriesDate,
  type SeriesDetail,
} from '@/lib/scheduling-api';
import { SheetSelect } from '../../_ticket/controls';
import { ToggleRow } from '../../_ticket/fields';
import frame from '../../_ticket/frame.module.scss';
import { formOf, patchOf, priceGroups, type DateForm } from '../_lib/dates';
import { MARK_LABELS } from '../_lib/labels';
import styles from '../dates.module.scss';
import { venueOptions, type VenueOption } from '@/lib/platform-api';

/** Todo lo propio de una fecha. Guardar toca solo esta; las demás no cambian. */
export function DateEditor({
  seriesId,
  date,
  venues,
  alone,
  onDone,
  onReload,
  onClose,
}: {
  seriesId: string;
  date: SeriesDate;
  venues: VenueOption[];
  /** Es la única fecha del evento: no hay de qué separarla. */
  alone: boolean;
  onDone: (series: SeriesDetail, message: string) => void;
  onReload: (message: string) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<DateForm>(() => formOf(date));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; clash: boolean } | null>(null);
  const [split, setSplit] = useState(false);
  const [asking, setAsking] = useState<'quitar' | 'separar' | null>(null);

  const set = <K extends keyof DateForm>(key: K, value: DateForm[K]) => {
    setError(null);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const patch = patchOf(date, form);
  const groups = priceGroups(date.zones, split);
  const canSplit = !split && groups.length < date.zones.length;
  const sold = date.counts.orders > 0;
  // Con compras, mover el día es reprogramar: el comprador recibe un correo.
  const rescheduling = sold && patch.startLocal !== undefined;
  const dirty = Object.keys(patch).length > 0;

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : 'No se pudo guardar.';
      setError({ text, clash: text.includes('ocupado') });
    } finally {
      setBusy(false);
    }
  }

  const save = (force = false) =>
    run(async () => {
      const bad = date.zones.find((zone) => !(Number(form.prices[zone.id]) > 0));
      if (bad) throw new Error(`Escribe el precio de «${bad.name}».`);
      if (!form.start) throw new Error('Indica el día y la hora.');
      if (rescheduling) {
        if (reason.trim().length < 10) {
          throw new Error('Escribe el motivo del cambio: lo lee el comprador.');
        }
        const { startLocal, ...rest } = patch;
        // Primero lo demás: si algo no pasa, todavía no se avisó a nadie.
        if (Object.keys(rest).length) await updateSeriesDate(seriesId, date.id, rest);
        const result = await rescheduleSoldDate(date.id, {
          newStartsAt: zonedTimeToUtc(
            parseLocalDateTime(startLocal as string),
            date.timezone
          ).toISOString(),
          reason: reason.trim(),
        });
        onReload(`Fecha reprogramada. Se avisa a ${result.ordersNotified} compradores.`);
        return;
      }
      const series = await updateSeriesDate(seriesId, date.id, {
        ...patch,
        ...(force ? { force } : {}),
      });
      onDone(
        series,
        patch.venueId && date.hasSeatMap
          ? 'Recinto cambiado. Publícala para cargar su plano y revisar los precios.'
          : 'Fecha guardada.'
      );
    });

  // Si el recinto no es de Ciudad de México, el campo lo dice junto a la hora.
  const horaDe = zoneNote(date.timezone) ? `Hora de ${zoneCity(date.timezone)}` : undefined;

  return (
    <div className={styles.editor}>
      <div className={styles.fields}>
        <Field
          label="Día y hora"
          type="datetime-local"
          hint={horaDe}
          autoComplete="off"
          value={form.start}
          onChange={(event) => set('start', event.target.value)}
        />
        <div className={styles.pick}>
          <p className={styles.caption}>Recinto</p>
          {sold ? (
            <p className={styles.fixed}>{date.venue.name} (ya hay compras)</p>
          ) : (
            <SheetSelect
              label="Recinto"
              value={form.venueId}
              placeholder="Elige un recinto"
              options={venueOptions(venues)}
              onChange={(next) => set('venueId', next)}
            />
          )}
        </div>
        <Field
          label="Nombre de esta fecha"
          autoComplete="off"
          value={form.title}
          onChange={(event) => set('title', event.target.value)}
        />
        <div className={styles.pick}>
          <p className={styles.caption}>Marca</p>
          <SheetSelect
            label="Marca"
            value={form.mark}
            placeholder="Sin marca"
            options={[
              { value: '', label: 'Sin marca' },
              ...Object.entries(MARK_LABELS).map(([value, label]) => ({ value, label })),
            ]}
            onChange={(next) => set('mark', next)}
          />
        </div>
        <Field
          label="Puertas"
          type="datetime-local"
          hint={horaDe}
          autoComplete="off"
          value={form.doors}
          onChange={(event) => set('doors', event.target.value)}
        />
        <Field
          label="Abre la venta"
          type="datetime-local"
          hint={horaDe}
          autoComplete="off"
          value={form.salesStart}
          onChange={(event) => set('salesStart', event.target.value)}
        />
        <Field
          label="Cierra la venta"
          type="datetime-local"
          hint={horaDe}
          autoComplete="off"
          value={form.salesEnd}
          onChange={(event) => set('salesEnd', event.target.value)}
        />
      </div>

      {date.zones.length ? (
        <fieldset className={styles.prices}>
          <legend className={styles.caption}>Precio por zona, sin cargos</legend>
          <div className={styles.fields}>
            {groups.map((group) => (
              <Field
                key={group.key}
                label={group.label}
                type="number"
                autoComplete="off"
                inputMode="decimal"
                min={1}
                value={form.prices[group.ids[0]]}
                onChange={(event) =>
                  set('prices', {
                    ...form.prices,
                    ...Object.fromEntries(group.ids.map((id) => [id, event.target.value])),
                  })
                }
              />
            ))}
          </div>
          {canSplit ? (
            <button type="button" className={styles.link} onClick={() => setSplit(true)}>
              Poner precio por sección
            </button>
          ) : null}
        </fieldset>
      ) : null}

      <ToggleRow
        label="Mostrar en la cartelera"
        on={!form.hidden}
        onChange={(next) => set('hidden', !next)}
      />
      {form.hidden ? (
        <ToggleRow
          label="Vender solo con el enlace"
          on={form.linkOnly}
          onChange={(next) => set('linkOnly', next)}
        />
      ) : null}

      {rescheduling ? (
        <Field
          label="Motivo del cambio de fecha"
          autoComplete="off"
          hint="Ya hay compras: al guardar, cada comprador recibe un correo con la nueva fecha."
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      ) : null}

      {error ? (
        <p className={frame.danger} role="alert">
          {error.text}
        </p>
      ) : null}

      <div className={styles.actions}>
        <TicketButton disabled={busy || !dirty} onClick={() => void save()}>
          {busy ? 'Guardando…' : rescheduling ? 'Reprogramar y avisar' : 'Guardar esta fecha'}
        </TicketButton>
        {error?.clash ? (
          <TicketButton variant="secondary" disabled={busy} onClick={() => void save(true)}>
            Guardar de todos modos
          </TicketButton>
        ) : null}
        <TicketButton variant="ghost" disabled={busy} onClick={onClose}>
          Cerrar
        </TicketButton>
      </div>

      <div className={styles.more}>
        <Link href={`/events/${date.id}/edit`} className={styles.link}>
          Artistas, políticas y más
        </Link>
        {!alone ? (
          <button type="button" className={styles.link} onClick={() => setAsking('separar')}>
            Separar como otro evento
          </button>
        ) : null}
        {date.status === 'DRAFT' && !sold ? (
          <button type="button" className={styles.linkDanger} onClick={() => setAsking('quitar')}>
            Quitar borrador
          </button>
        ) : (
          <Link href={`/events/${date.id}/cancel`} className={styles.linkDanger}>
            Cancelar esta fecha
          </Link>
        )}
      </div>

      {asking ? (
        <div className={styles.confirm} role="group" aria-label="Confirmar">
          <p className={frame.quiet}>
            {asking === 'quitar'
              ? 'Se borra este borrador. Las demás fechas no cambian.'
              : 'Sigue con sus ventas y precios, pero deja de aparecer junto a las demás fechas.'}
          </p>
          <div className={styles.actions}>
            <TicketButton
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const remove = asking === 'quitar';
                  const series = remove
                    ? await removeSeriesDate(seriesId, date.id)
                    : await detachSeriesDate(seriesId, date.id);
                  onDone(series, remove ? 'Borrador quitado.' : 'Fecha separada.');
                })
              }
            >
              {asking === 'quitar' ? 'Sí, quitar' : 'Sí, separar'}
            </TicketButton>
            <TicketButton variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
              No
            </TicketButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
