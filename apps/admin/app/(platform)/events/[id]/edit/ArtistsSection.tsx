'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { TicketButton, TicketState } from '@boletera/ui';
import { ArtistThumb } from '@/components/ArtistThumb';
import { adminApi } from '@/lib/api';
import { listArtists, type Artist } from '@/lib/artists';
import { actionMessage } from '@/lib/user-message';
import { Segment, SheetSelect } from '../../_ticket/controls';
import styles from '../../_ticket/frame.module.scss';
import own from './edit-sections.module.scss';

type CastRole = 'HEADLINER' | 'SUPPORT';
type Slot = { artistId: string; role: CastRole };
type CastRow = {
  eventId: string;
  artistId: string;
  role: CastRole;
  sortOrder: number;
  artist: { id: string; name: string; slug: string; image: string | null };
};
type ArtistInfo = { id: string; name: string; image: string | null };
type Status = 'loading' | 'ready' | 'error';

/** El API acepta hasta 30 artistas por evento. */
const MAX_CAST = 30;

const ROLE_OPTIONS: { value: CastRole; label: string }[] = [
  { value: 'HEADLINER', label: 'Estelar' },
  { value: 'SUPPORT', label: 'Abridor' },
];

const ROLE_LABEL: Record<CastRole, string> = { HEADLINER: 'Estelar', SUPPORT: 'Abridor' };

function toSlots(rows: CastRow[]): Slot[] {
  return [...rows]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((row) => ({ artistId: row.artistId, role: row.role }));
}

function infoOf(rows: CastRow[], catalog: Artist[]): Map<string, ArtistInfo> {
  const map = new Map<string, ArtistInfo>();
  for (const artist of catalog) {
    map.set(artist.id, { id: artist.id, name: artist.name, image: artist.image });
  }
  for (const row of rows) {
    map.set(row.artistId, { id: row.artist.id, name: row.artist.name, image: row.artist.image });
  }
  return map;
}

/**
 * Quién se presenta en el evento, en el orden del cartel. Se arma la lista completa y se guarda
 * de una vez (`PUT`), así que el orden y los papeles nunca quedan a medias.
 */
