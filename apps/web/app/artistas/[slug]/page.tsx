import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache, type CSSProperties } from 'react';
import { FollowButton } from '@/components/FollowButton';
import { PaginaArtista, type ArtistaApi } from '@/components/grande/PaginaArtista';
import { SiteHeader } from '@/components/SiteHeader';
import { api } from '@/lib/api';
import { esNoEncontrado } from '@/lib/tienda/errores-api';
import type { EventHit } from '@/components/EventDiscoveryPanel';
import { columnasCss } from '@/lib/columnas';
import { initialsOf } from '@/lib/initials';
import { buildHubMetadata } from '@/lib/seo';
import { getSiteOrigin } from '@/lib/site-url';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { fetchTenantCurrent } from '@/lib/tenant';
import { EventCard, type CardEvent } from '@/components/home/EventCard';
import homeStyles from '@/components/home/home.module.scss';
import { StageArt, TicketState } from '@boletera/ui';
import hub from '../../hub.module.scss';
import styles from '../artistas.module.scss';
import { jsonLdSeguro } from '@/lib/tienda/json-ld';

/** Alineado con Cache-Control de discovery (s-maxage=30). */
export const revalidate = 30;

type ArtistDetail = {
  /** El API todavía no lo manda en la ficha (lo quita a propósito): sin él no se pinta «Seguir». */
  id?: string;
  name: string;
  slug: string;
  bio?: string | null;
  image?: string | null;
  genre?: string | null;
  website?: string | null;
  instagram?: string | null;
  spotify?: string | null;
  events: (EventHit & { artistRole?: 'HEADLINER' | 'SUPPORT' })[];
  truncated?: boolean;
};

/** `null` = el API dijo que no existe; cualquier otro fallo sube a la pantalla de error, que reintenta. */
const loadArtist = cache(async (slug: string): Promise<ArtistDetail | null> => {
  try {
    return await api<ArtistDetail>(`/discovery/artists/${encodeURIComponent(slug)}`);
  } catch (e) {
    if (esNoEncontrado(e)) return null;
    throw e;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tenant = await fetchTenantCurrent();
  const artist = await loadArtist(slug).catch(() => null);
  if (!artist?.name) return { title: `Artista | ${tenant.name}` };
  const dates = artist.events.length;
  return buildHubMetadata({
    title: `${artist.name}: boletos y fechas`,
    description:
      artist.bio?.slice(0, 155) ||
      `${artist.name}${dates ? `: ${dates} ${dates === 1 ? 'fecha' : 'fechas'} con boletos oficiales` : ''} en ${tenant.name}.`,
    path: `/artistas/${slug}`,
    image: artist.image,
  });
}

export default async function ArtistPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const artist = await loadArtist(slug);
  if (!artist) notFound();
  const origin = await getSiteOrigin();

  const links = [
    artist.website ? { href: artist.website, label: 'Sitio oficial' } : null,
    artist.instagram ? { href: artist.instagram, label: 'Instagram' } : null,
    artist.spotify ? { href: artist.spotify, label: 'Spotify' } : null,
  ].filter(Boolean) as { href: string; label: string }[];

  // Datos estructurados: Google une al artista con sus fechas y perfiles.
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'PerformingGroup',
    name: artist.name,
    url: `${origin}/artistas/${artist.slug}`,
    ...(artist.image ? { image: artist.image } : {}),
    ...(artist.genre ? { genre: artist.genre } : {}),
    ...(artist.bio ? { description: artist.bio.slice(0, 500) } : {}),
    ...(links.length ? { sameAs: links.map((l) => l.href) } : {}),
  };

  if (await tiendaGrande()) {
    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdSeguro(jsonLd) }}
        />
        <PaginaArtista artista={artist as unknown as ArtistaApi} />
      </>
    );
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdSeguro(jsonLd) }}
      />
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={hub.page}>
        <nav className={hub.crumb} aria-label="Ruta de navegación">
          <Link href="/">Cartelera</Link>
          <span aria-hidden="true">/</span>
          <Link href="/artistas">Artistas</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{artist.name}</span>
        </nav>

        <header className={styles.profile}>
          <span className={styles.portrait}>
            {artist.image ? (
              // Decorativa: el nombre va en el título.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={artist.image} alt="" decoding="async" />
            ) : (
              <>
                <StageArt seed={artist.slug} fade={false} />
                <span className={styles.initials} aria-hidden="true">
                  {initialsOf(artist.name)}
                </span>
              </>
            )}
          </span>
          <div className={hub.hero}>
            <h1>{artist.name}</h1>
            {artist.genre ? <p>{artist.genre}</p> : null}
            {artist.id ? (
              <FollowButton kind="ARTIST" targetId={artist.id} name={artist.name} />
            ) : null}
          </div>
        </header>

        {artist.bio || links.length ? (
          <section className={hub.metaBlock} aria-label={`Sobre ${artist.name}`}>
            {artist.bio
              ? artist.bio.split(/\n{2,}/).map((p, i) => <p key={i}>{p.trim()}</p>)
              : null}
            {links.length ? (
              <p className={styles.links}>
                {links.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 ? ' · ' : ''}
                    <a href={l.href} target="_blank" rel="noreferrer">
                      {l.label}
                      <span className="sr-only"> (se abre en una pestaña nueva)</span>
                    </a>
                  </span>
                ))}
              </p>
            ) : null}
          </section>
        ) : null}

        <h2 className={hub.sectionTitle}>Próximas fechas</h2>
        {artist.events.length === 0 ? (
          <TicketState
            kind="empty"
            title="Sin fechas anunciadas"
            body={`${artist.name} no tiene funciones a la venta por ahora.`}
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : (
          <>
            <ul
              className={homeStyles.grid}
              style={columnasCss(artist.events.length, 3, 5) as CSSProperties}
            >
              {artist.events.map((e) => (
                <li key={e.id}>
                  <EventCard event={e as CardEvent} />
                </li>
              ))}
            </ul>
            {artist.truncated ? (
              <p className={styles.note}>
                Se muestran las primeras 100 fechas. Busca la ciudad en la cartelera para ver más.
              </p>
            ) : null}
          </>
        )}
      </main>
    </>
  );
}
