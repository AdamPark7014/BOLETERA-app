import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { EventGrid } from '@/components/home/EventGrid';
import type { CardEvent } from '@/components/home/EventCard';
import homeStyles from '@/components/home/home.module.scss';
import { api } from '@/lib/api';
import { onePerEvent } from '@/lib/event-dates';
import { buildHubMetadata } from '@/lib/seo';
import { fetchTenantCurrent } from '@/lib/tenant';
import { tiendaGrande } from '@/lib/tienda/interruptor';

export const revalidate = 30;

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: 'Cartelera completa',
    description: `Todas las funciones a la venta en ${tenant.name}. Precio final con cargos e IVA incluidos.`,
    path: '/events',
  });
}

/**
 * Cartelera completa: destino de «Ver todos» en las filas del inicio. Antes redirigía a la portada y el enlace no
 * llevaba a ningún lado (auditoría de procesos, 20-12-2026).
 */
export default async function EventsPage() {
  // En la tienda en grande la cartelera completa es el buscador sin filtros.
  if (await tiendaGrande()) redirect('/buscar');
  let events: CardEvent[] = [];
  let failed = false;
  try {
    events = onePerEvent(await api<CardEvent[]>('/discovery/events?limit=60'));
  } catch {
    failed = true;
  }

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={homeStyles.wrap}>
        <EventGrid
          events={events}
          failed={failed}
          title="Cartelera"
          headingLevel={1}
          emptyText="No hay funciones publicadas por ahora."
        />
      </main>
    </>
  );
}
