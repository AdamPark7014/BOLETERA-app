import Link from 'next/link';
import { StageArt, formatTicketAmount } from '@boletera/ui';
import { publicAsset } from '@/lib/web-url';
import styles from './frame.module.scss';
import type { EventHistory } from './history';
import { asRecord, formatCount, formatWhen, readNumber, readString, statusLabel } from './read';
import own from './summary.module.scss';

/** Resumen de un evento del archivo: cómo cerró, por zona y por venta. */
export function HistorySection({
  event,
  eventId,
  history,
}: {
  event: unknown;
  eventId: string;
  history: EventHistory;
}) {
  const row = asRecord(event);
  const venue = asRecord(row.venue);
  const venueId = readString(venue.id) ?? readString(row.venueId);
  const title = readString(row.title) ?? 'Evento';
  const image = publicAsset(readString(row.image));
  const seriesId = readString(row.seriesId);
  // Cupo genérico de Palco4 (10,000, 50,000…): no es el tamaño del lugar, así que no se muestra ni se divide.
  const capacity = history.openCapacity ? 0 : (readNumber(row.totalCapacity) ?? 0);
  const occupancy = capacity > 0 ? Math.round((history.sold / capacity) * 100) : null;
  const zones = [...history.zones].sort((a, b) => b.amount - a.amount || b.capacity - a.capacity);

  return (
    <section className={own.page} aria-labelledby="evento-titulo">
      <header className={own.hero}>
        <div className={own.thumb}>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" className={own.thumbImg} />
          ) : (
            <StageArt seed={eventId} fade={false} className={own.thumbArt} />
          )}
        </div>
        <div className={own.heroText}>
          <p className={own.crumb}>
            <Link href="/events" className={own.crumbLink}>
              Eventos
            </Link>{' '}
            › {title}
          </p>
          <h1 id="evento-titulo" className={`${own.title} ${own.archiveTitle}`}>
            {title}
          </h1>
          <p className={styles.quiet}>
            {[
              formatWhen(row.startsAt, readString(row.timezone) ?? 'America/Mexico_City'),
              [readString(venue.name), readString(venue.city)].filter(Boolean).join(', '),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className={own.heroSide}>
          <span className={styles.chip}>{statusLabel(row.status)}</span>
          {history.suitesOnly ? <span className={styles.chip}>Solo suites</span> : null}
          {seriesId ? (
            <Link href={`/events/series/${seriesId}`} className={styles.panelLink}>
              Todas sus fechas
            </Link>
          ) : null}
        </div>
      </header>

      <div className={styles.kpis} role="group" aria-label="Cierre del evento">
        <Link href="#zonas" className={`${styles.kpi} ${own.kpiLink}`}>
          <p className={styles.kpiLabel}>Venta bruta</p>
          <p className={styles.kpiValue}>{formatTicketAmount(history.amount)}</p>
        </Link>
        <Link href="#zonas" className={`${styles.kpi} ${own.kpiLink}`}>
          <p className={styles.kpiLabel}>Boletos vendidos</p>
          <p className={styles.kpiValue}>{formatCount(history.sold)}</p>
          {occupancy != null ? (
            <p className={styles.kpiNote}>
              <span>{occupancy}% del aforo</span>
            </p>
          ) : null}
        </Link>
        <Link
          href={venueId ? `/venues/${venueId}` : '/venues'}
          className={`${styles.kpi} ${own.kpiLink}`}
        >
          <p className={styles.kpiLabel}>Aforo</p>
          <p className={styles.kpiValue}>
            {capacity ? formatCount(capacity) : history.openCapacity ? 'Abierto' : 'Sin dato'}
          </p>
        </Link>
        <Link href="#ventas" className={`${styles.kpi} ${own.kpiLink}`}>
          <p className={styles.kpiLabel}>Promedio por boleto</p>
          <p className={styles.kpiValue}>
            {history.sold > 0 ? formatTicketAmount(history.amount / history.sold) : 'Sin dato'}
          </p>
        </Link>
      </div>

      <div id="zonas" className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Venta por zona</h2>
        </div>
        {zones.length === 0 ? (
          <p className={styles.quiet}>Palco4 no guardó el detalle por zona de esta fecha.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Zona</th>
                  <th scope="col" className={styles.num}>
                    Precio
                  </th>
                  <th scope="col" className={styles.num}>
                    Vendidos
                  </th>
                  <th scope="col" className={styles.num}>
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody>
                {zones.map((zone) => (
                  <tr key={zone.name}>
                    <td>{zone.name}</td>
                    <td className={styles.num}>
                      {zone.price > 0 ? formatTicketAmount(zone.price) : '—'}
                    </td>
                    <td className={styles.num}>
                      {history.openCapacity || !zone.capacity
                        ? formatCount(zone.sold)
                        : `${formatCount(zone.sold)} de ${formatCount(zone.capacity)}`}
                    </td>
                    <td className={styles.num}>{formatTicketAmount(zone.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div id="ventas" className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Ventas registradas</h2>
        </div>
        {history.sales.map((sale, index) => (
          <p key={index} className={styles.quiet}>
            {[
              sale.name,
              sale.promoter,
              sale.period,
              `${formatCount(sale.sold)} boletos`,
              formatTicketAmount(sale.amount),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ))}
        {history.discounts.length > 0 ? (
          <p className={styles.quiet}>Descuentos usados: {history.discounts.join(', ')}</p>
        ) : null}
      </div>
    </section>
  );
}
