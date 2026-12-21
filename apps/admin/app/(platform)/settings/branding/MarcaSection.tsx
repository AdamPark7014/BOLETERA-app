'use client';

import { NoAccess } from '@/app/(platform)/events/_ticket/NoAccess';
import { useEffect, useState } from 'react';
import { Field, ParameterCard, TicketButton } from '@boletera/ui';
import { adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { actionMessage } from '@/lib/user-message';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../../events/_shared/api-state';
import { Param } from '../../events/_ticket/controls';
import styles from '../../events/_ticket/frame.module.scss';
import { asRecord, readString } from '../../events/_ticket/read';
import { toPayload, validateBrandingDraft, type FieldErrors } from './branding-utils';

type Slide = { url: string; label: string; alt: string };
type Card = { title: string; subtitle: string; href: string; image: string };
type City = { city: string; url: string };

type Content = {
  heroSlides: Slide[];
  curatedCards: Card[];
  cityImages: City[];
  heroHeadline: string;
  heroSubcopy: string;
  /** WhatsApp de atención; el API lo deja en dígitos con lada (52…). */
  supportWhatsapp: string;
};

type Theme = {
  saved: boolean;
  primaryColor: string;
  secondaryColor: string | null;
  logoUrl: string;
  faviconUrl: string | null;
  customDomain: string | null;
  subdomain: string;
};

function text(value: string | null | undefined): string {
  return value && value.trim() ? value : '—';
}

function readTheme(payload: unknown): Theme {
  const row = asRecord(payload);
  const saved = Boolean(readString(row.id));
  return {
    saved,
    primaryColor: readString(row.primaryColor) ?? '#171717',
    secondaryColor: readString(row.secondaryColor),
    logoUrl: readString(row.logoUrl) ?? '',
    faviconUrl: readString(row.faviconUrl),
    customDomain: readString(row.customDomain),
    subdomain: saved ? (readString(row.subdomain) ?? '') : '',
  };
}

function readSlide(raw: unknown): Slide | null {
  const row = asRecord(raw);
  const url = readString(row.url);
  if (!url) return null;
  return { url, label: readString(row.label) ?? '', alt: readString(row.alt) ?? '' };
}

function readCard(raw: unknown): Card | null {
  const row = asRecord(raw);
  const title = readString(row.title);
  if (!title) return null;
  return {
    title,
    subtitle: readString(row.subtitle) ?? '',
    href: readString(row.href) ?? '',
    image: readString(row.image) ?? '',
  };
}

function readContent(payload: unknown): Content {
  const row = asRecord(payload);
  const slides = Array.isArray(row.heroSlides)
    ? row.heroSlides.flatMap((item) => {
        const slide = readSlide(item);
        return slide ? [slide] : [];
      })
    : [];
  const cards = Array.isArray(row.curatedCards)
    ? row.curatedCards.flatMap((item) => {
        const card = readCard(item);
        return card ? [card] : [];
      })
    : [];
  const cities = asRecord(row.cityImages);
  return {
    heroSlides: slides,
    curatedCards: cards,
    cityImages: Object.entries(cities).flatMap(([city, url]) => {
      const value = readString(url);
      return value ? [{ city, url: value }] : [];
    }),
    heroHeadline: readString(row.heroHeadline) ?? '',
    heroSubcopy: readString(row.heroSubcopy) ?? '',
    supportWhatsapp: readString(row.supportWhatsapp) ?? '',
  };
}

/** Lo que el comprador verá: «+52 222 123 4567». */
function whatsappLabel(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 12 && clean.startsWith('52')) {
    return `+52 ${clean.slice(2, 5)} ${clean.slice(5, 8)} ${clean.slice(8)}`;
  }
  return clean ? `+${clean}` : '—';
}

