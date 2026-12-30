import type { Metadata } from 'next';
import Link from 'next/link';
import { IndiceArtistas } from '@/components/grande/PaginaIndices';
import type { CardEvent } from '@/components/home/EventCard';
import { ProximosEventos } from '@/components/home/ProximosEventos';
import { SiteHeader } from '@/components/SiteHeader';
import { api } from '@/lib/api';
import { shortWhen } from '@/lib/event-display';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { initialsOf } from '@/lib/initials';
import { buildHubMetadata } from '@/lib/seo';
import { fetchTenantCurrent } from '@/lib/tenant';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { StageArt, TicketState } from '@boletera/ui';
import hub from '../hub.module.scss';

/** Alineado con Cache-Control de discovery (s-maxage=30). */
export const revalidate = 30;

type ArtistHit = {
  name: string;
  slug: string;
  image?: string | null;
  genre?: string | null;
  upcomingCount: number;
  nextDate?: string | null;
  /** Zona IANA del evento de `nextDate`, si la API la manda; sin ella, la hora de México. */
  nextDateTimezone?: string | null;
  cities: string[];
};

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: 'Artistas',
    description: `Artistas con fechas a la venta en ${tenant.name}.`,
    path: '/artistas',
  });
}

/** Dos ciudades y cuántas más: la lista completa se salía del renglón en el teléfono. */
function ciudadesEnCorto(ciudades: string[]): string {
  const resto = ciudades.length - 2;
  return resto > 1 ? `${ciudades.slice(0, 2).join(', ')} y ${resto} más` : ciudades.join(', ');
}

export default async function ArtistsPage({
  searchParams,
}: {
  searchParams: Promise<{ genero?: string | string[]; q?: string | string[] }>;
}) {
  if (await tiendaGrande()) {
    const { genero, q } = await searchParams;
    return (
      <IndiceArtistas
        genero={Array.isArray(genero) ? genero[0] : genero}
        q={Array.isArray(q) ? q[0] : q}
      />
    );
  }
  let artists: ArtistHit[] = [];
  let failed = false;
  try {
    artists = await api<ArtistHit[]>('/discovery/artists?limit=200');
  } catch {
    failed = true;
  }
  const eventos =
    !failed && artists.length === 0
      ? await api<CardEvent[]>('/discovery/events?limit=20').catch(() => [])
      : [];

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={hub.page}>
        <nav className={hub.crumb} aria-label="Ruta de navegación">
          <Link href="/">Inicio</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Artistas</span>
        </nav>
        <header className={hub.hero}>
          <h1>Artistas</h1>
          <p>Todas sus fechas con boletos oficiales.</p>
        </header>

        {failed ? (
          <TicketState
            kind="error"
            title="No pudimos cargar los artistas"
            body="Es un problema temporal de nuestro lado. Vuelve a intentarlo en unos minutos."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : artists.length === 0 ? (
          <TicketState
            kind="empty"
            title="Aún no hay artistas con fechas"
            icon={
              // eslint-disable-next-line @next/next/no-img-element -- webp ya optimizado
              <img
                src="/iconos-v5/musica-oscuro-192.webp"
                alt=""
                width={96}
                height={96}
                decoding="async"
              />
            }
            body="Cuando un evento anuncie a sus artistas, aparecerán aquí."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : (
          <ul className={hub.venueGrid}>
            {artists.map((a) => (
              <li key={a.slug}>
                <Link href={`/artistas/${a.slug}`} className={hub.venueTile}>
                  <div className={hub.art}>
                    {a.image ? (
                      /* Decorativa: el nombre va en texto debajo. */
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.image} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <>
                        <StageArt seed={a.slug} fade={false} />
                        <span className={hub.mono} aria-hidden="true">
                          {initialsOf(a.name)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className={hub.body}>
                    <strong>{a.name}</strong>
                    {/* Dos renglones fijos en vez de uno que se partía a media fecha (revisión r14). */}
                    <span>
                      {a.upcomingCount} {a.upcomingCount === 1 ? 'fecha' : 'fechas'}
                      {a.cities.length ? ` · ${ciudadesEnCorto(a.cities)}` : ''}
                    </span>
                    {a.nextDate ? (
                      <span>
                        Próxima: {shortWhen(a.nextDate, a.nextDateTimezone)}
                        {notaDeHora({ timezone: a.nextDateTimezone })
                          ? ` · ${notaDeHora({ timezone: a.nextDateTimezone })}`
                          : ''}
                      </span>
                    ) : null}
                    {a.upcomingCount > 0 ? <em className={hub.tileCta}>Ver boletos</em> : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <ProximosEventos eventos={eventos} />
      </main>
    </>
  );
}
