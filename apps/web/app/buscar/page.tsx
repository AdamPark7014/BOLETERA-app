import { Resultados } from '@/components/grande/Resultados';
import { leerFiltros } from '@/lib/tienda/busqueda';
import { tiendaGrande } from '@/lib/tienda/interruptor';
import BuscarClasico from './BuscarClasico';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await tiendaGrande())) return <BuscarClasico />;
  return <Resultados filtros={leerFiltros(await searchParams)} />;
}
