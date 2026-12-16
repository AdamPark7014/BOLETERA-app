'use client';

import type { Ref } from 'react';
import { stockImageForCategory } from '@boletera/shared';
import {
  Field,
  StageArt,
  dayKey,
  formatEventDate,
  formatTicketAmount,
  formatTime,
} from '@boletera/ui';
import { sellableOffersSorted, type OrderableOffer } from '@/lib/offer-order';
import styles from './EventPicker.module.scss';

export type EventPickerOffer = OrderableOffer;

export type EventPickerRow = {
  id: string;
  title: string;
  startsAt: string;
  category?: string | null;
  venue?: { name: string };
  offers?: EventPickerOffer[];
};

/** «Hoy» se decide con el día de México (America/Mexico_City), no con el del equipo. */
function eventWhen(startsAt: string): { label: string; today: boolean } {
  const d = new Date(startsAt);
  const time = formatTime(d);
  if (dayKey(d) === dayKey(new Date())) return { label: `Hoy · ${time}`, today: true };
  return { label: `${formatEventDate(d)} · ${time}`, today: false };
}

/** «Desde $380» sin centavos cuando el precio es entero; con centavos si no lo es («Desde $380.50»). */
function fromPrice(price: number): string {
  return Number.isInteger(price) ? `$${price.toLocaleString('es-MX')}` : formatTicketAmount(price);
}

type EventPickerProps = {
  events: EventPickerRow[];
  loading?: boolean;
  filter: string;
  onFilterChange: (value: string) => void;
  selectedId?: string;
  onSelect: (event: EventPickerRow) => void;
  filterInputRef?: Ref<HTMLInputElement>;
  showHotkeys?: boolean;
  heading?: string;
  searchPlaceholder?: string;
  /** Sin título ni buscador propios: la pantalla (/eventos) ya los pone en su encabezado. */
  bare?: boolean;
};

/** Selector de función compartido por `/venta` y `/eventos`. */
export function EventPicker({
  events,
  loading = false,
  filter,
  onFilterChange,
  selectedId,
  onSelect,
  filterInputRef,
  showHotkeys = false,
  heading = 'Elige función',
  searchPlaceholder = 'Nombre o recinto',
  bare = false,
}: EventPickerProps) {
  const needle = filter.trim().toLowerCase();
  const filtered = needle
    ? events.filter(
        (row) =>
          row.title.toLowerCase().includes(needle) ||
          (row.venue?.name ?? '').toLowerCase().includes(needle)
      )
    : events;

  return (
    <section className={styles.block} aria-label={heading}>
      {bare ? null : (
        <div className={styles.headRow}>
          <h2 className={styles.label}>{heading}</h2>
          <div className={styles.filter}>
            <Field
              ref={filterInputRef}
              kind="search"
              label="Buscar función"
              placeholder={searchPlaceholder}
              value={filter}
              onChange={(e) => onFilterChange(e.target.value)}
            />
          </div>
        </div>
      )}

      {loading ? (
        <ul className={styles.events} aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i} className={styles.eventSkeleton} />
          ))}
        </ul>
      ) : filtered.length === 0 ? (
        <p className={styles.empty}>
          {needle
            ? 'Ninguna función coincide con esa búsqueda.'
            : 'No hay funciones en venta en esta taquilla.'}
        </p>
      ) : (
        <ul className={styles.events}>
          {filtered.map((row, i) => {
            const prices = sellableOffersSorted(row.offers)
              .map((o) => Number(o.basePrice))
              .filter((n) => Number.isFinite(n) && n > 0);
            const price = prices.length ? Math.min(...prices) : 0;
            const when = eventWhen(row.startsAt);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className={row.id === selectedId ? styles.eventOn : styles.event}
                  onClick={() => onSelect(row)}
                >
                  <span className={styles.thumb}>
                    <StageArt seed={row.id} fade={false} />
                    <img
                      src={stockImageForCategory(row.category, row.title).replace(
                        'w=1400',
                        'w=160'
                      )}
                      alt=""
                      width={56}
                      height={56}
                      loading="lazy"
                      decoding="async"
                    />
                  </span>
                  <span className={styles.eventText}>
                    <strong>{row.title}</strong>
                    <small className={when.today ? styles.today : styles.when}>{when.label}</small>
                    <small className={styles.where}>
                      {row.venue?.name ?? 'Recinto por confirmar'}
                    </small>
                    {price > 0 ? (
                      <small className={styles.price}>Desde {fromPrice(price)}</small>
                    ) : null}
                  </span>
                  {showHotkeys && i < 9 ? <kbd>{i + 1}</kbd> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
