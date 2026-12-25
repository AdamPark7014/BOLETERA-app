import type { Metadata } from 'next';
import { PortadaGrande } from '@/components/grande/PortadaGrande';
import { RaizTienda6 } from '@/components/tienda/RaizTienda6';
import { cargarGrande } from '@/lib/tienda/grande-cargar';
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
  const datos = await cargarGrande({
    q: q?.trim() || undefined,
    city: city?.trim() || undefined,
  });
  return (
    <RaizTienda6>
      <PortadaGrande datos={datos} cuentaEliminada={cuenta === 'eliminada'} />
    </RaizTienda6>
  );
}
