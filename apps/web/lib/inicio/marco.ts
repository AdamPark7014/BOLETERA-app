import { api } from '@/lib/api';
import { fetchTenantCurrent } from '@/lib/tenant';
import { onePerEvent } from '../event-dates.ts';
import { armarMarco, cartelDe, tieneArte, type MarcoDatos } from './datos';
import type { Cartel, EventoInicio, Faceta, PlanMembresia } from './tipos';

async function intentar<T>(ruta: string): Promise<T | null> {
  try {
    return await api<T>(ruta);
  } catch {
    return null;
  }
}

/**
 * Lo mínimo que necesitan el encabezado y el pie en las pantallas que no son el Inicio. Dos consultas ligeras
 * (facetas y planes); si fallan, el encabezado queda sin menú pero la pantalla sigue en pie.
 */
export async function cargarMarco(): Promise<MarcoDatos> {
  const tenant = await fetchTenantCurrent();
  const [facetas, planes] = await Promise.all([
    intentar<Faceta>('/discovery/facets'),
    intentar<{ plans?: PlanMembresia[] }>(
      `/memberships/public/${encodeURIComponent(tenant.slug)}/plans`
    ),
  ]);
  return armarMarco({
    facetas: facetas && Array.isArray(facetas.cities) ? facetas : null,
    planes: planes ? (planes.plans ?? []) : null,
  });
}

/**
 * Hasta tres carteles con foto: primero los que traen arte propio y, salvo con `soloArte`, luego los que solo tienen la
 * imagen de siempre (un banner apaisado que, recortado a cartel vertical, se ve borroso). Sin eventos devuelve una lista
 * vacía y la pantalla queda con el degradado y la marca.
 */
export async function cargarCartelesArte(max = 3, soloArte = false): Promise<Cartel[]> {
  const eventos = await intentar<EventoInicio[]>('/discovery/events?limit=40');
  if (!Array.isArray(eventos)) return [];
  const ahora = new Date();
  const unicos = onePerEvent(
    eventos.filter((e) => new Date(e.startsAt).getTime() >= ahora.getTime())
  );
  const conArte = unicos.filter((e) => tieneArte(e.artwork));
  const conFoto = unicos.filter((e) => !tieneArte(e.artwork) && (e.bannerImage || e.image));
  // Varios eventos comparten la misma imagen (sala, valor de respaldo): el collage no la repite.
  const vistas = new Set<string>();
  const carteles: Cartel[] = [];
  for (const e of soloArte ? conArte : [...conArte, ...conFoto]) {
    const c = cartelDe(e, ahora);
    const huella =
      c.foto.tipo === 'arte' ? c.foto.arte.id : c.foto.tipo === 'legado' ? c.foto.src : '';
    if (!huella || vistas.has(huella)) continue;
    vistas.add(huella);
    carteles.push(c);
    if (carteles.length >= max) break;
  }
  return carteles;
}

/**
 * Los eventos de la cartelera por `slug`, para pintarles foto y matiz a pantallas que solo traen el título (reventa,
 * lista de espera). Un evento que ya no está en la cartelera simplemente no aparece: la pantalla usa su fondo de respaldo.
 */
export async function cargarCartelesPorSlug(): Promise<Map<string, Cartel>> {
  const eventos = await intentar<EventoInicio[]>('/discovery/events?limit=100');
  const mapa = new Map<string, Cartel>();
  if (!Array.isArray(eventos)) return mapa;
  const ahora = new Date();
  for (const e of eventos) if (!mapa.has(e.slug)) mapa.set(e.slug, cartelDe(e, ahora));
  return mapa;
}
