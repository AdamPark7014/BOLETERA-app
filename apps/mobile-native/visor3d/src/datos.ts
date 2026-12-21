/*
 * De lo que manda la app (snapshot del mapa + zonas a la venta + estado de los asientos) a lo que pide el visor.
 * Es la misma preparación que hace la web en `EventPurchaseClient.tsx` (seatsFor3d, gaZones3d): un solo criterio,
 * así la butaca se ve igual en la web y en la app. Sin DOM ni three: se prueba en Node.
 */
import { flatSeats, normalizeSeatMap, resolveOfferForSection } from '@boletera/venue-engine';
import type { SeatMapData } from '@boletera/shared';
import { coloresPorOferta, mezclar } from './colores';
import type { DatosVisor, Paleta, ZonaPrecio } from './tipos';

export type EstadoAsiento = 'available' | 'held' | 'sold' | 'blocked';

export interface Asiento3D {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  row: string;
  elevation?: number;
  position?: { x: number; y: number; z: number };
  rotation3d?: { x: number; y: number; z: number };
  coord3d?: { x: number; y: number; z: number; pitch?: number; roll?: number };
  visibility?: { blocked?: boolean; restrictedView?: boolean; premiumView?: boolean };
  metadata?: unknown;
  section: string;
  color: string;
  price?: number;
  levelId?: string;
  status: EstadoAsiento;
}

export interface ZonaPista3D {
  id: string;
  name: string;
  points: [number, number][];
  capacity: number;
  sold: number;
  color?: string;
  levelId?: string;
}

export interface InfoAsiento {
  id: string;
  etiqueta: string;
  fila: string;
  zonaId: string;
  zona: string;
  precio: number | null;
  estado: EstadoAsiento;
}

export interface Preparado {
  mapa: SeatMapData;
  asientos: Asiento3D[];
  pistas: ZonaPista3D[];
  info: Map<string, InfoAsiento>;
  /** Cada clave que identifica una zona (id de oferta, `zone`, id de sección, slug) → ids de sección. */
  zonas: Map<string, Set<string>>;
  zonasCantidad: number;
  /** Id de asiento → id de su sección (para saber qué asientos son de una zona). */
  seccionDeAsiento: Map<string, string>;
}

/** Color del asiento cuando hay otra zona resaltada: se apaga hacia el negro del visor, no desaparece. */
const APAGADO = '#1B1B1F';

function comoObjeto(valor: unknown): unknown {
  if (typeof valor !== 'string') return valor;
  return JSON.parse(valor) as unknown;
}

/** `statusBySeat` de la respuesta de `3d/events/:id/interactive`, con las dos formas que manda el API. */
export function estadosDeInteractive(interactive: unknown): Record<string, string> {
  const crudo = comoObjeto(interactive) as
    | {
        statusBySeat?: Record<string, string>;
        venue?: { seats?: { id: string; status?: string }[] }[];
      }
    | null
    | undefined;
  if (!crudo || typeof crudo !== 'object') return {};
  if (crudo.statusBySeat && typeof crudo.statusBySeat === 'object') return crudo.statusBySeat;
  const estados: Record<string, string> = {};
  if (Array.isArray(crudo.venue)) {
    for (const seccion of crudo.venue) {
      for (const s of seccion.seats ?? []) if (s.status) estados[s.id] = s.status;
    }
  }
  return estados;
}

function estadoValido(valor: string | undefined): EstadoAsiento {
  return valor === 'held' || valor === 'sold' || valor === 'blocked' ? valor : 'available';
}

