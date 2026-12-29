'use client';

import { useMemo, useState } from 'react';
import type { EventNumbers as Numbers, ZoneNumbers } from '@/lib/promoter-api';
import { usePanelNuevo } from '@/app/sistema/_panel/contexto';
import { diasSeguidos, hastaCuando } from '@/lib/dias-de-venta';
import { Ritmo } from './Ritmo';
import styles from './EventNumbers.module.scss';

/**
 * Números de un evento, muy visuales: lo comparten el portal del promotor (sin margen) y la ficha del evento en el
 * admin (con «internal»). Regla de Adam (12-12-2026): ventas, zonas, aforo y entradas de un vistazo.
 */

export type NumbersModule = 'resumen' | 'ventas' | 'zonas' | 'aforo' | 'reportes';

const mxn = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  maximumFractionDigits: 0,
});
const num = new Intl.NumberFormat('es-MX');
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/** Lo mismo en texto: con algo vendido nunca dice «0». */
const pctTexto = (part: number, whole: number) =>
  part > 0 && pct(part, whole) === 0 ? '<1' : `${pct(part, whole)}`;

export function formatEventDate(iso: string) {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

/** «Platea 103 · Visibilidad limitada» y «Nivel 300 · 301» → familia «Platea» / «Nivel 300». */
function familyOf(name: string): string {
  const parts = name.split(' · ').filter((p) => !/visibilidad|vista (limitada|parcial)/i.test(p));
  if (parts.length > 1) return parts.slice(0, -1).join(' · ');
  const m = /^(.*\D)\s+\d{2,4}[A-Z]?$/.exec(parts[0] ?? name);
  return m ? m[1]!.trim() : (parts[0] ?? name);
}

type ZoneGroup = {
  family: string;
  zones: ZoneNumbers[];
  capacity: number;
  sold: number;
  revenue: number;
  soldValue: number;
};

function groupZones(zones: ZoneNumbers[]): ZoneGroup[] {
  const map = new Map<string, ZoneGroup>();
  for (const z of zones) {
    const family = familyOf(z.name);
    const g = map.get(family) ?? {
      family,
      zones: [],
      capacity: 0,
      sold: 0,
      revenue: 0,
      soldValue: 0,
    };
    g.zones.push(z);
    g.capacity += z.capacity;
    g.sold += z.sold;
    g.revenue += z.revenue;
    g.soldValue += z.soldValue;
    map.set(family, g);
  }
  return [...map.values()];
}

function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const p = pct(value, max);
  return (
    <div
      className={styles.meter}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-label={label}
    >
      <span style={{ width: `${value > 0 ? Math.max(2, Math.min(100, p)) : 0}%` }} />
    </div>
  );
}

/** Panel nuevo, Ventas: lo que el Resumen no dice. Repetir las mismas cuatro tarjetas no ayudaba a decidir. */
function KpisVentas({ n }: { n: Numbers }) {
  const t = n.totals;
  const ordenes = n.daily.reduce((s, d) => s + d.orders, 0);
  const conOrden = n.daily.reduce((s, d) => s + d.tickets, 0);
  const hace7 = new Date(Date.now() - 6 * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'America/Mexico_City',
  });
  const semana = n.daily.filter((d) => d.day >= hace7);
  const boletosSemana = semana.reduce((s, d) => s + d.tickets, 0);
  return (
    <div className={styles.kpis}>
      <div className={`${styles.kpi} ${styles.kpiHero}`} data-sobre-mod="">
        <span className={styles.kpiLabel}>Venta de boletos</span>
        <strong className={styles.kpiValue}>{mxn.format(t.soldValue)}</strong>
        <span className={styles.kpiSub}>
          {num.format(t.sold)} {t.sold === 1 ? 'boleto' : 'boletos'} a precio de lista
          {t.ticketRevenue !== t.soldValue ? ` · ${mxn.format(t.ticketRevenue)} cobrado` : ''}
        </span>
      </div>
      <div className={styles.kpi}>
        <span className={styles.kpiLabel}>Últimos 7 días</span>
        <strong className={styles.kpiValue}>{num.format(boletosSemana)}</strong>
        <span className={styles.kpiSub}>
          {boletosSemana > 0
            ? `boletos · ${mxn.format(semana.reduce((s, d) => s + d.revenue, 0))}`
            : 'Sin ventas esta semana'}
        </span>
      </div>
      <div className={styles.kpi}>
        <span className={styles.kpiLabel}>Precio promedio</span>
        <strong className={styles.kpiValue}>
          {t.sold > 0 ? mxn.format(t.soldValue / t.sold) : '—'}
        </strong>
        <span className={styles.kpiSub}>por boleto vendido</span>
      </div>
      <div className={styles.kpi}>
        <span className={styles.kpiLabel}>Boletos por orden</span>
        <strong className={styles.kpiValue}>
          {ordenes > 0
            ? (conOrden / ordenes).toLocaleString('es-MX', { maximumFractionDigits: 1 })
            : '—'}
        </strong>
        <span className={styles.kpiSub}>
          {num.format(ordenes)} {ordenes === 1 ? 'orden' : 'órdenes'} en 60 días
        </span>
      </div>
    </div>
  );
}

