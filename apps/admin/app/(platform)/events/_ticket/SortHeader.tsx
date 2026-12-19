'use client';

import { useMemo, useState } from 'react';
import styles from './frame.module.scss';

export type SortState<K extends string> = { key: K; dir: 'asc' | 'desc' } | null;

/** Estado de orden de una tabla: clic en el encabezado alterna desc → asc → sin orden. */
export function useSort<T, K extends string>(
  rows: T[],
  read: Record<K, (row: T) => string | number | null>
) {
  const [sort, setSort] = useState<SortState<K>>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const get = read[sort.key];
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * factor;
      return String(x).localeCompare(String(y), 'es-MX', { numeric: true }) * factor;
    });
    // `read` es un objeto fijo de quien llama; ordenar solo cuando cambian filas u orden.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: K) =>
    setSort((cur) =>
      !cur || cur.key !== key
        ? { key, dir: 'desc' }
        : cur.dir === 'desc'
          ? { key, dir: 'asc' }
          : null
    );
  return { sorted, sort, toggle };
}

/** Encabezado que ordena. Dice el orden a lectores de pantalla con `aria-sort`. */
export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  numeric = false,
}: {
  label: string;
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K) => void;
  numeric?: boolean;
}) {
  const on = sort?.key === sortKey;
  const ariaSort = on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th scope="col" aria-sort={ariaSort} className={numeric ? styles.num : undefined}>
      <button
        type="button"
        className={on ? `${styles.sortButton} ${styles.sortOn}` : styles.sortButton}
        onClick={() => onSort(sortKey)}
      >
        {label}
        <span className={styles.sortArrow} aria-hidden="true">
          {on ? (sort!.dir === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </th>
  );
}
