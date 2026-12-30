'use client';

import { useEffect } from 'react';
import { enviarFalla, fallaDe } from '@boletera/shared';
import { BlackTicketRoot, TicketButton, TicketState } from '@boletera/ui';
import styles from './not-found.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

/** Fallo no controlado de una pantalla: sin texto técnico, con un solo botón. */
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Error no controlado en el panel administrativo', error);
    // Al vigía solo va el tipo de error y dónde tronó, nunca el mensaje.
    enviarFalla(API, fallaDe('panel', 'pantalla', error, { ruta: window.location.pathname }));
  }, [error]);

  return (
    <BlackTicketRoot density="admin">
      <main className={styles.page}>
        <TicketState
          kind="error"
          title="No pudimos mostrar esta pantalla"
          action={<TicketButton onClick={reset}>Reintentar</TicketButton>}
        />
      </main>
    </BlackTicketRoot>
  );
}
