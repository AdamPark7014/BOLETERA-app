import { api } from './api';

type EventoConFoto = {
  image?: string | null;
  bannerImage?: string | null;
  venue?: { slug?: string | null; city?: string | null } | null;
};

export type FotosCartelera = { porRecinto: Map<string, string>; porCiudad: Map<string, string> };

/**
 * Foto de cada recinto y ciudad sacada de su propia cartelera (la del primer evento próximo que la tenga): un recinto
 * sin foto propia se ve con la de lo que se presenta ahí, no con iniciales (revisión r17: «miniaturas con foto»).
 * Si la cartelera no responde, los mapas van vacíos y cada tarjeta cae a su arte de respaldo.
 */
export async function fotosDeCartelera(): Promise<FotosCartelera> {
  const porRecinto = new Map<string, string>();
  const porCiudad = new Map<string, string>();
  try {
    const eventos = await api<EventoConFoto[]>('/discovery/events?limit=100');
    for (const e of Array.isArray(eventos) ? eventos : []) {
      const foto = e.bannerImage || e.image;
      if (!foto) continue;
      const recinto = e.venue?.slug;
      const ciudad = e.venue?.city;
      if (recinto && !porRecinto.has(recinto)) porRecinto.set(recinto, foto);
      if (ciudad && !porCiudad.has(ciudad)) porCiudad.set(ciudad, foto);
    }
  } catch {
    // Sin fotos: cada tarjeta usa su arte de respaldo.
  }
  return { porRecinto, porCiudad };
}
