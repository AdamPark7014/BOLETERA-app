'use client';

import Link from 'next/link';
import { useState } from 'react';
import { TicketButton, formatTicketAmount } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { publishEvent } from '@/lib/platform-api';
import type { SeriesDate, SeriesDetail } from '@/lib/scheduling-api';
import frame from '../../_ticket/frame.module.scss';
import { formatCount, formatInZone } from '../../_ticket/read';
import { dateState, isPast, type Tone } from '../_lib/dates';
import { MARK_LABELS } from '../_lib/labels';
import styles from '../dates.module.scss';
import type { VenueOption } from './AddDatesPanel';
import { DateEditor } from './DateEditor';

const CHIP: Record<Tone, string> = {
  ok: frame.chipOk,
  warn: frame.chipWarn,
  danger: frame.chipDanger,
  quiet: frame.chip,
};

type Validation = { ready: boolean; checks: { label: string; message: string; status: string }[] };

function priceRange(date: SeriesDate): string {
  if (!date.zones.length) return 'Sin zonas';
  const prices = date.zones.map((zone) => zone.basePrice);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high
    ? formatTicketAmount(low)
    : `${formatTicketAmount(low)} a ${formatTicketAmount(high)}`;
}

export function DateRow({
  seriesId,
  date,
  venues,
  token,
  canWrite,
  alone,
  open,
  onToggle,
  onRepeat,
  onDone,
  onReload,
}: {
  seriesId: string;
  date: SeriesDate;
  venues: VenueOption[];
  token: string | null;
  canWrite: boolean;
  alone: boolean;
  open: boolean;
  onToggle: () => void;
  onRepeat: () => void;
  onDone: (series: SeriesDetail, message: string) => void;
  onReload: (message: string, openId?: string) => void;
}) {
  const [publishing, setPublishing] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const state = dateState(date);
  const past = isPast(date);
  const cancelled = date.status === 'CANCELLED';

  async function publish() {
    if (publishing || !token) return;
    setPublishing(true);
    setMissing([]);
    try {
      const check = await adminApi<Validation>(
        `/events/manage/${date.id}/publish-validation`,
        token
      );
      if (!check.ready) {
        setMissing(
          check.checks
            .filter((item) => item.status === 'blocker')
            .map((item) => item.message || item.label)
        );
        return;
      }
      const result = await publishEvent(token, date.id);
      const seats = `${formatCount(result.totalSeats)} lugares`;
      if (date.hidden) {
        // Cambió de recinto: las zonas son nuevas y sus precios faltan por revisar.
        onReload(
          `Plano listo con ${seats}. Revisa los precios y actívala en la cartelera.`,
          date.id
        );
      } else onReload(`Fecha publicada con ${seats}.`);
    } catch (cause) {
      setMissing([cause instanceof Error ? cause.message : 'No se pudo publicar.']);
    } finally {
      setPublishing(false);
    }
  }

  return (
    <li className={styles.date} data-dim={past || cancelled || undefined}>
      <div className={styles.dateHead}>
        <div className={styles.dateMain}>
          <h3 className={styles.dateWhen}>
            <Link href={`/events/${date.id}`}>
              {formatInZone(date.startsAt, date.timezone, 'daylabel')}
            </Link>
          </h3>
          <p className={frame.rowMeta}>
            {[date.venue.name, date.venue.city].filter(Boolean).join(', ')}
          </p>
          <p className={styles.chips}>
            <span className={CHIP[state.tone]}>{state.label}</span>
            {date.mark ? <span className={frame.chipGold}>{MARK_LABELS[date.mark]}</span> : null}
            {date.rescheduledFrom ? <span className={frame.chip}>Reprogramada</span> : null}
          </p>
        </div>
        <dl className={styles.numbers}>
          <div>
            <dt>Vendidos</dt>
            <dd>
              {formatCount(date.counts.sold)} de {formatCount(date.totalCapacity)}
            </dd>
          </div>
          <div>
            <dt>Precio</dt>
            <dd>{priceRange(date)}</dd>
          </div>
        </dl>
        {canWrite ? (
          <div className={styles.dateActions}>
            {date.status === 'DRAFT' && !past ? (
              <TicketButton disabled={publishing} onClick={() => void publish()}>
                {publishing ? 'Publicando…' : 'Publicar'}
              </TicketButton>
            ) : null}
            {!cancelled && !past ? (
              <TicketButton variant="secondary" aria-expanded={open} onClick={onToggle}>
                Editar
              </TicketButton>
            ) : null}
            <TicketButton variant="secondary" onClick={onRepeat}>
              Repetir
            </TicketButton>
          </div>
        ) : null}
      </div>
      {missing.length ? (
        <div className={styles.confirm} role="alert">
          <p className={frame.danger}>Falta para publicar:</p>
          <ul className={styles.missing}>
            {missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <Link href={`/events/${date.id}/edit`} className={styles.link}>
            Completar esta fecha
          </Link>
        </div>
      ) : null}
      {open ? (
        <DateEditor
          seriesId={seriesId}
          date={date}
          venues={venues}
          alone={alone}
          onDone={onDone}
          onReload={onReload}
          onClose={onToggle}
        />
      ) : null}
    </li>
  );
}
