'use client';

import Link from 'next/link';
import {
  URGENT_HOURS,
  isOff,
  money,
  queueTime,
  shortWhen,
  signedMoney,
  type ReviewRow,
  type TabId,
} from './data';
import styles from './conciliacion.module.scss';

const COLUMNS: Record<TabId, [string, string, string]> = {
  diferencias: ['Esperado', 'Liquidado', 'Diferencia'],
  incidencias: ['Esperado', 'Liquidado', 'Diferencia'],
  reembolsos: ['Cobrado', 'A devolver', 'En cola'],
};

const CELL = [styles.cA, styles.cB, styles.cC];

/**
 * Tabla de lo que hay que revisar. En ancho completo es una tabla; en ancho angosto (según el contenedor, no la
 * pantalla) cada fila pasa a una tarjeta: folio y fecha, motivo y tres cifras con su etiqueta.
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
  const [a, b, c] = COLUMNS[tab];
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <colgroup>
          <col className={styles.colFolio} />
          <col />
          <col className={styles.colNum} />
          <col className={styles.colNum} />
          <col className={styles.colNum} />
          <col className={styles.colDate} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Folio</th>
            <th scope="col">Motivo</th>
            <th scope="col" className={styles.num}>
              {a}
            </th>
            <th scope="col" className={styles.num}>
              {b}
            </th>
            <th scope="col" className={styles.num}>
              {c}
            </th>
            <th scope="col" className={styles.num}>
              Fecha
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row
              key={row.key}
              row={row}
              labels={[a, b, c]}
              selected={row.key === selectedKey}
              onOpen={onOpen}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({
  row,
  labels,
  selected,
  onOpen,
}: {
  row: ReviewRow;
  labels: [string, string, string];
  selected: boolean;
  onOpen: (row: ReviewRow) => void;
}) {
  const refund = row.refund;
  const urgent = refund != null && refund.hours != null && refund.hours >= URGENT_HOURS;
  const diffOff = !refund && isOff(row.difference);
  const secondary = refund?.eventTitle ?? row.incident?.origin ?? null;
  const cells: [string, boolean][] = refund
    ? [
        [money(refund.charged, row.currency), false],
        [money(refund.amount, row.currency), false],
        [queueTime(refund.hours), urgent],
      ]
    : [
        [money(row.expected, row.currency), false],
        [money(row.settled, row.settledCurrency ?? row.currency), false],
        [signedMoney(row.difference, row.currency), diffOff],
      ];

  return (
    <tr
      className={styles.row}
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
      </td>
      <td className={styles.cMotivo}>
        <button
          type="button"
          className={styles.rowOpen}
          aria-haspopup="dialog"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(row);
          }}
        >
          <span className={styles.rowTitle}>{row.title}</span>
          {secondary ? <span className={styles.rowMeta}>{secondary}</span> : null}
        </button>
      </td>
      {cells.map(([text, bad], index) => (
        <td
          key={labels[index]}
          className={`${styles.num} ${CELL[index]}${bad ? ` ${styles.off}` : ''}`}
          data-label={labels[index]}
        >
          {text}
        </td>
      ))}
      <td className={`${styles.num} ${styles.cFecha}`}>{shortWhen(row.date)}</td>
    </tr>
  );
}
