import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { IndiceCiudades } from '@/components/grande/PaginaIndices';
import { SiteHeader } from '@/components/SiteHeader';
import { api } from '@/lib/api';
import { columnasCss, TAMANO_FICHA } from '@/lib/columnas';
import { fotosDeCartelera } from '@/lib/fotos-cartelera';
import { initialsOf } from '@/lib/initials';
import { buildHubMetadata } from '@/lib/seo';
import { fetchTenantCurrent } from '@/lib/tenant';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import styles from '../hub.module.scss';
import { StageArt, TicketState } from '@boletera/ui';

type CityFacet = { name: string; count: number };

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: 'Ciudades',
    description: `Explora la cartelera de eventos por ciudad en ${tenant.name}.`,
    path: '/ciudades',
  });
}

export default async function CiudadesPage() {
  if (await tiendaGrande()) return <IndiceCiudades />;
  let cities: CityFacet[] = [];
  let failed = false;
  const fotos = fotosDeCartelera();
  try {
    const facets = await api<{ cities: CityFacet[] }>('/discovery/facets');
    cities = facets.cities ?? [];
  } catch {
    failed = true;
  }
  const { porCiudad } = await fotos;

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <nav className={styles.crumb} aria-label="Ruta de navegación">
          <Link href="/">Inicio</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Ciudades</span>
        </nav>
        <div className={styles.hero}>
          <h1>Ciudades</h1>
        </div>

        {failed ? (
          <TicketState
            kind="error"
            title="No pudimos cargar las ciudades"
            body="Vuelve a intentarlo en unos minutos."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : cities.length === 0 ? (
          <TicketState
            kind="empty"
            title="Aún no hay ciudades con cartelera"
            body="En cuanto se publiquen eventos verás aquí sus ciudades."
            action={
              <Link href="/" className="bt-action">
                Ver la cartelera
              </Link>
            }
          />
        ) : (
          // La misma ficha con foto que Recintos (revisión r17: «anchos de tarjeta distintos por página»).
          <ul
            className={styles.venueGrid}
            style={columnasCss(cities.length, 3, 5) as CSSProperties}
          >
            {cities.map((c) => {
              const foto = porCiudad.get(c.name);
              return (
                <li key={c.name}>
                  <Link
                    href={`/ciudades/${encodeURIComponent(c.name)}`}
                    className={styles.venueTile}
                  >
                    <div className={styles.art}>
                      {foto ? (
                        /* Decorativa: el nombre de la ciudad va en texto debajo. */
                        <Image src={foto} alt="" fill sizes={TAMANO_FICHA} />
                      ) : (
                        <>
                          <StageArt seed={c.name} fade={false} />
                          <span className={styles.mono} aria-hidden="true">
                            {initialsOf(c.name)}
                          </span>
                        </>
                      )}
                    </div>
                    <div className={styles.body}>
                      <strong>{c.name}</strong>
                      <span>
                        {c.count} evento{c.count === 1 ? '' : 's'}
                      </span>
                      <em className={styles.tileCta}>Ver eventos</em>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
