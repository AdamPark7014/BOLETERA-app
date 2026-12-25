import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PortadaGrande } from '@/components/grande/PortadaGrande';
import { hrefBuscar } from '@/components/grande/nombres';
import { PortadaTienda } from '@/components/tienda/PortadaTienda';
import { RaizTienda6 } from '@/components/tienda/RaizTienda6';
import { cargarInicio } from '@/lib/inicio/cargar';
import { cargarGrande } from '@/lib/tienda/grande-cargar';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import { buildHubMetadata } from '@/lib/seo';
import { fetchTenantCurrent } from '@/lib/tenant';

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await fetchTenantCurrent();
  return buildHubMetadata({
    title: `Cartelera oficial`,
    description: `Compra boletos oficiales en ${tenant.name}: conciertos, deportes, teatro y más. Precio final con cargos e IVA incluidos.`,
    path: '/',
    image: tenant.theme?.logoUrl || '/hero/01-festival.jpg',
  });
}

type HomeSearch = { q?: string; city?: string; cuenta?: string };

// Sin Suspense: la página llega completa desde el primer pintado (el evento, su foto y la cartelera), no un esqueleto.
export default async function Home({ searchParams }: { searchParams: Promise<HomeSearch> }) {
  const { q, city, cuenta } = await searchParams;
  const filtro = { q: q?.trim() || undefined, city: city?.trim() || undefined };
  const eliminada = cuenta === 'eliminada';
  if (await tiendaGrande()) {
    // En la tienda en grande las búsquedas viven en /buscar; la portada no es una lista de resultados.
    if (filtro.q) redirect(hrefBuscar({ q: filtro.q, city: filtro.city }));
    return <PortadaGrande datos={await cargarGrande(filtro)} cuentaEliminada={eliminada} />;
  }
  return (
    <RaizTienda6>
      <PortadaTienda datos={await cargarInicio(filtro)} cuentaEliminada={eliminada} />
    </RaizTienda6>
  );
}
