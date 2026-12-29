'use client';

import { useEffect, useMemo, useState } from 'react';
import { getSalesMatrix, type EventNumbers, type SalesMatrix as Matrix } from '@/lib/promoter-api';
import { usePanelNuevo } from '@/app/sistema/_panel/contexto';
import { diasSeguidos, hastaCuando } from '@/lib/dias-de-venta';
import { Ritmo } from './Ritmo';
import styles from './SalesMatrix.module.scss';

/**
 * Ventas cruzadas por zona (regla de Adam, 14-12-2026: «de qué te sirven gráficos con un solo dato, debes ver
 * fusionamientos de venta por zonas»). Una tabla: cada zona contra canal, tipo de comprador o día, en boletos o en
 * dinero, con totales por renglón y por columna. La celda se entinta según su peso para leerla de un vistazo, y el
 * número siempre va escrito. Debajo, la mezcla de la venta y el ritmo por día; lo que solo tiene un dato se dice
 * con palabras, no con una gráfica.
 */

const num = new Intl.NumberFormat('es-MX');
const mxn = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

const CHANNEL: Record<string, string> = {
  WEB: 'En línea',
  MOBILE: 'App',
  TAQUILLA: 'Taquilla',
  PHONE: 'Teléfono',
  ADMIN: 'Oficina',
  PROMOTER: 'Promotor',
  CORPORATE: 'Empresas',
  API: 'Aliados',
  AFFILIATE: 'Afiliados',
  INVITATION: 'Invitación',
  VIP: 'VIP',
};

type Dim = 'channel' | 'buyerType' | 'day';
type Unit = 'tickets' | 'revenue';

const DIMS: { id: Dim; label: string }[] = [
  { id: 'channel', label: 'Canal' },
  { id: 'buyerType', label: 'Tipo de comprador' },
  { id: 'day', label: 'Día' },
];

/** «Platea 103 · Visibilidad limitada» y «Nivel 300 · 301» → familia «Platea» / «Nivel 300». */
function familyOf(name: string): string {
  const parts = name.split(' · ').filter((p) => !/visibilidad|vista (limitada|parcial)/i.test(p));
  if (parts.length > 1) return parts.slice(0, -1).join(' · ');
  const m = /^(.*\D)\s+\d{2,4}[A-Z]?$/.exec(parts[0] ?? name);
  return m ? m[1]!.trim() : (parts[0] ?? name);
}

function dayLabel(day: string, long = false) {
  return new Intl.DateTimeFormat('es-MX', {
    weekday: long ? 'long' : 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));
}

type Cell = { tickets: number; revenue: number };
const zero = (): Cell => ({ tickets: 0, revenue: 0 });

