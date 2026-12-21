'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import styles from './inicio.module.scss';

export function Reintentar({ etiqueta }: { etiqueta: string }) {
  const router = useRouter();
  const [pendiente, inicio] = useTransition();
  return (
    <button
      type="button"
      className={`${styles.btn} ${styles.btnChamp} ${styles.btnLg}`}
      disabled={pendiente}
      aria-busy={pendiente}
      onClick={() => inicio(() => router.refresh())}
    >
      {etiqueta}
    </button>
  );
}