function Kpis({ n }: { n: Numbers }) {
  const t = n.totals;
  return (
    <div className={styles.kpis}>
      <div className={`${styles.kpi} ${styles.kpiHero}`} data-sobre-mod="">
        <span className={styles.kpiLabel}>Boletos vendidos</span>
        <strong className={styles.kpiValue}>{num.format(t.sold)}</strong>
        <span className={styles.kpiSub}>
          de {num.format(t.capacity)} · {pctTexto(t.sold, t.capacity)} % del aforo
        </span>
        <Meter value={t.sold} max={t.capacity} label="Aforo vendido" />
      </div>
      <div className={styles.kpi}>
        <span className={styles.kpiLabel}>Venta de boletos</span>
        <strong className={styles.kpiValue}>{mxn.format(t.soldValue)}</strong>
        <span className={styles.kpiSub}>
          sin cargo por servicio ni IVA
          {t.ticketRevenue !== t.soldValue ? ` · ${mxn.format(t.ticketRevenue)} cobrado` : ''}
        </span>
      </div>
      <div className={styles.kpi}>
        <span className={styles.kpiLabel}>Disponibles</span>
        <strong className={styles.kpiValue}>{num.format(t.available)}</strong>
        <span className={styles.kpiSub}>
          {t.held > 0 ? `${num.format(t.held)} apartados ahora` : 'Nadie apartando ahora'}
        </span>
      </div>
      <div className={styles.kpi}>
        <span className={styles.kpiLabel}>Ya entraron</span>
        <strong className={styles.kpiValue}>{num.format(t.checkedIn)}</strong>
        <span className={styles.kpiSub}>
          {t.checkedIn > 0
            ? `${pctTexto(t.checkedIn, t.sold)} % de los vendidos · ${num.format(t.checkedInLastHour)} en la última hora`
            : 'Las puertas aún no abren'}
        </span>
      </div>
    </div>
  );
}

