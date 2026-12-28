'use client';

import { Suspense, useEffect, useId, useState } from 'react';
import { Field, TicketButton, TicketState } from '@boletera/ui';
import { ArtistThumb } from '@/components/ArtistThumb';
import { adminApi } from '@/lib/api';
import {
  ARTIST_LIMITS,
  artistEventsLine,
  artistFieldForMessage,
  artistPayload,
  artistToDraft,
  emptyArtistDraft,
  listArtists,
  validateArtistDraft,
  type Artist,
  type ArtistDraft,
  type ArtistDraftKey,
} from '@/lib/artists';
import { posterToBase64 } from '@/lib/event-ai-api';
import { hasCapability } from '@/lib/permissions';
import { actionMessage } from '@/lib/user-message';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { TextAreaField } from '../events/_ticket/fields';
import { NoAccess } from '../events/_ticket/NoAccess';
import { usePanelNuevo } from '../../sistema/_panel/contexto';
import styles from '../events/_ticket/frame.module.scss';
import own from './artistas.module.scss';

type FormState = { mode: 'new' } | { mode: 'edit'; id: string };
type DraftErrors = Partial<Record<ArtistDraftKey, string>>;

/** Orden en que se pintan los campos: el primero con problema recibe el foco. */
const FIELD_ORDER: ArtistDraftKey[] = [
  'name',
  'genre',
  'image',
  'bio',
  'website',
  'instagram',
  'spotify',
];

const SAVE_FAILED = 'No se guardó. Revisa tu conexión e intenta de nuevo.';

export default function ArtistasPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ArtistasBody />
      </AdminFrame>
    </Suspense>
  );
}

