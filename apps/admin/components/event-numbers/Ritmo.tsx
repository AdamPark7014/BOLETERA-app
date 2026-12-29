'use client';

import { useState } from 'react';
import { diasSeguidos, fechaCorta, fechaLarga, type DiaVenta } from '@/lib/dias-de-venta';
import styles from './SalesMatrix.module.scss';

const num = new Intl.NumberFormat('es-MX');
const mxn = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});

/** Panel nuevo: una barra por día del calendario, también los días sin venta, y se lee igual en el teléfono. */
export function Ritmo({ days, hasta }: { days: readonly DiaVenta[]; hasta?: string }) {
  const [elegido, setElegido] = useState<string | null>(null);
  const todos = diasSeguidos(days, 60, hasta);
  const max = Math.max(...todos.map((d) => d.tickets), 1);
  const mejor = todos.reduce((m, d) => (d.tickets > m.tickets ? d : m));
  const visto = todos.find((d) => d.key === elegido) ?? mejor;
  const total = todos.reduce((n, d) => n + d.tickets, 0);
  // Fechas al pie: la primera, la última y las de en medio que quepan sin encimarse.
  const ultimo = todos.length - 1;
  const cada = Math.max(1, Math.ceil(ultimo / 4));
  return (
    <figure className={styles.ritmo}>
      <figcaption aria-live="polite">
        <strong>
          {num.format(visto.tickets)} {visto.tickets === 1 ? 'boleto' : 'boletos'}
        </strong>
        <span>
          {fechaLarga(visto.key)}
          {visto.tickets > 0
            ? ` · ${mxn.format(visto.revenue)} · ${num.format(visto.orders)} ${visto.orders === 1 ? 'orden' : 'órdenes'}`
            : ' · sin ventas'}
          {elegido === null && todos.length > 1 ? ' · mejor día' : ''}
        </span>
      </figcaption>
      <div
        className={styles.barras}
        data-pocas={todos.length <= 14 ? '' : undefined}
        onMouseLeave={() => setElegido(null)}
      >
        {todos.map((d) => (
          <button
            key={d.key}
            type="button"
            aria-pressed={d.key === visto.key}
            aria-label={`${fechaLarga(d.key)}: ${num.format(d.tickets)} boletos`}
            onMouseEnter={() => setElegido(d.key)}
            onFocus={() => setElegido(d.key)}
            onClick={() => setElegido(d.key)}
          >
            <i
              data-cero={d.tickets ? undefined : ''}
              style={{ height: d.tickets ? `${Math.max(4, (d.tickets / max) * 100)}%` : '3px' }}
            />
          </button>
        ))}
      </div>
      <div className={styles.fechas} aria-hidden="true">
        {todos.map((d, i) =>
          i === ultimo || (i % cada === 0 && ultimo - i >= cada * 0.75) ? (
            <span key={d.key} style={{ left: `${((i + 0.5) / todos.length) * 100}%` }}>
              {fechaCorta(d.key)}
            </span>
          ) : null
        )}
      </div>
      <p className={styles.note}>
        {`${num.format(days.length)} ${days.length === 1 ? 'día' : 'días'} con venta de ${num.format(todos.length)} · promedio ${(total / todos.length).toLocaleString('es-MX', { maximumFractionDigits: 1 })} boletos por día`}
      </p>
    </figure>
  );
}