export function preparar(
  datos: DatosVisor,
  paleta: Paleta,
  zonaResaltada: string | null
): Preparado {
  const mapa = normalizeSeatMap(comoObjeto(datos.seatMap));
  const planos = flatSeats(mapa);
  const estados = estadosDeInteractive(datos.interactive);
  const zonasPrecio: ZonaPrecio[] = datos.zonasPrecio ?? [];
  // El motor del plano busca la oferta por `zone` o por nombre: se le da la misma forma que la web.
  const ofertas = zonasPrecio.map((z) => ({
    id: z.id,
    zone: z.zona,
    name: z.nombre,
    basePrice: z.precio,
    remainingQuantity: z.disponibles,
  }));
  const tonos = coloresPorOferta(
    zonasPrecio.map((z) => ({ id: z.id, precio: z.precio, color: z.color })),
    paleta
  );

  const seccionPorId = new Map(mapa.sections.map((s) => [s.id, s]));
  const zonas = new Map<string, Set<string>>();
  const registrar = (clave: string | undefined, seccionId: string) => {
    if (!clave) return;
    const k = clave.toLowerCase();
    const set = zonas.get(k) ?? new Set<string>();
    set.add(seccionId);
    zonas.set(k, set);
  };
  for (const sec of mapa.sections) {
    const oferta = resolveOfferForSection(ofertas, sec.slug ?? '', sec.name);
    registrar(sec.id, sec.id);
    registrar(sec.slug, sec.id);
    registrar(sec.name, sec.id);
    if (oferta) {
      registrar(oferta.id, sec.id);
      registrar(oferta.zone, sec.id);
    }
  }
  const resaltadas = zonaResaltada ? (zonas.get(zonaResaltada.toLowerCase()) ?? null) : null;

  const info = new Map<string, InfoAsiento>();
  const seccionDeAsiento = new Map<string, string>();
  const asientos: Asiento3D[] = planos.map((s) => {
    seccionDeAsiento.set(s.id, s.sectionId);
    const sec = seccionPorId.get(s.sectionId);
    const oferta = resolveOfferForSection(ofertas, sec?.slug ?? '', s.sectionName);
    const estado: EstadoAsiento = s.visibility?.blocked ? 'blocked' : estadoValido(estados[s.id]);
    let color = (oferta && tonos.get(oferta.id)) || s.sectionColor || '#17171A';
    if (resaltadas && !resaltadas.has(s.sectionId)) color = mezclar(color, APAGADO, 0.78);
    const precio = oferta ? Number(oferta.basePrice) : undefined;
    info.set(s.id, {
      id: s.id,
      etiqueta: s.label,
      fila: s.row ?? '',
      zonaId: oferta?.id ?? s.sectionId,
      zona: s.sectionName,
      precio: precio ?? null,
      estado,
    });
    return {
      id: s.id,
      label: s.label,
      x: s.x,
      y: s.y,
      z: s.position?.y ?? s.elevation ?? 0,
      rotation: s.rotation ?? 0,
      row: s.row ?? '',
      elevation: s.elevation,
      position: s.position,
      rotation3d: s.rotation3d,
      coord3d: s.coord3d,
      visibility: s.visibility,
      metadata: s.metadata,
      section: s.sectionName,
      color,
      price: precio,
      levelId: s.levelId,
      status: estado,
    };
  });

  // Pista general (de pie): sin butacas, con aforo y contorno. Se llena de gente según lo vendido.
  const pistas: ZonaPista3D[] = mapa.sections
    .filter(
      (sec) => !sec.seats.length && (sec.capacity ?? 0) > 0 && (sec.shape?.points?.length ?? 0) >= 3
    )
    .map((sec) => {
      const oferta = resolveOfferForSection(ofertas, sec.slug, sec.name);
      const capacidad = sec.capacity ?? 0;
      const quedan = zonasPrecio.find((z) => z.id === oferta?.id)?.disponibles ?? capacidad;
      let color = sec.color;
      if (oferta && tonos.get(oferta.id)) color = tonos.get(oferta.id)!;
      if (resaltadas && !resaltadas.has(sec.id)) color = mezclar(color || '#9DB4CC', APAGADO, 0.78);
      return {
        id: sec.id,
        name: sec.name,
        points: sec.shape!.points as [number, number][],
        capacity: capacidad,
        sold: Math.max(0, capacidad - quedan),
        color,
        levelId: sec.levelId,
      };
    });

  return {
    mapa,
    asientos,
    pistas,
    info,
    zonas,
    zonasCantidad: mapa.sections.length,
    seccionDeAsiento,
  };
}

/** Los asientos y las pistas de pie de una zona. `clave` es cualquier id de zona (oferta, `zone`, sección, slug o nombre). */
export function asientosDeZona(
  p: Pick<Preparado, 'zonas' | 'asientos' | 'pistas' | 'seccionDeAsiento'>,
  clave: string
): { asientoIds: string[]; pistaIds: string[] } | null {
  const secciones = p.zonas.get(clave.toLowerCase());
  if (!secciones || secciones.size === 0) return null;
  const asientoIds: string[] = [];
  for (const a of p.asientos) {
    const sec = p.seccionDeAsiento.get(a.id);
    if (sec && secciones.has(sec)) asientoIds.push(a.id);
  }
  const pistaIds = p.pistas.filter((z) => secciones.has(z.id)).map((z) => z.id);
  if (asientoIds.length === 0 && pistaIds.length === 0) return null;
  return { asientoIds, pistaIds };
}

/**
 * Lo que la app necesita saber de la zona del asiento tocado: su id (el de la oferta, o el de la sección si no hay), su nombre
 * (el de la oferta si lo trae, si no el de la sección), desde cuánto y cuántos lugares libres quedan en ella.
 */
export function zonaDeAsiento(
  p: Pick<Preparado, 'info'>,
  asientoId: string,
  zonasPrecio: readonly ZonaPrecio[] = []
): { id: string; nombre: string; precio: number | null; libres: number } | null {
  const i = p.info.get(asientoId);
  if (!i) return null;
  let libres = 0;
  for (const otro of p.info.values())
    if (otro.zonaId === i.zonaId && otro.estado === 'available') libres += 1;
  const oferta = zonasPrecio.find((z) => z.id === i.zonaId);
  return { id: i.zonaId, nombre: oferta?.nombre || i.zona, precio: i.precio, libres };
}