function Zones({ n, detailed }: { n: Numbers; detailed: boolean }) {
  const groups = useMemo(() => groupZones(n.zones), [n.zones]);
  const [open, setOpen] = useState<string | null>(null);
  if (groups.length === 0) return <p className={styles.quiet}>Este evento aún no tiene zonas.</p>;
  return (
    <ul className={styles.zones}>
      {groups.map((g) => {
        const many = g.zones.length > 1;
        const isOpen = open === g.family;
        return (
          <li key={g.family}>
            <button
              type="button"
              className={styles.zoneRow}
              aria-expanded={many ? isOpen : undefined}
              onClick={() => many && setOpen(isOpen ? null : g.family)}
              disabled={!many}
            >
              <span className={styles.zoneName}>
                {g.family}
                {many ? <em>{g.zones.length} secciones</em> : null}
              </span>
              <span className={styles.zoneBar}>
                <Meter value={g.sold} max={g.capacity} label={`Vendido en ${g.family}`} />
              </span>
              <span className={styles.zoneCount}>
                {num.format(g.sold)} <small>de {num.format(g.capacity)}</small>
              </span>
              <span className={styles.zoneMoney}>{mxn.format(g.soldValue)}</span>
            </button>
            {many && (isOpen || detailed) ? (
              <ul className={styles.zoneSub}>
                {g.zones.map((z) => (
                  <li key={z.offerId}>
                    <span>{z.name}</span>
                    <span className={styles.zoneBar}>
                      <Meter value={z.sold} max={z.capacity} label={`Vendido en ${z.name}`} />
                    </span>
                    <span>
                      {num.format(z.sold)} <small>de {num.format(z.capacity)}</small>
                    </span>
                    <span>{mxn.format(z.price)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Lo que queda por vender, zona por zona: vendidos, apartados, disponibles y cuánto dinero falta por entrar a
 * precio de lista. «Ventas» dice cómo se vendió; esta pantalla dice qué falta, con lo más vacío arriba.
 */
function Inventory({ n }: { n: Numbers }) {
  const groups = useMemo(
    () =>
      groupZones(n.zones)
        .map((g) => {
          const held = g.zones.reduce((x, z) => x + z.held, 0);
          const available = g.zones.reduce((x, z) => x + z.available, 0);
          const pending = g.zones.reduce((x, z) => x + z.available * z.price, 0);
          const prices = g.zones.map((z) => z.price);
          return {
            ...g,
            held,
            available,
            pending,
            min: Math.min(...prices),
            max: Math.max(...prices),
          };
        })
        .sort((a, b) => b.pending - a.pending),
    [n.zones]
  );
  if (groups.length === 0) return <p className={styles.quiet}>Este evento aún no tiene zonas.</p>;
  const pending = groups.reduce((x, g) => x + g.pending, 0);
  const t = n.totals;
  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>Lo que queda por vender</h2>
      <p className={`${styles.quiet} ${styles.lead}`}>
        Quedan <strong>{num.format(t.available)} boletos</strong> por{' '}
        <strong>{mxn.format(pending)}</strong> a precio de lista
        {t.held > 0 ? ` · ${num.format(t.held)} apartados ahora` : ''}.
      </p>
      <div className={styles.tableScroll}>
        <table className={styles.inv}>
          <thead>
            <tr>
              <th scope="col">Zona</th>
              <th scope="col">Avance</th>
              <th scope="col">Vendidos</th>
              <th scope="col">Apartados</th>
              <th scope="col">Disponibles</th>
              <th scope="col">Precio</th>
              <th scope="col">Por vender</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.family}>
                <th scope="row">
                  {g.family}
                  {g.zones.length > 1 ? <small>{g.zones.length} secciones</small> : null}
                </th>
                <td className={styles.invBar}>
                  <Meter value={g.sold} max={g.capacity} label={`Vendido en ${g.family}`} />
                  <small>{pctTexto(g.sold, g.capacity)} % vendido</small>
                </td>
                <td>{num.format(g.sold)}</td>
                <td>{g.held ? num.format(g.held) : '—'}</td>
                <td>
                  <strong>{num.format(g.available)}</strong>
                </td>
                <td>
                  {g.min === g.max
                    ? mxn.format(g.min)
                    : `${mxn.format(g.min)} a ${mxn.format(g.max)}`}
                </td>
                <td>
                  <strong>{g.pending > 0 ? mxn.format(g.pending) : 'Agotada'}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Boletos por día (últimos 60). Una sola serie: sin leyenda; el valor sale al pasar el cursor. */
function Daily({ n }: { n: Numbers }) {
  const days = n.daily;
  const [hover, setHover] = useState<number | null>(null);
  const nuevo = usePanelNuevo();
  if (days.length === 0) {
    return (
      <p className={styles.quiet}>
        Todavía no hay ventas en línea en los últimos 60 días. Aquí verás cuántos boletos se venden
        cada día.
      </p>
    );
  }
  const seguidos = nuevo ? days.map(({ day, ...d }) => ({ key: day, ...d })) : [];
  const hasta = hastaCuando(n.event.startsAt);
  if (diasSeguidos(seguidos, 60, hasta).length > 2) return <Ritmo days={seguidos} hasta={hasta} />;
  // Menos de tres días no dibujan una tendencia: una barra sola no dice nada (Adam, 14-12-2026). Se listan.
  if (days.length < 3) {
    return (
      <ul className={styles.dayList}>
        {days.map((day) => (
          <li key={day.day}>
            <span>
              {new Intl.DateTimeFormat('es-MX', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC',
              }).format(new Date(`${day.day}T12:00:00Z`))}
            </span>
            <strong>{num.format(day.tickets)} boletos</strong>
            <span>{mxn.format(day.revenue)}</span>
            <span>
              {num.format(day.orders)} {day.orders === 1 ? 'orden' : 'órdenes'}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  const W = 720;
  const H = 180;
  const max = Math.max(...days.map((d) => d.tickets), 1);
  const step = W / days.length;
  const bar = Math.max(3, Math.min(28, step - 2));
  const best = days.reduce((b, d, i) => (d.tickets > days[b]!.tickets ? i : b), 0);
  const shown = hover ?? best;
  const d = days[shown]!;
  return (
    <figure className={styles.chart}>
      <figcaption className={styles.chartHead}>
        <strong>{num.format(d.tickets)} boletos</strong>
        <span>
          {new Intl.DateTimeFormat('es-MX', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
          }).format(new Date(`${d.day}T12:00:00Z`))}{' '}
          · {mxn.format(d.revenue)} · {num.format(d.orders)} órdenes
          {hover == null ? ' · mejor día' : ''}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H + 4}`}
        className={styles.chartSvg}
        role="img"
        aria-label="Boletos vendidos por día"
        onMouseLeave={() => setHover(null)}
      >
        <line x1={0} x2={W} y1={H} y2={H} className={styles.axis} />
        {days.map((day, i) => {
          const h = Math.max(2, (day.tickets / max) * (H - 8));
          const x = i * step + (step - bar) / 2;
          return (
            <g key={day.day} onMouseEnter={() => setHover(i)}>
              <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
              <rect
                x={x}
                y={H - h}
                width={bar}
                height={h}
                rx={Math.min(4, bar / 2)}
                className={i === shown ? styles.barOn : styles.bar}
              />
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function Money({ internal }: { internal: NonNullable<Numbers['internal']> }) {
  const rows: { label: string; value: number; tone?: 'strong' | 'quiet' }[] = [
    { label: 'Boletos (lo del promotor)', value: internal.ticketRevenue },
    { label: 'Cargo por servicio', value: internal.serviceFees },
    { label: 'IVA', value: internal.tax },
    { label: 'Descuentos', value: internal.discounts ? -internal.discounts : 0, tone: 'quiet' },
  ];
  return (
    <section className={styles.money} aria-label="Dinero del evento">
      <div className={styles.moneyHead}>
        <div>
          <span className={styles.kpiLabel}>Cobrado al público</span>
          <strong className={styles.kpiValue}>{mxn.format(internal.collected)}</strong>
        </div>
        <div className={styles.moneyMargin}>
          <span className={styles.kpiLabel}>Nuestro margen</span>
          <strong className={styles.kpiValue}>{mxn.format(internal.ourMargin)}</strong>
          <span className={styles.kpiSub}>cargo por servicio + comisión</span>
        </div>
        <div>
          <span className={styles.kpiLabel}>Neto al promotor</span>
          <strong className={styles.kpiValue}>{mxn.format(internal.promoterNet)}</strong>
          <span className={styles.kpiSub}>
            boletos − comisión {mxn.format(internal.commission)}
          </span>
        </div>
      </div>
      <dl className={styles.moneyRows}>
        {rows.map((r) => (
          <div key={r.label} className={r.tone === 'quiet' ? styles.moneyQuiet : undefined}>
            <dt>{r.label}</dt>
            <dd>{mxn.format(r.value)}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.quiet}>
        Solo lo ve el equipo de Black Ticket. El promotor no ve esta tarjeta.
      </p>
    </section>
  );
}

export function EventNumbers({
  numbers,
  module = 'resumen',
  onDownload,
  downloading,
}: {
  numbers: Numbers;
  module?: NumbersModule;
  onDownload?: () => void;
  downloading?: boolean;
}) {
  const n = numbers;
  const nuevo = usePanelNuevo();
  if (module === 'ventas' && nuevo) return <KpisVentas n={n} />;
  if (module === 'ventas') {
    // El detalle (zonas cruzadas, mezcla y ritmo) lo pinta `SalesMatrix` debajo de estos indicadores.
    return <Kpis n={n} />;
  }
  if (module === 'zonas') {
    return <Inventory n={n} />;
  }
  if (module === 'aforo') {
    const t = n.totals;
    return (
      <div className={styles.stack}>
        <section className={`${styles.card} ${styles.aforo}`}>
          <Ring value={t.sold} held={t.held} max={t.capacity} />
          <dl className={styles.aforoList}>
            <div>
              <dt>Aforo total</dt>
              <dd>{num.format(t.capacity)}</dd>
            </div>
            <div>
              <dt>Vendidos</dt>
              <dd>{num.format(t.sold)}</dd>
            </div>
            <div>
              <dt>Apartados ahora</dt>
              <dd>{num.format(t.held)}</dd>
            </div>
            <div>
              <dt>Disponibles</dt>
              <dd>{num.format(t.available)}</dd>
            </div>
          </dl>
        </section>
        {t.checkedIn === 0 && !(n.door ?? []).length ? (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Entradas</h2>
            <p className={styles.quiet}>
              Las puertas aún no abren. Cuando empiece el acceso verás aquí cuántos ya entraron,
              cuántos en la última hora y cuántos faltan por llegar.
            </p>
          </section>
        ) : (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Entradas</h2>
            <div className={styles.kpis}>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Ya entraron</span>
                <strong className={styles.kpiValue}>{num.format(t.checkedIn)}</strong>
                <Meter value={t.checkedIn} max={t.sold} label="Entradas de los vendidos" />
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>En la última hora</span>
                <strong className={styles.kpiValue}>{num.format(t.checkedInLastHour)}</strong>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Faltan por llegar</span>
                <strong className={styles.kpiValue}>
                  {num.format(Math.max(0, t.sold - t.checkedIn))}
                </strong>
              </div>
            </div>
          </section>
        )}
        <DoorDays n={n} />
      </div>
    );
  }
  if (module === 'reportes') {
    return (
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Ventas por orden</h2>
        <p className={styles.quiet}>
          Fecha, zona, boletos e importe de cada orden. Se abre en Excel o Google Sheets.
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            onClick={onDownload}
            disabled={!onDownload || downloading}
          >
            {downloading ? 'Preparando…' : 'Descargar ventas (CSV)'}
          </button>
          <button type="button" className={styles.secondary} onClick={() => window.print()}>
            Imprimir resumen
          </button>
        </div>
        {/* El desglose por zona solo sale en la hoja impresa: en pantalla ya está en Ventas y en Zonas. */}
        <div className={styles.printOnly}>
          <Zones n={n} detailed />
        </div>
      </section>
    );
  }
  return (
    <div className={styles.stack}>
      <Kpis n={n} />
      {n.internal ? <Money internal={n.internal} /> : null}
      <div className={styles.split}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Vendido por zona</h2>
          <Zones n={n} detailed={false} />
        </section>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Boletos por día</h2>
          <Daily n={n} />
        </section>
      </div>
      <DoorDays n={n} />
    </div>
  );
}

/** Entradas y salidas de la puerta, un renglón por fecha. Sin lecturas todavía, no se pinta. */
function DoorDays({ n }: { n: Numbers }) {
  const days = n.door ?? [];
  if (days.length === 0) return null;
  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>Puerta por día</h2>
      <ul className={styles.zones}>
        {days.map((d) => (
          <li key={d.day} className={styles.doorRow}>
            <span className={styles.zoneName}>{formatDoorDay(d.day)}</span>
            <span>
              <strong>{num.format(d.entries)}</strong> <small>entraron</small>
            </span>
            <span>
              <strong>{num.format(d.exits)}</strong> <small>salieron</small>
            </span>
            <span>
              <strong>{num.format(Math.max(0, d.entries - d.exits))}</strong> <small>adentro</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function formatDoorDay(day: string) {
  const d = new Date(`${day}T12:00:00`);
  return new Intl.DateTimeFormat('es-MX', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

function Ring({ value, held, max }: { value: number; held: number; max: number }) {
  const r = 70;
  const c = 2 * Math.PI * r;
  const sold = max > 0 ? Math.min(1, value / max) : 0;
  const hold = max > 0 ? Math.min(1 - sold, held / max) : 0;
  return (
    <svg
      viewBox="0 0 180 180"
      className={styles.ring}
      role="img"
      aria-label={`${pctTexto(value, max)} % vendido`}
    >
      <circle cx={90} cy={90} r={r} className={styles.ringTrack} />
      <circle
        cx={90}
        cy={90}
        r={r}
        className={styles.ringSold}
        strokeDasharray={`${sold * c} ${c}`}
        transform="rotate(-90 90 90)"
      />
      {hold > 0 ? (
        <circle
          cx={90}
          cy={90}
          r={r}
          className={styles.ringHeld}
          strokeDasharray={`${hold * c} ${c}`}
          transform={`rotate(${-90 + sold * 360} 90 90)`}
        />
      ) : null}
      <text x={90} y={88} textAnchor="middle" className={styles.ringValue}>
        {value > 0 && pct(value, max) === 0 ? '<1' : pct(value, max)} %
      </text>
      <text x={90} y={112} textAnchor="middle" className={styles.ringLabel}>
        vendido
      </text>
    </svg>
  );
}