export function SalesMatrix({
  token,
  eventId,
  numbers,
}: {
  token: string;
  eventId: string;
  numbers: EventNumbers;
}) {
  const [data, setData] = useState<Matrix | null>(null);
  const [failed, setFailed] = useState(false);
  const [dim, setDim] = useState<Dim>('channel');
  const [unit, setUnit] = useState<Unit>('tickets');
  const nuevo = usePanelNuevo();

  useEffect(() => {
    let alive = true;
    setData(null);
    setFailed(false);
    getSalesMatrix(token, eventId)
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [token, eventId]);

  const view = useMemo(() => {
    if (!data) return null;
    const familyByOffer = new Map(data.zones.map((z) => [z.offerId, familyOf(z.name)]));
    // Aforo y vendidos por familia salen del resumen (el boleto es la verdad, incluye lo vendido fuera de línea).
    const families = new Map<string, { capacity: number; sold: number; price: number }>();
    for (const z of numbers.zones) {
      const f = familyOf(z.name);
      const row = families.get(f) ?? { capacity: 0, sold: 0, price: 0 };
      row.capacity += z.capacity;
      row.sold += z.sold;
      row.price = Math.max(row.price, z.price);
      families.set(f, row);
    }
    const keyOf = (c: Matrix['cells'][number]) =>
      dim === 'channel' ? c.channel : dim === 'buyerType' ? c.buyerType : c.day;

    const colTotals = new Map<string, Cell>();
    const rows = new Map<string, { total: Cell; cols: Map<string, Cell> }>();
    const grand = zero();
    for (const c of data.cells) {
      const fam = familyByOffer.get(c.offerId) ?? 'Otra zona';
      const key = keyOf(c);
      const row = rows.get(fam) ?? { total: zero(), cols: new Map<string, Cell>() };
      const cell = row.cols.get(key) ?? zero();
      const col = colTotals.get(key) ?? zero();
      for (const t of [cell, row.total, col, grand]) {
        t.tickets += c.tickets;
        t.revenue += c.revenue;
      }
      row.cols.set(key, cell);
      rows.set(fam, row);
      colTotals.set(key, col);
    }
    let cols = [...colTotals.keys()];
    if (dim === 'day') cols = cols.sort().slice(-7);
    else cols.sort((a, b) => colTotals.get(b)!.tickets - colTotals.get(a)!.tickets);

    // Todas las zonas del evento, también las que no han vendido: saber cuál va en cero es el dato.
    const names = new Set([...families.keys(), ...rows.keys()]);
    const list = [...names]
      .map((family) => ({
        family,
        meta: families.get(family) ?? { capacity: 0, sold: 0, price: 0 },
        ...(rows.get(family) ?? { total: zero(), cols: new Map<string, Cell>() }),
      }))
      .sort((a, b) => b.total.revenue - a.total.revenue || b.meta.price - a.meta.price);
    const peak = Math.max(1, ...list.flatMap((r) => cols.map((k) => r.cols.get(k)?.[unit] ?? 0)));
    // Un solo valor en la dimensión (todo por un canal, un solo tipo): su columna repetiría el total. No se pinta
    // y se dice con palabras.
    const only = cols.length === 1 ? cols[0]! : null;
    return { cols: only ? [] : cols, only, colTotals, list, grand, peak };
  }, [data, numbers.zones, dim, unit]);

  const mixes = useMemo(() => {
    if (!data) return null;
    const by = (pick: (c: Matrix['cells'][number]) => string) => {
      const m = new Map<string, Cell>();
      for (const c of data.cells) {
        const k = pick(c);
        const v = m.get(k) ?? zero();
        v.tickets += c.tickets;
        v.revenue += c.revenue;
        m.set(k, v);
      }
      return [...m.entries()]
        .map(([key, v]) => ({ key, ...v }))
        .sort((a, b) => b.tickets - a.tickets);
    };
    const days = by((c) => c.day).sort((a, b) => a.key.localeCompare(b.key));
    const orders = new Map<string, number>();
    for (const c of data.cells) orders.set(c.day, (orders.get(c.day) ?? 0) + c.orders);
    return {
      channel: by((c) => CHANNEL[c.channel] ?? c.channel),
      buyerType: by((c) => c.buyerType),
      days: days.map((d) => ({ ...d, orders: orders.get(d.key) ?? 0 })),
    };
  }, [data]);

  if (failed) {
    return (
      <section className={styles.card}>
        <h2 className={styles.title}>Ventas por zona</h2>
        <p className={styles.quiet}>
          No se pudieron cargar las ventas cruzadas. Recarga la página.
        </p>
      </section>
    );
  }
  if (!view || !mixes) {
    return <section className={`${styles.card} ${styles.skeleton}`} aria-busy="true" />;
  }

  const fmt = (c: Cell | undefined) =>
    !c || c[unit] === 0 ? '—' : unit === 'tickets' ? num.format(c.tickets) : mxn.format(c.revenue);
  const colLabel = (k: string) =>
    dim === 'channel' ? (CHANNEL[k] ?? k) : dim === 'day' ? dayLabel(k) : k;
  const none = view.grand.tickets === 0;

  return (
    <>
      <section className={styles.card}>
        <header className={styles.head}>
          <div>
            <h2 className={styles.title}>Ventas por zona</h2>
            <p className={styles.quiet}>
              {none
                ? 'Aún no hay ventas con orden. Aquí verás cada zona contra canal, tipo de comprador y día.'
                : `${num.format(view.grand.tickets)} boletos · ${mxn.format(view.grand.revenue)} en ${view.list.filter((r) => r.total.tickets > 0).length} de ${view.list.length} zonas${
                    view.only
                      ? dim === 'channel'
                        ? ` · todo por ${colLabel(view.only)}`
                        : dim === 'buyerType'
                          ? ` · un solo tipo de comprador: ${view.only}`
                          : ` · todo el ${dayLabel(view.only, true)}`
                      : ''
                  }`}
            </p>
          </div>
          {!none ? (
            <div className={styles.controls}>
              <div className={styles.seg} role="group" aria-label="Cruzar las zonas por">
                {DIMS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={dim === d.id}
                    className={dim === d.id ? styles.segOn : styles.segBtn}
                    onClick={() => setDim(d.id)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <div className={styles.seg} role="group" aria-label="Ver en">
                <button
                  type="button"
                  aria-pressed={unit === 'tickets'}
                  className={unit === 'tickets' ? styles.segOn : styles.segBtn}
                  onClick={() => setUnit('tickets')}
                >
                  Boletos
                </button>
                <button
                  type="button"
                  aria-pressed={unit === 'revenue'}
                  className={unit === 'revenue' ? styles.segOn : styles.segBtn}
                  onClick={() => setUnit('revenue')}
                >
                  Dinero
                </button>
              </div>
            </div>
          ) : null}
        </header>

        {/* Teléfono: una tarjeta por zona con su cruce en renglones; una tabla ancha ahí obliga a deslizar de lado. */}
        <ul className={styles.cards}>
          {view.list.map((r) => {
            const fill = pct(r.meta.sold, r.meta.capacity);
            return (
              <li key={r.family}>
                <div className={styles.cardHead}>
                  <strong>{r.family}</strong>
                  {!none ? <span>{fmt(r.total)}</span> : null}
                </div>
                <span className={styles.meter} aria-hidden="true">
                  <span
                    style={{ width: `${r.meta.sold > 0 ? Math.max(2, Math.min(100, fill)) : 0}%` }}
                  />
                </span>
                <span className={styles.fillText}>
                  {num.format(r.meta.sold)} de {num.format(r.meta.capacity)} ·{' '}
                  {r.meta.sold > 0 && fill === 0 ? '<1' : fill} % del aforo
                </span>
                {view.cols.length && r.total.tickets > 0 ? (
                  <dl className={styles.cardRows}>
                    {view.cols
                      .filter((k) => (r.cols.get(k)?.[unit] ?? 0) > 0)
                      .map((k) => (
                        <div key={k}>
                          <dt>{colLabel(k)}</dt>
                          <dd>{fmt(r.cols.get(k))}</dd>
                        </div>
                      ))}
                  </dl>
                ) : null}
              </li>
            );
          })}
        </ul>

        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" className={styles.thZone}>
                  Zona
                </th>
                <th scope="col" className={styles.thFill}>
                  Aforo vendido
                </th>
                {view.cols.map((k) => (
                  <th key={k} scope="col">
                    {colLabel(k)}
                  </th>
                ))}
                {!none ? <th scope="col">Total</th> : null}
                {!none ? <th scope="col">Del total</th> : null}
              </tr>
            </thead>
            <tbody>
              {view.list.map((r) => {
                const fill = pct(r.meta.sold, r.meta.capacity);
                return (
                  <tr key={r.family}>
                    <th scope="row" className={styles.zone}>
                      {r.family}
                      {r.meta.price > 0 ? <small>{mxn.format(r.meta.price)}</small> : null}
                    </th>
                    <td className={styles.fill}>
                      <span
                        className={styles.meter}
                        role="meter"
                        aria-valuemin={0}
                        aria-valuemax={r.meta.capacity}
                        aria-valuenow={r.meta.sold}
                        aria-label={`Aforo vendido en ${r.family}`}
                      >
                        <span
                          style={{
                            width: `${r.meta.sold > 0 ? Math.max(2, Math.min(100, fill)) : 0}%`,
                          }}
                        />
                      </span>
                      <span className={styles.fillText}>
                        {num.format(r.meta.sold)} de {num.format(r.meta.capacity)} ·{' '}
                        {r.meta.sold > 0 && fill === 0 ? '<1' : fill} %
                      </span>
                    </td>
                    {view.cols.map((k) => {
                      const c = r.cols.get(k);
                      const weight = (c?.[unit] ?? 0) / view.peak;
                      return (
                        <td
                          key={k}
                          className={styles.cell}
                          style={{
                            background: weight
                              ? `color-mix(in srgb, var(--gold) ${Math.round(8 + weight * 34)}%, transparent)`
                              : undefined,
                          }}
                        >
                          {fmt(c)}
                        </td>
                      );
                    })}
                    {!none ? <td className={styles.total}>{fmt(r.total)}</td> : null}
                    {!none ? (
                      <td className={styles.share}>
                        {r.total[unit] > 0
                          ? `${pct(r.total[unit], view.grand[unit]) || '<1'} %`
                          : '—'}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            {!none ? (
              <tfoot>
                <tr>
                  <th scope="row" className={styles.zone}>
                    Total
                  </th>
                  <td />
                  {view.cols.map((k) => (
                    <td key={k} className={styles.total}>
                      {fmt(view.colTotals.get(k))}
                    </td>
                  ))}
                  <td className={styles.total}>{fmt(view.grand)}</td>
                  <td className={styles.share}>100 %</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
        {!none && numbers.totals.sold > view.grand.tickets ? (
          <p className={styles.note}>
            «Aforo vendido» cuenta todos los boletos emitidos ({num.format(numbers.totals.sold)}).
            Las columnas cruzan los {num.format(view.grand.tickets)} que tienen orden de venta.
          </p>
        ) : null}
      </section>

      {!none ? (
        <div className={styles.split}>
          <section className={styles.card}>
            <h2 className={styles.title}>Cómo se vendió</h2>
            <Mix label="Por canal" items={mixes.channel} />
            <Mix label="Por tipo de comprador" items={mixes.buyerType} />
          </section>
          <section className={styles.card}>
            <h2 className={styles.title}>Ritmo de venta</h2>
            {nuevo &&
            diasSeguidos(mixes.days, 60, hastaCuando(numbers.event.startsAt)).length > 2 ? (
              <Ritmo days={mixes.days} hasta={hastaCuando(numbers.event.startsAt)} />
            ) : (
              <Pace days={mixes.days} />
            )}
          </section>
        </div>
      ) : null}
    </>
  );
}

/** Reparto en una barra partida con su leyenda escrita. Con un solo valor no hay reparto: se dice con palabras. */
function Mix({
  label,
  items,
}: {
  label: string;
  items: { key: string; tickets: number; revenue: number }[];
}) {
  const total = items.reduce((n, i) => n + i.tickets, 0);
  if (items.length === 0 || total === 0) return null;
  if (items.length === 1) {
    return (
      <div className={styles.mix}>
        <h3 className={styles.mixLabel}>{label}</h3>
        <p className={styles.single}>
          Todo por <strong>{items[0]!.key}</strong>: {num.format(items[0]!.tickets)} boletos ·{' '}
          {mxn.format(items[0]!.revenue)}
        </p>
      </div>
    );
  }
  // Hasta cinco tonos; lo demás se junta en «Otros» para no inventar colores.
  const top = items.slice(0, 4);
  const rest = items.slice(4);
  const shown = rest.length
    ? [
        ...top,
        {
          key: 'Otros',
          tickets: rest.reduce((n, i) => n + i.tickets, 0),
          revenue: rest.reduce((n, i) => n + i.revenue, 0),
        },
      ]
    : top;
  return (
    <div className={styles.mix}>
      <h3 className={styles.mixLabel}>{label}</h3>
      <div className={styles.mixBar} role="img" aria-label={`${label}: reparto de boletos`}>
        {shown.map((i, n) => (
          <span
            key={i.key}
            className={styles[`s${n + 1}`]}
            style={{ flexGrow: i.tickets }}
            title={`${i.key}: ${num.format(i.tickets)} boletos`}
          />
        ))}
      </div>
      <ul className={styles.legend}>
        {shown.map((i, n) => (
          <li key={i.key}>
            <i className={styles[`s${n + 1}`]} aria-hidden="true" />
            <span className={styles.legendName}>{i.key}</span>
            <span className={styles.legendNum}>
              {num.format(i.tickets)} ·{' '}
              {i.tickets > 0 && pct(i.tickets, total) === 0 ? '<1' : pct(i.tickets, total)} %
            </span>
            <span className={styles.legendMoney}>{mxn.format(i.revenue)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Boletos por día. Con menos de tres días no hay tendencia que dibujar: se listan los días con sus números. Con
 * tres o más, barras con el valor al pasar el cursor y el mejor día marcado.
 */
function Pace({
  days,
}: {
  days: { key: string; tickets: number; revenue: number; orders: number }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (days.length < 3) {
    return (
      <>
        <ul className={styles.days}>
          {days.map((d) => (
            <li key={d.key}>
              <span className={styles.dayName}>{dayLabel(d.key, true)}</span>
              <strong>{num.format(d.tickets)} boletos</strong>
              <span>{mxn.format(d.revenue)}</span>
              <span>
                {num.format(d.orders)} {d.orders === 1 ? 'orden' : 'órdenes'}
              </span>
            </li>
          ))}
        </ul>
        <p className={styles.note}>
          {days.length === 1
            ? 'Toda la venta cayó en un solo día. La gráfica aparece cuando haya tres días con ventas.'
            : 'La gráfica aparece cuando haya tres días con ventas.'}
        </p>
      </>
    );
  }
  const recent = days.slice(-60);
  const W = 720;
  const H = 160;
  const max = Math.max(...recent.map((d) => d.tickets), 1);
  const step = W / recent.length;
  const bar = Math.max(3, Math.min(28, step - 2));
  const best = recent.reduce((b, d, i) => (d.tickets > recent[b]!.tickets ? i : b), 0);
  const shown = hover ?? best;
  const d = recent[shown]!;
  const avg = recent.reduce((n, x) => n + x.tickets, 0) / recent.length;
  // Con pocos días cada barra lleva su número y su fecha; con muchos, el valor sale al pasar el cursor.
  const labelled = recent.length <= 10;
  return (
    <figure className={styles.chart}>
      {/* Teléfono: los últimos días en lista; ahí las barras quedan con letra ilegible. */}
      <ul className={`${styles.days} ${styles.phoneOnly}`}>
        {recent
          .slice(-7)
          .reverse()
          .map((day) => (
            <li key={day.key}>
              <span className={styles.dayName}>{dayLabel(day.key, true)}</span>
              <strong>{num.format(day.tickets)} boletos</strong>
              <span>{mxn.format(day.revenue)}</span>
            </li>
          ))}
      </ul>
      <figcaption className={`${styles.chartHead} ${styles.deskOnly}`}>
        <strong>{num.format(d.tickets)} boletos</strong>
        <span>
          {dayLabel(d.key)} · {mxn.format(d.revenue)} · {num.format(d.orders)}{' '}
          {d.orders === 1 ? 'orden' : 'órdenes'}
          {hover == null ? ' · mejor día' : ''}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H + (labelled ? 44 : 4)}`}
        className={`${styles.chartSvg} ${styles.deskOnly}`}
        role="img"
        aria-label="Boletos vendidos por día"
        onMouseLeave={() => setHover(null)}
      >
        <line x1={0} x2={W} y1={H} y2={H} className={styles.axis} />
        {recent.map((day, i) => {
          const h = Math.max(2, (day.tickets / max) * (H - 8));
          const x = i * step + (step - bar) / 2;
          return (
            <g key={day.key} onMouseEnter={() => setHover(i)}>
              <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
              <rect
                x={x}
                y={H - h}
                width={bar}
                height={h}
                rx={Math.min(4, bar / 2)}
                className={i === shown ? styles.barOn : styles.bar}
              />
              {labelled ? (
                <>
                  <text x={i * step + step / 2} y={H + 20} className={styles.tick}>
                    {num.format(day.tickets)}
                  </text>
                  <text x={i * step + step / 2} y={H + 38} className={styles.tickDay}>
                    {dayLabel(day.key)}
                  </text>
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
      <p className={styles.note}>
        {dayLabel(recent[0]!.key)} a {dayLabel(recent[recent.length - 1]!.key)} · promedio{' '}
        {num.format(Math.round(avg))} boletos por día
      </p>
    </figure>
  );
}
