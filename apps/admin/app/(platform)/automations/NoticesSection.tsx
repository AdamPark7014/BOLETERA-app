'use client';

import { useState } from 'react';
import { TicketButton } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import { retryFailedNotifications, type AutomationsOverview, type RetryResult } from './api';
import { formatCount, formatCountOrDash } from './format';
import styles from './automations.module.scss';

type Props = {
  token: string;
  notifications: AutomationsOverview['notifications'];
  /** Se llama tras reintentar para refrescar los conteos. */
  onRetried: () => void;
};

type Phase =
  | { kind: 'idle' }
  | { kind: 'confirm' }
  | { kind: 'busy' }
  | { kind: 'done'; tone: 'ok' | 'warn'; message: string };

function resultMessage(result: RetryResult): { tone: 'ok' | 'warn'; message: string } {
  const total = result.requeuedOutbox + result.retriedJobs;
  const parts: string[] = [];
  if (result.requeuedOutbox) {
    parts.push(
      `${formatCount(result.requeuedOutbox)} ${result.requeuedOutbox === 1 ? 'aviso del buzón' : 'avisos del buzón'}`
    );
  }
  if (result.retriedJobs) {
    parts.push(
      `${formatCount(result.retriedJobs)} ${result.retriedJobs === 1 ? 'aviso de la cola' : 'avisos de la cola'}`
    );
  }
  const head = total
    ? `Se volvieron a intentar ${parts.join(' y ')}.`
    : 'No había avisos fallidos que reintentar.';
  return result.queueAvailable
    ? { tone: 'ok', message: head }
    : {
        tone: 'warn',
        message: `${head} La cola de avisos no respondió: los de la cola se pueden reintentar más tarde.`,
      };
}

/** «Avisos a compradores»: cuánto espera, cuánto salió y cuánto se atoró, con el reintento a un clic. */
export function NoticesSection({ token, notifications, onRetried }: Props) {
  const { queue, outbox, scope } = notifications;
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  const queueFailed = queue?.available ? queue.failed : 0;
  const failedTotal = outbox.failed + queueFailed;
  const busy = phase.kind === 'busy';

  async function retry() {
    setPhase({ kind: 'busy' });
    try {
      const result = await retryFailedNotifications(token);
      setPhase({ kind: 'done', ...resultMessage(result) });
      onRetried();
    } catch (cause) {
      const message =
        cause instanceof ApiError
          ? cause.userMessage
          : 'No se pudo reintentar. Revisa la conexión.';
      setPhase({ kind: 'done', tone: 'warn', message });
    }
  }

  return (
    <section className={styles.section} aria-labelledby="notices-title">
      <header className={styles.sectionHead}>
        <h2 id="notices-title" className={styles.sectionTitle}>
          Avisos a compradores
        </h2>
        <p className={styles.sectionNote}>
          {scope === 'organization'
            ? 'Solo los avisos de tu organización.'
            : 'Confirmaciones, pagos pendientes, reembolsos y recordatorios.'}
        </p>
      </header>

      <ul className={styles.list}>
        {queue ? (
          queue.available ? (
            <>
              <Row
                title="En cola"
                meta="Esperando salir o programados."
                value={queue.waiting + queue.active + queue.delayed}
              />
              <Row title="Enviados" meta="Historial reciente de la cola." value={queue.completed} />
              <Row
                title="Fallidos en la cola"
                meta="Agotaron sus intentos de envío."
                value={queue.failed}
                tone={queue.failed > 0 ? 'danger' : undefined}
              />
            </>
          ) : (
            <li className={styles.item}>
              <div>
                <p className={styles.itemTitle}>Cola de avisos</p>
                <p className={styles.itemMeta}>
                  Fuera de servicio por ahora. Ningún aviso se pierde: se guardan en el buzón y
                  salen solos cuando vuelva.
                </p>
              </div>
              <p className={styles.figure} data-tone="warn">
                —
              </p>
            </li>
          )
        ) : null}
        <Row
          title="Esperando reenvío"
          meta="No alcanzaron a encolarse; el sistema los reintenta solo."
          value={outbox.pending}
          tone={outbox.pending > 0 ? 'warn' : undefined}
        />
        <Row
          title="Fallidos tras reintentos"
          meta="Se rindió el reenvío automático: hay que reintentarlos a mano."
          value={outbox.failed}
          tone={outbox.failed > 0 ? 'danger' : undefined}
        />
        <Row
          title="Reenviados en 24 h"
          meta="Salieron del buzón sin intervención."
          value={outbox.sent24h}
        />
      </ul>

      <div className={styles.actions}>
        {phase.kind === 'confirm' ? (
          <div className={styles.confirm} role="group" aria-label="Confirmar el reintento">
            <p>
              Se volverán a intentar {formatCount(failedTotal)}{' '}
              {failedTotal === 1 ? 'aviso fallido' : 'avisos fallidos'}. Si alguno ya salió, no se
              duplica en los siguientes 15 minutos.
            </p>
            <TicketButton onClick={retry}>Reintentar ahora</TicketButton>
            <TicketButton variant="ghost" onClick={() => setPhase({ kind: 'idle' })}>
              Cancelar
            </TicketButton>
          </div>
        ) : (
          <TicketButton
            variant={failedTotal > 0 ? 'primary' : 'secondary'}
            disabled={failedTotal === 0 || busy}
            aria-busy={busy}
            onClick={() => setPhase({ kind: 'confirm' })}
          >
            {busy
              ? 'Reintentando…'
              : failedTotal > 0
                ? `Reintentar ${formatCount(failedTotal)} ${failedTotal === 1 ? 'fallido' : 'fallidos'}`
                : 'Sin fallidos'}
          </TicketButton>
        )}
        <p
          className={styles.result}
          role="status"
          aria-live="polite"
          data-tone={phase.kind === 'done' ? phase.tone : undefined}
        >
          {phase.kind === 'done'
            ? phase.message
            : failedTotal === 0
              ? 'No hay avisos fallidos.'
              : ''}
        </p>
      </div>
    </section>
  );
}

function Row({
  title,
  meta,
  value,
  tone,
}: {
  title: string;
  meta: string;
  value: number;
  tone?: 'warn' | 'danger';
}) {
  return (
    <li className={styles.item}>
      <div>
        <p className={styles.itemTitle}>{title}</p>
        <p className={styles.itemMeta}>{meta}</p>
      </div>
      <p className={styles.figure} data-tone={value === 0 ? 'muted' : tone}>
        {formatCountOrDash(value)}
      </p>
    </li>
  );
}
