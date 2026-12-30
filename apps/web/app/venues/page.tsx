import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { IndiceRecintos } from '@/components/grande/PaginaIndices';
import { SiteHeader } from '@/components/SiteHeader';
import { api } from '@/lib/api';
import { columnasCss, TAMANO_FICHA } from '@/lib/columnas';
import { fotosDeCartelera } from '@/lib/fotos-cartelera';
import { initialsDistintas } from '@/lib/initials';
import { buildHubMetadata } from '@/lib/seo';
import { fetchTenantCurrent } from '@/lib/tenant';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { StageArt, TicketState } from '@boletera/ui';
import styles from '../hub.module.scss';

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** El estado repite la ciudad («Puebla, Puebla») o es su sigla («Ciudad de México, CDMX»). */
function sameRegion(city: string, state: string): boolean {
  const c = fold(city);
  const s = fold(state);
  return c === s || (s === 'cdmx' && c.includes('ciudad de mexico'));
}

type VenueHit = {
  id: string;
  slug: string;
  name: string;
  city: string;
  state?: string;
  image?: string | null;
  eventCount: number;
};

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: 'Recintos',
    description: `Recintos con cartelera activa en ${tenant.name}.`,
    path: '/venues',
  });
}

export default async function VenuesPage({
  searchParams,
}: {
  searchParams: Promise<{ ciudad?: string | string[] }>;
}) {
  if (await tiendaGrande()) {
    const { ciudad } = await searchParams;
    return <IndiceRecintos ciudad={typeof ciudad === 'string' ? ciudad : undefined} />;
  }
  let venues: VenueHit[] = [];
  let failed = false;
  const fotos = fotosDeCartelera();
  try {
    venues = await api<VenueHit[]>('/discovery/venues?limit=40');
  } catch {
    // "No hay recintos" y "no pudimos consultarlos" no se le dicen igual a nadie.
    failed = true;
  }
  const { porRecinto } = await fotos;
  const siglas = initialsDistintas(venues.map((v) => v.name));

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <nav className={styles.crumb} aria-label="Ruta de navegación">
          <Link href="/">Inicio</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Recintos</span>
        </nav>
        <header className={styles.hero}>
          <h1>Recintos</h1>
          <p>Recintos con cartelera activa.</p>
        </header>

        {failed ? (
          <TicketState
            kind="error"
            title="No pudimos cargar los recintos"
            body="Es un problema temporal de nuestro lado. Vuelve a intentarlo en unos minutos."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : venues.length === 0 ? (
          <TicketState
            kind="empty"
            title="Aún no hay recintos publicados"
            body="Cuando un promotor publique eventos, su recinto aparecerá aquí."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : (
          <ul
            className={styles.venueGrid}
            style={columnasCss(venues.length, 3, 5) as CSSProperties}
          >
            {venues.map((v, i) => (
              <li key={v.id}>
                <Link href={`/venues/${v.slug}`} className={styles.venueTile}>
                  <div className={styles.art}>
                    {(v.image ?? porRecinto.get(v.slug)) ? (
                      /* Decorativa: el nombre del recinto va en texto debajo. Al tamaño en que se ve (la portada
                         original mide 3840 px; capataz r19, `imagen-pesada`). */
                      <Image
                        src={(v.image ?? porRecinto.get(v.slug)) as string}
                        alt=""
                        fill
                        sizes={TAMANO_FICHA}
                      />
                    ) : (
                      <>
                        <StageArt seed={v.slug} fade={false} />
                        <span className={styles.mono} aria-hidden="true">
                          {siglas[i]}
                        </span>
                      </>
                    )}
                  </div>
                  <div className={styles.body}>
                    <strong>{v.name}</strong>
                    <span>
                      {/* «Puebla, Puebla» y «Ciudad de México, CDMX» repetían la ciudad (revisión r12). */}
                      {v.city}
                      {v.state && !sameRegion(v.city, v.state) ? `, ${v.state}` : ''} ·{' '}
                      {v.eventCount} evento
                      {v.eventCount === 1 ? '' : 's'}
                    </span>
                    <em className={styles.tileCta}>Ver eventos</em>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
