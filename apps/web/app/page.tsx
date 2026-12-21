import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Esqueleto } from '@/components/inicio/Estados';
import { Inicio } from '@/components/inicio/Inicio';
import { InicioRaiz } from '@/components/inicio/InicioRaiz';
import { cargarInicio } from '@/lib/inicio/cargar';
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

async function InicioCargado({ q, city, cuenta }: HomeSearch) {
  const datos = await cargarInicio({ q, city });
  return <Inicio datos={datos} cuentaEliminada={cuenta === 'eliminada'} />;
}

export default async function Home({ searchParams }: { searchParams: Promise<HomeSearch> }) {
  const { q, city, cuenta } = await searchParams;

  return (
    <InicioRaiz>
      <Suspense fallback={<Esqueleto />}>
        <InicioCargado
          q={q?.trim() || undefined}
          city={city?.trim() || undefined}
          cuenta={cuenta}
        />
      </Suspense>
    </InicioRaiz>
  );
}