function ArtistasBody() {
  const nuevo = usePanelNuevo();
  const session = useSession();
  const token = session.token;
  const canSee = hasCapability(session.role, 'artists.view');
  const canManage = hasCapability(session.role, 'artists.manage');

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [artists, setArtists] = useState<Artist[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);

  const [form, setForm] = useState<FormState | null>(null);
  const [draft, setDraft] = useState<ArtistDraft>(emptyArtistDraft);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // La búsqueda espera un instante a que termines de escribir.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!token || !canSee) return;
    let alive = true;
    setBusy(true);
    listArtists(token, query)
      .then((list) => {
        if (!alive) return;
        setArtists(Array.isArray(list) ? list : []);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause);
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [token, canSee, query, nonce]);

  function focusField(key: ArtistDraftKey) {
    window.setTimeout(() => document.getElementById(`artista-${key}`)?.focus(), 0);
  }

  function openNew() {
    setForm({ mode: 'new' });
    setDraft(emptyArtistDraft());
    setErrors({});
    setFormError(null);
    setConfirmId(null);
    setNotice(null);
    focusField('name');
  }

  function openEdit(artist: Artist) {
    setForm({ mode: 'edit', id: artist.id });
    setDraft(artistToDraft(artist));
    setErrors({});
    setFormError(null);
    setConfirmId(null);
    setNotice(null);
    focusField('name');
  }

  function closeForm() {
    setForm(null);
    setErrors({});
    setFormError(null);
  }

  function setField(key: ArtistDraftKey, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
  }

  async function submit() {
    if (!token || !canManage || !form || saving) return;
    const found = validateArtistDraft(draft);
    setErrors(found);
    const first = FIELD_ORDER.find((key) => found[key]);
    if (first) {
      focusField(first);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (form.mode === 'new') {
        await adminApi('/artists', token, {
          method: 'POST',
          body: JSON.stringify(artistPayload(draft, 'create')),
        });
        // Si había una búsqueda activa, el artista nuevo podría quedar fuera de la lista.
        setSearch('');
        setQuery('');
        setNotice(`${draft.name.trim()} ya está en tu lista.`);
      } else {
        await adminApi(`/artists/${form.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(artistPayload(draft, 'edit')),
        });
        setNotice('Cambios guardados.');
      }
      closeForm();
      setNonce((current) => current + 1);
    } catch (cause) {
      const text = actionMessage(cause, SAVE_FAILED);
      const field = artistFieldForMessage(text);
      if (field) {
        setErrors({ [field]: text });
        focusField(field);
      } else {
        setFormError(text);
      }
    } finally {
      setSaving(false);
    }
  }

  async function remove(artist: Artist) {
    if (!token || !canManage || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await adminApi(`/artists/${artist.id}`, token, { method: 'DELETE' });
      setConfirmId(null);
      setNotice(`${artist.name} se borró.`);
      setNonce((current) => current + 1);
    } catch (cause) {
      setDeleteError(
        actionMessage(cause, 'No se pudo borrar. Revisa tu conexión e intenta de nuevo.')
      );
    } finally {
      setDeleting(false);
    }
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status !== 'loading' && !canSee) {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Artistas</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir los artistas"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }
  if (!token || artists === null) {
    return (
      <div className={styles.stack} aria-busy="true" aria-label="Cargando artistas">
        <div className={styles.skeleton} style={{ height: 48, maxWidth: 320 }} />
        <div className={styles.skeleton} style={{ height: 112 }} />
        <div className={styles.skeleton} style={{ height: 112 }} />
      </div>
    );
  }

  const searching = query !== '';
  const emptyOrg = artists.length === 0 && !searching;
  const noMatches = artists.length === 0 && searching;
  const newOpen = form?.mode === 'new';

  return (
    <section className={styles.page}>
      <header className={`${styles.pageHead} ${own.head}`}>
        <div className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Artistas</h1>
          <p className={styles.quiet}>
            {nuevo
              ? 'Cada artista tiene su página pública con todas sus fechas.'
              : 'Quién se presenta en tus eventos. Cada artista tiene su propia página pública con todas sus fechas.'}
          </p>
        </div>
        {canManage && !newOpen ? (
          <TicketButton onClick={openNew}>Nuevo artista</TicketButton>
        ) : null}
      </header>

      <p className={`${styles.quiet} ${own.status}`} role="status" aria-live="polite">
        {notice ?? ''}
      </p>

      {newOpen ? (
        <div className={styles.panel}>
          <ArtistForm
            title="Nuevo artista"
            submitLabel="Guardar artista"
            draft={draft}
            errors={errors}
            formError={formError}
            saving={saving}
            onChange={setField}
            onSubmit={() => void submit()}
            onCancel={closeForm}
          />
        </div>
      ) : null}

      {!emptyOrg || newOpen ? null : (
        <TicketState
          kind="empty"
          align="start"
          title="Todavía no hay artistas"
          body={
            canManage
              ? 'Da de alta a quien se presenta en tus eventos. Tendrá su propia página pública.'
              : 'Quien administra tu organización puede dar de alta a los artistas.'
          }
          action={
            canManage ? <TicketButton onClick={openNew}>Dar de alta un artista</TicketButton> : null
          }
        />
      )}

      {emptyOrg ? null : (
        <div className={own.search}>
          <Field
            kind="search"
            label="Buscar artista"
            placeholder="Buscar artista"
            value={search}
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}

      {noMatches ? (
        <TicketState
          kind="empty"
          align="start"
          title={`No hay artistas que se llamen «${query}»`}
          body="Revisa cómo está escrito o quita la búsqueda."
          action={
            <TicketButton
              variant="secondary"
              onClick={() => {
                setSearch('');
                setQuery('');
              }}
            >
              Quitar la búsqueda
            </TicketButton>
          }
        />
      ) : null}

      {artists.length > 0 ? (
        <ul className={own.list} aria-label="Artistas" aria-busy={busy}>
          {artists.map((artist) => {
            if (form?.mode === 'edit' && form.id === artist.id) {
              return (
                <li key={artist.id} className={own.itemForm}>
                  <div className={styles.panel}>
                    <ArtistForm
                      title={`Editar a ${artist.name}`}
                      submitLabel="Guardar cambios"
                      draft={draft}
                      errors={errors}
                      formError={formError}
                      saving={saving}
                      onChange={setField}
                      onSubmit={() => void submit()}
                      onCancel={closeForm}
                      onDelete={
                        canManage
                          ? () => {
                              closeForm();
                              setConfirmId(artist.id);
                              setDeleteError(null);
                              setNotice(null);
                            }
                          : undefined
                      }
                    />
                  </div>
                </li>
              );
            }
            return (
              <li key={artist.id} className={own.item}>
                <ArtistThumb
                  id={artist.id}
                  name={artist.name}
                  image={artist.image}
                  size={nuevo ? 128 : undefined}
                />
                <div className={own.main}>
                  <div className={own.nameRow}>
                    <p className={own.name}>{artist.name}</p>
                    {artist.genre ? <span className={own.genre}>{artist.genre}</span> : null}
                  </div>
                  <p className={own.meta}>
                    {/* Teléfono: el género va en esta línea para que todas las filas midan igual. */}
                    {artist.genre ? (
                      <span className={own.genreInline}>{artist.genre}&nbsp;· </span>
                    ) : null}
                    {artistEventsLine(artist)}
                  </p>
                  {artist.bio ? <p className={own.bio}>{artist.bio}</p> : null}
                  <p className={`${own.meta} ${own.slugLine}`}>
                    Página pública: <span className={own.mono}>/artistas/{artist.slug}</span>
                  </p>
                  <ArtistLinks artist={artist} />
                </div>
                {canManage ? (
                  <div className={own.actions}>
                    <TicketButton
                      variant="secondary"
                      className={own.editButton}
                      aria-label={`Editar a ${artist.name}`}
                      onClick={() => openEdit(artist)}
                    >
                      Editar
                    </TicketButton>
                    <TicketButton
                      variant="ghost"
                      className={own.deleteButton}
                      aria-label={`Borrar a ${artist.name}`}
                      onClick={() => {
                        setConfirmId(artist.id);
                        setDeleteError(null);
                        setNotice(null);
                      }}
                    >
                      Borrar
                    </TicketButton>
                  </div>
                ) : null}
                {canManage && confirmId === artist.id ? (
                  <div className={own.confirm} role="group" aria-label={`Borrar a ${artist.name}`}>
                    <p className={styles.rowTitle}>¿Borrar a {artist.name}?</p>
                    <p className={styles.quiet}>
                      Solo se puede borrar a un artista que no esté en ningún evento. Su página
                      pública dejará de existir.
                    </p>
                    {deleteError ? (
                      <p className={styles.danger} role="alert">
                        {deleteError}
                      </p>
                    ) : null}
                    <div className={own.confirmActions}>
                      <TicketButton
                        variant="danger"
                        disabled={deleting}
                        onClick={() => void remove(artist)}
                      >
                        {deleting ? 'Borrando…' : 'Sí, borrar'}
                      </TicketButton>
                      <TicketButton
                        variant="ghost"
                        disabled={deleting}
                        onClick={() => {
                          setConfirmId(null);
                          setDeleteError(null);
                        }}
                      >
                        Cancelar
                      </TicketButton>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {!canManage ? (
        <p className={styles.tertiary}>
          Solo lectura: tu rol puede ver a los artistas, pero no cambiarlos.
        </p>
      ) : null}
    </section>
  );
}

/** Enlaces del artista. Solo se vuelven enlace los que empiezan con http o https. */
function ArtistLinks({ artist }: { artist: Artist }) {
  const items = [
    { label: 'Sitio web', href: artist.website },
    { label: 'Instagram', href: artist.instagram },
    { label: 'Spotify', href: artist.spotify },
  ].filter((item): item is { label: string; href: string } =>
    Boolean(item.href && /^https?:\/\//i.test(item.href))
  );
  if (items.length === 0) return null;
  return (
    <div className={own.links}>
      {items.map((item) => (
        <a
          key={item.label}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          className={own.link}
        >
          {item.label}
        </a>
      ))}
    </div>
  );
}

/** Elegir la foto del teléfono o la computadora: se sube y su dirección queda en el campo. */
function SubirFoto({ onLista }: { onLista: (url: string) => void }) {
  const { token } = useSession();
  const id = useId();
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function subir(archivo: File) {
    if (!token || subiendo) return;
    setSubiendo(true);
    setError(null);
    try {
      const { data, mediaType } = await posterToBase64(archivo);
      const { url } = await adminApi<{ url: string }>('/admin/media/images', token, {
        method: 'POST',
        body: JSON.stringify({ use: 'artista', mediaType, data }),
      });
      onLista(url);
    } catch (causa) {
      setError(actionMessage(causa, 'No se subió la foto. Prueba con otra, en JPG o PNG.'));
    } finally {
      setSubiendo(false);
    }
  }
  return (
    <div className={own.subir}>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={subiendo}
        onChange={(e) => {
          const archivo = e.target.files?.[0];
          e.target.value = '';
          if (archivo) void subir(archivo);
        }}
      />
      <label htmlFor={id}>{subiendo ? 'Subiendo la foto' : 'Subir foto'}</label>
      {error ? (
        <p className={styles.danger} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ImagePreview({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return <p className={styles.danger}>No pudimos abrir esa foto. Revisa el enlace.</p>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt="Vista previa de la foto"
      className={own.previewImg}
      onError={() => setBroken(true)}
    />
  );
}

function ArtistForm({
  title,
  submitLabel,
  draft,
  errors,
  formError,
  saving,
  onChange,
  onSubmit,
  onCancel,
  onDelete,
}: {
  title: string;
  submitLabel: string;
  draft: ArtistDraft;
  errors: DraftErrors;
  formError: string | null;
  saving: boolean;
  onChange: (key: ArtistDraftKey, value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  /** Borrar desde la ficha: en el teléfono es el único lugar (la acción destructiva no va junto a «Editar»). */
  onDelete?: () => void;
}) {
  // La vista previa se actualiza al salir del campo, no con cada letra que se teclea.
  const [previewUrl, setPreviewUrl] = useState(() => draft.image.trim());
  const nuevo = usePanelNuevo();
  const showPreview = /^(https?:\/\/|\/(?!\/))/i.test(previewUrl) && !errors.image;
  return (
    <form
      className={own.form}
      noValidate
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h2 className={styles.panelTitle}>{title}</h2>
      <div className={own.formGrid}>
        <Field
          id="artista-name"
          label="Nombre"
          value={draft.name}
          maxLength={ARTIST_LIMITS.nameMax}
          autoComplete="off"
          error={errors.name}
          onChange={(event) => onChange('name', event.target.value)}
        />
        <Field
          id="artista-genre"
          label="Género"
          hint="Por ejemplo: rock, banda, comedia."
          value={draft.genre}
          maxLength={ARTIST_LIMITS.genreMax}
          autoComplete="off"
          error={errors.genre}
          onChange={(event) => onChange('genre', event.target.value)}
        />
        <div className={`${own.full} ${own.preview}`}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Field
              id="artista-image"
              label={nuevo ? 'Foto' : 'Foto (enlace)'}
              hint={
                nuevo
                  ? 'Súbela desde tu equipo o pega un enlace. Se verá en su página pública.'
                  : 'Pega el enlace de una foto. Se verá en su página pública.'
              }
              placeholder="https://"
              inputMode="url"
              autoComplete="off"
              value={draft.image}
              error={errors.image}
              onChange={(event) => onChange('image', event.target.value)}
              onBlur={() => setPreviewUrl(draft.image.trim())}
            />
            {nuevo ? (
              <SubirFoto
                onLista={(url) => {
                  onChange('image', url);
                  setPreviewUrl(url);
                }}
              />
            ) : null}
          </div>
          {showPreview ? <ImagePreview key={previewUrl} url={previewUrl} /> : null}
        </div>
        <div className={own.full}>
          <TextAreaField
            id="artista-bio"
            label="Biografía"
            hint={`${draft.bio.length.toLocaleString('es-MX')} de ${ARTIST_LIMITS.bioMax.toLocaleString('es-MX')} caracteres`}
            value={draft.bio}
            maxLength={ARTIST_LIMITS.bioMax}
            error={errors.bio}
            onChange={(next) => onChange('bio', next)}
          />
        </div>
        <Field
          id="artista-website"
          label="Sitio web"
          placeholder="https://"
          inputMode="url"
          autoComplete="off"
          value={draft.website}
          error={errors.website}
          onChange={(event) => onChange('website', event.target.value)}
        />
        <Field
          id="artista-instagram"
          label="Instagram"
          hint="Escribe @usuario o pega el enlace de su perfil."
          placeholder="@usuario"
          autoComplete="off"
          value={draft.instagram}
          error={errors.instagram}
          onChange={(event) => onChange('instagram', event.target.value)}
        />
        <Field
          id="artista-spotify"
          label="Spotify"
          placeholder="https://open.spotify.com/"
          inputMode="url"
          autoComplete="off"
          value={draft.spotify}
          error={errors.spotify}
          onChange={(event) => onChange('spotify', event.target.value)}
        />
      </div>
      {formError ? (
        <p className={styles.danger} role="alert">
          {formError}
        </p>
      ) : null}
      <div className={own.formActions}>
        <TicketButton type="submit" disabled={saving}>
          {saving ? 'Guardando…' : submitLabel}
        </TicketButton>
        <TicketButton variant="ghost" disabled={saving} onClick={onCancel}>
          Cancelar
        </TicketButton>
        {onDelete ? (
          <TicketButton
            variant="ghost"
            className={own.formDelete}
            disabled={saving}
            onClick={onDelete}
          >
            Borrar artista
          </TicketButton>
        ) : null}
      </div>
    </form>
  );
}