function contentBody(content: Content): Record<string, unknown> {
  return {
    heroSlides: content.heroSlides,
    curatedCards: content.curatedCards,
    cityImages: Object.fromEntries(content.cityImages.map((item) => [item.city, item.url])),
    ...(content.heroHeadline.trim() ? { heroHeadline: content.heroHeadline.trim() } : {}),
    ...(content.heroSubcopy.trim() ? { heroSubcopy: content.heroSubcopy.trim() } : {}),
    ...(content.supportWhatsapp.trim() ? { supportWhatsapp: content.supportWhatsapp.trim() } : {}),
  };
}

function failMessage(cause: unknown): string {
  return actionMessage(cause, 'No se guardó. Revisa la conexión.');
}

/**
 * «Marca» (colores, logo, subdominio) y «Contenido del sitio» (portada, tarjetas, WhatsApp) comparten
 * carga y guardado, pero cada pantalla muestra y guarda solo lo suyo: antes las dos enseñaban el mismo formulario.
 */
export function MarcaBody({
  title = 'Marca',
  part = 'marca',
}: {
  title?: string;
  part?: 'marca' | 'contenido';
}) {
  const showTheme = part === 'marca';
  const showContent = part === 'contenido';
  const session = useSession();
  const [theme, setTheme] = useState<Theme | null>(null);
  const [color, setColor] = useState('#171717');
  const [logo, setLogo] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [content, setContent] = useState<Content | null>(null);
  const [baseline, setBaseline] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [nonce, setNonce] = useState(0);
  const token = session.token;
  const canEdit = hasCapability(session.role, 'settings.branding');

  useEffect(() => {
    if (!token || !canEdit) {
      if (session.status !== 'loading') setLoading(false);
      return;
    }
    let alive = true;
    setError(null);
    Promise.all([
      adminApi<unknown>('/admin/branding', token),
      adminApi<unknown>('/admin/site-content', token),
    ])
      .then(([branding, site]) => {
        if (!alive) return;
        const nextTheme = readTheme(branding);
        const nextContent = readContent(site);
        setTheme(nextTheme);
        setColor(nextTheme.primaryColor);
        setLogo(nextTheme.logoUrl);
        setSubdomain(nextTheme.subdomain);
        setContent(nextContent);
        setBaseline(JSON.stringify(contentBody(nextContent)));
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(cause);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token, canEdit, session.status, nonce]);

  const themeDirty =
    showTheme &&
    theme != null &&
    (color !== theme.primaryColor || logo !== theme.logoUrl || subdomain !== theme.subdomain);
  const contentDirty =
    showContent && content != null && JSON.stringify(contentBody(content)) !== baseline;
  const dirty = themeDirty || contentDirty;

  async function save() {
    if (!token || !dirty || saving) return;
    // Se revisa aquí antes de molestar al servidor: el error sale junto al campo y en español.
    const draft = { primaryColor: color, subdomain, logoUrl: logo };
    if (themeDirty) {
      const problems = validateBrandingDraft(draft);
      if (Object.keys(problems).length > 0) {
        setFieldErrors(problems);
        return;
      }
    }
    setFieldErrors({});
    setSaving(true);
    setActionError(null);
    const lines: string[] = [];
    try {
      if (themeDirty && theme) {
        const clean = toPayload(draft);
        const body: Record<string, string> = {};
        if (color !== theme.primaryColor) body.primaryColor = clean.primaryColor ?? color.trim();
        if (logo !== theme.logoUrl) body.logoUrl = clean.logoUrl ?? '';
        if (subdomain !== theme.subdomain) body.subdomain = clean.subdomain ?? subdomain.trim();
        await adminApi('/admin/branding', token, { method: 'POST', body: JSON.stringify(body) });
        lines.push('Marca actualizada');
      }
      if (contentDirty && content) {
        await adminApi('/admin/site-content', token, {
          method: 'POST',
          body: JSON.stringify({ siteContent: contentBody(content) }),
        });
        lines.push('Contenido actualizado');
      }
      setNotice(lines.join(' · '));
      setNonce((current) => current + 1);
    } catch (cause) {
      setActionError(failMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!canEdit && session.status !== 'loading') {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>{title}</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir marca"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }
  if (loading || !theme || !content) return <p className={styles.quiet}>Cargando marca.</p>;

  return (
    <section>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>{title}</h1>
      </header>
      <div className={styles.stack}>
        {showTheme ? (
          <>
            <Param name="Color primario">
              <ParameterCard
                name="Color primario"
                value={color || '—'}
                valueStyle="mono"
                effect="Color de tus páginas de venta."
              >
                <Field
                  label="Color primario"
                  value={color}
                  error={fieldErrors.primaryColor}
                  onChange={(event) => {
                    setColor(event.target.value);
                    setFieldErrors((current) => ({ ...current, primaryColor: undefined }));
                    setNotice(null);
                  }}
                />
              </ParameterCard>
            </Param>
            <Param name="Color secundario">
              <ParameterCard
                name="Color secundario"
                value={text(theme.secondaryColor)}
                valueStyle="mono"
                effect="No se edita desde aquí."
              />
            </Param>
            <Param name="Logo">
              <ParameterCard
                name="Logo"
                value={logo || 'Sin imagen'}
                effect="Dirección web de la imagen del logo."
              >
                <Field
                  label="Logo"
                  value={logo}
                  error={fieldErrors.logoUrl}
                  onChange={(event) => {
                    setLogo(event.target.value);
                    setFieldErrors((current) => ({ ...current, logoUrl: undefined }));
                    setNotice(null);
                  }}
                />
              </ParameterCard>
            </Param>
            <Param name="Favicon">
              <ParameterCard
                name="Favicon"
                value={text(theme.faviconUrl)}
                effect="No se edita desde aquí."
              />
            </Param>
            <Param name="Dominio propio">
              <ParameterCard
                name="Dominio propio"
                value={text(theme.customDomain)}
                effect="Lo conecta Black Ticket: escríbenos para usar tu dominio."
              />
            </Param>
            <Param name="Subdominio">
              <ParameterCard
                name="Subdominio"
                value={subdomain || '—'}
                valueStyle="mono"
                effect="Subdominio de la cartelera."
              >
                <Field
                  label="Subdominio"
                  value={subdomain}
                  error={fieldErrors.subdomain}
                  onChange={(event) => {
                    setSubdomain(event.target.value);
                    setFieldErrors((current) => ({ ...current, subdomain: undefined }));
                    setNotice(null);
                  }}
                />
              </ParameterCard>
            </Param>
          </>
        ) : null}
        {showContent ? (
          <>
            <Param name="Titular">
              <ParameterCard
                name="Titular"
                value={content.heroHeadline || '—'}
                effect="Titular de la portada."
              >
                <Field
                  label="Titular"
                  value={content.heroHeadline}
                  onChange={(event) =>
                    setContent(
                      (current) => current && { ...current, heroHeadline: event.target.value }
                    )
                  }
                />
              </ParameterCard>
            </Param>
            <Param name="Subtítulo">
              <ParameterCard
                name="Subtítulo"
                value={content.heroSubcopy || '—'}
                effect="Texto bajo el titular de la portada."
              >
                <Field
                  label="Subtítulo"
                  value={content.heroSubcopy}
                  onChange={(event) =>
                    setContent(
                      (current) => current && { ...current, heroSubcopy: event.target.value }
                    )
                  }
                />
              </ParameterCard>
            </Param>
            <Param name="WhatsApp de atención">
              <ParameterCard
                name="WhatsApp de atención"
                value={whatsappLabel(content.supportWhatsapp)}
                effect="Botón «Dudas por WhatsApp» en cada evento, en la web y en la app. Vacío = sin botón."
              >
                <Field
                  label="WhatsApp de atención"
                  type="tel"
                  inputMode="tel"
                  placeholder="222 123 4567"
                  value={content.supportWhatsapp}
                  onChange={(event) =>
                    setContent(
                      (current) => current && { ...current, supportWhatsapp: event.target.value }
                    )
                  }
                />
              </ParameterCard>
            </Param>
            {content.heroSlides.map((slide, index) => (
              <HeroFields
                key={`hero-${index}`}
                slide={slide}
                position={index + 1}
                onChange={(next) =>
                  setContent((current) => {
                    if (!current) return current;
                    const heroSlides = current.heroSlides.slice();
                    heroSlides[index] = next;
                    return { ...current, heroSlides };
                  })
                }
              />
            ))}
            {content.curatedCards.map((card, index) => (
              <CardFields
                key={`card-${index}`}
                card={card}
                position={index + 1}
                onChange={(next) =>
                  setContent((current) => {
                    if (!current) return current;
                    const curatedCards = current.curatedCards.slice();
                    curatedCards[index] = next;
                    return { ...current, curatedCards };
                  })
                }
              />
            ))}
            {content.cityImages.map((city) => (
              <Param key={city.city} name={`Foto por ciudad ${city.city}`}>
                <ParameterCard name="Foto por ciudad" value={city.url} effect={city.city}>
                  <Field
                    label={`Foto de ${city.city}`}
                    value={city.url}
                    onChange={(event) =>
                      setContent((current) => {
                        if (!current) return current;
                        return {
                          ...current,
                          cityImages: current.cityImages.map((item) =>
                            item.city === city.city ? { ...item, url: event.target.value } : item
                          ),
                        };
                      })
                    }
                  />
                </ParameterCard>
              </Param>
            ))}
          </>
        ) : null}
      </div>
      {actionError ? (
        <p className={styles.danger} role="alert">
          {actionError}
        </p>
      ) : null}
      <div className={styles.saveBar} data-dirty={dirty ? 'true' : 'false'}>
        <p className={styles.quiet} aria-live="polite">
          {dirty ? 'Sin guardar' : (notice ?? '')}
        </p>
        <TicketButton disabled={!dirty || saving} onClick={() => void save()}>
          Guardar cambios
        </TicketButton>
      </div>
    </section>
  );
}

function HeroFields({
  slide,
  position,
  onChange,
}: {
  slide: Slide;
  position: number;
  onChange: (next: Slide) => void;
}) {
  const fields: { key: keyof Slide; label: string }[] = [
    { key: 'url', label: `Imagen ${position}: enlace` },
    { key: 'label', label: `Imagen ${position}: etiqueta` },
    { key: 'alt', label: `Imagen ${position}: descripción` },
  ];
  return (
    <>
      {fields.map(({ key, label }) => (
        <Param key={key} name={label}>
          <ParameterCard name={label} value={slide[key] || '—'}>
            <Field
              label={label}
              value={slide[key]}
              onChange={(event) => onChange({ ...slide, [key]: event.target.value })}
            />
          </ParameterCard>
        </Param>
      ))}
    </>
  );
}

function CardFields({
  card,
  position,
  onChange,
}: {
  card: Card;
  position: number;
  onChange: (next: Card) => void;
}) {
  const fields: { key: keyof Card; label: string; empty?: string }[] = [
    { key: 'title', label: `Tarjeta ${position}: título` },
    { key: 'subtitle', label: `Tarjeta ${position}: subtítulo` },
    { key: 'href', label: `Tarjeta ${position}: enlace` },
    { key: 'image', label: `Tarjeta ${position}: imagen`, empty: 'Sin imagen' },
  ];
  return (
    <>
      {fields.map(({ key, label, empty }) => (
        <Param key={key} name={label}>
          <ParameterCard name={label} value={card[key] || empty || '—'}>
            <Field
              label={label}
              value={card[key]}
              onChange={(event) => onChange({ ...card, [key]: event.target.value })}
            />
          </ParameterCard>
        </Param>
      ))}
    </>
  );
}
