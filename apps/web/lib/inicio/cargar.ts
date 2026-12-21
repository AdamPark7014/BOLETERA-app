import { api } from '@/lib/api';
import { fetchTenantCurrent } from '@/lib/tenant';
import { armarInicio } from './datos';
import type { EventoInicio, Faceta, InicioDatos, PlanMembresia } from './tipos';

async function intentar<T>(ruta: string): Promise<T | null> {
  try {
    return await api<T>(ruta);
  } catch {
    return null;
  }
}

/**
 * Pide a la API lo que necesita el Inicio, todo a la vez, y lo arma. Una consulta que falla no tira la página:
 * la cartelera caída da el estado de error; las facetas o los planes caídos solo omiten su pieza.
 */
export async function cargarInicio(opciones: { q?: string; city?: string }): Promise<InicioDatos> {
  const ciudad = opciones.city?.trim() || null;
  const consulta = opciones.q?.trim() || null;
  const tenant = await fetchTenantCurrent();

  const cartelera = new URLSearchParams({ limit: '100' });
  if (ciudad) cartelera.set('city', ciudad);
  const buscada = new URLSearchParams({ limit: '40' });
  if (consulta) buscada.set('q', consulta);
  if (ciudad) buscada.set('city', ciudad);

  const [eventos, busqueda, facetas, planes] = await Promise.all([
    intentar<EventoInicio[]>(`/discovery/events?${cartelera}`),
    consulta
      ? intentar<EventoInicio[]>(`/discovery/events?${buscada}`)
      : Promise.resolve(undefined),
    intentar<Faceta>('/discovery/facets'),
    intentar<{ plans?: PlanMembresia[] }>(
      `/memberships/public/${encodeURIComponent(tenant.slug)}/plans`
    ),
  ]);

  return armarInicio({
    eventos: Array.isArray(eventos) ? eventos : null,
    busqueda: busqueda === undefined ? undefined : Array.isArray(busqueda) ? busqueda : null,
    facetas: facetas && Array.isArray(facetas.cities) ? facetas : null,
    planes: planes ? (planes.plans ?? []) : null,
    ciudad,
    consulta,
    ahora: new Date(),
  });
}