export function ArtistsSection({
  eventId,
  token,
  canWrite,
}: {
  eventId: string;
  token: string;
  canWrite: boolean;
}) {
  const [status, setStatus] = useState<Status>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [catalog, setCatalog] = useState<Artist[]>([]);
  const [info, setInfo] = useState<Map<string, ArtistInfo>>(() => new Map());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [baseline, setBaseline] = useState<Slot[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    setLoadError(null);
    Promise.all([
      adminApi<CastRow[]>(`/events/manage/${eventId}/artists`, token),
      listArtists(token),
    ])
      .then(([rows, artists]) => {
        if (!alive) return;
        const cast = Array.isArray(rows) ? rows : [];
        const list = Array.isArray(artists) ? artists : [];
        const next = toSlots(cast);
        setCatalog(list);
        setInfo(infoOf(cast, list));
        setSlots(next);
        setBaseline(next);
        setStatus('ready');
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setLoadError(actionMessage(cause, 'No pudimos cargar los artistas. Revisa tu conexión.'));
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [eventId, token, nonce]);

  const dirty = JSON.stringify(slots) !== JSON.stringify(baseline);
  const taken = new Set(slots.map((slot) => slot.artistId));
  const available = catalog.filter((artist) => !taken.has(artist.id));

  function change(recipe: (current: Slot[]) => Slot[]) {
    setSlots(recipe);
    setMessage(null);
  }

  function add(artistId: string) {
    if (!artistId) return;
    change((current) =>
      current.length >= MAX_CAST || current.some((slot) => slot.artistId === artistId)
        ? current
        : [...current, { artistId, role: current.length === 0 ? 'HEADLINER' : 'SUPPORT' }]
    );
  }

  function move(index: number, step: -1 | 1) {
    change((current) => {
      const target = index + step;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved!);
      return next;
    });
  }

  function setRole(index: number, role: CastRole) {
    change((current) => current.map((slot, i) => (i === index ? { ...slot, role } : slot)));
  }

  function remove(index: number) {
    change((current) => current.filter((_, i) => i !== index));
  }

  async function save() {
    if (!canWrite || saving || !dirty) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await adminApi<CastRow[]>(`/events/manage/${eventId}/artists`, token, {
        method: 'PUT',
        body: JSON.stringify({
          artists: slots.map((slot) => ({ artistId: slot.artistId, role: slot.role })),
        }),
      });
      if (Array.isArray(saved)) {
        const next = toSlots(saved);
        setInfo((current) => new Map([...current, ...infoOf(saved, [])]));
        setSlots(next);
        setBaseline(next);
      } else {
        setBaseline(slots);
      }
      setMessage({ tone: 'ok', text: 'Artistas guardados.' });
    } catch (cause) {
      setMessage({
        tone: 'error',
        text: actionMessage(cause, 'No se guardó. Revisa tu conexión e intenta de nuevo.'),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={own.section} aria-labelledby="edit-artists-title">
      <header className={own.head}>
        <h2 id="edit-artists-title" className={own.title}>
          Artistas
        </h2>
        <p className={styles.quiet}>
          Quién se presenta en este evento. El orden de la lista es el orden en el cartel.
        </p>
      </header>

      {status === 'loading' ? (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando artistas">
          <div className={styles.skeleton} style={{ height: 72 }} />
          <div className={styles.skeleton} style={{ height: 72 }} />
        </div>
      ) : null}

      {status === 'error' ? (
        <TicketState
          kind="error"
          align="start"
          title="No pudimos cargar los artistas"
          body={loadError ?? undefined}
          action={
            <TicketButton variant="secondary" onClick={() => setNonce((current) => current + 1)}>
              Reintentar
            </TicketButton>
          }
        />
      ) : null}

      {status === 'ready' && slots.length === 0 && catalog.length === 0 ? (
        <TicketState
          kind="empty"
          align="start"
          title="Tu organización todavía no tiene artistas"
          body={
            canWrite
              ? 'Da de alta a quien se presenta y vuelve aquí para ponerlo en el cartel.'
              : 'Quien administra tu organización puede dar de alta a los artistas.'
          }
          action={
            canWrite ? (
              <Link href="/artistas" className={styles.ghostLink}>
                Ir a Artistas
              </Link>
            ) : null
          }
        />
      ) : null}

      {status === 'ready' && (slots.length > 0 || catalog.length > 0) ? (
        <>
          {slots.length === 0 ? (
            <p className={styles.quiet}>
              {canWrite
                ? 'Este evento todavía no tiene artistas. Agrega a quien se presenta.'
                : 'Este evento todavía no tiene artistas.'}
            </p>
          ) : (
            <ol className={own.slots} aria-label="Artistas del evento, en orden de cartel">
              {slots.map((slot, index) => {
                const artist = info.get(slot.artistId) ?? {
                  id: slot.artistId,
                  name: 'Artista',
                  image: null,
                };
                return (
                  <li key={slot.artistId} className={own.slot}>
                    <span className={own.position} aria-hidden="true">
                      {index + 1}
                    </span>
                    <ArtistThumb id={artist.id} name={artist.name} image={artist.image} size={48} />
                    <div className={own.slotMain}>
                      <p className={own.slotName}>{artist.name}</p>
                      {canWrite ? (
                        <Segment
                          label={`Papel de ${artist.name}`}
                          value={slot.role}
                          options={ROLE_OPTIONS}
                          onChange={(role) => setRole(index, role)}
                        />
                      ) : (
                        <span className={styles.chip}>{ROLE_LABEL[slot.role]}</span>
                      )}
                    </div>
                    {canWrite ? (
                      <div className={own.slotActions}>
                        <TicketButton
                          variant="ghost"
                          aria-label={`Subir a ${artist.name}`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          ↑ Subir
                        </TicketButton>
                        <TicketButton
                          variant="ghost"
                          aria-label={`Bajar a ${artist.name}`}
                          disabled={index === slots.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓ Bajar
                        </TicketButton>
                        <TicketButton
                          variant="ghost"
                          aria-label={`Quitar a ${artist.name} del evento`}
                          onClick={() => remove(index)}
                        >
                          Quitar
                        </TicketButton>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}

          {canWrite ? (
            <>
              {available.length > 0 && slots.length < MAX_CAST ? (
                <div className={own.add}>
                  <SheetSelect
                    label="Artistas de tu organización"
                    value=""
                    placeholder={slots.length === 0 ? 'Agregar un artista' : 'Agregar otro artista'}
                    options={available.map((artist) => ({ value: artist.id, label: artist.name }))}
                    onChange={add}
                  />
                </div>
              ) : null}
              {slots.length >= MAX_CAST ? (
                <p className={styles.quiet}>Un evento puede tener hasta {MAX_CAST} artistas.</p>
              ) : (
                <p className={styles.tertiary}>
                  {available.length === 0
                    ? 'Ya agregaste a todos tus artistas. '
                    : '¿No encuentras a alguien? '}
                  <Link href="/artistas" className={styles.panelLink}>
                    Dalo de alta en Artistas
                  </Link>
                  .
                </p>
              )}

              <div className={own.saveRow}>
                <TicketButton onClick={() => void save()} disabled={saving || !dirty}>
                  {saving ? 'Guardando…' : 'Guardar artistas'}
                </TicketButton>
                <p
                  className={message?.tone === 'error' ? styles.danger : styles.quiet}
                  role={message?.tone === 'error' ? 'alert' : 'status'}
                  aria-live="polite"
                >
                  {message ? message.text : dirty ? 'Cambios sin guardar.' : ''}
                </p>
              </div>
            </>
          ) : (
            <p className={styles.tertiary}>
              Solo lectura: tu rol puede ver quién se presenta, pero no cambiarlo.
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}
