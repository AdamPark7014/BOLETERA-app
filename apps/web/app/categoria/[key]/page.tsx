import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { PaginaCategoria } from '@/components/grande/PaginaListas';
import { Crumbs } from '@/components/Crumbs';
import { SiteHeader } from '@/components/SiteHeader';
import { EventGrid } from '@/components/home/EventGrid';
import homeStyles from '@/components/home/home.module.scss';
import hub from '@/app/hub.module.scss';
import { api } from '@/lib/api';
import type { EventHit } from '@/components/EventDiscoveryPanel';
import { buildHubMetadata } from '@/lib/seo';
import { buildItemListJsonLd } from '@/lib/seo/item-list-jsonld';
import { getSiteOrigin } from '@/lib/site-url';
import { fetchTenantCurrent } from '@/lib/tenant';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { jsonLdSeguro } from '@/lib/tienda/json-ld';

const CATEGORY_LABEL: Record<string, string> = {
  MUSIC: 'Conciertos',
  SPORTS: 'Deportes',
  THEATER: 'Artes y teatro',
  COMEDY: 'Comedia',
  FESTIVAL: 'Festivales',
  CONFERENCE: 'Conferencia',
  WORKSHOP: 'Taller',
  FAMILY: 'Familiar',
  STANDUP: 'Stand-up',
  CINEMA: 'Cine',
  OTHER: 'Evento',
};

const ALLOWED = new Set(Object.keys(CATEGORY_LABEL));

/** Como lo escribe la gente: `/categoria/conciertos` lleva a la página de la categoría, no a un error. */
const EN_ESPANOL: Record<string, string> = {
  CONCIERTO: 'MUSIC',
  CONCIERTOS: 'MUSIC',
  MUSICA: 'MUSIC',
  DEPORTE: 'SPORTS',
  DEPORTES: 'SPORTS',
  TEATRO: 'THEATER',
  COMEDIA: 'COMEDY',
  FESTIVALES: 'FESTIVAL',
  FAMILIAR: 'FAMILY',
  FAMILIARES: 'FAMILY',
  CONFERENCIAS: 'CONFERENCE',
  TALLERES: 'WORKSHOP',
  CINE: 'CINEMA',
};

export const revalidate = 30;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ key: string }>;
}): Promise<Metadata> {
  const { key: raw } = await params;
  const key = raw.toUpperCase();
  if (!ALLOWED.has(key)) return { title: 'Página no encontrada', robots: { index: false } };
  const label = CATEGORY_LABEL[key];
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: label,
    description: `${label} en cartelera en ${tenant.name}. Compra boletos oficiales con pago Banorte.`,
    path: `/categoria/${key}`,
  });
}

export default async function CategoriaPage({ params }: { params: Promise<{ key: string }> }) {
  const { key: raw } = await params;
  const key = raw.toUpperCase();
  const enEspanol = EN_ESPANOL[key];
  if (enEspanol) permanentRedirect(`/categoria/${enEspanol}`);
  if (!ALLOWED.has(key)) notFound();
  if (await tiendaGrande()) return <PaginaCategoria clave={key} />;

  let events: EventHit[] = [];
  let failed = false;
  try {
    events = await api<EventHit[]>(
      `/discovery/events?category=${encodeURIComponent(key)}&limit=60`
    );
  } catch {
    failed = true;
  }

  const label = CATEGORY_LABEL[key] ?? 'Cartelera';
  const [tenant, origin] = await Promise.all([fetchTenantCurrent(), getSiteOrigin()]);
  const jsonLd = buildItemListJsonLd({
    origin,
    name: label,
    description: `${label} en cartelera en ${tenant.name}.`,
    path: `/categoria/${key}`,
    events: events.map((e) => ({
      slug: e.slug,
      title: e.title,
      startsAt: e.startsAt,
      image: e.image,
    })),
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdSeguro(jsonLd) }}
      />
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={`${homeStyles.wrap} ${hub.listMain}`}>
        <Crumbs lead items={[{ label: 'Cartelera', href: '/' }, { label: label }]} />
        <EventGrid
          events={events}
          failed={failed}
          title={label}
          headingLevel={1}
          emptyText="Pronto habrá funciones aquí."
        />
      </main>
    </>
  );
}
