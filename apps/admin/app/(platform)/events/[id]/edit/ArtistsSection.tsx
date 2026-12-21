'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { V4Button, V4Icon, V4Segmented, V4Skeleton, V4State } from '@boletera/ui';
import { ArtistThumb } from '@/components/ArtistThumb';
import { adminApi } from '@/lib/api';
import { listArtists, type Artist } from '@/lib/artists';
import { actionMessage } from '@/lib/user-message';
import { CampoSeleccion } from '../../../_v5/campos';
import { BarraAccion, Tarjeta, type EstadoBarra } from './componentes';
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
  onDirtyChange,
}: {
  eventId: string;
  token: string;
  canWrite: boolean;
  /** Avisa a la pantalla si hay cambios sin guardar (para advertir antes de salir). */
  onDirtyChange?: (sinGuardar: boolean) => void;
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
  // Un segundo toque rápido en «Guardar» no manda otra petición: el candado se cierra en el mismo instante del toque.
  const candado = useRef(false);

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

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Al desmontarse la sección ya no hay nada pendiente que avisar.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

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
    if (!canWrite || saving || candado.current || !dirty) return;
    candado.current = true;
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
      candado.current = false;
      setSaving(false);
    }
  }

  const estado: EstadoBarra = saving
    ? { tono: 'guardando', texto: 'Guardando…' }
    : message?.tone === 'error'
      ? { tono: 'error', texto: message.text }
      : dirty
        ? { tono: 'cambios', texto: 'Cambios sin guardar' }
        : message
          ? { tono: 'ok', texto: message.text }
          : { tono: 'limpio', texto: 'Sin cambios por guardar' };

  return (
    <div className={own.pila}>
      {status === 'loading' ? (
        <div className={own.pila} aria-busy="true" aria-label="Cargando artistas">
          <V4Skeleton height={88} radius={16} />
          <V4Skeleton height={88} radius={16} />
        </div>
      ) : null}

      {status === 'error' ? (
        <V4State
          kind="error"
          title="No pudimos cargar los artistas"
          action={
            <V4Button variant="secondary" onClick={() => setNonce((current) => current + 1)}>
              Reintentar
            </V4Button>
          }
        >
          {loadError ?? undefined}
        </V4State>
      ) : null}

      {status === 'ready' && slots.length === 0 && catalog.length === 0 ? (
        <V4State
          title="Tu organización todavía no tiene artistas"
          icon="users"
          action={
            canWrite ? (
              <V4Button as={Link} href="/artistas" variant="secondary">
                Ir a Artistas
              </V4Button>
            ) : null
          }
        >
          {canWrite
            ? 'Da de alta a quien se presenta y vuelve aquí para ponerlo en el cartel.'
            : 'Quien administra tu organización puede dar de alta a los artistas.'}
        </V4State>
      ) : null}

      {status === 'ready' && (slots.length > 0 || catalog.length > 0) ? (
        <>
          <Tarjeta
            titulo="Cartel del evento"
            descripcion="Quién se presenta en este evento. El orden de la lista es el orden en el cartel."
            ancho
          >
            {slots.length === 0 ? (
              <p className={own.vacio}>
                {canWrite
                  ? 'Este evento todavía no tiene artistas. Agrega a quien se presenta.'
                  : 'Este evento todavía no tiene artistas.'}
              </p>
            ) : (
              <ol className={own.cartel} aria-label="Artistas del evento, en orden de cartel">
                {slots.map((slot, index) => {
                  const artist = info.get(slot.artistId) ?? {
                    id: slot.artistId,
                    name: 'Artista',
                    image: null,
                  };
                  return (
                    <li key={slot.artistId} className={own.artista}>
                      <span className={own.posicion} aria-hidden="true">
                        {index + 1}
                      </span>
                      <ArtistThumb
                        id={artist.id}
                        name={artist.name}
                        image={artist.image}
                        size={52}
                      />
                      <div className={own.artistaCuerpo}>
                        <p className={own.artistaNombre}>{artist.name}</p>
                        {canWrite ? (
                          <V4Segmented
                            label={`Papel de ${artist.name}`}
                            value={slot.role}
                            options={ROLE_OPTIONS}
                            onChange={(role) => setRole(index, role)}
                          />
                        ) : (
                          <span className={own.insignia}>{ROLE_LABEL[slot.role]}</span>
                        )}
                      </div>
                      {canWrite ? (
                        <div className={own.artistaAcciones}>
                          <V4Button
                            variant="ghost"
                            size="sm"
                            iconOnly
                            aria-label={`Subir a ${artist.name}`}
                            disabled={index === 0}
                            onClick={() => move(index, -1)}
                          >
                            <V4Icon name="caret-down" size={18} className={own.subir} />
                          </V4Button>
                          <V4Button
                            variant="ghost"
                            size="sm"
                            iconOnly
                            aria-label={`Bajar a ${artist.name}`}
                            disabled={index === slots.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <V4Icon name="caret-down" size={18} />
                          </V4Button>
                          <V4Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Quitar a ${artist.name} del evento`}
                            onClick={() => remove(index)}
                          >
                            <V4Icon name="x" size={16} />
                            Quitar
                          </V4Button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </Tarjeta>

          {canWrite ? (
            <Tarjeta
              titulo="Agregar a la lista"
              descripcion={
                slots.length >= MAX_CAST
                  ? `Un evento puede tener hasta ${MAX_CAST} artistas.`
                  : available.length === 0
                    ? 'Ya agregaste a todos tus artistas.'
                    : 'Elige a quien falta; entra al final del cartel y lo puedes subir o bajar.'
              }
            >
              {available.length > 0 && slots.length < MAX_CAST ? (
                <div className={own.agregar}>
                  <CampoSeleccion
                    etiqueta="Artistas de tu organización"
                    value=""
                    onChange={(event) => add(event.target.value)}
                  >
                    <option value="">
                      {slots.length === 0 ? 'Agregar un artista' : 'Agregar otro artista'}
                    </option>
                    {available.map((artist) => (
                      <option key={artist.id} value={artist.id}>
                        {artist.name}
                      </option>
                    ))}
                  </CampoSeleccion>
                </div>
              ) : null}
              <p className={own.pie}>
                {available.length === 0 ? '' : '¿No encuentras a alguien? '}
                <Link href="/artistas" className={own.enlace}>
                  Dalo de alta en Artistas
                </Link>
              </p>
            </Tarjeta>
          ) : (
            <p className={own.soloLectura}>
              <V4Icon name="lock-simple" size={16} />
              Solo lectura: tu rol puede ver quién se presenta, pero no cambiarlo.
            </p>
          )}

          {canWrite ? (
            <BarraAccion estado={estado}>
              <V4Button variant="primary" onClick={() => void save()} disabled={saving || !dirty}>
                {saving ? 'Guardando…' : 'Guardar artistas'}
              </V4Button>
            </BarraAccion>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
