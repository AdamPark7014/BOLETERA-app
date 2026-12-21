'use client';

import Link from 'next/link';
import { useId } from 'react';
import {
  URGENT_HOURS,
  clusterRows,
  isOff,
  money,
  queueTime,
  shortWhen,
  signedMoney,
  type ReviewRow,
  type RowCluster,
  type TabId,
} from './data';
import styles from './conciliacion.module.scss';

const COLUMNS: Record<TabId, [string, string, string]> = {
  diferencias: ['Esperado', 'Liquidado', 'Diferencia'],
  incidencias: ['Esperado', 'Liquidado', 'Diferencia'],
  reembolsos: ['Cobrado', 'A devolver', 'En cola'],
};

const CELL = [styles.cA, styles.cB, styles.cC];

type Figure = { text: string; bad: boolean };

/** Las tres cifras de una fila; «—» cuando no hay dato (un cobro que Banorte nunca declaró no tiene «liquidado»). */
function figuresOf(row: ReviewRow): [Figure, Figure, Figure] {
  const refund = row.refund;
  if (refund) {
    const urgent = refund.hours != null && refund.hours >= URGENT_HOURS;
    return [
      { text: money(refund.charged, row.currency), bad: false },
      { text: money(refund.amount, row.currency), bad: false },
      { text: queueTime(refund.hours), bad: urgent },
    ];
  }
  return [
    { text: money(row.expected, row.currency), bad: false },
    { text: money(row.settled, row.settledCurrency ?? row.currency), bad: false },
    { text: signedMoney(row.difference, row.currency), bad: isOff(row.difference) },
  ];
}

function secondaryOf(row: ReviewRow): string | null {
  return row.refund?.eventTitle ?? row.incident?.origin ?? null;
}

/**
 * Lo que hay que revisar, agrupado por motivo: un encabezado por grupo («16 órdenes cobradas sin pago registrado ·
 * $36,380.00») y debajo filas compactas. Cada grupo muestra solo las columnas que le dicen algo: si todas sus filas
 * traen «—» en «Liquidado» y «Diferencia», esas columnas no se pintan. En ancho completo es una tabla; en ancho
 * angosto (según el contenedor, no la pantalla) cada fila pasa a una tarjeta corta.
 */
export function ReviewTable({
  tab,
  rows,
  selectedKey,
  onOpen,
}: {
  tab: TabId;
  rows: ReviewRow[];
  selectedKey: string | null;
  onOpen: (row: ReviewRow) => void;
}) {
  const clusters = clusterRows(rows);
  return (
    <div className={styles.tableWrap}>
      {clusters.map((cluster) => (
        <Cluster
          key={cluster.group.key}
          cluster={cluster}
          labels={COLUMNS[tab]}
          selectedKey={selectedKey}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

function Cluster({
  cluster,
  labels,
  selectedKey,
  onOpen,
}: {
  cluster: RowCluster;
  labels: [string, string, string];
  selectedKey: string | null;
  onOpen: (row: ReviewRow) => void;
}) {
  const headId = useId();
  const figures = cluster.rows.map(figuresOf);
  const showFigure = [0, 1, 2].map((index) => figures.some((row) => row[index]!.text !== '—')) as [
    boolean,
    boolean,
    boolean,
  ];
  const secondary = cluster.rows.map(secondaryOf);
  const showDetail = secondary.some(Boolean);
  const showDate = cluster.rows.some((row) => row.date);

  return (
    <section className={styles.group} aria-labelledby={headId}>
      <h3 id={headId} className={styles.groupHead}>
        <span className={styles.groupTitle}>{cluster.headline}</span>
        {cluster.total ? (
          <>
            <span className={styles.groupSep} aria-hidden="true">
              ·
            </span>
            <span className={styles.groupTotal}>{cluster.total}</span>
          </>
        ) : null}
      </h3>
      <table className={styles.table}>
        <colgroup>
          <col className={showDetail ? styles.colFolio : undefined} />
          {showDetail ? <col /> : null}
          {showFigure.map((visible, index) =>
            visible ? <col key={labels[index]} className={styles.colNum} /> : null
          )}
          {showDate ? <col className={styles.colDate} /> : null}
          <col className={styles.colOpen} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Folio</th>
            {showDetail ? <th scope="col">Detalle</th> : null}
            {showFigure.map((visible, index) =>
              visible ? (
                <th key={labels[index]} scope="col" className={styles.num}>
                  {labels[index]}
                </th>
              ) : null
            )}
            {showDate ? (
              <th scope="col" className={styles.num}>
                Fecha
              </th>
            ) : null}
            <th scope="col">
              <span className={styles.srOnly}>Abrir</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {cluster.rows.map((row, at) => (
            <Row
              key={row.key}
              row={row}
              figures={figures[at]!}
              showFigure={showFigure}
              labels={labels}
              detail={showDetail ? (secondary[at] ?? '') : null}
              showDate={showDate}
              selected={row.key === selectedKey}
              onOpen={onOpen}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Row({
  row,
  figures,
  showFigure,
  labels,
  detail,
  showDate,
  selected,
  onOpen,
}: {
  row: ReviewRow;
  figures: [Figure, Figure, Figure];
  showFigure: [boolean, boolean, boolean];
  labels: [string, string, string];
  detail: string | null;
  showDate: boolean;
  selected: boolean;
  onOpen: (row: ReviewRow) => void;
}) {
  return (
    <tr
      className={styles.row}
      data-figs={showFigure.filter(Boolean).length}
      data-selected={selected || undefined}
      onClick={(event) => {
        event.currentTarget.querySelector('button')?.focus({ preventScroll: true });
        onOpen(row);
      }}
    >
      <td className={styles.cFolio}>
        {row.orderId ? (
          <Link
            href={`/orders/${row.orderId}`}
            className={styles.folioLink}
            onClick={(event) => event.stopPropagation()}
          >
            {row.folio}
          </Link>
        ) : (
          <span className={styles.folio}>{row.folio}</span>
        )}
        {row.urgent ? <span className={styles.urgente}>Urgente</span> : null}
      </td>
      {detail != null ? <td className={styles.cDetail}>{detail}</td> : null}
      {figures.map((figure, index) =>
        showFigure[index] ? (
          <td
            key={labels[index]}
            className={`${styles.num} ${CELL[index]}${figure.bad ? ` ${styles.off}` : ''}`}
            data-label={labels[index]}
          >
            {figure.text}
          </td>
        ) : null
      )}
      {showDate ? (
        <td className={`${styles.num} ${styles.cFecha}`}>{shortWhen(row.date)}</td>
      ) : null}
      <td className={styles.cOpen}>
        <button
          type="button"
          className={styles.openBtn}
          aria-haspopup="dialog"
          aria-label={`Ver el detalle de ${row.folio}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen(row);
          }}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path
              d="M9 6l6 6-6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </td>
    </tr>
  );
}
